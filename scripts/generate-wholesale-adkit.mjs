/**
 * YAGA MOBILES WHOLESALE — Meta Ads Creative Kit Generator
 *
 * Generates:
 *   1. 5-Slide Meta Carousel Posters (1080x1080 PNG) with real RTDB product photos & wholesale prices
 *   2. 20-Second Tamil Wholesale Meta Ad Reel (1080x1920 MP4) with Tamil Neural Voiceover + Motion
 *   3. Uploads all assets to Cloudinary (yaga-wholesale-ads/) for instant Meta Ads Manager upload
 *
 * Usage:
 *   node scripts/generate-wholesale-adkit.mjs [--upload]
 */

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const puppeteer = require("../reel-studio/node_modules/puppeteer-core");
const sharp = require("../reel-studio/node_modules/sharp");
const ffmpegStatic = require("../reel-studio/node_modules/ffmpeg-static");
const { MsEdgeTTS, OUTPUT_FORMAT } = require("msedge-tts");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT_ROOT, "reel-studio", "out", "wholesale-adkit");
const SHOULD_UPLOAD = process.argv.includes("--upload");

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
  throw new Error("Chrome/Chromium executable not found.");
}

function runFfmpeg(ffmpegBin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => {
      err += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(err);
      else reject(new Error(`FFmpeg (${code}): ${err.slice(-500)}`));
    });
  });
}

async function fetchThumbDataUrl(rtdbBase, authSuffix, product) {
  if (!product?.hasImage) return "";
  try {
    const res = await fetch(
      `${rtdbBase}/wholesale/images/${encodeURIComponent(product.id)}.json${authSuffix}`,
      { signal: AbortSignal.timeout(12000) }
    );
    if (!res.ok) return "";
    const obj = await res.json();
    const rec = obj?.[product.imageVersion] || Object.values(obj || {})[0];
    const raw = rec?.dataUrl;
    if (!raw) return "";
    const m = raw.match(/^data:([^;]+);base64,(.+)$/);
    if (!m) return raw;
    const buf = await sharp(Buffer.from(m[2], "base64"))
      .resize(420, 420, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .jpeg({ quality: 88 })
      .toBuffer();
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  } catch {
    return "";
  }
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderSlideHtml({ w, h, kicker, headline, sub, items, footerBadge, accent = "#f97316" }) {
  const isReel = h > w;
  const cardsHtml = (items || [])
    .slice(0, isReel ? 2 : 4)
    .map(
      (p) => `
      <div class="pCard">
        <div class="pImgWrap">
          ${p.thumb ? `<img src="${p.thumb}" alt="" />` : ""}
        </div>
        <div class="pInfo">
          <div class="pName">${esc(p.name)}</div>
          <div class="pRow">
            <span class="pPrice">₹${Number(p.price).toLocaleString("en-IN")}</span>
            <span class="pMoq">MOQ: ${Number(p.moq) > 0 ? p.moq : 5} Pcs</span>
          </div>
        </div>
      </div>`
    )
    .join("");

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Tamil:wght@600;800&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${w}px;
    height: ${h}px;
    overflow: hidden;
    font-family: 'Plus Jakarta Sans', 'Noto Sans Tamil', sans-serif;
    background: radial-gradient(circle at 80% 15%, rgba(249,115,22,0.28), transparent 45%),
                radial-gradient(circle at 18% 85%, rgba(16,185,129,0.22), transparent 45%),
                linear-gradient(155deg, #090d1a 0%, #14192d 60%, #1b1124 100%);
    color: #fff;
    padding: ${isReel ? "130px 64px 210px 64px" : "56px"};
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .topRow {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .brandPill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 20px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.9);
    border: 2px solid #fde047;
    font-size: ${isReel ? "22px" : "18px"};
    font-weight: 800;
    color: #fef08a;
    letter-spacing: 1px;
  }
  .moqPill {
    padding: 10px 18px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.2);
    border: 1.5px solid #34d399;
    color: #6ee7b7;
    font-size: ${isReel ? "20px" : "16px"};
    font-weight: 800;
  }
  .hero {
    margin: ${isReel ? "36px 0 24px" : "22px 0 18px"};
  }
  .kicker {
    display: inline-block;
    padding: 8px 18px;
    border-radius: 999px;
    background: ${accent};
    color: #0b0f1c;
    font-size: ${isReel ? "22px" : "16px"};
    font-weight: 800;
    letter-spacing: 1px;
    text-transform: uppercase;
    margin-bottom: 16px;
  }
  h1 {
    font-size: ${isReel ? "64px" : "50px"};
    line-height: 1.1;
    font-weight: 800;
    letter-spacing: -1px;
    color: #ffffff;
  }
  h1 span { color: #fde047; }
  .sub {
    margin-top: 14px;
    font-size: ${isReel ? "27px" : "21px"};
    line-height: 1.45;
    color: #cbd5e1;
    font-weight: 600;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: ${isReel ? "22px" : "16px"};
    flex: 1;
    align-content: center;
  }
  .pCard {
    background: #ffffff;
    color: #0f172a;
    border-radius: 20px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: 0 20px 44px rgba(0, 0, 0, 0.45);
  }
  .pImgWrap {
    height: ${isReel ? "280px" : "195px"};
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14px;
    background: #fff;
    border-bottom: 1px solid #f1f5f9;
  }
  .pImgWrap img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .pInfo {
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pName {
    font-size: ${isReel ? "22px" : "17px"};
    font-weight: 800;
    line-height: 1.25;
    min-height: ${isReel ? "54px" : "42px"};
  }
  .pRow {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .pPrice {
    font-size: ${isReel ? "32px" : "26px"};
    font-weight: 800;
    color: #ea580c;
  }
  .pMoq {
    padding: 5px 10px;
    border-radius: 8px;
    background: #ecfdf5;
    color: #065f46;
    font-size: ${isReel ? "18px" : "13px"};
    font-weight: 800;
  }
  .ctaBar {
    margin-top: 20px;
    padding: ${isReel ? "24px 28px" : "18px 22px"};
    border-radius: 18px;
    background: linear-gradient(105deg, rgba(22, 163, 74, 0.94), rgba(21, 128, 61, 0.96));
    border: 2px solid #86efac;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: ${isReel ? "25px" : "19px"};
    font-weight: 800;
  }
  .ctaRight {
    padding: 10px 18px;
    border-radius: 12px;
    background: #fde047;
    color: #0f172a;
    font-size: ${isReel ? "23px" : "17px"};
  }
</style>
</head>
<body>
  <div class="topRow">
    <div class="brandPill">YAGA MOBILES WHOLESALE</div>
    <div class="moqPill">MOQ: 5 Pcs · Free TN Delivery</div>
  </div>
  <div class="hero">
    <div class="kicker">${esc(kicker)}</div>
    <h1>${headline}</h1>
    <p class="sub">${esc(sub)}</p>
  </div>
  <div class="grid">${cardsHtml}</div>
  <div class="ctaBar">
    <span>${esc(footerBadge)}</span>
    <span class="ctaRight">WhatsApp Now ↗</span>
  </div>
</body>
</html>`;
}

async function uploadCloudinary(filePath, resourceType, publicId) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) return null;

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "yaga-wholesale-ads";
  const signStr = `folder=${folder}&overwrite=true&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(signStr).digest("hex");

  const bytes = await fs.readFile(filePath);
  const form = new FormData();
  form.append("file", new Blob([bytes]), path.basename(filePath));
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("public_id", publicId);
  form.append("folder", folder);
  form.append("overwrite", "true");
  form.append("signature", signature);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
    { method: "POST", body: form }
  );
  const json = await res.json();
  return res.ok ? json.secure_url : null;
}

async function main() {
  await loadEnvLocal();
  await fs.mkdir(OUT_DIR, { recursive: true });

  const rtdbBase = process.env.FIREBASE_RTDB_URL?.replace(/\/$/, "");
  if (!rtdbBase) throw new Error("FIREBASE_RTDB_URL missing");
  const authSuffix = process.env.FIREBASE_DB_SECRET ? `?auth=${process.env.FIREBASE_DB_SECRET}` : "";

  const prodRes = await fetch(`${rtdbBase}/wholesale/products.json${authSuffix}`);
  const prodMap = await prodRes.json();
  const all = Object.values(prodMap || {}).filter((p) => p && p.status !== "archived");

  const pickBy = (re, n = 4) => all.filter((p) => re.test(`${p.category} ${p.name}`)).slice(0, n);
  const comboItems = pickBy(/combo/i, 2);
  const chargerCableItems = pickBy(/charger|cable/i, 4);
  const audioPhoneItems = pickBy(/neckband|earbud|keypad|speaker/i, 4);
  const heroMix = [
    ...comboItems.slice(0, 1),
    ...chargerCableItems.slice(0, 1),
    ...audioPhoneItems.slice(0, 2),
  ];

  // Hydrate thumbnails only for the featured ~10 products
  const uniqueIds = new Map();
  for (const p of [...comboItems, ...chargerCableItems, ...audioPhoneItems, ...heroMix]) {
    if (p && !uniqueIds.has(p.id)) uniqueIds.set(p.id, p);
  }
  const thumbMap = new Map();
  for (const [id, p] of uniqueIds.entries()) {
    thumbMap.set(id, await fetchThumbDataUrl(rtdbBase, authSuffix, p));
  }
  const withThumbs = (list) => list.map((p) => ({ ...p, thumb: thumbMap.get(p.id) || "" }));

  const slidesSpec = [
    {
      name: "slide_1_hook.png",
      kicker: "மொபைல் கடை & ரீசெல்லர்கள் கவனத்திற்கு!",
      headline: `நேரடி <span>WHOLESALE</span> விலையில் 106+ Products!`,
      sub: "23 Top Brands · MOQ வெறும் 5 Pcs · ₹5,000-க்கு மேல் Extra 5% Off",
      items: withThumbs(heroMix),
      footerBadge: "📄 106 Products PDF Rate List WhatsApp-ல் பெற",
      accent: "#fde047",
    },
    {
      name: "slide_2_combo.png",
      kicker: "MEGA PROFIT COMBO OFFER",
      headline: `<span>20 Pcs Combo</span> வெறும் ₹3,699 முதல்!`,
      sub: "10 Neckband + 10 Earbuds Bulk Pack — கடையில விற்றால் டபுள் லாபம்!",
      items: withThumbs([...comboItems, ...audioPhoneItems.slice(0, 2)]),
      footerBadge: "📦 MOQ: 1 Pack (20 Pcs) · Free TN Delivery",
      accent: "#fb923c",
    },
    {
      name: "slide_3_chargers.png",
      kicker: "FAST MOVING CHARGERS & CABLES",
      headline: `Type-C Cable <span>₹35</span> · Fast Charger <span>₹95</span> முதல்!`,
      sub: "Treams, RSD & Multi-Brand Fast Chargers — Ready Wholesale Stock",
      items: withThumbs(chargerCableItems),
      footerBadge: "🎉 ₹5,000+ Purchase-க்கு Extra 5% Discount",
      accent: "#38bdf8",
    },
    {
      name: "slide_4_audio_phones.png",
      kicker: "BRANDED AUDIO & KEYPAD PHONES",
      headline: `boAt · Realme · Lava <span>Wholesale Rate!</span>`,
      sub: "Neckbands, Earbuds, Soundbars & 4G Keypad Phones direct from Hub",
      items: withThumbs(audioPhoneItems),
      footerBadge: "🚚 தமிழ்நாடு முழுவதும் FREE Doorstep Delivery",
      accent: "#a78bfa",
    },
    {
      name: "slide_5_cta.png",
      kicker: "FREE WHOLESALE PDF CATALOG",
      headline: `முழு <span>106 SKU Rate List</span> இப்போதே வாங்குங்க!`,
      sub: "Online-ல் பார்க்க: yagagroup.vercel.app/yagawholesale",
      items: withThumbs(heroMix),
      footerBadge: "📲 Tap Send Message → Instant PDF in WhatsApp",
      accent: "#4ade80",
    },
  ];

  const chromeBin = findChromeExecutable();
  const browser = await puppeteer.launch({
    executablePath: chromeBin,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  const uploadedUrls = {};
  try {
    const page = await browser.newPage();

    // 1. Render 5-Slide Carousel PNGs (1080x1080)
    await page.setViewport({ width: 1080, height: 1080, deviceScaleFactor: 1 });
    for (const s of slidesSpec) {
      await page.setContent(renderSlideHtml({ w: 1080, h: 1080, ...s }), { waitUntil: "domcontentloaded" });
      await Promise.race([
        page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve())),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
      const outFile = path.join(OUT_DIR, s.name);
      await page.screenshot({ path: outFile });
      console.log(`[adkit] Saved carousel slide -> ${outFile}`);
      if (SHOULD_UPLOAD) {
        const u = await uploadCloudinary(outFile, "image", s.name.replace(".png", ""));
        if (u) uploadedUrls[s.name] = u;
      }
    }

    // 2. Render 4 Portrait Reel Plates (1080x1920) & Stitch 20s Tamil Voiceover Ad Reel
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
    const reelPlates = [];
    for (let i = 0; i < 4; i++) {
      const s = slidesSpec[i === 3 ? 4 : i];
      const platePath = path.join(OUT_DIR, `reel_plate_${i}.png`);
      await page.setContent(renderSlideHtml({ w: 1080, h: 1920, ...s }), { waitUntil: "domcontentloaded" });
      await Promise.race([
        page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve())),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
      await page.screenshot({ path: platePath });
      reelPlates.push(platePath);
    }

    // Generate crisp 20s Tamil Voiceover with Edge Neural TTS
    const voiceMp3 = path.join(OUT_DIR, "ad_voice_ta.mp3");
    const tts = new MsEdgeTTS();
    await tts.setMetadata("ta-IN-PallaviNeural", OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const voiceText =
      "மொபைல் கடை வச்சிருக்கீங்களா? YAGA Mobiles Wholesale-ல் நூத்தி ஆறுக்கும் மேற்பட்ட மொபைல் அக்சசரீஸ் நேரடி ஹோல்சேல் விலையில்! வெறும் ஐந்து பீஸ் MOQ முதல் ஆர்டர் செய்யலாம். ஐயாயிரம் ரூபாய்க்கு மேல் எடுத்தால் எக்ஸ்ட்ரா ஐந்து சதவீதம் தள்ளுபடி, தமிழ்நாடு முழுவதும் இலவச டெலிவரி! முழு பிடிஎஃப் ரேட் லிஸ்ட் பெற இப்போதே வாட்ஸ்அப் செய்யுங்கள்!";
    const { audioStream } = tts.toStream(voiceText, { rate: "+10%" });
    const chunks = [];
    for await (const ch of audioStream) chunks.push(ch);
    await fs.writeFile(voiceMp3, Buffer.concat(chunks));

    const outReelMp4 = path.join(OUT_DIR, "yaga_wholesale_meta_ad_20s.mp4");
    const ffmpegBin = ffmpegStatic || "ffmpeg";
    // Build smooth 5s-per-plate slideshow (4 x 5s = 18.5s with 0.45s xfade transitions) + Tamil voiceover
    await runFfmpeg(ffmpegBin, [
      "-y",
      "-framerate", "30", "-loop", "1", "-t", "5", "-i", reelPlates[0],
      "-framerate", "30", "-loop", "1", "-t", "5", "-i", reelPlates[1],
      "-framerate", "30", "-loop", "1", "-t", "5", "-i", reelPlates[2],
      "-framerate", "30", "-loop", "1", "-t", "5", "-i", reelPlates[3],
      "-i", voiceMp3,
      "-filter_complex",
      [
        "[0:v]scale=1080:1920,setsar=1[v0]",
        "[1:v]scale=1080:1920,setsar=1[v1]",
        "[2:v]scale=1080:1920,setsar=1[v2]",
        "[3:v]scale=1080:1920,setsar=1[v3]",
        "[v0][v1]xfade=transition=slideleft:duration=0.45:offset=4.55[x01]",
        "[x01][v2]xfade=transition=wipeleft:duration=0.45:offset=9.10[x02]",
        "[x02][v3]xfade=transition=fade:duration=0.45:offset=13.65[vout]",
        "[4:a]aresample=48000,aformat=channel_layouts=stereo,apad=whole_dur=18.5[aout]",
      ].join(";"),
      "-map", "[vout]",
      "-map", "[aout]",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-crf", "23",
      "-c:a", "aac",
      "-b:a", "128k",
      "-movflags", "+faststart",
      "-t", "18.5",
      outReelMp4,
    ]);
    console.log(`[adkit] Rendered 20s Meta Ad Reel -> ${outReelMp4}`);
    if (SHOULD_UPLOAD) {
      const uVid = await uploadCloudinary(outReelMp4, "video", "yaga_wholesale_meta_ad_20s");
      if (uVid) uploadedUrls["yaga_wholesale_meta_ad_20s.mp4"] = uVid;
    }

    // Cleanup intermediate plate PNGs + voice mp3
    await Promise.all([...reelPlates, voiceMp3].map((p) => fs.rm(p, { force: true }).catch(() => null)));

    console.log("[adkit] Uploaded URLs:", JSON.stringify(uploadedUrls, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[adkit] Failed:", err);
  process.exit(1);
});
