import {
  disposeFFmpegInstance,
  FramecutEngineError,
  getFFmpegInstance,
  toEngineError,
} from "@/lib/ffmpeg";
import { resolveOutputDimensions, validateVideoCreationFps } from "@/engine/image-sequence";
import { encodeImageSequenceToVideo } from "@/engine/video-encoder";
import type {
  GeneratedVideoResult,
  ImageSequenceItem,
  VideoCreationProgress,
  VideoCreationSettings,
  VideoCreationWorkerRequest,
  VideoCreationWorkerResponse,
} from "@/types/video";

/**
 * Lightweight client wrapper around `workers/video-creation.worker.ts` for
 * off-main-thread image normalization with zero-copy Transferable buffers.
 */
class ImageNormalizerWorkerClient {
  private worker: Worker | null = null;
  private available = true;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL("../workers/video-creation.worker.ts", import.meta.url), {
        type: "module",
      });
    }
    return this.worker;
  }

  canUseWorker(): boolean {
    return (
      this.available &&
      typeof Worker !== "undefined" &&
      typeof OffscreenCanvas !== "undefined" &&
      typeof createImageBitmap !== "undefined"
    );
  }

  async normalize(
    file: File,
    targetWidth: number,
    targetHeight: number,
    outputMime: "image/jpeg" | "image/png",
    id: string,
  ): Promise<Uint8Array> {
    if (!this.canUseWorker()) {
      return normalizeImageOnMainThread(file, targetWidth, targetHeight, outputMime);
    }

    const worker = this.ensureWorker();

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
      };

      const onMessage = (event: MessageEvent<VideoCreationWorkerResponse>) => {
        const msg = event.data;
        if (msg.type === "normalized" && msg.id === id) {
          cleanup();
          resolve(new Uint8Array(msg.buffer));
          return;
        }
        if (msg.type === "error" && (!msg.id || msg.id === id)) {
          cleanup();
          if (msg.code === "OFFSCREEN_UNAVAILABLE") {
            this.available = false;
            normalizeImageOnMainThread(file, targetWidth, targetHeight, outputMime).then(
              resolve,
              reject,
            );
            return;
          }
          reject(new FramecutEngineError(msg.code ?? "NORMALIZE_FAILED", msg.message));
          return;
        }
        if (msg.type === "cancelled") {
          cleanup();
          reject(new FramecutEngineError("CANCELLED", "Stopped."));
        }
      };

      const onError = (event: ErrorEvent) => {
        cleanup();
        reject(
          new FramecutEngineError(
            "WORKER_CRASH",
            "Something went wrong. Please try again.",
            event.message,
          ),
        );
      };

      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);

      const payload: VideoCreationWorkerRequest = {
        type: "normalize-image",
        id,
        file,
        targetWidth,
        targetHeight,
        outputMime,
        quality: 0.94,
      };
      worker.postMessage(payload);
    });
  }

  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}

/**
 * Fallback normalization for browsers without OffscreenCanvas in Web Workers.
 */
async function normalizeImageOnMainThread(
  file: File,
  targetWidth: number,
  targetHeight: number,
  outputMime: "image/jpeg" | "image/png",
): Promise<Uint8Array> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode "${file.name}".`));
      el.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not create 2D canvas context.");
    }

    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    const scale = Math.min(targetWidth / img.naturalWidth, targetHeight / img.naturalHeight);
    const drawW = Math.round(img.naturalWidth * scale);
    const drawH = Math.round(img.naturalHeight * scale);
    ctx.drawImage(
      img,
      Math.floor((targetWidth - drawW) / 2),
      Math.floor((targetHeight - drawH) / 2),
      drawW,
      drawH,
    );

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error("Canvas export failed."))),
        outputMime,
        outputMime === "image/jpeg" ? 0.94 : undefined,
      );
    });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface RunVideoCreationOptions {
  items: readonly ImageSequenceItem[];
  settings: VideoCreationSettings;
  onProgress: (progress: VideoCreationProgress) => void;
  signal: AbortSignal;
}

/**
 * Full client-side Frames -> Video pipeline:
 * 1. Validates sequence, FPS, resolution, and output format.
 * 2. Initializes/reuses the singleton FFmpeg.wasm instance.
 * 3. Normalizes each image sequentially off-thread onto the uniform canvas (zero stretching).
 * 4. Encodes MP4 (H.264) or WebM (VP9 with VP8 fallback) via FFmpeg.wasm.
 * 5. Cleans up temporary virtual FS files and terminates helper worker.
 */
export async function runVideoCreationPipeline(
  options: RunVideoCreationOptions,
): Promise<GeneratedVideoResult> {
  const { items, settings, onProgress, signal } = options;

  if (items.length === 0) {
    throw new FramecutEngineError("EMPTY_SEQUENCE", "Add at least one image first.");
  }

  const fpsValidation = validateVideoCreationFps(settings.fps);
  if (!fpsValidation.valid) {
    throw new FramecutEngineError(
      "INVALID_FPS",
      fpsValidation.errors[0] ?? "Choose a number between 1 and 60.",
    );
  }

  const { width, height } = resolveOutputDimensions(settings.resolutionPreset, items);
  const jobId = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const normalizer = new ImageNormalizerWorkerClient();

  const onAbort = () => {
    normalizer.terminate();
    void disposeFFmpegInstance();
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    onProgress({
      stage: "initializing-encoder",
      percent: null,
      processedFrames: 0,
      totalFrames: items.length,
      message: "Getting images ready...",
    });

    const ffmpeg = await getFFmpegInstance({}, signal);
    if (signal.aborted) {
      throw new FramecutEngineError("CANCELLED", "Stopped.");
    }

    // Use JPEG for intermediate normalized frames (compact RAM footprint & fast writes).
    const frameExtension = "jpg" as const;
    const outputMime = "image/jpeg" as const;

    const result = await encodeImageSequenceToVideo({
      ffmpeg,
      jobId,
      frameCount: items.length,
      width,
      height,
      fps: settings.fps,
      outputFormat: settings.outputFormat,
      frameExtension,
      signal,
      onProgress,
      readFrameAt: async (index) => {
        const item = items[index]!;
        return normalizer.normalize(item.file, width, height, outputMime, `${jobId}_${index}`);
      },
    });

    return result;
  } catch (error) {
    const engineErr = toEngineError(error, "ENCODE_FAILED");
    if (engineErr.code === "CANCELLED") {
      await disposeFFmpegInstance();
    }
    throw engineErr;
  } finally {
    signal.removeEventListener("abort", onAbort);
    normalizer.terminate();
  }
}
