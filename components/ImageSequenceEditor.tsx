"use client";

import { useEffect, useState, type RefObject } from "react";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { formatBytes } from "@/lib/file-utils";
import { hasMixedDimensions } from "@/engine/image-sequence";
import type { ImageSequenceItem } from "@/types/video";

export interface ImageSequenceEditorProps {
  items: readonly ImageSequenceItem[];
  thumbnailUrls: ReadonlyMap<string, string>;
  previewFps: number;
  disabled?: boolean;
  viewportRef?: RefObject<HTMLDivElement | null>;
  isMorphing?: boolean;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onReverse: () => void;
  onResetOrder: () => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

export function ImageSequenceEditor({
  items,
  thumbnailUrls,
  previewFps,
  disabled = false,
  viewportRef,
  isMorphing = false,
  onReorder,
  onReverse,
  onResetOrder,
  onRemoveItem,
  onClearAll,
}: ImageSequenceEditorProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const safeIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;
  const currentItem = items[safeIndex];
  const currentUrl = currentItem ? thumbnailUrls.get(currentItem.id) : undefined;
  const totalBytes = items.reduce((sum, item) => sum + item.fileSize, 0);
  const mixedDims = hasMixedDimensions(items);

  useEffect(() => {
    if (!isPlaying || items.length <= 1) return;
    const safeFps = Math.max(1, Math.min(60, Number.isFinite(previewFps) ? previewFps : 24));
    const intervalMs = Math.max(16, Math.round(1000 / safeFps));

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % items.length);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isPlaying, items.length, previewFps]);

  const togglePlay = () => {
    if (items.length <= 1) return;
    setIsPlaying((prev) => !prev);
  };

  const stepBackward = () => {
    setIsPlaying(false);
    setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
  };

  const stepForward = () => {
    setIsPlaying(false);
    setActiveIndex((prev) => (prev + 1) % items.length);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Sequence Preview Player */}
      <section aria-label="Image sequence preview player" className="w-full">
        <div
          ref={viewportRef}
          className="shadow-kb-window relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-[16px] bg-[#1a1a1a] will-change-transform"
        >
          {isMorphing && (
            <div
              aria-hidden="true"
              className="anim-flip-ghost pointer-events-none absolute inset-0 z-20 rounded-[16px] border border-dashed border-hairline-strong bg-paper-card"
            />
          )}
          {currentUrl && currentItem ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={currentUrl}
              alt={`Frame ${safeIndex + 1}: ${currentItem.fileName}`}
              className="h-full w-full object-contain"
            />
          ) : (
            <span className="text-[12px] text-[#c9cdc2]">No frame preview available</span>
          )}

          {currentItem && (
            <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded-full bg-[#1a1a1a]/75 px-3 py-1 font-mono text-[11px] font-medium text-white backdrop-blur-sm">
              <span>
                #{safeIndex + 1} / {items.length}
              </span>
              <span className="text-white/40">·</span>
              <span className="max-w-[180px] truncate">{currentItem.fileName}</span>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous frame"
              disabled={items.length <= 1}
              onClick={stepBackward}
              className="kb-btn-key inline-flex h-8 w-8 items-center justify-center text-ink-secondary hover:text-ink disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              aria-label={isPlaying ? "Pause sequence preview" : "Play sequence preview"}
              disabled={items.length <= 1}
              onClick={togglePlay}
              className="kb-btn-dark inline-flex h-8 w-8 items-center justify-center disabled:opacity-40"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              aria-label="Next frame"
              disabled={items.length <= 1}
              onClick={stepForward}
              className="kb-btn-key inline-flex h-8 w-8 items-center justify-center text-ink-secondary hover:text-ink disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <input
            type="range"
            aria-label="Sequence frame scrubber"
            min={0}
            max={Math.max(0, items.length - 1)}
            value={safeIndex}
            disabled={items.length <= 1}
            onChange={(event) => {
              setIsPlaying(false);
              setActiveIndex(Number(event.target.value));
            }}
            className="editor-slider flex-1"
          />

          <span className="shrink-0 font-mono text-[12px] text-ink-muted tabular-nums">
            {Number.isFinite(previewFps) ? `${previewFps} FPS` : "—"}
          </span>
        </div>
      </section>

      {/* Open-canvas Sequence Thumbnail Editor */}
      <section
        aria-label="Image sequence editor"
        className="anim-workspace-reveal border-t border-hairline pt-5"
      >
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="text-[13.5px] font-semibold text-ink">Sequence</h2>
            <span className="font-mono text-[12px] text-ink-muted tabular-nums">
              {items.length} {items.length === 1 ? "image" : "images"} · {formatBytes(totalBytes)}
            </span>
            {mixedDims && (
              <span className="text-[12px] font-medium text-warning-text">Mixed sizes</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3.5 text-[12px]">
            <button
              type="button"
              disabled={disabled || items.length < 2}
              onClick={onReverse}
              className="inline-flex items-center gap-1 font-medium text-ink-secondary transition-colors hover:text-ink disabled:opacity-40"
            >
              <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
              Reverse
            </button>
            <button
              type="button"
              disabled={disabled || items.length < 2}
              onClick={onResetOrder}
              className="inline-flex items-center gap-1 font-medium text-ink-secondary transition-colors hover:text-ink disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Reset Order
            </button>
            <button
              type="button"
              disabled={disabled || items.length === 0}
              onClick={onClearAll}
              className="inline-flex items-center gap-1 font-medium text-error-text transition-opacity hover:opacity-80 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Clear All
            </button>
          </div>
        </div>

        <p className="mb-4 text-[12px] text-ink-muted">
          Sorted by name (frame1, frame2, frame10). Drag to reorder.
        </p>

        <div className="grid max-h-[440px] grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {items.map((item, index) => {
            const thumbUrl = thumbnailUrls.get(item.id);
            const isSelected = index === safeIndex;
            const isDropTarget = dropTargetIndex === index && draggedIndex !== index;

            return (
              <div
                key={item.id}
                draggable={!disabled}
                onClick={() => {
                  setIsPlaying(false);
                  setActiveIndex(index);
                }}
                onDragStart={(event) => {
                  setDraggedIndex(index);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(index));
                }}
                onDragOver={(event) => {
                  if (disabled || draggedIndex === null) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDropTargetIndex(index);
                }}
                onDragLeave={() => {
                  if (dropTargetIndex === index) setDropTargetIndex(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (disabled || draggedIndex === null) return;
                  onReorder(draggedIndex, index);
                  setDraggedIndex(null);
                  setDropTargetIndex(null);
                }}
                onDragEnd={() => {
                  setDraggedIndex(null);
                  setDropTargetIndex(null);
                }}
                className={[
                  "group relative flex cursor-pointer flex-col overflow-hidden rounded-[12px] border bg-paper-card shadow-kb-sm transition-all",
                  isDropTarget
                    ? "scale-[1.02] border-brand ring-2 ring-brand-surface"
                    : isSelected
                      ? "border-brand"
                      : "border-hairline hover:border-hairline-strong",
                  draggedIndex === index ? "opacity-45" : "",
                ].join(" ")}
              >
                <div className="relative aspect-video w-full overflow-hidden bg-[#1a1a1a]">
                  {thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl}
                      alt={item.fileName}
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[10.5px] text-[#c9cdc2]">
                      No preview
                    </div>
                  )}

                  <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded-full bg-paper/95 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink shadow-kb-sm">
                    <GripVertical className="h-2.5 w-2.5 text-ink-muted" aria-hidden="true" />
                    {index + 1}
                  </span>

                  <button
                    type="button"
                    aria-label={`Remove ${item.fileName}`}
                    disabled={disabled}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemoveItem(item.id);
                    }}
                    className="absolute top-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-paper/95 text-error-text opacity-0 shadow-kb-sm transition-opacity hover:bg-error-bg group-hover:opacity-100 focus:opacity-100 disabled:hidden"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-0.5 px-2.5 py-2">
                  <p
                    className="truncate text-[11.5px] font-semibold text-ink"
                    title={item.relativePath}
                  >
                    {item.fileName}
                  </p>
                  <p className="font-mono text-[10.5px] text-ink-muted tabular-nums">
                    {item.width}×{item.height}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
