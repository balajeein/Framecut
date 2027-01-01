"use client";

import { Archive, CheckCircle2, Download, RotateCcw } from "lucide-react";
import { formatBytes } from "@/lib/file-utils";
import type { ExtractionArchiveResult } from "@/types/video";

export interface DownloadPanelProps {
  result: ExtractionArchiveResult | null;
  onDownload?: () => void;
  onReset?: () => void;
}

export function DownloadPanel({ result, onDownload, onReset }: DownloadPanelProps) {
  if (!result) {
    return null;
  }

  return (
    <section
      aria-label="Download extracted frames archive"
      className="flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
          {result.savedDirectlyToDisk ? (
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Archive className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-text-primary">{result.archiveFileName}</p>
          <p className="font-mono text-xs text-text-secondary tabular-nums">
            {result.frameCount.toLocaleString("en-US")} frames · {formatBytes(result.sizeBytes)}
            {result.savedDirectlyToDisk ? " · Saved to disk" : ""}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Extract Again
          </button>
        )}
        {!result.savedDirectlyToDisk && result.blob && (
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download ZIP
          </button>
        )}
      </div>
    </section>
  );
}
