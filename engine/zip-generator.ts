import { BlobWriter, configure, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";

/**
 * Ensures zip.js runs directly in the current thread/worker without spawning nested
 * Web Workers (critical when running inside workers/extraction.worker.ts for Safari
 * compatibility and bundler predictability).
 */
export function configureZipForCurrentContext(): void {
  configure({ useWebWorkers: false });
}

export interface StreamingZipEntry {
  fileName: string;
  data: Uint8Array;
}

export interface StreamingZipWriterOptions {
  /** Archive filename (`.zip` appended if omitted). */
  archiveFileName: string;
  /**
   * Optional WritableStream target (e.g., from File System Access API
   * `FileSystemFileHandle.createWritable()`) to stream directly to disk without
   * accumulating the complete ZIP archive in RAM.
   */
  writableStream?: WritableStream<Uint8Array>;
}

export interface FinalizedZipResult {
  archiveFileName: string;
  frameCount: number;
  sizeBytes: number;
  blob?: Blob;
  savedDirectlyToDisk: boolean;
}

/**
 * Ensures a filename ends with `.zip` and strips path separators.
 */
export function normalizeArchiveFileName(name: string): string {
  const sanitized = name.replace(/[\\/:*?"<>|]/g, "_").trim() || "Framecut_Export.zip";
  return sanitized.toLowerCase().endsWith(".zip") ? sanitized : `${sanitized}.zip`;
}

/**
 * Streaming ZIP writer backed by zip.js.
 *
 * Uses `level: 0` (STORE) because JPEG, PNG, and WebP images are already compressed.
 * Skipping redundant DEFLATE re-compression makes packaging 10–30x faster and keeps
 * memory and CPU usage dramatically lower on large frame counts.
 */
export class StreamingZipArchive {
  readonly archiveFileName: string;
  private readonly writer: ZipWriter<Blob | undefined>;
  private readonly blobWriter: BlobWriter | null;
  private readonly usesDirectStream: boolean;
  private readonly addedNames = new Set<string>();
  private totalBytesWritten = 0;
  private closed = false;

  constructor(options: StreamingZipWriterOptions) {
    configureZipForCurrentContext();
    this.archiveFileName = normalizeArchiveFileName(options.archiveFileName);

    if (options.writableStream) {
      this.blobWriter = null;
      this.usesDirectStream = true;
      this.writer = new ZipWriter(options.writableStream, {
        level: 0,
        bufferedWrite: false,
      });
    } else {
      this.blobWriter = new BlobWriter("application/zip");
      this.usesDirectStream = false;
      this.writer = new ZipWriter(this.blobWriter, {
        level: 0,
      });
    }
  }

  /**
   * Appends a single frame entry to the archive, rejecting duplicate filenames.
   */
  async addFrame(entry: StreamingZipEntry): Promise<void> {
    if (this.closed) {
      throw new Error("Cannot add frames to a finalized or cancelled ZIP archive.");
    }
    if (this.addedNames.has(entry.fileName)) {
      throw new Error(`Duplicate frame filename rejected: ${entry.fileName}`);
    }

    await this.writer.add(entry.fileName, new Uint8ArrayReader(entry.data), {
      level: 0,
      lastModDate: new Date(),
    });

    this.addedNames.add(entry.fileName);
    this.totalBytesWritten += entry.data.byteLength;
  }

  /**
   * Appends a batch of frames in chronological order.
   */
  async addBatch(entries: readonly StreamingZipEntry[]): Promise<number> {
    for (const entry of entries) {
      await this.addFrame(entry);
    }
    return this.addedNames.size;
  }

  getFrameCount(): number {
    return this.addedNames.size;
  }

  /**
   * Finalizes the archive and returns either the resulting Blob or direct-stream metadata.
   */
  async finalize(): Promise<FinalizedZipResult> {
    if (this.closed) {
      throw new Error("ZIP archive has already been finalized or cancelled.");
    }
    this.closed = true;

    await this.writer.close();

    if (this.usesDirectStream || !this.blobWriter) {
      return {
        archiveFileName: this.archiveFileName,
        frameCount: this.addedNames.size,
        sizeBytes: this.totalBytesWritten,
        savedDirectlyToDisk: true,
      };
    }

    const blob = await this.blobWriter.getData();
    return {
      archiveFileName: this.archiveFileName,
      frameCount: this.addedNames.size,
      sizeBytes: blob.size,
      blob,
      savedDirectlyToDisk: false,
    };
  }

  /**
   * Aborts and releases internal state on cancellation.
   */
  cancel(): void {
    this.closed = true;
    this.addedNames.clear();
  }
}

/**
 * Convenience helper to package a list of in-memory frames into a ZIP Blob.
 * Used mainly by automated tests and small batches.
 */
export async function generateFramesZip(
  archiveFileName: string,
  frames: readonly StreamingZipEntry[],
): Promise<{ archiveFileName: string; frameCount: number; sizeBytes: number; blob: Blob }> {
  const archive = new StreamingZipArchive({ archiveFileName });
  await archive.addBatch(frames);
  const result = await archive.finalize();
  if (!result.blob) {
    throw new Error("Expected a ZIP Blob from in-memory packaging.");
  }
  return {
    archiveFileName: result.archiveFileName,
    frameCount: result.frameCount,
    sizeBytes: result.sizeBytes,
    blob: result.blob,
  };
}
