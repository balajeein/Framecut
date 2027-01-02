import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve as pathResolve } from "node:path";
import { pathToFileURL } from "node:url";
import { FFmpeg } from "@ffmpeg/ffmpeg";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return {
        url: pathToFileURL(pathResolve(process.cwd(), `${specifier.slice(2)}.ts`)).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { encodeImageSequenceToVideo } = await import("@/engine/video-encoder");
const { probeVideo } = await import("@/engine/video-probe");

async function loadLocalFFmpeg() {
  const ffmpeg = new FFmpeg();
  await ffmpeg.load({
    coreURL: pathToFileURL(pathResolve("public/ffmpeg/ffmpeg-core.js")).href,
    wasmURL: pathToFileURL(pathResolve("public/ffmpeg/ffmpeg-core.wasm")).href,
  });
  return ffmpeg;
}

async function makeColorJpeg(ffmpeg, color, width, height) {
  const path = `/tmp_${color}_${width}x${height}.jpg`;
  await ffmpeg.exec([
    "-f",
    "lavfi",
    "-i",
    `color=c=${color}:s=${width}x${height}:d=0.1`,
    "-frames:v",
    "1",
    "-q:v",
    "3",
    path,
  ]);
  const bytes = await ffmpeg.readFile(path);
  await ffmpeg.deleteFile(path);
  return new Uint8Array(bytes);
}

async function runCase(name, fn) {
  await fn();
  console.log(`  PASS  ${name}`);
}

const ffmpeg = await loadLocalFFmpeg();

try {
  console.log("\n=== Generating test image frames with local FFmpeg.wasm ===");
  const red = await makeColorJpeg(ffmpeg, "red", 320, 240);
  const green = await makeColorJpeg(ffmpeg, "green", 320, 240);
  const blue = await makeColorJpeg(ffmpeg, "blue", 320, 240);
  const portraitGreen = await makeColorJpeg(ffmpeg, "green", 160, 320);
  const squareBlue = await makeColorJpeg(ffmpeg, "blue", 200, 200);

  console.log("\n=== Real FFmpeg.wasm Video Encoder Integration Tests ===");

  await runCase("24 frames @ 24 FPS -> MP4 H.264 (exact 24 frames, 1.0s, 320x240)", async () => {
    const res = await encodeImageSequenceToVideo({
      ffmpeg,
      jobId: "enc_24",
      frameCount: 24,
      width: 320,
      height: 240,
      fps: 24,
      outputFormat: "mp4",
      frameExtension: "jpg",
      readFrameAt: async (i) => (i % 3 === 0 ? red : i % 3 === 1 ? green : blue),
    });

    assert.equal(res.fileName, "Framecut_Sequence_24FPS.mp4");
    assert.equal(res.codec, "h264");
    assert.equal(res.frameCount, 24);
    assert.ok(res.sizeBytes > 0);

    await ffmpeg.writeFile("/verify_24.mp4", new Uint8Array(await res.blob.arrayBuffer()));
    const meta = await probeVideo(ffmpeg, "/verify_24.mp4", {
      name: res.fileName,
      size: res.sizeBytes,
      type: "video/mp4",
    });
    await ffmpeg.deleteFile("/verify_24.mp4");

    assert.equal(meta.codec, "h264");
    assert.equal(meta.width, 320);
    assert.equal(meta.height, 240);
    assert.equal(Math.round(meta.frameRate), 24);
    assert.equal(meta.frameCount, 24);
    assert.ok(Math.abs(meta.durationSeconds - 1.0) < 0.05);
  });

  await runCase("30 frames @ 30 FPS -> MP4 H.264 (exact 30 frames, 30 FPS)", async () => {
    const res = await encodeImageSequenceToVideo({
      ffmpeg,
      jobId: "enc_30",
      frameCount: 30,
      width: 320,
      height: 240,
      fps: 30,
      outputFormat: "mp4",
      frameExtension: "jpg",
      readFrameAt: async () => green,
    });
    await ffmpeg.writeFile("/verify_30.mp4", new Uint8Array(await res.blob.arrayBuffer()));
    const meta = await probeVideo(ffmpeg, "/verify_30.mp4", {
      name: res.fileName,
      size: res.sizeBytes,
      type: "video/mp4",
    });
    await ffmpeg.deleteFile("/verify_30.mp4");
    assert.equal(Math.round(meta.frameRate), 30);
    assert.equal(meta.frameCount, 30);
  });

  await runCase("60 frames @ 60 FPS -> MP4 H.264 (exact 60 frames, 60 FPS)", async () => {
    const res = await encodeImageSequenceToVideo({
      ffmpeg,
      jobId: "enc_60",
      frameCount: 60,
      width: 320,
      height: 240,
      fps: 60,
      outputFormat: "mp4",
      frameExtension: "jpg",
      readFrameAt: async () => blue,
    });
    await ffmpeg.writeFile("/verify_60.mp4", new Uint8Array(await res.blob.arrayBuffer()));
    const meta = await probeVideo(ffmpeg, "/verify_60.mp4", {
      name: res.fileName,
      size: res.sizeBytes,
      type: "video/mp4",
    });
    await ffmpeg.deleteFile("/verify_60.mp4");
    assert.equal(Math.round(meta.frameRate), 60);
    assert.equal(meta.frameCount, 60);
  });

  await runCase("12 frames @ 24 FPS -> WebM (VP9/VP8, 24 FPS, valid playable stream)", async () => {
    const res = await encodeImageSequenceToVideo({
      ffmpeg,
      jobId: "enc_webm",
      frameCount: 12,
      width: 320,
      height: 240,
      fps: 24,
      outputFormat: "webm",
      frameExtension: "jpg",
      readFrameAt: async (i) => (i % 2 === 0 ? red : blue),
    });
    assert.equal(res.fileName, "Framecut_Sequence_24FPS.webm");
    assert.ok(res.codec === "vp9" || res.codec === "vp8");
    await ffmpeg.writeFile("/verify.webm", new Uint8Array(await res.blob.arrayBuffer()));
    const meta = await probeVideo(ffmpeg, "/verify.webm", {
      name: res.fileName,
      size: res.sizeBytes,
      type: "video/webm",
    });
    await ffmpeg.deleteFile("/verify.webm");
    assert.ok(meta.codec === "vp9" || meta.codec === "vp8");
    assert.equal(meta.width, 320);
    assert.equal(meta.height, 240);
    assert.ok(Math.abs(meta.durationSeconds - 0.5) < 0.08);
  });

  await runCase(
    "Mixed resolutions & aspect ratios preserve canvas size and exact frame count",
    async () => {
      const mixed = [red, portraitGreen, squareBlue];
      const res = await encodeImageSequenceToVideo({
        ffmpeg,
        jobId: "enc_mixed",
        frameCount: 3,
        width: 320,
        height: 240,
        fps: 24,
        outputFormat: "mp4",
        frameExtension: "jpg",
        readFrameAt: async (i) => mixed[i],
      });
      await ffmpeg.writeFile("/verify_mixed.mp4", new Uint8Array(await res.blob.arrayBuffer()));
      const meta = await probeVideo(ffmpeg, "/verify_mixed.mp4", {
        name: res.fileName,
        size: res.sizeBytes,
        type: "video/mp4",
      });
      await ffmpeg.deleteFile("/verify_mixed.mp4");
      assert.equal(meta.width, 320);
      assert.equal(meta.height, 240);
      assert.equal(meta.frameCount, 3);
    },
  );

  await runCase(
    "Round-trip frame order verification: Red -> Green -> Blue preserved exactly",
    async () => {
      const ordered = [red, green, blue];
      const res = await encodeImageSequenceToVideo({
        ffmpeg,
        jobId: "enc_order",
        frameCount: 3,
        width: 64,
        height: 64,
        fps: 24,
        outputFormat: "mp4",
        frameExtension: "jpg",
        readFrameAt: async (i) => ordered[i],
      });

      await ffmpeg.writeFile("/verify_order.mp4", new Uint8Array(await res.blob.arrayBuffer()));
      // Decode all 3 frames to raw RGB24 pixels and verify center pixel dominant color channel.
      await ffmpeg.exec([
        "-i",
        "/verify_order.mp4",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "/order.rgb",
      ]);
      const raw = await ffmpeg.readFile("/order.rgb");
      const frameSize = 64 * 64 * 3;
      assert.equal(raw.byteLength, frameSize * 3);

      const centerPixel = (frameIdx) => {
        const base = frameIdx * frameSize + (32 * 64 + 32) * 3;
        return { r: raw[base], g: raw[base + 1], b: raw[base + 2] };
      };
      const p0 = centerPixel(0);
      const p1 = centerPixel(1);
      const p2 = centerPixel(2);
      assert.ok(p0.r > p0.g && p0.r > p0.b, `Frame 1 should be red: ${JSON.stringify(p0)}`);
      assert.ok(p1.g > p1.r && p1.g > p1.b, `Frame 2 should be green: ${JSON.stringify(p1)}`);
      assert.ok(p2.b > p2.r && p2.b > p2.g, `Frame 3 should be blue: ${JSON.stringify(p2)}`);

      await ffmpeg.deleteFile("/verify_order.mp4");
      await ffmpeg.deleteFile("/order.rgb");
    },
  );

  await runCase("Cancellation aborts cleanly before encoding starts", async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () =>
        encodeImageSequenceToVideo({
          ffmpeg,
          jobId: "enc_cancel",
          frameCount: 3,
          width: 64,
          height: 64,
          fps: 24,
          outputFormat: "mp4",
          frameExtension: "jpg",
          signal: controller.signal,
          readFrameAt: async () => red,
        }),
      (err) => err.name === "FramecutEngineError" && err.code === "CANCELLED",
    );
  });

  console.log("\nALL 7 VIDEO ENCODER INTEGRATION TESTS PASSED!\n");
} finally {
  await ffmpeg.terminate();
}
