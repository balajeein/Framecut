import type { FrameOutputFormat, FrameTimestamp } from "@/types/video";
import { parseFrameTimestamps } from "@/engine/timestamp-parser";

/**
 * Maps output format identifiers to standard file extensions (without leading dot).
 */
export function getFrameFileExtension(format: FrameOutputFormat): string {
  switch (format) {
    case "jpeg":
      return "jpg";
    case "png":
      return "png";
    case "webp":
      return "webp";
  }
}

/**
 * Generates the base frame label (without file extension) from a parsed FrameTimestamp.
 *
 * Naming rules:
 * - Under 60 elapsed seconds: `S{elapsedSecond + 1}F{frameInSecond}`
 *   - 0.000s, frame 1 -> `S1F1`
 *   - 0.016s, frame 2 -> `S1F2`
 *   - 0.983s, frame 60 -> `S1F60`
 *   - 1.000s, frame 1 -> `S2F1`
 *   - 5.000s, frame 1 -> `S6F1`
 * - At or after 60 elapsed seconds: `M{minute}S{second}F{frameInSecond}`
 *   - 60.000s, frame 1 -> `M1S0F1`
 *   - 184.000s, frame 1 -> `M3S4F1`
 *   - 184.016s, frame 2 -> `M3S4F2`
 */
export function formatFrameBaseName(timestamp: FrameTimestamp): string {
  const frameNumber = Math.max(1, Math.floor(timestamp.frameInSecond));
  if (timestamp.elapsedSecondBucket < 60) {
    return `S${timestamp.elapsedSecondBucket + 1}F${frameNumber}`;
  }
  return `M${timestamp.minute}S${timestamp.second}F${frameNumber}`;
}

/**
 * Generates a single frame filename with extension.
 */
export function generateFrameFilename(
  timestamp: FrameTimestamp,
  format: FrameOutputFormat,
): string {
  const extension = getFrameFileExtension(format);
  return `${formatFrameBaseName(timestamp)}.${extension}`;
}

/**
 * Stateful sequential filename allocator that guarantees:
 * - Unique filenames (never emits duplicates or silently overwrites frames)
 * - Correct per-second 1-based frame counter resets
 * - VFR-safe bucket handling using actual decoded presentation timestamps
 * - Chronological naming across second and minute boundaries
 */
export class FrameFilenameGenerator {
  private readonly format: FrameOutputFormat;
  private readonly extension: string;
  private readonly usedNames = new Set<string>();
  private readonly bucketFrameCounts = new Map<number, number>();

  constructor(format: FrameOutputFormat) {
    this.format = format;
    this.extension = getFrameFileExtension(format);
  }

  /**
   * Allocates the next unique filename for a presentation timestamp (seconds from trim start).
   * When custom FPS sampling is active, pass `targetTimestampSeconds` as the first argument
   * so output filenames reflect the target sampling timeline, and pass the actual decoded
   * `sourceTimestampSeconds` for internal traceability/debugging.
   */
  next(
    relativePtsSeconds: number,
    sourceRelativePtsSeconds?: number,
  ): { fileName: string; timestamp: FrameTimestamp } {
    const clampedSeconds = Math.max(
      0,
      Number.isFinite(relativePtsSeconds) ? relativePtsSeconds : 0,
    );
    const elapsedSecondBucket = Math.floor(clampedSeconds + 1e-6);
    const minute = Math.floor(elapsedSecondBucket / 60);
    const second = elapsedSecondBucket % 60;

    let frameInSecond = (this.bucketFrameCounts.get(elapsedSecondBucket) ?? 0) + 1;
    let candidate = this.buildCandidate(elapsedSecondBucket, minute, second, frameInSecond);

    // Defensive collision guard: guarantee uniqueness even if caller reuses or reorders inputs.
    while (this.usedNames.has(candidate)) {
      frameInSecond += 1;
      candidate = this.buildCandidate(elapsedSecondBucket, minute, second, frameInSecond);
    }

    this.bucketFrameCounts.set(elapsedSecondBucket, frameInSecond);
    this.usedNames.add(candidate);

    return {
      fileName: candidate,
      timestamp: {
        relativeSeconds: clampedSeconds,
        sourceRelativeSeconds:
          sourceRelativePtsSeconds !== undefined
            ? Math.max(0, sourceRelativePtsSeconds)
            : clampedSeconds,
        elapsedSecondBucket,
        minute,
        second,
        frameInSecond,
      },
    };
  }

  private buildCandidate(
    elapsedSecondBucket: number,
    minute: number,
    second: number,
    frameInSecond: number,
  ): string {
    const base =
      elapsedSecondBucket < 60
        ? `S${elapsedSecondBucket + 1}F${frameInSecond}`
        : `M${minute}S${second}F${frameInSecond}`;
    return `${base}.${this.extension}`;
  }

  getFormat(): FrameOutputFormat {
    return this.format;
  }

  getAllocatedCount(): number {
    return this.usedNames.size;
  }
}

/**
 * Generates unique, chronologically ordered filenames for a complete array of
 * relative decoded presentation timestamps.
 */
export function generateFrameFilenames(
  relativePtsSeconds: readonly number[],
  format: FrameOutputFormat,
): Array<{ fileName: string; timestamp: FrameTimestamp }> {
  const timestamps = parseFrameTimestamps(relativePtsSeconds);
  const used = new Set<string>();
  const extension = getFrameFileExtension(format);

  return timestamps.map((timestamp) => {
    let frameInSecond = timestamp.frameInSecond;
    let candidate = `${formatFrameBaseName({ ...timestamp, frameInSecond })}.${extension}`;

    while (used.has(candidate)) {
      frameInSecond += 1;
      candidate = `${formatFrameBaseName({ ...timestamp, frameInSecond })}.${extension}`;
    }

    used.add(candidate);
    return {
      fileName: candidate,
      timestamp: { ...timestamp, frameInSecond },
    };
  });
}
