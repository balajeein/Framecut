/**
 * Main-thread browser download helper.
 * Kept separate from lib/file-utils.ts so shared utilities remain Web Worker-compatible.
 */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Defer revocation slightly so the browser starts reading the Blob.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
