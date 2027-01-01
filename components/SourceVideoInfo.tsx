"use client";

import { CheckCircle2, Info, Loader2, ScanSearch } from "lucide-react";
import { formatBitrate, formatFpsValue } from "@/engine/frame-sampler";
import { formatDuration } from "@/lib/file-utils";
import type { BrowserVideoInfo, VideoMetadata } from "@/types/video";

export interface SourceVideoInfoProps {
  videoInfo: BrowserVideoInfo | null;
  probedMetadata: VideoMetadata | null;
  isProbing: boolean;
  isProcessing: boolean;
  onAnalyzeVideo: () => void;
}

export function SourceVideoInfo({
  videoInfo,
  probedMetadata,
  isProbing,
  isProcessing,
  onAnalyzeVideo,
}: SourceVideoInfoProps) {
  const width = probedMetadata?.width || videoInfo?.width || 0;
  const height = probedMetadata?.height || videoInfo?.height || 0;
  const duration = probedMetadata?.durationSeconds || videoInfo?.durationSeconds || 0;

  const resolutionLabel = width > 0 && height > 0 ? `${width} × ${height}` : "Unknown";
  const durationLabel = duration > 0 ? formatDuration(duration) : "Unknown";

  const nominalFpsLabel =
    probedMetadata?.nominalFrameRate !== null && probedMetadata?.nominalFrameRate !== undefined
      ? `${formatFpsValue(probedMetadata.nominalFrameRate)} FPS`
      : "Unknown";

  const averageFpsLabel =
    probedMetadata?.averageFrameRate !== null && probedMetadata?.averageFrameRate !== undefined
      ? `${formatFpsValue(probedMetadata.averageFrameRate)} FPS`
      : "Unknown";

  const totalFramesLabel =
    probedMetadata?.frameCount !== null && probedMetadata?.frameCount !== undefined
      ? probedMetadata.frameCount.toLocaleString("en-US")
      : "Unknown";

  const codecLabel = probedMetadata?.codec ? probedMetadata.codec.toUpperCase() : "Unknown";
  const pixelFormatLabel = probedMetadata?.pixelFormat || "Unknown";
  const bitrateLabel = formatBitrate(probedMetadata?.bitrateBps);

  const frameRateModeLabel =
    probedMetadata?.isVariableFrameRate === true
      ? "Variable (VFR)"
      : probedMetadata?.isVariableFrameRate === false
        ? "Constant (CFR)"
        : "Unknown";

  const items: Array<{ label: string; value: string; highlight?: "vfr" | "cfr" }> = [
    { label: "Resolution", value: resolutionLabel },
    { label: "Duration", value: durationLabel },
    { label: "Nominal FPS", value: nominalFpsLabel },
    { label: "Average FPS", value: averageFpsLabel },
    { label: "Total Frames", value: totalFramesLabel },
    { label: "Video Codec", value: codecLabel },
    { label: "Pixel Format", value: pixelFormatLabel },
    { label: "Bitrate", value: bitrateLabel },
    {
      label: "Frame Rate Mode",
      value: frameRateModeLabel,
      highlight:
        probedMetadata?.isVariableFrameRate === true
          ? "vfr"
          : probedMetadata?.isVariableFrameRate === false
            ? "cfr"
            : undefined,
    },
  ];

  return (
    <section
      aria-label="Source video information"
      className="overflow-hidden rounded-xl border border-border-subtle bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 text-text-secondary" aria-hidden="true" />
          <h2 className="text-sm font-medium text-text-primary">Source Video Information</h2>
          {probedMetadata && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Probed
            </span>
          )}
        </div>

        {!probedMetadata && (
          <button
            type="button"
            disabled={isProbing || isProcessing}
            onClick={onAnalyzeVideo}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isProbing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Analyzing...
              </>
            ) : (
              <>
                <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />
                Inspect with FFmpeg
              </>
            )}
          </button>
        )}
      </div>

      <dl className="grid grid-cols-2 divide-y divide-border-subtle sm:grid-cols-3 lg:grid-cols-3">
        {items.map((item) => (
          <div
            key={item.label}
            className="border-r border-border-subtle px-4 py-2.5 last:border-r-0"
          >
            <dt className="text-[10px] font-medium tracking-wide text-text-muted uppercase">
              {item.label}
            </dt>
            <dd
              className={[
                "mt-0.5 font-mono text-xs tabular-nums",
                item.value === "Unknown"
                  ? "text-text-muted"
                  : item.highlight === "vfr"
                    ? "text-amber-300"
                    : item.highlight === "cfr"
                      ? "text-emerald-300"
                      : "text-text-primary",
              ].join(" ")}
            >
              {item.value}
            </dd>
          </div>
        ))}
      </dl>

      {!probedMetadata && (
        <p className="border-t border-border-subtle bg-canvas/40 px-4 py-2 text-[11px] text-text-muted">
          Browser preview only exposes duration and dimensions. Click{" "}
          <span className="text-text-secondary">Inspect with FFmpeg</span> (or start extraction) to
          read codec, FPS, bitrate, and VFR details locally.
        </p>
      )}
    </section>
  );
}
