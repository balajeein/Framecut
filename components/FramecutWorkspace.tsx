"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle } from "lucide-react";
import { DownloadPanel } from "@/components/DownloadPanel";
import { ExtractionSettings } from "@/components/ExtractionSettings";
import { ProcessingProgress } from "@/components/ProcessingProgress";
import { SourceVideoInfo } from "@/components/SourceVideoInfo";
import { TrimTimeline } from "@/components/TrimTimeline";
import { VideoPreview } from "@/components/VideoPreview";
import { VideoUploader } from "@/components/VideoUploader";
import { triggerBlobDownload } from "@/lib/download";
import {
  buildArchiveFileName,
  pickZipDestination,
  probeVideoFileWithFFmpeg,
  runExtractionPipeline,
  supportsDirectDiskSave,
} from "@/lib/extraction-pipeline";
import { FramecutEngineError } from "@/lib/ffmpeg";
import {
  detectVideoContainer,
  validateExtractionFps,
  validateTrimSettings,
  validateVideoFile,
  validateVideoMetadata,
} from "@/lib/validation";
import {
  VIDEO_CONSTRAINTS,
  type BrowserVideoInfo,
  type ExtractionArchiveResult,
  type ExtractionFpsPreset,
  type ExtractionSettings as ExtractionSettingsValue,
  type ProcessingProgress as ProcessingProgressState,
  type TrimSettings,
  type ValidationResult,
  type VideoMetadata,
  type WorkspaceState,
} from "@/types/video";

const DEFAULT_EXTRACTION_SETTINGS: ExtractionSettingsValue = {
  outputFormat: VIDEO_CONSTRAINTS.DEFAULT_OUTPUT_FORMAT,
  quality: 90,
  extractionFps: null,
};

const EMPTY_VALIDATION: ValidationResult = {
  valid: true,
  errors: [],
  warnings: [],
};

const noopSubscribe = () => () => {};

function getInitialTrim(durationSeconds: number): TrimSettings {
  const safeDuration =
    Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  return {
    startSeconds: 0,
    endSeconds:
      Math.round(Math.min(safeDuration, VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS) * 1000) / 1000,
  };
}

export function FramecutWorkspace() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileValidation, setFileValidation] = useState<ValidationResult>(EMPTY_VALIDATION);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);

  const [videoInfo, setVideoInfo] = useState<BrowserVideoInfo | null>(null);
  const [probedMetadata, setProbedMetadata] = useState<VideoMetadata | null>(null);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [isProbing, setIsProbing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [trim, setTrim] = useState<TrimSettings>({ startSeconds: 0, endSeconds: 0 });
  const [currentTime, setCurrentTime] = useState(0);
  const [seekTarget, setSeekTarget] = useState<{ time: number; seq: number } | null>(null);
  const seekSeqRef = useRef(0);

  const [extractionSettings, setExtractionSettings] = useState<ExtractionSettingsValue>(
    DEFAULT_EXTRACTION_SETTINGS,
  );
  const [fpsPreset, setFpsPreset] = useState<ExtractionFpsPreset>("original");
  const [customFpsInput, setCustomFpsInput] = useState<string>("24");
  const [directSaveEnabled, setDirectSaveEnabled] = useState(false);
  const canDirectSave = useSyncExternalStore(
    noopSubscribe,
    () => supportsDirectDiskSave(),
    () => false,
  );

  const [processingProgress, setProcessingProgress] = useState<ProcessingProgressState | null>(
    null,
  );
  const [archiveResult, setArchiveResult] = useState<ExtractionArchiveResult | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const isProcessing =
    processingProgress !== null &&
    (processingProgress.stage === "loading-engine" ||
      processingProgress.stage === "probing" ||
      processingProgress.stage === "extracting" ||
      processingProgress.stage === "packaging");

  // Revoke object URLs whenever the active URL is replaced, cleared, or unmounted.
  useEffect(() => {
    if (!previewUrl) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Abort any running extraction cleanly on unmount.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFileSelected = useCallback((file: File) => {
    const validation = validateVideoFile(file);
    if (!validation.valid) {
      setUploadErrors(validation.errors);
      return;
    }

    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    const nextObjectUrl = URL.createObjectURL(file);
    setUploadErrors([]);
    setFileValidation(validation);
    setMediaError(null);
    setProbedMetadata(null);
    setProcessingProgress(null);
    setArchiveResult(null);
    setIsProbing(false);
    setVideoInfo({
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type,
      container: detectVideoContainer(file),
      durationSeconds: 0,
      width: 0,
      height: 0,
      frameRate: null,
      codec: null,
      canPlay: false,
    });
    setIsLoadingMetadata(true);
    setTrim({ startSeconds: 0, endSeconds: 0 });
    setCurrentTime(0);
    setSeekTarget(null);
    setPreviewUrl(nextObjectUrl);
    setSelectedFile(file);
  }, []);

  const handleClearFile = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setSelectedFile(null);
    setPreviewUrl(null);
    setFileValidation(EMPTY_VALIDATION);
    setUploadErrors([]);
    setVideoInfo(null);
    setProbedMetadata(null);
    setIsLoadingMetadata(false);
    setIsProbing(false);
    setMediaError(null);
    setProcessingProgress(null);
    setArchiveResult(null);
    setTrim({ startSeconds: 0, endSeconds: 0 });
    setCurrentTime(0);
    setSeekTarget(null);
  }, []);

  const handleMetadataLoaded = useCallback(
    (durationSeconds: number, width: number, height: number) => {
      setIsLoadingMetadata(false);
      setMediaError(null);
      setVideoInfo((prev) =>
        prev
          ? {
              ...prev,
              durationSeconds,
              width,
              height,
              canPlay: true,
            }
          : null,
      );
      setTrim((prev) =>
        prev.endSeconds > 0 && prev.endSeconds <= durationSeconds
          ? prev
          : getInitialTrim(durationSeconds),
      );
      setCurrentTime(0);
    },
    [],
  );

  const handleMediaError = useCallback((message: string) => {
    setIsLoadingMetadata(false);
    setMediaError(message);
    setVideoInfo((prev) => (prev ? { ...prev, canPlay: false } : null));
  }, []);

  const handleSeek = useCallback((timeSeconds: number) => {
    seekSeqRef.current += 1;
    setCurrentTime(timeSeconds);
    setSeekTarget({ time: timeSeconds, seq: seekSeqRef.current });
  }, []);

  const handleResetTrim = useCallback(() => {
    const duration = probedMetadata?.durationSeconds || videoInfo?.durationSeconds || 0;
    if (duration <= 0) return;
    const nextTrim = getInitialTrim(duration);
    setTrim(nextTrim);
    handleSeek(nextTrim.startSeconds);
  }, [handleSeek, probedMetadata, videoInfo]);

  const handleAnalyzeVideo = useCallback(async () => {
    if (!selectedFile || isProcessing || isProbing) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsProbing(true);
    setProcessingProgress({
      stage: "loading-engine",
      percent: null,
      processedFrames: 0,
      message: "Initializing video engine...",
    });

    try {
      const metadata = await probeVideoFileWithFFmpeg(
        selectedFile,
        setProcessingProgress,
        controller.signal,
      );
      setProbedMetadata(metadata);
      setProcessingProgress(null);
      if (trim.endSeconds <= 0 && metadata.durationSeconds > 0) {
        setTrim(getInitialTrim(metadata.durationSeconds));
      }
    } catch (error) {
      if (error instanceof FramecutEngineError && error.code === "CANCELLED") {
        setProcessingProgress({
          stage: "cancelled",
          percent: null,
          processedFrames: 0,
          message: "Video analysis cancelled.",
        });
      } else {
        const message =
          error instanceof FramecutEngineError
            ? error.message
            : "Could not inspect this video file.";
        setProcessingProgress({
          stage: "error",
          percent: null,
          processedFrames: 0,
          message,
        });
      }
    } finally {
      setIsProbing(false);
      abortControllerRef.current = null;
    }
  }, [isProcessing, isProbing, selectedFile, trim.endSeconds]);

  const handleExtractFrames = useCallback(async () => {
    if (!selectedFile || isProcessing) return;

    let directHandle = null;
    if (directSaveEnabled && canDirectSave) {
      const pick = await pickZipDestination(buildArchiveFileName(selectedFile.name));
      if (pick?.cancelled) {
        return;
      }
      directHandle = pick?.handle ?? null;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setArchiveResult(null);

    try {
      const result = await runExtractionPipeline({
        file: selectedFile,
        trim,
        settings: extractionSettings,
        cachedMetadata: probedMetadata,
        directFileHandle: directHandle,
        signal: controller.signal,
        onProgress: setProcessingProgress,
        onMetadataProbed: setProbedMetadata,
      });
      setArchiveResult(result);
    } catch (error) {
      if (error instanceof FramecutEngineError && error.code === "CANCELLED") {
        setProcessingProgress({
          stage: "cancelled",
          percent: null,
          processedFrames: 0,
          message: "Extraction cancelled. Temporary files have been cleaned up.",
        });
      } else {
        const message =
          error instanceof FramecutEngineError
            ? error.message
            : "An unexpected error occurred during frame extraction.";
        setProcessingProgress({
          stage: "error",
          percent: null,
          processedFrames: 0,
          message,
        });
      }
    } finally {
      abortControllerRef.current = null;
    }
  }, [
    canDirectSave,
    directSaveEnabled,
    extractionSettings,
    isProcessing,
    probedMetadata,
    selectedFile,
    trim,
  ]);

  const handleCancelExtraction = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleDownloadArchive = useCallback(() => {
    if (!archiveResult?.blob) return;
    triggerBlobDownload(archiveResult.blob, archiveResult.archiveFileName);
  }, [archiveResult]);

  const handleFpsPresetChange = useCallback(
    (preset: ExtractionFpsPreset) => {
      setFpsPreset(preset);
      if (preset === "original") {
        setExtractionSettings((prev) => ({ ...prev, extractionFps: null }));
        return;
      }
      if (preset === "custom") {
        const parsed = Number(customFpsInput.trim());
        setExtractionSettings((prev) => ({
          ...prev,
          extractionFps: customFpsInput.trim() !== "" && Number.isFinite(parsed) ? parsed : NaN,
        }));
        return;
      }
      const numeric = Number(preset);
      setExtractionSettings((prev) => ({ ...prev, extractionFps: numeric }));
    },
    [customFpsInput],
  );

  const handleCustomFpsInputChange = useCallback((raw: string) => {
    setCustomFpsInput(raw);
    const trimmed = raw.trim();
    const parsed = trimmed === "" ? NaN : Number(trimmed);
    setExtractionSettings((prev) => ({
      ...prev,
      extractionFps: Number.isFinite(parsed) ? parsed : NaN,
    }));
  }, []);

  const handleResetExtraction = useCallback(() => {
    setArchiveResult(null);
    setProcessingProgress(null);
  }, []);

  const effectiveDuration = probedMetadata?.durationSeconds || videoInfo?.durationSeconds || 0;
  const effectiveWidth = probedMetadata?.width || videoInfo?.width || 0;
  const effectiveHeight = probedMetadata?.height || videoInfo?.height || 0;
  const effectiveFps = probedMetadata?.frameRate ?? videoInfo?.frameRate ?? null;

  const metadataValidation = useMemo<ValidationResult>(() => {
    if ((!videoInfo && !probedMetadata) || isLoadingMetadata) {
      return EMPTY_VALIDATION;
    }
    if (mediaError && !probedMetadata) {
      return EMPTY_VALIDATION;
    }
    return validateVideoMetadata({
      durationSeconds: effectiveDuration,
      width: effectiveWidth,
      height: effectiveHeight,
      frameRate: effectiveFps,
      nominalFrameRate: probedMetadata?.nominalFrameRate ?? null,
      averageFrameRate: probedMetadata?.averageFrameRate ?? null,
      codec: probedMetadata?.codec ?? null,
      isVariableFrameRate: probedMetadata?.isVariableFrameRate ?? null,
    });
  }, [
    effectiveDuration,
    effectiveFps,
    effectiveHeight,
    effectiveWidth,
    isLoadingMetadata,
    mediaError,
    probedMetadata,
    videoInfo,
  ]);

  const trimValidation = useMemo<ValidationResult>(() => {
    if (effectiveDuration <= 0 || isLoadingMetadata) {
      return EMPTY_VALIDATION;
    }
    return validateTrimSettings(trim, {
      durationSeconds: effectiveDuration,
      frameRate: extractionSettings.extractionFps ?? effectiveFps,
    });
  }, [effectiveDuration, effectiveFps, extractionSettings.extractionFps, isLoadingMetadata, trim]);

  const fpsValidation = useMemo<ValidationResult>(() => {
    if (!selectedFile) return EMPTY_VALIDATION;
    return validateExtractionFps(
      extractionSettings.extractionFps,
      effectiveFps,
      probedMetadata?.isVariableFrameRate ?? null,
    );
  }, [
    extractionSettings.extractionFps,
    effectiveFps,
    probedMetadata?.isVariableFrameRate,
    selectedFile,
  ]);

  const workspaceState: WorkspaceState = useMemo(() => {
    if (!selectedFile) return "empty";
    if (
      isLoadingMetadata ||
      (Boolean(mediaError) && !probedMetadata) ||
      effectiveDuration <= 0 ||
      !metadataValidation.valid ||
      !trimValidation.valid ||
      !fpsValidation.valid
    ) {
      return "loaded";
    }
    return "ready";
  }, [
    effectiveDuration,
    fpsValidation.valid,
    isLoadingMetadata,
    mediaError,
    metadataValidation,
    probedMetadata,
    selectedFile,
    trimValidation,
  ]);

  const fileAndMetadataMessages = useMemo(() => {
    return {
      errors: metadataValidation.errors,
      warnings: [...fileValidation.warnings, ...metadataValidation.warnings],
    };
  }, [fileValidation.warnings, metadataValidation.errors, metadataValidation.warnings]);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 lg:py-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_360px]">
        {/* Primary workspace column */}
        <div className="flex min-w-0 flex-col gap-4">
          {!selectedFile || !previewUrl ? (
            <VideoUploader onFileSelected={handleFileSelected} errorMessages={uploadErrors} />
          ) : (
            <>
              <VideoPreview
                previewUrl={previewUrl}
                file={selectedFile}
                videoInfo={videoInfo}
                probedMetadata={probedMetadata}
                isLoadingMetadata={isLoadingMetadata}
                isProcessing={isProcessing}
                mediaError={mediaError}
                seekTarget={seekTarget}
                onMetadataLoaded={handleMetadataLoaded}
                onMediaError={handleMediaError}
                onTimeUpdate={setCurrentTime}
                onReplaceFile={handleFileSelected}
                onClearFile={handleClearFile}
              />

              {uploadErrors.length > 0 && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
                >
                  {uploadErrors.map((msg) => (
                    <p key={msg}>{msg}</p>
                  ))}
                </div>
              )}

              {fileAndMetadataMessages.errors.length > 0 && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
                >
                  {fileAndMetadataMessages.errors.map((err) => (
                    <p key={err}>{err}</p>
                  ))}
                </div>
              )}

              {fileAndMetadataMessages.warnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400"
                    aria-hidden="true"
                  />
                  <div className="space-y-0.5">
                    {fileAndMetadataMessages.warnings.map((warning) => (
                      <p key={warning}>{warning}</p>
                    ))}
                  </div>
                </div>
              )}

              <SourceVideoInfo
                videoInfo={videoInfo}
                probedMetadata={probedMetadata}
                isProbing={isProbing}
                isProcessing={isProcessing}
                onAnalyzeVideo={handleAnalyzeVideo}
              />

              <TrimTimeline
                durationSeconds={effectiveDuration}
                trim={trim}
                currentTime={currentTime}
                disabled={effectiveDuration <= 0 || isLoadingMetadata || isProcessing}
                validation={trimValidation}
                onTrimChange={setTrim}
                onSeek={handleSeek}
                onReset={handleResetTrim}
              />
            </>
          )}

          <ProcessingProgress progress={processingProgress} onCancel={handleCancelExtraction} />
          <DownloadPanel
            result={archiveResult}
            onDownload={handleDownloadArchive}
            onReset={handleResetExtraction}
          />
        </div>

        {/* Sidebar settings column */}
        <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <ExtractionSettings
            value={extractionSettings}
            fpsPreset={fpsPreset}
            customFpsInput={customFpsInput}
            fpsValidation={fpsValidation}
            workspaceState={workspaceState}
            videoInfo={videoInfo}
            probedMetadata={probedMetadata}
            trim={selectedFile && effectiveDuration > 0 ? trim : null}
            isProcessing={isProcessing}
            isProbing={isProbing}
            canDirectSave={canDirectSave}
            directSaveEnabled={directSaveEnabled}
            onDirectSaveChange={setDirectSaveEnabled}
            onChange={setExtractionSettings}
            onFpsPresetChange={handleFpsPresetChange}
            onCustomFpsInputChange={handleCustomFpsInputChange}
            onExtract={handleExtractFrames}
          />
        </div>
      </div>
    </main>
  );
}
