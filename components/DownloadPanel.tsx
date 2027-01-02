"use client";

import { CheckCircle2, Download, RotateCcw } from "lucide-react";
import { formatBytes } from "@/lib/file-utils";
import type { ExtractionArchiveResult } from "@/types/video";

export interface DownloadPanelProps {
  result: ExtractionArchiveResult | null;
  compact?: boolean;
  onDownload?: () => void;
  onReset?: () => void;
}

export function DownloadPanel({
  result,
  compact = false,
  onDownload,
  onReset,
}: DownloadPanelProps) {
  if (!result) {
    return null;
  }

  return (
    <section
      aria-label="Download extracted frames archive"
      className={[
        "rounded-[12px] border border-success-border bg-success-bg",
        compact
          ? "space-y-3 p-3.5"
          : "flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between",
      ].join(" ")}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold text-ink">{result.archiveFileName}</p>
          <p className="font-mono text-[11.5px] text-success-text tabular-nums">
            {result.frameCount.toLocaleString("en-US")} frames · {formatBytes(result.sizeBytes)}
            {result.savedDirectlyToDisk ? " · Saved" : ""}
          </p>
        </div>
      </div>

      <div className={compact ? "flex items-center gap-2" : "flex shrink-0 items-center gap-2"}>
        {!result.savedDirectlyToDisk && result.blob && (
          <button
            type="button"
            onClick={onDownload}
            className={[
              "kb-btn-dark inline-flex h-9 items-center justify-center gap-1.5 px-4 text-[12px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
              compact ? "flex-1" : "",
            ].join(" ")}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download ZIP
          </button>
        )}
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="kb-btn-key inline-flex h-9 items-center justify-center gap-1 px-3 text-[12px] font-semibold"
          >
            <RotateCcw className="h-3 w-3 text-ink-secondary" aria-hidden="true" />
            Reset
          </button>
        )}
      </div>
    </section>
  );
}
