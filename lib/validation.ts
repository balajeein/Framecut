import {
  VIDEO_CONSTRAINTS,
  type SupportedVideoContainer,
  type TrimSettings,
  type ValidationResult,
  type VideoMetadata,
} from "@/types/video";
import { getFileExtension } from "@/lib/file-utils";

const EXTENSION_SET = new Set<string>(VIDEO_CONSTRAINTS.SUPPORTED_EXTENSIONS);
const MIME_SET = new Set<string>(VIDEO_CONSTRAINTS.SUPPORTED_MIME_TYPES);

/**
 * Common video codecs well-supported by FFmpeg.wasm decoding.
 * Any codec not in this list still triggers probing; unsupported decoders fail cleanly.
 */
const KNOWN_SUPPORTED_CODECS = new Set<string>([
  "h264",
  "avc1",
  "hevc",
  "h265",
  "vp8",
  "vp9",
  "av1",
  "mpeg4",
  "mpeg2video",
  "mpeg1video",
  "prores",
  "theora",
  "mjpeg",
  "dnxhd",
  "ffv1",
]);

/**
 * Validates basic file properties before preview or FFmpeg.wasm probing.
 * Does NOT reject videos longer than 5 minutes (trimming handles duration).
 */
export function validateVideoFile(file: File): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (file.size === 0) {
    errors.push("The selected file is empty (0 bytes).");
    return { valid: false, errors, warnings };
  }

  const ext = getFileExtension(file.name);
  const hasSupportedExt = EXTENSION_SET.has(ext);
  const hasSupportedMime = file.type ? MIME_SET.has(file.type.toLowerCase()) : false;
  const isGenericVideoMime = file.type.toLowerCase().startsWith("video/");

  if (!hasSupportedExt && !hasSupportedMime) {
    if (isGenericVideoMime) {
      warnings.push(
        `Uncommon container (${ext || file.type}). Compatibility depends on FFmpeg.wasm codec support.`,
      );
    } else {
      errors.push(
        `Unsupported file format${ext ? ` (.${ext})` : ""}. Supported formats: MP4, MOV, MKV, and WebM.`,
      );
    }
  } else if (ext === "mkv") {
    warnings.push(
      "MKV preview depends on browser codec support. Framecut will still attempt FFmpeg.wasm decoding during extraction.",
    );
  }

  if (file.size > 2 * 1024 * 1024 * 1024) {
    warnings.push(
      "Large file detected (> 2 GB). Browser memory limits may affect processing speed or stability.",
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Detects a normalized container label from a File object.
 */
export function detectVideoContainer(file: File): SupportedVideoContainer | string {
  const ext = getFileExtension(file.name);
  if (EXTENSION_SET.has(ext)) {
    return ext as SupportedVideoContainer;
  }

  switch (file.type.toLowerCase()) {
    case "video/mp4":
      return "mp4";
    case "video/quicktime":
      return "mov";
    case "video/x-matroska":
      return "mkv";
    case "video/webm":
      return "webm";
    default:
      return ext || "unknown";
  }
}

/**
 * Validates probed video metadata against application constraints:
 * - Valid positive duration and dimensions
 * - Maximum source frame rate: 60 FPS (checks average & nominal carefully for VFR)
 * - Known unsupported codecs flagged cleanly
 * - Source videos > 5 min accepted with a warning (trim window enforces 5 min)
 */
export function validateVideoMetadata(
  metadata: Pick<VideoMetadata, "durationSeconds" | "width" | "height"> & {
    frameRate?: number | null;
    nominalFrameRate?: number | null;
    averageFrameRate?: number | null;
    codec?: string | null;
    isVariableFrameRate?: boolean | null;
  },
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(metadata.durationSeconds) || metadata.durationSeconds <= 0) {
    errors.push("Could not determine a valid video duration.");
  }

  if (
    !Number.isFinite(metadata.width) ||
    !Number.isFinite(metadata.height) ||
    metadata.width <= 0 ||
    metadata.height <= 0
  ) {
    errors.push("Could not determine valid video dimensions.");
  }

  const effectiveFps =
    metadata.averageFrameRate ?? metadata.frameRate ?? metadata.nominalFrameRate ?? null;
  const maxCheckFps = Math.max(metadata.averageFrameRate ?? 0, metadata.frameRate ?? 0);

  if (effectiveFps !== null) {
    if (!Number.isFinite(effectiveFps) || effectiveFps <= 0) {
      warnings.push("Reported frame rate is invalid and could not be verified.");
    } else if (maxCheckFps > VIDEO_CONSTRAINTS.MAX_FRAME_RATE + 0.05) {
      errors.push(
        `Source frame rate (${maxCheckFps.toFixed(2)} FPS) exceeds the maximum supported ${VIDEO_CONSTRAINTS.MAX_FRAME_RATE} FPS.`,
      );
    }
  }

  if (
    metadata.nominalFrameRate !== null &&
    metadata.nominalFrameRate !== undefined &&
    metadata.nominalFrameRate > VIDEO_CONSTRAINTS.MAX_FRAME_RATE + 0.05 &&
    (metadata.averageFrameRate === null ||
      metadata.averageFrameRate === undefined ||
      metadata.averageFrameRate <= VIDEO_CONSTRAINTS.MAX_FRAME_RATE + 0.05)
  ) {
    warnings.push(
      `Nominal frame rate (${metadata.nominalFrameRate.toFixed(2)} FPS) exceeds 60 FPS, which is common on variable-frame-rate recordings. Actual decoded timestamps will be used.`,
    );
  }

  if (metadata.isVariableFrameRate === true) {
    warnings.push(
      "Variable-frame-rate (VFR) video detected. Framecut will name frames using actual decoded presentation timestamps.",
    );
  }

  if (metadata.codec && !KNOWN_SUPPORTED_CODECS.has(metadata.codec.toLowerCase())) {
    warnings.push(
      `Codec "${metadata.codec}" is uncommon in browser builds. Decoding may fail if unsupported by FFmpeg.wasm.`,
    );
  }

  if (metadata.durationSeconds > VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS) {
    warnings.push(
      `Video exceeds 5 minutes. Select a trim window up to 5 minutes (${VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS} seconds).`,
    );
  }

  if (metadata.width >= 3840 || metadata.height >= 2160) {
    warnings.push(
      `High-resolution video (${metadata.width}×${metadata.height}) detected. Frame extraction may require substantial browser RAM and processing time.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validates that the selected trim window is within bounds and does not exceed
 * the maximum allowed duration (5 minutes / 300 seconds) or 18,000 frames.
 */
export function validateTrimSettings(
  trim: TrimSettings,
  metadata: Pick<VideoMetadata, "durationSeconds"> & { frameRate?: number | null },
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const epsilon = 0.001;

  if (!Number.isFinite(trim.startSeconds) || trim.startSeconds < 0) {
    errors.push("Start time must be 00:00.000 or later.");
  }

  if (!Number.isFinite(trim.endSeconds) || trim.endSeconds <= 0) {
    errors.push("End time must be greater than 00:00.000.");
  }

  if (
    Number.isFinite(metadata.durationSeconds) &&
    metadata.durationSeconds > 0 &&
    trim.endSeconds > metadata.durationSeconds + epsilon
  ) {
    errors.push("End time cannot exceed the total video duration.");
  }

  if (trim.startSeconds >= trim.endSeconds) {
    errors.push("Start time must be strictly before end time.");
  }

  const selectedDuration = trim.endSeconds - trim.startSeconds;

  if (selectedDuration > VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS + epsilon) {
    errors.push(
      `Selected segment exceeds the ${VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS / 60}-minute maximum (${VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS}s).`,
    );
  }

  if (
    metadata.frameRate !== null &&
    metadata.frameRate !== undefined &&
    Number.isFinite(metadata.frameRate) &&
    metadata.frameRate > 0 &&
    selectedDuration > 0
  ) {
    const estimatedFrames = Math.ceil(selectedDuration * metadata.frameRate);
    if (estimatedFrames > VIDEO_CONSTRAINTS.MAX_EXTRACTED_FRAMES) {
      errors.push(
        `Estimated frame count (${estimatedFrames.toLocaleString("en-US")}) exceeds the ${VIDEO_CONSTRAINTS.MAX_EXTRACTED_FRAMES.toLocaleString("en-US")} frame limit.`,
      );
    } else if (estimatedFrames > 6000) {
      warnings.push(
        `High workload (~${estimatedFrames.toLocaleString("en-US")} frames). Extraction and ZIP packaging may take significant time and memory.`,
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validates the user-requested extraction FPS against application constraints
 * and the probed source video frame rate (without silently altering user input).
 */
export function validateExtractionFps(
  extractionFps: number | null,
  sourceFps: number | null,
  isVariableFrameRate: boolean | null = null,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (extractionFps === null) {
    return { valid: true, errors, warnings };
  }

  if (!Number.isFinite(extractionFps)) {
    errors.push("Enter a valid numeric extraction FPS value between 1 and 60.");
    return { valid: false, errors, warnings };
  }

  if (
    extractionFps < VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS ||
    extractionFps > VIDEO_CONSTRAINTS.MAX_FRAME_RATE
  ) {
    errors.push(
      `Extraction FPS must be between ${VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS} and ${VIDEO_CONSTRAINTS.MAX_FRAME_RATE}.`,
    );
  }

  if (sourceFps !== null && Number.isFinite(sourceFps) && sourceFps > 0) {
    if (extractionFps > sourceFps + 0.05) {
      errors.push(
        `Requested extraction rate (${extractionFps} FPS) exceeds the source video frame rate (${sourceFps.toFixed(sourceFps % 1 === 0 ? 0 : 2)} FPS). Framecut will not duplicate or invent frames.`,
      );
    }
  }

  if (isVariableFrameRate === true) {
    warnings.push(
      "Variable-frame-rate footage detected. Sampling uses actual decoded timestamps and will not duplicate frames if a second has fewer source frames than requested.",
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
