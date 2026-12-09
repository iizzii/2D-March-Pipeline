#!/usr/bin/env node
// Renders 6 keyframes from src/data/episode.json into a labeled 3x2 contact sheet (out/qa_gate1_sheet.png).
// Enforces M4 16GB RAM guardrails: REMOTION_TMP inside repo, gl=angle, immediate bundle purge on exit.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const REMOTION_TMP = path.join(ROOT, "tmp", "remotion-tmp");
fs.mkdirSync(REMOTION_TMP, { recursive: true });
process.env.REMOTION_TMP = process.env.TMPDIR = process.env.TEMP = process.env.TMP = REMOTION_TMP;

const { bundle } = await import("@remotion/bundler");
const { renderStill, selectComposition } = await import("@remotion/renderer");

const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browserExecutable =
  process.env.REMOTION_CHROME_EXECUTABLE || (fs.existsSync(MAC_CHROME) ? MAC_CHROME : undefined);

const outPath = path.resolve(process.argv[2] || "out/qa_gate1_sheet.png");
const scale = Number(process.argv[3] || "0.5");
const episodePath = path.resolve("src/data/episode.json");
const episode = JSON.parse(fs.readFileSync(episodePath, "utf8"));

// Pick 6 keyframes (one near the midpoint of each beat, or 6 evenly spaced across duration)
const beats = episode.beats || [];
const samples = [];
if (beats.length >= 6) {
  for (let i = 0; i < 6; i++) {
    const b = beats[Math.floor((i * beats.length) / 6)];
    const mid = Math.round(b.start_frame + (b.end_frame - b.start_frame) * 0.45);
    samples.push({ frame: mid, label: `${b.id} f${mid} ${b.camera}` });
  }
} else {
  for (let i = 0; i < 6; i++) {
    const f = Math.round(((i + 0.5) / 6) * (episode.duration_frames - 1));
    samples.push({ frame: f, label: `f${f}` });
  }
}

const stillsDir = path.join(ROOT, "tmp", "qa_stills");
fs.mkdirSync(stillsDir, { recursive: true });
fs.mkdirSync(path.dirname(outPath), { recursive: true });

const chromiumOptions = { gl: "angle" };
const errors = [];
const onBrowserLog = (l) => {
  if (l.type === "error") {
    errors.push(l.text);
    console.error(`[browser:error] ${l.text.slice(0, 300)}`);
  } else if (l.type === "warning" && l.text.toLowerCase().includes("webgl")) {
    console.warn(`[browser:warn] ${l.text.slice(0, 300)}`);
  }
};

function purgeBundles() {
  if (!fs.existsSync(REMOTION_TMP)) return;
  for (const name of fs.readdirSync(REMOTION_TMP)) {
    if (name.startsWith("remotion-webpack-bundle-")) {
      fs.rmSync(path.join(REMOTION_TMP, name), { recursive: true, force: true });
    }
  }
}

try {
  console.log(`Bundling src/index.ts (REMOTION_TMP=${REMOTION_TMP})...`);
  const serveUrl = await bundle({
    entryPoint: path.resolve("src/index.ts"),
    publicDir: path.resolve("public"),
  });
  console.log(`Bundle ready (${browserExecutable || "bundled chrome-headless-shell"}). Selecting composition...`);

  const composition = await selectComposition({
    serveUrl,
    id: "ComedyShort",
    browserExecutable,
    chromiumOptions,
    timeoutInMilliseconds: 60000,
    onBrowserLog,
  });
  console.log(`Composition selected: ${composition.id} (${composition.width}x${composition.height} @ ${composition.fps}fps, ${composition.durationInFrames}f)`);

  const stillFiles = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const file = path.join(stillsDir, `frame_${i}.png`);
    const t0 = Date.now();
    await renderStill({
      composition,
      serveUrl,
      frame: s.frame,
      output: file,
      imageFormat: "png",
      scale,
      browserExecutable,
      chromiumOptions,
      timeoutInMilliseconds: 90000,
      onBrowserLog,
    });
    console.log(`Rendered [${i + 1}/6] ${s.label} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    stillFiles.push({ file, label: s.label });
  }

  // Composite 3x2 labeled contact sheet via ffmpeg (zero native node-canvas/sharp build issues)
  const inputs = stillFiles.flatMap((s) => ["-i", s.file]);
  const labeled = stillFiles
    .map((s, i) => {
      const safe = s.label.replace(/[:'\\]/g, " ");
      return `[${i}:v]drawbox=x=0:y=0:w=iw:h=42:color=black@0.72:t=fill,drawtext=text='${safe}':fontcolor=white:fontsize=22:x=12:y=10[v${i}]`;
    })
    .join(";");
  const stack = `[v0][v1][v2]hstack=inputs=3[top];[v3][v4][v5]hstack=inputs=3[bot];[top][bot]vstack=inputs=2[out]`;

  try {
    execFileSync(
      "ffmpeg",
      ["-y", ...inputs, "-filter_complex", `${labeled};${stack}`, "-map", "[out]", outPath],
      { stdio: "pipe" }
    );
  } catch {
    // Fallback if ffmpeg was built without libfreetype/drawtext: stitch clean 3x2 grid without drawtext
    const plainStack = `[0:v][1:v][2:v]hstack=inputs=3[top];[3:v][4:v][5:v]hstack=inputs=3[bot];[top][bot]vstack=inputs=2[out]`;
    execFileSync("ffmpeg", ["-y", ...inputs, "-filter_complex", plainStack, "-map", "[out]", outPath], {
      stdio: "pipe",
    });
  }

  console.log(`Saved QA contact sheet: ${outPath}`);
  if (errors.length > 0) {
    console.error(`Browser errors detected (${errors.length}):\n${errors.join("\n")}`);
    process.exitCode = 1;
  }
} finally {
  purgeBundles();
  fs.rmSync(stillsDir, { recursive: true, force: true });
}
