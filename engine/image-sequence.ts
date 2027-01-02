import { getFileExtension } from "@/lib/file-utils";
import {
  IMAGE_SEQUENCE_CONSTRAINTS,
  type ImageSequenceItem,
  type SupportedImageFormat,
  type ValidationResult,
  type VideoResolutionPreset,
} from "@/types/video";

const SUPPORTED_EXT_SET = new Set<string>(IMAGE_SEQUENCE_CONSTRAINTS.SUPPORTED_EXTENSIONS);
const SUPPORTED_MIME_SET = new Set<string>(IMAGE_SEQUENCE_CONSTRAINTS.SUPPORTED_MIME_TYPES);

const collator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

/**
 * Deterministic natural numeric comparison (e.g., frame1 < frame2 < frame10).
 * Falls back to strict UTF-16 code-unit order when strings compare equal under collation.
 */
export function naturalCompare(a: string, b: string): number {
  const cmp = collator.compare(a, b);
  if (cmp !== 0) return cmp;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Detects a normalized supported image format from a File object, or null if unsupported.
 */
export function detectImageFormat(file: Pick<File, "name" | "type">): SupportedImageFormat | null {
  const ext = getFileExtension(file.name);
  if (SUPPORTED_EXT_SET.has(ext)) {
    return ext as SupportedImageFormat;
  }

  switch (file.type.toLowerCase()) {
    case "image/jpeg":
      return "jpeg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return null;
  }
}

/**
 * Validates binary magic bytes to catch corrupted or renamed non-image files.
 */
export function validateImageMagicBytes(bytes: Uint8Array): SupportedImageFormat | null {
  if (bytes.byteLength < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }

  return null;
}

/**
 * Lightweight pre-validation of an image File before decoding its header/dimensions.
 */
export function validateImageFileBasic(
  file: Pick<File, "name" | "size" | "type">,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (file.size === 0) {
    errors.push(`"${file.name}" is empty.`);
    return { valid: false, errors, warnings };
  }

  const ext = getFileExtension(file.name);
  const supportedExt = SUPPORTED_EXT_SET.has(ext);
  const supportedMime = file.type ? SUPPORTED_MIME_SET.has(file.type.toLowerCase()) : false;

  if (!supportedExt && !supportedMime) {
    errors.push(`"${file.name}" isn't a supported image type.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Automatically sorts images using deterministic natural numeric filename ordering.
 * When two files share the same filename (e.g., inside nested subfolders), relative path
 * is used as the secondary sorting key.
 */
export function sortImageSequence<T extends Pick<ImageSequenceItem, "fileName" | "relativePath">>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    const byName = naturalCompare(a.fileName, b.fileName);
    if (byName !== 0) return byName;
    return naturalCompare(a.relativePath, b.relativePath);
  });
}

/**
 * Resets a sequence back to its deterministic automatic natural sort order.
 */
export function resetSequenceToAutoOrder(items: readonly ImageSequenceItem[]): ImageSequenceItem[] {
  return sortImageSequence(items).map((item, idx) => ({
    ...item,
    autoSortIndex: idx,
  }));
}

/**
 * Moves an item from `fromIndex` to `toIndex` without mutating the source array.
 */
export function reorderSequenceItem<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return [...items];
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Reverses the order of a sequence without mutating the source array.
 */
export function reverseSequence<T>(items: readonly T[]): T[] {
  return [...items].reverse();
}

/**
 * Removes an item by id from a sequence.
 */
export function removeSequenceItem(
  items: readonly ImageSequenceItem[],
  id: string,
): ImageSequenceItem[] {
  return items.filter((item) => item.id !== id);
}

/**
 * Rounds a positive dimension up to an even integer (required by yuv420p video encoders).
 */
export function ensureEvenDimension(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

/**
 * Resolves the target output canvas dimensions for a resolution preset.
 * "original" uses the first image in the sequence (rounded to even pixels for H.264/VP9).
 */
export function resolveOutputDimensions(
  preset: VideoResolutionPreset,
  items: readonly Pick<ImageSequenceItem, "width" | "height">[],
): { width: number; height: number } {
  switch (preset) {
    case "720p":
      return { width: 1280, height: 720 };
    case "1080p":
      return { width: 1920, height: 1080 };
    case "1440p":
      return { width: 2560, height: 1440 };
    case "4k":
      return { width: 3840, height: 2160 };
    case "original": {
      const first = items.find((i) => i.width > 0 && i.height > 0);
      if (!first) return { width: 1920, height: 1080 };
      return {
        width: ensureEvenDimension(first.width),
        height: ensureEvenDimension(first.height),
      };
    }
  }
}

/**
 * Returns true if the uploaded images do not all share the exact same dimensions.
 */
export function hasMixedDimensions(
  items: readonly Pick<ImageSequenceItem, "width" | "height">[],
): boolean {
  if (items.length <= 1) return false;
  const first = items[0]!;
  return items.some((item) => item.width !== first.width || item.height !== first.height);
}

/**
 * Calculates estimated output video duration in seconds (`imageCount / selectedFPS`).
 */
export function estimateSequenceDurationSeconds(imageCount: number, fps: number): number {
  if (!Number.isFinite(imageCount) || imageCount <= 0 || !Number.isFinite(fps) || fps <= 0) {
    return 0;
  }
  return imageCount / fps;
}

/**
 * Validates the selected output FPS for video creation (1–60 FPS).
 */
export function validateVideoCreationFps(fps: number): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(fps)) {
    errors.push("Enter a number between 1 and 60.");
    return { valid: false, errors, warnings };
  }

  if (fps < IMAGE_SEQUENCE_CONSTRAINTS.MIN_FPS || fps > IMAGE_SEQUENCE_CONSTRAINTS.MAX_FPS) {
    errors.push("Choose a number between 1 and 60.");
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Generates a meaningful download filename such as `Framecut_Sequence_24FPS.mp4`.
 */
export function buildGeneratedVideoFileName(fps: number, format: "mp4" | "webm"): string {
  const fpsLabel =
    Math.abs(fps - Math.round(fps)) < 0.005 ? String(Math.round(fps)) : fps.toFixed(2);
  return `Framecut_Sequence_${fpsLabel}FPS.${format}`;
}

/**
 * Estimates processing workload category for user guidance.
 */
export function estimateEncodingWorkload(
  frameCount: number,
  width: number,
  height: number,
): "Light" | "Moderate" | "Heavy" {
  const megapixelsTotal = (frameCount * width * height) / 1_000_000;
  if (megapixelsTotal > 1200 || frameCount > 1500) return "Heavy";
  if (megapixelsTotal > 250 || frameCount > 400) return "Moderate";
  return "Light";
}
