import {
  disposeFFmpegInstance,
  FramecutEngineError,
  getFFmpegInstance,
  mountSourceFile,
  toEngineError,
} from "@/lib/ffmpeg";
import {
  validateExtractionFps,
  validateTrimSettings,
  validateVideoMetadata,
} from "@/lib/validation";
import { probeVideo } from "@/engine/video-probe";
import { extractFrames, type ExtractedFrameBatchItem } from "@/engine/frame-extractor";
import { normalizeArchiveFileName, StreamingZipArchive } from "@/engine/zip-generator";
import type {
  ExtractionArchiveResult,
  ExtractionSettings,
  ProcessingProgress,
  TrimSettings,
  VideoMetadata,
  ZipWorkerRequestMessage,
  ZipWorkerResponseMessage,
} from "@/types/video";

/**
 * Minimal type for optional File System Access API file save handle.
 */
interface SaveFileHandle {
  name: string;
  createWritable(): Promise<WritableStream<Uint8Array>>;
}

interface SavePickerWindow {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<SaveFileHandle>;
}

/**
 * Returns true if the current browser supports direct-to-disk streaming via
 * the File System Access API (`showSaveFilePicker`).
 */
export function supportsDirectDiskSave(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as SavePickerWindow).showSaveFilePicker === "function"
  );
}

/**
 * Prompts the user for a destination `.zip` file handle when supported.
 * Returns null if unavailable or if the user cancels the picker dialog.
 */
export async function pickZipDestination(
  suggestedName: string,
): Promise<{ handle: SaveFileHandle; cancelled: boolean } | null> {
  if (!supportsDirectDiskSave()) return null;

  try {
    const handle = await (window as unknown as SavePickerWindow).showSaveFilePicker!({
      suggestedName: normalizeArchiveFileName(suggestedName),
      types: [
        {
          description: "ZIP Archive",
          accept: { "application/zip": [".zip"] },
        },
      ],
    });
    return { handle, cancelled: false };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { handle: null as unknown as SaveFileHandle, cancelled: true };
    }
    return null;
  }
}

/**
 * Builds a clean default export archive filename from the source video filename.
 */
export function buildArchiveFileName(sourceFileName: string): string {
  const base = sourceFileName.replace(/\.[^/.]+$/, "").replace(/[^\w\-]+/g, "_");
  const trimmed = base.replace(/^_+|_+$/g, "").slice(0, 64);
  return normalizeArchiveFileName(trimmed ? `${trimmed}_frames.zip` : "Framecut_Export.zip");
}

/**
 * Copies a Uint8Array view into a standalone owned ArrayBuffer safe for zero-copy
 * Worker transfer (avoids detaching a larger shared WASM buffer).
 */
function toTransferableBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength &&
    bytes.buffer instanceof ArrayBuffer
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Lightweight main-thread client for `workers/extraction.worker.ts` (sibling top-level
 * worker dedicated to off-main-thread ZIP packaging).
 */
class ZipWorkerClient {
  private worker: Worker;
  private pendingResolve: ((msg: ZipWorkerResponseMessage) => void) | null = null;
  private pendingReject: ((error: Error) => void) | null = null;

  constructor() {
    this.worker = new Worker(new URL("../workers/extraction.worker.ts", import.meta.url), {
      type: "module",
    });

    this.worker.addEventListener("message", (event: MessageEvent<ZipWorkerResponseMessage>) => {
      const msg = event.data;
      if (msg.type === "error") {
        const err = new FramecutEngineError(msg.code ?? "ZIP_ERROR", msg.message);
        this.pendingReject?.(err);
        this.clearPending();
        return;
      }
      if (msg.type === "progress") {
        return;
      }
      this.pendingResolve?.(msg);
      this.clearPending();
    });

    this.worker.addEventListener("error", (event) => {
      event.preventDefault();
      this.pendingReject?.(
        new FramecutEngineError(
          "WORKER_CRASH",
          "The ZIP packaging worker encountered an unexpected error.",
          event.message,
        ),
      );
      this.clearPending();
    });
  }

  private clearPending(): void {
    this.pendingResolve = null;
    this.pendingReject = null;
  }

  private send(
    message: ZipWorkerRequestMessage,
    transfer: Transferable[] = [],
  ): Promise<ZipWorkerResponseMessage> {
    return new Promise((resolve, reject) => {
      this.pendingResolve = resolve;
      this.pendingReject = reject;
      this.worker.postMessage(message, transfer);
    });
  }

  async init(archiveFileName: string, extractionFps: number | null): Promise<void> {
    await this.send({ type: "init", archiveFileName, extractionFps });
  }

  async addBatch(items: readonly ExtractedFrameBatchItem[]): Promise<void> {
    const transfer: Transferable[] = [];
    const frames = items.map((item) => {
      const buffer = toTransferableBuffer(item.data);
      transfer.push(buffer);
      return {
        fileName: item.fileName,
        data: buffer,
        sourceTimestampSeconds: item.timestamp.sourceRelativeSeconds,
        targetTimestampSeconds: item.timestamp.relativeSeconds,
      };
    });
    await this.send({ type: "add-batch", frames }, transfer);
  }

  async finalize(): Promise<ExtractionArchiveResult> {
    const response = await this.send({ type: "finalize" });
    if (response.type !== "completed") {
      throw new FramecutEngineError("ZIP_ERROR", "ZIP worker did not complete properly.");
    }
    return {
      archiveFileName: response.archiveFileName,
      frameCount: response.frameCount,
      sizeBytes: response.sizeBytes,
      extractionFps: response.extractionFps,
      blob: response.blob,
      savedDirectlyToDisk: false,
    };
  }

  terminate(): void {
    if (this.pendingReject) {
      this.pendingReject(new FramecutEngineError("CANCELLED", "ZIP packaging cancelled."));
      this.clearPending();
    }
    this.worker.terminate();
  }
}

export interface RunExtractionOptions {
  file: File;
  trim: TrimSettings;
  settings: ExtractionSettings;
  /** Optional already-probed FFmpeg metadata to skip re-probing. */
  cachedMetadata?: VideoMetadata | null;
  /** Optional direct-to-disk writable stream from File System Access API. */
  directFileHandle?: SaveFileHandle | null;
  onProgress: (progress: ProcessingProgress) => void;
  onMetadataProbed?: (metadata: VideoMetadata) => void;
  signal: AbortSignal;
}

/**
 * Probes a local video file lazily via FFmpeg.wasm without extracting frames.
 */
export async function probeVideoFileWithFFmpeg(
  file: File,
  onProgress?: (progress: ProcessingProgress) => void,
  signal?: AbortSignal,
): Promise<VideoMetadata> {
  const jobId = `probe_${Date.now()}`;
  onProgress?.({
    stage: "loading-engine",
    percent: null,
    processedFrames: 0,
    message: "Initializing video engine...",
  });

  const ffmpeg = await getFFmpegInstance({}, signal);
  const mounted = await mountSourceFile(ffmpeg, file, `/in_${jobId}`);

  try {
    onProgress?.({
      stage: "probing",
      percent: null,
      processedFrames: 0,
      message: "Analyzing video metadata...",
    });

    const metadata = await probeVideo(ffmpeg, mounted.inputPath, file, signal);
    return metadata;
  } catch (error) {
    if (signal?.aborted) {
      await disposeFFmpegInstance();
    }
    throw toEngineError(error, "PROBE_FAILED");
  } finally {
    await mounted.cleanup();
  }
}

/**
 * Executes the complete client-side extraction pipeline:
 * 1. Lazy FFmpeg.wasm initialization (local /public/ffmpeg/ assets).
 * 2. Zero-copy WORKERFS source mounting.
 * 3. ffprobe metadata extraction & validation (if not cached).
 * 4. Memory-bounded batch frame extraction with exact decoded PTS timestamps.
 * 5. Off-main-thread streaming ZIP packaging (or direct-to-disk stream when selected).
 * 6. Guaranteed resource & temporary FS cleanup on completion, error, or cancel.
 */
export async function runExtractionPipeline(
  options: RunExtractionOptions,
): Promise<ExtractionArchiveResult> {
  const {
    file,
    trim,
    settings,
    cachedMetadata,
    directFileHandle,
    onProgress,
    onMetadataProbed,
    signal,
  } = options;

  const jobId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const archiveFileName = directFileHandle?.name
    ? normalizeArchiveFileName(directFileHandle.name)
    : buildArchiveFileName(file.name);

  let mountedCleanup: (() => Promise<void>) | null = null;
  let zipWorker: ZipWorkerClient | null = null;
  let directArchive: StreamingZipArchive | null = null;
  let writableStream: WritableStream<Uint8Array> | null = null;

  const abortListener = () => {
    if (zipWorker) {
      zipWorker.terminate();
      zipWorker = null;
    }
    void disposeFFmpegInstance();
  };

  signal.addEventListener("abort", abortListener, { once: true });

  try {
    if (signal.aborted) {
      throw new FramecutEngineError("CANCELLED", "Extraction cancelled.");
    }

    onProgress({
      stage: "loading-engine",
      percent: null,
      processedFrames: 0,
      message: "Initializing video engine...",
    });

    const ffmpeg = await getFFmpegInstance({}, signal);
    const mounted = await mountSourceFile(ffmpeg, file, `/in_${jobId}`);
    mountedCleanup = mounted.cleanup;

    if (signal.aborted) {
      throw new FramecutEngineError("CANCELLED", "Extraction cancelled.");
    }

    let metadata = cachedMetadata ?? null;
    if (!metadata) {
      onProgress({
        stage: "probing",
        percent: null,
        processedFrames: 0,
        message: "Analyzing video...",
      });
      metadata = await probeVideo(ffmpeg, mounted.inputPath, file, signal);
      onMetadataProbed?.(metadata);
    }

    const metaValidation = validateVideoMetadata(metadata);
    if (!metaValidation.valid) {
      throw new FramecutEngineError(
        "INVALID_VIDEO",
        metaValidation.errors[0] ?? "This video does not meet the supported requirements.",
      );
    }

    const trimValidation = validateTrimSettings(trim, metadata);
    if (!trimValidation.valid) {
      throw new FramecutEngineError(
        "INVALID_TRIM",
        trimValidation.errors[0] ?? "Invalid trim window selected.",
      );
    }

    const fpsValidation = validateExtractionFps(
      settings.extractionFps,
      metadata.frameRate,
      metadata.isVariableFrameRate,
    );
    if (!fpsValidation.valid) {
      throw new FramecutEngineError(
        "INVALID_FPS",
        fpsValidation.errors[0] ?? "Requested extraction FPS is not supported for this video.",
      );
    }

    onProgress({
      stage: "extracting",
      percent: 0,
      processedFrames: 0,
      estimatedTotalFrames: metadata.frameRate
        ? Math.ceil(
            (trim.endSeconds - trim.startSeconds) * (settings.extractionFps ?? metadata.frameRate),
          )
        : undefined,
      message: "Preparing extraction...",
    });

    if (directFileHandle) {
      writableStream = await directFileHandle.createWritable();
      directArchive = new StreamingZipArchive({
        archiveFileName,
        writableStream,
      });
    } else {
      zipWorker = new ZipWorkerClient();
      await zipWorker.init(archiveFileName, settings.extractionFps);
    }

    const summary = await extractFrames({
      ffmpeg,
      inputPath: mounted.inputPath,
      jobId,
      trim,
      sourceFrameRate: metadata.frameRate,
      isVariableFrameRate: metadata.isVariableFrameRate,
      settings,
      signal,
      onProgress,
      onBatch: async (batchItems) => {
        if (signal.aborted) {
          throw new FramecutEngineError("CANCELLED", "Extraction cancelled.");
        }
        if (directArchive) {
          await directArchive.addBatch(batchItems);
        } else if (zipWorker) {
          await zipWorker.addBatch(batchItems);
        }
      },
    });

    if (signal.aborted) {
      throw new FramecutEngineError("CANCELLED", "Extraction cancelled.");
    }

    onProgress({
      stage: "packaging",
      percent: 96,
      processedFrames: summary.totalFrames,
      estimatedTotalFrames: summary.totalFrames,
      message: "Finalizing ZIP archive...",
    });

    let archiveResult: ExtractionArchiveResult;
    if (directArchive) {
      const finalized = await directArchive.finalize();
      directArchive = null;
      writableStream = null;
      archiveResult = {
        archiveFileName: finalized.archiveFileName,
        frameCount: finalized.frameCount,
        sizeBytes: finalized.sizeBytes,
        extractionFps: settings.extractionFps,
        savedDirectlyToDisk: true,
      };
    } else if (zipWorker) {
      archiveResult = await zipWorker.finalize();
      zipWorker.terminate();
      zipWorker = null;
    } else {
      throw new FramecutEngineError("ZIP_ERROR", "ZIP packaging target was unavailable.");
    }

    onProgress({
      stage: "completed",
      percent: 100,
      processedFrames: archiveResult.frameCount,
      estimatedTotalFrames: archiveResult.frameCount,
      message: "Extraction completed.",
    });

    return archiveResult;
  } catch (error) {
    const engineError = toEngineError(error);
    if (engineError.code === "CANCELLED") {
      await disposeFFmpegInstance();
    }
    throw engineError;
  } finally {
    signal.removeEventListener("abort", abortListener);
    if (zipWorker) {
      zipWorker.terminate();
      zipWorker = null;
    }
    if (directArchive) {
      directArchive.cancel();
      directArchive = null;
    }
    if (writableStream) {
      try {
        await writableStream.abort();
      } catch {
        // Stream may already be closed/aborted.
      }
    }
    if (mountedCleanup) {
      await mountedCleanup();
    }
  }
}
