import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { FramecutEngineError, safeDeleteFile, toEngineError } from "@/lib/ffmpeg";
import { detectVideoContainer } from "@/lib/validation";
import type { VideoMetadata } from "@/types/video";

interface RawFFprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  bit_rate?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  nb_frames?: string;
  time_base?: string;
  duration?: string;
  tags?: Record<string, string>;
  side_data_list?: Array<{ rotation?: number }>;
}

interface RawFFprobeOutput {
  streams?: RawFFprobeStream[];
  format?: {
    duration?: string;
    format_name?: string;
    bit_rate?: string;
    size?: string;
  };
}

/**
 * Parses FFmpeg rational frame rate strings like "30000/1001" or "60/1".
 * Returns null for invalid, zero, or indeterminate ("0/0") ratios.
 */
export function parseRationalFrameRate(raw?: string): number | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "0/0") return null;

  const parts = trimmed.split("/");
  if (parts.length === 1) {
    const val = Number(parts[0]);
    return Number.isFinite(val) && val > 0 ? val : null;
  }

  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0 || num <= 0) {
      return null;
    }
    const fps = num / den;
    return Number.isFinite(fps) && fps > 0 ? fps : null;
  }

  return null;
}

/**
 * Determines whether a stream appears to use a variable frame rate (VFR).
 * Returns null when insufficient information is available rather than guessing.
 *
 * Careful heuristic:
 * - Compare nominal (`r_frame_rate`) and average (`avg_frame_rate`) only when both exist.
 * - Container timebase artifacts (e.g., `r_frame_rate` = 90000 or 1000) indicate VFR or
 *   unspecified nominal rate, NOT necessarily a 90,000 FPS video.
 * - A > 1.5% discrepancy between nominal and average strongly indicates VFR.
 */
export function detectVariableFrameRate(
  nominalFps: number | null,
  averageFps: number | null,
): boolean | null {
  if (nominalFps === null || averageFps === null) {
    return null;
  }
  if (nominalFps <= 0 || averageFps <= 0) {
    return null;
  }
  const relativeDiff = Math.abs(nominalFps - averageFps) / Math.max(nominalFps, averageFps);
  return relativeDiff > 0.015;
}

/**
 * Parses JSON output produced by ffprobe into typed VideoMetadata.
 */
export function parseFFprobeJson(
  jsonText: string,
  fileMeta: { fileName: string; fileSize: number; mimeType: string; container: string },
): VideoMetadata {
  let parsed: RawFFprobeOutput;
  try {
    parsed = JSON.parse(jsonText) as RawFFprobeOutput;
  } catch (err) {
    throw new FramecutEngineError(
      "PROBE_FAILED",
      "Could not parse video metadata. The file may be corrupted or unsupported.",
      String(err),
    );
  }

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === "video");
  if (!videoStream) {
    throw new FramecutEngineError(
      "NO_VIDEO_STREAM",
      "No video stream was found in this file. Please upload a valid video.",
    );
  }

  const audioStream = streams.find((s) => s.codec_type === "audio");

  const width =
    typeof videoStream.width === "number" && Number.isFinite(videoStream.width)
      ? videoStream.width
      : 0;
  const height =
    typeof videoStream.height === "number" && Number.isFinite(videoStream.height)
      ? videoStream.height
      : 0;

  const durationRaw = videoStream.duration ?? parsed.format?.duration;
  const durationSeconds = durationRaw ? Number(durationRaw) : 0;

  const nominalFrameRate = parseRationalFrameRate(videoStream.r_frame_rate);
  const averageFrameRate = parseRationalFrameRate(videoStream.avg_frame_rate);
  const isVariableFrameRate = detectVariableFrameRate(nominalFrameRate, averageFrameRate);

  // Prefer average FPS when nominal looks like a raw container clock (>= 1000 Hz)
  // or when average FPS is available and finite.
  const frameRate =
    averageFrameRate !== null
      ? averageFrameRate
      : nominalFrameRate !== null && nominalFrameRate < 1000
        ? nominalFrameRate
        : null;

  const nbFrames = videoStream.nb_frames ? Number(videoStream.nb_frames) : NaN;
  const frameCount = Number.isFinite(nbFrames) && nbFrames > 0 ? Math.floor(nbFrames) : null;

  const rawBitrate = videoStream.bit_rate ?? parsed.format?.bit_rate;
  const parsedBitrate = rawBitrate ? Number(rawBitrate) : NaN;
  const bitrateBps =
    Number.isFinite(parsedBitrate) && parsedBitrate > 0 ? Math.round(parsedBitrate) : null;

  return {
    fileName: fileMeta.fileName,
    fileSize: fileMeta.fileSize,
    mimeType: fileMeta.mimeType,
    container: fileMeta.container,
    durationSeconds: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0,
    width,
    height,
    frameRate,
    nominalFrameRate,
    averageFrameRate,
    frameCount,
    codec: videoStream.codec_name ?? null,
    pixelFormat: videoStream.pix_fmt,
    bitrateBps,
    timeBase: videoStream.time_base,
    isVariableFrameRate,
    audioCodec: audioStream?.codec_name,
  };
}

/**
 * Probes an already-mounted video file inside FFmpeg.wasm using the built-in `ffprobe`
 * command with JSON output.
 */
export async function probeVideo(
  ffmpeg: FFmpeg,
  inputPath: string,
  file: Pick<File, "name" | "size" | "type">,
  signal?: AbortSignal,
): Promise<VideoMetadata> {
  const probeOutputPath = `/probe_${Date.now()}.json`;

  try {
    const exitCode = await ffmpeg.ffprobe(
      [
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        inputPath,
        "-o",
        probeOutputPath,
      ],
      -1,
      { signal },
    );

    if (exitCode !== 0) {
      throw new FramecutEngineError(
        "PROBE_FAILED",
        "Unable to inspect this video file. It may be corrupted or use an unsupported codec.",
        `ffprobe exited with code ${exitCode}`,
      );
    }

    const rawBytes = (await ffmpeg.readFile(probeOutputPath)) as Uint8Array;
    const jsonText = new TextDecoder().decode(rawBytes);

    return parseFFprobeJson(jsonText, {
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type,
      container: detectVideoContainer(file as File),
    });
  } catch (error) {
    throw toEngineError(error, "PROBE_FAILED");
  } finally {
    await safeDeleteFile(ffmpeg, probeOutputPath);
  }
}
