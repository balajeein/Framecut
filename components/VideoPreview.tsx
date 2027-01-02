"use client";

import { useEffect, useRef, type ChangeEvent, type RefObject } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { formatBytes } from "@/lib/file-utils";
import { VIDEO_CONSTRAINTS, type BrowserVideoInfo, type VideoMetadata } from "@/types/video";

export interface VideoPreviewProps {
  previewUrl: string;
  file: File;
  videoInfo: BrowserVideoInfo | null;
  probedMetadata: VideoMetadata | null;
  isLoadingMetadata?: boolean;
  isProcessing?: boolean;
  mediaError: string | null;
  seekTarget: { time: number; seq: number } | null;
  embedded?: boolean;
  viewportRef?: RefObject<HTMLDivElement | null>;
  isMorphing?: boolean;
  replaceKey?: number;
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
  isLoadingMetadata = false,
  isProcessing = false,
  mediaError,
  seekTarget,
  viewportRef,
  isMorphing = false,
  replaceKey = 0,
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
    onMediaError("This video can't be previewed here.");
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

  return (
    <section aria-label="Video preview" className="w-full" aria-busy={isLoadingMetadata}>
      {/* Floating mac-window viewport */}
      <div
        ref={viewportRef}
        className="shadow-kb-window relative flex aspect-video max-h-[480px] w-full items-center justify-center overflow-hidden rounded-[18px] bg-[#1a1a1a] will-change-transform"
      >
        {isMorphing && (
          <div
            aria-hidden="true"
            className="anim-flip-ghost pointer-events-none absolute inset-0 z-20 rounded-[18px] border-2 border-dashed border-[#d6d6d6] bg-paper-card"
          />
        )}
        {mediaError ? (
          <div className="flex max-w-md flex-col items-center gap-3 px-6 py-8 text-center">
            <AlertTriangle className="h-5 w-5 text-[#e8b44c]" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="text-[14px] font-semibold text-white">Preview unavailable</h3>
              <p className="text-[12.5px] leading-relaxed text-[#c9cdc2]">{mediaError}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => replaceInputRef.current?.click()}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-4 text-[12px] font-semibold text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Replace Video
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={onClearFile}
                className="h-8 rounded-full bg-white/14 px-4 text-[12px] font-medium text-white transition-colors hover:bg-white/22 disabled:opacity-50"
              >
                Remove Video
              </button>
            </div>
          </div>
        ) : (
          <>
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
              className={[
                "h-full w-full object-contain",
                replaceKey > 0 ? "anim-preview-replace" : "",
              ].join(" ")}
            />

            {isLoadingMetadata && (
              <div
                aria-live="polite"
                className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#1a1a1a]/55"
              >
                <span className="inline-flex items-center gap-2 rounded-full border border-white/60 bg-paper-card/95 px-4 py-1.5 text-[12px] font-semibold text-ink shadow-kb-sm backdrop-blur-md">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" aria-hidden="true" />
                  Loading video...
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Crisp filename bar directly below video */}
      <div className="anim-workspace-meta mt-5 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1
            className="font-display truncate text-[20px] font-extrabold tracking-[-0.02em] text-ink sm:text-[22px]"
            title={file.name}
          >
            {file.name}
          </h1>
          <p className="mt-0.5 font-mono text-[12px] text-ink-muted tabular-nums">
            {containerLabel} · {formatBytes(file.size)}
          </p>
        </div>

        <div className="shrink-0">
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
            className="kb-btn-key inline-flex h-8.5 items-center gap-1.5 px-3.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RefreshCw className="h-3 w-3 text-ink-secondary" aria-hidden="true" />
            Replace Video
          </button>
        </div>
      </div>
    </section>
  );
}
