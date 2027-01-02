"use client";

import { Loader2 } from "lucide-react";
import { DownloadPanel } from "@/components/DownloadPanel";
import { ProcessingProgress } from "@/components/ProcessingProgress";
import { estimateSampledOutput, formatFpsValue } from "@/engine/frame-sampler";
import { formatTimestamp } from "@/lib/file-utils";
import {
  VIDEO_CONSTRAINTS,
  type BrowserVideoInfo,
  type ExtractionArchiveResult,
  type ExtractionFpsPreset,
  type ExtractionSettings as ExtractionSettingsValue,
  type FrameOutputFormat,
  type ProcessingProgress as ProcessingProgressState,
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
  processingProgress: ProcessingProgressState | null;
  archiveResult: ExtractionArchiveResult | null;
  canDirectSave: boolean;
  directSaveEnabled: boolean;
  onDirectSaveChange: (enabled: boolean) => void;
  onChange: (settings: ExtractionSettingsValue) => void;
  onFpsPresetChange: (preset: ExtractionFpsPreset) => void;
  onCustomFpsInputChange: (raw: string) => void;
  onExtract: () => void;
  onCancelExtraction: () => void;
  onDownloadArchive: () => void;
  onResetExtraction: () => void;
}

const FORMAT_OPTIONS: { value: FrameOutputFormat; label: string }[] = [
  { value: "jpeg", label: "JPEG" },
  { value: "png", label: "PNG" },
  { value: "webp", label: "WebP" },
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
  processingProgress,
  archiveResult,
  canDirectSave,
  directSaveEnabled,
  onDirectSaveChange,
  onChange,
  onFpsPresetChange,
  onCustomFpsInputChange,
  onExtract,
  onCancelExtraction,
  onDownloadArchive,
  onResetExtraction,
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
    displayWidth > 0 && displayHeight > 0 ? `${displayWidth} × ${displayHeight}` : "Original";

  const isReady = workspaceState === "ready";
  const canClickExtract = isReady && !isProcessing && !isProbing;
  const exampleExt = value.outputFormat === "jpeg" ? "jpg" : value.outputFormat;

  const exampleSecondFrame =
    value.extractionFps !== null ? Math.min(24, Math.max(1, Math.round(value.extractionFps))) : 23;

  return (
    <aside
      aria-label="Export settings"
      className="kb-card flex flex-col overflow-hidden rounded-[22px]"
    >
      <div className="border-b border-hairline px-5 py-4">
        <h2 className="font-display text-[16px] font-extrabold tracking-[-0.015em] text-ink">
          Export Settings
        </h2>
      </div>

      <div className={["flex-1", isDisabled ? "opacity-50" : ""].join(" ")}>
        {/* Frame Rate */}
        <section className="space-y-2.5 border-b border-hairline px-5 py-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[12px] font-semibold text-ink-secondary">Frame rate</h3>
            <span className="font-mono text-[12px] font-medium text-ink-muted tabular-nums">
              {value.extractionFps === null
                ? "Original"
                : `${formatFpsValue(value.extractionFps)} fps`}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1">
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
                      ? `Higher than your video (${formatFpsValue(sourceFps)} FPS).`
                      : undefined
                  }
                  onClick={() => onFpsPresetChange(preset.value)}
                  className={[
                    "h-8 rounded-[8px] px-2 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-35",
                    preset.value === "original" ? "col-span-2" : "",
                    selected
                      ? "bg-ink text-white"
                      : "bg-paper-muted text-ink-secondary hover:bg-[#eae7dc] hover:text-ink",
                  ].join(" ")}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {fpsPreset === "custom" && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <label htmlFor="custom-fps-input" className="text-[12px] text-ink-secondary">
                Custom FPS
              </label>
              <div className="flex items-center gap-1.5">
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
                    "h-8 w-20 rounded-[8px] border bg-paper-card px-2.5 font-mono text-[12px] font-medium text-ink tabular-nums focus-visible:outline-2 focus-visible:outline-brand",
                    !fpsValidation.valid ? "border-error-text" : "border-hairline-strong",
                  ].join(" ")}
                />
                <span className="text-[12px] text-ink-muted">fps</span>
              </div>
            </div>
          )}

          {fpsValidation.errors.length > 0 && (
            <div role="alert" className="space-y-0.5 text-[12px] font-medium text-error-text">
              {fpsValidation.errors.map((err, i) => (
                <p key={`${i}-${err}`}>{err}</p>
              ))}
            </div>
          )}

          {fpsValidation.errors.length === 0 && fpsValidation.warnings.length > 0 && (
            <div className="space-y-0.5 text-[12px] font-medium text-warning-text">
              {fpsValidation.warnings.map((warn, i) => (
                <p key={`${i}-${warn}`}>{warn}</p>
              ))}
            </div>
          )}
        </section>

        {/* Format & Quality */}
        <section className="space-y-3 border-b border-hairline px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] font-semibold text-ink-secondary">Format</span>
            <div className="grid grid-cols-3 gap-0.5 rounded-[10px] bg-[#eaeaea] p-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)]">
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
                      "h-7 rounded-[8px] px-2.5 text-[12px] font-medium transition-all focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed",
                      selected
                        ? "bg-paper-card text-ink shadow-kb-sm"
                        : "text-ink-secondary hover:text-ink",
                    ].join(" ")}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {isJpeg && (
            <div className="space-y-2 pt-0.5">
              <div className="flex items-center justify-between">
                <label htmlFor="jpeg-quality-slider" className="text-[12px] text-ink-secondary">
                  Quality
                </label>
                <span className="font-mono text-[12px] font-medium text-ink tabular-nums">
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
                disabled={isDisabled}
                onChange={(event) => onChange({ ...value, quality: Number(event.target.value) })}
                className="editor-slider w-full"
              />
            </div>
          )}
        </section>

        {/* Output details */}
        <section className="space-y-2 border-b border-hairline px-5 py-4 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="text-ink-secondary">Resolution</span>
            <span className="font-mono text-ink tabular-nums">{resolutionSummary}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-secondary">Naming</span>
            <span className="font-mono text-ink-muted">
              S1F1.{exampleExt} · M3S4F{exampleSecondFrame}.{exampleExt}
            </span>
          </div>
          {canDirectSave && workspaceState !== "empty" && (
            <label className="flex cursor-pointer items-center justify-between pt-1.5 text-ink-secondary">
              <span>Save ZIP directly to disk</span>
              <input
                type="checkbox"
                checked={directSaveEnabled}
                disabled={isProcessing}
                onChange={(event) => onDirectSaveChange(event.target.checked)}
                className="h-3.5 w-3.5 rounded accent-brand"
              />
            </label>
          )}
        </section>

        {/* Summary */}
        <section className="px-5 py-4">
          <dl className="space-y-1.5 text-[12px]">
            <div className="flex items-center justify-between">
              <dt className="text-ink-secondary">Source FPS</dt>
              <dd className="font-mono text-ink tabular-nums">
                {hasSourceFps && sourceFps !== null ? formatFpsValue(sourceFps) : "Unknown"}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-secondary">Selected length</dt>
              <dd className="font-mono text-ink tabular-nums">
                {trim ? formatTimestamp(selectedDuration) : "—"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between pt-1.5">
              <dt className="font-semibold text-ink">Estimated frames</dt>
              <dd className="font-mono text-[16px] font-semibold text-ink tabular-nums">
                {estimate.estimatedOutputFrames !== null
                  ? `${estimate.isApproximate ? "~" : ""}${estimate.estimatedOutputFrames.toLocaleString("en-US")}`
                  : workspaceState === "empty"
                    ? "—"
                    : "Pending"}
              </dd>
            </div>
            {estimate.reductionPercent !== null &&
              value.extractionFps !== null &&
              estimate.reductionPercent > 0 && (
                <p className="text-right text-[12px] font-medium text-success-text">
                  {estimate.reductionPercent}% fewer frames
                </p>
              )}
            {isVfr && value.extractionFps !== null && (
              <p className="text-[12px] text-warning-text">Final frame count may vary slightly.</p>
            )}
          </dl>
        </section>
      </div>

      {/* Action Footer */}
      <div className="space-y-2.5 border-t border-hairline bg-paper-muted/65 p-4">
        <ProcessingProgress progress={processingProgress} compact onCancel={onCancelExtraction} />

        {isProcessing ? (
          <button
            type="button"
            onClick={onCancelExtraction}
            className="flex h-10 w-full items-center justify-center rounded-[12px] border border-error-border bg-error-bg px-4 text-[13px] font-bold text-error-text transition-colors hover:bg-[#ffe3e0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-error-text"
          >
            Cancel
          </button>
        ) : (
          <button
            type="button"
            disabled={!canClickExtract}
            onClick={onExtract}
            className={[
              "flex h-10 w-full items-center justify-center gap-2 rounded-[12px] px-5 text-[13.5px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
              canClickExtract ? "kb-btn-accent" : "cursor-not-allowed bg-[#e6e6e6] text-ink-muted",
            ].join(" ")}
          >
            {isProbing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Reading your video...</span>
              </>
            ) : (
              <span>Extract Frames</span>
            )}
          </button>
        )}

        <DownloadPanel
          result={archiveResult}
          compact
          onDownload={onDownloadArchive}
          onReset={onResetExtraction}
        />
      </div>
    </aside>
  );
}
