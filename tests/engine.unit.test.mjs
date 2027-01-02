import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve as pathResolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BlobReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";

// Enable resolving `@/*` TypeScript paths directly in Node 26.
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

const { FrameFilenameGenerator, generateFrameFilenames, getFrameFileExtension } =
  await import("@/engine/filename-generator");
const { parseShowinfoPtsLine, parseFrameTimestamps, normalizeRelativeTimestamps } =
  await import("@/engine/timestamp-parser");
const { parseRationalFrameRate, detectVariableFrameRate, parseFFprobeJson } =
  await import("@/engine/video-probe");
const { planTrimBatches, mapJpegQualityToQScale, buildFFmpegTrimArgs } =
  await import("@/engine/video-trimmer");
const { StreamingZipArchive, generateFramesZip } = await import("@/engine/zip-generator");
const { sampleFramesEvenly, estimateSampledOutput, buildFFmpegSelectExpression, formatBitrate } =
  await import("@/engine/frame-sampler");
const { validateVideoFile, validateVideoMetadata, validateTrimSettings, validateExtractionFps } =
  await import("@/lib/validation");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log("\n=== Filename Generator Tests ===");

await test("Exact required naming table (0s, 0.016s, 0.983s, 1s, 5s, 60s, 184s)", () => {
  const gen = new FrameFilenameGenerator("jpeg");
  assert.equal(gen.next(0.0).fileName, "S1F1.jpg");
  assert.equal(gen.next(0.016).fileName, "S1F2.jpg");
  // Jump to 58 more frames in second 1 -> 60th frame
  for (let i = 0; i < 57; i += 1) {
    gen.next(0.033 + i * 0.016);
  }
  assert.equal(gen.next(0.983).fileName, "S1F60.jpg");
  assert.equal(gen.next(1.0).fileName, "S2F1.jpg");
  assert.equal(gen.next(5.0).fileName, "S6F1.jpg");
  assert.equal(gen.next(60.0).fileName, "M1S0F1.jpg");
  assert.equal(gen.next(184.0).fileName, "M3S4F1.jpg");
  assert.equal(gen.next(184.016).fileName, "M3S4F2.jpg");
});

await test("Floating-point boundary snapping near exact second boundaries", () => {
  const res = generateFrameFilenames([0.0, 0.9999995, 1.0000004, 59.9999996], "png");
  assert.deepEqual(
    res.map((r) => r.fileName),
    ["S1F1.png", "S2F1.png", "S2F2.png", "M1S0F1.png"],
  );
});

await test("Variable frame rate (VFR) naming resets per second without assuming 60 FPS", () => {
  const vfrPts = [0.0, 0.2, 0.7, 1.1, 1.5, 2.0, 2.05, 2.1, 2.2, 2.9];
  const res = generateFrameFilenames(vfrPts, "webp");
  assert.deepEqual(
    res.map((r) => r.fileName),
    [
      "S1F1.webp",
      "S1F2.webp",
      "S1F3.webp",
      "S2F1.webp",
      "S2F2.webp",
      "S3F1.webp",
      "S3F2.webp",
      "S3F3.webp",
      "S3F4.webp",
      "S3F5.webp",
    ],
  );
});

await test("Multiple frames sharing identical timestamps remain unique and ordered", () => {
  const res = generateFrameFilenames([0, 0, 0, 1.0, 1.0], "jpeg");
  assert.deepEqual(
    res.map((r) => r.fileName),
    ["S1F1.jpg", "S1F2.jpg", "S1F3.jpg", "S2F1.jpg", "S2F2.jpg"],
  );
});

await test("Long 5-minute 60 FPS video (18,000 frames) produces 18,000 unique names", () => {
  const gen = new FrameFilenameGenerator("jpeg");
  const seen = new Set();
  for (let sec = 0; sec < 300; sec += 1) {
    for (let f = 0; f < 60; f += 1) {
      const pts = sec + f / 60;
      const { fileName } = gen.next(pts);
      assert.equal(seen.has(fileName), false, `Duplicate filename: ${fileName}`);
      seen.add(fileName);
    }
  }
  assert.equal(seen.size, 18_000);
  assert.equal(seen.has("S1F1.jpg"), true);
  assert.equal(seen.has("S1F60.jpg"), true);
  assert.equal(seen.has("S2F1.jpg"), true);
  assert.equal(seen.has("M1S0F1.jpg"), true);
  assert.equal(seen.has("M4S59F60.jpg"), true);
});

await test("Extension mapping helper", () => {
  assert.equal(getFrameFileExtension("jpeg"), "jpg");
  assert.equal(getFrameFileExtension("png"), "png");
  assert.equal(getFrameFileExtension("webp"), "webp");
});

console.log("\n=== Timestamp Parser Tests ===");

await test("Parses FFmpeg showinfo pts_time lines and ignores unrelated logs", () => {
  assert.equal(
    parseShowinfoPtsLine(
      "[Parsed_showinfo_1 @ 0x1234] n:   0 pts:  15360 pts_time:1.001   duration: 512",
    ),
    1.001,
  );
  assert.equal(parseShowinfoPtsLine("[Parsed_showinfo_1 @ 0x1] n:0 pts_time:NOPTS"), null);
  assert.equal(parseShowinfoPtsLine("frame=   30 fps=0.0 q=4.0 size=N/A"), null);
});

await test("Normalizes relative timestamps and clamps tiny negative drift", () => {
  const rel = normalizeRelativeTimestamps([10.0, 10.033, 11.0], 10.0);
  assert.equal(rel[0], 0);
  assert.ok(Math.abs(rel[1] - 0.033) < 1e-6);
  assert.equal(rel[2], 1.0);
  const parsed = parseFrameTimestamps(rel);
  assert.equal(parsed[0].frameInSecond, 1);
  assert.equal(parsed[1].frameInSecond, 2);
  assert.equal(parsed[2].elapsedSecondBucket, 1);
  assert.equal(parsed[2].frameInSecond, 1);
});

console.log("\n=== Probe & Validation Tests ===");

await test("Rational FPS parsing and VFR detection", () => {
  assert.equal(parseRationalFrameRate("30/1"), 30);
  assert.ok(Math.abs(parseRationalFrameRate("30000/1001") - 29.97002997) < 1e-5);
  assert.equal(parseRationalFrameRate("0/0"), null);
  assert.equal(detectVariableFrameRate(30, 30), false);
  assert.equal(detectVariableFrameRate(60, 29.97), true);
  assert.equal(detectVariableFrameRate(null, 30), null);
});

await test("ffprobe JSON parsing handles CFR and missing frame count without inventing values", () => {
  const json = JSON.stringify({
    streams: [
      {
        codec_type: "video",
        codec_name: "h264",
        width: 1920,
        height: 1080,
        pix_fmt: "yuv420p",
        r_frame_rate: "30/1",
        avg_frame_rate: "30/1",
        time_base: "1/15360",
        duration: "10.0",
      },
    ],
  });
  const meta = parseFFprobeJson(json, {
    fileName: "sample.mp4",
    fileSize: 1024,
    mimeType: "video/mp4",
    container: "mp4",
  });
  assert.equal(meta.codec, "h264");
  assert.equal(meta.frameRate, 30);
  assert.equal(meta.frameCount, null);
  assert.equal(meta.isVariableFrameRate, false);
});

await test("Validation accepts >5 min video, rejects >60 FPS, warns VFR nominal>60", () => {
  assert.equal(validateVideoFile(new File([], "empty.mp4", { type: "video/mp4" })).valid, false);
  assert.equal(validateVideoFile(new File(["x"], "bad.avi", { type: "text/plain" })).valid, false);
  assert.equal(
    validateVideoFile(new File(["x"], "ok.mkv", { type: "" })).warnings.length > 0,
    true,
  );

  const longValid = validateVideoMetadata({
    durationSeconds: 600,
    width: 1920,
    height: 1080,
    frameRate: 60,
    averageFrameRate: 60,
    nominalFrameRate: 60,
  });
  assert.equal(longValid.valid, true);
  assert.equal(
    validateTrimSettings(
      { startSeconds: 100, endSeconds: 400 },
      { durationSeconds: 600, frameRate: 60 },
    ).valid,
    true,
  );
  assert.equal(
    validateTrimSettings(
      { startSeconds: 100, endSeconds: 400.1 },
      { durationSeconds: 600, frameRate: 60 },
    ).valid,
    false,
  );
  assert.equal(
    validateVideoMetadata({
      durationSeconds: 10,
      width: 1920,
      height: 1080,
      frameRate: 120,
      averageFrameRate: 120,
      nominalFrameRate: 120,
    }).valid,
    false,
  );
  const vfrNominalHigh = validateVideoMetadata({
    durationSeconds: 10,
    width: 1920,
    height: 1080,
    frameRate: 30,
    averageFrameRate: 30,
    nominalFrameRate: 1000,
    isVariableFrameRate: true,
  });
  assert.equal(vfrNominalHigh.valid, true);
  assert.equal(vfrNominalHigh.warnings.length, 1);
  assert.equal(new Set(vfrNominalHigh.warnings).size, vfrNominalHigh.warnings.length);
});

console.log("\n=== Trimmer & Args Tests ===");

await test("Batch planning produces contiguous half-open windows and preserves original resolution", () => {
  const short = planTrimBatches({ startSeconds: 1, endSeconds: 4 }, { frameRate: 30 });
  assert.equal(short.length, 1);

  const long = planTrimBatches({ startSeconds: 0, endSeconds: 20 }, { frameRate: 60 });
  assert.ok(long.length >= 4);
  assert.equal(long[0].startSeconds, 0);
  assert.equal(long[long.length - 1].endSeconds, 20);
  for (let i = 1; i < long.length; i += 1) {
    assert.equal(long[i].startSeconds, long[i - 1].endSeconds);
  }

  const args = buildFFmpegTrimArgs({
    inputPath: "/in/test.mp4",
    outputPattern: "/out/frame_%06d.jpg",
    batch: long[0],
    settings: { outputFormat: "jpeg", quality: 90 },
  });
  assert.ok(args.includes("-copyts"));
  assert.ok(args.includes("-fps_mode") && args.includes("passthrough"));
  assert.ok(!args.some((a) => a.includes("scale=")));
  assert.equal(mapJpegQualityToQScale(100), 2);
  assert.equal(mapJpegQualityToQScale(50), 12);
});

console.log("\n=== Streaming ZIP Generator Tests ===");

await test("ZIP archive preserves exact frame count, names, and binary integrity", async () => {
  const payloadA = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const payloadB = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);
  const result = await generateFramesZip("Test_Export", [
    { fileName: "S1F1.jpg", data: payloadA },
    { fileName: "S1F2.jpg", data: payloadB },
  ]);

  assert.equal(result.archiveFileName, "Test_Export.zip");
  assert.equal(result.frameCount, 2);

  const reader = new ZipReader(new BlobReader(result.blob));
  const entries = await reader.getEntries();
  assert.deepEqual(
    entries.map((e) => e.filename),
    ["S1F1.jpg", "S1F2.jpg"],
  );
  const readA = await entries[0].getData(new Uint8ArrayWriter());
  assert.deepEqual(readA, payloadA);
  await reader.close();
});

await test("ZIP archive rejects duplicate filenames", async () => {
  const archive = new StreamingZipArchive({ archiveFileName: "dup.zip" });
  await archive.addFrame({ fileName: "S1F1.jpg", data: new Uint8Array([1]) });
  await assert.rejects(
    () => archive.addFrame({ fileName: "S1F1.jpg", data: new Uint8Array([2]) }),
    /Duplicate/,
  );
  archive.cancel();
});

console.log("\n=== Even Frame Sampling & Custom FPS Tests ===");

function makeCfrPts(durationSeconds, fps) {
  const count = Math.round(durationSeconds * fps);
  return Array.from({ length: count }, (_, i) => i / fps);
}

await test("60 FPS -> 24 FPS selects 24 distinct evenly distributed frames (alternating 2/3 gaps)", () => {
  const sourcePts = makeCfrPts(1, 60);
  const res = sampleFramesEvenly(sourcePts, 1, 24);
  assert.equal(res.selectedCount, 24);
  assert.equal(res.insufficientSourceFrames, false);
  const indices = res.selections.map((s) => s.sourceFrameIndex);
  assert.equal(new Set(indices).size, 24);
  // Verify strictly ascending and only 2-frame or 3-frame gaps.
  for (let i = 1; i < indices.length; i += 1) {
    const gap = indices[i] - indices[i - 1];
    assert.ok(gap === 2 || gap === 3, `Unexpected gap ${gap} at index ${i}`);
  }
  // Check exact alternating 2, 3, 2, 3 pattern at start
  assert.deepEqual(indices.slice(0, 6), [0, 2, 5, 7, 10, 12]);
  // Filenames follow 24 FPS target timeline while preserving original source timestamp
  const gen = new FrameFilenameGenerator("jpeg");
  const named = res.selections.map((sel) =>
    gen.next(sel.targetTimestampSeconds, sel.sourceTimestampSeconds),
  );
  assert.equal(named[0].fileName, "S1F1.jpg");
  assert.equal(named[23].fileName, "S1F24.jpg");
  assert.equal(named[1].timestamp.sourceRelativeSeconds, 2 / 60);
});

await test("60 FPS -> 30 FPS selects 30 distinct frames with uniform 2-frame gap", () => {
  const res = sampleFramesEvenly(makeCfrPts(1, 60), 1, 30);
  assert.equal(res.selectedCount, 30);
  const indices = res.selections.map((s) => s.sourceFrameIndex);
  for (let i = 1; i < indices.length; i += 1) {
    assert.equal(indices[i] - indices[i - 1], 2);
  }
});

await test("60 FPS -> 15 FPS selects 15 distinct frames with uniform 4-frame gap", () => {
  const res = sampleFramesEvenly(makeCfrPts(1, 60), 1, 15);
  assert.equal(res.selectedCount, 15);
  const indices = res.selections.map((s) => s.sourceFrameIndex);
  for (let i = 1; i < indices.length; i += 1) {
    assert.equal(indices[i] - indices[i - 1], 4);
  }
});

await test("30 FPS -> 24 FPS selects 24 distinct evenly distributed frames", () => {
  const res = sampleFramesEvenly(makeCfrPts(1, 30), 1, 24);
  assert.equal(res.selectedCount, 24);
  assert.equal(res.insufficientSourceFrames, false);
  const indices = res.selections.map((s) => s.sourceFrameIndex);
  assert.equal(new Set(indices).size, 24);
  for (let i = 1; i < indices.length; i += 1) {
    const gap = indices[i] - indices[i - 1];
    assert.ok(gap === 1 || gap === 2, `Unexpected gap ${gap}`);
  }
});

await test("Original FPS mode (null) preserves every frame verbatim", () => {
  const pts = makeCfrPts(1, 30);
  const res = sampleFramesEvenly(pts, 1, null);
  assert.equal(res.selectedCount, 30);
  assert.deepEqual(
    res.selections.map((s) => s.sourceFrameIndex),
    pts.map((_, i) => i),
  );
});

await test("Custom FPS & long-video minute filename numbering (M3S4F24)", () => {
  const res = sampleFramesEvenly(makeCfrPts(2, 60), 2, 24);
  const gen = new FrameFilenameGenerator("jpeg");
  const names = res.selections.map((s) => gen.next(s.targetTimestampSeconds).fileName);
  assert.equal(names[0], "S1F1.jpg");
  assert.equal(names[23], "S1F24.jpg");
  assert.equal(names[24], "S2F1.jpg");
  assert.equal(names[47], "S2F24.jpg");

  // Direct minute-second check for 184s at 24 FPS
  const longGen = new FrameFilenameGenerator("jpeg");
  for (let f = 0; f < 24; f += 1) {
    const { fileName } = longGen.next(184 + f / 24);
    if (f === 0) assert.equal(fileName, "M3S4F1.jpg");
    if (f === 23) assert.equal(fileName, "M3S4F24.jpg");
  }
});

await test("Sparse VFR footage avoids duplicates and reports shortfall honestly", () => {
  const sparseVfr = [0.0, 0.2, 0.5, 0.9, 1.3, 1.8];
  const res = sampleFramesEvenly(sparseVfr, 2, 12);
  assert.equal(res.insufficientSourceFrames, true);
  assert.ok(res.notes.length > 0);
  const indices = res.selections.map((s) => s.sourceFrameIndex);
  assert.equal(new Set(indices).size, indices.length);
  for (let i = 1; i < indices.length; i += 1) {
    assert.ok(indices[i] > indices[i - 1]);
  }
});

await test("FPS validation rejects invalid values and rates above source FPS", () => {
  assert.equal(validateExtractionFps(null, 30).valid, true);
  assert.equal(validateExtractionFps(24, 60).valid, true);
  assert.equal(validateExtractionFps(0, 60).valid, false);
  assert.equal(validateExtractionFps(-10, 60).valid, false);
  assert.equal(validateExtractionFps(61, 60).valid, false);
  assert.equal(validateExtractionFps(NaN, 60).valid, false);
  assert.equal(validateExtractionFps(60, 30).valid, false);
  assert.equal(validateExtractionFps(24, 30, true).warnings.length > 0, true);
});

await test("Select expression run compression, estimate helper, and bitrate formatting", () => {
  assert.equal(
    buildFFmpegSelectExpression([0, 1, 2, 5, 7, 8]),
    "between(n\\,0\\,2)+eq(n\\,5)+between(n\\,7\\,8)",
  );
  const est = estimateSampledOutput(10, 60, 24, false);
  assert.equal(est.estimatedSourceFrames, 600);
  assert.equal(est.estimatedOutputFrames, 240);
  assert.equal(est.reductionPercent, 60);
  assert.equal(est.isApproximate, false);
  const vfrEst = estimateSampledOutput(10, 30, 15, true);
  assert.equal(vfrEst.isApproximate, true);
  assert.equal(formatBitrate(4_500_000), "4.50 Mbps");
  assert.equal(formatBitrate(null), "Unknown");
});

console.log(`\nALL ${passed} UNIT TESTS PASSED!\n`);
