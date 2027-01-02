"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AlertTriangle } from "lucide-react";
import { ExtractionSettings } from "@/components/ExtractionSettings";
import { SourceVideoInfo, type ProbeStatus } from "@/components/SourceVideoInfo";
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

function deriveProbeStatus(metadata: VideoMetadata): ProbeStatus {
  const hasMissingFields =
    metadata.nominalFrameRate === null ||
    metadata.averageFrameRate === null ||
    metadata.frameCount === null ||
    metadata.codec === null ||
    !metadata.pixelFormat ||
    metadata.bitrateBps === null ||
    metadata.isVariableFrameRate === null;
  return hasMissingFields ? "partial" : "probed";
}

export function FramecutWorkspace() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileValidation, setFileValidation] = useState<ValidationResult>(EMPTY_VALIDATION);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [replaceCount, setReplaceCount] = useState(0);

  const [videoInfo, setVideoInfo] = useState<BrowserVideoInfo | null>(null);
  const [probedMetadata, setProbedMetadata] = useState<VideoMetadata | null>(null);
  const [probeStatus, setProbeStatus] = useState<ProbeStatus>("idle");
  const [probeError, setProbeError] = useState<string | null>(null);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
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
  const probeAbortRef = useRef<AbortController | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const uploaderCardRef = useRef<HTMLDivElement | null>(null);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const flipOriginRectRef = useRef<DOMRect | null>(null);
  const flipRafRef = useRef<number | null>(null);

  const hasVideo = selectedFile !== null && previewUrl !== null;

  const isProbing = probeStatus === "probing";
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

  // Abort any running probe, extraction, animation frame, or transition timer cleanly on unmount.
  useEffect(() => {
    return () => {
      probeAbortRef.current?.abort();
      abortControllerRef.current?.abort();
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
      if (flipRafRef.current !== null) {
        window.cancelAnimationFrame(flipRafRef.current);
      }
    };
  }, []);

  // FLIP animation: physically glide the centered upload card into the left video preview frame.
  useLayoutEffect(() => {
    if (!hasVideo || !flipOriginRectRef.current || !previewViewportRef.current) return;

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

    // Force style flush so the inverted starting frame paints before playing.
    node.getBoundingClientRect();

    flipRafRef.current = window.requestAnimationFrame(() => {
      node.style.transition = "transform 720ms cubic-bezier(0.22, 1, 0.36, 1)";
      node.style.transform = "translate3d(0px, 0px, 0) scale(1, 1)";
      flipRafRef.current = null;
    });
  }, [hasVideo]);

  const startAutoProbe = useCallback(async (file: File) => {
    probeAbortRef.current?.abort();
    const controller = new AbortController();
    probeAbortRef.current = controller;
    setProbeStatus("probing");
    setProbeError(null);

    try {
      const metadata = await probeVideoFileWithFFmpeg(file, undefined, controller.signal);
      if (controller.signal.aborted) return;
      setProbedMetadata(metadata);
      setProbeStatus(deriveProbeStatus(metadata));
      if (metadata.durationSeconds > 0) {
        setTrim((prev) =>
          prev.endSeconds > 0 && prev.endSeconds <= metadata.durationSeconds + 0.01
            ? prev
            : getInitialTrim(metadata.durationSeconds),
        );
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof FramecutEngineError && error.code === "CANCELLED") {
        setProbeStatus("idle");
        return;
      }
      setProbeStatus("failed");
      setProbeError(
        error instanceof FramecutEngineError ? error.message : "We couldn't read this video.",
      );
    } finally {
      if (probeAbortRef.current === controller) {
        probeAbortRef.current = null;
      }
    }
  }, []);

  const handleFileSelected = useCallback(
    (file: File) => {
      if (isTransitioning) return;

      const validation = validateVideoFile(file);
      if (!validation.valid) {
        setUploadErrors(validation.errors);
        return;
      }

      const isInitialEntry = selectedFile === null;
      if (isInitialEntry) {
        flipOriginRectRef.current = uploaderCardRef.current?.getBoundingClientRect() ?? null;
        setReplaceCount(0);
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
      } else {
        flipOriginRectRef.current = null;
        setReplaceCount((prev) => prev + 1);
      }

      probeAbortRef.current?.abort();
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;

      const nextObjectUrl = URL.createObjectURL(file);
      setUploadErrors([]);
      setFileValidation(validation);
      setMediaError(null);
      setProbedMetadata(null);
      setProbeError(null);
      setProcessingProgress(null);
      setArchiveResult(null);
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

      // Automatically inspect full metadata via FFmpeg.wasm without requiring a click.
      void startAutoProbe(file);
    },
    [isTransitioning, selectedFile, startAutoProbe],
  );

  const handleClearFile = useCallback(() => {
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
    setReplaceCount(0);
    probeAbortRef.current?.abort();
    probeAbortRef.current = null;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setSelectedFile(null);
    setPreviewUrl(null);
    setFileValidation(EMPTY_VALIDATION);
    setUploadErrors([]);
    setVideoInfo(null);
    setProbedMetadata(null);
    setProbeStatus("idle");
    setProbeError(null);
    setIsLoadingMetadata(false);
    setMediaError(null);
    setProcessingProgress(null);
    setArchiveResult(null);
    setTrim({ startSeconds: 0, endSeconds: 0 });
    setCurrentTime(0);
    setSeekTarget(null);
  }, []);

  const handleRetryProbe = useCallback(() => {
    if (!selectedFile || isProcessing) return;
    void startAutoProbe(selectedFile);
  }, [isProcessing, selectedFile, startAutoProbe]);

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

    probeAbortRef.current?.abort();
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
        onMetadataProbed: (meta) => {
          setProbedMetadata(meta);
          setProbeStatus(deriveProbeStatus(meta));
          setProbeError(null);
        },
      });
      setArchiveResult(result);
    } catch (error) {
      if (error instanceof FramecutEngineError && error.code === "CANCELLED") {
        setProcessingProgress({
          stage: "cancelled",
          percent: null,
          processedFrames: 0,
          message: "Frame extraction stopped.",
        });
      } else {
        const message =
          error instanceof FramecutEngineError
            ? error.message
            : "Something went wrong. Please try again.";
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
      errors: [...new Set(metadataValidation.errors)],
      warnings: [...new Set([...fileValidation.warnings, ...metadataValidation.warnings])],
    };
  }, [fileValidation.warnings, metadataValidation.errors, metadataValidation.warnings]);

  return (
    <main
      className={[
        "workspace-stage-transition mx-auto w-full px-4 sm:px-6",
        hasVideo
          ? "max-w-[1320px] py-6 lg:py-8"
          : "flex min-h-[calc(100vh-4rem)] max-w-[560px] items-center justify-center py-8",
      ].join(" ")}
    >
      {!hasVideo ? (
        <VideoUploader
          cardRef={uploaderCardRef}
          onFileSelected={handleFileSelected}
          disabled={isTransitioning}
          errorMessages={uploadErrors}
        />
      ) : (
        <div className="grid w-full grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10 xl:grid-cols-[minmax(0,1fr)_360px]">
          {/* Left column: Open-canvas Video Preview -> Filename -> Trim -> Source details */}
          <div className="min-w-0">
            <VideoPreview
              key="workspace-video-preview"
              viewportRef={previewViewportRef}
              isMorphing={isTransitioning}
              replaceKey={replaceCount}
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

            <div className="anim-workspace-reveal">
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
            </div>

            {uploadErrors.length > 0 && (
              <div
                role="alert"
                className="mt-4 rounded-[12px] border border-error-border bg-error-bg px-4 py-3 text-[12.5px] font-medium text-error-text"
              >
                {uploadErrors.map((msg, i) => (
                  <p key={`${i}-${msg}`}>{msg}</p>
                ))}
              </div>
            )}

            {fileAndMetadataMessages.errors.length > 0 && (
              <div
                role="alert"
                className="mt-4 rounded-[12px] border border-error-border bg-error-bg px-4 py-3 text-[12.5px] font-medium text-error-text"
              >
                {fileAndMetadataMessages.errors.map((err, i) => (
                  <p key={`${i}-${err}`}>{err}</p>
                ))}
              </div>
            )}

            {fileAndMetadataMessages.warnings.length > 0 && (
              <div className="mt-4 flex items-start gap-2 rounded-[12px] border border-warning-border bg-warning-bg px-4 py-3 text-[12.5px] font-medium text-warning-text">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <div className="space-y-0.5">
                  {fileAndMetadataMessages.warnings.map((warning, i) => (
                    <p key={`${i}-${warning}`}>{warning}</p>
                  ))}
                </div>
              </div>
            )}

            <div className="anim-workspace-reveal-late">
              <SourceVideoInfo
                videoInfo={videoInfo}
                probedMetadata={probedMetadata}
                probeStatus={probeStatus}
                probeError={probeError}
                isProcessing={isProcessing}
                onRetryProbe={handleRetryProbe}
              />
            </div>
          </div>

          {/* Sticky right column: slides in from right after video selection */}
          <div className="anim-sidebar-enter min-w-0 lg:sticky lg:top-20 lg:self-start">
            <ExtractionSettings
              value={extractionSettings}
              fpsPreset={fpsPreset}
              customFpsInput={customFpsInput}
              fpsValidation={fpsValidation}
              workspaceState={workspaceState}
              videoInfo={videoInfo}
              probedMetadata={probedMetadata}
              trim={effectiveDuration > 0 ? trim : null}
              isProcessing={isProcessing}
              isProbing={isProbing}
              processingProgress={processingProgress}
              archiveResult={archiveResult}
              canDirectSave={canDirectSave}
              directSaveEnabled={directSaveEnabled}
              onDirectSaveChange={setDirectSaveEnabled}
              onChange={setExtractionSettings}
              onFpsPresetChange={handleFpsPresetChange}
              onCustomFpsInputChange={handleCustomFpsInputChange}
              onExtract={handleExtractFrames}
              onCancelExtraction={handleCancelExtraction}
              onDownloadArchive={handleDownloadArchive}
              onResetExtraction={handleResetExtraction}
            />
          </div>
        </div>
      )}
    </main>
  );
}
