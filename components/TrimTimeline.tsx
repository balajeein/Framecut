"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { AlertCircle, AlertTriangle, RotateCcw } from "lucide-react";
import { formatDuration, formatTimestamp, parseTimestamp } from "@/lib/file-utils";
import { VIDEO_CONSTRAINTS, type TrimSettings, type ValidationResult } from "@/types/video";

export interface TrimTimelineProps {
  durationSeconds: number;
  trim: TrimSettings;
  currentTime: number;
  disabled?: boolean;
  validation: ValidationResult;
  embedded?: boolean;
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
      setStartInputError("Use MM:SS.mmm");
      return;
    }
    setStartInputError(null);
    onTrimChange({ startSeconds: roundMs(parsed), endSeconds: trim.endSeconds });
  };

  const handleEndInputChange = (value: string) => {
    setEndDraft(value);
    const parsed = parseTimestamp(value);
    if (parsed === null) {
      setEndInputError("Use MM:SS.mmm");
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
    <section aria-label="Trim timeline" className="mt-6 border-t border-hairline pt-5">
      {/* Header row */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h2 className="text-[13.5px] font-semibold text-ink">Trim Video</h2>
          <span
            className={[
              "font-mono text-[12px] font-medium tabular-nums",
              hasErrors ? "text-error-text" : "text-ink-secondary",
            ].join(" ")}
          >
            {formatTimestamp(selectedDuration)} selected
          </span>
          <span className="hidden text-[12px] text-ink-muted sm:inline">max 5:00</span>
        </div>

        <button
          type="button"
          disabled={disabled || safeDuration <= 0}
          onClick={onReset}
          className="inline-flex items-center gap-1 text-[12px] font-medium text-ink-muted transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Reset
        </button>
      </div>

      {/* Interactive timeline track */}
      <div className="relative px-1.5 py-2 select-none">
        <div
          ref={trackRef}
          onPointerDown={handlePointerDown("playhead")}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={[
            "relative h-11 w-full touch-none rounded-[12px] border border-hairline bg-[#eaeaea] shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]",
            disabled || safeDuration <= 0 ? "cursor-not-allowed opacity-50" : "cursor-crosshair",
          ].join(" ")}
        >
          {/* Quiet ruler ticks */}
          <div className="pointer-events-none absolute inset-0 flex justify-between px-1">
            {Array.from({ length: 25 }, (_, i) => (
              <div
                key={i}
                className={[
                  "w-px self-start",
                  i % 4 === 0 ? "h-2.5 bg-hairline-strong" : "h-1.5 bg-hairline",
                ].join(" ")}
              />
            ))}
          </div>

          {/* Unselected subtle dim */}
          <div
            className="pointer-events-none absolute inset-y-0 left-0 rounded-l-[10px] bg-ink/5"
            style={{ width: `${startPercent}%` }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 right-0 rounded-r-[10px] bg-ink/5"
            style={{ width: `${Math.max(0, 100 - endPercent)}%` }}
          />

          {/* Selected botanical green band */}
          <div
            className={[
              "pointer-events-none absolute inset-y-0 border-y-2 transition-colors",
              exceedsMax || !validation.valid
                ? "border-error-text bg-error-bg/90"
                : "border-brand bg-brand-surface",
            ].join(" ")}
            style={{
              left: `${startPercent}%`,
              width: `${Math.max(0, endPercent - startPercent)}%`,
            }}
          />

          {/* Crisp ink playhead */}
          {safeDuration > 0 && (
            <div
              className="pointer-events-none absolute -top-1.5 -bottom-1.5 z-10 w-0.5 rounded-full bg-ink"
              style={{ left: `${playheadPercent}%` }}
            >
              <div className="absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-ink" />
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
              "absolute inset-y-0 z-20 flex w-3 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center rounded-[5px] shadow-kb-sm transition-transform hover:scale-x-110 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand",
              exceedsMax || !validation.valid ? "bg-error-text" : "bg-ink",
            ].join(" ")}
          >
            <span className="h-4 w-0.5 rounded-full bg-white/85" aria-hidden="true" />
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
              "absolute inset-y-0 z-20 flex w-3 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center rounded-[5px] shadow-kb-sm transition-transform hover:scale-x-110 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand",
              exceedsMax || !validation.valid ? "bg-error-text" : "bg-ink",
            ].join(" ")}
          >
            <span className="h-4 w-0.5 rounded-full bg-white/85" aria-hidden="true" />
          </button>
        </div>

        {/* Ruler labels underneath */}
        <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-ink-muted tabular-nums">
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
      </div>

      {/* Inline timestamp inputs */}
      <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-[156px_156px_1fr] sm:items-end">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor="trim-start-input" className="text-[11.5px] font-medium text-ink-muted">
              Start Time
            </label>
            <button
              type="button"
              disabled={disabled || safeDuration <= 0}
              onClick={handleSetIn}
              className="text-[11.5px] font-medium text-ink-secondary underline decoration-hairline-strong underline-offset-2 transition-colors hover:text-brand disabled:opacity-40"
            >
              Use playhead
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
              "w-full rounded-[8px] border bg-paper-card px-3 py-1.5 font-mono text-[13px] font-medium text-ink tabular-nums placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50",
              startInputError ? "border-error-text" : "border-hairline-strong",
            ].join(" ")}
          />
          {startInputError && <p className="mt-1 text-[11px] text-error-text">{startInputError}</p>}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor="trim-end-input" className="text-[11.5px] font-medium text-ink-muted">
              End Time
            </label>
            <button
              type="button"
              disabled={disabled || safeDuration <= 0}
              onClick={handleSetOut}
              className="text-[11.5px] font-medium text-ink-secondary underline decoration-hairline-strong underline-offset-2 transition-colors hover:text-brand disabled:opacity-40"
            >
              Use playhead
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
              "w-full rounded-[8px] border bg-paper-card px-3 py-1.5 font-mono text-[13px] font-medium text-ink tabular-nums placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50",
              endInputError ? "border-error-text" : "border-hairline-strong",
            ].join(" ")}
          />
          {endInputError && <p className="mt-1 text-[11px] text-error-text">{endInputError}</p>}
        </div>

        <p className="hidden pb-2 text-right font-mono text-[12px] text-ink-muted tabular-nums sm:block">
          Playhead {formatTimestamp(currentTime)}
        </p>
      </div>

      {validation.errors.length > 0 && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-[10px] border border-error-border bg-error-bg px-3.5 py-2.5 text-[12px] font-medium text-error-text"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            {validation.errors.map((err, i) => (
              <p key={`${i}-${err}`}>{err}</p>
            ))}
          </div>
        </div>
      )}

      {validation.errors.length === 0 && validation.warnings.length > 0 && (
        <div className="mt-3 flex items-start gap-2 rounded-[10px] border border-warning-border bg-warning-bg px-3.5 py-2.5 text-[12px] font-medium text-warning-text">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            {validation.warnings.map((warn, i) => (
              <p key={`${i}-${warn}`}>{warn}</p>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
