"use client";

import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";
import type {
  ProcessingProgress as ProcessingProgressState,
  ProcessingStatus,
} from "@/types/video";

export interface ProcessingProgressProps {
  progress: ProcessingProgressState | null;
  onCancel?: () => void;
}

const STAGE_LABELS: Record<ProcessingStatus, string> = {
  idle: "Idle",
  "loading-engine": "Initializing video engine",
  probing: "Analyzing video",
  extracting: "Extracting frames",
  packaging: "Packaging ZIP archive",
  completed: "Extraction completed",
  cancelled: "Extraction cancelled",
  error: "Extraction failed",
};

function formatEta(seconds: number): string {
  if (seconds < 60) return `~${seconds}s remaining`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `~${mins}m ${secs}s remaining`;
}

export function ProcessingProgress({ progress, onCancel }: ProcessingProgressProps) {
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

  return (
    <section
      aria-label="Extraction progress"
      aria-live="polite"
      className={[
        "rounded-xl border bg-surface p-4",
        progress.stage === "error"
          ? "border-red-500/40"
          : progress.stage === "completed"
            ? "border-emerald-500/30"
            : progress.stage === "cancelled"
              ? "border-amber-500/30"
              : "border-border-subtle",
      ].join(" ")}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {isRunning && (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden="true" />
          )}
          {progress.stage === "completed" && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
          {progress.stage === "cancelled" && (
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          )}
          {progress.stage === "error" && (
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          )}

          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-text-primary">
              {STAGE_LABELS[progress.stage]}
            </p>
            <p className="truncate text-xs text-text-secondary">{progress.message}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {clampedPercent !== null && (
            <span className="font-mono text-xs text-text-primary tabular-nums">
              {clampedPercent.toFixed(0)}%
            </span>
          )}
          {isRunning && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text-secondary transition-colors hover:border-red-500/50 hover:text-red-300"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Progress bar (indeterminate pulse when total work is genuinely unknown) */}
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-canvas">
        {clampedPercent !== null ? (
          <div
            className={[
              "h-full rounded-full transition-[width] duration-200",
              progress.stage === "error"
                ? "bg-red-500"
                : progress.stage === "cancelled"
                  ? "bg-amber-500"
                  : progress.stage === "completed"
                    ? "bg-emerald-500"
                    : "bg-accent",
            ].join(" ")}
            style={{ width: `${clampedPercent}%` }}
          />
        ) : isRunning ? (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-accent/80" />
        ) : null}
      </div>

      {(progress.processedFrames > 0 ||
        progress.estimatedTotalFrames !== undefined ||
        progress.etaSeconds !== undefined) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-text-muted tabular-nums">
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
