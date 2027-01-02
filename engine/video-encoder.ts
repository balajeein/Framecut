import type { FFmpeg } from "@ffmpeg/ffmpeg";
import {
  cleanupVirtualDir,
  ensureDirectory,
  FramecutEngineError,
  safeDeleteFile,
  toEngineError,
} from "@/lib/ffmpeg";
import {
  buildGeneratedVideoFileName,
  estimateSequenceDurationSeconds,
} from "@/engine/image-sequence";
import type { GeneratedVideoResult, VideoCreationProgress, VideoOutputFormat } from "@/types/video";

export interface PreparedSequenceFrame {
  /** Encoded uniform image bytes (JPEG or PNG). */
  data: Uint8Array;
  /** File extension without dot (e.g., "jpg" or "png"). */
  extension: "jpg" | "png";
}

export interface EncodeSequenceOptions {
  ffmpeg: FFmpeg;
  jobId: string;
  frameCount: number;
  width: number;
  height: number;
  fps: number;
  outputFormat: VideoOutputFormat;
  /** Image sequence extension stored inside `/seq_${jobId}/`. */
  frameExtension: "jpg" | "png";
  /**
   * Async provider yielding each prepared frame sequentially so full-res frames are
   * written to FFmpeg's virtual FS one at a time and freed from JS memory immediately.
   */
  readFrameAt: (index: number) => Promise<Uint8Array>;
  onProgress?: (progress: VideoCreationProgress) => void;
  signal?: AbortSignal;
}

/**
 * Formats an FPS number accurately for FFmpeg `-framerate` / `-r` arguments.
 */
function formatFfmpegFps(fps: number): string {
  return Math.abs(fps - Math.round(fps)) < 1e-6
    ? String(Math.round(fps))
    : fps.toFixed(6).replace(/\.?0+$/, "");
}

/**
 * Builds FFmpeg arguments to encode a numbered image sequence into MP4 (H.264) or WebM (VP9/VP8).
 *
 * Accuracy guarantees:
 * - `-framerate <fps> -start_number 1 -i <pattern>` maps exactly 1 image to 1 output frame.
 * - `scale=W:H:force_original_aspect_ratio=decrease,pad=W:H:(ow-iw)/2:(oh-ih)/2:black,setsar=1`
 *   guarantees consistent canvas dimensions with aspect-ratio preservation and black padding
 *   (zero stretching), even when called directly with mixed-size frames.
 * - `-frames:v <frameCount>` guarantees no trailing duplicated or missing frames.
 */
export function buildVideoEncoderArgs(options: {
  inputPattern: string;
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  outputFormat: VideoOutputFormat;
  webmCodec?: "libvpx-vp9" | "libvpx";
}): string[] {
  const {
    inputPattern,
    outputPath,
    width,
    height,
    fps,
    frameCount,
    outputFormat,
    webmCodec = "libvpx-vp9",
  } = options;

  const fpsStr = formatFfmpegFps(fps);
  const vf = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`;

  const baseArgs = [
    "-framerate",
    fpsStr,
    "-start_number",
    "1",
    "-i",
    inputPattern,
    "-vf",
    vf,
    "-frames:v",
    String(frameCount),
    "-r",
    fpsStr,
    "-pix_fmt",
    "yuv420p",
  ];

  if (outputFormat === "mp4") {
    return [
      ...baseArgs,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-movflags",
      "+faststart",
      outputPath,
    ];
  }

  if (webmCodec === "libvpx-vp9") {
    return [
      ...baseArgs,
      "-c:v",
      "libvpx-vp9",
      "-b:v",
      "0",
      "-crf",
      "30",
      "-deadline",
      "realtime",
      "-cpu-used",
      "4",
      outputPath,
    ];
  }

  return [...baseArgs, "-c:v", "libvpx", "-b:v", "2M", "-deadline", "realtime", outputPath];
}

/**
 * Encodes an ordered sequence of images into an MP4 (H.264) or WebM (VP9, with VP8 fallback)
 * video Blob using the shared FFmpeg.wasm instance.
 *
 * Cleans up all temporary sequence files and output files before returning.
 */
export async function encodeImageSequenceToVideo(
  options: EncodeSequenceOptions,
): Promise<GeneratedVideoResult> {
  const {
    ffmpeg,
    jobId,
    frameCount,
    width,
    height,
    fps,
    outputFormat,
    frameExtension,
    readFrameAt,
    onProgress,
    signal,
  } = options;

  if (frameCount <= 0) {
    throw new FramecutEngineError("EMPTY_SEQUENCE", "Add at least one image first.");
  }

  const seqDir = `/seq_${jobId}`;
  const inputPattern = `${seqDir}/frame_%06d.${frameExtension}`;
  const outputPath = `/out_${jobId}.${outputFormat}`;
  const expectedDuration = estimateSequenceDurationSeconds(frameCount, fps);

  const onFfmpegProgress = ({ progress }: { progress: number }) => {
    if (!onProgress || !Number.isFinite(progress)) return;
    const clamped = Math.max(0, Math.min(1, progress));
    const encodedFrames = Math.min(frameCount, Math.round(clamped * frameCount));
    onProgress({
      stage: "encoding",
      percent: Math.min(98, Math.round(clamped * 100)),
      processedFrames: encodedFrames,
      totalFrames: frameCount,
      message: `Frame ${encodedFrames.toLocaleString("en-US")} of ${frameCount.toLocaleString("en-US")}`,
    });
  };

  try {
    if (signal?.aborted) {
      throw new FramecutEngineError("CANCELLED", "Stopped.");
    }

    await ensureDirectory(ffmpeg, seqDir);

    // Prepare & write frames sequentially to avoid keeping all raw buffers in JS memory.
    for (let i = 0; i < frameCount; i += 1) {
      if (signal?.aborted) {
        throw new FramecutEngineError("CANCELLED", "Stopped.");
      }

      onProgress?.({
        stage: "preparing-sequence",
        percent: Math.round((i / frameCount) * 100),
        processedFrames: i,
        totalFrames: frameCount,
        message: `Image ${i + 1} of ${frameCount}`,
      });

      const frameBytes = await readFrameAt(i);
      const seqNum = String(i + 1).padStart(6, "0");
      // Copy into an owned Uint8Array because ffmpeg.writeFile transfers/detaches the underlying buffer.
      await ffmpeg.writeFile(`${seqDir}/frame_${seqNum}.${frameExtension}`, frameBytes.slice());
    }

    if (signal?.aborted) {
      throw new FramecutEngineError("CANCELLED", "Stopped.");
    }

    onProgress?.({
      stage: "encoding",
      percent: 0,
      processedFrames: 0,
      totalFrames: frameCount,
      message: "Creating your video...",
    });

    ffmpeg.on("progress", onFfmpegProgress);

    let usedCodec = outputFormat === "mp4" ? "h264" : "vp9";
    let exitCode = await ffmpeg.exec(
      buildVideoEncoderArgs({
        inputPattern,
        outputPath,
        width,
        height,
        fps,
        frameCount,
        outputFormat,
        webmCodec: "libvpx-vp9",
      }),
      -1,
      { signal },
    );

    // Automatic fallback to VP8 if VP9 encoding fails in a constrained environment.
    if (exitCode !== 0 && outputFormat === "webm" && !signal?.aborted) {
      await safeDeleteFile(ffmpeg, outputPath);
      usedCodec = "vp8";
      onProgress?.({
        stage: "encoding",
        percent: 0,
        processedFrames: 0,
        totalFrames: frameCount,
        message: "Creating your video...",
      });
      exitCode = await ffmpeg.exec(
        buildVideoEncoderArgs({
          inputPattern,
          outputPath,
          width,
          height,
          fps,
          frameCount,
          outputFormat: "webm",
          webmCodec: "libvpx",
        }),
        -1,
        { signal },
      );
    }

    ffmpeg.off("progress", onFfmpegProgress);

    if (signal?.aborted) {
      throw new FramecutEngineError("CANCELLED", "Stopped.");
    }

    if (exitCode !== 0) {
      throw new FramecutEngineError(
        "ENCODE_FAILED",
        "Couldn't create your video. Try a smaller size or different format.",
        `ffmpeg exited with code ${exitCode}`,
      );
    }

    onProgress?.({
      stage: "finalizing",
      percent: 99,
      processedFrames: frameCount,
      totalFrames: frameCount,
      message: "Finishing up...",
    });

    const outputBytes = (await ffmpeg.readFile(outputPath)) as Uint8Array;
    if (!outputBytes || outputBytes.byteLength === 0) {
      throw new FramecutEngineError("EMPTY_OUTPUT", "Something went wrong. Please try again.");
    }

    const mimeType = outputFormat === "mp4" ? "video/mp4" : "video/webm";
    const ownedCopy = new Uint8Array(outputBytes.byteLength);
    ownedCopy.set(outputBytes);
    const blob = new Blob([ownedCopy], { type: mimeType });

    const fileName = buildGeneratedVideoFileName(fps, outputFormat);

    onProgress?.({
      stage: "completed",
      percent: 100,
      processedFrames: frameCount,
      totalFrames: frameCount,
      message: "Your video is ready!",
    });

    return {
      fileName,
      format: outputFormat,
      codec: usedCodec,
      width,
      height,
      fps,
      frameCount,
      durationSeconds: expectedDuration,
      sizeBytes: blob.size,
      blob,
    };
  } catch (error) {
    ffmpeg.off("progress", onFfmpegProgress);
    throw toEngineError(error, "ENCODE_FAILED");
  } finally {
    ffmpeg.off("progress", onFfmpegProgress);
    await cleanupVirtualDir(ffmpeg, seqDir);
    await safeDeleteFile(ffmpeg, outputPath);
  }
}
