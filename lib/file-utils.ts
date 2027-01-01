/**
 * Utility helpers for browser File API formatting, timestamp conversion,
 * and client-side download handling.
 */

/**
 * Extracts a lowercase file extension (without leading dot) from a filename.
 */
export function getFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return "";
  }
  return fileName.slice(lastDot + 1).toLowerCase();
}

/**
 * Formats byte counts into human-readable units (e.g., KB, MB, GB).
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;

  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value >= 100 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

/**
 * Formats seconds into a compact human-readable duration (MM:SS or HH:MM:SS).
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";

  const totalWholeSeconds = Math.floor(seconds);
  const hours = Math.floor(totalWholeSeconds / 3600);
  const minutes = Math.floor((totalWholeSeconds % 3600) / 60);
  const secs = totalWholeSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, "0");

  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(secs)}`;
  }
  return `${pad(minutes)}:${pad(secs)}`;
}

/**
 * Formats seconds with millisecond precision for trim inputs (MM:SS.mmm or HH:MM:SS.mmm).
 */
export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00.000";

  const totalMilliseconds = Math.round(seconds * 1000);
  const hours = Math.floor(totalMilliseconds / 3_600_000);
  const minutes = Math.floor((totalMilliseconds % 3_600_000) / 60_000);
  const secs = Math.floor((totalMilliseconds % 60_000) / 1000);
  const ms = totalMilliseconds % 1000;

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(n).padStart(3, "0");

  if (hours > 0) {
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)}.${pad3(ms)}`;
  }
  return `${pad2(minutes)}:${pad2(secs)}.${pad3(ms)}`;
}

/**
 * Parses a timestamp string into seconds.
 * Accepts: "SS", "SS.mmm", "MM:SS", "MM:SS.mmm", "HH:MM:SS", "HH:MM:SS.mmm".
 * Returns null if the input is not a valid non-negative timestamp.
 */
export function parseTimestamp(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject negative signs or invalid characters.
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,3})?$/.test(trimmed)) {
    return null;
  }

  const parts = trimmed.split(":");
  if (parts.length === 1) {
    const secs = Number(parts[0]);
    return Number.isFinite(secs) && secs >= 0 ? secs : null;
  }

  if (parts.length === 2) {
    const minutes = Number(parts[0]);
    const secs = Number(parts[1]);
    if (secs >= 60 || !Number.isFinite(minutes) || !Number.isFinite(secs)) {
      return null;
    }
    return minutes * 60 + secs;
  }

  if (parts.length === 3) {
    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);
    const secs = Number(parts[2]);
    if (
      minutes >= 60 ||
      secs >= 60 ||
      !Number.isFinite(hours) ||
      !Number.isFinite(minutes) ||
      !Number.isFinite(secs)
    ) {
      return null;
    }
    return hours * 3600 + minutes * 60 + secs;
  }

  return null;
}
