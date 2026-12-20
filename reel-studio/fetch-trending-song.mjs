import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const out = { dryRun: false, force: false };
  for (const a of argv.slice(2)) {
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--force") out.force = true;
  }
  return out;
}

async function loadEnvLocal() {
  const envFile = path.join(PROJECT_ROOT, ".env.local");
  if (!existsSync(envFile)) return;
  const raw = await fs.readFile(envFile, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) continue;
    let val = m[2].trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = val;
  }
}

async function loadProjectModules() {
  const srcLib = path.join(PROJECT_ROOT, "src", "lib");
  const modDir = path.join(__dirname, ".modules-audio");
  await fs.mkdir(modDir, { recursive: true });
  const files = [
    "mobiles.ts",
    "data.ts",
    "rtdb.ts",
    "voice-provider.ts",
    "voice-knowledge.ts",
    "voice-sales.ts",
    "whatsapp-store.ts",
    "whatsapp-cloud.ts",
    "whatsapp-knowledge.ts",
    "whatsapp-followup.ts",
    "whatsapp-bot.ts",
    "audio-mixer.ts",
    "cloudinary.ts",
    "meta-capi.ts",
    "meta-social.ts",
    "youtube-social.ts",
    "video-skills.ts",
    "video-timeline.ts",
    "timeline-validator.ts",
    "social-reels.ts",
    "trending-audio.ts",
  ];
  for (const file of files) {
    const src = await fs.readFile(path.join(srcLib, file), "utf8");
    const rewritten = src
      .replace(
        /from\s+"@\/lib\/(whatsapp-[a-z]+|data|mobiles|rtdb|voice-[a-z]+|audio-mixer|cloudinary|meta-social|meta-capi|youtube-social|video-skills|video-timeline|timeline-validator|social-reels|trending-audio)"/g,
        'from "./$1.ts"'
      )
      .replace(
        /from\s+'@\/lib\/(whatsapp-[a-z]+|data|mobiles|rtdb|voice-[a-z]+|audio-mixer|cloudinary|meta-social|meta-capi|youtube-social|video-skills|video-timeline|timeline-validator|social-reels|trending-audio)'/g,
        "from './$1.ts'"
      );
    await fs.writeFile(path.join(modDir, file), rewritten, "utf8");
  }
  return import(pathToFileURL(path.join(modDir, "trending-audio.ts")).href);
}

async function resolveFfmpegBin() {
  const candidates = [
    process.env.FFMPEG_PATH,
    "/usr/bin/ffmpeg",
    "ffmpeg",
  ].filter(Boolean);
  for (const c of candidates) {
    if (c === "ffmpeg" || existsSync(c)) {
      if (c !== "ffmpeg") return c;
      try {
        await runFfmpeg("ffmpeg", ["-version"]);
        return "ffmpeg";
      } catch {
        // Not on PATH, fall through to optional ffmpeg-static
      }
    }
  }
  try {
    const mod = await import("ffmpeg-static");
    const staticBin = mod?.default;
    if (staticBin && existsSync(staticBin)) return staticBin;
  } catch {
    // Optional dependency not installed (e.g. GitHub Actions uses system ffmpeg)
  }
  return "ffmpeg";
}

function runFfmpeg(bin, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => {
      err += d.toString();
    });
    p.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${err.slice(-300)}`));
    });
  });
}

async function polishAudioWithFfmpeg(previewUrl) {
  const res = await fetch(previewUrl, {
    headers: { "User-Agent": "YagaStudio/1.0" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch preview audio (${res.status})`);
  }
  const rawBuf = Buffer.from(await res.arrayBuffer());
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "yaga-audio-"));
  const inPath = path.join(tmpDir, "raw.m4a");
  const outPath = path.join(tmpDir, "polished_31s.mp3");
  try {
    await fs.writeFile(inPath, rawBuf);
    const bin = await resolveFfmpegBin();
    await runFfmpeg(bin, [
      "-y",
      "-stream_loop",
      "-1",
      "-i",
      inPath,
      "-t",
      "31.5",
      "-af",
      "loudnorm=I=-14:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.8,afade=t=out:st=29.5:d=2.0",
      "-ar",
      "44100",
      "-ac",
      "2",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "192k",
      outPath,
    ]);
    const mp3Buf = await fs.readFile(outPath);
    return {
      sourceUri: `data:audio/mpeg;base64,${mp3Buf.toString("base64")}`,
      durationSec: 31.5,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => null);
  }
}

async function main() {
  await loadEnvLocal();
  const args = parseArgs(process.argv);
  const trending = await loadProjectModules();

  const res = await trending.syncTrendingTamilSong({
    dryRun: args.dryRun,
    force: args.force,
    polishAudioFn: async (previewUrl) => polishAudioWithFfmpeg(previewUrl),
  });

  console.log("[trending-audio]", JSON.stringify(res, null, 2));
  if (!res.ok) process.exit(1);
}

main().catch((err) => {
  console.error("[trending-audio] FATAL:", err);
  process.exit(1);
});
