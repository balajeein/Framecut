"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { AlertCircle, AlertTriangle, RotateCcw, Scissors } from "lucide-react";
import { formatDuration, formatTimestamp, parseTimestamp } from "@/lib/file-utils";
import { VIDEO_CONSTRAINTS, type TrimSettings, type ValidationResult } from "@/types/video";

export interface TrimTimelineProps {
  durationSeconds: number;
  trim: TrimSettings;
  currentTime: number;
  disabled?: boolean;
  validation: ValidationResult;
  onTrimChange: (trim: TrimSettings) => void;
  onSeek: (timeSeconds: number) => void;
  onReset: () => void;
}

type DragMode = "start" | "end" | "playhead" | null;

const MIN_GAP_SECONDS = 0.05;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundMs(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function TrimTimeline({
  durationSeconds,
  trim,
  currentTime,
  disabled = false,
  validation,
  onTrimChange,
  onSeek,
  onReset,
}: TrimTimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragMode, setDragMode] = useState<DragMode>(null);

  const [startDraft, setStartDraft] = useState<string | null>(null);
  const [endDraft, setEndDraft] = useState<string | null>(null);
  const [startInputError, setStartInputError] = useState<string | null>(null);
  const [endInputError, setEndInputError] = useState<string | null>(null);

  const displayedStart = startDraft ?? formatTimestamp(trim.startSeconds);
  const displayedEnd = endDraft ?? formatTimestamp(trim.endSeconds);

  const safeDuration =
    Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  const effectiveMinGap = Math.min(MIN_GAP_SECONDS, safeDuration > 0 ? safeDuration / 2 : 0);
  const maxTrim = VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS;

  const startPercent =
    safeDuration > 0 ? clamp((trim.startSeconds / safeDuration) * 100, 0, 100) : 0;
  const endPercent = safeDuration > 0 ? clamp((trim.endSeconds / safeDuration) * 100, 0, 100) : 100;
  const playheadPercent = safeDuration > 0 ? clamp((currentTime / safeDuration) * 100, 0, 100) : 0;
  const selectedDuration = Math.max(0, trim.endSeconds - trim.startSeconds);

  const timeFromClientX = useCallback(
    (clientX: number): number => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || safeDuration <= 0) return 0;
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      return roundMs(ratio * safeDuration);
    },
    [safeDuration],
  );

  const applyDraggedStart = useCallback(
    (rawTime: number) => {
      const maxStart = Math.max(0, trim.endSeconds - effectiveMinGap);
      // Enforce max 5-minute window while dragging start handle.
      const minStart = Math.max(0, trim.endSeconds - maxTrim);
      const nextStart = roundMs(clamp(rawTime, minStart, maxStart));
      onTrimChange({ startSeconds: nextStart, endSeconds: trim.endSeconds });
      onSeek(nextStart);
    },
    [effectiveMinGap, maxTrim, onSeek, onTrimChange, trim.endSeconds],
  );

  const applyDraggedEnd = useCallback(
    (rawTime: number) => {
      const minEnd = Math.min(safeDuration, trim.startSeconds + effectiveMinGap);
      // Enforce max 5-minute window while dragging end handle.
      const maxEnd = Math.min(safeDuration, trim.startSeconds + maxTrim);
      const nextEnd = roundMs(clamp(rawTime, minEnd, maxEnd));
      onTrimChange({ startSeconds: trim.startSeconds, endSeconds: nextEnd });
      onSeek(nextEnd);
    },
    [effectiveMinGap, maxTrim, onSeek, onTrimChange, safeDuration, trim.startSeconds],
  );

  const handlePointerDown = (mode: DragMode) => (event: PointerEvent<HTMLElement>) => {
    if (disabled || safeDuration <= 0 || !mode) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragMode(mode);

    const time = timeFromClientX(event.clientX);
    if (mode === "playhead") {
      onSeek(time);
    } else if (mode === "start") {
      applyDraggedStart(time);
    } else if (mode === "end") {
      applyDraggedEnd(time);
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!dragMode || disabled || safeDuration <= 0) return;
    const time = timeFromClientX(event.clientX);
    if (dragMode === "start") {
      applyDraggedStart(time);
    } else if (dragMode === "end") {
      applyDraggedEnd(time);
    } else if (dragMode === "playhead") {
      onSeek(time);
    }
  };

  const handlePointerUp = (event: PointerEvent<HTMLElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragMode(null);
  };

  const handleHandleKeyDown =
    (handle: "start" | "end") => (event: KeyboardEvent<HTMLButtonElement>) => {
      if (disabled || safeDuration <= 0) return;
      const step = event.shiftKey ? 1 : 0.1;
      let delta = 0;

      if (event.key === "ArrowLeft") delta = -step;
      else if (event.key === "ArrowRight") delta = step;
      else if (event.key === "Home") {
        event.preventDefault();
        if (handle === "start") applyDraggedStart(0);
        else applyDraggedEnd(trim.startSeconds + effectiveMinGap);
        return;
      } else if (event.key === "End") {
        event.preventDefault();
        if (handle === "start") applyDraggedStart(trim.endSeconds - effectiveMinGap);
        else applyDraggedEnd(safeDuration);
        return;
      } else {
        return;
      }

      event.preventDefault();
      if (handle === "start") applyDraggedStart(trim.startSeconds + delta);
      else applyDraggedEnd(trim.endSeconds + delta);
    };

  const handleStartInputChange = (value: string) => {
    setStartDraft(value);
    const parsed = parseTimestamp(value);
    if (parsed === null) {
      setStartInputError("Use MM:SS.mmm or seconds");
      return;
    }
    setStartInputError(null);
    onTrimChange({ startSeconds: roundMs(parsed), endSeconds: trim.endSeconds });
  };

  const handleEndInputChange = (value: string) => {
    setEndDraft(value);
    const parsed = parseTimestamp(value);
    if (parsed === null) {
      setEndInputError("Use MM:SS.mmm or seconds");
      return;
    }
    setEndInputError(null);
    onTrimChange({ startSeconds: trim.startSeconds, endSeconds: roundMs(parsed) });
  };

  const handleSetIn = () => {
    if (disabled || safeDuration <= 0) return;
    const clampedStart = roundMs(
      clamp(currentTime, 0, Math.max(0, safeDuration - effectiveMinGap)),
    );
    // Keep end valid if user sets In past End.
    const nextEnd =
      clampedStart >= trim.endSeconds
        ? roundMs(Math.min(safeDuration, clampedStart + maxTrim))
        : trim.endSeconds;
    onTrimChange({ startSeconds: clampedStart, endSeconds: nextEnd });
  };

  const handleSetOut = () => {
    if (disabled || safeDuration <= 0) return;
    const clampedEnd = roundMs(clamp(currentTime, effectiveMinGap, safeDuration));
    const nextStart =
      clampedEnd <= trim.startSeconds
        ? roundMs(Math.max(0, clampedEnd - maxTrim))
        : trim.startSeconds;
    onTrimChange({ startSeconds: nextStart, endSeconds: clampedEnd });
  };

  const ticks = useMemo(() => {
    if (safeDuration <= 0) return [];
    const count = 6;
    return Array.from({ length: count + 1 }, (_, i) => {
      const percent = (i / count) * 100;
      const seconds = (i / count) * safeDuration;
      return { percent, label: formatDuration(seconds) };
    });
  }, [safeDuration]);

  const exceedsMax = selectedDuration > maxTrim + 0.001;
  const hasErrors = !validation.valid || Boolean(startInputError) || Boolean(endInputError);

  return (
    <section
      aria-label="Trim timeline"
      className="rounded-xl border border-border-subtle bg-surface p-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-2">
          <Scissors className="h-4 w-4 text-text-secondary" aria-hidden="true" />
          <h2 className="text-sm font-medium text-text-primary">Trim Segment</h2>
          <span className="rounded border border-border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-text-muted">
            Max {maxTrim / 60}:00
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={[
              "rounded-md border px-2 py-0.5 font-mono text-xs tabular-nums",
              hasErrors
                ? "border-red-500/40 bg-red-500/10 text-red-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
            ].join(" ")}
          >
            Selected: {formatTimestamp(selectedDuration)}
          </span>
          <button
            type="button"
            disabled={disabled || safeDuration <= 0}
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2.5 py-1 text-xs text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
            title="Reset trim selection"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      {/* Ruler labels */}
      <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-text-muted tabular-nums">
        {ticks.length > 0 ? (
          ticks.map((tick, index) => (
            <span
              key={tick.percent}
              className={
                index === 0
                  ? "text-left"
                  : index === ticks.length - 1
                    ? "text-right"
                    : "hidden sm:inline"
              }
            >
              {tick.label}
            </span>
          ))
        ) : (
          <>
            <span>00:00</span>
            <span>00:00</span>
          </>
        )}
      </div>

      {/* Interactive timeline track */}
      <div className="relative px-2 py-2 select-none">
        <div
          ref={trackRef}
          onPointerDown={handlePointerDown("playhead")}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={[
            "relative h-14 w-full touch-none rounded-lg border border-border-subtle bg-canvas",
            disabled || safeDuration <= 0 ? "cursor-not-allowed opacity-50" : "cursor-crosshair",
          ].join(" ")}
        >
          {/* Subtle ruler tick marks */}
          <div className="pointer-events-none absolute inset-0 flex justify-between px-0.5">
            {Array.from({ length: 25 }, (_, i) => (
              <div
                key={i}
                className={[
                  "w-px self-start bg-border-subtle",
                  i % 4 === 0 ? "h-3 bg-border-strong" : "h-1.5",
                ].join(" ")}
              />
            ))}
          </div>

          {/* Unselected dimmed regions */}
          <div
            className="pointer-events-none absolute inset-y-0 left-0 rounded-l-lg bg-black/55"
            style={{ width: `${startPercent}%` }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 right-0 rounded-r-lg bg-black/55"
            style={{ width: `${Math.max(0, 100 - endPercent)}%` }}
          />

          {/* Selected region highlight */}
          <div
            className={[
              "pointer-events-none absolute inset-y-0 border-y-2 transition-colors",
              exceedsMax || !validation.valid
                ? "border-red-500 bg-red-500/15"
                : "border-accent bg-accent/15",
            ].join(" ")}
            style={{
              left: `${startPercent}%`,
              width: `${Math.max(0, endPercent - startPercent)}%`,
            }}
          />

          {/* Playhead line */}
          {safeDuration > 0 && (
            <div
              className="pointer-events-none absolute -top-1.5 -bottom-1.5 z-10 w-0.5 bg-zinc-100"
              style={{ left: `${playheadPercent}%` }}
            >
              <div className="absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[1px] bg-zinc-100" />
            </div>
          )}

          {/* Start handle */}
          <button
            type="button"
            role="slider"
            aria-label="Trim start handle"
            aria-valuemin={0}
            aria-valuemax={Math.max(0, trim.endSeconds - effectiveMinGap)}
            aria-valuenow={trim.startSeconds}
            aria-valuetext={formatTimestamp(trim.startSeconds)}
            disabled={disabled || safeDuration <= 0}
            onPointerDown={handlePointerDown("start")}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleHandleKeyDown("start")}
            style={{ left: `${startPercent}%` }}
            className={[
              "absolute inset-y-0 z-20 flex w-4 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center rounded-l-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas",
              exceedsMax || !validation.valid
                ? "bg-red-500 text-white"
                : "bg-accent text-white hover:bg-accent-hover",
            ].join(" ")}
          >
            <span className="h-5 w-0.5 rounded-full bg-white/85" aria-hidden="true" />
          </button>

          {/* End handle */}
          <button
            type="button"
            role="slider"
            aria-label="Trim end handle"
            aria-valuemin={Math.min(safeDuration, trim.startSeconds + effectiveMinGap)}
            aria-valuemax={safeDuration}
            aria-valuenow={trim.endSeconds}
            aria-valuetext={formatTimestamp(trim.endSeconds)}
            disabled={disabled || safeDuration <= 0}
            onPointerDown={handlePointerDown("end")}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleHandleKeyDown("end")}
            style={{ left: `${endPercent}%` }}
            className={[
              "absolute inset-y-0 z-20 flex w-4 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center rounded-r-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas",
              exceedsMax || !validation.valid
                ? "bg-red-500 text-white"
                : "bg-accent text-white hover:bg-accent-hover",
            ].join(" ")}
          >
            <span className="h-5 w-0.5 rounded-full bg-white/85" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Precise timestamp inputs + Set In/Out controls */}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label
              htmlFor="trim-start-input"
              className="text-[11px] font-medium tracking-wide text-text-secondary uppercase"
            >
              Start Time
            </label>
            <button
              type="button"
              disabled={disabled || safeDuration <= 0}
              onClick={handleSetIn}
              className="text-[11px] font-medium text-accent transition-colors hover:text-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              Set from playhead
            </button>
          </div>
          <input
            id="trim-start-input"
            type="text"
            inputMode="decimal"
            disabled={disabled || safeDuration <= 0}
            value={displayedStart}
            onFocus={() => setStartDraft(formatTimestamp(trim.startSeconds))}
            onBlur={() => {
              setStartDraft(null);
              setStartInputError(null);
            }}
            onChange={(event) => handleStartInputChange(event.target.value)}
            placeholder="00:00.000"
            className={[
              "w-full rounded-md border bg-canvas px-3 py-1.5 font-mono text-sm text-text-primary tabular-nums placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
              startInputError ? "border-red-500/60" : "border-border-strong",
            ].join(" ")}
          />
          {startInputError && <p className="text-[11px] text-red-400">{startInputError}</p>}
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label
              htmlFor="trim-end-input"
              className="text-[11px] font-medium tracking-wide text-text-secondary uppercase"
            >
              End Time
            </label>
            <button
              type="button"
              disabled={disabled || safeDuration <= 0}
              onClick={handleSetOut}
              className="text-[11px] font-medium text-accent transition-colors hover:text-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              Set from playhead
            </button>
          </div>
          <input
            id="trim-end-input"
            type="text"
            inputMode="decimal"
            disabled={disabled || safeDuration <= 0}
            value={displayedEnd}
            onFocus={() => setEndDraft(formatTimestamp(trim.endSeconds))}
            onBlur={() => {
              setEndDraft(null);
              setEndInputError(null);
            }}
            onChange={(event) => handleEndInputChange(event.target.value)}
            placeholder="00:10.000"
            className={[
              "w-full rounded-md border bg-canvas px-3 py-1.5 font-mono text-sm text-text-primary tabular-nums placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
              endInputError ? "border-red-500/60" : "border-border-strong",
            ].join(" ")}
          />
          {endInputError && <p className="text-[11px] text-red-400">{endInputError}</p>}
        </div>

        <div className="flex flex-col justify-end rounded-md border border-border-subtle bg-canvas/60 px-3 py-1.5 text-xs">
          <span className="text-[10px] font-medium tracking-wide text-text-muted uppercase">
            Playhead
          </span>
          <span className="font-mono text-text-secondary tabular-nums">
            {formatTimestamp(currentTime)}
          </span>
        </div>
      </div>

      {/* Validation feedback */}
      {validation.errors.length > 0 && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
          <div className="space-y-0.5">
            {validation.errors.map((err) => (
              <p key={err}>{err}</p>
            ))}
          </div>
        </div>
      )}

      {validation.errors.length === 0 && validation.warnings.length > 0 && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <AlertTriangle
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400"
            aria-hidden="true"
          />
          <div className="space-y-0.5">
            {validation.warnings.map((warn) => (
              <p key={warn}>{warn}</p>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
