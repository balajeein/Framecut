import type { FrameTimestamp } from "@/types/video";

/**
 * Tolerance for snapping IEEE-754 floating-point drift at integer-second boundaries
 * (e.g., 0.9999995s -> bucket 1 / S2 instead of erroneously staying in bucket 0 / S1).
 * Chosen as 1 microsecond (1e-6 s), far smaller than any video frame interval
 * (60 FPS is ~16,667 microseconds; 1000 FPS is 1,000 microseconds).
 */
export const TIMESTAMP_BOUNDARY_EPSILON_SECONDS = 1e-6;

/**
 * Parses FFmpeg `showinfo` filter log lines and extracts decoded presentation timestamps
 * (`pts_time:<value>`) in emission order.
 *
 * Example line:
 *   [Parsed_showinfo_0 @ 0x...] n:   0 pts:      0 pts_time:0       duration:    512 ...
 */
export function parseShowinfoPtsLine(line: string): number | null {
  if (!line.includes("Parsed_showinfo") && !line.includes("showinfo")) {
    return null;
  }

  const match = /\bpts_time:(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|NOPTS)\b/i.exec(line);
  if (!match || !match[1] || match[1].toUpperCase() === "NOPTS") {
    return null;
  }

  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

/**
 * Parses raw `pts_time` values from multiple FFmpeg log lines.
 */
export function parseShowinfoLogs(lines: readonly string[]): number[] {
  const timestamps: number[] = [];
  for (const line of lines) {
    const pts = parseShowinfoPtsLine(line);
    if (pts !== null) {
      timestamps.push(pts);
    }
  }
  return timestamps;
}

/**
 * Computes the 0-based integer elapsed second bucket for a relative timestamp,
 * handling floating-point drift right below integer-second boundaries.
 */
export function getElapsedSecondBucket(relativeSeconds: number): number {
  const clamped = Math.max(0, Number.isFinite(relativeSeconds) ? relativeSeconds : 0);
  return Math.floor(clamped + TIMESTAMP_BOUNDARY_EPSILON_SECONDS);
}

/**
 * Converts a sequence of decoded presentation timestamps (PTS, in seconds relative to
 * the start of the selected trim window) into structured FrameTimestamp entries.
 *
 * - Handles constant-frame-rate and variable-frame-rate (VFR) videos identically.
 * - Does not assume any fixed FPS or frame count per second.
 * - Frame numbering starts at 1 and resets whenever the elapsed second bucket changes.
 * - Frames sharing the same timestamp or second bucket receive incrementing numbers in
 *   decode/display order.
 */
export function parseFrameTimestamps(rawRelativePtsSeconds: readonly number[]): FrameTimestamp[] {
  const bucketCounters = new Map<number, number>();

  return rawRelativePtsSeconds.map((rawPts) => {
    const relativeSeconds = Math.max(0, Number.isFinite(rawPts) ? rawPts : 0);
    const elapsedSecondBucket = getElapsedSecondBucket(relativeSeconds);
    const minute = Math.floor(elapsedSecondBucket / 60);
    const second = elapsedSecondBucket % 60;

    const frameInSecond = (bucketCounters.get(elapsedSecondBucket) ?? 0) + 1;
    bucketCounters.set(elapsedSecondBucket, frameInSecond);

    return {
      relativeSeconds,
      elapsedSecondBucket,
      minute,
      second,
      frameInSecond,
    };
  });
}

/**
 * Normalizes absolute source PTS values to be relative to the selected trim start time,
 * clamping tiny negative rounding residuals to 0.
 */
export function normalizeRelativeTimestamps(
  absolutePtsSeconds: readonly number[],
  trimStartSeconds: number,
): number[] {
  return absolutePtsSeconds.map((pts) => {
    const relative = pts - trimStartSeconds;
    return Math.abs(relative) <= TIMESTAMP_BOUNDARY_EPSILON_SECONDS ? 0 : Math.max(0, relative);
  });
}
