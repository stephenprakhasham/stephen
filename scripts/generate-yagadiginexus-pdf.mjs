/**
 * YagaDigiNexus — A-to-Z Sequential Interactive PDF Brochure Generator (English + Tamil)
 *
 * Uses the 8 sequential images in D:\Digital marketing\Yaga Insta\YagaDigiNexus_Cinematic_Carousel
 * and the 9 core capabilities from https://yagagroup.vercel.app/digital-marketing
 * to produce an interactive, click-to-navigate A4 PDF brochure in both English and Tamil.
 *
 * Usage:
 *   node scripts/generate-yagadiginexus-pdf.mjs --lang=en [--upload] [--preview]
 *   node scripts/generate-yagadiginexus-pdf.mjs --lang=ta [--upload] [--preview]
 */

import crypto from "node:crypto";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const puppeteer = require("../reel-studio/node_modules/puppeteer-core");
const sharp = require("../reel-studio/node_modules/sharp");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const CAROUSEL_DIR = "D:\\Digital marketing\\Yaga Insta\\YagaDigiNexus_Cinematic_Carousel";

const argsList = process.argv.slice(2);
const args = new Set(argsList);
const SHOULD_UPLOAD = args.has("--upload");
const SAVE_PREVIEW_PNG = args.has("--preview");
const LANG = argsList.find((a) => a.startsWith("--lang="))?.split("=")[1] === "ta" ? "ta" : "en";
const IS_TAMIL = LANG === "ta";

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

async function loadCarouselImageDataUri(fileName, width = 760) {
  const fullPath = path.join(CAROUSEL_DIR, fileName);
  const buf = await sharp(fullPath)
    .resize(width, null, { fit: "inside" })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getStagesData(imgMap) {
  return [
    {
      id: "stage-1",
      stepNo: "01",
      img: imgMap["01_Price_to_order.jpg"],
      phaseEn: "THE PROBLEM & PROMISE",
      phaseTa: "அடிப்படைத் தேவை & தீர்வு",
      titleEn: "Did the Person Who Asked 'Price?' Actually Order?",
      titleTa: "“Price?” கேட்டவர் உண்மையிலேயே ஆர்டர் போட்டாரா?",
      descEn:
        "Imagine a customer sees your Reel at 2:00 AM and comments 'Price?'. Even when your shop is closed, YagaDigiNexus answers within seconds—guiding them seamlessly from Ad to Paid Order.",
      descTa:
        "உங்கள் Reel பார்த்து ஒரு வாடிக்கையாளர் இரவு 2 மணிக்கு 'Price?' எனக் கேட்டாலும், கடை மூடியிருந்தாலும் AI நொடிகளில் பதில் அளித்து விளம்பரத்திலிருந்து நேரடி ஆர்டராக மாற்ற உதவுகிறது.",
      bulletsEn: [
        "Zero missed midnight or weekend inquiries",
        "Complete Ad-to-Order continuity without manual chasing",
        "Works smoothly in both Tamil & English",
      ],
      bulletsTa: [
        "இரவு நேரத்திலும் விடுமுறை நாட்களிலும் ஒரு விசாரணையும் தவறாது",
        "விளம்பரம் முதல் ஆர்டர் வரை முழுமையான தானியங்கி தொடர்ச்சி",
        "தமிழ் மற்றும் ஆங்கிலம் இரண்டிலும் இயங்கும்",
      ],
      priceEn: "End-to-End Funnel",
      priceTa: "முழுமையான A–Z அமைப்பு",
    },
    {
      id: "stage-2",
      stepNo: "02",
      img: imgMap["02_Targeted_ads.jpg"],
      phaseEn: "STEP 1 · AI REELS & TARGETED META ADS",
      phaseTa: "படி 1 · AI ரீல்ஸ் & META விளம்பரங்கள்",
      titleEn: "Studio AI Video Creatives + High-Intent Meta Ads",
      titleTa: "உயர்தர AI ரீல்ஸ் + சரியான வாடிக்கையாளர்களைச் சேரும் விளம்பரங்கள்",
      descEn:
        "We produce 30s 1080p vertical Reels with Tamil & English voiceovers, run targeted Facebook & Instagram ads to active buyers, and track exact cost-per-inquiry via Meta Pixel & CAPI.",
      descTa:
        "உங்கள் தயாரிப்புக்கு 30 வினாடி 1080p AI Reel மற்றும் தமிழ்/ஆங்கில வாய்ஸ்-ஓவர் உருவாக்கி, வாங்க ஆர்வமுள்ளவர்களுக்கு Facebook & Instagram விளம்பரங்கள் மூலம் காட்டுகிறோம்.",
      bulletsEn: [
        "AI Video & Offer Creative: ₹499 / reel (48-Hr SLA)",
        "Scheduled twice-daily IG, FB & YouTube Shorts auto-publishing",
        "Ad-level ROI & inquiry comparison for smarter ad budgets",
      ],
      bulletsTa: [
        "AI வீடியோ & போஸ்டர்: ₹499 / ரீல் (48 மணி நேரத்தில் தயார்)",
        "IG, FB & YouTube Shorts-ல் தினமும் தானாக பதிவேற்றம்",
        "எந்த Ad-க்கு எத்தனை விசாரணைகள் வந்தன என்ற துல்லியக் கணக்கு",
      ],
      priceEn: "₹499 / Reel · Retainers ₹2,500+",
      priceTa: "₹499 / ரீல் · மாதாந்திரம் ₹2,500+",
    },
    {
      id: "stage-3",
      stepNo: "03",
      img: imgMap["03_Instant_DM.jpg"],
      phaseEn: "STEP 2 · INSTANT COMMENT-TO-DM & SEARCH CAPTURE",
      phaseTa: "படி 2 · உடனடி DM & GOOGLE தேடல் வாடிக்கையாளர்கள்",
      titleEn: "Instant Auto-DM on Comments + Google Ads & SEO",
      titleTa: "கமெண்ட் செய்த நொடியில் DM + Google தேடல் இணைப்பு",
      descEn:
        "The moment someone comments 'Price?' or 'Details', they automatically receive your verified price and direct WhatsApp link in their DM—while Google Ads & Local SEO capture high-intent searchers.",
      descTa:
        "வாடிக்கையாளர் 'Price?' என கமெண்ட் செய்தவுடன் விலையும் WhatsApp லிங்கும் உடனே DM-ல் செல்லும். மேலும் Google Ads & SEO மூலம் தேடி வருபவர்களையும் இணைக்கிறோம்.",
      bulletsEn: [
        "Instant Instagram & Facebook Comment-to-DM automation",
        "Direct Click-to-WhatsApp (CTWA) funnel with 72h free reply window",
        "Google Ads & Local SEO Setup: ₹4,499 one-time setup",
      ],
      bulletsTa: [
        "Instagram & Facebook கமெண்ட்களுக்கு உடனடி Auto-DM",
        "நேரடி Click-to-WhatsApp (72 மணி நேர இலவச பதில் வசதி)",
        "Google Ads & SEO அமைப்பு: ₹4,499 (ஒருமுறை கட்டணம்)",
      ],
      priceEn: "Auto-DM + Google Setup ₹4,499",
      priceTa: "Auto-DM + Google அமைப்பு ₹4,499",
    },
    {
      id: "stage-4",
      stepNo: "04",
      img: imgMap["04_WhatsApp_AI.jpg"],
      phaseEn: "STEP 3 · 24/7 OFFICIAL WHATSAPP CLOUD AI BOT",
      phaseTa: "படி 3 · 24/7 அதிகாரப்பூர்வ WHATSAPP AI பாட்",
      titleEn: "Smart Product Photos, Prices, PDFs & Tamil Voice Notes",
      titleTa: "படங்கள், துல்லிய விலை, PDF & தமிழ் வாய்ஸ் நோட் பதில்",
      descEn:
        "Built on 100% Official Meta WhatsApp Cloud API. Once the buyer messages on WhatsApp, our anti-hallucination AI shares real catalog photos, verified prices, PDFs, and natural Tamil voice notes.",
      descTa:
        "100% அதிகாரப்பூர்வ Meta Cloud API மூலம் இயங்கும் AI பாட் — தயாரிப்புப் படங்கள், உண்மையான விலை, PDF கேட்டலாக் மற்றும் தமிழ் வாய்ஸ் நோட்களை உடனுக்குடன் அனுப்பும்.",
      bulletsEn: [
        "Zero fake prices: strict backend catalog validation",
        "Multilingual replies (Tamil, Tanglish, English & Hindi)",
        "Instant PDF catalog dispatch & human handoff anytime",
      ],
      bulletsTa: [
        "தவறான விலை சொல்லாத Anti-Hallucination பாதுகாப்பு",
        "தமிழ், தங்கிலிஷ், ஆங்கிலம் மற்றும் ஹிந்தியில் பதில்",
        "WhatsApp-லேயே PDF கேட்டலாக் மற்றும் நேரடி ஊழியர் இணைப்பு",
      ],
      priceEn: "Starting ₹4,999",
      priceTa: "ஆரம்பம் ₹4,999",
    },
    {
      id: "stage-5",
      stepNo: "05",
      img: imgMap["05_Tamil_AI_call.jpg"],
      phaseEn: "STEP 4 · AI VOICE CALLING SALES AGENT",
      phaseTa: "படி 4 · தமிழ் & ஆங்கில AI வாய்ஸ் கால் ஏஜென்ட்",
      titleEn: "Automated Tamil & English Voice Calls at Buyer's Preferred Time",
      titleTa: "வாடிக்கையாளர் விரும்பும் நேரத்தில் AI தமிழ் தொலைபேசி அழைப்பு",
      descEn:
        "If a buyer agrees to a callback ('Call me at 6 PM?'), our AI Voice Agent calls them in natural Tamil or English, confirms COD/order details, logs call outcomes, and schedules callbacks.",
      descTa:
        "“மாலை 6 மணிக்கு அழைக்கலாமா?” என வாடிக்கையாளர் சம்மதித்தால், அந்த நேரத்தில் AI தமிழில் பேசி ஆர்டர் மற்றும் COD விவரங்களை உறுதி செய்து பதிவு செய்யும்.",
      bulletsEn: [
        "IST calling window & consent-first compliance guardrails",
        "Handles COD, delivery ETA & price objections live",
        "Full call transcript, status & next-step logging",
      ],
      bulletsTa: [
        "அனுமதி மற்றும் IST நேரக் கட்டுப்பாடுகளுடன் பாதுகாப்பான அழைப்பு",
        "COD, டெலிவரி நேரம் மற்றும் விலை சந்தேகங்களுக்கு உடனடி பதில்",
        "அனைத்து அழைப்பு விவரங்களும் Admin Panel-ல் பதிவாகும்",
      ],
      priceEn: "Custom Scope",
      priceTa: "தேவைக்கேற்ப (Custom Scope)",
    },
    {
      id: "stage-6",
      stepNo: "06",
      img: imgMap["06_Follow_up.jpg"],
      phaseEn: "STEP 5 · SMART 8H / 24H / 72H FOLLOW-UP ENGINE",
      phaseTa: "படி 5 · 8 / 24 / 72 மணி நேர தானியங்கி FOLLOW-UP",
      titleEn: "Automated Reminders That Stop Immediately on Reply or Order",
      titleTa: "பதில் அல்லது ஆர்டர் வரும் வரை தொடர்ந்து நினைவூட்டும் அமைப்பு",
      descEn:
        "No lead is forgotten. Consented prospects receive polite reminders at 8 hours and 24 hours (plus an approved Meta template at 72h if needed). Sequences halt instantly when they reply, buy, or send STOP.",
      descTa:
        "பதில் வராத வாடிக்கையாளர்களுக்கு 8 மற்றும் 24 மணி நேரத்தில் (தேவையெனில் 72 மணி நேரத்தில் Meta Template மூலம்) நினைவூட்டல் அனுப்பும். ஆர்டர் அல்லது STOP வந்தால் உடனே நிற்கும்.",
      bulletsEn: [
        "100% Meta 24h & 72h CTWA Free Entry Point compliant",
        "Auto-pauses on customer reply, order confirmation, or STOP",
        "3-Bucket Bulk Broadcast engine (0–24h / CTWA ₹0 / Paid Template)",
      ],
      bulletsTa: [
        "Meta 24 மணி & 72 மணி நேர விதிமுறைகளுக்கு 100% உட்பட்டது",
        "வாடிக்கையாளர் பதில் அல்லது ஆர்டர் செய்தால் தானாகவே நிற்கும்",
        "குறைந்த செலவில் 3-Bucket Bulk Broadcast வசதி",
      ],
      priceEn: "Included in Automation Suite",
      priceTa: "ஆட்டோமேஷன் தொகுப்பில் அடங்கும்",
    },
    {
      id: "stage-7",
      stepNo: "07",
      img: imgMap["07_Retail_wholesale.jpg"],
      phaseEn: "STEP 6 · UNIFIED D2C RETAIL & B2B WHOLESALE STORE",
      phaseTa: "படி 6 · RETAIL & WHOLESALE ஒருங்கிணைந்த இணையதளம்",
      titleEn: "One Platform for Single Retail Orders & Tiered Bulk Dealers",
      titleTa: "சில்லறை (Retail) & மொத்த (Wholesale) விற்பனை ஒரே இடத்தில்",
      descEn:
        "Serve retail shoppers at single-unit prices and wholesale dealers with MOQ slab pricing, OTP login, GST bills, and downloadable category/brand PDF catalogs—all synced to one live inventory.",
      descTa:
        "சில்லறை வாடிக்கையாளர்களுக்கு சலுகை விலையும், மொத்த வியாபாரிகளுக்கு MOQ மற்றும் பீஸ் எண்ணிக்கைக்கேற்ப விலையும் ஒரே இணையதளத்தில் (PDF கேட்டலாக்குடன்) நிர்வகிக்கலாம்.",
      bulletsEn: [
        "Websites & Starter Store: ₹2,999 – ₹6,999",
        "Enterprise D2C + OTP B2B Wholesale Portal: ₹14,999+",
        "Auto-generated English & Tamil PDF Catalogs with click-to-order",
      ],
      bulletsTa: [
        "இணையதளம் & Starter Store: ₹2,999 – ₹6,999",
        "Enterprise D2C + OTP B2B Wholesale தளம்: ₹14,999+",
        "கிளிக் செய்து ஆர்டர் செய்யும் தமிழ் & ஆங்கில PDF கேட்டலாக்",
      ],
      priceEn: "₹2,999 – ₹14,999+",
      priceTa: "₹2,999 – ₹14,999+",
    },
    {
      id: "stage-8",
      stepNo: "08",
      img: imgMap["08_Owner_report.jpg"],
      phaseEn: "STEP 7 · LIVE OWNER BI REPORTS & ROI CONTROL",
      phaseTa: "படி 7 · உரிமையாளருக்கான நேரடி WHATSAPP BI ரிப்போர்ட்",
      titleEn: "Check Today's Sales, Ad Leads & Stock Straight in WhatsApp",
      titleTa: "இன்றைய விற்பனை, Ad விசாரணைகள் & ஸ்டாக் விவரம் WhatsApp-லேயே",
      descEn:
        "Authorized owners simply message #report, #orders, #leads, or #stock on WhatsApp to receive live revenue summaries, ad campaign attribution, and inventory alerts anytime.",
      descTa:
        "உரிமையாளர் WhatsApp-ல் #report, #orders, #leads அல்லது #stock என அனுப்பினாலே இன்றைய விற்பனை, எந்த விளம்பரத்திலிருந்து எத்தனை ஆர்டர் வந்தன என்ற முழு விவரம் கிடைக்கும்.",
      bulletsEn: [
        "Verified owner-only access with #report / #orders / #leads / #stock",
        "Real-time Meta Pixel + CAPI conversion attribution",
        "Versioned Knowledge Base & learning queue for unanswered queries",
      ],
      bulletsTa: [
        "உரிமையாளர் எண்ணுக்கு மட்டுமே #report / #orders / #leads / #stock",
        "Meta Pixel + CAPI மூலம் துல்லியமான ROI கண்காணிப்பு",
        "புதிய கேள்விகளைக் கற்றுக்கொள்ளும் AI Knowledge Base",
      ],
      priceEn: "Owner Command Center",
      priceTa: "உரிமையாளர் கட்டுப்பாட்டு மையம்",
    },
  ];
}

function getPackagesData() {
  return [
    { no: "01", en: "AI Video & Offer Creative", ta: "AI வீடியோ & போஸ்டர்", price: "₹499 / reel", scopeEn: "30s 1080p Reel + Bilingual VO", scopeTa: "30வி 1080p ரீல் + தமிழ்/ஆங்கில VO" },
    { no: "02", en: "Automated Social Publishing", ta: "தானியங்கி சமூக ஊடக வெளியீடு", price: "Custom Retainer", scopeEn: "2× Daily IG, FB, WA & YT Shorts", scopeTa: "தினமும் 2 முறை IG, FB, WA & YT" },
    { no: "03", en: "Social & YouTube Retainers", ta: "சமூக ஊடக & YouTube தொகுப்பு", price: "₹2,500 · ₹4,999", scopeEn: "Monthly AI Reels + Channel Mgmt", scopeTa: "மாதாந்திர AI ரீல்ஸ் & மேலாண்மை" },
    { no: "04", en: "WhatsApp Cloud API Bot", ta: "அதிகாரப்பூர்வ WhatsApp AI பாட்", price: "Starting ₹4,999", scopeEn: "24/7 Catalog, Tamil Voice & Orders", scopeTa: "24/7 கேட்டலாக், தமிழ் வாய்ஸ் & ஆர்டர்" },
    { no: "05", en: "AI Voice Sales Agents", ta: "AI வாய்ஸ் கால் ஏஜென்ட்", price: "Custom Scope", scopeEn: "Tamil/English Outbound Confirmation", scopeTa: "தமிழ்/ஆங்கில அழைப்பு & COD உறுதி" },
    { no: "06", en: "Meta Ads, CAPI & Auto-DM", ta: "Meta Ads, CAPI & Auto-DM", price: "Custom / Ad Spend", scopeEn: "CTWA, Pixel/CAPI & Comment DM", scopeTa: "CTWA, Pixel/CAPI & கமெண்ட் DM" },
    { no: "07", en: "Google Ads & SEO Setup", ta: "Google Ads & SEO அமைப்பு", price: "₹4,499 / setup", scopeEn: "Search Ads, Maps & Local SEO", scopeTa: "தேடல் விளம்பரம் & Local SEO" },
    { no: "08", en: "Websites & Starter Store", ta: "இணையதளம் & Starter Store", price: "₹2,999 · ₹6,999", scopeEn: "Fast Mobile Site + Cart & WA Order", scopeTa: "வேகமான தளம் + கார்ட் & WA ஆர்டர்" },
    { no: "09", en: "Enterprise D2C & B2B Store", ta: "Enterprise D2C & B2B தளம்", price: "₹14,999+", scopeEn: "Retail + OTP Wholesale + Admin BI", scopeTa: "Retail + OTP Wholesale + Admin BI" },
  ];
}

function buildBrochureHtml({ coverImg, stages, packages, dateStr }) {
  const navRowsHtml = stages
    .map(
      (s) => `
      <a class="navStepCard" href="#${s.id}">
        <div class="navStepNum">${s.stepNo}</div>
        <div class="navStepBody">
          <div class="navStepPhase">${esc(IS_TAMIL ? s.phaseTa : s.phaseEn)}</div>
          <div class="navStepTitle">${esc(IS_TAMIL ? s.titleTa : s.titleEn)}</div>
        </div>
        <div class="navStepArrow">→</div>
      </a>`
    )
    .join("");

  const stagePagesHtml = stages
    .map((s, idx) => {
      const nextStage = stages[idx + 1];
      const nextHref = nextStage ? `#${nextStage.id}` : "#packages-grid";
      const nextLabel = nextStage
        ? `${IS_TAMIL ? "அடுத்த படி" : "Next: Step"} ${nextStage.stepNo} →`
        : `${IS_TAMIL ? "தொகுப்பு & விலைகள்" : "Packages & Pricing"} →`;

      const bullets = (IS_TAMIL ? s.bulletsTa : s.bulletsEn)
        .map((b) => `<li><span class="chk">✓</span><span>${esc(b)}</span></li>`)
        .join("");

      return `
      <section class="stagePage" id="${s.id}">
        <div class="stageTopBar">
          <span class="stageBadge">${IS_TAMIL ? "படி" : "STEP"} ${s.stepNo} / 08 · ${esc(IS_TAMIL ? s.phaseTa : s.phaseEn)}</span>
          <div class="stageNavPills">
            <a href="#index-nav">${IS_TAMIL ? "↑ A–Z அட்டவணை" : "↑ A–Z Roadmap"}</a>
            <a href="${nextHref}">${esc(nextLabel)}</a>
          </div>
        </div>

        <div class="stageSplit">
          <div class="stageImgCard">
            <img src="${s.img}" alt="${esc(IS_TAMIL ? s.titleTa : s.titleEn)}" />
          </div>
          <div class="stageContent">
            <h2>${esc(IS_TAMIL ? s.titleTa : s.titleEn)}</h2>
            <p class="stageDesc">${esc(IS_TAMIL ? s.descTa : s.descEn)}</p>
            <ul class="stageBullets">${bullets}</ul>
            <div class="stagePriceBox">
              <div>
                <small>${IS_TAMIL ? "தொகுப்பு / மதிப்பு" : "CAPABILITY / PRICING"}</small>
                <strong>${esc(IS_TAMIL ? s.priceTa : s.priceEn)}</strong>
              </div>
              <a class="stageWaBtn" href="https://wa.me/919787608569?text=${encodeURIComponent(`Hi YagaDigiNexus, I want details about Step ${s.stepNo}: ${s.titleEn}`)}">${IS_TAMIL ? "விவரம் கேட்க ↗" : "Ask on WhatsApp ↗"}</a>
            </div>
          </div>
        </div>

        <div class="stageContinuityBar">
          <span>${IS_TAMIL ? "தொடர்ச்சி ஓட்டம்:" : "Continuity Flow:"}</span>
          ${stages
            .map(
              (st) =>
                `<a class="flowDot${st.id === s.id ? " active" : ""}" href="#${st.id}">${st.stepNo}</a>`
            )
            .join('<span class="flowSep">›</span>')}
        </div>
      </section>`;
    })
    .join("");

  const packageRowsHtml = packages
    .map(
      (p) => `
      <tr>
        <td style="font-weight:800;color:#d97706">${p.no}</td>
        <td style="font-weight:800;color:#0f172a">${esc(IS_TAMIL ? p.ta : p.en)}</td>
        <td style="color:#334155">${esc(IS_TAMIL ? p.scopeTa : p.scopeEn)}</td>
        <td style="text-align:right;font-weight:800;color:#059669">${esc(p.price)}</td>
      </tr>`
    )
    .join("");

  return `<!doctype html>
<html lang="${IS_TAMIL ? "ta" : "en"}">
<head>
<meta charset="utf-8" />
<title>YagaDigiNexus — A to Z AI Marketing &amp; Sales Automation</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Anek+Tamil:wght@600;700;800&family=Baloo+Thambi+2:wght@700;800&family=Noto+Sans+Tamil:wght@500;700;800&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" rel="stylesheet" />
<style>
  @page {
    size: A4 portrait;
    margin: 13mm 11mm 13mm 11mm;
  }
  @page :first { margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: ${IS_TAMIL ? "'Anek Tamil', 'Noto Sans Tamil', 'Plus Jakarta Sans'" : "'Plus Jakarta Sans', 'Anek Tamil', 'Noto Sans Tamil'"}, system-ui, sans-serif;
    color: #0f172a;
    background: #ffffff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html[lang="ta"] h1, html[lang="ta"] h2 {
    font-family: 'Baloo Thambi 2', 'Anek Tamil', 'Noto Sans Tamil', sans-serif;
    line-height: 1.18;
  }

  /* Cover Page */
  .coverPage {
    width: 210mm;
    height: 297mm;
    background: radial-gradient(circle at 82% 16%, rgba(16,185,129,0.22), transparent 44%),
                radial-gradient(circle at 15% 84%, rgba(245,158,11,0.24), transparent 46%),
                linear-gradient(155deg, #090d1a 0%, #11182c 56%, #181124 100%);
    color: #ffffff;
    padding: 16mm 15mm 14mm 15mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    page-break-after: always;
  }
  .coverTop {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .brandLockup {
    display: flex;
    align-items: center;
    gap: 11px;
  }
  .brandLockup strong {
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 0.6px;
  }
  .brandLockup strong span { color: #34d399; }
  .brandLockup small {
    display: block;
    font-size: 10.5px;
    color: #cbd5e1;
    letter-spacing: 1.4px;
    text-transform: uppercase;
  }
  .dateBadge {
    padding: 6px 13px;
    border-radius: 999px;
    border: 1px solid rgba(253,224,71,0.45);
    background: rgba(255,255,255,0.06);
    color: #fde047;
    font-size: 10.5px;
    font-weight: 700;
  }
  .coverGrid {
    display: grid;
    grid-template-columns: 1.12fr 0.88fr;
    gap: 18px;
    align-items: center;
    margin: 8mm 0;
  }
  .coverKicker {
    display: inline-block;
    padding: 6px 13px;
    border-radius: 999px;
    background: rgba(16,185,129,0.18);
    border: 1px solid #34d399;
    color: #6ee7b7;
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    margin-bottom: 12px;
  }
  .coverTitle {
    margin: 0 0 12px 0;
    font-size: 36px;
    font-weight: 800;
    line-height: 1.12;
  }
  .coverTitle span { color: #fde047; }
  .coverSub {
    margin: 0 0 16px 0;
    font-size: 13.5px;
    line-height: 1.58;
    color: #cbd5e1;
  }
  .coverBtnRow {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }
  .btnGold {
    padding: 10px 18px;
    border-radius: 10px;
    background: linear-gradient(110deg, #fde047, #f59e0b);
    color: #0f172a;
    font-weight: 800;
    font-size: 12px;
    text-decoration: none;
  }
  .btnEmerald {
    padding: 10px 16px;
    border-radius: 10px;
    background: rgba(16,185,129,0.2);
    border: 1.5px solid #34d399;
    color: #6ee7b7;
    font-weight: 800;
    font-size: 12px;
    text-decoration: none;
  }
  .coverHeroVisual {
    border-radius: 18px;
    overflow: hidden;
    border: 2px solid rgba(253,224,71,0.45);
    box-shadow: 0 24px 54px rgba(0,0,0,0.65);
  }
  .coverHeroVisual img {
    width: 100%;
    display: block;
  }
  .coverStats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
  }
  .statBox {
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.14);
    border-radius: 12px;
    padding: 11px 12px;
    text-align: center;
  }
  .statBox b {
    display: block;
    font-size: 22px;
    color: #fde047;
  }
  .statBox span {
    font-size: 10px;
    color: #cbd5e1;
    font-weight: 600;
  }
  .coverFoot {
    border-top: 1px solid rgba(255,255,255,0.14);
    padding-top: 10px;
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: #cbd5e1;
  }
  .coverFoot a { color: #34d399; font-weight: 800; text-decoration: none; }

  /* Page 2: Interactive A-to-Z Roadmap Index */
  .indexPage {
    page-break-after: always;
  }
  .secHead {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    border-bottom: 2.5px solid #0f172a;
    padding-bottom: 6px;
    margin-bottom: 12px;
  }
  .secHead h2 { margin: 0; font-size: 20px; color: #0f172a; }
  .secHead span { font-size: 10.5px; font-weight: 800; color: #059669; text-transform: uppercase; }
  .navGrid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .navStepCard {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 13px;
    border-radius: 12px;
    border: 1.5px solid #e2e8f0;
    background: #f8fafc;
    text-decoration: none;
    color: inherit;
  }
  .navStepNum {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: #0f172a;
    color: #fde047;
    font-weight: 800;
    font-size: 13px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .navStepBody { flex: 1; }
  .navStepPhase {
    font-size: 9px;
    font-weight: 800;
    color: #059669;
    letter-spacing: 0.7px;
  }
  .navStepTitle {
    font-size: 13px;
    font-weight: 800;
    color: #0f172a;
    margin-top: 2px;
  }
  .navStepArrow {
    font-size: 16px;
    font-weight: 800;
    color: #d97706;
  }
  .indexBottomBar {
    margin-top: 14px;
    padding: 11px 14px;
    border-radius: 12px;
    background: linear-gradient(110deg, #0f172a, #1e293b);
    color: #fff;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 11.5px;
  }
  .indexBottomBar a {
    padding: 7px 14px;
    border-radius: 8px;
    background: #fde047;
    color: #0f172a;
    font-weight: 800;
    text-decoration: none;
  }

  /* Sequential Stage Pages */
  .stagePage {
    page-break-after: always;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 258mm;
  }
  .stageTopBar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #0f172a;
    color: #fff;
    padding: 8px 13px;
    border-radius: 10px;
    border-left: 5px solid #10b981;
  }
  .stageBadge {
    font-size: 10.5px;
    font-weight: 800;
    color: #fde047;
    letter-spacing: 0.8px;
  }
  .stageNavPills {
    display: flex;
    gap: 8px;
  }
  .stageNavPills a {
    padding: 4px 10px;
    border-radius: 6px;
    background: rgba(255,255,255,0.12);
    color: #6ee7b7;
    text-decoration: none;
    font-size: 9.5px;
    font-weight: 800;
  }
  .stageSplit {
    display: grid;
    grid-template-columns: 1fr;
    gap: 14px;
    margin: 12px 0;
  }
  .stageImgCard {
    width: 100%;
    max-height: 138mm;
    border-radius: 16px;
    overflow: hidden;
    border: 2px solid #e2e8f0;
    background: #090d1a;
    display: flex;
    justify-content: center;
    align-items: center;
    box-shadow: 0 12px 30px rgba(15,23,42,0.14);
  }
  .stageImgCard img {
    max-width: 100%;
    max-height: 136mm;
    object-fit: contain;
  }
  .stageContent h2 {
    margin: 0 0 8px 0;
    font-size: 21px;
    color: #0f172a;
  }
  .stageDesc {
    margin: 0 0 10px 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: #334155;
  }
  .stageBullets {
    margin: 0 0 12px 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 6px;
  }
  .stageBullets li {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-size: 11.5px;
    font-weight: 600;
    color: #0f172a;
  }
  .stageBullets .chk {
    color: #059669;
    font-weight: 800;
  }
  .stagePriceBox {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 11px 15px;
    border-radius: 12px;
    background: #ecfdf5;
    border: 1.5px solid #6ee7b7;
  }
  .stagePriceBox small {
    display: block;
    font-size: 8.5px;
    font-weight: 800;
    color: #047857;
    letter-spacing: 0.7px;
  }
  .stagePriceBox strong {
    font-size: 15px;
    color: #064e3b;
  }
  .stageWaBtn {
    padding: 8px 14px;
    border-radius: 9px;
    background: #16a34a;
    color: #fff;
    font-size: 11px;
    font-weight: 800;
    text-decoration: none;
  }
  .stageContinuityBar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 12px;
    border-radius: 10px;
    background: #f1f5f9;
    font-size: 10px;
    font-weight: 700;
    color: #475569;
  }
  .flowDot {
    padding: 3px 7px;
    border-radius: 6px;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    color: #0f172a;
    text-decoration: none;
    font-weight: 800;
  }
  .flowDot.active {
    background: #059669;
    border-color: #059669;
    color: #ffffff;
  }
  .flowSep { color: #94a3b8; font-weight: 800; }

  /* Final Packages & Contact Page */
  table.pkgTable {
    width: 100%;
    border-collapse: collapse;
    font-size: 11px;
    margin-bottom: 16px;
  }
  table.pkgTable th {
    background: #0f172a;
    color: #fde047;
    text-align: left;
    padding: 8px 10px;
    font-size: 10px;
    text-transform: uppercase;
  }
  table.pkgTable td {
    padding: 8px 10px;
    border-bottom: 1px solid #e2e8f0;
  }
  table.pkgTable tr:nth-child(even) td { background: #f8fafc; }
  .finalCtaCard {
    background: linear-gradient(135deg, #090d1a, #171f36);
    color: #fff;
    border-radius: 16px;
    padding: 18px 20px;
    border: 2px solid #fde047;
  }
  .finalCtaCard h3 { margin: 0 0 6px 0; font-size: 18px; color: #fde047; }
  .finalCtaCard p { margin: 0 0 12px 0; font-size: 12px; color: #cbd5e1; line-height: 1.5; }
  .finalCtaBtns { display: flex; gap: 10px; flex-wrap: wrap; }
</style>
</head>
<body>

<div class="coverPage">
  <div class="coverTop">
    <div class="brandLockup">
      <svg width="46" height="46" viewBox="0 0 96 96">
        <polygon points="48,4 88,26 88,70 48,92 8,70 8,26" fill="#120a18" stroke="#fde047" stroke-width="5" />
        <path d="M 27 25 L 48 53 L 69 25 L 58 25 L 48 39 L 38 25 Z" fill="#fde047" />
        <rect x="43" y="49" width="10" height="27" rx="3" fill="#fde047" />
      </svg>
      <div>
        <strong>Yaga<span>DigiNexus</span></strong>
        <small>${IS_TAMIL ? "AI மார்க்கெட்டிங் & விற்பனை ஆட்டோமேஷன்" : "AI Growth &amp; Commerce Engineering"}</small>
      </div>
    </div>
    <div class="dateBadge">${IS_TAMIL ? "புதுப்பிப்பு" : "Edition"}: ${esc(dateStr)}</div>
  </div>

  <div class="coverGrid">
    <div>
      <div class="coverKicker">${IS_TAMIL ? "A முதல் Z முழுமையான வழிகாட்டி" : "A-to-Z Sequential Blueprint"}</div>
      <h1 class="coverTitle">${IS_TAMIL ? `விளம்பரம் முதல் <span>உறுதியான ஆர்டர்</span> வரை AI வளர்ச்சி அமைப்பு` : `From First <span>Ad Click</span> to Final <span>Order &amp; BI</span>`}</h1>
      <p class="coverSub">
        ${IS_TAMIL
          ? "AI ரீல்ஸ், Meta விளம்பரங்கள், Comment-to-DM, அதிகாரப்பூர்வ WhatsApp Cloud AI பாட், தமிழ் AI வாய்ஸ் கால், 8h/24h/72h Follow-ups மற்றும் Retail + Wholesale இணையதளம் — அனைத்தும் ஒரே வரிசையான தொடர்ச்சியில்!"
          : "Full-stack AI video creation, Meta & Google Ads, Comment-to-DM, Official WhatsApp Cloud AI sales concierge, Tamil/English AI Voice Calling, smart follow-ups, and D2C/B2B commerce."}
      </p>
      <div class="coverBtnRow">
        <a class="btnGold" href="#index-nav">${IS_TAMIL ? "A–Z செயல்முறை பார்க்க ↓" : "Explore A–Z Flow ↓"}</a>
        <a class="btnEmerald" href="https://wa.me/919787608569?text=DEMO">${IS_TAMIL ? "DEMO வாட்ஸ்அப் செய்ய ↗" : "Book Live Demo ↗"}</a>
      </div>
    </div>
    <div class="coverHeroVisual">
      <img src="${coverImg}" alt="YagaDigiNexus AI Marketing" />
    </div>
  </div>

  <div class="coverStats">
    <div class="statBox"><b>9</b><span>${IS_TAMIL ? "ஒருங்கிணைந்த சேவைகள்" : "Core Capabilities"}</span></div>
    <div class="statBox"><b>24/7</b><span>${IS_TAMIL ? "உடனடி AI பதில்" : "Lead Response"}</span></div>
    <div class="statBox"><b>100%</b><span>${IS_TAMIL ? "அதிகாரப்பூர்வ Meta API" : "Meta Cloud API"}</span></div>
    <div class="statBox"><b>48-Hr</b><span>${IS_TAMIL ? "விரைவான தொடக்கம்" : "Launch SLA"}</span></div>
  </div>

  <div class="coverFoot">
    <div>🌐 <a href="https://yagagroup.vercel.app/digital-marketing">yagagroup.vercel.app/digital-marketing</a></div>
    <div>📲 WhatsApp Demo: <a href="https://wa.me/919787608569?text=DEMO">+91 97876 08569</a></div>
  </div>
</div>

<div class="indexPage" id="index-nav">
  <div class="secHead">
    <h2>${IS_TAMIL ? "A முதல் Z வரை: 8 படிநிலை தொடர்ச்சி (கிளிக் செய்து பார்க்கவும்)" : "A-to-Z Sequential Flow: 8 Connected Stages (Tap to Jump)"}</h2>
    <span>${IS_TAMIL ? "தொடக்கத்திலிருந்து முடிவு வரை" : "Start to Finish"}</span>
  </div>
  <div class="navGrid">${navRowsHtml}</div>
  <div class="indexBottomBar">
    <span>${IS_TAMIL ? "அனைத்து 9 சேவை தொகுப்புகள் & வெளிப்படையான விலைப் பட்டியல்" : "Complete 9-Service Packages & Transparent INR Pricing Matrix"}</span>
    <a href="#packages-grid">${IS_TAMIL ? "விலைப் பட்டியல் பார்க்க →" : "View All Packages →"}</a>
  </div>
</div>

${stagePagesHtml}

<section id="packages-grid">
  <div class="secHead">
    <h2>${IS_TAMIL ? "YagaDigiNexus: அனைத்து 9 சேவைகள் & வெளிப்படையான விலைகள்" : "Complete 9-Service Packages &amp; Upfront INR Pricing"}</h2>
    <a style="font-size:11px;font-weight:800;color:#059669;text-decoration:none" href="#index-nav">${IS_TAMIL ? "↑ A–Z அட்டவணை" : "↑ Back to A–Z"}</a>
  </div>
  <table class="pkgTable">
    <thead>
      <tr>
        <th>#</th>
        <th>${IS_TAMIL ? "சேவைப் பெயர்" : "Capability"}</th>
        <th>${IS_TAMIL ? "முக்கிய அம்சங்கள்" : "What's Included"}</th>
        <th style="text-align:right">${IS_TAMIL ? "கட்டணம்" : "Pricing"}</th>
      </tr>
    </thead>
    <tbody>${packageRowsHtml}</tbody>
  </table>

  <div class="finalCtaCard" id="contact-cta">
    <h3>${IS_TAMIL ? "உங்கள் கடை அல்லது நிறுவனத்திற்கு இது எப்படி வேலை செய்யும் என்று பார்க்க வேண்டுமா?" : "Ready to Automate Your Inquiries &amp; Scale Sales?"}</h3>
    <p>
      ${IS_TAMIL
        ? "+91 97876 08569 என்ற வாட்ஸ்அப் எண்ணுக்கு DEMO என அனுப்புங்கள் — உங்கள் வணிகத்திற்கான AI செயல்முறை நேரலையில் காட்டப்படும்."
        : "Message DEMO to +91 97876 08569 on WhatsApp or visit our website to test the live AI Voice &amp; WhatsApp Sales Concierge."}
    </p>
    <div class="finalCtaBtns">
      <a class="btnGold" href="https://wa.me/919787608569?text=DEMO">${IS_TAMIL ? "WhatsApp-ல் DEMO அனுப்பவும் ↗" : "Send DEMO on WhatsApp ↗"}</a>
      <a class="btnEmerald" href="https://yagagroup.vercel.app/digital-marketing">${IS_TAMIL ? "இணையதளத்தைப் பார்க்க ↗" : "Visit YagaDigiNexus Website ↗"}</a>
    </div>
  </div>
</section>

</body>
</html>`;
}

async function main() {
  await loadEnvLocal();
  console.log(`[yagadiginexus-pdf] Loading 8 carousel reference images (lang=${LANG})...`);
  const imgFiles = [
    "01_Price_to_order.jpg",
    "02_Targeted_ads.jpg",
    "03_Instant_DM.jpg",
    "04_WhatsApp_AI.jpg",
    "05_Tamil_AI_call.jpg",
    "06_Follow_up.jpg",
    "07_Retail_wholesale.jpg",
    "08_Owner_report.jpg",
  ];
  const imgMap = {};
  for (const f of imgFiles) {
    imgMap[f] = await loadCarouselImageDataUri(f, 760);
  }

  const stages = getStagesData(imgMap);
  const packages = getPackagesData();
  const dateStr = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const html = buildBrochureHtml({
    coverImg: imgMap["01_Price_to_order.jpg"],
    stages,
    packages,
    dateStr,
  });

  const outFile = IS_TAMIL ? "yagadiginexus-brochure-ta.pdf" : "yagadiginexus-brochure-en.pdf";
  const outPdfPath = path.join(PROJECT_ROOT, "public", outFile);
  const chromeBin = findChromeExecutable();
  const browser = await puppeteer.launch({
    executablePath: chromeBin,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: "domcontentloaded", timeout: 45000 });
    await Promise.race([
      page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve())),
      new Promise((r) => setTimeout(r, 5500)),
    ]);

    if (SAVE_PREVIEW_PNG) {
      const snap = path.join(PROJECT_ROOT, "reel-studio", "out", `ydn_cover_${LANG}.png`);
      await fs.mkdir(path.dirname(snap), { recursive: true });
      await page.screenshot({ path: snap });
      console.log(`[yagadiginexus-pdf] Saved cover preview -> ${snap}`);
    }

    await page.pdf({
      path: outPdfPath,
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: `<div style="width:100%;font-size:8px;color:#64748b;padding:0 11mm;display:flex;justify-content:space-between;font-family:sans-serif;"><span>YagaDigiNexus · A-to-Z AI Marketing &amp; Sales Automation</span><span>yagagroup.vercel.app/digital-marketing</span></div>`,
      footerTemplate: `<div style="width:100%;font-size:8px;color:#64748b;padding:0 11mm;display:flex;justify-content:space-between;font-family:sans-serif;"><span>WhatsApp Demo: +91 97876 08569</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
    });

    const stat = await fs.stat(outPdfPath);
    console.log(`[yagadiginexus-pdf] Generated ${outPdfPath} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);

    if (SHOULD_UPLOAD && process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
      const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
      const apiKey = process.env.CLOUDINARY_API_KEY;
      const apiSecret = process.env.CLOUDINARY_API_SECRET;
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = "yagadiginexus";
      const publicId = `yagadiginexus_brochure_${LANG}_${timestamp}`;
      const signStr = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
      const signature = crypto.createHash("sha1").update(signStr).digest("hex");

      const pdfBytes = await fs.readFile(outPdfPath);
      const form = new FormData();
      form.append(
        "file",
        new Blob([pdfBytes], { type: "application/pdf" }),
        IS_TAMIL ? "YagaDigiNexus-AtoZ-Brochure-Tamil.pdf" : "YagaDigiNexus-AtoZ-Brochure-English.pdf"
      );
      form.append("api_key", apiKey);
      form.append("timestamp", String(timestamp));
      form.append("public_id", publicId);
      form.append("folder", folder);
      form.append("signature", signature);

      const upRes = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/raw/upload`, {
        method: "POST",
        body: form,
      });
      const upJson = await upRes.json();
      if (upRes.ok && upJson.secure_url) {
        const rtdbBase = process.env.FIREBASE_RTDB_URL?.replace(/\/$/, "");
        const authSuffix = process.env.FIREBASE_DB_SECRET ? `?auth=${process.env.FIREBASE_DB_SECRET}` : "";
        if (rtdbBase) {
          const rtdbKey = IS_TAMIL ? "brochurePdfTa" : "brochurePdfEn";
          await fetch(`${rtdbBase}/digitalMarketing/${rtdbKey}.json${authSuffix}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: upJson.secure_url, sizeBytes: stat.size, updatedAt: Date.now() }),
          });
        }
        console.log(`[yagadiginexus-pdf] Uploaded (${LANG}): ${upJson.secure_url}`);
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[yagadiginexus-pdf] Failed:", err);
  process.exit(1);
});
