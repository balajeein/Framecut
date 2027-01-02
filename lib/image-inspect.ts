import { validateImageFileBasic, validateImageMagicBytes } from "@/engine/image-sequence";
import type { SupportedImageFormat } from "@/types/video";

/**
 * Main-thread image inspection helper (reads binary magic bytes and natural dimensions
 * without retaining full decoded bitmaps in memory).
 * Kept separate from engine/image-sequence.ts so core sequence logic remains worker-safe.
 */
export async function inspectImageFile(
  file: File,
): Promise<{ width: number; height: number; format: SupportedImageFormat }> {
  const basic = validateImageFileBasic(file);
  if (!basic.valid) {
    throw new Error(basic.errors[0] ?? "This image type isn't supported.");
  }

  const headerSlice = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const detectedFormat = validateImageMagicBytes(headerSlice);
  if (!detectedFormat) {
    throw new Error(`"${file.name}" couldn't be opened.`);
  }

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      const width = bitmap.width;
      const height = bitmap.height;
      bitmap.close();
      if (width <= 0 || height <= 0) {
        throw new Error(`"${file.name}" couldn't be opened.`);
      }
      return { width, height, format: detectedFormat };
    } catch {
      throw new Error(`"${file.name}" couldn't be opened.`);
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      URL.revokeObjectURL(url);
      if (width <= 0 || height <= 0) {
        reject(new Error(`"${file.name}" couldn't be opened.`));
        return;
      }
      resolve({ width, height, format: detectedFormat });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`"${file.name}" couldn't be opened.`));
    };
    img.src = url;
  });
}
