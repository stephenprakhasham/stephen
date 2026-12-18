import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const ART_DIR = path.join(PROJECT_ROOT, "public", "digital-marketing", "YagaDigiNexus");
const OUT_DIR = path.join(PROJECT_ROOT, "public", "digital-marketing", "ad-kit");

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

async function imgDataUri(fileName) {
  const p = path.join(ART_DIR, fileName);
  const buf = await fs.readFile(p);
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

const SLIDES = [
  {
    file: "slide-1-cover.png",
    bg: "Futuristic Golden Social Media Hub.jpg",
    badge: "YAGA DIGI NEXUS · DIGITAL GROWTH",
    num: "01 / 08",
    title: "Grow Your Business.<br><span class='gold'>10× More Enquiries.</span>",
    tamil: "உங்கள் பிசினஸ் ஆன்லைனில் வளர எல்லா AI & Digital கருவிகளும் ஒரே இடத்தில்!",
    price: "Starting ₹499",
    sub: "AI Reels · WhatsApp API Bot · Websites · Meta Ads",
    cta: "SWIPE TO EXPLORE ALL 8 SERVICES →",
    bullets: [
      "🎬 30s AI Promo Reels & Posters — ₹499",
      "🤖 24/7 Official WhatsApp API Bot (Tamil + EN)",
      "🌐 Business Websites ₹2,999 · Stores ₹14,999+",
    ],
  },
  {
    file: "slide-2-ai-reels.png",
    bg: "Golden Play Button and Film Reel.jpg",
    badge: "SERVICE 01 · AI CINEMA",
    num: "02 / 08",
    title: "AI Reels <span class='gold'>&amp; Posters</span>",
    tamil: "30 விநாடி 3D சினிமா ரீல் + தமிழ் வாய்ஸ்ஓவர் + ஆஃபர் போஸ்டர்",
    price: "₹499 <small>/ reel</small>",
    sub: "Cinema V5 Depth Parallax + Brand Logo Intro",
    cta: "COMMENT 'PRICE' FOR SAMPLE →",
    bullets: [
      "✓ Native Tamil / English AI Voiceover",
      "✓ 9:16 Reels, Shorts & 4:5 Ad Posters",
      "✓ Brand Logo Intro & Instant Offer Pricing",
    ],
  },
  {
    file: "slide-3-auto-post.png",
    bg: "Gilded Camera and Floating Memories.jpg",
    badge: "SERVICE 02 · AUTOMATION",
    num: "03 / 08",
    title: "Daily <span class='gold'>Auto-Posting</span>",
    tamil: "தினமும் 6 AM & 4 PM Instagram, Facebook & WhatsApp-ல் தானாக போஸ்ட்!",
    price: "Custom <small>/ package</small>",
    sub: "Hands-Free Daily Brand Consistency Engine",
    cta: "NEVER MISS A DAILY POST →",
    bullets: [
      "✓ 2× Daily Scheduled Multi-Page Publishing",
      "✓ Instagram Reels + FB Pages + WhatsApp",
      "✓ Auto Catalog Product Rotation (No Repeats)",
    ],
  },
  {
    file: "slide-4-social-packs.png",
    bg: "Futuristic Golden Social Media Hub.jpg",
    badge: "SERVICE 03 · PAGE GROWTH",
    num: "04 / 08",
    title: "Social Media <span class='gold'>Packs</span>",
    tamil: "ரீல்ஸ், போஸ்டர்ஸ் & Instagram, Facebook, YouTube முழு நிர்வாகம்",
    price: "₹2,500 · ₹4,999",
    sub: "Standard & Premium Growth Packs",
    cta: "MOST POPULAR BUSINESS PACK →",
    bullets: [
      "✓ Standard ₹2,500 · Reels & Custom Creatives",
      "✓ Premium ₹4,999 · 5 AI Reels + 5 Posters",
      "✓ Full IG + FB + YouTube Page Management",
    ],
  },
  {
    file: "slide-5-whatsapp-bot.png",
    bg: "Golden Laptop Interface in Neon Space.jpg",
    badge: "SERVICE 04 · OFFICIAL CLOUD API",
    num: "05 / 08",
    title: "WhatsApp <span class='gold'>API Bot</span>",
    tamil: "Official Meta Cloud API + தமிழ் & ஆங்கில AI பதில் + Voice Notes + Orders!",
    price: "Starting ₹4,999",
    sub: "Official Meta WhatsApp Business API Bot",
    cta: "AUTOMATE YOUR WHATSAPP API →",
    bullets: [
      "✓ Official Meta WhatsApp Cloud API Setup",
      "✓ 24/7 Tamil/EN AI Reply, Voice & COD Orders",
      "✓ Hot/Warm/Cold Lead CRM + 8h/24h Follow-Up",
    ],
  },
  {
    file: "slide-6-voice-ads.png",
    bg: "Glowing 3D Finance Dashboard Growth.jpg",
    badge: "SERVICES 05 & 06 · AI CALLS & ADS",
    num: "06 / 08",
    title: "AI Voice Calling <span class='gold'>&amp; Meta Ads</span>",
    tamil: "ஆர்டர் கன்ஃபர்மேஷன் AI கால் + Instagram Ads + Comment-to-DM",
    price: "Custom Quote",
    sub: "Turn Ad Clicks & Comments Into Closed Sales",
    cta: "BOOST YOUR AD ROI →",
    bullets: [
      "✓ AI Voice Calling: Order & Lead Callback",
      "✓ Server-Side Meta CAPI & Dynamic Catalog",
      "✓ IG/FB Comment-to-DM Instant Price Links",
    ],
  },
  {
    file: "slide-7-websites-store.png",
    bg: "Glossy Golden E-Commerce Showcase.jpg",
    badge: "SERVICES 07 & 08 · WEB & COMMERCE",
    num: "07 / 08",
    title: "Websites <span class='gold'>&amp; Online Store</span>",
    tamil: "வேகமான Business Website முதல் முழு E-Commerce + B2B Wholesale வரை",
    price: "₹2,999 – ₹14,999+",
    sub: "Mobile-First, SEO Ready & Admin Control",
    cta: "LAUNCH YOUR OWN WEBSITE →",
    bullets: [
      "✓ Starter Site ₹2,999 · Company Site ₹6,999",
      "✓ Full E-Commerce + Wholesale B2B ₹14,999+",
      "✓ Live Stores, Inventory Admin & UPI / COD",
    ],
  },
  {
    file: "slide-8-cta.png",
    bg: "Futuristic Golden Social Media Hub.jpg",
    badge: "BOOK YOUR FREE DEMO",
    num: "08 / 08",
    title: "Launch With <span class='gold'>YagaDigiNexus</span>",
    tamil: "இன்றே உங்கள் பிசினஸுக்கு இலவச டெமோ & பிளான் பெறுங்கள்!",
    price: "+91 97876 08569",
    sub: "Comment 'NEXUS' or Message on WhatsApp Now",
    cta: "VISIT: YAGAGROUP.VERCEL.APP/DIGITAL-MARKETING",
    bullets: [
      "🔥 AI Reels from ₹499 · Websites from ₹2,999",
      "🤖 WhatsApp API Bot & Daily Auto-Posting",
      "📲 Instant Enquiry: +91 97876 08569",
    ],
  },
];

function renderCardHtml({ width, height, bgUri, data, isPortrait }) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Tamil:wght@600;700;800&family=Plus+Jakarta+Sans:wght@500;700;800&family=Syne:wght@700;800&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px; height: ${height}px; overflow: hidden;
    background: #0a0d1a; color: #faf5eb;
    font-family: 'Plus Jakarta Sans', 'Noto Sans Tamil', sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .frame {
    position: relative; width: 100%; height: 100%; padding: ${isPortrait ? 58 : 50}px;
    display: flex; flex-direction: column; justify-content: space-between;
    background: #090d19;
  }
  .bg-art {
    position: absolute; inset: 0; width: 100%; height: 100%;
    object-fit: cover; opacity: ${isPortrait ? 0.34 : 0.30}; filter: contrast(1.14) saturate(1.15);
  }
  .scrim {
    position: absolute; inset: 0;
    background:
      radial-gradient(circle at 80% 18%, rgba(220,151,80,0.22), transparent 55%),
      linear-gradient(180deg, rgba(9,13,25,0.88) 0%, rgba(9,13,25,0.72) 45%, rgba(9,13,25,0.96) 100%);
  }
  .gold-border {
    position: absolute; inset: 22px; border-radius: 34px;
    border: 1.5px solid rgba(230,179,122,0.34);
    pointer-events: none;
  }
  .top-bar, .mid-body, .bot-bar { position: relative; z-index: 2; }
  .top-bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .brand-pill {
    display: inline-flex; align-items: center; gap: 12px;
    padding: 10px 20px; border-radius: 999px;
    background: rgba(18,22,38,0.88); border: 1px solid rgba(230,179,122,0.45);
    font-size: 19px; font-weight: 800; letter-spacing: 0.08em; color: #f6d59e;
  }
  .num-pill {
    padding: 9px 18px; border-radius: 999px;
    background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.18);
    font-size: 18px; font-weight: 800; color: #e2e8f0; letter-spacing: 0.08em;
  }
  .eyebrow {
    font-size: 20px; font-weight: 800; letter-spacing: 0.16em; color: #e6b37a;
    text-transform: uppercase; margin-bottom: 14px;
  }
  h1 {
    font-family: 'Syne', 'Plus Jakarta Sans', sans-serif;
    font-size: ${isPortrait ? 66 : 62}px; line-height: 1.06; font-weight: 800;
    color: #ffffff; letter-spacing: -0.02em; margin-bottom: 16px;
  }
  .gold {
    background: linear-gradient(95deg, #ffe2ad, #dc9750, #fff0cf);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  .tamil {
    font-size: ${isPortrait ? 25 : 24}px; line-height: 1.45; font-weight: 700;
    color: #e8decb; margin-bottom: 24px;
  }
  .bullets { display: grid; gap: 12px; }
  .bullet {
    padding: 15px 20px; border-radius: 18px;
    background: rgba(20,26,46,0.82); border: 1px solid rgba(250,245,235,0.15);
    font-size: ${isPortrait ? 22 : 21}px; font-weight: 700; color: #faf5eb;
    backdrop-filter: blur(8px);
  }
  .grid4 {
    display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 8px;
  }
  .mini-card {
    padding: 16px 18px; border-radius: 18px;
    background: rgba(20,26,46,0.86); border: 1px solid rgba(230,179,122,0.30);
  }
  .mini-card strong { display: block; font-size: 21px; color: #fff; margin-bottom: 4px; }
  .mini-card span { font-size: 18px; font-weight: 800; color: #e6b37a; }
  .bot-bar { display: flex; flex-direction: column; gap: 14px; }
  .price-row {
    display: flex; align-items: center; justify-content: space-between;
    padding: 18px 26px; border-radius: 22px;
    background: linear-gradient(125deg, rgba(220,151,80,0.22), rgba(20,26,46,0.92));
    border: 1.5px solid rgba(230,179,122,0.55);
  }
  .price-val {
    font-family: 'Syne', 'Plus Jakarta Sans', sans-serif;
    font-size: 36px; font-weight: 800; color: #ffe3ae; white-space: nowrap;
  }
  .price-val.compact { font-size: 30px; letter-spacing: -0.02em; }
  .price-val small { font-size: 18px; color: #e2d8c5; font-weight: 700; }
  .price-sub { font-size: 18px; font-weight: 700; color: #faf5eb; max-width: 48%; text-align: right; }
  .cta-bar {
    text-align: center; padding: 17px 22px; border-radius: 999px;
    background: linear-gradient(110deg, #e6b37a, #dc9750);
    color: #0d1221; font-size: 21px; font-weight: 900; letter-spacing: 0.05em;
  }
</style>
</head>
<body>
<div class="frame">
  <img class="bg-art" src="${bgUri}" alt="" />
  <div class="scrim"></div>
  <div class="gold-border"></div>
  <div class="top-bar">
    <div class="brand-pill">✦ YagaDigiNexus</div>
    <div class="num-pill">${data.num}</div>
  </div>
  <div class="mid-body">
    <div class="eyebrow">${data.badge}</div>
    <h1>${data.title}</h1>
    <div class="tamil">${data.tamil}</div>
    ${
      data.gridCards
        ? `<div class="grid4">${data.gridCards.map((c) => `<div class="mini-card"><strong>${c.t}</strong><span>${c.p}</span></div>`).join("")}</div>`
        : `<div class="bullets">${data.bullets.map((b) => `<div class="bullet">${b}</div>`).join("")}</div>`
    }
  </div>
  <div class="bot-bar">
    <div class="price-row">
      <div class="price-val${String(data.price).length > 14 ? " compact" : ""}">${data.price}</div>
      <div class="price-sub">${data.sub}</div>
    </div>
    <div class="cta-bar">${data.cta}</div>
  </div>
</div>
</body>
</html>`;
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage();

    // 1. Render 8 Carousel Slides (1080x1080)
    await page.setViewport({ width: 1080, height: 1080, deviceScaleFactor: 1 });
    for (const s of SLIDES) {
      const bgUri = await imgDataUri(s.bg);
      const html = renderCardHtml({ width: 1080, height: 1080, bgUri, data: s, isPortrait: false });
      await page.setContent(html, { waitUntil: "domcontentloaded" });
      await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]));
      await new Promise((r) => setTimeout(r, 120));
      const png = await page.screenshot({ type: "png" });
      const opt = await sharp(png).png({ compressionLevel: 9, palette: true, quality: 88 }).toBuffer();
      await fs.writeFile(path.join(OUT_DIR, s.file), opt);
      console.log(`Saved ${s.file} (${(opt.length / 1024).toFixed(1)} KB)`);
    }

    // 2. Render 4:5 Hero Ad Poster (1080x1350)
    await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 });
    const heroData = {
      num: "ALL-IN-ONE",
      badge: "YAGA DIGI NEXUS · INSTAGRAM OFFER",
      title: "All-In-One <span class='gold'>AI &amp; Digital Growth</span>",
      tamil: "ரீல்ஸ் முதல் WhatsApp API Bot & Online Store வரை — உங்க பிசினஸை வளர்க்க 8 சர்வீஸ்!",
      price: "From ₹499",
      sub: "Free Business Demo · +91 97876 08569",
      cta: "💬 DM 'NEXUS' OR WHATSAPP FOR DEMO →",
      gridCards: [
        { t: "🎬 AI Reels & Posters", p: "₹499 / reel" },
        { t: "⚡ Daily Auto-Posting", p: "IG · FB · WA" },
        { t: "📱 Social Media Packs", p: "₹2,500 · ₹4,999" },
        { t: "🤖 WhatsApp API Bot", p: "Official Cloud · ₹4,999+" },
        { t: "📞 AI Voice Calling", p: "Auto Lead Calls" },
        { t: "🎯 Meta Ads & Auto-DM", p: "CAPI + Comment Bot" },
        { t: "🌐 Business Websites", p: "₹2,999 · ₹6,999" },
        { t: "🛒 Online Store & B2B", p: "₹14,999+ Full Setup" },
      ],
    };
    const bgHero = await imgDataUri("Futuristic Golden Social Media Hub.jpg");
    await page.setContent(
      renderCardHtml({ width: 1080, height: 1350, bgUri: bgHero, data: heroData, isPortrait: true }),
      { waitUntil: "domcontentloaded" }
    );
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]));
    await new Promise((r) => setTimeout(r, 120));
    const heroPng = await page.screenshot({ type: "png" });
    const heroOpt = await sharp(heroPng).png({ compressionLevel: 9, palette: true, quality: 88 }).toBuffer();
    await fs.writeFile(path.join(OUT_DIR, "yagadiginexus-hero-poster-4x5.png"), heroOpt);
    console.log(`Saved yagadiginexus-hero-poster-4x5.png (${(heroOpt.length / 1024).toFixed(1)} KB)`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
