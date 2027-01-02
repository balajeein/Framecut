import { FFmpeg, FFFSType } from "@ffmpeg/ffmpeg";

/**
 * FFmpeg.wasm loader configuration.
 * Binaries are served same-origin from /public/ffmpeg/ to satisfy
 * Cross-Origin-Embedder-Policy: require-corp and avoid external CDN fetches.
 */
export interface FFmpegLoadConfig {
  /** Base path where ffmpeg-core.js and ffmpeg-core.wasm are hosted locally. */
  coreBaseUrl: string;
}

export const DEFAULT_FFMPEG_CONFIG: FFmpegLoadConfig = {
  coreBaseUrl: "/ffmpeg",
};

export interface FFmpegLogEntry {
  type: string;
  message: string;
}

/**
 * Custom error class with user-friendly messages and optional diagnostic details.
 */
export class FramecutEngineError extends Error {
  readonly code: string;
  readonly diagnostic?: string;

  constructor(code: string, message: string, diagnostic?: string) {
    super(message);
    this.name = "FramecutEngineError";
    this.code = code;
    this.diagnostic = diagnostic;
  }
}

let activeInstance: FFmpeg | null = null;
let loadingPromise: Promise<FFmpeg> | null = null;

/**
 * Checks whether the current execution context supports SharedArrayBuffer
 * (requires Cross-Origin-Opener-Policy: same-origin and
 * Cross-Origin-Embedder-Policy: require-corp).
 */
export function isCrossOriginIsolatedContext(): boolean {
  return typeof globalThis.crossOriginIsolated === "boolean" && globalThis.crossOriginIsolated;
}

/**
 * Translates raw FFmpeg.wasm errors into actionable user-facing errors
 * while retaining original diagnostics for development logs.
 */
export function toEngineError(error: unknown, fallbackCode = "FFMPEG_ERROR"): FramecutEngineError {
  if (error instanceof FramecutEngineError) {
    return error;
  }

  if (error instanceof DOMException && error.name === "AbortError") {
    return new FramecutEngineError("CANCELLED", "Stopped.", error.message);
  }

  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const lower = raw.toLowerCase();

  if (lower.includes("terminated") || lower.includes("abort")) {
    return new FramecutEngineError("CANCELLED", "Stopped.", raw);
  }

  if (
    lower.includes("out of memory") ||
    lower.includes("memory access out of bounds") ||
    lower.includes("cannot enlarge memory") ||
    lower.includes("oom")
  ) {
    console.debug("[Framecut diagnostic]", raw);
    return new FramecutEngineError(
      "OUT_OF_MEMORY",
      "Not enough memory. Try a shorter part of your video.",
      raw,
    );
  }

  if (lower.includes("not a webassembly file") || lower.includes("magic")) {
    console.debug("[Framecut diagnostic]", raw);
    return new FramecutEngineError(
      "ASSET_LOAD_ERROR",
      "Something went wrong. Please reload and try again.",
      raw,
    );
  }

  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    console.debug("[Framecut diagnostic]", raw);
    return new FramecutEngineError(
      "ASSET_LOAD_ERROR",
      "Something went wrong. Please try again.",
      raw,
    );
  }

  if (lower.includes("cross-origin isolated")) {
    console.debug("[Framecut diagnostic]", raw);
    return new FramecutEngineError(
      "COI_REQUIRED",
      "This browser isn't ready to process your video.",
      raw,
    );
  }

  if (lower.includes("storage") || lower.includes("quota")) {
    console.debug("[Framecut diagnostic]", raw);
    return new FramecutEngineError("STORAGE_ERROR", "Not enough space to save your files.", raw);
  }

  console.debug("[Framecut diagnostic]", raw);
  return new FramecutEngineError(fallbackCode, "Something went wrong. Please try again.", raw);
}

function resolveAbsoluteUrl(pathOrUrl: string): string {
  if (/^(https?:|file:|blob:)/i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const base =
    typeof globalThis.location !== "undefined" && globalThis.location.origin
      ? globalThis.location.origin
      : "";
  const normalized = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${normalized}`;
}

/**
 * Lazily initializes and returns the singleton FFmpeg.wasm instance.
 * Concurrent calls share the same initialization Promise to avoid duplicate loads.
 *
 * Architecture note: @ffmpeg/ffmpeg already executes FFmpeg inside its own dedicated
 * Web Worker (worker.js). Keep this call orchestrated off heavy UI work so no nested
 * worker hierarchy is created.
 */
export async function getFFmpegInstance(
  config: Partial<FFmpegLoadConfig> = {},
  signal?: AbortSignal,
): Promise<FFmpeg> {
  if (signal?.aborted) {
    throw new FramecutEngineError("CANCELLED", "Stopped.");
  }

  if (activeInstance?.loaded) {
    return activeInstance;
  }

  if (loadingPromise) {
    return loadingPromise;
  }

  const mergedConfig: FFmpegLoadConfig = {
    ...DEFAULT_FFMPEG_CONFIG,
    ...config,
  };

  const baseUrl = mergedConfig.coreBaseUrl.replace(/\/+$/, "");
  const coreURL = resolveAbsoluteUrl(`${baseUrl}/ffmpeg-core.js`);
  const wasmURL = resolveAbsoluteUrl(`${baseUrl}/ffmpeg-core.wasm`);

  loadingPromise = (async () => {
    const ffmpeg = new FFmpeg();
    try {
      await ffmpeg.load({ coreURL, wasmURL }, { signal });
      activeInstance = ffmpeg;
      return ffmpeg;
    } catch (error) {
      ffmpeg.terminate();
      activeInstance = null;
      throw toEngineError(error, "INIT_FAILED");
    } finally {
      loadingPromise = null;
    }
  })();

  return loadingPromise;
}

/**
 * Terminates and clears the active FFmpeg.wasm instance so memory is fully released.
 * Also used for hard cancellation when a long-running exec/ffprobe must stop immediately.
 */
export async function disposeFFmpegInstance(): Promise<void> {
  const instance = activeInstance;
  activeInstance = null;
  loadingPromise = null;

  if (instance) {
    try {
      instance.terminate();
    } catch {
      // Worker may already be terminated.
    }
  }
}

/**
 * Mounts a browser File directly into FFmpeg's virtual filesystem using WORKERFS
 * to avoid duplicating multi-hundred-MB source files into WASM linear memory.
 * Falls back cleanly to a direct copy only if WORKERFS mounting fails.
 */
export async function mountSourceFile(
  ffmpeg: FFmpeg,
  file: File,
  mountPoint = "/input",
): Promise<{ inputPath: string; mounted: boolean; cleanup: () => Promise<void> }> {
  const safeName = file.name.replace(/[^\w.\-]/g, "_") || "input.mp4";
  const mountPath = mountPoint.replace(/\/+$/, "");

  await ensureDirectory(ffmpeg, mountPath);

  try {
    const mounted = await ffmpeg.mount(FFFSType.WORKERFS, { files: [file] }, mountPath);
    if (mounted) {
      const inputPath = `${mountPath}/${file.name}`;
      return {
        inputPath,
        mounted: true,
        cleanup: async () => {
          try {
            await ffmpeg.unmount(mountPath);
          } catch {
            // Ignore if instance was terminated.
          }
        },
      };
    }
  } catch {
    // Fall back to direct file copy when WORKERFS is unavailable (e.g., certain environments).
  }

  const inputPath = `${mountPath}/${safeName}`;
  const buffer = new Uint8Array(await file.arrayBuffer());
  await ffmpeg.writeFile(inputPath, buffer);
  return {
    inputPath,
    mounted: false,
    cleanup: async () => {
      try {
        await ffmpeg.deleteFile(inputPath);
      } catch {
        // Ignore missing file or terminated worker.
      }
    },
  };
}

/**
 * Creates a directory in FFmpeg's virtual FS, ignoring EEXIST errors.
 */
export async function ensureDirectory(ffmpeg: FFmpeg, dirPath: string): Promise<void> {
  try {
    await ffmpeg.createDir(dirPath);
  } catch {
    // Directory likely already exists.
  }
}

/**
 * Recursively removes a directory and all its contents inside FFmpeg's virtual FS.
 */
export async function cleanupVirtualDir(ffmpeg: FFmpeg, dirPath: string): Promise<void> {
  try {
    const entries = await ffmpeg.listDir(dirPath);
    for (const entry of entries) {
      if (entry.name === "." || entry.name === "..") continue;
      const fullPath = `${dirPath}/${entry.name}`;
      if (entry.isDir) {
        await cleanupVirtualDir(ffmpeg, fullPath);
      } else {
        try {
          await ffmpeg.deleteFile(fullPath);
        } catch {
          // Best-effort cleanup.
        }
      }
    }
    try {
      await ffmpeg.deleteDir(dirPath);
    } catch {
      // Root or already removed.
    }
  } catch {
    // Directory doesn't exist or worker terminated.
  }
}

/**
 * Safely deletes a single virtual FS file.
 */
export async function safeDeleteFile(ffmpeg: FFmpeg, path: string): Promise<void> {
  try {
    await ffmpeg.deleteFile(path);
  } catch {
    // File missing or worker terminated.
  }
}
