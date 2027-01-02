"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import {
  estimateEncodingWorkload,
  estimateSequenceDurationSeconds,
  hasMixedDimensions,
  resolveOutputDimensions,
} from "@/engine/image-sequence";
import { formatTimestamp } from "@/lib/file-utils";
import {
  IMAGE_SEQUENCE_CONSTRAINTS,
  type ImageSequenceItem,
  type ValidationResult,
  type VideoCreationSettings as VideoCreationSettingsValue,
  type VideoFpsPreset,
  type VideoOutputFormat,
  type VideoResolutionPreset,
} from "@/types/video";

export interface VideoCreationSettingsProps {
  items: readonly ImageSequenceItem[];
  value: VideoCreationSettingsValue;
  fpsPreset: VideoFpsPreset;
  customFpsInput: string;
  fpsValidation: ValidationResult;
  isProcessing: boolean;
  onFpsPresetChange: (preset: VideoFpsPreset) => void;
  onCustomFpsInputChange: (raw: string) => void;
  onChange: (settings: VideoCreationSettingsValue) => void;
  onCreateVideo: () => void;
}

const FPS_PRESETS: { value: VideoFpsPreset; label: string }[] = [
  { value: "12", label: "12" },
  { value: "15", label: "15" },
  { value: "24", label: "24" },
  { value: "30", label: "30" },
  { value: "60", label: "60" },
  { value: "custom", label: "Custom" },
];

const RESOLUTION_PRESETS: { value: VideoResolutionPreset; label: string }[] = [
  { value: "original", label: "Original" },
  { value: "720p", label: "720p" },
  { value: "1080p", label: "1080p" },
  { value: "1440p", label: "1440p" },
  { value: "4k", label: "4K" },
];

const FORMAT_OPTIONS: { value: VideoOutputFormat; label: string; hint: string }[] = [
  { value: "mp4", label: "MP4", hint: "H.264" },
  { value: "webm", label: "WebM", hint: "VP9 / VP8" },
];

export function VideoCreationSettings({
  items,
  value,
  fpsPreset,
  customFpsInput,
  fpsValidation,
  isProcessing,
  onFpsPresetChange,
  onCustomFpsInputChange,
  onChange,
  onCreateVideo,
}: VideoCreationSettingsProps) {
  const hasImages = items.length > 0;
  const isDisabled = !hasImages || isProcessing;
  const canCreate = hasImages && fpsValidation.valid && !isProcessing;

  const resolvedDims = resolveOutputDimensions(value.resolutionPreset, items);
  const mixedDims = hasMixedDimensions(items);
  const durationSeconds = fpsValidation.valid
    ? estimateSequenceDurationSeconds(items.length, value.fps)
    : 0;
  const workload = hasImages
    ? estimateEncodingWorkload(items.length, resolvedDims.width, resolvedDims.height)
    : null;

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
        <fieldset disabled={isDisabled} className="space-y-2.5 border-b border-hairline px-5 py-4">
          <div className="flex items-baseline justify-between">
            <legend className="text-[12px] font-semibold text-ink-secondary">Frame rate</legend>
            <span className="font-mono text-[12px] font-medium text-ink-muted tabular-nums">
              {fpsValidation.valid ? `${value.fps} fps` : "Invalid"}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {FPS_PRESETS.map((preset) => {
              const selected = fpsPreset === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={selected}
                  disabled={isDisabled}
                  onClick={() => onFpsPresetChange(preset.value)}
                  className={[
                    "h-8 rounded-[8px] px-2 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed",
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
              <label htmlFor="creation-custom-fps" className="text-[12px] text-ink-secondary">
                Custom FPS
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="creation-custom-fps"
                  type="number"
                  inputMode="decimal"
                  min={IMAGE_SEQUENCE_CONSTRAINTS.MIN_FPS}
                  max={IMAGE_SEQUENCE_CONSTRAINTS.MAX_FPS}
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
            <div
              role="alert"
              className="flex items-start gap-1.5 text-[12px] font-medium text-error-text"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <div>
                {fpsValidation.errors.map((err, i) => (
                  <p key={`${i}-${err}`}>{err}</p>
                ))}
              </div>
            </div>
          )}
        </fieldset>

        {/* Resolution */}
        <fieldset disabled={isDisabled} className="space-y-2.5 border-b border-hairline px-5 py-4">
          <legend className="text-[12px] font-semibold text-ink-secondary">Resolution</legend>
          <div className="grid grid-cols-3 gap-1">
            {RESOLUTION_PRESETS.map((preset) => {
              const selected = value.resolutionPreset === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={selected}
                  disabled={isDisabled}
                  onClick={() => onChange({ ...value, resolutionPreset: preset.value })}
                  className={[
                    "h-8 rounded-[8px] px-2 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed",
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
          {mixedDims && (
            <p className="text-[11.5px] text-ink-muted">Different sizes are padded to fit.</p>
          )}
        </fieldset>

        {/* Format */}
        <fieldset disabled={isDisabled} className="space-y-2.5 border-b border-hairline px-5 py-4">
          <legend className="text-[12px] font-semibold text-ink-secondary">Format</legend>
          <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-[#eaeaea] p-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)]">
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
                    "h-8 rounded-[8px] px-2 text-[12px] font-medium transition-all focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed",
                    selected
                      ? "bg-paper-card text-ink shadow-kb-sm"
                      : "text-ink-secondary hover:text-ink",
                  ].join(" ")}
                >
                  {option.label}{" "}
                  <span className={selected ? "text-ink-muted" : "text-ink-subtle"}>
                    ({option.hint})
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Summary */}
        <section className="px-5 py-4">
          <dl className="space-y-1.5 text-[12px]">
            <div className="flex items-center justify-between">
              <dt className="text-ink-secondary">Images</dt>
              <dd className="font-mono text-ink tabular-nums">
                {items.length.toLocaleString("en-US")}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-secondary">Dimensions</dt>
              <dd className="font-mono text-ink tabular-nums">
                {hasImages ? `${resolvedDims.width} × ${resolvedDims.height}` : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-secondary">Workload</dt>
              <dd
                className={[
                  "font-medium",
                  workload === "Heavy"
                    ? "text-warning-text"
                    : workload === "Light"
                      ? "text-success-text"
                      : "text-ink-secondary",
                ].join(" ")}
              >
                {workload ?? "—"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between pt-1.5">
              <dt className="font-semibold text-ink">Duration</dt>
              <dd className="font-mono text-[16px] font-semibold text-ink tabular-nums">
                {hasImages && fpsValidation.valid ? formatTimestamp(durationSeconds) : "—"}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Primary Action */}
      <div className="border-t border-hairline bg-paper-muted/65 p-4">
        <button
          type="button"
          disabled={!canCreate}
          onClick={onCreateVideo}
          className={[
            "flex h-10 w-full items-center justify-center gap-2 rounded-[12px] px-5 text-[13.5px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
            canCreate ? "kb-btn-accent" : "cursor-not-allowed bg-[#e6e6e6] text-ink-muted",
          ].join(" ")}
        >
          {isProcessing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Creating your video...</span>
            </>
          ) : (
            <span>Create Video</span>
          )}
        </button>
      </div>
    </aside>
  );
}
