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
    errors.push("This file is empty.");
    return { valid: false, errors, warnings };
  }

  const ext = getFileExtension(file.name);
  const hasSupportedExt = EXTENSION_SET.has(ext);
  const hasSupportedMime = file.type ? MIME_SET.has(file.type.toLowerCase()) : false;
  const isGenericVideoMime = file.type.toLowerCase().startsWith("video/");

  if (!hasSupportedExt && !hasSupportedMime) {
    if (isGenericVideoMime) {
      warnings.push("This video type may not play in your browser.");
    } else {
      errors.push("Please choose an MP4, MOV, MKV, or WebM video.");
    }
  } else if (ext === "mkv") {
    warnings.push("MKV videos may not preview here, but you can still extract frames.");
  }

  if (file.size > 2 * 1024 * 1024 * 1024) {
    warnings.push("This is a large file, so it may take a little longer.");
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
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
    errors.push("We couldn't read this video.");
  }

  if (
    !Number.isFinite(metadata.width) ||
    !Number.isFinite(metadata.height) ||
    metadata.width <= 0 ||
    metadata.height <= 0
  ) {
    errors.push("We couldn't read this video.");
  }

  const effectiveFps =
    metadata.averageFrameRate ?? metadata.frameRate ?? metadata.nominalFrameRate ?? null;
  const maxCheckFps = Math.max(metadata.averageFrameRate ?? 0, metadata.frameRate ?? 0);

  if (effectiveFps !== null) {
    if (!Number.isFinite(effectiveFps) || effectiveFps <= 0) {
      warnings.push("We couldn't read the frame rate.");
    } else if (maxCheckFps > VIDEO_CONSTRAINTS.MAX_FRAME_RATE + 0.05) {
      errors.push("Choose a video with 60 FPS or less.");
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
    warnings.push("Frame timing varies in this video.");
  }

  if (metadata.isVariableFrameRate === true) {
    warnings.push("Frame timing varies in this video.");
  }

  if (metadata.codec && !KNOWN_SUPPORTED_CODECS.has(metadata.codec.toLowerCase())) {
    warnings.push("This video type may not open properly.");
  }

  if (metadata.durationSeconds > VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS) {
    warnings.push("Your video is longer than 5 minutes. Choose a shorter part.");
  }

  if (metadata.width >= 3840 || metadata.height >= 2160) {
    warnings.push("High-resolution video may take longer.");
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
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
    errors.push("Please check your start time.");
  }

  if (!Number.isFinite(trim.endSeconds) || trim.endSeconds <= 0) {
    errors.push("Please check your end time.");
  }

  if (
    Number.isFinite(metadata.durationSeconds) &&
    metadata.durationSeconds > 0 &&
    trim.endSeconds > metadata.durationSeconds + epsilon
  ) {
    errors.push("End time is past the end of your video.");
  }

  if (trim.startSeconds >= trim.endSeconds) {
    errors.push("Please check your start and end times.");
  }

  const selectedDuration = trim.endSeconds - trim.startSeconds;

  if (selectedDuration > VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS + epsilon) {
    errors.push("Choose a part up to 5 minutes long.");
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
      errors.push("Too many frames. Choose a shorter part.");
    } else if (estimatedFrames > 6000) {
      warnings.push("Lots of frames — this may take a little while.");
    }
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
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
    errors.push("Enter a number between 1 and 60.");
    return { valid: false, errors, warnings };
  }

  if (
    extractionFps < VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS ||
    extractionFps > VIDEO_CONSTRAINTS.MAX_FRAME_RATE
  ) {
    errors.push("Choose a number between 1 and 60.");
  }

  if (sourceFps !== null && Number.isFinite(sourceFps) && sourceFps > 0) {
    if (extractionFps > sourceFps + 0.05) {
      errors.push("Choose a lower FPS than your video.");
    }
  }

  if (isVariableFrameRate === true) {
    warnings.push("Final frame count may vary slightly.");
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
  };
}
