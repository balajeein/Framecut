"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";
import type {
  ProcessingProgress as ProcessingProgressState,
  ProcessingStatus,
} from "@/types/video";

export interface ProcessingProgressProps {
  progress: ProcessingProgressState | null;
  compact?: boolean;
  onCancel?: () => void;
}

const STAGE_LABELS: Record<ProcessingStatus, string> = {
  idle: "Idle",
  "loading-engine": "Getting things ready...",
  probing: "Reading your video...",
  extracting: "Extracting frames...",
  packaging: "Creating your ZIP...",
  completed: "Your frames are ready!",
  cancelled: "Frame extraction stopped.",
  error: "Something went wrong.",
};

function formatEta(seconds: number): string {
  if (seconds < 60) return `~${seconds}s left`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `~${mins}m ${secs}s left`;
}

export function ProcessingProgress({
  progress,
  compact = false,
  onCancel,
}: ProcessingProgressProps) {
  if (!progress || progress.stage === "idle") {
    return null;
  }

  const isRunning =
    progress.stage === "loading-engine" ||
    progress.stage === "probing" ||
    progress.stage === "extracting" ||
    progress.stage === "packaging";

  const hasKnownPercent = progress.percent !== null && Number.isFinite(progress.percent);
  const clampedPercent = hasKnownPercent ? Math.max(0, Math.min(100, progress.percent!)) : null;

  const tone =
    progress.stage === "error"
      ? "border-error-border bg-error-bg"
      : progress.stage === "completed"
        ? "border-success-border bg-success-bg"
        : progress.stage === "cancelled"
          ? "border-warning-border bg-warning-bg"
          : "border-hairline bg-paper-muted";

  const barTone =
    progress.stage === "error"
      ? "bg-error-text"
      : progress.stage === "cancelled"
        ? "bg-warning-text"
        : "bg-brand";

  return (
    <section
      aria-label="Extraction progress"
      aria-live="polite"
      className={["rounded-[12px] border", compact ? "p-3" : "p-4", tone].join(" ")}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {progress.stage === "completed" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          ) : progress.stage === "error" || progress.stage === "cancelled" ? (
            <AlertCircle
              className={[
                "mt-0.5 h-4 w-4 shrink-0",
                progress.stage === "error" ? "text-error-text" : "text-warning-text",
              ].join(" ")}
              aria-hidden="true"
            />
          ) : null}

          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-semibold text-ink">
              {STAGE_LABELS[progress.stage]}
            </p>
            <p className="truncate text-[12px] text-ink-secondary">{progress.message}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {clampedPercent !== null && (
            <span className="font-mono text-[12px] font-medium text-ink tabular-nums">
              {clampedPercent.toFixed(0)}%
            </span>
          )}
          {isRunning && onCancel && !compact && (
            <button
              type="button"
              onClick={onCancel}
              className="kb-btn-key inline-flex h-7 items-center gap-1 px-2.5 text-[11.5px] font-semibold text-ink-secondary hover:text-error-text"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              Cancel
            </button>
          )}
        </div>
      </div>

      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#e6e6e6] shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]">
        {clampedPercent !== null ? (
          <div
            className={["h-full rounded-full transition-[width] duration-200", barTone].join(" ")}
            style={{ width: `${clampedPercent}%` }}
          />
        ) : isRunning ? (
          <div className="anim-progress-shimmer h-full w-1/3 rounded-full bg-brand" />
        ) : null}
      </div>

      {(progress.processedFrames > 0 ||
        progress.estimatedTotalFrames !== undefined ||
        progress.etaSeconds !== undefined) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11.5px] text-ink-muted tabular-nums">
          <span>
            {progress.processedFrames.toLocaleString("en-US")}
            {progress.estimatedTotalFrames !== undefined
              ? ` / ${progress.estimatedTotalFrames.toLocaleString("en-US")}`
              : ""}{" "}
            frames
          </span>
          {isRunning && progress.etaSeconds !== undefined && (
            <span>{formatEta(progress.etaSeconds)}</span>
          )}
        </div>
      )}
    </section>
  );
}
