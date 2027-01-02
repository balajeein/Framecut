"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ImageSequenceEditor } from "@/components/ImageSequenceEditor";
import { ImageSequenceUploader, type SelectedImageFile } from "@/components/ImageSequenceUploader";
import { VideoCreationResultPanel } from "@/components/VideoCreationResultPanel";
import { VideoCreationSettings } from "@/components/VideoCreationSettings";
import {
  removeSequenceItem,
  reorderSequenceItem,
  resetSequenceToAutoOrder,
  reverseSequence,
  sortImageSequence,
  validateVideoCreationFps,
} from "@/engine/image-sequence";
import { triggerBlobDownload } from "@/lib/download";
import { FramecutEngineError } from "@/lib/ffmpeg";
import { inspectImageFile } from "@/lib/image-inspect";
import { runVideoCreationPipeline } from "@/lib/video-creation-pipeline";
import {
  IMAGE_SEQUENCE_CONSTRAINTS,
  type GeneratedVideoResult,
  type ImageSequenceItem,
  type VideoCreationProgress,
  type VideoCreationSettings as VideoCreationSettingsValue,
  type VideoFpsPreset,
} from "@/types/video";

const DEFAULT_SETTINGS: VideoCreationSettingsValue = {
  fps: IMAGE_SEQUENCE_CONSTRAINTS.DEFAULT_FPS,
  resolutionPreset: IMAGE_SEQUENCE_CONSTRAINTS.DEFAULT_RESOLUTION,
  outputFormat: IMAGE_SEQUENCE_CONSTRAINTS.DEFAULT_FORMAT,
};

export function FramesToVideoWorkspace() {
  const [items, setItems] = useState<ImageSequenceItem[]>([]);
  const [thumbnailUrls, setThumbnailUrls] = useState<Map<string, string>>(() => new Map());
  const thumbnailUrlsRef = useRef<Map<string, string>>(new Map());
  const [isLoadingImages, setIsLoadingImages] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);

  const [settings, setSettings] = useState<VideoCreationSettingsValue>(DEFAULT_SETTINGS);
  const [fpsPreset, setFpsPreset] = useState<VideoFpsPreset>("24");
  const [customFpsInput, setCustomFpsInput] = useState("24");

  const [progress, setProgress] = useState<VideoCreationProgress | null>(null);
  const [result, setResult] = useState<GeneratedVideoResult | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const uploaderCardRef = useRef<HTMLDivElement | null>(null);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const flipOriginRectRef = useRef<DOMRect | null>(null);
  const flipRafRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

  const hasImages = items.length > 0;

  const isProcessing =
    progress !== null &&
    (progress.stage === "loading-images" ||
      progress.stage === "preparing-sequence" ||
      progress.stage === "initializing-encoder" ||
      progress.stage === "encoding" ||
      progress.stage === "finalizing");

  // Clean up all thumbnail object URLs and abort any active encoding/animation on unmount.
  useEffect(() => {
    const urls = thumbnailUrlsRef.current;
    return () => {
      abortControllerRef.current?.abort();
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
      if (flipRafRef.current !== null) {
        window.cancelAnimationFrame(flipRafRef.current);
      }
      for (const url of urls.values()) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  // FLIP animation: physically glide the centered uploader card into the sequence preview frame.
  useLayoutEffect(() => {
    if (!hasImages || !flipOriginRectRef.current || !previewViewportRef.current) return;

    const first = flipOriginRectRef.current;
    flipOriginRectRef.current = null;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const node = previewViewportRef.current;
    const last = node.getBoundingClientRect();
    if (last.width === 0 || last.height === 0) return;

    const dx = first.left - last.left;
    const dy = first.top - last.top;
    const sx = first.width / last.width;
    const sy = first.height / last.height;

    node.style.transition = "none";
    node.style.transformOrigin = "top left";
    node.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;

    node.getBoundingClientRect();

    flipRafRef.current = window.requestAnimationFrame(() => {
      node.style.transition = "transform 720ms cubic-bezier(0.22, 1, 0.36, 1)";
      node.style.transform = "translate3d(0px, 0px, 0) scale(1, 1)";
      flipRafRef.current = null;
    });
  }, [hasImages]);

  const fpsValidation = useMemo(() => validateVideoCreationFps(settings.fps), [settings.fps]);

  const handleFilesSelected = useCallback(
    async (selected: SelectedImageFile[]) => {
      setIsLoadingImages(true);
      setUploadErrors([]);
      setResult(null);

      const errors: string[] = [];
      const accepted: ImageSequenceItem[] = [];
      const newUrls = new Map<string, string>();

      for (let i = 0; i < selected.length; i += 1) {
        const entry = selected[i]!;
        try {
          const meta = await inspectImageFile(entry.file);
          const id = `${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 7)}`;
          const url = URL.createObjectURL(entry.file);
          newUrls.set(id, url);

          accepted.push({
            id,
            file: entry.file,
            fileName: entry.file.name,
            relativePath: entry.relativePath,
            format: meta.format,
            fileSize: entry.file.size,
            width: meta.width,
            height: meta.height,
            autoSortIndex: 0,
          });
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `"${entry.file.name}" couldn't be opened.`,
          );
        }
      }

      if (accepted.length > 0) {
        if (items.length === 0) {
          flipOriginRectRef.current = uploaderCardRef.current?.getBoundingClientRect() ?? null;
          setIsTransitioning(true);
          if (transitionTimerRef.current !== null) {
            window.clearTimeout(transitionTimerRef.current);
          }
          transitionTimerRef.current = window.setTimeout(() => {
            setIsTransitioning(false);
            transitionTimerRef.current = null;
            if (previewViewportRef.current) {
              previewViewportRef.current.style.transition = "";
              previewViewportRef.current.style.transform = "";
              previewViewportRef.current.style.transformOrigin = "";
            }
          }, 740);
        }
        for (const [id, url] of newUrls.entries()) {
          thumbnailUrlsRef.current.set(id, url);
        }
        setThumbnailUrls(new Map(thumbnailUrlsRef.current));
        setItems((prev) =>
          sortImageSequence([...prev, ...accepted]).map((item, idx) => ({
            ...item,
            autoSortIndex: idx,
          })),
        );
      }

      if (errors.length > 0) {
        setUploadErrors(errors);
      }

      setIsLoadingImages(false);
    },
    [items.length],
  );

  const handleReorder = useCallback((fromIndex: number, toIndex: number) => {
    setItems((prev) => reorderSequenceItem(prev, fromIndex, toIndex));
  }, []);

  const handleReverse = useCallback(() => {
    setItems((prev) => reverseSequence(prev));
  }, []);

  const handleResetOrder = useCallback(() => {
    setItems((prev) => resetSequenceToAutoOrder(prev));
  }, []);

  const handleRemoveItem = useCallback((id: string) => {
    const url = thumbnailUrlsRef.current.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      thumbnailUrlsRef.current.delete(id);
      setThumbnailUrls(new Map(thumbnailUrlsRef.current));
    }
    setItems((prev) => removeSequenceItem(prev, id));
  }, []);

  const handleClearAll = useCallback(() => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (flipRafRef.current !== null) {
      window.cancelAnimationFrame(flipRafRef.current);
      flipRafRef.current = null;
    }
    flipOriginRectRef.current = null;
    setIsTransitioning(false);
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    for (const url of thumbnailUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    thumbnailUrlsRef.current.clear();
    setThumbnailUrls(new Map());
    setItems([]);
    setUploadErrors([]);
    setProgress(null);
    setResult(null);
  }, []);

  const handleFpsPresetChange = useCallback(
    (preset: VideoFpsPreset) => {
      setFpsPreset(preset);
      if (preset === "custom") {
        const parsed = Number(customFpsInput.trim());
        setSettings((prev) => ({
          ...prev,
          fps: customFpsInput.trim() !== "" && Number.isFinite(parsed) ? parsed : NaN,
        }));
        return;
      }
      setSettings((prev) => ({ ...prev, fps: Number(preset) }));
    },
    [customFpsInput],
  );

  const handleCustomFpsInputChange = useCallback((raw: string) => {
    setCustomFpsInput(raw);
    const trimmed = raw.trim();
    const parsed = trimmed === "" ? NaN : Number(trimmed);
    setSettings((prev) => ({
      ...prev,
      fps: Number.isFinite(parsed) ? parsed : NaN,
    }));
  }, []);

  const handleCreateVideo = useCallback(async () => {
    if (items.length === 0 || !fpsValidation.valid || isProcessing) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setResult(null);

    try {
      const generated = await runVideoCreationPipeline({
        items,
        settings,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult(generated);
    } catch (error) {
      if (error instanceof FramecutEngineError && error.code === "CANCELLED") {
        setProgress({
          stage: "cancelled",
          percent: null,
          processedFrames: 0,
          totalFrames: items.length,
          message: "Stopped.",
        });
      } else {
        const message =
          error instanceof FramecutEngineError
            ? error.message
            : "Something went wrong. Please try again.";
        setProgress({
          stage: "error",
          percent: null,
          processedFrames: 0,
          totalFrames: items.length,
          message,
        });
      }
    } finally {
      abortControllerRef.current = null;
    }
  }, [fpsValidation.valid, isProcessing, items, settings]);

  const handleCancel = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleDownload = useCallback(() => {
    if (!result) return;
    triggerBlobDownload(result.blob, result.fileName);
  }, [result]);

  const handleCreateAnother = useCallback(() => {
    setResult(null);
    setProgress(null);
  }, []);

  return (
    <main
      className={[
        "workspace-stage-transition mx-auto w-full px-4 sm:px-6",
        hasImages
          ? "max-w-[1360px] py-6 lg:py-8"
          : "flex min-h-[calc(100vh-4rem)] max-w-[560px] items-center justify-center py-8",
      ].join(" ")}
    >
      {!hasImages ? (
        <ImageSequenceUploader
          cardRef={uploaderCardRef}
          onFilesSelected={handleFilesSelected}
          disabled={isProcessing || isTransitioning}
          isLoading={isLoadingImages}
          errorMessages={uploadErrors}
        />
      ) : (
        <div className="grid w-full grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_370px]">
          {/* Primary column */}
          <div className="flex min-w-0 flex-col gap-4">
            <div className="anim-workspace-meta">
              <ImageSequenceUploader
                compact
                onFilesSelected={handleFilesSelected}
                disabled={isProcessing}
                isLoading={isLoadingImages}
                errorMessages={uploadErrors}
              />
            </div>
            <ImageSequenceEditor
              items={items}
              thumbnailUrls={thumbnailUrls}
              previewFps={fpsValidation.valid ? settings.fps : 24}
              disabled={isProcessing}
              viewportRef={previewViewportRef}
              isMorphing={isTransitioning}
              onReorder={handleReorder}
              onReverse={handleReverse}
              onResetOrder={handleResetOrder}
              onRemoveItem={handleRemoveItem}
              onClearAll={handleClearAll}
            />

            <VideoCreationResultPanel
              progress={progress}
              result={result}
              onCancel={handleCancel}
              onDownload={handleDownload}
              onCreateAnother={handleCreateAnother}
            />
          </div>

          {/* Settings sidebar: slides in from right after images are selected */}
          <div className="anim-sidebar-enter min-w-0 lg:sticky lg:top-20 lg:self-start">
            <VideoCreationSettings
              items={items}
              value={settings}
              fpsPreset={fpsPreset}
              customFpsInput={customFpsInput}
              fpsValidation={fpsValidation}
              isProcessing={isProcessing}
              onFpsPresetChange={handleFpsPresetChange}
              onCustomFpsInputChange={handleCustomFpsInputChange}
              onChange={setSettings}
              onCreateVideo={handleCreateVideo}
            />
          </div>
        </div>
      )}
    </main>
  );
}
