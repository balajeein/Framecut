import type { VideoCreationWorkerRequest, VideoCreationWorkerResponse } from "@/types/video";

/**
 * Dedicated sibling Web Worker for off-main-thread image normalization.
 *
 * Uses `createImageBitmap` (respecting EXIF orientation) and `OffscreenCanvas`
 * to fit each image onto a uniform target canvas with aspect-ratio preservation
 * and black letterboxing/pillarboxing, then transfers the encoded bytes zero-copy.
 *
 * Runs as a sibling top-level worker alongside @ffmpeg/ffmpeg's own worker so
 * zero nested Web Workers are created.
 */
function postResponse(message: VideoCreationWorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer);
}

async function normalizeImage(
  request: Extract<VideoCreationWorkerRequest, { type: "normalize-image" }>,
): Promise<void> {
  const { id, file, targetWidth, targetHeight, outputMime, quality = 0.94 } = request;

  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
    postResponse({
      type: "error",
      id,
      code: "OFFSCREEN_UNAVAILABLE",
      message: "OffscreenCanvas is unavailable in this browser worker context.",
    });
    return;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });

    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not acquire 2D rendering context.");
    }

    // Black padding background for mismatched aspect ratios (zero stretching).
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    const scale = Math.min(targetWidth / bitmap.width, targetHeight / bitmap.height);
    const drawWidth = Math.round(bitmap.width * scale);
    const drawHeight = Math.round(bitmap.height * scale);
    const offsetX = Math.floor((targetWidth - drawWidth) / 2);
    const offsetY = Math.floor((targetHeight - drawHeight) / 2);

    ctx.drawImage(bitmap, offsetX, offsetY, drawWidth, drawHeight);
    bitmap.close();
    bitmap = null;

    const blob = await canvas.convertToBlob({
      type: outputMime,
      quality: outputMime === "image/jpeg" ? quality : undefined,
    });
    const buffer = await blob.arrayBuffer();

    postResponse(
      {
        type: "normalized",
        id,
        buffer,
        width: targetWidth,
        height: targetHeight,
      },
      [buffer],
    );
  } catch (error) {
    if (bitmap) {
      bitmap.close();
    }
    console.debug("[Framecut image diagnostic]", file.name, error);
    postResponse({
      type: "error",
      id,
      code: "NORMALIZE_FAILED",
      message: `"${file.name}" couldn't be opened.`,
    });
  }
}

let queue: Promise<void> = Promise.resolve();

self.addEventListener("message", (event: MessageEvent<VideoCreationWorkerRequest>) => {
  const data = event.data;

  if (data.type === "cancel") {
    postResponse({ type: "cancelled" });
    return;
  }

  if (data.type === "normalize-image") {
    queue = queue.then(() => normalizeImage(data)).catch(() => {});
  }
});
