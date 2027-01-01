import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve as pathResolve } from "node:path";
import { pathToFileURL } from "node:url";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { BlobReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";

// Resolve `@/*` TypeScript imports directly in Node 26.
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

const { probeVideo } = await import("@/engine/video-probe");
const { extractFrames } = await import("@/engine/frame-extractor");
const { StreamingZipArchive } = await import("@/engine/zip-generator");

async function loadLocalFFmpeg() {
  const ffmpeg = new FFmpeg();
  await ffmpeg.load({
    coreURL: pathToFileURL(pathResolve("public/ffmpeg/ffmpeg-core.js")).href,
    wasmURL: pathToFileURL(pathResolve("public/ffmpeg/ffmpeg-core.wasm")).href,
  });
  return ffmpeg;
}

async function runIntegrationCase(name, fn) {
  await fn();
  console.log(`  PASS  ${name}`);
}

const ffmpeg = await loadLocalFFmpeg();

try {
  console.log("\n=== Generating real test fixtures with local FFmpeg.wasm ===");

  // 1. 5-second 30 FPS H.264 MP4 (150 frames)
  await ffmpeg.exec([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=duration=5:size=320x240:rate=30",
    "-c:v",
    "libx264",
    "-g",
    "30",
    "-pix_fmt",
    "yuv420p",
    "/mp4_30fps.mp4",
  ]);

  // 2. 2-second 60 FPS H.264 MP4 (120 frames)
  await ffmpeg.exec([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=duration=2:size=320x240:rate=60",
    "-c:v",
    "libx264",
    "-g",
    "60",
    "-pix_fmt",
    "yuv420p",
    "/mp4_60fps.mp4",
  ]);

  // 3. 2-second 29.97 FPS (30000/1001) MP4 (60 frames)
  await ffmpeg.exec([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=duration=2:size=160x120:rate=30000/1001",
    "-c:v",
    "libx264",
    "-g",
    "30",
    "-pix_fmt",
    "yuv420p",
    "/mp4_ntsc.mp4",
  ]);

  // 4. 1-second 30 FPS MOV (30 frames)
  await ffmpeg.exec([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=duration=1:size=160x120:rate=30",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "/clip.mov",
  ]);

  // 5. 1-second 24 FPS WebM VP8 (24 frames)
  await ffmpeg.exec([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=duration=1:size=160x120:rate=24",
    "-c:v",
    "libvpx",
    "-b:v",
    "200k",
    "/clip.webm",
  ]);

  // 6. Variable-frame-rate (VFR) MP4: slow frames in first second, fast frames in second second
  await ffmpeg.exec([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=duration=1:size=160x120:rate=5",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "/vfr_a.mp4",
  ]);
  await ffmpeg.exec([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=duration=1:size=160x120:rate=15",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "/vfr_b.mp4",
  ]);
  await ffmpeg.exec([
    "-i",
    "/vfr_a.mp4",
    "-i",
    "/vfr_b.mp4",
    "-filter_complex",
    "[0:v][1:v]concat=n=2:v=1:a=0[v]",
    "-map",
    "[v]",
    "-fps_mode",
    "vfr",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "/vfr.mp4",
  ]);

  // 7. Corrupted file
  await ffmpeg.writeFile("/corrupt.mp4", new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]));

  console.log("\n=== Real FFmpeg.wasm Integration Tests ===");

  await runIntegrationCase(
    "5s 30 FPS MP4 -> probe, extract all 150 frames, verify ZIP",
    async () => {
      const meta = await probeVideo(ffmpeg, "/mp4_30fps.mp4", {
        name: "mp4_30fps.mp4",
        size: 1,
        type: "video/mp4",
      });
      assert.equal(meta.width, 320);
      assert.equal(meta.height, 240);
      assert.equal(meta.codec, "h264");
      assert.equal(Math.round(meta.frameRate), 30);

      const archive = new StreamingZipArchive({ archiveFileName: "mp4_30fps.zip" });
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/mp4_30fps.mp4",
        jobId: "t1",
        trim: { startSeconds: 0, endSeconds: 5 },
        sourceFrameRate: meta.frameRate,
        settings: { outputFormat: "jpeg", quality: 90 },
        onBatch: async (items) => {
          await archive.addBatch(items.map((it) => ({ fileName: it.fileName, data: it.data })));
        },
      });
      const zipResult = await archive.finalize();

      assert.equal(summary.totalFrames, 150);
      assert.equal(summary.firstFileName, "S1F1.jpg");
      assert.equal(summary.lastFileName, "S5F30.jpg");

      const reader = new ZipReader(new BlobReader(zipResult.blob));
      const entries = await reader.getEntries();
      assert.equal(entries.length, 150);
      const firstBytes = await entries[0].getData(new Uint8ArrayWriter());
      // Valid JPEG SOI marker FF D8 FF
      assert.equal(firstBytes[0], 0xff);
      assert.equal(firstBytes[1], 0xd8);
      assert.equal(firstBytes[2], 0xff);
      await reader.close();
    },
  );

  await runIntegrationCase(
    "2s 60 FPS MP4 -> exact 120 frames S1F1..S1F60, S2F1..S2F60",
    async () => {
      const meta = await probeVideo(ffmpeg, "/mp4_60fps.mp4", {
        name: "mp4_60fps.mp4",
        size: 1,
        type: "video/mp4",
      });
      assert.equal(Math.round(meta.frameRate), 60);

      const names = [];
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/mp4_60fps.mp4",
        jobId: "t2",
        trim: { startSeconds: 0, endSeconds: 2 },
        sourceFrameRate: meta.frameRate,
        settings: { outputFormat: "jpeg", quality: 90 },
        onBatch: async (items) => {
          for (const it of items) names.push(it.fileName);
        },
      });
      assert.equal(summary.totalFrames, 120);
      assert.equal(names[0], "S1F1.jpg");
      assert.equal(names[59], "S1F60.jpg");
      assert.equal(names[60], "S2F1.jpg");
      assert.equal(names[119], "S2F60.jpg");
      assert.equal(new Set(names).size, 120);
    },
  );

  await runIntegrationCase(
    "Mid-GOP trim [0.5, 1.5) on 29.97 FPS NTSC MP4 -> exact 30 frames",
    async () => {
      const names = [];
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/mp4_ntsc.mp4",
        jobId: "t3",
        trim: { startSeconds: 0.5, endSeconds: 1.5 },
        sourceFrameRate: 30000 / 1001,
        settings: { outputFormat: "jpeg", quality: 90 },
        onBatch: async (items) => {
          for (const it of items) names.push(it.fileName);
        },
      });
      assert.equal(summary.totalFrames, 30);
      assert.equal(names[0], "S1F1.jpg");
      assert.equal(new Set(names).size, 30);
    },
  );

  await runIntegrationCase(
    "Trimmed segment [2.0, 4.0) from 5s clip starts at S1F1.jpg",
    async () => {
      const names = [];
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/mp4_30fps.mp4",
        jobId: "t4",
        trim: { startSeconds: 2, endSeconds: 4 },
        sourceFrameRate: 30,
        settings: { outputFormat: "jpeg", quality: 90 },
        onBatch: async (items) => {
          for (const it of items) names.push(it.fileName);
        },
      });
      assert.equal(summary.totalFrames, 60);
      assert.equal(names[0], "S1F1.jpg");
      assert.equal(names[59], "S2F30.jpg");
    },
  );

  await runIntegrationCase(
    "MOV container -> probe + extract 30 PNG frames (valid PNG magic)",
    async () => {
      const meta = await probeVideo(ffmpeg, "/clip.mov", {
        name: "clip.mov",
        size: 1,
        type: "video/quicktime",
      });
      assert.equal(meta.codec, "h264");
      let firstBytes;
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/clip.mov",
        jobId: "t5",
        trim: { startSeconds: 0, endSeconds: 1 },
        sourceFrameRate: meta.frameRate,
        settings: { outputFormat: "png", quality: 90 },
        onBatch: async (items) => {
          if (!firstBytes && items[0]) firstBytes = items[0].data;
        },
      });
      assert.equal(summary.totalFrames, 30);
      assert.equal(summary.firstFileName, "S1F1.png");
      // Valid PNG signature 89 50 4E 47
      assert.deepEqual([...firstBytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    },
  );

  await runIntegrationCase(
    "WebM VP8 container -> probe + extract 24 WebP frames (valid RIFF/WEBP)",
    async () => {
      const meta = await probeVideo(ffmpeg, "/clip.webm", {
        name: "clip.webm",
        size: 1,
        type: "video/webm",
      });
      assert.equal(meta.codec, "vp8");
      let firstBytes;
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/clip.webm",
        jobId: "t6",
        trim: { startSeconds: 0, endSeconds: 1 },
        sourceFrameRate: meta.frameRate,
        settings: { outputFormat: "webp", quality: 90 },
        onBatch: async (items) => {
          if (!firstBytes && items[0]) firstBytes = items[0].data;
        },
      });
      assert.equal(summary.totalFrames, 24);
      assert.equal(summary.firstFileName, "S1F1.webp");
      // Valid WEBP signature: "RIFF" ... "WEBP"
      const riff = new TextDecoder().decode(firstBytes.slice(0, 4));
      const webp = new TextDecoder().decode(firstBytes.slice(8, 12));
      assert.equal(riff, "RIFF");
      assert.equal(webp, "WEBP");
    },
  );

  await runIntegrationCase(
    "Variable-frame-rate (VFR) MP4 preserves variable per-second counts",
    async () => {
      const names = [];
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/vfr.mp4",
        jobId: "t7",
        trim: { startSeconds: 0, endSeconds: 2 },
        sourceFrameRate: null,
        settings: { outputFormat: "jpeg", quality: 90 },
        onBatch: async (items) => {
          for (const it of items) names.push(it.fileName);
        },
      });
      const s1 = names.filter((n) => n.startsWith("S1F"));
      const s2 = names.filter((n) => n.startsWith("S2F"));
      console.log(
        "    (VFR frame buckets:",
        { s1Count: s1.length, s2Count: s2.length, total: summary.totalFrames },
        ")",
      );
      assert.equal(s1.length, 5, `Expected 5 frames in S1, got ${s1.length}`);
      assert.equal(s2.length, 15, `Expected 15 frames in S2, got ${s2.length}`);
      assert.equal(summary.totalFrames, 20);
    },
  );

  await runIntegrationCase("Cancellation aborts cleanly via AbortController", async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () =>
        extractFrames({
          ffmpeg,
          inputPath: "/mp4_30fps.mp4",
          jobId: "t_cancel",
          trim: { startSeconds: 0, endSeconds: 2 },
          sourceFrameRate: 30,
          settings: { outputFormat: "jpeg", quality: 90 },
          signal: controller.signal,
          onBatch: async () => {},
        }),
      (err) => err.name === "FramecutEngineError" && err.code === "CANCELLED",
    );
  });

  await runIntegrationCase("Corrupted MP4 fails cleanly with user-friendly error", async () => {
    await assert.rejects(
      () => probeVideo(ffmpeg, "/corrupt.mp4", { name: "corrupt.mp4", size: 8, type: "video/mp4" }),
      (err) => err.name === "FramecutEngineError" && typeof err.message === "string",
    );
  });

  await runIntegrationCase(
    "60 FPS MP4 sampled at 24 FPS -> exact 48 distinct frames (S1F1..S2F24)",
    async () => {
      const names = [];
      const tracedSourcePts = [];
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/mp4_60fps.mp4",
        jobId: "s_60_24",
        trim: { startSeconds: 0, endSeconds: 2 },
        sourceFrameRate: 60,
        settings: { outputFormat: "jpeg", quality: 90, extractionFps: 24 },
        onBatch: async (items) => {
          for (const it of items) {
            names.push(it.fileName);
            tracedSourcePts.push(it.timestamp.sourceRelativeSeconds);
          }
        },
      });
      assert.equal(summary.totalFrames, 48);
      assert.equal(names[0], "S1F1.jpg");
      assert.equal(names[23], "S1F24.jpg");
      assert.equal(names[24], "S2F1.jpg");
      assert.equal(names[47], "S2F24.jpg");
      assert.equal(new Set(names).size, 48);
      // Verify original source timestamps are strictly increasing (zero duplicate source frames).
      for (let i = 1; i < tracedSourcePts.length; i += 1) {
        assert.ok(tracedSourcePts[i] > tracedSourcePts[i - 1], `Non-monotonic source PTS at ${i}`);
      }
    },
  );

  await runIntegrationCase("60 FPS MP4 sampled at 30 FPS -> exact 60 frames", async () => {
    const summary = await extractFrames({
      ffmpeg,
      inputPath: "/mp4_60fps.mp4",
      jobId: "s_60_30",
      trim: { startSeconds: 0, endSeconds: 2 },
      sourceFrameRate: 60,
      settings: { outputFormat: "jpeg", quality: 90, extractionFps: 30 },
      onBatch: async () => {},
    });
    assert.equal(summary.totalFrames, 60);
    assert.equal(summary.firstFileName, "S1F1.jpg");
    assert.equal(summary.lastFileName, "S2F30.jpg");
  });

  await runIntegrationCase("60 FPS MP4 sampled at 15 FPS -> exact 30 frames", async () => {
    const summary = await extractFrames({
      ffmpeg,
      inputPath: "/mp4_60fps.mp4",
      jobId: "s_60_15",
      trim: { startSeconds: 0, endSeconds: 2 },
      sourceFrameRate: 60,
      settings: { outputFormat: "jpeg", quality: 90, extractionFps: 15 },
      onBatch: async () => {},
    });
    assert.equal(summary.totalFrames, 30);
    assert.equal(summary.firstFileName, "S1F1.jpg");
    assert.equal(summary.lastFileName, "S2F15.jpg");
  });

  await runIntegrationCase("30 FPS MP4 sampled at 24 FPS -> exact 48 frames", async () => {
    const summary = await extractFrames({
      ffmpeg,
      inputPath: "/mp4_30fps.mp4",
      jobId: "s_30_24",
      trim: { startSeconds: 0, endSeconds: 2 },
      sourceFrameRate: 30,
      settings: { outputFormat: "jpeg", quality: 90, extractionFps: 24 },
      onBatch: async () => {},
    });
    assert.equal(summary.totalFrames, 48);
    assert.equal(summary.firstFileName, "S1F1.jpg");
    assert.equal(summary.lastFileName, "S2F24.jpg");
  });

  await runIntegrationCase(
    "VFR MP4 sampled at 12 FPS reports shortfall and never duplicates frames",
    async () => {
      const sourcePts = [];
      const summary = await extractFrames({
        ffmpeg,
        inputPath: "/vfr.mp4",
        jobId: "s_vfr_12",
        trim: { startSeconds: 0, endSeconds: 2 },
        sourceFrameRate: null,
        isVariableFrameRate: true,
        settings: { outputFormat: "jpeg", quality: 90, extractionFps: 12 },
        onBatch: async (items) => {
          for (const it of items) sourcePts.push(it.timestamp.sourceRelativeSeconds);
        },
      });
      assert.ok(summary.totalFrames > 0 && summary.totalFrames <= 20);
      for (let i = 1; i < sourcePts.length; i += 1) {
        assert.ok(sourcePts[i] > sourcePts[i - 1], "Duplicate VFR source frame detected");
      }
      assert.ok(summary.samplingNotes.length > 0, "Expected shortfall explanation note");
    },
  );

  console.log("\nALL 14 REAL FFMPEG.WASM INTEGRATION TESTS PASSED!\n");
} finally {
  await ffmpeg.terminate();
}
