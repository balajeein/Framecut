"use client";

import { useEffect, useRef, type ChangeEvent } from "react";
import { AlertTriangle, FileVideo, RefreshCw } from "lucide-react";
import { formatBytes, formatDuration } from "@/lib/file-utils";
import { VIDEO_CONSTRAINTS, type BrowserVideoInfo, type VideoMetadata } from "@/types/video";

export interface VideoPreviewProps {
  previewUrl: string;
  file: File;
  videoInfo: BrowserVideoInfo | null;
  probedMetadata: VideoMetadata | null;
  isLoadingMetadata: boolean;
  isProcessing?: boolean;
  mediaError: string | null;
  seekTarget: { time: number; seq: number } | null;
  onMetadataLoaded: (durationSeconds: number, width: number, height: number) => void;
  onMediaError: (message: string) => void;
  onTimeUpdate: (currentTime: number) => void;
  onReplaceFile: (file: File) => void;
  onClearFile: () => void;
}

const ACCEPTED_INPUT = [
  ...VIDEO_CONSTRAINTS.SUPPORTED_EXTENSIONS.map((ext) => `.${ext}`),
  ...VIDEO_CONSTRAINTS.SUPPORTED_MIME_TYPES,
].join(",");

export function VideoPreview({
  previewUrl,
  file,
  videoInfo,
  probedMetadata,
  isLoadingMetadata,
  isProcessing = false,
  mediaError,
  seekTarget,
  onMetadataLoaded,
  onMediaError,
  onTimeUpdate,
  onReplaceFile,
  onClearFile,
}: VideoPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!seekTarget || !videoRef.current) return;
    const video = videoRef.current;
    if (Number.isFinite(seekTarget.time)) {
      const maxTime = Number.isFinite(video.duration) ? video.duration : seekTarget.time;
      video.currentTime = Math.max(0, Math.min(seekTarget.time, maxTime));
    }
  }, [seekTarget]);

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    onMetadataLoaded(video.duration, video.videoWidth, video.videoHeight);
  };

  const handleError = () => {
    onMediaError(
      "This browser could not decode the selected video for preview. Common causes include unsupported codecs (e.g., H.265/HEVC or certain MKV streams). Click Inspect with FFmpeg below to analyze and prepare it locally.",
    );
  };

  const handleReplaceChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextFile = event.target.files?.[0];
    event.target.value = "";
    if (nextFile) {
      onReplaceFile(nextFile);
    }
  };

  const containerLabel = (
    probedMetadata?.container ||
    videoInfo?.container ||
    "video"
  ).toUpperCase();
  const displayWidth = probedMetadata?.width || videoInfo?.width || 0;
  const displayHeight = probedMetadata?.height || videoInfo?.height || 0;
  const displayDuration = probedMetadata?.durationSeconds || videoInfo?.durationSeconds || 0;
  const displayFps = probedMetadata?.frameRate ?? videoInfo?.frameRate ?? null;

  const resolutionLabel =
    displayWidth > 0 && displayHeight > 0
      ? `${displayWidth} × ${displayHeight}`
      : isLoadingMetadata
        ? "Reading..."
        : "Unavailable";
  const durationLabel =
    displayDuration > 0
      ? formatDuration(displayDuration)
      : isLoadingMetadata
        ? "Reading..."
        : "Unavailable";
  const fpsLabel =
    displayFps !== null
      ? `${displayFps.toFixed(displayFps % 1 === 0 ? 0 : 2)} FPS${probedMetadata?.isVariableFrameRate ? " (VFR)" : ""}`
      : "Unknown";

  return (
    <section
      aria-label="Video preview"
      className="overflow-hidden rounded-xl border border-border-subtle bg-surface"
    >
      {/* Preview viewport */}
      <div className="relative flex aspect-video w-full items-center justify-center bg-black">
        {mediaError ? (
          <div className="flex max-w-md flex-col items-center gap-3 px-6 py-8 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-text-primary">Preview unavailable</h3>
              <p className="text-xs leading-relaxed text-text-secondary">{mediaError}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => replaceInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Choose Another Video
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={onClearFile}
                className="rounded-md border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary disabled:opacity-50"
              >
                Remove
              </button>
            </div>
          </div>
        ) : (
          <video
            ref={videoRef}
            key={previewUrl}
            src={previewUrl}
            controls
            playsInline
            preload="metadata"
            onLoadedMetadata={handleLoadedMetadata}
            onError={handleError}
            onTimeUpdate={(event) => onTimeUpdate(event.currentTarget.currentTime)}
            onSeeked={(event) => onTimeUpdate(event.currentTarget.currentTime)}
            className="h-full w-full object-contain"
          />
        )}
      </div>

      {/* File header & metadata bar */}
      <div className="flex flex-col gap-3 border-t border-border-subtle px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface-elevated text-text-secondary">
            <FileVideo className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-medium text-text-primary" title={file.name}>
                {file.name}
              </p>
              <span className="shrink-0 rounded border border-border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-secondary">
                {containerLabel}
              </span>
              {probedMetadata?.codec && (
                <span className="shrink-0 rounded border border-border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-muted uppercase">
                  {probedMetadata.codec}
                </span>
              )}
              {probedMetadata?.isVariableFrameRate && (
                <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300">
                  VFR
                </span>
              )}
            </div>
            <p className="font-mono text-xs text-text-muted tabular-nums">
              {formatBytes(file.size)}
              {probedMetadata?.pixelFormat ? ` · ${probedMetadata.pixelFormat}` : ""}
              {!probedMetadata?.pixelFormat && file.type ? ` · ${file.type}` : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={replaceInputRef}
            type="file"
            accept={ACCEPTED_INPUT}
            onChange={handleReplaceChange}
            disabled={isProcessing}
            className="sr-only"
            aria-hidden="true"
            tabIndex={-1}
          />
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => replaceInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Replace Video
          </button>
        </div>
      </div>

      {/* Technical metadata metrics */}
      <dl className="grid grid-cols-3 divide-x divide-border-subtle border-t border-border-subtle bg-canvas/40 text-xs">
        <div className="px-4 py-2.5">
          <dt className="text-[11px] font-medium tracking-wide text-text-muted uppercase">
            Duration
          </dt>
          <dd className="mt-0.5 font-mono text-text-primary tabular-nums">{durationLabel}</dd>
        </div>
        <div className="px-4 py-2.5">
          <dt className="text-[11px] font-medium tracking-wide text-text-muted uppercase">
            Resolution
          </dt>
          <dd className="mt-0.5 font-mono text-text-primary tabular-nums">{resolutionLabel}</dd>
        </div>
        <div className="px-4 py-2.5">
          <dt className="text-[11px] font-medium tracking-wide text-text-muted uppercase">
            Frame Rate
          </dt>
          <dd
            className={[
              "mt-0.5 font-mono tabular-nums",
              displayFps !== null ? "text-text-primary" : "text-text-secondary",
            ].join(" ")}
            title={
              probedMetadata
                ? `Nominal: ${probedMetadata.nominalFrameRate?.toFixed(3) ?? "unknown"} FPS · Average: ${probedMetadata.averageFrameRate?.toFixed(3) ?? "unknown"} FPS`
                : "Click Analyze Video or Extract Frames to probe exact FPS using FFmpeg.wasm."
            }
          >
            {fpsLabel}
          </dd>
        </div>
      </dl>
    </section>
  );
}
