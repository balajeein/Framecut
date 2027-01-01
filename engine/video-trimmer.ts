import { VIDEO_CONSTRAINTS, type ExtractionSettings, type TrimSettings } from "@/types/video";
import { getFrameFileExtension } from "@/engine/filename-generator";

/**
 * Planned contiguous half-open extraction batch `[startSeconds, endSeconds)`.
 */
export interface TrimBatch {
  index: number;
  startSeconds: number;
  endSeconds: number;
  /** Safe input seek position (seconds) before `startSeconds` for accurate keyframe decoding. */
  preSeekSeconds: number;
}

export interface BatchPlanOptions {
  /** Known source frame rate (used only to size memory-safe batches). Null if unknown. */
  frameRate: number | null;
  /** Target maximum frames decoded into FFmpeg MEMFS per batch. */
  targetFramesPerBatch?: number;
  /** Optional container start_time offset in seconds. Defaults to 0. */
  startTimeOffsetSeconds?: number;
}

export interface BuildTrimArgsOptions {
  inputPath: string;
  outputPattern: string;
  batch: TrimBatch;
  settings: ExtractionSettings;
  /**
   * Optional FFmpeg `select` filter expression (e.g., `eq(n\,0)+eq(n\,2)+eq(n\,5)`)
   * so only sampled original frames are encoded to image files.
   */
  selectExpression?: string;
}

const DEFAULT_TARGET_FRAMES_PER_BATCH = 240;
const SINGLE_PASS_MAX_FRAMES = 300;
const DEFAULT_PRE_SEEK_MARGIN_SECONDS = 1.0;

/**
 * Maps the UI JPEG quality slider (50–100, default 90) to FFmpeg `mjpeg` `-q:v` (2–12).
 * Lower `-q:v` values mean higher image quality in FFmpeg.
 */
export function mapJpegQualityToQScale(quality: number): number {
  const clamped = Math.max(50, Math.min(100, Math.round(quality)));
  return Math.max(2, Math.min(12, Math.round(2 + ((100 - clamped) / 50) * 10)));
}

/**
 * Validates and clamps trim boundaries to safe finite numbers within `[0, duration]`.
 * Enforces the half-open interval convention: `start <= framePts < end`.
 */
export function normalizeTrimWindow(trim: TrimSettings, maxDurationSeconds?: number): TrimSettings {
  const start = Math.max(0, Number.isFinite(trim.startSeconds) ? trim.startSeconds : 0);
  const rawEnd = Number.isFinite(trim.endSeconds) ? trim.endSeconds : start;
  const cappedEnd =
    maxDurationSeconds !== undefined &&
    Number.isFinite(maxDurationSeconds) &&
    maxDurationSeconds > 0
      ? Math.min(rawEnd, maxDurationSeconds)
      : rawEnd;

  return {
    startSeconds: Math.round(start * 1_000_000) / 1_000_000,
    endSeconds: Math.round(Math.max(start, cappedEnd) * 1_000_000) / 1_000_000,
  };
}

/**
 * Partitions `[trim.startSeconds, trim.endSeconds)` into contiguous, non-overlapping
 * half-open batches so FFmpeg.wasm's in-memory filesystem only holds a bounded number
 * of encoded images at any time.
 */
export function planTrimBatches(trim: TrimSettings, options: BatchPlanOptions): TrimBatch[] {
  const totalDuration = Math.max(0, trim.endSeconds - trim.startSeconds);
  if (totalDuration <= 0) {
    return [];
  }

  const startOffset = options.startTimeOffsetSeconds ?? 0;
  const absStart = trim.startSeconds + startOffset;
  const absEnd = trim.endSeconds + startOffset;
  const targetFrames = options.targetFramesPerBatch ?? DEFAULT_TARGET_FRAMES_PER_BATCH;

  const hasValidFps =
    options.frameRate !== null && Number.isFinite(options.frameRate) && options.frameRate > 0;

  // Use a single fast pass for short segments to avoid unnecessary re-seeking.
  const estimatedFrames = hasValidFps ? totalDuration * (options.frameRate as number) : null;
  if (
    (estimatedFrames !== null && estimatedFrames <= SINGLE_PASS_MAX_FRAMES) ||
    (estimatedFrames === null && totalDuration <= 5)
  ) {
    return [
      {
        index: 0,
        startSeconds: absStart,
        endSeconds: absEnd,
        preSeekSeconds: Math.max(0, absStart - DEFAULT_PRE_SEEK_MARGIN_SECONDS),
      },
    ];
  }

  // Choose batch duration targeting ~240 frames per batch (bounded between 2s and 10s).
  const batchDuration = hasValidFps
    ? Math.max(2, Math.min(10, Math.floor((targetFrames / (options.frameRate as number)) * 2) / 2))
    : 5;

  const batches: TrimBatch[] = [];
  let cursor = absStart;
  let index = 0;

  while (cursor < absEnd - 1e-6) {
    const nextEnd = Math.min(absEnd, Math.round((cursor + batchDuration) * 1_000_000) / 1_000_000);
    batches.push({
      index,
      startSeconds: cursor,
      endSeconds: nextEnd,
      preSeekSeconds: Math.max(0, cursor - DEFAULT_PRE_SEEK_MARGIN_SECONDS),
    });
    cursor = nextEnd;
    index += 1;
  }

  return batches;
}

/**
 * Formats seconds as a precise decimal string for FFmpeg arguments.
 */
function formatFfmpegTime(seconds: number): string {
  return (
    Math.max(0, seconds)
      .toFixed(6)
      .replace(/\.?0+$/, "") || "0"
  );
}

/**
 * Builds fast zero-encoding FFmpeg arguments to inspect actual decoded `pts_time`
 * values for every source frame in `[batch.startSeconds, batch.endSeconds)`.
 * Used prior to custom FPS sampling so unwanted frames are never encoded to images.
 */
export function buildFFmpegTimestampScanArgs(inputPath: string, batch: TrimBatch): string[] {
  const startStr = formatFfmpegTime(batch.startSeconds);
  const endStr = formatFfmpegTime(batch.endSeconds);
  const preSeekStr = formatFfmpegTime(batch.preSeekSeconds);

  return [
    "-ss",
    preSeekStr,
    "-copyts",
    "-i",
    inputPath,
    "-an",
    "-sn",
    "-dn",
    "-vf",
    `trim=start=${startStr}:end=${endStr},showinfo`,
    "-f",
    "null",
    "-",
  ];
}

/**
 * Builds frame-accurate, timestamp-preserving FFmpeg CLI arguments for a trim batch.
 *
 * Key accuracy properties:
 * - `-ss <preSeek> -copyts` seeks fast near the window while preserving true source PTS.
 * - `trim=start=<absStart>:end=<absEnd>` enforces the exact half-open interval
 *   `start <= pts < end`.
 * - Optional `select='<expr>'` ensures only sampled original frames are encoded.
 * - `showinfo` runs last so logged `pts_time` entries match output files 1:1.
 * - `-fps_mode passthrough` strictly preserves every chosen original frame (zero dropping,
 *   duplication, or interpolation).
 * - Never injects a `scale` filter so original video resolution is always preserved.
 */
export function buildFFmpegTrimArgs(options: BuildTrimArgsOptions): string[] {
  const { inputPath, outputPattern, batch, settings, selectExpression } = options;
  const startStr = formatFfmpegTime(batch.startSeconds);
  const endStr = formatFfmpegTime(batch.endSeconds);
  const preSeekStr = formatFfmpegTime(batch.preSeekSeconds);

  const filterChain = selectExpression
    ? `trim=start=${startStr}:end=${endStr},select='${selectExpression}',showinfo`
    : `trim=start=${startStr}:end=${endStr},showinfo`;

  const args: string[] = [
    "-ss",
    preSeekStr,
    "-copyts",
    "-i",
    inputPath,
    "-an",
    "-sn",
    "-dn",
    "-vf",
    filterChain,
    "-fps_mode",
    "passthrough",
  ];

  switch (settings.outputFormat) {
    case "jpeg":
      args.push("-c:v", "mjpeg", "-q:v", String(mapJpegQualityToQScale(settings.quality)));
      break;
    case "png":
      args.push("-c:v", "png");
      break;
    case "webp":
      args.push(
        "-c:v",
        "libwebp",
        "-quality",
        String(Math.max(1, Math.min(100, settings.quality))),
      );
      break;
  }

  args.push("-f", "image2", outputPattern);
  return args;
}

/**
 * Builds the default output pattern inside a temporary FFmpeg directory.
 */
export function buildBatchOutputPattern(batchDir: string, settings: ExtractionSettings): string {
  const ext = getFrameFileExtension(settings.outputFormat);
  return `${batchDir.replace(/\/+$/, "")}/frame_%06d.${ext}`;
}

/**
 * Validates that a trim duration does not exceed the 5-minute application cap.
 */
export function isTrimDurationWithinLimit(trim: TrimSettings): boolean {
  const duration = trim.endSeconds - trim.startSeconds;
  return duration > 0 && duration <= VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS + 0.001;
}
