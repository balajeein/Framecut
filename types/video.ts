/**
 * Supported container formats (subject to browser and FFmpeg.wasm codec support).
 */
export type SupportedVideoContainer = "mp4" | "mov" | "mkv" | "webm";

/**
 * Supported output image formats for extracted frames.
 * JPEG is the default output format.
 */
export type FrameOutputFormat = "jpeg" | "png" | "webp";

/**
 * Extraction FPS selector presets.
 */
export type ExtractionFpsPreset = "original" | "60" | "30" | "24" | "15" | "12" | "custom";

/**
 * Application-wide processing constraints.
 */
export const VIDEO_CONSTRAINTS = {
  /** Maximum selectable trim window duration in seconds (5 minutes). */
  MAX_TRIM_DURATION_SECONDS: 300,
  /** Minimum custom extraction frame rate in FPS. */
  MIN_EXTRACTION_FPS: 1,
  /** Maximum supported source and extraction frame rate in FPS. */
  MAX_FRAME_RATE: 60,
  /** Maximum theoretical extracted frames (300s * 60 FPS). */
  MAX_EXTRACTED_FRAMES: 18_000,
  /** Accepted container extensions. */
  SUPPORTED_EXTENSIONS: ["mp4", "mov", "mkv", "webm"] as readonly SupportedVideoContainer[],
  /** Accepted MIME types reported by the File API. */
  SUPPORTED_MIME_TYPES: [
    "video/mp4",
    "video/quicktime",
    "video/x-matroska",
    "video/webm",
  ] as readonly string[],
  /** Default output image format. */
  DEFAULT_OUTPUT_FORMAT: "jpeg" as FrameOutputFormat,
} as const;

/**
 * High-level frontend workspace states before processing begins.
 */
export type WorkspaceState = "empty" | "loaded" | "ready";

/**
 * Lightweight video metadata read directly from the browser File API
 * and HTMLVideoElement without running FFmpeg.wasm.
 * FPS and codec remain null when the browser does not expose them.
 */
export interface BrowserVideoInfo {
  fileName: string;
  fileSize: number;
  mimeType: string;
  container: SupportedVideoContainer | string;
  durationSeconds: number;
  width: number;
  height: number;
  /** Source frame rate when reliably known; null in standard HTMLVideoElement preview. */
  frameRate: number | null;
  /** Codec identifier when reliably known; null in standard HTMLVideoElement preview. */
  codec: string | null;
  /** Whether the browser was able to decode metadata for playback preview. */
  canPlay: boolean;
}

/**
 * Detailed technical metadata extracted from a user-selected video file via FFmpeg/ffprobe.
 * Unknown properties are explicitly represented as null rather than guessed.
 */
export interface VideoMetadata {
  /** Original file name reported by the browser File API. */
  fileName: string;
  /** File size in bytes. */
  fileSize: number;
  /** MIME type reported by the browser (may be empty for some containers like MKV). */
  mimeType: string;
  /** Detected container format. */
  container: SupportedVideoContainer | string;
  /** Total video duration in seconds. */
  durationSeconds: number;
  /** Display width in pixels (original encoded width unless rotated). */
  width: number;
  /** Display height in pixels (original encoded height unless rotated). */
  height: number;
  /** Best available frame rate (average preferred when valid, else nominal < 1000); null if unknown. */
  frameRate: number | null;
  /** Stream nominal frame rate (`r_frame_rate`) in FPS; null if unknown. */
  nominalFrameRate: number | null;
  /** Stream average frame rate (`avg_frame_rate`) in FPS; null if unknown. */
  averageFrameRate: number | null;
  /** Total container/stream frame count when reported by ffprobe; null if unknown. */
  frameCount: number | null;
  /** Video codec identifier (e.g., h264, hevc, vp9, av1); null if unknown. */
  codec: string | null;
  /** Pixel format (e.g., yuv420p) when reported. */
  pixelFormat?: string;
  /** Stream or format bitrate in bits per second when reported; null if unknown. */
  bitrateBps: number | null;
  /** Stream time base (e.g., 1/90000) when reported. */
  timeBase?: string;
  /** Whether the video stream appears to use a variable frame rate (null if indeterminable). */
  isVariableFrameRate: boolean | null;
  /** Optional audio stream codec identifier. */
  audioCodec?: string;
}

/**
 * Selected trim segment relative to the source video timeline.
 * The uploaded video may exceed 5 minutes, but the selected trim window cannot.
 */
export interface TrimSettings {
  /** Start timestamp of the selected segment in seconds (>= 0). */
  startSeconds: number;
  /** End timestamp of the selected segment in seconds (> startSeconds). */
  endSeconds: number;
}

/**
 * User-configurable options for frame extraction.
 */
export interface ExtractionSettings {
  /** Output image format. Defaults to "jpeg". */
  outputFormat: FrameOutputFormat;
  /** Encoder quality setting (used for lossy formats such as JPEG; range 50–100, default 90). */
  quality: number;
  /**
   * Requested extraction frame rate (`null` = Original FPS; numeric 1..60 = evenly sampled FPS).
   * Sampling selects only distinct original frames with zero duplication or interpolation.
   */
  extractionFps: number | null;
  /** Optional output width in pixels. Omit to preserve original video width. */
  outputWidth?: number;
  /** Optional output height in pixels. Omit to preserve original video height. */
  outputHeight?: number;
}

/**
 * Parsed decoded timestamp for an individual extracted frame relative to trim start.
 */
export interface FrameTimestamp {
  /** Zero-based presentation timestamp (PTS) in seconds used for output filename bucketing. */
  relativeSeconds: number;
  /** Original decoded source frame timestamp relative to trim start (for traceability/debugging). */
  sourceRelativeSeconds?: number;
  /** Whole elapsed second bucket (0-based floor with microsecond boundary tolerance). */
  elapsedSecondBucket: number;
  /** Whole elapsed minutes component (>= 0). */
  minute: number;
  /** Whole seconds component within the elapsed minute (0–59). */
  second: number;
  /** 1-based frame index within that second bucket (resets every second). */
  frameInSecond: number;
}

/**
 * A single source frame chosen by the even frame sampler.
 */
export interface SampledFrameSelection {
  /** 0-based index of the chosen frame within the source frame sequence. */
  sourceFrameIndex: number;
  /** Actual decoded source PTS relative to trim start (seconds). */
  sourceTimestampSeconds: number;
  /** Target sampling timeline PTS relative to trim start (seconds). Used for output naming. */
  targetTimestampSeconds: number;
  /** Absolute difference `|sourceTimestampSeconds - targetTimestampSeconds|`. */
  offsetErrorSeconds: number;
}

/**
 * Result returned by `engine/frame-sampler.ts`.
 */
export interface FrameSamplingResult {
  /** Selected distinct original frames in strict chronological order. */
  selections: SampledFrameSelection[];
  /** Number of target sampling slots calculated from requested FPS & duration. */
  requestedTargetCount: number;
  /** Number of actual unique source frames selected. */
  selectedCount: number;
  /** Number of available source frames inspected. */
  sourceFrameCount: number;
  /** True when the source lacked enough distinct frames to fill every target slot (e.g., sparse VFR). */
  insufficientSourceFrames: boolean;
  /** Optional human-readable notes describing sampling limitations or adjustments. */
  notes: string[];
}

/**
 * Descriptor for a single extracted frame.
 */
export interface ExtractedFrame {
  /** Sequential 1-based index across the entire extraction run. */
  globalIndex: number;
  /** Unique, chronologically ordered filename (e.g., S1F1.jpg, M3S4F2.jpg). */
  fileName: string;
  /** Output image format extension without leading dot. */
  format: FrameOutputFormat;
  /** Output sampling timestamp (plus original source timestamp when sampled). */
  timestamp: FrameTimestamp;
  /** Encoded image size in bytes. */
  sizeBytes: number;
  /** Reference key for temporary storage (e.g., OPFS path). */
  storageKey?: string;
}

/**
 * Processing lifecycle statuses emitted during client-side extraction.
 */
export type ProcessingStatus =
  | "idle"
  | "loading-engine"
  | "probing"
  | "extracting"
  | "packaging"
  | "completed"
  | "cancelled"
  | "error";

/**
 * Progress snapshot emitted during client-side extraction.
 */
export interface ProcessingProgress {
  stage: ProcessingStatus;
  /** Progress percentage (0–100), or null when total work is unknown. */
  percent: number | null;
  /** Number of frames processed so far. */
  processedFrames: number;
  /** Estimated total frames (only when reliably known). */
  estimatedTotalFrames?: number;
  /** Estimated seconds remaining (only when reliably calculable). */
  etaSeconds?: number;
  /** Human-readable status message. */
  message: string;
}

/**
 * Result of validating a video file, metadata, or trim window.
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Summary of a completed ZIP archive ready for download.
 */
export interface ExtractionArchiveResult {
  /** Suggested archive download filename. */
  archiveFileName: string;
  /** Total number of extracted frames included in the ZIP. */
  frameCount: number;
  /** Total archive size in bytes. */
  sizeBytes: number;
  /** Requested extraction FPS (`null` = Original FPS). */
  extractionFps?: number | null;
  /** Generated ZIP Blob (omitted when written directly via File System Access API). */
  blob?: Blob;
  /** True when the archive was streamed directly to a user-selected file on disk. */
  savedDirectlyToDisk?: boolean;
}

/**
 * A single frame transferred to the ZIP packaging Web Worker.
 * Its `data` ArrayBuffer is passed in the Transferable list for zero-copy transfer.
 */
export interface ZipWorkerFramePayload {
  fileName: string;
  data: ArrayBuffer;
  /** Traceability metadata preserved during packaging. */
  sourceTimestampSeconds?: number;
  targetTimestampSeconds?: number;
}

/**
 * Messages sent from the main thread to workers/extraction.worker.ts.
 */
export type ZipWorkerRequestMessage =
  | {
      type: "init";
      archiveFileName: string;
      extractionFps?: number | null;
      useDirectStream?: boolean;
    }
  | { type: "add-batch"; frames: ZipWorkerFramePayload[] }
  | { type: "finalize" }
  | { type: "cancel" };

/**
 * Messages sent from workers/extraction.worker.ts back to the main thread.
 */
export type ZipWorkerResponseMessage =
  | { type: "ready" }
  | { type: "batch-added"; addedCount: number; totalCount: number }
  | { type: "progress"; percent: number; processedFiles: number }
  | {
      type: "completed";
      archiveFileName: string;
      frameCount: number;
      sizeBytes: number;
      extractionFps?: number | null;
      blob: Blob;
    }
  | { type: "cancelled" }
  | { type: "error"; message: string; code?: string };

/* ============================================================================
 * Frames -> Video types
 * ========================================================================== */

export type SupportedImageFormat = "jpeg" | "jpg" | "png" | "webp";
export type VideoOutputFormat = "mp4" | "webm";
export type VideoResolutionPreset = "original" | "720p" | "1080p" | "1440p" | "4k";
export type VideoFpsPreset = "12" | "15" | "24" | "30" | "60" | "custom";

export const IMAGE_SEQUENCE_CONSTRAINTS = {
  SUPPORTED_EXTENSIONS: ["jpeg", "jpg", "png", "webp"] as readonly SupportedImageFormat[],
  SUPPORTED_MIME_TYPES: ["image/jpeg", "image/png", "image/webp"] as readonly string[],
  MIN_FPS: 1,
  MAX_FPS: 60,
  DEFAULT_FPS: 24,
  DEFAULT_FORMAT: "mp4" as VideoOutputFormat,
  DEFAULT_RESOLUTION: "original" as VideoResolutionPreset,
} as const;

/**
 * Lightweight descriptor for an uploaded image in the Frames -> Video sequence.
 * Full-resolution decoded bitmaps are NEVER retained in React state.
 */
export interface ImageSequenceItem {
  id: string;
  file: File;
  fileName: string;
  /** Relative folder path when uploaded from a folder (falls back to fileName). */
  relativePath: string;
  format: SupportedImageFormat;
  fileSize: number;
  width: number;
  height: number;
  /** Original order index assigned on initial natural sort (used for Reset). */
  autoSortIndex: number;
}

/**
 * User-configurable settings for video creation from an image sequence.
 */
export interface VideoCreationSettings {
  fps: number;
  resolutionPreset: VideoResolutionPreset;
  outputFormat: VideoOutputFormat;
}

/**
 * Lifecycle statuses for Frames -> Video creation.
 */
export type VideoCreationStatus =
  | "idle"
  | "loading-images"
  | "preparing-sequence"
  | "initializing-encoder"
  | "encoding"
  | "finalizing"
  | "completed"
  | "cancelled"
  | "error";

export interface VideoCreationProgress {
  stage: VideoCreationStatus;
  /** Progress percentage (0–100) or null when not reliably measurable. */
  percent: number | null;
  processedFrames: number;
  totalFrames: number;
  message: string;
}

/**
 * Result metadata and Blob returned after encoding finishes.
 */
export interface GeneratedVideoResult {
  fileName: string;
  format: VideoOutputFormat;
  codec: string;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  durationSeconds: number;
  sizeBytes: number;
  blob: Blob;
}

/**
 * Messages sent to workers/video-creation.worker.ts for off-main-thread
 * image normalization and aspect-preserving canvas padding.
 */
export type VideoCreationWorkerRequest =
  | {
      type: "normalize-image";
      id: string;
      file: File;
      targetWidth: number;
      targetHeight: number;
      outputMime: "image/jpeg" | "image/png";
      quality?: number;
    }
  | { type: "cancel" };

export type VideoCreationWorkerResponse =
  | {
      type: "normalized";
      id: string;
      buffer: ArrayBuffer;
      width: number;
      height: number;
    }
  | { type: "cancelled" }
  | { type: "error"; id?: string; message: string; code?: string };
