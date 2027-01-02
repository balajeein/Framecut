"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Download, RotateCcw, X } from "lucide-react";
import { formatBytes, formatTimestamp } from "@/lib/file-utils";
import type {
  GeneratedVideoResult,
  VideoCreationProgress,
  VideoCreationStatus,
} from "@/types/video";

export interface VideoCreationResultPanelProps {
  progress: VideoCreationProgress | null;
  result: GeneratedVideoResult | null;
  onCancel: () => void;
  onDownload: () => void;
  onCreateAnother: () => void;
}

const STAGE_LABELS: Record<VideoCreationStatus, string> = {
  idle: "Idle",
  "loading-images": "Getting images ready...",
  "preparing-sequence": "Arranging your frames...",
  "initializing-encoder": "Getting images ready...",
  encoding: "Creating your video...",
  finalizing: "Finishing up...",
  completed: "Your video is ready!",
  cancelled: "Stopped.",
  error: "Something went wrong.",
};

export function VideoCreationResultPanel({
  progress,
  result,
  onCancel,
  onDownload,
  onCreateAnother,
}: VideoCreationResultPanelProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!result) return;
    const url = URL.createObjectURL(result.blob);
    let active = true;
    Promise.resolve().then(() => {
      if (active) setPreviewUrl(url);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
      setPreviewUrl(null);
    };
  }, [result]);

  const isRunning =
    progress !== null &&
    (progress.stage === "loading-images" ||
      progress.stage === "preparing-sequence" ||
      progress.stage === "initializing-encoder" ||
      progress.stage === "encoding" ||
      progress.stage === "finalizing");

  const hasKnownPercent = progress?.percent !== null && progress?.percent !== undefined;

  return (
    <div className="space-y-4">
      {progress && progress.stage !== "idle" && (
        <section
          aria-label="Video creation progress"
          aria-live="polite"
          className={[
            "rounded-[16px] border p-4 shadow-kb-window",
            progress.stage === "error"
              ? "border-error-border bg-error-bg"
              : progress.stage === "completed"
                ? "border-success-border bg-success-bg"
                : progress.stage === "cancelled"
                  ? "border-warning-border bg-warning-bg"
                  : "border-hairline bg-paper-card",
          ].join(" ")}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {progress.stage === "completed" ? (
                <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-brand" aria-hidden="true" />
              ) : progress.stage === "error" || progress.stage === "cancelled" ? (
                <AlertCircle
                  className={[
                    "h-4.5 w-4.5 shrink-0",
                    progress.stage === "error" ? "text-error-text" : "text-warning-text",
                  ].join(" ")}
                  aria-hidden="true"
                />
              ) : null}

              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-ink">
                  {STAGE_LABELS[progress.stage]}
                </p>
                <p className="truncate text-[12px] text-ink-secondary">{progress.message}</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              {hasKnownPercent && (
                <span className="font-mono text-[12px] font-medium text-ink tabular-nums">
                  {Math.round(progress.percent!)}%
                </span>
              )}
              {isRunning && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="kb-btn-key inline-flex h-7 items-center gap-1 px-3 text-[11.5px] font-medium text-ink-secondary hover:text-error-text"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  Cancel
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#e6e6e6] shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]">
            {hasKnownPercent ? (
              <div
                className={[
                  "h-full rounded-full transition-[width] duration-200",
                  progress.stage === "error"
                    ? "bg-error-text"
                    : progress.stage === "cancelled"
                      ? "bg-warning-text"
                      : "bg-brand",
                ].join(" ")}
                style={{ width: `${Math.max(0, Math.min(100, progress.percent!))}%` }}
              />
            ) : isRunning ? (
              <div className="anim-progress-shimmer h-full w-1/3 rounded-full bg-brand" />
            ) : null}
          </div>
        </section>
      )}

      {result && (
        <section
          aria-label="Generated video output"
          className="overflow-hidden rounded-[20px] border border-success-border bg-paper-card shadow-kb-window"
        >
          {previewUrl && (
            <div className="aspect-video w-full bg-[#1a1a1a]">
              <video
                src={previewUrl}
                controls
                playsInline
                className="h-full w-full object-contain"
              />
            </div>
          )}

          <div className="flex flex-col gap-3 border-t border-success-border bg-success-bg p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold text-ink">{result.fileName}</p>
              <p className="font-mono text-[12px] text-success-text tabular-nums">
                {result.width}×{result.height} · {result.fps} FPS ·{" "}
                {formatTimestamp(result.durationSeconds)} · {formatBytes(result.sizeBytes)} ·{" "}
                {result.codec.toUpperCase()}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onCreateAnother}
                className="kb-btn-key inline-flex h-9 items-center gap-1.5 px-4 text-[12px] font-medium"
              >
                <RotateCcw className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
                Create Another
              </button>
              <button
                type="button"
                onClick={onDownload}
                className="kb-btn-accent inline-flex h-9 items-center gap-1.5 px-5 text-[12.5px] font-semibold"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download Video
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
