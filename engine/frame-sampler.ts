import {
  VIDEO_CONSTRAINTS,
  type FrameSamplingResult,
  type SampledFrameSelection,
} from "@/types/video";

const TARGET_BOUNDARY_EPSILON = 1e-6;

/**
 * Generates evenly spaced target sampling timestamps `k / targetFps` inside the
 * half-open interval `[0, durationSeconds)`.
 *
 * Example: `durationSeconds = 1.0, targetFps = 24` -> exactly 24 timestamps:
 * `0/24, 1/24, 2/24, ..., 23/24`.
 */
export function buildTargetTimestamps(durationSeconds: number, targetFps: number): number[] {
  if (
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0 ||
    !Number.isFinite(targetFps) ||
    targetFps <= 0
  ) {
    return [];
  }

  const targets: number[] = [];
  for (let k = 0; ; k += 1) {
    const t = k / targetFps;
    if (t >= durationSeconds - TARGET_BOUNDARY_EPSILON) {
      break;
    }
    targets.push(t);
  }
  return targets;
}

/**
 * Selects distinct original source frames that best match evenly distributed target
 * sampling timestamps for the requested extraction FPS.
 *
 * Algorithm guarantees:
 * - Never duplicates or reuses a source frame.
 * - Never interpolates or synthesizes artificial frames.
 * - Distributes uneven ratios smoothly (e.g., 60 FPS -> 24 FPS alternates 2- and 3-frame gaps).
 * - Deterministic nearest-frame tie-breaking (prefers earlier frame on exact ties).
 * - Preserves strict chronological ordering.
 * - Handles variable-frame-rate (VFR) timestamps without assuming uniform spacing.
 * - Records both `sourceTimestampSeconds` (traceability) and `targetTimestampSeconds`
 *   (output filename timeline).
 *
 * Behavior when source has fewer distinct frames than target slots:
 * - Never duplicates frames to hit the target FPS.
 * - Selects up to the available distinct source frames in chronological order.
 * - Sets `insufficientSourceFrames: true` and populates `notes` explaining the shortfall.
 */
export function sampleFramesEvenly(
  sourceRelativePtsSeconds: readonly number[],
  trimDurationSeconds: number,
  requestedFps: number | null,
  options: {
    /** Optional global timeline offset (in seconds) when sampling a sub-batch window. */
    windowStartRelativeSeconds?: number;
    /** Optional global target slot index to start from when continuing across batches. */
    initialTargetIndex?: number;
    /** Global clip trim duration (used to compute exact target slots `k / requestedFps`). */
    totalTrimDurationSeconds?: number;
  } = {},
): FrameSamplingResult {
  const sourceCount = sourceRelativePtsSeconds.length;
  const windowStart = options.windowStartRelativeSeconds ?? 0;
  const totalDuration = options.totalTrimDurationSeconds ?? trimDurationSeconds;

  if (sourceCount === 0) {
    return {
      selections: [],
      requestedTargetCount:
        requestedFps !== null && trimDurationSeconds > 0
          ? Math.max(0, Math.ceil(trimDurationSeconds * requestedFps - TARGET_BOUNDARY_EPSILON))
          : 0,
      selectedCount: 0,
      sourceFrameCount: 0,
      insufficientSourceFrames: requestedFps !== null && trimDurationSeconds > 0,
      notes: ["No source frames were available in the selected window."],
    };
  }

  // Original FPS mode: preserve every single decoded frame verbatim.
  if (requestedFps === null) {
    const selections: SampledFrameSelection[] = sourceRelativePtsSeconds.map((pts, index) => ({
      sourceFrameIndex: index,
      sourceTimestampSeconds: pts,
      targetTimestampSeconds: pts,
      offsetErrorSeconds: 0,
    }));

    return {
      selections,
      requestedTargetCount: selections.length,
      selectedCount: selections.length,
      sourceFrameCount: sourceCount,
      insufficientSourceFrames: false,
      notes: [],
    };
  }

  if (
    !Number.isFinite(requestedFps) ||
    requestedFps < VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS ||
    requestedFps > VIDEO_CONSTRAINTS.MAX_FRAME_RATE
  ) {
    throw new Error(
      `Requested extraction FPS (${String(requestedFps)}) must be between ${VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS} and ${VIDEO_CONSTRAINTS.MAX_FRAME_RATE}.`,
    );
  }

  const windowEnd = windowStart + Math.max(0, trimDurationSeconds);
  const clampedEnd = Math.min(windowEnd, totalDuration);

  // Build global target slots `k / requestedFps` that fall inside `[windowStart, clampedEnd)`.
  const targets: number[] = [];
  const startK =
    options.initialTargetIndex !== undefined
      ? options.initialTargetIndex
      : Math.max(0, Math.ceil(windowStart * requestedFps - TARGET_BOUNDARY_EPSILON));

  for (let k = startK; ; k += 1) {
    const t = k / requestedFps;
    if (t >= clampedEnd - TARGET_BOUNDARY_EPSILON) {
      break;
    }
    if (t >= windowStart - TARGET_BOUNDARY_EPSILON) {
      targets.push(t);
    }
  }

  const selections: SampledFrameSelection[] = [];
  const notes: string[] = [];
  let cursor = 0;
  let unmatchedTargets = 0;

  for (let tIdx = 0; tIdx < targets.length; tIdx += 1) {
    if (cursor >= sourceCount) {
      unmatchedTargets += targets.length - tIdx;
      break;
    }

    const targetTime = targets[tIdx]!;
    let bestIdx = cursor;
    let bestErr = Math.abs(sourceRelativePtsSeconds[cursor]! - targetTime);

    // Monotonic nearest-frame search. Strictly `<` ensures exact ties pick the earlier frame.
    for (let j = cursor + 1; j < sourceCount; j += 1) {
      const err = Math.abs(sourceRelativePtsSeconds[j]! - targetTime);
      if (err < bestErr) {
        bestErr = err;
        bestIdx = j;
      } else {
        // Because source PTS is chronologically non-decreasing, distance only grows past the minimum.
        break;
      }
    }

    const sourceTime = sourceRelativePtsSeconds[bestIdx]!;
    selections.push({
      sourceFrameIndex: bestIdx,
      sourceTimestampSeconds: sourceTime,
      targetTimestampSeconds: targetTime,
      offsetErrorSeconds: bestErr,
    });

    // Advance strictly past the chosen source frame to guarantee zero duplicates.
    cursor = bestIdx + 1;
  }

  const insufficientSourceFrames = unmatchedTargets > 0 || selections.length < targets.length;
  if (insufficientSourceFrames) {
    notes.push(
      `Source contained ${sourceCount} distinct frame${sourceCount === 1 ? "" : "s"} for ${targets.length} target sampling slot${targets.length === 1 ? "" : "s"} at ${formatFpsValue(requestedFps)} FPS. Selected ${selections.length} unique frame${selections.length === 1 ? "" : "s"} without duplicating source frames.`,
    );
  }

  return {
    selections,
    requestedTargetCount: targets.length,
    selectedCount: selections.length,
    sourceFrameCount: sourceCount,
    insufficientSourceFrames,
    notes,
  };
}

/**
 * Computes an honest output frame count estimate for the UI summary.
 * Never fabricates exact values when source FPS is unknown or footage is VFR.
 */
export interface SamplingEstimate {
  estimatedSourceFrames: number | null;
  estimatedOutputFrames: number | null;
  reductionPercent: number | null;
  savedFrames: number | null;
  isApproximate: boolean;
}

export function estimateSampledOutput(
  trimDurationSeconds: number,
  sourceFps: number | null,
  requestedFps: number | null,
  isVariableFrameRate: boolean | null,
): SamplingEstimate {
  const safeDuration =
    Number.isFinite(trimDurationSeconds) && trimDurationSeconds > 0 ? trimDurationSeconds : 0;

  if (safeDuration <= 0) {
    return {
      estimatedSourceFrames: null,
      estimatedOutputFrames: null,
      reductionPercent: null,
      savedFrames: null,
      isApproximate: true,
    };
  }

  const hasSourceFps = sourceFps !== null && Number.isFinite(sourceFps) && sourceFps > 0;
  const estimatedSourceFrames = hasSourceFps ? Math.ceil(safeDuration * sourceFps!) : null;

  if (requestedFps === null) {
    return {
      estimatedSourceFrames,
      estimatedOutputFrames: estimatedSourceFrames,
      reductionPercent: estimatedSourceFrames !== null ? 0 : null,
      savedFrames: estimatedSourceFrames !== null ? 0 : null,
      isApproximate: isVariableFrameRate === true || !hasSourceFps,
    };
  }

  const targetCount = Math.max(0, Math.ceil(safeDuration * requestedFps - TARGET_BOUNDARY_EPSILON));
  const estimatedOutputFrames =
    estimatedSourceFrames !== null ? Math.min(targetCount, estimatedSourceFrames) : targetCount;

  const savedFrames =
    estimatedSourceFrames !== null
      ? Math.max(0, estimatedSourceFrames - estimatedOutputFrames)
      : null;
  const reductionPercent =
    estimatedSourceFrames !== null && estimatedSourceFrames > 0
      ? Math.max(0, Math.round((1 - estimatedOutputFrames / estimatedSourceFrames) * 100))
      : null;

  return {
    estimatedSourceFrames,
    estimatedOutputFrames,
    reductionPercent,
    savedFrames,
    isApproximate: isVariableFrameRate === true || !hasSourceFps,
  };
}

/**
 * Formats an FPS number cleanly (e.g., 24 -> "24", 29.97 -> "29.97", 23.976 -> "23.98").
 */
export function formatFpsValue(fps: number): string {
  if (!Number.isFinite(fps)) return "Unknown";
  if (Math.abs(fps - Math.round(fps)) < 0.005) return String(Math.round(fps));
  return fps.toFixed(2);
}

/**
 * Formats a bitrate in bits per second to Mbps / kbps.
 */
export function formatBitrate(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps) || bps <= 0) {
    return "Unknown";
  }
  if (bps >= 1_000_000) {
    const mbps = bps / 1_000_000;
    return `${mbps >= 100 ? mbps.toFixed(0) : mbps.toFixed(mbps >= 10 ? 1 : 2)} Mbps`;
  }
  return `${Math.round(bps / 1000)} kbps`;
}

/**
 * Builds an FFmpeg `select` filter expression selecting exact 0-based frame indices
 * within the trimmed input stream (e.g., `eq(n,0)+eq(n,2)+eq(n,5)`).
 * Compresses consecutive runs into `between(n,a,b)` to keep filter expressions compact.
 */
export function buildFFmpegSelectExpression(sortedFrameIndices: readonly number[]): string {
  if (sortedFrameIndices.length === 0) {
    return "0";
  }

  const parts: string[] = [];
  let runStart = sortedFrameIndices[0]!;
  let runEnd = runStart;

  for (let i = 1; i < sortedFrameIndices.length; i += 1) {
    const idx = sortedFrameIndices[i]!;
    if (idx === runEnd + 1) {
      runEnd = idx;
    } else {
      parts.push(
        runStart === runEnd ? `eq(n\\,${runStart})` : `between(n\\,${runStart}\\,${runEnd})`,
      );
      runStart = idx;
      runEnd = idx;
    }
  }

  parts.push(runStart === runEnd ? `eq(n\\,${runStart})` : `between(n\\,${runStart}\\,${runEnd})`);
  return parts.join("+");
}
