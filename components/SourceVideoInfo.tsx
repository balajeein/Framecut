"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { formatBitrate, formatFpsValue } from "@/engine/frame-sampler";
import { formatDuration } from "@/lib/file-utils";
import type { BrowserVideoInfo, VideoMetadata } from "@/types/video";

export type ProbeStatus = "idle" | "probing" | "probed" | "partial" | "failed";

export interface SourceVideoInfoProps {
  videoInfo: BrowserVideoInfo | null;
  probedMetadata: VideoMetadata | null;
  probeStatus: ProbeStatus;
  probeError?: string | null;
  isProcessing: boolean;
  onRetryProbe: () => void;
}

export function SourceVideoInfo({
  videoInfo,
  probedMetadata,
  probeStatus,
  probeError,
  isProcessing,
  onRetryProbe,
}: SourceVideoInfoProps) {
  const width = probedMetadata?.width || videoInfo?.width || 0;
  const height = probedMetadata?.height || videoInfo?.height || 0;
  const duration = probedMetadata?.durationSeconds || videoInfo?.durationSeconds || 0;

  const isProbing = probeStatus === "probing";

  const valueOr = (formatted: string | null) => formatted ?? (isProbing ? "…" : "Unknown");

  const items: Array<{ label: string; value: string; tone?: "vfr" | "cfr" }> = [
    {
      label: "Resolution",
      value: valueOr(width > 0 && height > 0 ? `${width} × ${height}` : null),
    },
    { label: "Duration", value: valueOr(duration > 0 ? formatDuration(duration) : null) },
    {
      label: "Nominal FPS",
      value: valueOr(
        probedMetadata?.nominalFrameRate !== null && probedMetadata?.nominalFrameRate !== undefined
          ? `${formatFpsValue(probedMetadata.nominalFrameRate)}`
          : null,
      ),
    },
    {
      label: "Average FPS",
      value: valueOr(
        probedMetadata?.averageFrameRate !== null && probedMetadata?.averageFrameRate !== undefined
          ? `${formatFpsValue(probedMetadata.averageFrameRate)}`
          : null,
      ),
    },
    {
      label: "Total frames",
      value: valueOr(
        probedMetadata?.frameCount !== null && probedMetadata?.frameCount !== undefined
          ? probedMetadata.frameCount.toLocaleString("en-US")
          : null,
      ),
    },
    {
      label: "Codec",
      value: valueOr(probedMetadata?.codec ? probedMetadata.codec.toUpperCase() : null),
    },
    { label: "Pixel format", value: valueOr(probedMetadata?.pixelFormat ?? null) },
    {
      label: "Bitrate",
      value: valueOr(probedMetadata?.bitrateBps ? formatBitrate(probedMetadata.bitrateBps) : null),
    },
    {
      label: "Timing",
      value: valueOr(
        probedMetadata?.isVariableFrameRate === true
          ? "Variable (VFR)"
          : probedMetadata?.isVariableFrameRate === false
            ? "Constant (CFR)"
            : null,
      ),
      tone:
        probedMetadata?.isVariableFrameRate === true
          ? "vfr"
          : probedMetadata?.isVariableFrameRate === false
            ? "cfr"
            : undefined,
    },
  ];

  return (
    <section aria-label="Source video information" className="mt-7 border-t border-hairline pt-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-semibold text-ink">Video Info</h2>

        <div className="flex items-center gap-2 text-[12px]">
          {probeStatus === "probing" && (
            <span className="anim-pulse-subtle inline-flex items-center gap-1.5 font-medium text-ink-muted">
              <Loader2 className="h-3 w-3 animate-spin text-brand" aria-hidden="true" />
              Reading...
            </span>
          )}
          {probeStatus === "probed" && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-success-text">
              <span className="h-2 w-2 rounded-full bg-led-green" aria-hidden="true" />
              Ready
            </span>
          )}
          {probeStatus === "partial" && (
            <span className="font-medium text-warning-text">Some info missing</span>
          )}
          {probeStatus === "failed" && (
            <>
              <span className="font-medium text-error-text">Couldn&apos;t read video</span>
              <button
                type="button"
                disabled={isProcessing}
                onClick={onRetryProbe}
                className="inline-flex items-center gap-1 font-semibold text-ink underline decoration-hairline-strong underline-offset-2 disabled:opacity-40"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Try Again
              </button>
            </>
          )}
        </div>
      </div>

      {/* Editorial borderless 3-column metadata grid */}
      <dl className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.label}>
            <dt className="text-[11.5px] font-medium text-ink-muted">{item.label}</dt>
            <dd
              className={[
                "mt-0.5 font-mono text-[13px] font-medium tabular-nums",
                item.value === "Unknown" || item.value === "…"
                  ? "text-ink-muted"
                  : item.tone === "vfr"
                    ? "text-warning-text"
                    : item.tone === "cfr"
                      ? "text-success-text"
                      : "text-ink",
              ].join(" ")}
            >
              {item.value}
            </dd>
          </div>
        ))}
      </dl>

      {probeStatus === "failed" && probeError && (
        <p className="mt-3 rounded-[10px] border border-error-border bg-error-bg px-3.5 py-2 text-[12px] font-medium text-error-text">
          {probeError}
        </p>
      )}
    </section>
  );
}
