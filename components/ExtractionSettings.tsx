"use client";

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  HardDriveDownload,
  Loader2,
  Lock,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { estimateSampledOutput, formatFpsValue } from "@/engine/frame-sampler";
import { formatTimestamp } from "@/lib/file-utils";
import {
  VIDEO_CONSTRAINTS,
  type BrowserVideoInfo,
  type ExtractionFpsPreset,
  type ExtractionSettings as ExtractionSettingsValue,
  type FrameOutputFormat,
  type TrimSettings,
  type ValidationResult,
  type VideoMetadata,
  type WorkspaceState,
} from "@/types/video";

export interface ExtractionSettingsProps {
  value: ExtractionSettingsValue;
  fpsPreset: ExtractionFpsPreset;
  customFpsInput: string;
  fpsValidation: ValidationResult;
  workspaceState: WorkspaceState;
  videoInfo: BrowserVideoInfo | null;
  probedMetadata: VideoMetadata | null;
  trim: TrimSettings | null;
  isProcessing: boolean;
  isProbing: boolean;
  canDirectSave: boolean;
  directSaveEnabled: boolean;
  onDirectSaveChange: (enabled: boolean) => void;
  onChange: (settings: ExtractionSettingsValue) => void;
  onFpsPresetChange: (preset: ExtractionFpsPreset) => void;
  onCustomFpsInputChange: (raw: string) => void;
  onExtract: () => void;
}

const FORMAT_OPTIONS: { value: FrameOutputFormat; label: string; hint: string }[] = [
  { value: "jpeg", label: "JPEG", hint: "Smaller size" },
  { value: "png", label: "PNG", hint: "Lossless" },
  { value: "webp", label: "WebP", hint: "Modern" },
];

const FPS_PRESETS: { value: ExtractionFpsPreset; label: string; numericFps: number | null }[] = [
  { value: "original", label: "Original", numericFps: null },
  { value: "60", label: "60", numericFps: 60 },
  { value: "30", label: "30", numericFps: 30 },
  { value: "24", label: "24", numericFps: 24 },
  { value: "15", label: "15", numericFps: 15 },
  { value: "12", label: "12", numericFps: 12 },
  { value: "custom", label: "Custom", numericFps: null },
];

export function ExtractionSettings({
  value,
  fpsPreset,
  customFpsInput,
  fpsValidation,
  workspaceState,
  videoInfo,
  probedMetadata,
  trim,
  isProcessing,
  isProbing,
  canDirectSave,
  directSaveEnabled,
  onDirectSaveChange,
  onChange,
  onFpsPresetChange,
  onCustomFpsInputChange,
  onExtract,
}: ExtractionSettingsProps) {
  const isDisabled = workspaceState === "empty" || isProcessing;
  const isJpeg = value.outputFormat === "jpeg";
  const selectedDuration = trim ? Math.max(0, trim.endSeconds - trim.startSeconds) : 0;

  const sourceFps = probedMetadata?.frameRate ?? videoInfo?.frameRate ?? null;
  const hasSourceFps = sourceFps !== null && Number.isFinite(sourceFps) && sourceFps > 0;
  const isVfr = probedMetadata?.isVariableFrameRate ?? null;

  const estimate = estimateSampledOutput(selectedDuration, sourceFps, value.extractionFps, isVfr);

  const displayWidth = probedMetadata?.width || videoInfo?.width || 0;
  const displayHeight = probedMetadata?.height || videoInfo?.height || 0;
  const resolutionSummary =
    displayWidth > 0 && displayHeight > 0 ? `${displayWidth} × ${displayHeight}` : "—";

  const isReady = workspaceState === "ready";
  const canClickExtract = isReady && !isProcessing && !isProbing;
  const exampleExt = value.outputFormat === "jpeg" ? "jpg" : value.outputFormat;

  const requestedFpsLabel =
    value.extractionFps === null ? "Original FPS" : `${formatFpsValue(value.extractionFps)} FPS`;

  const exampleSecondFrame =
    value.extractionFps !== null ? Math.min(24, Math.max(1, Math.round(value.extractionFps))) : 23;

  return (
    <aside
      aria-label="Extraction settings"
      className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-text-secondary" aria-hidden="true" />
          <h2 className="text-sm font-medium text-text-primary">Extraction Settings</h2>
        </div>

        {isReady && !isProcessing && (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            Ready
          </span>
        )}
      </div>

      {/* Controls */}
      <div className={["flex-1 space-y-5 p-4", isDisabled ? "opacity-55" : ""].join(" ")}>
        {workspaceState === "empty" && (
          <p className="rounded-md border border-border-subtle bg-canvas px-3 py-2 text-xs text-text-muted">
            Upload a video to enable extraction controls.
          </p>
        )}

        {/* Extraction FPS */}
        <fieldset disabled={isDisabled} className="space-y-2">
          <div className="flex items-center justify-between">
            <legend className="text-xs font-medium text-text-secondary">Extraction FPS</legend>
            <span className="font-mono text-[11px] text-text-muted tabular-nums">
              {requestedFpsLabel}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1 rounded-lg border border-border-subtle bg-canvas p-1">
            {FPS_PRESETS.map((preset) => {
              const exceedsSource =
                preset.numericFps !== null &&
                hasSourceFps &&
                sourceFps !== null &&
                preset.numericFps > sourceFps + 0.05;
              const selected = fpsPreset === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={selected}
                  disabled={isDisabled || exceedsSource}
                  title={
                    exceedsSource && sourceFps !== null
                      ? `Exceeds source frame rate (${formatFpsValue(sourceFps)} FPS). Framecut does not duplicate frames.`
                      : undefined
                  }
                  onClick={() => onFpsPresetChange(preset.value)}
                  className={[
                    "rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-35",
                    preset.value === "original" ? "col-span-2" : "",
                    selected
                      ? "bg-surface-elevated text-text-primary shadow-sm ring-1 ring-border-strong"
                      : "text-text-muted hover:text-text-secondary",
                  ].join(" ")}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {fpsPreset === "custom" && (
            <div className="flex items-center gap-2 pt-1">
              <label htmlFor="custom-fps-input" className="text-[11px] text-text-secondary">
                Custom FPS
              </label>
              <input
                id="custom-fps-input"
                type="number"
                inputMode="decimal"
                min={VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS}
                max={VIDEO_CONSTRAINTS.MAX_FRAME_RATE}
                step="any"
                value={customFpsInput}
                disabled={isDisabled}
                onChange={(event) => onCustomFpsInputChange(event.target.value)}
                placeholder="1–60"
                className={[
                  "w-24 rounded-md border bg-canvas px-2.5 py-1 font-mono text-xs text-text-primary tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  !fpsValidation.valid ? "border-red-500/60" : "border-border-strong",
                ].join(" ")}
              />
              <span className="text-[11px] text-text-muted">
                Range: {VIDEO_CONSTRAINTS.MIN_EXTRACTION_FPS}–
                {hasSourceFps && sourceFps !== null
                  ? formatFpsValue(Math.min(sourceFps, VIDEO_CONSTRAINTS.MAX_FRAME_RATE))
                  : VIDEO_CONSTRAINTS.MAX_FRAME_RATE}
              </span>
            </div>
          )}

          {fpsValidation.errors.length > 0 && (
            <div
              role="alert"
              className="flex items-start gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-300"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                {fpsValidation.errors.map((err) => (
                  <p key={err}>{err}</p>
                ))}
              </div>
            </div>
          )}

          {fpsValidation.errors.length === 0 && fpsValidation.warnings.length > 0 && (
            <div className="flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                {fpsValidation.warnings.map((warn) => (
                  <p key={warn}>{warn}</p>
                ))}
              </div>
            </div>
          )}

          {value.extractionFps !== null && fpsValidation.errors.length === 0 && (
            <p className="text-[11px] leading-relaxed text-text-muted">
              Selects evenly distributed original frames using presentation timestamps. No frame
              duplication or interpolation.
            </p>
          )}
        </fieldset>

        {/* Image format */}
        <fieldset disabled={isDisabled} className="space-y-2 border-t border-border-subtle pt-4">
          <legend className="text-xs font-medium text-text-secondary">Output Format</legend>
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-border-subtle bg-canvas p-1">
            {FORMAT_OPTIONS.map((option) => {
              const selected = value.outputFormat === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  disabled={isDisabled}
                  onClick={() => onChange({ ...value, outputFormat: option.value })}
                  className={[
                    "flex flex-col items-center rounded-md px-2 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed",
                    selected
                      ? "bg-surface-elevated text-text-primary shadow-sm ring-1 ring-border-strong"
                      : "text-text-muted hover:text-text-secondary",
                  ].join(" ")}
                >
                  <span className="text-xs font-medium">{option.label}</span>
                  <span className="text-[10px] text-text-muted">{option.hint}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* JPEG quality slider */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="jpeg-quality-slider"
              className={[
                "text-xs font-medium",
                isJpeg && !isDisabled ? "text-text-secondary" : "text-text-muted",
              ].join(" ")}
            >
              JPEG Quality
            </label>
            <span
              className={[
                "font-mono text-xs tabular-nums",
                isJpeg && !isDisabled ? "text-text-primary" : "text-text-muted",
              ].join(" ")}
            >
              {value.quality}%
            </span>
          </div>

          <input
            id="jpeg-quality-slider"
            type="range"
            min={50}
            max={100}
            step={1}
            value={value.quality}
            disabled={isDisabled || !isJpeg}
            onChange={(event) => onChange({ ...value, quality: Number(event.target.value) })}
            className="editor-slider w-full"
          />

          <div className="flex items-center justify-between text-[10px] text-text-muted">
            <span>50 (Smaller)</span>
            <span>{isJpeg ? "Default: 90" : "Active for JPEG only"}</span>
            <span>100 (Best)</span>
          </div>
        </div>

        {/* Resolution */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Resolution</span>
            <Lock className="h-3 w-3 text-text-muted" aria-hidden="true" />
          </div>
          <div className="flex items-center justify-between rounded-md border border-border-subtle bg-canvas px-3 py-2 text-xs">
            <span className="text-text-primary">Original resolution</span>
            <span className="font-mono text-text-muted tabular-nums">{resolutionSummary}</span>
          </div>
        </div>

        {/* Optional direct-to-disk ZIP streaming on Chromium browsers */}
        {canDirectSave && workspaceState !== "empty" && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border-subtle bg-canvas px-3 py-2.5 text-xs">
            <input
              type="checkbox"
              checked={directSaveEnabled}
              disabled={isProcessing}
              onChange={(event) => onDirectSaveChange(event.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-accent"
            />
            <span className="space-y-0.5">
              <span className="flex items-center gap-1.5 font-medium text-text-primary">
                <HardDriveDownload className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
                Stream ZIP directly to disk
              </span>
              <span className="block text-[11px] text-text-muted">
                Recommended for long 60 FPS exports to minimize browser RAM usage.
              </span>
            </span>
          </label>
        )}

        {/* Filename convention */}
        <div className="space-y-2 border-t border-border-subtle pt-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Filename Convention</span>
            <span className="rounded border border-border-subtle bg-canvas px-1.5 py-0.5 text-[10px] text-text-muted">
              Fixed
            </span>
          </div>

          <div className="rounded-md border border-border-subtle bg-canvas p-2.5">
            <div className="space-y-1.5 font-mono text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-text-primary">S1F1.{exampleExt}</span>
                <span className="font-sans text-text-muted">Sec 1, Frame 1</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-text-primary">
                  S1F{exampleSecondFrame}.{exampleExt}
                </span>
                <span className="font-sans text-text-muted">Sec 1, Frame {exampleSecondFrame}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-text-primary">
                  M3S4F{exampleSecondFrame}.{exampleExt}
                </span>
                <span className="font-sans text-text-muted">
                  Min 3, Sec 4, Frame {exampleSecondFrame}
                </span>
              </div>
            </div>
            <p className="mt-2 border-t border-border-subtle pt-2 text-[11px] leading-relaxed text-text-muted">
              {value.extractionFps !== null
                ? "Follows the target sampling timeline; original source timestamps stay in metadata."
                : "Starts at 1, resets every second, and references actual timestamps from trim start."}
            </p>
          </div>
        </div>

        {/* Extraction summary */}
        <div className="space-y-2 border-t border-border-subtle pt-4">
          <h3 className="text-xs font-medium text-text-secondary">Extraction Summary</h3>

          <dl className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-text-muted">Original FPS</dt>
              <dd className="font-mono text-text-secondary tabular-nums">
                {hasSourceFps && sourceFps !== null
                  ? `${formatFpsValue(sourceFps)} FPS`
                  : "Unknown"}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-text-muted">Extraction FPS</dt>
              <dd className="font-mono text-text-primary tabular-nums">{requestedFpsLabel}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-text-muted">Selected duration</dt>
              <dd className="font-mono text-text-primary tabular-nums">
                {trim ? formatTimestamp(selectedDuration) : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-text-muted">Resolution</dt>
              <dd className="font-mono text-text-primary tabular-nums">{resolutionSummary}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-text-muted">Output format</dt>
              <dd className="font-mono text-text-primary uppercase">{value.outputFormat}</dd>
            </div>
            <div className="flex items-center justify-between border-t border-border-subtle pt-1.5">
              <dt className="text-text-secondary">Est. output frames</dt>
              <dd className="font-mono text-text-primary tabular-nums">
                {estimate.estimatedOutputFrames !== null
                  ? `${estimate.isApproximate ? "~" : ""}${estimate.estimatedOutputFrames.toLocaleString("en-US")}`
                  : workspaceState === "empty"
                    ? "—"
                    : "Pending FPS probe"}
              </dd>
            </div>
            {estimate.reductionPercent !== null &&
              value.extractionFps !== null &&
              estimate.reductionPercent > 0 && (
                <div className="flex items-center justify-between">
                  <dt className="text-text-muted">Frame reduction</dt>
                  <dd className="font-mono text-emerald-300 tabular-nums">
                    −{estimate.reductionPercent}%
                    {estimate.savedFrames !== null
                      ? ` (−${estimate.savedFrames.toLocaleString("en-US")})`
                      : ""}
                  </dd>
                </div>
              )}
          </dl>

          {isVfr && value.extractionFps !== null && (
            <p className="text-[11px] text-amber-200/85">
              VFR estimate: final frame count is determined after evaluating actual decoded
              timestamps.
            </p>
          )}
        </div>
      </div>

      {/* Primary action footer */}
      <div className="border-t border-border-subtle bg-canvas/50 p-4">
        <button
          type="button"
          disabled={!canClickExtract}
          onClick={onExtract}
          className={[
            "flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed",
            canClickExtract
              ? "bg-accent text-white hover:bg-accent-hover"
              : "border border-border-subtle bg-surface-elevated text-text-muted",
          ].join(" ")}
        >
          {isProcessing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Processing locally...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Extract Frames</span>
            </>
          )}
        </button>

        <p className="mt-2 text-center text-[11px] text-text-muted">
          100% local processing via FFmpeg.wasm. No data leaves your device.
        </p>
      </div>
    </aside>
  );
}
