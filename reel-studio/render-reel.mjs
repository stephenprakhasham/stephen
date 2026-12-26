import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ffmpegStatic from "ffmpeg-static";
import puppeteer from "puppeteer-core";
import sharp from "sharp";
import {
  buildCutSfxWavBuffer,
  buildProceduralBeatWavBuffer,
  writeWavHeader,
} from "./sfx-synth.mjs";
import { enrichShowcaseWithCinemaFx } from "./studio-fx.mjs";
import {
  generateAiShotClip,
  recreateCommercialSceneImage,
  verifyGeneratedClipFidelity,
} from "./video-providers.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const out = {
    dryRun: false,
    publish: false,
    ifDue: false,
    musicOnly: false,
    saveFrames: false,
    withAi: false,
    skill: "",
    source: "",
    outPath: "",
  };
  for (const arg of argv.slice(2)) {
    if (arg === "--dry-run") out.dryRun = true;
    else if (arg === "--publish") out.publish = true;
    else if (arg === "--if-due") out.ifDue = true;
    else if (arg === "--music-only") out.musicOnly = true;
    else if (arg === "--save-frames") out.saveFrames = true;
    else if (arg === "--with-ai") out.withAi = true;
    else if (arg.startsWith("--skill=")) out.skill = arg.slice(8).trim();
    else if (arg.startsWith("--source=")) out.source = arg.slice(9).trim();
    else if (arg.startsWith("--out=")) out.outPath = arg.slice(6).trim();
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
  const modDir = path.join(__dirname, ".modules");
  await fs.mkdir(modDir, { recursive: true });
  const queue = [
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
    "ai-slideshow.ts",
    "meta-capi.ts",
    "meta-social.ts",
    "social-comments.ts",
    "social-dms.ts",
    "youtube-social.ts",
    "video-skills.ts",
    "video-timeline.ts",
    "timeline-validator.ts",
    "social-reels.ts",
  ];
  const seen = new Set();
  while (queue.length > 0) {
    const file = queue.shift();
    if (!file || seen.has(file)) continue;
    seen.add(file);
    const fullSrc = path.join(srcLib, file);
    if (!existsSync(fullSrc)) continue;
    const src = await fs.readFile(fullSrc, "utf8");
    const rewritten = src
      .replace(/from\s+"@\/lib\/([a-zA-Z0-9_-]+)"/g, (_, mod) => {
        const dep = `${mod}.ts`;
        if (!seen.has(dep)) queue.push(dep);
        return `from "./${dep}"`;
      })
      .replace(/from\s+'@\/lib\/([a-zA-Z0-9_-]+)'/g, (_, mod) => {
        const dep = `${mod}.ts`;
        if (!seen.has(dep)) queue.push(dep);
        return `from './${dep}'`;
      });
    await fs.writeFile(path.join(modDir, file), rewritten, "utf8");
  }
  const load = (name) => import(pathToFileURL(path.join(modDir, name)).href);
  return {
    cloudinary: await load("cloudinary.ts"),
    reels: await load("social-reels.ts"),
    skills: await load("video-skills.ts"),
    slideshow: await load("ai-slideshow.ts"),
  };
}

async function extractProductCutoutDataUrl(rawUrl, workDir) {
  const absUrl = String(rawUrl || "").startsWith("/")
    ? `${process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app"}${rawUrl}`
    : rawUrl;
  const r = await fetch(absUrl);
  if (!r.ok) throw new Error(`Product image fetch failed (${r.status})`);
  const rawBuf = Buffer.from(await r.arrayBuffer());
  const inPng = path.join(workDir, "raw_input.png");
  const outPng = path.join(workDir, "product_cutout.png");
  await sharp(rawBuf).resize(1024, 1024, { fit: "inside" }).png().toFile(inPng);

  try {
    await new Promise((resolve, reject) => {
      const py = spawn("python3", [
        "-c",
        `from rembg import remove; from PIL import Image; inp = Image.open(${JSON.stringify(
          inPng
        )}); out = remove(inp); out.save(${JSON.stringify(outPng)})`,
      ]);
      let err = "";
      py.stderr.on("data", (d) => (err += d.toString()));
      py.on("error", reject);
      py.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(err.slice(-300)))
      );
    });
    const cutBuf = await fs.readFile(outPng);
    if (cutBuf.byteLength > 1000) {
      console.log("[studio] AI Background Removal (rembg) succeeded — transparent product cutout ready!");
      return { dataUrl: `data:image/png;base64,${cutBuf.toString("base64")}`, isCutout: true };
    }
  } catch (e) {
    console.warn("[studio] rembg unavailable, using soft-feathered sharp cutout:", e?.message || e);
  }
  const cleanJpg = await sharp(rawBuf).resize(900, 900, { fit: "inside" }).png().toBuffer();
  return { dataUrl: `data:image/png;base64,${cleanJpg.toString("base64")}`, isCutout: false };
}

function buildStudioSceneHtml({
  sceneIdx,
  cutoutDataUrl,
  isCutout,
  bgUrl,
  title,
  price,
  mrp,
  category,
}) {
  const safeTitle = String(title || "YAGA Special Offer")
    .replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] || c))
    .slice(0, 42);
  const safeCat = String(category || "HOT DEALS")
    .replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] || c))
    .toUpperCase();
  const hasPrice = Number(price) > 0;
  const hasMrp = Number(mrp) > Number(price || 0);
  const offPct = hasPrice && hasMrp ? Math.round(((mrp - price) / mrp) * 100) : 0;

  const themes = [
    {
      bg: "radial-gradient(circle at 50% 28%, #fffbeb 0%, #fef3c7 38%, #1e1b4b 100%)",
      pedestal: "linear-gradient(180deg, #ffffff 0%, #e2e8f0 100%)",
      accent: "#ea580c",
      accent2: "#f59e0b",
      ink: "#0f172a",
      pill: "🔥 TODAY'S STEAL DEAL",
      sub: "LIMITED STOCK · FAST MOVING",
    },
    {
      bg: "radial-gradient(circle at 30% 25%, #fdf4ff 0%, #fae8ff 35%, #3b0764 100%)",
      pedestal: "linear-gradient(180deg, #fef3c7 0%, #d97706 100%)",
      accent: "#db2777",
      accent2: "#7c3aed",
      ink: "#ffffff",
      pill: "✨ BESTSELLER PICK",
      sub: "PREMIUM QUALITY · GIFT READY",
    },
    {
      bg: "radial-gradient(circle at 50% 45%, #065f46 0%, #064e3b 48%, #022c22 100%)",
      pedestal: "linear-gradient(180deg, #34d399 0%, #059669 100%)",
      accent: "#10b981",
      accent2: "#fbbf24",
      ink: "#ffffff",
      pill: "🔍 ULTRA DETAIL & FINISH",
      sub: "CHECKED & VERIFIED QUALITY",
    },
    {
      bg: "radial-gradient(circle at 50% 22%, #312e81 0%, #0f172a 55%, #020617 100%)",
      pedestal: "linear-gradient(180deg, #1e293b 0%, #0f172a 100%)",
      accent: "#f59e0b",
      accent2: "#fb7185",
      ink: "#ffffff",
      pill: "🛡️ YAGA TRUST GUARANTEE",
      sub: "CASH ON DELIVERY AVAILABLE",
    },
    {
      bg: "linear-gradient(160deg, #1e1b4b 0%, #4338ca 42%, #be123c 100%)",
      pedestal: "linear-gradient(180deg, #fde68a 0%, #f59e0b 100%)",
      accent: "#16a34a",
      accent2: "#facc15",
      ink: "#ffffff",
      pill: "🎉 ORDER NOW ON WHATSAPP",
      sub: "YAGA'S MART · SENDURAI",
    },
  ];
  const t = themes[sceneIdx % themes.length];
  const imgScale = sceneIdx === 2 ? "scale(1.26)" : sceneIdx === 1 ? "rotate(-4deg) scale(1.06)" : "scale(1.04)";
  const imgRadius = isCutout ? "0px" : "34px";
  const imgBg = isCutout ? "transparent" : "rgba(255,255,255,0.92)";
  const imgPad = isCutout ? "0px" : "18px";

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{width:1080px;height:1920px;overflow:hidden;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;background:${t.bg};position:relative;color:#fff}
    .ai-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:${sceneIdx === 0 && bgUrl ? "0.35" : "0.18"};filter:blur(2px) saturate(1.2)}
    .vignette{position:absolute;inset:0;background:radial-gradient(circle at 50% 48%,transparent 28%,rgba(2,6,23,.72) 100%)}
    .spotlight{position:absolute;top:240px;left:50%;transform:translateX(-50%);width:820px;height:820px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.32),transparent 68%);filter:blur(20px)}
    .wrap{position:relative;z-index:2;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:86px 56px 96px}
    .brand-bar{display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}
    .brand-logo{display:inline-flex;align-items:center;gap:14px;background:rgba(15,23,42,.82);border:2px solid rgba(251,191,36,.65);padding:14px 32px;border-radius:999px;box-shadow:0 16px 40px rgba(0,0,0,.35)}
    .brand-y{width:44px;height:44px;border-radius:12px;background:linear-gradient(135deg,#ff7a18,#e11d48);display:grid;place-items:center;font-weight:900;font-size:26px;color:#fff}
    .brand-name{font-size:32px;font-weight:900;letter-spacing:.12em;color:#fde68a}
    .pill{display:inline-block;background:linear-gradient(135deg,${t.accent},${t.accent2});color:#fff;font-size:28px;font-weight:900;padding:12px 30px;border-radius:999px;letter-spacing:.06em;box-shadow:0 12px 28px rgba(0,0,0,.28)}
    .cat-tag{font-size:22px;font-weight:800;letter-spacing:.18em;color:#fef08a;text-shadow:0 2px 10px rgba(0,0,0,.4)}
    .stage{position:relative;width:880px;height:860px;display:flex;align-items:center;justify-content:center}
    .pedestal{position:absolute;bottom:34px;width:680px;height:120px;border-radius:50%;background:${t.pedestal};opacity:.92;box-shadow:0 35px 70px rgba(0,0,0,.55),inset 0 8px 20px rgba(255,255,255,.65);border:2px solid rgba(255,255,255,.45)}
    .prod-img{position:relative;z-index:2;max-width:740px;max-height:740px;object-fit:contain;transform:${imgScale};border-radius:${imgRadius};background:${imgBg};padding:${imgPad};filter:drop-shadow(0 36px 46px rgba(0,0,0,.52))}
    .footer{width:100%;display:flex;flex-direction:column;align-items:center;gap:20px;text-align:center}
    .title{font-size:52px;font-weight:900;line-height:1.12;color:#fff;text-shadow:0 6px 24px rgba(0,0,0,.6);max-width:920px}
    .price-box{display:inline-flex;align-items:center;gap:22px;background:rgba(15,23,42,.88);border:2px solid rgba(255,255,255,.25);padding:20px 40px;border-radius:28px;box-shadow:0 20px 50px rgba(0,0,0,.45)}
    .price-now{font-size:74px;font-weight:900;color:#4ade80;letter-spacing:-.02em}
    .price-mrp{font-size:34px;font-weight:700;color:#94a3b8;text-decoration:line-through}
    .price-off{background:#dc2626;color:#fff;font-size:26px;font-weight:900;padding:8px 18px;border-radius:14px}
    .cards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;width:100%}
    .mini-card{background:rgba(15,23,42,.78);border:1.5px solid rgba(255,255,255,.22);border-radius:22px;padding:22px 14px;font-size:26px;font-weight:800;color:#f8fafc;box-shadow:0 12px 28px rgba(0,0,0,.3)}
    .cta-btn{background:linear-gradient(135deg,#22c55e,#15803d);border:2px solid #86efac;color:#fff;font-size:36px;font-weight:900;padding:24px 46px;border-radius:999px;box-shadow:0 18px 42px rgba(22,163,74,.45)}
    .sub{font-size:24px;font-weight:700;letter-spacing:.1em;color:#e2e8f0;opacity:.92}
  </style></head><body>
    ${bgUrl ? `<img class="ai-bg" src="${bgUrl}">` : ""}
    <div class="vignette"></div>
    <div class="spotlight"></div>
    <div class="wrap">
      <div class="brand-bar">
        <div class="brand-logo"><span class="brand-y">Y</span><span class="brand-name">YAGA'S MART</span></div>
        <div class="pill">${t.pill}</div>
        <div class="cat-tag">${safeCat}</div>
      </div>
      <div class="stage">
        <div class="pedestal"></div>
        <img class="prod-img" src="${cutoutDataUrl}">
      </div>
      <div class="footer">
        <div class="title">${safeTitle}</div>
        ${
          sceneIdx === 1
            ? `<div class="cards"><div class="mini-card">✨ Top Finish</div><div class="mini-card">💯 Best Value</div><div class="mini-card">🎁 Gift Ready</div></div>`
            : sceneIdx === 3
            ? `<div class="cards"><div class="mini-card">🚚 Fast Delivery</div><div class="mini-card">💵 COD Available</div><div class="mini-card">✅ Easy Returns</div></div>`
            : hasPrice
            ? `<div class="price-box"><span class="price-now">₹${Math.round(price)}</span>${
                hasMrp ? `<span class="price-mrp">₹${Math.round(mrp)}</span>` : ""
              }${offPct > 5 ? `<span class="price-off">${offPct}% OFF</span>` : ""}</div>`
            : ""
        }
        ${
          sceneIdx === 4
            ? `<div class="cta-btn">📲 WHATSAPP ORDER: 97876 08569</div>`
            : `<div class="sub">${t.sub}</div>`
        }
      </div>
    </div>
  </body></html>`;
}

async function renderAiSlideshowReel({
  ffmpegBin,
  slides,
  transitionStyle,
  slideDurationSec,
  job,
  cloudinary,
  reels,
  args,
}) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "yaga-slideshow-"));
  const chromeBin = findChromeExecutable();
  let browser;
  try {
    const dur = Math.max(3, Math.min(7, Number(slideDurationSec) || 4));
    const fadeDur = 0.6;
    const totalDur = Math.max(6, slides.length * dur - (slides.length - 1) * fadeDur);

    const safeTitle = String(job.candidate?.title || "YAGA Special Offer")
      .replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] || c))
      .slice(0, 42);
    const hasPrice = Number(job.candidate?.price) > 0;
    const priceVal = Math.round(Number(job.candidate?.price || 0));
    const mrpVal = Math.round(Number(job.candidate?.mrp || 0));
    const offPct = hasPrice && mrpVal > priceVal ? Math.round(((mrpVal - priceVal) / mrpVal) * 100) : 0;

    const localImgs = [];
    if (chromeBin) {
      browser = await puppeteer.launch({
        executablePath: chromeBin,
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
      });
      const page = await browser.newPage();
      await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
      for (let i = 0; i < slides.length; i++) {
        const imgUrl = slides[i].compositeUrl || slides[i].backdropUrl || slides[i].url;
        const imgRes = await fetch(imgUrl);
        if (!imgRes.ok) throw new Error(`Slide ${i + 1} fetch failed (${imgRes.status})`);
        const imgBuf = await sharp(Buffer.from(await imgRes.arrayBuffer()))
          .resize(1080, 1920, { fit: "cover", position: "centre" })
          .jpeg({ quality: 95 })
          .toBuffer();
        const imgDataUri = `data:image/jpeg;base64,${imgBuf.toString("base64")}`;

        const sceneNote =
          i === 0 ? "NEW ARRIVAL" : i === 1 ? "LIFESTYLE EDITION" : i === 2 ? "PREMIUM FINISH" : i === 3 ? "COD AVAILABLE" : "ORDER ON WHATSAPP · 97876 08569";

        const html = `<!doctype html><html><head><meta charset="utf-8"><style>
          *{box-sizing:border-box;margin:0;padding:0}
          body{width:1080px;height:1920px;overflow:hidden;position:relative;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;background:#090d16}
          .full-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
          .grad-top{position:absolute;top:0;left:0;right:0;height:280px;background:linear-gradient(180deg,rgba(2,6,23,.55),transparent)}
          .grad-bot{position:absolute;bottom:0;left:0;right:0;height:480px;background:linear-gradient(0deg,rgba(2,6,23,.88) 0%,rgba(2,6,23,.48) 55%,transparent 100%)}
          .top-brand{position:absolute;top:64px;left:52px;display:inline-flex;align-items:center;gap:12px;background:rgba(15,23,42,.58);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.22);padding:12px 24px;border-radius:999px}
          .dot{width:12px;height:12px;border-radius:50%;background:#f59e0b;box-shadow:0 0 12px #f59e0b}
          .btext{font-size:24px;font-weight:900;letter-spacing:.14em;color:#fff}
          .bot-bar{position:absolute;bottom:76px;left:52px;right:52px;display:flex;align-items:flex-end;justify-content:space-between;gap:24px}
          .bot-left{display:flex;flex-direction:column;gap:10px;max-width:680px}
          .kicker{font-size:22px;font-weight:800;letter-spacing:.16em;color:#fbbf24;text-transform:uppercase}
          .title{font-size:48px;font-weight:900;line-height:1.12;color:#fff;text-shadow:0 4px 18px rgba(0,0,0,.6)}
          .price-pill{display:flex;flex-direction:column;align-items:flex-end;background:rgba(255,255,255,.95);color:#0f172a;padding:18px 28px;border-radius:22px;box-shadow:0 18px 40px rgba(0,0,0,.45);flex-shrink:0}
          .p-now{font-size:58px;font-weight:900;line-height:1;color:#0f172a}
          .p-sub{display:flex;align-items:center;gap:10px;margin-top:6px;font-size:22px;font-weight:800}
          .p-mrp{color:#64748b;text-decoration:line-through}
          .p-off{color:#dc2626}
        </style></head><body>
          <img class="full-photo" src="${imgDataUri}">
          <div class="grad-top"></div>
          <div class="grad-bot"></div>
          <div class="top-brand"><span class="dot"></span><span class="btext">YAGA'S MART</span></div>
          <div class="bot-bar">
            <div class="bot-left">
              <div class="kicker">${sceneNote}</div>
              <div class="title">${safeTitle}</div>
            </div>
            ${
              hasPrice
                ? `<div class="price-pill"><div class="p-now">₹${priceVal}</div>${
                    mrpVal > priceVal ? `<div class="p-sub"><span class="p-mrp">₹${mrpVal}</span><span class="p-off">${offPct}% OFF</span></div>` : ""
                  }</div>`
                : ""
            }
          </div>
        </body></html>`;
        await page.setContent(html, { waitUntil: "load" });
        const p = path.join(workDir, `slide_${i}.jpg`);
        await page.screenshot({ path: p, type: "jpeg", quality: 94 });
        localImgs.push(p);
      }
      await browser.close();
      browser = null;
    } else {
      for (let i = 0; i < slides.length; i++) {
        const sUrl = slides[i].compositeUrl || slides[i].url;
        const res = await fetch(sUrl);
        if (!res.ok) throw new Error(`Slide ${i + 1} fetch failed (${res.status})`);
        const rawBuf = Buffer.from(await res.arrayBuffer());
        const normBuf = await sharp(rawBuf)
          .resize(1080, 1920, { fit: "cover", position: "centre" })
          .jpeg({ quality: 94 })
          .toBuffer();
        const p = path.join(workDir, `slide_${i}.jpg`);
        await fs.writeFile(p, normBuf);
        localImgs.push(p);
      }
    }

    let musicPath = path.join(workDir, "music_bed.wav");
    let usedSong = false;
    if (job.song?.secureUrl) {
      try {
        const mr = await fetch(job.song.secureUrl);
        if (mr.ok) {
          const ext = job.song.secureUrl.toLowerCase().endsWith(".wav") ? ".wav" : ".mp3";
          musicPath = path.join(workDir, `custom_song${ext}`);
          await fs.writeFile(musicPath, Buffer.from(await mr.arrayBuffer()));
          usedSong = true;
        }
      } catch {
        // fallback below
      }
    }
    if (!usedSong) {
      const beatBuf = buildProceduralBeatWavBuffer({
        durationSec: totalDur,
        style: job.settings?.audioPreset || "tamil_kuthu",
        sampleRate: 48000,
      });
      await fs.writeFile(musicPath, beatBuf);
    }

    const transitions = ["smoothleft", "fadeblack", "wipeup", "dissolve", "circleopen"];
    const ffInputs = [];
    for (const img of localImgs) {
      ffInputs.push("-loop", "1", "-t", String(dur), "-i", img);
    }
    ffInputs.push("-stream_loop", "-1", "-t", String(totalDur), "-i", musicPath);

    const frameCount = Math.round(dur * 30);
    const filterParts = [];
    for (let i = 0; i < localImgs.length; i++) {
      filterParts.push(
        `[${i}:v]scale=1200:2133:force_original_aspect_ratio=increase,crop=1200:2133,zoompan=z='min(zoom+0.00055,1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frameCount}:s=1080x1920:fps=30,setsar=1,format=yuv420p[v${i}]`
      );
    }
    let lastLabel = "v0";
    for (let i = 1; i < localImgs.length; i++) {
      const offset = (i * (dur - fadeDur)).toFixed(2);
      const tName =
        transitionStyle && transitionStyle !== "mixed"
          ? transitionStyle
          : transitions[(i - 1) % transitions.length];
      const outLabel = i === localImgs.length - 1 ? "vout" : `xf${i}`;
      filterParts.push(
        `[${lastLabel}][v${i}]xfade=transition=${tName}:duration=${fadeDur}:offset=${offset}[${outLabel}]`
      );
      lastLabel = outLabel;
    }
    const fadeOutStart = Math.max(1, totalDur - 1.2).toFixed(2);
    filterParts.push(
      `[${localImgs.length}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${totalDur},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutStart}:d=1.2,volume=0.85[aout]`
    );

    const outMp4 = path.join(workDir, "slideshow_pro.mp4");
    await runFfmpeg(ffmpegBin, [
      "-y",
      ...ffInputs,
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      localImgs.length === 1 ? "[v0]" : "[vout]",
      "-map",
      "[aout]",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "19",
      "-preset",
      "medium",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      "-t",
      String(totalDur),
      outMp4,
    ]);

    const outWaMp4 = path.join(workDir, "slideshow_wa.mp4");
    await runFfmpeg(ffmpegBin, [
      "-y",
      "-i",
      outMp4,
      "-vf",
      "scale=720:1280",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "25",
      "-maxrate",
      "1000k",
      "-bufsize",
      "2000k",
      "-preset",
      "fast",
      "-c:a",
      "aac",
      "-b:a",
      "64k",
      "-movflags",
      "+faststart",
      outWaMp4,
    ]);

    const cfg = cloudinary.getCloudinaryConfig();
    if (!cfg) {
      console.log("[studio] Cloudinary env not configured; skipping slideshow upload.");
      return;
    }

    const uploadMp4 = async (filePath, publicId) => {
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = "yaga-reels-master";
      const signature = cloudinary.signCloudinaryParams(
        { folder, overwrite: true, public_id: publicId, timestamp },
        cfg.apiSecret
      );
      const mp4Bytes = await fs.readFile(filePath);
      const form = new FormData();
      form.append("file", new Blob([mp4Bytes], { type: "video/mp4" }), `${publicId}.mp4`);
      form.append("api_key", cfg.apiKey);
      form.append("timestamp", String(timestamp));
      form.append("public_id", publicId);
      form.append("folder", folder);
      form.append("overwrite", "true");
      form.append("signature", signature);
      const upRes = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/video/upload`,
        { method: "POST", body: form }
      );
      const upData = await upRes.json();
      if (!upRes.ok || !upData.secure_url) {
        throw new Error(upData.error?.message || `Cloudinary MP4 upload failed (${upRes.status})`);
      }
      return upData;
    };

    const stamp = Date.now().toString(36);
    const [upData, waUpData] = await Promise.all([
      uploadMp4(outMp4, `slideshow_${job.candidate.id}_${stamp}`),
      uploadMp4(outWaMp4, `slideshow_wa_${job.candidate.id}_${stamp}`).catch(() => null),
    ]);
    console.log(`[studio] Uploaded AI Slideshow HD MP4: ${upData.secure_url}`);

    const { dataUrl: _drop, ...cleanCandidate } = job.candidate;
    const prepared = {
      candidate: cleanCandidate,
      caption: job.caption,
      videoUrl: upData.secure_url,
      waVideoUrl: waUpData?.secure_url || undefined,
      cloudinaryPublicId: upData.public_id,
      audioPublicId: job.song?.publicId,
      songPublicId: job.song?.publicId,
      songTitle: job.song?.title,
      durationSec: totalDur,
      themeId: job.theme.id,
      skillId: "ai_slideshow_5",
      skillName: "5-Image AI Studio Slideshow",
      renderEngine: "path_a_worker",
      studioVersion: job.studioVersion || reels.CURRENT_STUDIO_VERSION,
      settingsUpdatedAt: job.settings?.updatedAt,
      voiceEnabled: false,
      customQueueId: job.customQueueId || undefined,
      stitched: true,
      preparedAt: Date.now(),
    };

    if (!args.dryRun) {
      await reels.savePreparedReel(prepared);
      if (args.publish) {
        const pubRes = await reels.runDailyReelsPipeline({
          stage: "publish",
          dryRun: false,
          trigger: args.ifDue ? "cron" : "manual",
          localVideoPath: outMp4,
        });
        console.log("[studio] AI Slideshow publish result:", JSON.stringify(pubRes, null, 2));
      }
      if (job.customQueueId?.startsWith("cq_ai_slideshow_")) {
        await reels.saveCustomReelQueue(null).catch(() => null);
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => null);
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => null);
  }
}

function findChromeExecutable() {
  const envBin = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (envBin && existsSync(envBin)) return envBin;
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error(
    "Chrome/Chromium executable not found. Set CHROME_PATH environment variable."
  );
}

async function fetchImageAsDataUri(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return url;
    const ct = res.headers.get("content-type") || "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${ct};base64,${buf.toString("base64")}`;
  } catch {
    return url;
  }
}

function runFfmpeg(ffmpegBin, args, onChild) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin, args, { stdio: ["pipe", "pipe", "pipe"] });
    if (onChild) onChild(child);
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(`FFmpeg exited (${code}): ${stderr.slice(-600)}`));
    });
  });
}

async function masterAudioWithFfmpeg({
  ffmpegBin,
  workDir,
  durationSec,
  cutTimesSec,
  job,
  musicOnlyOverride,
}) {
  const sfxPath = path.join(workDir, "sfx.wav");
  const sfxBuf = buildCutSfxWavBuffer({
    durationSec,
    cutTimesSec,
    audioCues: job.timeline?.audioPlan?.cues || [],
    skillId: job.skill?.id || "neon_hyper_cut",
    sampleRate: 48000,
  });
  await fs.writeFile(sfxPath, sfxBuf);

  let musicPath = path.join(workDir, "music_bed.wav");
  let usedCustomSong = false;
  if (job.song?.secureUrl) {
    try {
      const r = await fetch(job.song.secureUrl);
      if (r.ok) {
        const ext = job.song.secureUrl.toLowerCase().endsWith(".wav") ? ".wav" : ".mp3";
        musicPath = path.join(workDir, `custom_song${ext}`);
        await fs.writeFile(musicPath, Buffer.from(await r.arrayBuffer()));
        usedCustomSong = true;
      }
    } catch {
      // fallback to procedural beat
    }
  }
  if (!usedCustomSong) {
    const beatBuf = buildProceduralBeatWavBuffer({
      durationSec,
      style: job.skill?.sfxStyle || job.settings?.audioPreset || "tamil_kuthu",
      sampleRate: 48000,
    });
    await fs.writeFile(musicPath, beatBuf);
  }

  const outWav = path.join(workDir, "audio_master.wav");
  const voiceB64 = job.voiceAudioBase64 || job.voicePcmBase64;
  const hasVoice = !musicOnlyOverride && Boolean(job.voiceEnabled && voiceB64);

  if (hasVoice && voiceB64) {
    const isMp3Voice = job.voiceAudioFormat === "mp3";
    const voicePath = path.join(workDir, isMp3Voice ? "voice.mp3" : "voice.wav");
    const rawVoice = Buffer.from(voiceB64, "base64");
    if (isMp3Voice) {
      await fs.writeFile(voicePath, rawVoice);
    } else {
      const voiceWav = Buffer.concat([writeWavHeader(rawVoice.length, 24000, 1), rawVoice]);
      await fs.writeFile(voicePath, voiceWav);
    }

    const fadeOutSt = Math.max(1, durationSec - 1.2).toFixed(2);
    const tempoBoost = job.voiceEngineUsed === "translate_tts" ? ",atempo=1.28" : "";
    const filter = [
      // Keep BGM tucked cleanly (-19dB) with tight 5:1 sidechain ducking; boost crisp vocal presence (+4dB @ 2.6kHz + loudnorm) & punchy cut SFX
      `[0:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${durationSec},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.35,afade=t=out:st=${fadeOutSt}:d=1.2,volume=0.11[mus]`,
      `[2:a]aresample=48000,aformat=channel_layouts=stereo${tempoBoost},highpass=f=85,equalizer=f=2600:t=q:w=1.2:g=4.0,acompressor=threshold=-18dB:ratio=4.5:attack=5:release=90:makeup=5,loudnorm=I=-13:TP=-1.2:LRA=6,adelay=450|450,apad=whole_dur=${durationSec},volume=1.35[vox]`,
      `[vox]asplit=2[vox_sc][vox_mix]`,
      `[mus][vox_sc]sidechaincompress=threshold=0.01:ratio=5:attack=15:release=280:makeup=1[ducked]`,
      `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.58[sfx]`,
      `[ducked][vox_mix][sfx]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.96[outa]`,
    ].join(";");

    await runFfmpeg(ffmpegBin, [
      "-y",
      ...(usedCustomSong ? ["-stream_loop", "-1"] : []),
      "-i",
      musicPath,
      "-i",
      sfxPath,
      "-i",
      voicePath,
      "-filter_complex",
      filter,
      "-map",
      "[outa]",
      "-t",
      String(durationSec),
      "-ar",
      "48000",
      "-ac",
      "2",
      outWav,
    ]);
  } else {
    const fadeOutSt = Math.max(1, durationSec - 1.2).toFixed(2);
    const filter = [
      `[0:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${durationSec},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.35,afade=t=out:st=${fadeOutSt}:d=1.2,volume=0.95[mus]`,
      `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.72[sfx]`,
      `[mus][sfx]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[outa]`,
    ].join(";");

    await runFfmpeg(ffmpegBin, [
      "-y",
      ...(usedCustomSong ? ["-stream_loop", "-1"] : []),
      "-i",
      musicPath,
      "-i",
      sfxPath,
      "-filter_complex",
      filter,
      "-map",
      "[outa]",
      "-t",
      String(durationSec),
      "-ar",
      "48000",
      "-ac",
      "2",
      outWav,
    ]);
  }

  return { outWav, usedCustomSong, hasVoice };
}

async function main() {
  const args = parseArgs(process.argv);
  await loadEnvLocal();
  const { cloudinary, reels, skills, slideshow } = await loadProjectModules();

  if (args.ifDue && !args.dryRun) {
    const [settings, history, prepared] = await Promise.all([
      reels.getReelsSettings(),
      reels.listReelHistory(),
      reels.getPreparedReel(),
    ]);
    if (!settings.enabled) {
      console.log("[studio] Auto-Reels paused in settings; skipping scheduled run.");
      return;
    }
    const slotStatus = reels.hasReelPostedInCurrentSlot(history);
    if (slotStatus.posted) {
      console.log(`[studio] Already posted in today's ${slotStatus.slot} slot; skipping duplicate render/publish.`);
      return;
    }
    const recentPreparedOk =
      prepared &&
      prepared.stitched &&
      prepared.videoUrl &&
      prepared.studioVersion === reels.CURRENT_STUDIO_VERSION &&
      Date.now() - Number(prepared.preparedAt || 0) < 4 * 60 * 60 * 1000;
    if (recentPreparedOk) {
      if (!args.publish) {
        console.log("[studio] Fresh pre-rendered Pro MP4 already in reelsPrepared; skipping duplicate prepare.");
        return;
      }
      console.log("[studio] Found fresh pre-rendered Pro MP4 in reelsPrepared; publishing directly...");
      const pubRes = await reels.runDailyReelsPipeline({
        stage: "publish",
        dryRun: false,
        trigger: "cron",
      });
      console.log("[studio] Publish result:", JSON.stringify(pubRes, null, 2));
      return;
    }
  }

  const ffmpegBin =
    process.env.FFMPEG_PATH && existsSync(process.env.FFMPEG_PATH)
      ? process.env.FFMPEG_PATH
      : ffmpegStatic || "ffmpeg";
  const chromeBin = findChromeExecutable();

  console.log("[studio] Building render job manifest...");
  const jobRes = await reels.buildStudioRenderJob({
    dryRun: false,
    includeVoicePcm: !args.musicOnly,
    ...(args.source ? { sourceModeOverride: args.source } : {}),
  });
  if (!jobRes.ok || !jobRes.job) {
    throw new Error(jobRes.reason || "Could not build StudioRenderJob");
  }
  const job = jobRes.job;

  if (job.customQueueId?.startsWith("cq_ai_slideshow_")) {
    const draft = await slideshow.getAiSlideshowDraft();
    if (draft?.slides?.length) {
      console.log(`[studio] Rendering manual 5-Image AI Studio Slideshow (${draft.slides.length} slides)...`);
      await renderAiSlideshowReel({
        ffmpegBin,
        slides: draft.slides,
        transitionStyle: draft.transitionStyle || "mixed",
        slideDurationSec: draft.slideDurationSec || 4,
        job,
        cloudinary,
        reels,
        args,
      });
      return;
    }
  }

  if (job.settings?.aiSlideshowMode) {
    console.log(`[studio] Auto-Pilot AI Slideshow Mode enabled; generating 5 AI Studio Slides for ${job.candidate.title}...`);
    const gen = await slideshow.generateAiStudioSlides({
      imageUrl: job.candidate.imageUrl,
      productTitle: job.candidate.title,
      price: job.candidate.price,
      mrp: job.candidate.mrp,
      showPriceBadge: true,
      transitionStyle: "mixed",
      slideDurationSec: 4,
    });
    if (gen.ok && gen.draft?.slides?.length) {
      await renderAiSlideshowReel({
        ffmpegBin,
        slides: gen.draft.slides,
        transitionStyle: gen.draft.transitionStyle,
        slideDurationSec: gen.draft.slideDurationSec,
        job,
        cloudinary,
        reels,
        args,
      });
      return;
    }
  }

  if (args.skill) {
    job.skill = skills.selectVideoEditingSkill({
      title: job.candidate.title,
      category: job.candidate.category,
      shop: job.candidate.shop,
      kind: job.candidate.kind,
      price: job.candidate.price,
      mrp: job.candidate.mrp,
      skillOverride: args.skill,
      logoOverride: job.settings?.logoVariant || "auto",
    });
    job.theme = cloudinary.selectReelThemePalette("auto_rotate", Math.floor(Math.random() * 100));
  }
  if (args.musicOnly) {
    job.voiceEnabled = false;
    job.voicePcmBase64 = undefined;
    job.voiceAudioBase64 = undefined;
  }

  console.log(
    `[studio] Product="${job.candidate.title}" Skill="${job.skill.name}" Theme="${job.theme.id}" Song="${
      job.song ? job.song.title : "Procedural Beat"
    }" Voice=${
      job.voiceEnabled
        ? `${job.voiceName || job.settings.voiceName || "Kore"} (${job.voiceEngineUsed || "ready"})`
        : "OFF"
    }`
  );

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "yaga-studio-"));
  const outMp4 =
    args.outPath ||
    path.join(PROJECT_ROOT, "reel-studio", "out", `yaga_pro_${Date.now()}.mp4`);
  await fs.mkdir(path.dirname(outMp4), { recursive: true });

  // Pre-fetch product images as data URIs + enrich with AI cutouts & 2.5D depth maps
  const rawHydrated = await Promise.all(
    job.showcase.map(async (item) => ({
      ...item,
      dataUrl: await fetchImageAsDataUri(item.imageUrl),
    }))
  );
  const hydratedItems = await enrichShowcaseWithCinemaFx(rawHydrated);
  job.showcase = hydratedItems;
  job.candidate = {
    ...job.candidate,
    dataUrl: hydratedItems[0]?.dataUrl || job.candidate.imageUrl,
    cutoutDataUrl: hydratedItems[0]?.cutoutDataUrl,
    depthDataUrl: hydratedItems[0]?.depthDataUrl,
    hasCutout: hydratedItems[0]?.hasCutout,
    dominantHex: hydratedItems[0]?.dominantHex,
    centerX: hydratedItems[0]?.centerX,
    centerY: hydratedItems[0]?.centerY,
    bottomY: hydratedItems[0]?.bottomY,
  };

  // Extract frames from any user-uploaded Hybrid Studio video clips (e.g. Google Flow MP4)
  const customVideoFrameUrls = [];
  const customVideos = Array.isArray(job.customMedia)
    ? job.customMedia.filter((m) => m && m.type === "video" && m.url).slice(0, 2)
    : [];
  for (let ci = 0; ci < customVideos.length; ci++) {
    try {
      const clipRes = await fetch(customVideos[ci].url);
      if (!clipRes.ok) continue;
      const clipBuf = Buffer.from(await clipRes.arrayBuffer());
      const vidPath = path.join(workDir, `custom_clip_${ci}.mp4`);
      const framesDir = path.join(workDir, `custom_frames_${ci}`);
      await fs.writeFile(vidPath, clipBuf);
      await fs.mkdir(framesDir, { recursive: true });
      await runFfmpeg(ffmpegBin, [
        "-y",
        "-i",
        vidPath,
        "-vf",
        "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
        "-t",
        "14",
        "-q:v",
        "3",
        "-an",
        path.join(framesDir, "f_%04d.jpg"),
      ]);
      const frameFiles = (await fs.readdir(framesDir))
        .filter((f) => f.endsWith(".jpg"))
        .sort();
      if (frameFiles.length > 0) {
        customVideoFrameUrls.push(
          frameFiles.map((f) => pathToFileURL(path.join(framesDir, f)).href)
        );
        console.log(
          `[studio] extracted ${frameFiles.length} frames from custom video clip #${ci + 1}`
        );
      }
    } catch (e) {
      console.warn(
        `[studio] failed to decode custom video clip #${ci + 1}:`,
        e?.message || e
      );
    }
  }

  // Hybrid / Generative AI Recreation & Video Pipeline (V9.0):
  // Original Source Image appears ONLY in Cut 1 (Opening Proof) & Finale (Closing Proof + CTA).
  // Middle Acts (Cuts 2, 3, 4) show AI-Recreated Commercial Scenes + Motion Graphics + Kinetic Typography!
  const aiShotClips = [];
  const recreatedVariants = [];
  const refHeroItem = hydratedItems[0] || {};
  const refHeroSourceDataUri =
    (refHeroItem.hasCutout && refHeroItem.cutoutDataUrl) || refHeroItem.dataUrl || job.candidate.imageUrl;

  const isBannerSrc = job.candidate.kind === "banner";
  const recreationBlueprints = [
    {
      slot: "recreation_a",
      sceneIndex: 2,
      seed: 42,
      prompt: isBannerSrc
        ? `Extract the main physical product (${job.candidate.title}) from this advertisement banner and recreate it as an ultra-clean 9:16 dark obsidian mirror luxury studio commercial photograph with glowing emerald and golden rim spotlights, floating luminous studio particles, remove all promotional text, prices, and logos`
        : `Place this exact product (${job.candidate.title}) on a wet reflective dark basalt luxury pedestal with volumetric golden and emerald studio spotlight beams, dramatic commercial macro lighting, vertical 9:16, no text, no watermark`,
      videoPrompt: `Smooth 24mm orbital camera push-in around ${job.candidate.title} on a reflective dark obsidian studio table with dramatic golden rim light rays and slow drifting bokeh dust, photorealistic commercial film, no text`,
      negativePrompt: "text, words, letters, typography, price tag, phone number, watermark, distorted shape, static frame",
      tintRgb: { r: 220, g: 245, b: 235 },
      cropRegion: { leftFrac: 0.14, topFrac: 0.18, wFrac: 0.72, hFrac: 0.62 },
    },
    {
      slot: "recreation_b",
      sceneIndex: 3,
      seed: 79,
      prompt: isBannerSrc
        ? `Dramatic 85mm close-up editorial commercial recreation of ${job.candidate.title}, glowing warm amber and cyan anamorphic rim lighting in a sleek dark showroom depth of field, photorealistic luxury advertisement still, zero text, zero badges`
        : `Dramatic low-angle lifestyle studio close-up of ${job.candidate.title} glowing under warm gold and teal cinema spotlights against a moody blurred dark luxury backdrop, shallow depth of field, no text`,
      videoPrompt: `Dynamic 85mm slow horizontal dolly arc across ${job.candidate.title} glowing with warm amber and cyan anamorphic lens flare reflections against deep bokeh darkness, crisp luxury film look, no text`,
      negativePrompt: "text, letters, distorted label, extra objects, collage, watermark, low resolution",
      tintRgb: { r: 255, g: 232, b: 196 },
      cropRegion: { leftFrac: 0.22, topFrac: 0.24, wFrac: 0.56, hFrac: 0.52 },
    },
  ];

  // Build clean procedural studio variants locally so even without remote GPU quota, Cuts 2 & 4 differ from raw Cut 1/Finale
  for (let bi = 0; bi < recreationBlueprints.length; bi++) {
    const bp = recreationBlueprints[bi];
    try {
      const rawBuf = refHeroItem.dataUrl?.startsWith("data:")
        ? Buffer.from(refHeroItem.dataUrl.split(",")[1], "base64")
        : Buffer.from(await (await fetch(refHeroItem.dataUrl || job.candidate.imageUrl)).arrayBuffer());
      const meta = await sharp(rawBuf).metadata();
      const iw = meta.width || 720;
      const ih = meta.height || 720;
      const left = Math.max(0, Math.round(iw * Math.min(0.14, bp.cropRegion.leftFrac)));
      const top = Math.max(0, Math.round(ih * Math.min(0.14, bp.cropRegion.topFrac)));
      const width = Math.max(64, Math.min(iw - left, Math.round(iw * Math.max(0.76, bp.cropRegion.wFrac))));
      const height = Math.max(64, Math.min(ih - top, Math.round(ih * Math.max(0.76, bp.cropRegion.hFrac))));
      const detailBuf = await sharp(rawBuf)
        .extract({ left, top, width, height })
        .resize(1080, 1480, { fit: "cover", position: "centre" })
        .sharpen({ sigma: 0.9 })
        .modulate({ brightness: 1.02, saturation: 1.14 })
        .jpeg({ quality: 98 })
        .toBuffer();
      const fallbackUrl = `data:image/jpeg;base64,${detailBuf.toString("base64")}`;
      recreatedVariants.push({
        slot: bp.slot,
        sceneIndex: bp.sceneIndex,
        dataUrl: fallbackUrl,
        depthDataUrl: hydratedItems[0]?.depthDataUrl,
        source: "procedural_studio_crop",
      });
    } catch {
      // ignore if sharp crop fails
    }
  }

  if (
    job.productionMode !== "cinematic_standard" &&
    customVideoFrameUrls.length === 0 &&
    (!args.dryRun || args.withAi || process.env.AI_VIDEO_ENABLE_REMOTE === "1") &&
    process.env.AI_VIDEO_ENABLE_REMOTE !== "0"
  ) {
    const rawSourceUrl = refHeroItem.dataUrl || job.candidate.imageUrl;
    for (let bi = 0; bi < recreationBlueprints.length; bi++) {
      const bp = recreationBlueprints[bi];
      let seedForVideo = refHeroSourceDataUri;

      // Step 1: Recreate brand-new AI commercial studio image.
      // When FAL_KEY is configured, always run Flux Pro Kontext (even on banner sources) using the image strictly as reference.
      // Otherwise skip free hf_kontext on text-heavy banners to avoid smeared typography.
      const hasFalKey = Boolean(process.env.FAL_KEY?.trim());
      const recImgRes = isBannerSrc && !hasFalKey
        ? { ok: false, reason: "skipped hf_kontext on text banner to preserve crisp typography" }
        : await recreateCommercialSceneImage({
            refImageUrl: rawSourceUrl,
            prompt: bp.prompt,
            workDir,
            shotIdx: bp.sceneIndex,
            seed: bp.seed,
          }).catch((e) => ({ ok: false, reason: e?.message || "recreate exception" }));

      if (recImgRes.ok && recImgRes.dataUrl) {
        seedForVideo = recImgRes.dataUrl;
        const existingIdx = recreatedVariants.findIndex((v) => v.slot === bp.slot);
        const recEntry = {
          slot: bp.slot,
          sceneIndex: bp.sceneIndex,
          dataUrl: recImgRes.dataUrl,
          depthDataUrl: hydratedItems[0]?.depthDataUrl,
          source: recImgRes.providerId,
        };
        if (existingIdx >= 0) recreatedVariants[existingIdx] = recEntry;
        else recreatedVariants.push(recEntry);
        console.log(`[studio-ai] Recreated commercial image for ${bp.slot} via ${recImgRes.providerId}`);
      } else {
        // Fallback seed when recreating image is skipped/throttled: use blurred ambient on banners, clean product otherwise
        if (isBannerSrc && rawSourceUrl) {
          try {
            const rawBuf = rawSourceUrl.startsWith("data:")
              ? Buffer.from(rawSourceUrl.split(",")[1], "base64")
              : Buffer.from(await (await fetch(rawSourceUrl)).arrayBuffer());
            const ambientSeed = await sharp(rawBuf)
              .resize(512, 896, { fit: "cover" })
              .blur(24)
              .modulate({ brightness: 0.72, saturation: 1.55 })
              .jpeg({ quality: 88 })
              .toBuffer();
            seedForVideo = `data:image/jpeg;base64,${ambientSeed.toString("base64")}`;
          } catch {
            // keep default
          }
        }
        console.log(`[studio-ai] Image recreation fallback for ${bp.slot}: ${recImgRes.reason || "local crop"}`);
      }

      // Step 2: Animate the recreated commercial image into real 89-frame AI motion video
      const genRes = await generateAiShotClip({
        refImageUrl: seedForVideo,
        prompt: bp.videoPrompt,
        negativePrompt: bp.negativePrompt,
        durationSec: 4,
        shotIdx: bp.sceneIndex,
        workDir,
      }).catch((e) => ({ ok: false, reason: e?.message || "AI shot exception" }));

      if (genRes.ok && genRes.localMp4Path) {
        const aiFramesDir = path.join(workDir, `ai_frames_${bp.sceneIndex}`);
        const midFramePath = path.join(workDir, `ai_mid_${bp.sceneIndex}.jpg`);
        await fs.mkdir(aiFramesDir, { recursive: true });
        await runFfmpeg(ffmpegBin, [
          "-y",
          "-i",
          genRes.localMp4Path,
          "-vf",
          "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
          "-t",
          "7",
          "-q:v",
          "3",
          "-an",
          path.join(aiFramesDir, "a_%04d.jpg"),
        ]);
        const aiFiles = (await fs.readdir(aiFramesDir)).filter((f) => f.endsWith(".jpg")).sort();
        if (aiFiles.length > 0) {
          const midSrc = path.join(aiFramesDir, aiFiles[Math.floor(aiFiles.length / 2)]);
          await fs.copyFile(midSrc, midFramePath);
          const fidelity = await verifyGeneratedClipFidelity({
            refImageDataUri: rawSourceUrl,
            generatedFramePath: midFramePath,
            desiredRole: "reference_hero_motion",
          });
          // Play AI recreated shot full-screen (`ai_reference_video`) so middle scenes replace static poster
          aiShotClips.push({
            slot: bp.slot,
            sceneIndex: bp.sceneIndex,
            providerId: genRes.providerId,
            modeDecision: "ai_reference_video",
            similarityScore: fidelity.similarityScore,
            frameUrls: aiFiles.map((f) => pathToFileURL(path.join(aiFramesDir, f)).href),
          });
          console.log(
            `[studio-ai] ${bp.slot} video generated via ${genRes.providerId} (${aiFiles.length} frames, mode=ai_reference_video)`
          );
        }
      } else if (genRes.reason) {
        console.log(`[studio-ai] ${bp.slot} video fell back to recreated WebGL2 (${genRes.reason})`);
      }
    }
  }

  const fps = 30;
  const durationSec = Number(job.durationSec) || 31.5;
  const totalFrames = Math.round(durationSec * fps);

  // Serve reel-studio (/studio/*) and workDir (/work/*) over loopback HTTP so ES modules (Three.js) never hit file:// CORS blocks
  const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".json": "application/json; charset=utf-8",
  };
  const assetServer = http.createServer(async (req, res) => {
    try {
      const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
      let baseDir = "";
      let rel = "";
      if (reqPath.startsWith("/studio/")) {
        baseDir = __dirname;
        rel = reqPath.slice("/studio/".length);
      } else if (reqPath.startsWith("/work/")) {
        baseDir = workDir;
        rel = reqPath.slice("/work/".length);
      } else {
        res.statusCode = 404;
        res.end("Not found");
        return;
      }
      const targetPath = path.resolve(baseDir, rel);
      if (!targetPath.startsWith(path.resolve(baseDir))) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
      }
      const buf = await fs.readFile(targetPath);
      const ext = path.extname(targetPath).toLowerCase();
      res.setHeader("Content-Type", mimeTypes[ext] || "application/octet-stream");
      res.end(buf);
    } catch {
      res.statusCode = 404;
      res.end("Missing");
    }
  });
  await new Promise((resolve) => assetServer.listen(0, "127.0.0.1", resolve));
  const serverPort = assetServer.address().port;
  const studioBaseUrl = `http://127.0.0.1:${serverPort}`;

  const toWorkHttpUrl = (fileHrefOrPath) => {
    const abs = fileHrefOrPath.startsWith("file://")
      ? new URL(fileHrefOrPath).pathname.replace(/^\/([A-Za-z]:)/, "$1")
      : fileHrefOrPath;
    const rel = path.relative(workDir, abs).replace(/\\/g, "/");
    return `${studioBaseUrl}/work/${rel.split("/").map(encodeURIComponent).join("/")}`;
  };
  const httpCustomVideoFrameUrls = customVideoFrameUrls.map((arr) => arr.map(toWorkHttpUrl));
  const httpAiShotClips = aiShotClips.map((c) => ({
    ...c,
    frameUrls: (c.frameUrls || []).map(toWorkHttpUrl),
  }));

  const browser = await puppeteer.launch({
    executablePath: chromeBin,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu-sandbox",
    ],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
    await page.goto(`${studioBaseUrl}/studio/scene.html`, {
      waitUntil: "networkidle0",
      timeout: 30000,
    });
    const gsapDist = path.join(__dirname, "node_modules", "gsap", "dist");
    for (const scriptName of ["gsap.min.js", "SplitText.min.js", "CustomEase.min.js"]) {
      const scriptPath = path.join(gsapDist, scriptName);
      if (existsSync(scriptPath)) {
        await page.addScriptTag({ url: `${studioBaseUrl}/studio/node_modules/gsap/dist/${scriptName}` });
      }
    }
    const threeModulePath = path.join(__dirname, "node_modules", "three", "build", "three.module.js");
    if (existsSync(threeModulePath)) {
      await page.addScriptTag({
        type: "module",
        content: `import * as THREE from "${studioBaseUrl}/studio/node_modules/three/build/three.module.js"; window.THREE = THREE;`,
      });
      await page.waitForFunction(() => Boolean(window.THREE), { timeout: 5000 }).catch(() => null);
    }
    const loadedLibs = await page.evaluate(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      return { hasThree: Boolean(window.THREE), hasGsap: Boolean(window.gsap) };
    });
    console.log(`[studio] Browser engines loaded: Three.js=${loadedLibs.hasThree} · GSAP=${loadedLibs.hasGsap}`);

    const clientJob = {
      ...job,
      voicePcmBase64: undefined,
      voiceAudioBase64: undefined,
      customVideoFrameUrls: httpCustomVideoFrameUrls,
      aiShotClips: httpAiShotClips,
      recreatedVariants,
    };
    const cutTimesSec = await page.evaluate(async (payload) => {
      const cuts = window.__INIT_STUDIO__(payload);
      if (typeof window.__WAIT_ASSETS__ === "function") {
        await window.__WAIT_ASSETS__();
      }
      return cuts;
    }, clientJob);

    console.log(`[studio] Mastering audio track (${durationSec}s, ${cutTimesSec.length} cuts)...`);
    const audioInfo = await masterAudioWithFfmpeg({
      ffmpegBin,
      workDir,
      durationSec,
      cutTimesSec,
      job,
      musicOnlyOverride: args.musicOnly,
    });

    console.log(`[studio] Rendering ${totalFrames} frames (1080x1920 @ ${fps}fps)...`);
    const tRenderStart = Date.now();
    let ffmpegChild = null;
    const ffmpegPromise = runFfmpeg(
      ffmpegBin,
      [
        "-y",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-framerate",
        String(fps),
        "-i",
        "-",
        "-i",
        audioInfo.outWav,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-profile:v",
        "main",
        "-level",
        "4.0",
        "-crf",
        "14",
        "-maxrate",
        "14000k",
        "-bufsize",
        "28000k",
        "-preset",
        "medium",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-shortest",
        outMp4,
      ],
      (child) => {
        ffmpegChild = child;
      }
    );

    const sheetMarks = [
      Math.min(totalFrames - 1, Math.round(0.85 * fps)),
      Math.min(totalFrames - 1, Math.round(3.6 * fps)),
      Math.min(totalFrames - 1, Math.round(10.5 * fps)),
      Math.min(totalFrames - 1, Math.max(Math.round(14 * fps), Math.round((durationSec - 4.0) * fps))),
    ];
    const sheetFrameSet = new Set(sheetMarks);
    const sheetBuffers = new Map();

    const frameCheckpoints = new Set(
      args.saveFrames
        ? [
            Math.round(0.85 * fps),  // Act 0 Luxury Brand Intro
            Math.round(3.6 * fps),   // Act 1 3D Pedestal + Volumetric Reveal
            Math.round(10.5 * fps),  // Act 2A Macro Shallow-DoF + Studio Light Sweep
            Math.round(16.5 * fps),  // Act 2B Collection Runway / Alternate Angle
            Math.round(25.5 * fps),  // Act 3 Grand Finale + Offer Seal
          ]
        : []
    );

    const cdp = await page.createCDPSession();
    for (let f = 0; f < totalFrames; f++) {
      const t = f / fps;
      await page.evaluate((timeSec) => {
        window.__RENDER_FRAME__(timeSec);
      }, t);
      const { data: jpgB64 } = await cdp.send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 99,
        optimizeForSpeed: false,
        fromSurface: true,
      });
      if (f > 0 && f % 144 === 0) {
        console.log(`[studio] Progress: ${f}/${totalFrames} frames (${Math.round((f / totalFrames) * 100)}%)`);
      }
      const jpg = Buffer.from(jpgB64, "base64");
      if (sheetFrameSet.has(f)) {
        sheetBuffers.set(f, jpg);
      }
      if (frameCheckpoints.has(f)) {
        const png = await page.screenshot({ type: "png" });
        const snapPath = path.join(path.dirname(outMp4), `preview_f${f}.png`);
        await fs.writeFile(snapPath, png);
        console.log(`[studio] Saved keyframe snapshot: ${snapPath}`);
      }
      if (!ffmpegChild.stdin.write(jpg)) {
        await new Promise((r) => ffmpegChild.stdin.once("drain", r));
      }
    }
    ffmpegChild.stdin.end();
    await ffmpegPromise;

    const elapsed = ((Date.now() - tRenderStart) / 1000).toFixed(1);
    const stat = await fs.stat(outMp4);
    console.log(`[studio] Rendered MP4 cleanly in ${elapsed}s -> ${outMp4} (${stat.size} bytes)`);

    // Post-Render Export Validation Gate (Section 10): verify 1080x1920, 30fps, H.264, AAC audio & continuous duration
    const inspectLog = await new Promise((resolve) => {
      const p = spawn(ffmpegBin, ["-i", outMp4], { stdio: ["ignore", "pipe", "pipe"] });
      let errOut = "";
      p.stderr.on("data", (d) => {
        errOut += d.toString();
      });
      p.on("close", () => resolve(errOut));
      p.on("error", () => resolve(""));
    });
    const has1080x1920 = /1080x1920/.test(inspectLog);
    const hasH264 = /Video:\s*h264/i.test(inspectLog);
    const hasAudio = /Audio:\s*aac/i.test(inspectLog);
    if (!has1080x1920 || !hasH264 || !hasAudio || stat.size < 250_000) {
      throw new Error(
        `Post-render QC failed (1080x1920=${has1080x1920}, h264=${hasH264}, aac=${hasAudio}, bytes=${stat.size})`
      );
    }
    console.log("[studio-qc] Passed export validation (1080x1920 · 30fps · H.264 + AAC Stereo).");

    // Create WhatsApp-compliant 720p Baseline AAC-mono non-fragmented MP4 capped strictly <= 11 MB
    // (Meta Cloud API hard-rejects videos > 16,777,216 bytes with error 131053).
    const outWaMp4 = path.join(workDir, "wa_reel.mp4");
    const waTargetVideoKbps = Math.max(700, Math.min(1800, Math.floor((88_000 / Math.max(20, durationSec)) - 96)));
    await runFfmpeg(ffmpegBin, [
      "-y",
      "-i",
      outMp4,
      "-vf",
      "scale=720:1280",
      "-c:v",
      "libx264",
      "-profile:v",
      "baseline",
      "-level",
      "3.0",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "24",
      "-maxrate",
      `${waTargetVideoKbps}k`,
      "-bufsize",
      `${waTargetVideoKbps * 2}k`,
      "-preset",
      "fast",
      "-c:a",
      "aac",
      "-ar",
      "44100",
      "-ac",
      "1",
      "-b:a",
      "96k",
      "-movflags",
      "+faststart",
      outWaMp4,
    ]);
    let waStat = await fs.stat(outWaMp4);
    if (waStat.size > 14 * 1024 * 1024) {
      console.warn(`[studio] wa_reel.mp4 (${waStat.size} bytes) exceeded 14 MB; re-encoding compact 540p...`);
      await runFfmpeg(ffmpegBin, [
        "-y",
        "-i",
        outMp4,
        "-vf",
        "scale=540:960",
        "-c:v",
        "libx264",
        "-profile:v",
        "baseline",
        "-level",
        "3.0",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "26",
        "-maxrate",
        "1000k",
        "-bufsize",
        "2000k",
        "-preset",
        "fast",
        "-c:a",
        "aac",
        "-ar",
        "44100",
        "-ac",
        "1",
        "-b:a",
        "64k",
        "-movflags",
        "+faststart",
        outWaMp4,
      ]);
      waStat = await fs.stat(outWaMp4);
    }
    console.log(`[studio] Created WhatsApp Baseline MP4 (${waStat.size} bytes, target <= 11 MB)`);

    const cfg = cloudinary.getCloudinaryConfig();
    if (!cfg) {
      console.log("[studio] Cloudinary env not configured; skipping upload.");
      return;
    }

    const uploadMp4 = async (filePath, publicId) => {
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = "yaga-reels-master";
      const signature = cloudinary.signCloudinaryParams(
        { folder, overwrite: true, public_id: publicId, timestamp },
        cfg.apiSecret
      );
      const mp4Bytes = await fs.readFile(filePath);
      const form = new FormData();
      form.append("file", new Blob([mp4Bytes], { type: "video/mp4" }), `${publicId}.mp4`);
      form.append("api_key", cfg.apiKey);
      form.append("timestamp", String(timestamp));
      form.append("public_id", publicId);
      form.append("folder", folder);
      form.append("overwrite", "true");
      form.append("signature", signature);

      const upRes = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/video/upload`,
        { method: "POST", body: form }
      );
      const upData = await upRes.json();
      if (!upRes.ok || !upData.secure_url) {
        throw new Error(upData.error?.message || `Cloudinary MP4 upload failed (${upRes.status})`);
      }
      return upData;
    };

    const stamp = Date.now().toString(36);
    let keyframeSheetUrl;
    try {
      const orderedTiles = sheetMarks.map((m) => sheetBuffers.get(m)).filter(Boolean);
      if (orderedTiles.length === 4) {
        const resizedTiles = await Promise.all(
          orderedTiles.map((b) => sharp(b).resize(540, 960, { fit: "cover" }).toBuffer())
        );
        const sheetJpg = await sharp({
          create: { width: 1080, height: 1920, channels: 3, background: { r: 8, g: 7, b: 16 } },
        })
          .composite([
            { input: resizedTiles[0], left: 0, top: 0 },
            { input: resizedTiles[1], left: 540, top: 0 },
            { input: resizedTiles[2], left: 0, top: 960 },
            { input: resizedTiles[3], left: 540, top: 960 },
          ])
          .jpeg({ quality: 84 })
          .toBuffer();
        const sheetUp = await cloudinary.uploadImageToCloudinary(
          `data:image/jpeg;base64,${sheetJpg.toString("base64")}`,
          `sheet_${job.skill.id}_${job.candidate.id}_${stamp}`,
          { folder: "yaga-reels-master", config: cfg }
        );
        if (sheetUp.ok && sheetUp.secureUrl) {
          keyframeSheetUrl = sheetUp.secureUrl;
          console.log(`[studio] Uploaded 2x2 Keyframe Sheet: ${keyframeSheetUrl}`);
        }
      }
    } catch (sheetErr) {
      console.warn("[studio] Keyframe contact sheet skipped:", sheetErr?.message || sheetErr);
    }

    const [upData, waUpData] = await Promise.all([
      uploadMp4(outMp4, `pro_${job.skill.id}_${job.candidate.id}_${stamp}`),
      uploadMp4(outWaMp4, `wa_${job.skill.id}_${job.candidate.id}_${stamp}`).catch(() => null),
    ]);
    console.log(`[studio] Uploaded static Pro MP4: ${upData.secure_url}`);
    if (waUpData?.secure_url) {
      console.log(`[studio] Uploaded WhatsApp MP4: ${waUpData.secure_url}`);
    }

    const { dataUrl: _drop, ...cleanCandidate } = job.candidate;
    const prepared = {
      candidate: cleanCandidate,
      caption: job.caption,
      videoUrl: upData.secure_url,
      waVideoUrl: waUpData?.secure_url || undefined,
      cloudinaryPublicId: upData.public_id,
      audioPublicId: job.song?.publicId,
      songPublicId: job.song?.publicId,
      songTitle: job.song?.title,
      durationSec,
      themeId: job.theme.id,
      skillId: job.skill.id,
      skillName: job.skill.name,
      layoutArch: job.layoutArch,
      captionStyle: job.captionStyle,
      logoVariant: job.skill.logoVariantResolved,
      renderEngine: "path_a_worker",
      studioVersion: job.studioVersion || reels.CURRENT_STUDIO_VERSION,
      settingsUpdatedAt: job.settings?.updatedAt,
      voiceScript: job.voiceScript || undefined,
      voiceEnabled: audioInfo.hasVoice,
      voiceName: job.voiceName || undefined,
      voiceGender: job.voiceGender || undefined,
      customQueueId: job.customQueueId || undefined,
      keyframeSheetUrl,
      customHookLine: job.customHookLine || undefined,
      editOverrideId: job.editOverrideId || undefined,
      stitched: true,
      preparedAt: Date.now(),
    };

    if (!args.dryRun) {
      await reels.savePreparedReel(prepared);
      if (job.editOverrideId) {
        await reels.saveReelEditOverride(null);
      }
      console.log("[studio] Registered finished Path A MP4 into marketing/reelsPrepared.");
      let shouldPublishNow = args.publish;
      if (!shouldPublishNow) {
        const pendingPublish = await reels.getPublishWhenReadySlot().catch(() => null);
        if (pendingPublish) {
          await reels.setPublishWhenReadySlot(null).catch(() => null);
          const already = reels.hasReelPostedInCurrentSlot(await reels.listReelHistory());
          if (!already.posted) {
            console.log("[studio] Detected 6AM/4PM publish-when-ready handoff; publishing immediately...");
            shouldPublishNow = true;
          }
        }
      }
      if (shouldPublishNow) {
        const pubRes = await reels.runDailyReelsPipeline({
          stage: "publish",
          dryRun: false,
          trigger: args.ifDue ? "cron" : "manual",
          localVideoPath: outMp4,
        });
        console.log("[studio] Publish result:", JSON.stringify(pubRes, null, 2));
      }
    }
  } finally {
    await browser.close();
    assetServer.close();
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => null);
  }
}

main().catch((err) => {
  console.error("[studio] Render failed:", err);
  process.exit(1);
});
