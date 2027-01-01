import type { FFmpeg } from "@ffmpeg/ffmpeg";
import {
  cleanupVirtualDir,
  ensureDirectory,
  FramecutEngineError,
  toEngineError,
} from "@/lib/ffmpeg";
import { FrameFilenameGenerator } from "@/engine/filename-generator";
import {
  buildFFmpegSelectExpression,
  estimateSampledOutput,
  sampleFramesEvenly,
} from "@/engine/frame-sampler";
import { parseShowinfoPtsLine } from "@/engine/timestamp-parser";
import {
  buildBatchOutputPattern,
  buildFFmpegTimestampScanArgs,
  buildFFmpegTrimArgs,
  planTrimBatches,
} from "@/engine/video-trimmer";
import {
  VIDEO_CONSTRAINTS,
  type ExtractionSettings,
  type FrameTimestamp,
  type ProcessingProgress,
  type TrimSettings,
} from "@/types/video";

/**
 * A single extracted frame delivered in a batch ready for zero-copy transfer
 * into the ZIP packaging worker.
 */
export interface ExtractedFrameBatchItem {
  globalIndex: number;
  fileName: string;
  timestamp: FrameTimestamp;
  data: Uint8Array;
}

export interface FrameExtractionOptions {
  /** Initialized FFmpeg.wasm instance. */
  ffmpeg: FFmpeg;
  /** Path to the mounted or written source video inside FFmpeg's virtual FS. */
  inputPath: string;
  /** Unique job identifier used to isolate temporary virtual FS directories. */
  jobId: string;
  /** Selected trim window relative to the source timeline (seconds). */
  trim: TrimSettings;
  /** Source video frame rate when reliably known (null if unknown). */
  sourceFrameRate: number | null;
  /** Whether source stream is known to be VFR (null if indeterminable). */
  isVariableFrameRate?: boolean | null;
  /** Output image format, quality, and requested extraction FPS (`null` = original FPS). */
  settings: ExtractionSettings;
  /** Optional container start_time offset in seconds. Defaults to 0. */
  startTimeOffsetSeconds?: number;
  /**
   * Called after each decoded batch finishes so frames can be streamed straight into
   * the ZIP writer and freed immediately from RAM.
   */
  onBatch: (frames: ExtractedFrameBatchItem[]) => Promise<void>;
  /** Real progress updates derived from actual extracted frame counts. */
  onProgress?: (progress: ProcessingProgress) => void;
  /** Abort signal for cancellation. */
  signal?: AbortSignal;
}

export interface FrameExtractionSummary {
  totalFrames: number;
  firstFileName: string | null;
  lastFileName: string | null;
  requestedExtractionFps: number | null;
  samplingNotes: string[];
}

const DUPLICATE_PTS_TOLERANCE_SECONDS = 0.0001;

/**
 * Extracts original decoded video frames within the half-open interval
 * `[trim.startSeconds, trim.endSeconds)` using FFmpeg.wasm.
 *
 * - Original FPS mode (`settings.extractionFps === null`): single-pass `trim,showinfo`
 *   preserving every original frame and its decoded timestamp.
 * - Custom FPS mode (`settings.extractionFps` in `1..60`): two-phase per-batch pipeline:
 *   1. Fast zero-encoding timestamp scan (`-f null -`) to read actual source `pts_time` values.
 *   2. Deterministic even sampling (`sampleFramesEvenly`) selecting distinct original frames.
 *   3. Selective encoding via FFmpeg `select` filter so unwanted frames are never encoded.
 *   4. Filenames reflect the target sampling timeline; original source timestamps stay in metadata.
 */
export async function extractFrames(
  options: FrameExtractionOptions,
): Promise<FrameExtractionSummary> {
  const {
    ffmpeg,
    inputPath,
    jobId,
    trim,
    sourceFrameRate,
    isVariableFrameRate = null,
    settings,
    startTimeOffsetSeconds = 0,
    onBatch,
    onProgress,
    signal,
  } = options;

  const trimDuration = trim.endSeconds - trim.startSeconds;
  if (trimDuration <= 0) {
    throw new FramecutEngineError(
      "INVALID_TRIM",
      "Selected trim segment must have a positive duration.",
    );
  }

  if (trimDuration > VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS + 0.001) {
    throw new FramecutEngineError(
      "TRIM_TOO_LONG",
      `Selected segment exceeds the ${VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS / 60}-minute limit.`,
    );
  }

  const requestedFps = settings.extractionFps ?? null;
  if (
    requestedFps !== null &&
    (!Number.isFinite(requestedFps) ||
      requestedFps < VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS ||
      requestedFps > VIDEO_CONSTRAINTS.MAX_FRAME_RATE)
  ) {
    throw new FramecutEngineError(
      "INVALID_FPS",
      `Extraction FPS must be between ${VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS} and ${VIDEO_CONSTRAINTS.MAX_FRAME_RATE}.`,
    );
  }

  const batches = planTrimBatches(trim, {
    frameRate: sourceFrameRate,
    startTimeOffsetSeconds,
  });

  if (batches.length === 0) {
    throw new FramecutEngineError("INVALID_TRIM", "No extraction batches could be planned.");
  }

  const estimate = estimateSampledOutput(
    trimDuration,
    sourceFrameRate,
    requestedFps,
    isVariableFrameRate,
  );
  const estimatedTotalFrames = estimate.estimatedOutputFrames ?? undefined;

  const absTrimStart = trim.startSeconds + startTimeOffsetSeconds;
  const absTrimEnd = trim.endSeconds + startTimeOffsetSeconds;

  const filenameGenerator = new FrameFilenameGenerator(settings.outputFormat);
  const samplingNotes = new Set<string>();
  let totalFrames = 0;
  let firstFileName: string | null = null;
  let lastFileName: string | null = null;
  let lastAcceptedSourcePts = -Infinity;
  const startedAtMs = Date.now();

  const reportProgress = (message: string, batchProgressFraction?: number) => {
    if (!onProgress) return;

    let percent: number | null = null;
    if (estimatedTotalFrames && estimatedTotalFrames > 0) {
      percent = Math.min(99, Math.round((totalFrames / estimatedTotalFrames) * 100));
    } else if (batchProgressFraction !== undefined) {
      percent = Math.min(99, Math.round(batchProgressFraction * 100));
    }

    let etaSeconds: number | undefined;
    const elapsedSec = (Date.now() - startedAtMs) / 1000;
    if (
      estimatedTotalFrames &&
      totalFrames >= 10 &&
      elapsedSec > 0.5 &&
      totalFrames < estimatedTotalFrames
    ) {
      const rate = totalFrames / elapsedSec;
      if (rate > 0) {
        etaSeconds = Math.max(1, Math.round((estimatedTotalFrames - totalFrames) / rate));
      }
    }

    onProgress({
      stage: "extracting",
      percent,
      processedFrames: totalFrames,
      estimatedTotalFrames,
      etaSeconds,
      message,
    });
  };

  for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
    if (signal?.aborted) {
      throw new FramecutEngineError("CANCELLED", "Extraction cancelled by user.");
    }

    const batch = batches[bIdx]!;
    const batchDir = `/b_${jobId}_${batch.index}`;
    const outputPattern = buildBatchOutputPattern(batchDir, settings);

    reportProgress(
      batches.length > 1
        ? `Extracting frames (batch ${bIdx + 1} of ${batches.length})...`
        : requestedFps !== null
          ? `Sampling frames at ${requestedFps} FPS...`
          : "Extracting frames...",
      bIdx / batches.length,
    );

    let selectExpression: string | undefined;
    let targetTimestampBySelectedOrder: number[] | null = null;
    let sourceTimestampBySelectedOrder: number[] | null = null;

    // Custom FPS sampling mode: scan source PTS without encoding images first, then
    // select only the exact chosen original frames via FFmpeg's `select` filter.
    if (requestedFps !== null) {
      const scannedPts: number[] = [];
      const onScanLog = ({ message }: { type: string; message: string }) => {
        const pts = parseShowinfoPtsLine(message);
        if (pts !== null) {
          scannedPts.push(pts);
        }
      };

      try {
        ffmpeg.on("log", onScanLog);
        const scanArgs = buildFFmpegTimestampScanArgs(inputPath, batch);
        const scanCode = await ffmpeg.exec(scanArgs, -1, { signal });
        ffmpeg.off("log", onScanLog);

        if (signal?.aborted) {
          throw new FramecutEngineError("CANCELLED", "Extraction cancelled by user.");
        }
        if (scanCode !== 0) {
          throw new FramecutEngineError(
            "EXTRACTION_FAILED",
            "FFmpeg could not read source frame timestamps for this segment.",
            `timestamp scan exited with code ${scanCode}`,
          );
        }
      } catch (error) {
        ffmpeg.off("log", onScanLog);
        throw toEngineError(error, "EXTRACTION_FAILED");
      }

      if (scannedPts.length === 0) {
        continue;
      }

      // Compute relative source timestamps inside `[0, trimDuration)`.
      const batchRelativeStart = batch.startSeconds - absTrimStart;
      const batchDuration = batch.endSeconds - batch.startSeconds;
      const relativeSourcePts = scannedPts.map((pts) => {
        const rel = pts - absTrimStart;
        return Math.abs(rel) <= 1e-6 ? 0 : Math.max(0, rel);
      });

      const samplingResult = sampleFramesEvenly(relativeSourcePts, batchDuration, requestedFps, {
        windowStartRelativeSeconds: batchRelativeStart,
        totalTrimDurationSeconds: trimDuration,
      });

      for (const note of samplingResult.notes) {
        samplingNotes.add(note);
      }

      if (samplingResult.selections.length === 0) {
        continue;
      }

      // Filter strictly past lastAcceptedSourcePts to prevent any batch boundary duplicates.
      const uniqueSelections = samplingResult.selections.filter((sel) => {
        const absSourcePts = scannedPts[sel.sourceFrameIndex]!;
        return (
          absSourcePts >= absTrimStart - 1e-6 &&
          absSourcePts < absTrimEnd - 1e-6 &&
          absSourcePts > lastAcceptedSourcePts + DUPLICATE_PTS_TOLERANCE_SECONDS
        );
      });

      if (uniqueSelections.length === 0) {
        continue;
      }

      selectExpression = buildFFmpegSelectExpression(
        uniqueSelections.map((sel) => sel.sourceFrameIndex),
      );
      targetTimestampBySelectedOrder = uniqueSelections.map((sel) => sel.targetTimestampSeconds);
      sourceTimestampBySelectedOrder = uniqueSelections.map((sel) => sel.sourceTimestampSeconds);
    }

    const capturedPts: number[] = [];
    const onLog = ({ message }: { type: string; message: string }) => {
      const pts = parseShowinfoPtsLine(message);
      if (pts !== null) {
        capturedPts.push(pts);
      }
    };

    try {
      await ensureDirectory(ffmpeg, batchDir);
      ffmpeg.on("log", onLog);

      const args = buildFFmpegTrimArgs({
        inputPath,
        outputPattern,
        batch,
        settings,
        selectExpression,
      });

      const exitCode = await ffmpeg.exec(args, -1, { signal });
      ffmpeg.off("log", onLog);

      if (signal?.aborted) {
        throw new FramecutEngineError("CANCELLED", "Extraction cancelled by user.");
      }

      if (exitCode !== 0) {
        throw new FramecutEngineError(
          "EXTRACTION_FAILED",
          "FFmpeg failed to extract frames from this video segment. The codec may be unsupported or the file may be corrupted.",
          `ffmpeg exited with code ${exitCode}`,
        );
      }

      const entries = await ffmpeg.listDir(batchDir);
      const fileNames = entries
        .filter((entry) => !entry.isDir && entry.name.startsWith("frame_"))
        .map((entry) => entry.name)
        .sort();

      if (fileNames.length === 0) {
        continue;
      }

      if (capturedPts.length !== fileNames.length) {
        throw new FramecutEngineError(
          "TIMESTAMP_MISMATCH",
          "Decoded frame count did not match timestamp metadata. Please report this video sample.",
          `batch ${batch.index}: files=${fileNames.length}, pts=${capturedPts.length}`,
        );
      }

      const batchItems: ExtractedFrameBatchItem[] = [];

      for (let i = 0; i < fileNames.length; i += 1) {
        if (signal?.aborted) {
          throw new FramecutEngineError("CANCELLED", "Extraction cancelled by user.");
        }

        const sourcePts = capturedPts[i]!;
        const frameFile = fileNames[i]!;

        // Strictly enforce half-open interval [absTrimStart, absTrimEnd) and prevent
        // duplicate frames across batch seek boundaries.
        if (sourcePts < absTrimStart - 1e-6 || sourcePts >= absTrimEnd - 1e-6) {
          continue;
        }
        if (sourcePts <= lastAcceptedSourcePts + DUPLICATE_PTS_TOLERANCE_SECONDS) {
          continue;
        }

        if (totalFrames >= VIDEO_CONSTRAINTS.MAX_EXTRACTED_FRAMES) {
          throw new FramecutEngineError(
            "FRAME_LIMIT_EXCEEDED",
            `Extraction stopped at the maximum limit of ${VIDEO_CONSTRAINTS.MAX_EXTRACTED_FRAMES.toLocaleString("en-US")} frames.`,
          );
        }

        const rawRelativeSource = sourcePts - absTrimStart;
        const relativeSourcePts =
          Math.abs(rawRelativeSource) <= 1e-6 ? 0 : Math.max(0, rawRelativeSource);

        const namingPts = targetTimestampBySelectedOrder?.[i] ?? relativeSourcePts;
        const tracedSourcePts = sourceTimestampBySelectedOrder?.[i] ?? relativeSourcePts;

        const data = (await ffmpeg.readFile(`${batchDir}/${frameFile}`)) as Uint8Array;
        const { fileName, timestamp } = filenameGenerator.next(namingPts, tracedSourcePts);

        totalFrames += 1;
        lastAcceptedSourcePts = sourcePts;
        if (firstFileName === null) firstFileName = fileName;
        lastFileName = fileName;

        batchItems.push({
          globalIndex: totalFrames,
          fileName,
          timestamp,
          data,
        });
      }

      if (batchItems.length > 0) {
        await onBatch(batchItems);
      }

      reportProgress(
        batches.length > 1
          ? `Extracted ${totalFrames.toLocaleString("en-US")} frames (batch ${bIdx + 1}/${batches.length})...`
          : `Extracted ${totalFrames.toLocaleString("en-US")} frames...`,
        (bIdx + 1) / batches.length,
      );
    } catch (error) {
      ffmpeg.off("log", onLog);
      throw toEngineError(error, "EXTRACTION_FAILED");
    } finally {
      ffmpeg.off("log", onLog);
      await cleanupVirtualDir(ffmpeg, batchDir);
    }
  }

  if (totalFrames === 0) {
    throw new FramecutEngineError(
      "NO_FRAMES_EXTRACTED",
      "No video frames were found inside the selected trim segment. Try adjusting the start and end times.",
    );
  }

  return {
    totalFrames,
    firstFileName,
    lastFileName,
    requestedExtractionFps: requestedFps,
    samplingNotes: [...samplingNotes],
  };
}
