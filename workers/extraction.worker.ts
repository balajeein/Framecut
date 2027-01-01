import { StreamingZipArchive } from "@/engine/zip-generator";
import type { ZipWorkerRequestMessage, ZipWorkerResponseMessage } from "@/types/video";

/**
 * Dedicated Web Worker for off-main-thread ZIP archive packaging.
 *
 * Architecture decision:
 * `@ffmpeg/ffmpeg` v0.13 already executes FFmpeg.wasm inside its own top-level Web Worker.
 * To avoid unsupported nested Web Workers (especially in Safari), FFmpeg runs in its own
 * top-level worker while `extraction.worker.ts` runs as a sibling top-level worker that
 * receives zero-copy Transferable ArrayBuffer frame batches and streams them into zip.js
 * with `useWebWorkers: false`.
 */
let activeArchive: StreamingZipArchive | null = null;
let activeExtractionFps: number | null = null;
let queue: Promise<void> = Promise.resolve();

function postWorkerMessage(message: ZipWorkerResponseMessage): void {
  self.postMessage(message);
}

async function handleRequest(data: ZipWorkerRequestMessage): Promise<void> {
  switch (data.type) {
    case "init": {
      if (activeArchive) {
        activeArchive.cancel();
      }
      activeExtractionFps = data.extractionFps ?? null;
      activeArchive = new StreamingZipArchive({
        archiveFileName: data.archiveFileName,
      });
      postWorkerMessage({ type: "ready" });
      break;
    }

    case "add-batch": {
      if (!activeArchive) {
        postWorkerMessage({
          type: "error",
          code: "ZIP_NOT_INITIALIZED",
          message: "ZIP archive worker was not initialized before receiving frames.",
        });
        return;
      }

      const entries = data.frames.map((frame) => ({
        fileName: frame.fileName,
        data: new Uint8Array(frame.data),
      }));

      const totalCount = await activeArchive.addBatch(entries);
      postWorkerMessage({
        type: "batch-added",
        addedCount: entries.length,
        totalCount,
      });
      break;
    }

    case "finalize": {
      if (!activeArchive) {
        postWorkerMessage({
          type: "error",
          code: "ZIP_NOT_INITIALIZED",
          message: "ZIP archive worker has no active archive to finalize.",
        });
        return;
      }

      const archive = activeArchive;
      activeArchive = null;
      const result = await archive.finalize();

      if (!result.blob) {
        postWorkerMessage({
          type: "error",
          code: "ZIP_EMPTY_BLOB",
          message: "Failed to produce downloadable ZIP archive data.",
        });
        return;
      }

      postWorkerMessage({
        type: "completed",
        archiveFileName: result.archiveFileName,
        frameCount: result.frameCount,
        sizeBytes: result.sizeBytes,
        extractionFps: activeExtractionFps,
        blob: result.blob,
      });
      activeExtractionFps = null;
      break;
    }

    case "cancel": {
      if (activeArchive) {
        activeArchive.cancel();
        activeArchive = null;
      }
      postWorkerMessage({ type: "cancelled" });
      break;
    }

    default: {
      const _exhaustive: never = data;
      postWorkerMessage({
        type: "error",
        code: "UNKNOWN_MESSAGE",
        message: `Unsupported worker message: ${String(_exhaustive)}`,
      });
    }
  }
}

self.addEventListener("message", (event: MessageEvent<ZipWorkerRequestMessage>) => {
  queue = queue
    .then(() => handleRequest(event.data))
    .catch((error: unknown) => {
      if (activeArchive) {
        activeArchive.cancel();
        activeArchive = null;
      }
      const message = error instanceof Error ? error.message : String(error);
      postWorkerMessage({
        type: "error",
        code: "ZIP_ERROR",
        message: `ZIP packaging failed: ${message}`,
      });
    });
});
