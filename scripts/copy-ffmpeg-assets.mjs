import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, "..");

const sourceDir = resolve(projectRoot, "node_modules/@ffmpeg/core/dist/esm");
const targetDir = resolve(projectRoot, "public/ffmpeg");

const ASSETS = ["ffmpeg-core.js", "ffmpeg-core.wasm"];

if (!existsSync(sourceDir)) {
  console.warn(`[copy-ffmpeg-assets] Source directory not found: ${sourceDir}. Skipping copy.`);
  process.exit(0);
}

mkdirSync(targetDir, { recursive: true });

for (const file of ASSETS) {
  const src = resolve(sourceDir, file);
  const dest = resolve(targetDir, file);

  if (!existsSync(src)) {
    throw new Error(`[copy-ffmpeg-assets] Missing required FFmpeg asset: ${src}`);
  }

  const srcStat = statSync(src);
  const shouldCopy = !existsSync(dest) || statSync(dest).size !== srcStat.size;

  if (shouldCopy) {
    copyFileSync(src, dest);
    console.log(
      `[copy-ffmpeg-assets] Copied ${file} (${(srcStat.size / (1024 * 1024)).toFixed(2)} MB) -> public/ffmpeg/${file}`,
    );
  } else {
    console.log(`[copy-ffmpeg-assets] Up to date: public/ffmpeg/${file}`);
  }
}
