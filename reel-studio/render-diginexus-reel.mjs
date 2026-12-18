import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ffmpegStatic from "ffmpeg-static";
import puppeteer from "puppeteer-core";
import {
  buildCutSfxWavBuffer,
  buildProceduralBeatWavBuffer,
} from "./sfx-synth.mjs";
import { enrichShowcaseWithCinemaFx } from "./studio-fx.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error("Chrome executable not found");
}

function runFfmpeg(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
    let errTail = "";
    child.stderr.on("data", (d) => {
      errTail = (errTail + d.toString()).slice(-1200);
    });
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${errTail}`))
    );
  });
}

async function loadEnv() {
  const env = { ...process.env };
  const p = path.join(PROJECT_ROOT, ".env.local");
  if (!existsSync(p)) return env;
  const txt = await fs.readFile(p, "utf8");
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
  return env;
}

async function imgUri(filePath) {
  const buf = await fs.readFile(filePath);
  const ext = filePath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
  return `data:${ext};base64,${buf.toString("base64")}`;
}

async function main() {
  const env = await loadEnv();
  const ffmpegBin = existsSync(env.FFMPEG_PATH || "") ? env.FFMPEG_PATH : ffmpegStatic;
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "yaga-diginexus-reel-"));

  try {
    const slides = [
      {
        title: "YagaDigiNexus · Grow Your Business",
        category: "Digital Growth",
        price: 499,
        imageUrl: path.join(PROJECT_ROOT, "public/digital-marketing/ad-kit/yagadiginexus-hero-poster-4x5.png"),
      },
      {
        title: "AI Reels & Posters",
        category: "30s Cinema V5",
        price: 499,
        imageUrl: path.join(PROJECT_ROOT, "public/digital-marketing/ad-kit/slide-2-ai-reels.png"),
      },
      {
        title: "WhatsApp API Bot",
        category: "Official Cloud AI",
        price: 4999,
        imageUrl: path.join(PROJECT_ROOT, "public/digital-marketing/ad-kit/slide-5-whatsapp-bot.png"),
      },
      {
        title: "AI Voice Calling & Meta Ads",
        category: "Lead Automation",
        price: 2500,
        imageUrl: path.join(PROJECT_ROOT, "public/digital-marketing/ad-kit/slide-6-voice-ads.png"),
      },
      {
        title: "Websites & Online Stores",
        category: "E-Commerce & B2B",
        price: 2999,
        imageUrl: path.join(PROJECT_ROOT, "public/digital-marketing/ad-kit/slide-7-websites-store.png"),
      },
    ];

    const rawItems = await Promise.all(
      slides.map(async (s, idx) => ({
        id: `nexus_${idx}`,
        title: s.title,
        category: s.category,
        price: s.price,
        shop: "hot_deals",
        imageUrl: s.imageUrl,
        dataUrl: await imgUri(s.imageUrl),
      }))
    );

    // Run depth maps (skipping cutout pipeline cleanly via poster texture nature, or letting studio-fx keep whole posters intact)
    const enriched = await enrichShowcaseWithCinemaFx(rawItems);
    // Force full-poster presentation (no accidental background stripping on designed ad graphics)
    for (const item of enriched) {
      item.hasCutout = false;
      item.cutoutDataUrl = undefined;
    }

    const durationSec = 30;
    const fps = 30;
    const totalFrames = durationSec * fps;
    const job = {
      durationSec,
      candidate: enriched[0],
      showcase: enriched,
      skill: { id: "luxury_velvet", name: "YagaDigiNexus Pro" },
      theme: { accent: "#dc9750", secondaryAccent: "#ff8a4c", highlight: "#ffe3ae", ribbonText: "DIGI NEXUS" },
      captionBeats: [
        "AI REELS JUST ₹499!",
        "2× DAILY IG FB WA AUTO-POST",
        "OFFICIAL WHATSAPP API BOT",
        "WEBSITES STARTING ₹2,999!",
        "DM NEXUS FOR FREE DEMO!",
      ],
    };

    const cutTimes = [1.65, 5.2, 8.8, 12.6, 16.4, 20.2, 24.0, 27.6];
    const sfxPath = path.join(workDir, "sfx.wav");
    const beatPath = path.join(workDir, "beat.wav");
    const audioWav = path.join(workDir, "audio.wav");
    await fs.writeFile(sfxPath, buildCutSfxWavBuffer({ durationSec, cutTimesSec: cutTimes, style: "flash_sfx", sampleRate: 48000 }));
    await fs.writeFile(beatPath, buildProceduralBeatWavBuffer({ durationSec, style: "flash_sfx", sampleRate: 48000 }));

    // Synthesize Chirp3 Tamil Voiceover via live relay if available
    let voicePath = null;
    if (env.FIREBASE_DB_SECRET) {
      try {
        const crypto = await import("node:crypto");
        const wkey = crypto.createHash("sha256").update(`${env.FIREBASE_DB_SECRET}:yaga-tts-relay`).digest("hex");
        const voiceRes = await fetch("https://yagagroup.vercel.app/api/social/cron/daily-reels?stage=synthesize-voice", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-yaga-worker-key": wkey },
          body: JSON.stringify({
            text: "உங்க பிசினஸ் ஆன்லைனில் பத்து மடங்கு வளர வேண்டுமா? YagaDigiNexus-ல ஏ ஐ ரீல்ஸ் நானூற்று தொண்ணூற்று ஒன்பது ரூபாய் முதல்! டெய்லி ஆட்டோ போஸ்ட், அஃபிஷியல் வாட்ஸ்அப் ஏபிஐ பாட், மெட்டா ஆட்ஸ், மற்றும் வெப்சைட் வெறும் இரண்டாயிரத்து தொள்ளாயிரத்து தொண்ணூற்று ஒன்பது ரூபாய் முதல்! இன்றே ஃப்ரீ டெமோ பெற 97876 08569-க்கு வாட்ஸ்அப் பண்ணுங்க!",
            voiceName: "ta-IN-Chirp3-HD-Aoede",
            speakingRate: 1.15,
          }),
        });
        const vJson = await voiceRes.json().catch(() => ({}));
        if (voiceRes.ok && vJson.mp3Base64) {
          voicePath = path.join(workDir, "voice.mp3");
          await fs.writeFile(voicePath, Buffer.from(vJson.mp3Base64, "base64"));
          console.log("[diginexus-reel] Synthesized Chirp3 Tamil voiceover cleanly!");
        }
      } catch (e) {
        console.warn("[diginexus-reel] Voice relay fallback to instrumental:", e?.message || e);
      }
    }

    if (voicePath) {
      await runFfmpeg(ffmpegBin, [
        "-y", "-i", beatPath, "-i", sfxPath, "-i", voicePath,
        "-filter_complex",
        `[0:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${durationSec},afade=t=in:st=0:d=0.35,afade=t=out:st=28.8:d=1.2,volume=0.14[mus];` +
        `[2:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-13:TP=-1.2:LRA=6,adelay=450|450,apad=whole_dur=${durationSec},volume=1.35[vox];` +
        `[vox]asplit=2[vs][vm];[mus][vs]sidechaincompress=threshold=0.01:ratio=5:attack=15:release=280[duck];` +
        `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.55[sfx];` +
        `[duck][vm][sfx]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.95[outa]`,
        "-map", "[outa]", "-t", String(durationSec), "-ar", "48000", "-ac", "2", audioWav,
      ]);
    } else {
      await runFfmpeg(ffmpegBin, [
        "-y", "-i", beatPath, "-i", sfxPath,
        "-filter_complex",
        `[0:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${durationSec},volume=0.90[m];[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.65[s];[m][s]amix=inputs=2:duration=first:normalize=0[outa]`,
        "-map", "[outa]", "-t", String(durationSec), "-ar", "48000", "-ac", "2", audioWav,
      ]);
    }

    const browser = await puppeteer.launch({
      executablePath: findChrome(),
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu-sandbox"],
    });

    const outMp4 = path.join(PROJECT_ROOT, "reel-studio", "out", "yagadiginexus_promo_v5.mp4");
    const outPublicMp4 = path.join(PROJECT_ROOT, "public", "digital-marketing", "ad-kit", "yagadiginexus-promo-reel.mp4");

    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
      await page.goto(pathToFileURL(path.join(__dirname, "scene.html")).href, { waitUntil: "domcontentloaded" });
      await page.evaluate(async (payload) => {
        if (document.fonts) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
        window.__INIT_STUDIO__(payload);
        if (window.__WAIT_ASSETS__) await window.__WAIT_ASSETS__();
      }, job);

      const ffChild = spawn(ffmpegBin, [
        "-y", "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", String(fps), "-i", "-", "-i", audioWav,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "main", "-level", "4.0", "-crf", "22",
        "-maxrate", "4200k", "-bufsize", "8400k", "-preset", "medium", "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", "-shortest", outMp4,
      ], { stdio: ["pipe", "pipe", "pipe"] });
      const ffDone = new Promise((res, rej) => ffChild.on("close", (c) => (c === 0 ? res() : rej(new Error(`ff ${c}`)))));

      const cdp = await page.createCDPSession();
      for (let f = 0; f < totalFrames; f++) {
        await page.evaluate((t) => window.__RENDER_FRAME__(t), f / fps);
        const { data: jpgB64 } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 90, optimizeForSpeed: true, fromSurface: true });
        if (!ffChild.stdin.write(Buffer.from(jpgB64, "base64"))) {
          await new Promise((r) => ffChild.stdin.once("drain", r));
        }
        if (f > 0 && f % 180 === 0) console.log(`[diginexus-reel] Progress: ${f}/${totalFrames}`);
      }
      ffChild.stdin.end();
      await ffDone;
      console.log("[diginexus-reel] Rendered MP4:", outMp4);
    } finally {
      await browser.close();
    }

    // Create web-fast <= 4MB static copy for public/digital-marketing/ad-kit/ AND upload HQ to Cloudinary
    await runFfmpeg(ffmpegBin, [
      "-y", "-i", outMp4, "-vf", "scale=720:1280", "-c:v", "libx264", "-profile:v", "main",
      "-crf", "26", "-maxrate", "950k", "-bufsize", "1900k", "-preset", "fast",
      "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", outPublicMp4,
    ]);
    const pubStat = await fs.stat(outPublicMp4);
    console.log(`[diginexus-reel] Created compact public MP4 (${(pubStat.size / 1024 / 1024).toFixed(2)} MB)`);

    // Upload full 1080p MP4 to Cloudinary
    const crypto = await import("node:crypto");
    const ts = Math.floor(Date.now() / 1000);
    const sigStr = `folder=yaga-reels-master&overwrite=true&public_id=yagadiginexus_promo_v5&timestamp=${ts}${env.CLOUDINARY_API_SECRET}`;
    const signature = crypto.createHash("sha1").update(sigStr).digest("hex");
    const form = new FormData();
    form.append("file", new Blob([await fs.readFile(outMp4)], { type: "video/mp4" }), "yagadiginexus_promo_v5.mp4");
    form.append("api_key", env.CLOUDINARY_API_KEY);
    form.append("timestamp", String(ts));
    form.append("public_id", "yagadiginexus_promo_v5");
    form.append("folder", "yaga-reels-master");
    form.append("overwrite", "true");
    form.append("signature", signature);
    const upRes = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(env.CLOUDINARY_CLOUD_NAME)}/video/upload`, { method: "POST", body: form });
    const upData = await upRes.json();
    console.log("[diginexus-reel] Cloudinary URL:", upData.secure_url);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => null);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
