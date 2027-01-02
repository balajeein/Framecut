import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve as pathResolve } from "node:path";
import { pathToFileURL } from "node:url";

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

const {
  sortImageSequence,
  reorderSequenceItem,
  reverseSequence,
  resetSequenceToAutoOrder,
  removeSequenceItem,
  resolveOutputDimensions,
  hasMixedDimensions,
  ensureEvenDimension,
  validateImageFileBasic,
  validateImageMagicBytes,
  validateVideoCreationFps,
  estimateSequenceDurationSeconds,
  buildGeneratedVideoFileName,
} = await import("@/engine/image-sequence");
const { buildVideoEncoderArgs } = await import("@/engine/video-encoder");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log("\n=== Image Sequence Unit Tests ===");

await test("Natural numeric sorting orders frame1, frame2, frame3, frame4, frame10", () => {
  const input = [
    { fileName: "frame10.jpg", relativePath: "frames/frame10.jpg" },
    { fileName: "frame2.jpg", relativePath: "frames/frame2.jpg" },
    { fileName: "frame4.jpg", relativePath: "frames/frame4.jpg" },
    { fileName: "frame1.jpg", relativePath: "frames/frame1.jpg" },
    { fileName: "frame3.jpg", relativePath: "frames/frame3.jpg" },
  ];
  const sorted = sortImageSequence(input);
  assert.deepEqual(
    sorted.map((i) => i.fileName),
    ["frame1.jpg", "frame2.jpg", "frame3.jpg", "frame4.jpg", "frame10.jpg"],
  );
});

await test("Nested folders with identical filenames use relative path as secondary key", () => {
  const input = [
    { fileName: "frame1.png", relativePath: "scene_2/frame1.png" },
    { fileName: "frame2.png", relativePath: "scene_1/frame2.png" },
    { fileName: "frame1.png", relativePath: "scene_1/frame1.png" },
    { fileName: "frame1.png", relativePath: "scene_10/frame1.png" },
  ];
  const sorted = sortImageSequence(input);
  assert.deepEqual(
    sorted.map((i) => i.relativePath),
    ["scene_1/frame1.png", "scene_2/frame1.png", "scene_10/frame1.png", "scene_1/frame2.png"],
  );
});

await test("Manual reorder, reverse, reset, and remove operations", () => {
  const base = [
    { id: "a", fileName: "frame1.jpg", relativePath: "frame1.jpg" },
    { id: "b", fileName: "frame2.jpg", relativePath: "frame2.jpg" },
    { id: "c", fileName: "frame10.jpg", relativePath: "frame10.jpg" },
  ];
  const moved = reorderSequenceItem(base, 2, 0);
  assert.deepEqual(
    moved.map((i) => i.id),
    ["c", "a", "b"],
  );
  const rev = reverseSequence(base);
  assert.deepEqual(
    rev.map((i) => i.id),
    ["c", "b", "a"],
  );
  const reset = resetSequenceToAutoOrder(rev);
  assert.deepEqual(
    reset.map((i) => i.id),
    ["a", "b", "c"],
  );
  const removed = removeSequenceItem(base, "b");
  assert.deepEqual(
    removed.map((i) => i.id),
    ["a", "c"],
  );
});

await test("Resolution presets, even dimension rounding, and mixed dimensions detection", () => {
  assert.equal(ensureEvenDimension(1921), 1922);
  assert.equal(ensureEvenDimension(1080), 1080);
  assert.deepEqual(resolveOutputDimensions("720p", []), { width: 1280, height: 720 });
  assert.deepEqual(resolveOutputDimensions("1080p", []), { width: 1920, height: 1080 });
  assert.deepEqual(resolveOutputDimensions("1440p", []), { width: 2560, height: 1440 });
  assert.deepEqual(resolveOutputDimensions("4k", []), { width: 3840, height: 2160 });
  assert.deepEqual(resolveOutputDimensions("original", [{ width: 853, height: 479 }]), {
    width: 854,
    height: 480,
  });
  assert.equal(
    hasMixedDimensions([
      { width: 1920, height: 1080 },
      { width: 1080, height: 1920 },
    ]),
    true,
  );
  assert.equal(
    hasMixedDimensions([
      { width: 1280, height: 720 },
      { width: 1280, height: 720 },
    ]),
    false,
  );
});

await test("Image basic validation & magic byte corruption checks", () => {
  assert.equal(
    validateImageFileBasic({ name: "empty.jpg", size: 0, type: "image/jpeg" }).valid,
    false,
  );
  assert.equal(
    validateImageFileBasic({ name: "doc.pdf", size: 50, type: "application/pdf" }).valid,
    false,
  );
  assert.equal(
    validateImageFileBasic({ name: "ok.webp", size: 50, type: "image/webp" }).valid,
    true,
  );

  // Valid JPEG header
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  assert.equal(validateImageMagicBytes(jpg), "jpeg");

  // Valid PNG header
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  assert.equal(validateImageMagicBytes(png), "png");

  // Valid WebP header
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  assert.equal(validateImageMagicBytes(webp), "webp");

  // Corrupted/fake bytes
  assert.equal(
    validateImageMagicBytes(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])),
    null,
  );
});

await test("FPS validation, duration formula, filename generation, and encoder args", () => {
  assert.equal(validateVideoCreationFps(24).valid, true);
  assert.equal(validateVideoCreationFps(1).valid, true);
  assert.equal(validateVideoCreationFps(60).valid, true);
  assert.equal(validateVideoCreationFps(0).valid, false);
  assert.equal(validateVideoCreationFps(61).valid, false);
  assert.equal(validateVideoCreationFps(NaN).valid, false);

  assert.equal(estimateSequenceDurationSeconds(48, 24), 2);
  assert.equal(buildGeneratedVideoFileName(24, "mp4"), "Framecut_Sequence_24FPS.mp4");
  assert.equal(buildGeneratedVideoFileName(30, "webm"), "Framecut_Sequence_30FPS.webm");

  const mp4Args = buildVideoEncoderArgs({
    inputPattern: "/seq/frame_%06d.jpg",
    outputPath: "/out.mp4",
    width: 1920,
    height: 1080,
    fps: 24,
    frameCount: 48,
    outputFormat: "mp4",
  });
  assert.ok(mp4Args.includes("libx264"));
  assert.ok(mp4Args.includes("+faststart"));
  assert.ok(
    mp4Args.some(
      (a) => a.includes("force_original_aspect_ratio=decrease") && a.includes("pad=1920:1080"),
    ),
  );

  const webmArgs = buildVideoEncoderArgs({
    inputPattern: "/seq/frame_%06d.jpg",
    outputPath: "/out.webm",
    width: 1280,
    height: 720,
    fps: 30,
    frameCount: 30,
    outputFormat: "webm",
  });
  assert.ok(webmArgs.includes("libvpx-vp9"));
});

console.log(`\nALL ${passed} IMAGE SEQUENCE UNIT TESTS PASSED!\n`);
