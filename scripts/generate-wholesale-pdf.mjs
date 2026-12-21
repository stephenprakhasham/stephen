/**
 * YAGA MOBILES WHOLESALE — Customer-Ready A4 PDF Catalog Generator
 *
 * Fetches live wholesale products & images from Firebase RTDB (/wholesale/*),
 * normalizes Categories & extracts Brands, renders a magazine-grade A4 PDF
 * via Puppeteer + Chromium with Category-wise & Brand-wise Breakup,
 * saves to public/yaga-wholesale-catalog.pdf, and optionally uploads to Cloudinary + RTDB.
 *
 * Usage:
 *   node scripts/generate-wholesale-pdf.mjs [--upload] [--preview]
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

const argsList = process.argv.slice(2);
const args = new Set(argsList);
const SHOULD_UPLOAD = args.has("--upload");
const SAVE_PREVIEW_PNG = args.has("--preview");
const LANG = argsList.find((a) => a.startsWith("--lang="))?.split("=")[1] === "ta" ? "ta" : "en";
const IS_TAMIL = LANG === "ta";
const BIG_IMAGES = !args.has("--compact");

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
  throw new Error("Chrome/Chromium executable not found. Set CHROME_PATH.");
}

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInr(n) {
  const num = Number(n) || 0;
  if (num % 1 !== 0) {
    return "₹" + num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return "₹" + num.toLocaleString("en-IN");
}

const BRAND_RULES = [
  { re: /\btreams\b/i, brand: "Treams" },
  { re: /\blava\b/i, brand: "Lava" },
  { re: /\bmz\b/i, brand: "MZ" },
  { re: /\bsandisk\b/i, brand: "SanDisk" },
  { re: /\brealme\b/i, brand: "Realme" },
  { re: /\bboat\b/i, brand: "boAt" },
  { re: /\breliable\b/i, brand: "Reliable" },
  { re: /\boneplus\b/i, brand: "OnePlus" },
  { re: /\bcmf\b/i, brand: "CMF by Nothing" },
  { re: /\brsd\b/i, brand: "RSD" },
  { re: /\bsamsung\b/i, brand: "Samsung" },
  { re: /\bjbl\b/i, brand: "JBL" },
  { re: /\bmi\b/i, brand: "MI (Xiaomi)" },
  { re: /\bjio\b/i, brand: "Jio" },
  { re: /\bitel\b/i, brand: "Itel" },
  { re: /\bnova\b/i, brand: "Nova" },
  { re: /\boppo\b/i, brand: "Oppo" },
  { re: /\bvivo\b/i, brand: "Vivo" },
  { re: /\bredmi\b/i, brand: "Redmi" },
  { re: /\bmaxtop\b/i, brand: "Maxtop" },
  { re: /\bivy\b/i, brand: "IVY" },
  { re: /\brenz+o\b/i, brand: "Renzzo" },
  { re: /\bridaanz\b/i, brand: "Ridaanz" },
  { re: /\bpanas[ao]nic\b/i, brand: "Panasonic" },
  { re: /\bbm gold\b/i, brand: "BM Gold" },
  { re: /\bmulti\s*brand\b/i, brand: "Multi-Brand" },
];

function detectBrand(name) {
  const s = String(name || "").trim();
  for (const rule of BRAND_RULES) {
    if (rule.re.test(s)) return rule.brand;
  }
  return "YAGA OEM";
}

const CATEGORY_GROUPS = [
  { match: /^(combo offer)$/i, label: "Combo Deals (Bulk Packs)", labelTa: "காம்போ சலுகைகள் (Bulk Packs)", order: 1 },
  { match: /^(keypad phone)$/i, label: "Keypad Phones", labelTa: "கீபேட் போன்கள்", order: 2 },
  { match: /^(earbuds|neckband|headset)$/i, label: "Earbuds, Neckbands & Audio", labelTa: "இயர்பட்ஸ், நெக்பேண்ட் & ஆடியோ", order: 3 },
  { match: /^(charger|travel charger|car charger|adapter)$/i, label: "Chargers & Adapters", labelTa: "சார்ஜர்கள் & அடாப்டர்கள்", order: 4 },
  { match: /^(data cable|otg|aux cable|cable protector)$/i, label: "Data Cables & Connectors", labelTa: "டேட்டா கேபிள்கள் & OTG", order: 5 },
  { match: /^(bluetooth speaker|soundbar)$/i, label: "Bluetooth Speakers & Soundbars", labelTa: "புளூடூத் ஸ்பீக்கர் & சவுண்ட்பார்", order: 6 },
  { match: /^(memory card|pendrive)$/i, label: "Memory Cards & Pendrives", labelTa: "மெமரி கார்டு & பென்டிரைவ்", order: 7 },
  { match: /^(power bank|battery)$/i, label: "Power Banks & Batteries", labelTa: "பவர் பேங்க் & பேட்டரிகள்", order: 8 },
  { match: /^(smart watch|bluetooth receiver|microphone|mobile stand|temper glass|glouse)$/i, label: "Smartwatches & Mobile Gear", labelTa: "ஸ்மார்ட்வாட்ச் & மொபைல் பொருட்கள்", order: 9 },
  { match: /.*/, label: "Home, Lighting & Lifestyle", labelTa: "ஹோம், லைட்டிங் & பிற பொருட்கள்", order: 10 },
];

function normalizeCategory(rawCat) {
  const clean = String(rawCat || "").trim();
  for (const g of CATEGORY_GROUPS) {
    if (g.match.test(clean)) {
      return {
        label: IS_TAMIL ? g.labelTa : g.label,
        slugBase: g.label,
        order: g.order,
      };
    }
  }
  return { label: IS_TAMIL ? "பொது பொருட்கள்" : "General Accessories", slugBase: "general", order: 99 };
}

function normalizeSubCategory(rawCat, catTranslations) {
  const c = String(rawCat || "").trim();
  if (IS_TAMIL && catTranslations?.[c]?.ta) {
    return catTranslations[c].ta;
  }
  const map = {
    "vaccum cleaner": "Vacuum Cleaner",
    "smart Watch": "Smartwatch",
    "Temper glass": "Tempered Glass",
    "Glouse": "Gaming Sleeves",
    "soundbar": "Soundbar",
    "trimmer": "Trimmer",
    "Grip Tabe": "Grip Tape",
    "Flash light": "Flashlight",
    "Power bank": "Power Bank",
    "Water bottle": "Water Bottle",
  };
  return map[c] || c || "General";
}

function formatTamilName(p) {
  const ta = String(p.name_ta || "").trim();
  if (!ta) return String(p.name || "").trim();
  // Keep brand names crisp when auto-translated literally (e.g. "படகு" -> "boAt")
  return ta.replace(/^படகு\b/, "boAt");
}

async function fetchProductThumbnailDataUrl(rtdbBase, authSuffix, product) {
  if (!product?.hasImage) return "";
  try {
    const res = await fetch(`${rtdbBase}/wholesale/images/${encodeURIComponent(product.id)}.json${authSuffix}`, {
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return "";
    const imgObj = await res.json();
    if (!imgObj || typeof imgObj !== "object") return "";
    const versionKey = product.imageVersion && imgObj[product.imageVersion]
      ? product.imageVersion
      : Object.keys(imgObj)[0];
    const record = imgObj[versionKey];
    const rawDataUrl = record?.dataUrl;
    if (!rawDataUrl || typeof rawDataUrl !== "string") return "";
    const m = rawDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!m) return rawDataUrl;
    const rawBuf = Buffer.from(m[2], "base64");
    const thumbSize = BIG_IMAGES ? 580 : 260;
    const optBuf = await sharp(rawBuf)
      .resize(thumbSize, thumbSize, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .jpeg({ quality: BIG_IMAGES ? 84 : 78, mozjpeg: true })
      .toBuffer();
    return `data:image/jpeg;base64,${optBuf.toString("base64")}`;
  } catch {
    return "";
  }
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

function toSlug(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "item";
}

function buildCatalogHtml({ items, categories, brands, generatedDateStr }) {
  // Precompute first anchor ID for each brand so Page 2 Brand cards jump directly to that Brand section in the PDF
  const brandFirstAnchor = new Map();
  for (const c of categories) {
    const cSlug = toSlug(c.slugBase || c.label);
    for (const it of c.items) {
      if (!brandFirstAnchor.has(it.brand)) {
        brandFirstAnchor.set(it.brand, `brand-${cSlug}-${toSlug(it.brand)}`);
      }
    }
  }

  const categoryRowsHtml = categories
    .map((c, i) => {
      const cSlug = toSlug(c.slugBase || c.label);
      return `
      <tr>
        <td style="font-weight:800"><a class="catJumpLink" href="#cat-${cSlug}">${i + 1}. ${escHtml(c.label)} →</a></td>
        <td>${escHtml(c.subLabels.slice(0, 4).join(", "))}${c.subLabels.length > 4 ? ` +${c.subLabels.length - 4}` : ""}</td>
        <td style="text-align:center;font-weight:800;color:#ea580c">${c.items.length}</td>
        <td style="text-align:right;font-weight:800;color:#0f172a">${formatInr(c.minPrice)} – ${formatInr(c.maxPrice)}</td>
        <td style="text-align:center">${c.minMoq === c.maxMoq ? `${c.minMoq} Pcs` : `${c.minMoq}–${c.maxMoq} Pcs`}</td>
      </tr>`;
    })
    .join("");

  const brandCardsHtml = brands
    .map((b) => {
      const targetAnchor = brandFirstAnchor.get(b.brand) || "index-summary";
      return `
      <a class="brandSummaryCard" href="#${targetAnchor}">
        <div class="brandSummaryTop">
          <span class="brandName">${escHtml(b.brand)} ↗</span>
          <span class="brandCount">${b.items.length} ${IS_TAMIL ? "பொருட்கள்" : "SKUs"}</span>
        </div>
        <div class="brandMeta">${IS_TAMIL ? "தொடக்க விலை" : "From"} <b>${formatInr(b.minPrice)}</b> · ${escHtml(b.categories.slice(0, 2).join(" · "))}${b.categories.length > 2 ? ` +${b.categories.length - 2}` : ""}</div>
      </a>`;
    })
    .join("");

  const sectionsHtml = categories
    .map((cat) => {
      const cSlug = toSlug(cat.slugBase || cat.label);
      // Group inside each category by Brand (alphabetical, YAGA OEM last)
      const byBrand = new Map();
      for (const it of cat.items) {
        if (!byBrand.has(it.brand)) byBrand.set(it.brand, []);
        byBrand.get(it.brand).push(it);
      }
      const brandGroups = [...byBrand.entries()].sort((a, b) => {
        if (a[0] === "YAGA OEM") return 1;
        if (b[0] === "YAGA OEM") return -1;
        return b[1].length - a[1].length || a[0].localeCompare(b[0]);
      });

      const brandSections = brandGroups
        .map(([brandName, list]) => {
          const bAnchor = `brand-${cSlug}-${toSlug(brandName)}`;
          const cards = list
            .map((p) => {
              const effMoq = Number(p.moq) > 0 ? Number(p.moq) : 5;
              const waMsg = encodeURIComponent(
                `Hi YAGA Mobiles Wholesale, I want to order: ${p.name} (Wholesale ₹${p.price}, MOQ ${effMoq} Pcs)`
              );
              return `
              <div class="prodCard">
                <div class="prodThumbWrap">
                  ${p.thumbDataUrl ? `<img class="prodThumb" src="${p.thumbDataUrl}" alt="${escHtml(p.name)}" />` : `<div class="prodNoImg">${IS_TAMIL ? "படம் இல்லை" : "NO PHOTO"}</div>`}
                  <span class="prodBrandPill">${escHtml(brandName)}</span>
                  <span class="prodSubPill">${escHtml(p.subCategory)}</span>
                </div>
                <div class="prodBody">
                  <div class="prodTitle">${escHtml(p.name)}</div>
                  <div class="prodPriceRow">
                    <div>
                      <div class="prodPriceLabel">${IS_TAMIL ? "மொத்த விலை" : "WHOLESALE PRICE"}</div>
                      <div class="prodPrice">${formatInr(p.price)}</div>
                    </div>
                    <div class="prodMoqBadge">${IS_TAMIL ? "குறைந்தது" : "MOQ"}: ${effMoq} Pcs</div>
                  </div>
                  <div class="prodFooterRow">
                    <span class="prodPack">${p.packSize && p.packSize !== "1" ? `Pack: ${escHtml(p.packSize)}` : (IS_TAMIL ? "கையிருப்பு உள்ளது" : "Ready Stock")}</span>
                    <a class="prodWaLink" href="https://wa.me/919787608569?text=${waMsg}">${IS_TAMIL ? "வாட்ஸ்அப் ஆர்டர் ↗" : "Order ↗"}</a>
                  </div>
                </div>
              </div>`;
            })
            .join("");

          return `
          <div class="brandSubSection" id="${bAnchor}">
            <div class="brandSubHead">
              <span class="brandSubTitle">${escHtml(brandName)}</span>
              <span class="brandSubLine"></span>
              <span class="brandSubCount">${list.length} ${IS_TAMIL ? "பொருட்கள்" : `Item${list.length === 1 ? "" : "s"}`}</span>
            </div>
            <div class="cardGrid">${cards}</div>
          </div>`;
        })
        .join("");

      return `
      <section class="catSection" id="cat-${cSlug}">
        <div class="catBanner">
          <div>
            <div class="catEyebrow">${IS_TAMIL ? "மொத்த விற்பனை பிரிவு" : "WHOLESALE CATEGORY"}</div>
            <h2>${escHtml(cat.label)}</h2>
          </div>
          <div class="catBannerRight">
            <span>${cat.items.length} ${IS_TAMIL ? "பொருட்கள்" : "Products"}</span>
            <span class="dot">·</span>
            <span>${IS_TAMIL ? "ஆரம்ப விலை" : "Starting"} ${formatInr(cat.minPrice)}</span>
            <a class="backToIndexLink" href="#index-summary">${IS_TAMIL ? "↑ பட்டியல்" : "↑ Index"}</a>
          </div>
        </div>
        ${brandSections}
      </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="${IS_TAMIL ? "ta" : "en"}">
<head>
<meta charset="utf-8" />
<title>YAGA Mobiles Wholesale Catalog</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Anek+Tamil:wght@600;700;800&family=Baloo+Thambi+2:wght@700;800&family=Noto+Sans+Tamil:wght@600;700;800;900&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" rel="stylesheet" />
<style>
  @page {
    size: A4 portrait;
    margin: 14mm 11mm 14mm 11mm;
  }
  @page :first {
    margin: 0;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: ${IS_TAMIL ? "'Anek Tamil', 'Noto Sans Tamil', 'Plus Jakarta Sans'" : "'Plus Jakarta Sans', 'Anek Tamil', 'Noto Sans Tamil'"}, system-ui, -apple-system, sans-serif;
    color: #0f172a;
    background: #ffffff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html[lang="ta"] .coverTitle,
  html[lang="ta"] .catBanner h2,
  html[lang="ta"] .secHeading h2 {
    font-family: 'Baloo Thambi 2', 'Anek Tamil', 'Noto Sans Tamil', sans-serif;
    letter-spacing: 0.2px;
    line-height: 1.18;
  }

  /* Cover Page */
  .coverPage {
    width: 210mm;
    height: 297mm;
    background: linear-gradient(155deg, #0b0f1c 0%, #161b2e 55%, #1e1326 100%);
    color: #ffffff;
    padding: 20mm 16mm 16mm 16mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    position: relative;
    overflow: hidden;
    page-break-after: always;
  }
  .coverGlowA {
    position: absolute;
    top: -60px;
    right: -60px;
    width: 340px;
    height: 340px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(249,115,22,0.34), transparent 70%);
  }
  .coverGlowB {
    position: absolute;
    bottom: -80px;
    left: -60px;
    width: 360px;
    height: 360px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(16,185,129,0.24), transparent 70%);
  }
  .coverTopBar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    position: relative;
    z-index: 2;
  }
  .coverLogoWrap {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .coverLogoText strong {
    display: block;
    font-size: 20px;
    letter-spacing: 2px;
    font-weight: 800;
    color: #fef08a;
  }
  .coverLogoText span {
    font-size: 11px;
    letter-spacing: 1.8px;
    color: #cbd5e1;
    text-transform: uppercase;
  }
  .coverDatePill {
    padding: 7px 14px;
    border-radius: 999px;
    border: 1px solid rgba(253, 224, 71, 0.45);
    background: rgba(255, 255, 255, 0.06);
    font-size: 11px;
    font-weight: 700;
    color: #fde047;
  }
  .coverHero {
    position: relative;
    z-index: 2;
    margin-top: 10mm;
  }
  .coverKicker {
    display: inline-block;
    padding: 6px 14px;
    border-radius: 999px;
    background: rgba(249, 115, 22, 0.22);
    border: 1px solid rgba(251, 146, 60, 0.6);
    color: #fdba74;
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 2px;
    text-transform: uppercase;
    margin-bottom: 14px;
  }
  .coverTitle {
    font-size: 46px;
    line-height: 1.05;
    font-weight: 800;
    margin: 0 0 14px 0;
    letter-spacing: -1px;
  }
  .coverTitle span {
    color: #fde047;
  }
  .coverSubtitle {
    font-size: 15.5px;
    line-height: 1.6;
    color: #cbd5e1;
    max-width: 540px;
    margin: 0;
  }
  .coverStatsGrid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
    margin-top: 18mm;
    position: relative;
    z-index: 2;
  }
  .coverStat {
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 14px;
    padding: 14px 16px;
  }
  .coverStat b {
    display: block;
    font-size: 28px;
    font-weight: 800;
    color: #fde047;
  }
  .coverStat span {
    font-size: 11.5px;
    color: #cbd5e1;
    font-weight: 600;
  }
  .coverOffersBox {
    position: relative;
    z-index: 2;
    margin-top: 10mm;
    padding: 16px 18px;
    border-radius: 16px;
    background: linear-gradient(120deg, rgba(249, 115, 22, 0.2), rgba(16, 185, 129, 0.16));
    border: 1.5px solid rgba(253, 224, 71, 0.55);
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
  }
  .offerPerk strong {
    display: block;
    font-size: 13px;
    color: #fde047;
    margin-bottom: 3px;
  }
  .offerPerk span {
    font-size: 11.5px;
    color: #f1f5f9;
    line-height: 1.4;
  }
  .coverFooter {
    position: relative;
    z-index: 2;
    border-top: 1px solid rgba(255, 255, 255, 0.14);
    padding-top: 14px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    color: #cbd5e1;
  }
  .coverFooter a {
    color: #4ade80;
    font-weight: 800;
    text-decoration: none;
  }

  /* Summary Page */
  .summaryPage {
    page-break-after: always;
  }
  .secHeading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 2px solid #0f172a;
    padding-bottom: 6px;
    margin-bottom: 10px;
  }
  .secHeading h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 800;
    color: #0f172a;
  }
  .secHeading span {
    font-size: 11px;
    font-weight: 700;
    color: #ea580c;
    text-transform: uppercase;
    letter-spacing: 1px;
  }
  table.breakupTable {
    width: 100%;
    border-collapse: collapse;
    font-size: 10.5px;
    margin-bottom: 16px;
  }
  table.breakupTable th {
    background: #0f172a;
    color: #ffffff;
    text-align: left;
    padding: 7px 9px;
    font-weight: 700;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  table.breakupTable td {
    padding: 6.5px 9px;
    border-bottom: 1px solid #e2e8f0;
    color: #334155;
  }
  table.breakupTable tr:nth-child(even) td {
    background: #f8fafc;
  }
  .brandGrid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .brandSummaryCard {
    display: block;
    text-decoration: none;
    color: inherit;
    border: 1px solid #e2e8f0;
    background: #f8fafc;
    border-radius: 10px;
    padding: 8px 10px;
  }
  .catJumpLink {
    color: #0f172a;
    text-decoration: none;
    font-weight: 800;
  }
  .backToIndexLink {
    display: inline-block;
    margin-left: 10px;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(255,255,255,0.14);
    color: #fde047;
    text-decoration: none;
    font-size: 9.5px;
    font-weight: 800;
  }
  .brandSummaryTop {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 3px;
  }
  .brandName {
    font-size: 11.5px;
    font-weight: 800;
    color: #0f172a;
  }
  .brandCount {
    font-size: 9.5px;
    font-weight: 800;
    color: #ffffff;
    background: #ea580c;
    padding: 2px 7px;
    border-radius: 999px;
  }
  .brandMeta {
    font-size: 9.5px;
    color: #475569;
  }

  /* Catalog Product Sections */
  .catSection {
    margin-bottom: 18px;
  }
  .catBanner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: linear-gradient(110deg, #0f172a, #1e293b);
    color: #ffffff;
    padding: 10px 14px;
    border-radius: 10px;
    border-left: 5px solid #f97316;
    margin: 10px 0 10px 0;
    break-after: avoid;
  }
  .catEyebrow {
    font-size: 8.5px;
    font-weight: 800;
    letter-spacing: 1.5px;
    color: #fde047;
  }
  .catBanner h2 {
    margin: 2px 0 0 0;
    font-size: 16px;
    font-weight: 800;
  }
  .catBannerRight {
    font-size: 11px;
    font-weight: 700;
    color: #e2e8f0;
  }
  .catBannerRight .dot { margin: 0 6px; color: #f97316; }

  .brandSubSection {
    margin-bottom: 12px;
  }
  .brandSubHead {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 8px 0 7px 0;
    break-after: avoid;
  }
  .brandSubTitle {
    font-size: 12px;
    font-weight: 800;
    color: #0f172a;
    text-transform: uppercase;
    letter-spacing: 0.6px;
  }
  .brandSubLine {
    flex: 1;
    height: 1px;
    background: #cbd5e1;
  }
  .brandSubCount {
    font-size: 10px;
    font-weight: 700;
    color: #64748b;
  }

  .cardGrid {
    display: grid;
    grid-template-columns: repeat(${BIG_IMAGES ? 2 : 3}, 1fr);
    gap: ${BIG_IMAGES ? "13px" : "9px"};
  }
  .prodCard {
    border: 1.5px solid #e2e8f0;
    border-radius: 14px;
    overflow: hidden;
    background: #ffffff;
    display: flex;
    flex-direction: column;
    box-shadow: 0 4px 14px rgba(15, 23, 42, 0.05);
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .prodThumbWrap {
    position: relative;
    height: ${BIG_IMAGES ? "278px" : "118px"};
    background: #ffffff;
    border-bottom: 1px solid #f1f5f9;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: ${BIG_IMAGES ? "6px" : "6px"};
  }
  .prodThumb {
    max-width: 100%;
    max-height: ${BIG_IMAGES ? "266px" : "104px"};
    object-fit: contain;
  }
  .prodNoImg {
    font-size: 10px;
    font-weight: 700;
    color: #94a3b8;
  }
  .prodBrandPill {
    position: absolute;
    left: 6px;
    top: 6px;
    padding: 2px 7px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.88);
    color: #fde047;
    font-size: 8.5px;
    font-weight: 800;
  }
  .prodSubPill {
    position: absolute;
    right: 6px;
    bottom: 5px;
    padding: 2px 6px;
    border-radius: 6px;
    background: #fff7ed;
    border: 1px solid #fed7aa;
    color: #c2410c;
    font-size: 8px;
    font-weight: 700;
  }
  .prodBody {
    padding: 10px 12px 11px 12px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    flex: 1;
    justify-content: space-between;
  }
  .prodTitle {
    font-size: ${BIG_IMAGES ? "12.5px" : "10.5px"};
    font-weight: 800;
    line-height: 1.32;
    color: #0f172a;
    min-height: ${BIG_IMAGES ? "33px" : "27px"};
  }
  .prodPriceRow {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 4px;
  }
  .prodPriceLabel {
    font-size: 8px;
    font-weight: 800;
    color: #64748b;
    letter-spacing: 0.5px;
  }
  .prodPrice {
    font-size: ${BIG_IMAGES ? "20px" : "16px"};
    font-weight: 800;
    color: #ea580c;
    line-height: 1;
  }
  .prodMoqBadge {
    padding: 3px 7px;
    border-radius: 6px;
    background: #ecfdf5;
    border: 1px solid #a7f3d0;
    color: #065f46;
    font-size: 9px;
    font-weight: 800;
    white-space: nowrap;
  }
  .prodFooterRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-top: 1px dashed #e2e8f0;
    padding-top: 5px;
    font-size: 8.5px;
  }
  .prodPack {
    color: #64748b;
    font-weight: 600;
  }
  .prodWaLink {
    color: #16a34a;
    font-weight: 800;
    text-decoration: none;
  }

  /* Terms / Closing Page */
  .termsBox {
    margin-top: 16px;
    border: 1.5px solid #fed7aa;
    background: #fff7ed;
    border-radius: 12px;
    padding: 14px 16px;
    break-inside: avoid;
  }
  .termsBox h3 {
    margin: 0 0 8px 0;
    font-size: 14px;
    color: #9a3412;
  }
  .termsList {
    margin: 0;
    padding-left: 18px;
    font-size: 11px;
    line-height: 1.65;
    color: #334155;
  }
  .termsCta {
    margin-top: 12px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #0f172a;
    color: #ffffff;
    padding: 12px 16px;
    border-radius: 10px;
    font-size: 12px;
  }
  .termsCta a {
    padding: 8px 14px;
    border-radius: 8px;
    background: #16a34a;
    color: #ffffff;
    font-weight: 800;
    text-decoration: none;
  }
</style>
</head>
<body>

<div class="coverPage">
  <div class="coverGlowA"></div>
  <div class="coverGlowB"></div>

  <div class="coverTopBar">
    <div class="coverLogoWrap">
      <svg width="48" height="48" viewBox="0 0 96 96">
        <polygon points="48,4 88,26 88,70 48,92 8,70 8,26" fill="#120a18" stroke="#fde047" stroke-width="5" />
        <path d="M 27 25 L 48 53 L 69 25 L 58 25 L 48 39 L 38 25 Z" fill="#fde047" />
        <rect x="43" y="49" width="10" height="27" rx="3" fill="#fde047" />
      </svg>
      <div class="coverLogoText">
        <strong>${IS_TAMIL ? "யாகா மொபைல்ஸ் ஹோல்சேல்" : "YAGA MOBILES WHOLESALE"}</strong>
        <span>${IS_TAMIL ? "டீலர் & ரீசெல்லர் மொத்த விலை பட்டியல் · செந்துறை" : "B2B Dealer &amp; Retailer Rate List · Sendurai"}</span>
      </div>
    </div>
    <div class="coverDatePill">${IS_TAMIL ? "புதுப்பிப்பு" : "Updated"}: ${escHtml(generatedDateStr)}</div>
  </div>

  <div class="coverHero">
    <div class="coverKicker">${IS_TAMIL ? "அதிகாரப்பூர்வ ஹோல்சேல் கேட்டலாக்" : "Official Wholesale Catalog"}</div>
    <h1 class="coverTitle">${IS_TAMIL ? `மொபைல் &amp; அக்சசரீஸ் <span>மொத்த விலை பட்டியல்</span>` : `Mobile Phones &amp; Accessories <span>Dealer Rate List</span>`}</h1>
    <p class="coverSubtitle">
      ${IS_TAMIL
        ? "சிறந்த பிராண்டுகள் மற்றும் அனைத்து வகைகளிலும் நேரடி ஹோல்சேல் விலை. PDF-ல் உள்ள எந்த பொருளையும் கிளிக் செய்து வாட்ஸ்அப் மூலம் உடனே ஆர்டர் செய்யலாம்."
        : "Direct B2B wholesale pricing across Top Brands &amp; Categories. Tap any product link inside this PDF to place an instant bulk order on WhatsApp."}
    </p>

    <div class="coverStatsGrid">
      <div class="coverStat"><b>${items.length}</b><span>${IS_TAMIL ? "மொத்த பொருட்கள் (SKUs)" : "Active Wholesale SKUs"}</span></div>
      <div class="coverStat"><b>${categories.length}</b><span>${IS_TAMIL ? "பொருள் பிரிவுகள்" : "Product Categories"}</span></div>
      <div class="coverStat"><b>${brands.length}</b><span>${IS_TAMIL ? "பிராண்டுகள்" : "Top Brands Stocked"}</span></div>
    </div>

    <div class="coverOffersBox">
      <div class="offerPerk">
        <strong>📦 ${IS_TAMIL ? "குறைந்தபட்ச ஆர்டர்: 5 Pcs" : "Standard MOQ: 5 Pcs"}</strong>
        <span>${IS_TAMIL ? "சார்ஜர், இயர்பட்ஸ், கேபிள் மற்றும் போன்களுக்கு குறைந்த MOQ." : "Low minimum order quantity across chargers, audio, cables &amp; phones."}</span>
      </div>
      <div class="offerPerk">
        <strong>🎉 ${IS_TAMIL ? "₹5,000-க்கு மேல் கொள்முதல்" : "Above ₹5,000 Purchase"}</strong>
        <span>${IS_TAMIL ? "₹5,000-க்கு மேல் ஆர்டர் செய்தால் கூடுதல் 5% சிறப்பு தள்ளுபடி!" : "Extra 5% Instant Wholesale Discount on total bill value above ₹5,000!"}</span>
      </div>
      <div class="offerPerk">
        <strong>🚚 ${IS_TAMIL ? "தமிழ்நாடு முழுவதும் இலவச டெலிவரி" : "Free Tamil Nadu Delivery"}</strong>
        <span>${IS_TAMIL ? "தமிழ்நாட்டின் அனைத்து மாவட்டங்களுக்கும் இலவச &amp; விரைவான டெலிவரி." : "Free &amp; fast doorstep wholesale dispatch across all districts in Tamil Nadu."}</span>
      </div>
    </div>
  </div>

  <div class="coverFooter">
    <div>
      <strong>YAGA'S MART · SMK Complex, Sendurai, Dindigul – 624403</strong><br />
      ${IS_TAMIL ? "இணையதளம்" : "Website"}: <a href="https://yagagroup.vercel.app/yagawholesale">yagagroup.vercel.app/yagawholesale</a>
    </div>
    <div>
      ${IS_TAMIL ? "வாட்ஸ்அப் ஆர்டர்" : "WhatsApp Bulk Desk"}: <a href="https://wa.me/919787608569">+91 97876 08569</a>
    </div>
  </div>
</div>

<div class="summaryPage" id="index-summary">
  <div class="secHeading">
    <h2>${IS_TAMIL ? "1. வகை வாரியான விவரம் (பிரிவைத் தொட்டு பார்க்கவும்)" : "1. Category-Wise Breakup (Tap Any Row to Jump)"}</h2>
    <span>${items.length} ${IS_TAMIL ? "பொருட்கள்" : "Total SKUs"}</span>
  </div>
  <table class="breakupTable">
    <thead>
      <tr>
        <th>${IS_TAMIL ? "பிரிவு பெயர்" : "Category Group"}</th>
        <th>${IS_TAMIL ? "உள்ளடக்கிய வகைகள்" : "Includes Sub-Categories"}</th>
        <th style="text-align:center">${IS_TAMIL ? "எண்ணிக்கை" : "SKUs"}</th>
        <th style="text-align:right">${IS_TAMIL ? "மொத்த விலை வரம்பு" : "Wholesale Price Range"}</th>
        <th style="text-align:center">MOQ</th>
      </tr>
    </thead>
    <tbody>${categoryRowsHtml}</tbody>
  </table>

  <div class="secHeading" style="margin-top:8px">
    <h2>${IS_TAMIL ? "2. பிராண்ட் வாரியான விவரம்" : "2. Brand-Wise Breakup"}</h2>
    <span>${brands.length} ${IS_TAMIL ? "பிராண்டுகள்" : "Brands"}</span>
  </div>
  <div class="brandGrid">${brandCardsHtml}</div>
</div>

${sectionsHtml}

<div class="termsBox">
  <h3>${IS_TAMIL ? "மொத்த விற்பனை விதிமுறைகள் &amp; டீலர் சலுகைகள்" : "Wholesale Ordering Terms &amp; Special Dealer Benefits"}</h3>
  <ul class="termsList">
    <li><b>${IS_TAMIL ? "குறைந்தபட்ச ஆர்டர் (MOQ):" : "Minimum Order Quantity (MOQ):"}</b> ${IS_TAMIL ? "பொதுவாக ஒரு பொருளுக்கு <b>5 Pcs</b> முதல் ஆர்டர் செய்யலாம் (காம்போ பேக்குகளுக்கு 1 Pack = 20 Pcs)." : "Standard MOQ is <b>5 Pcs</b> per item (combo bulk packs start at 1 Pack = 20 Pcs; selected SKUs noted on card)."}</li>
    <li><b>${IS_TAMIL ? "கூடுதல் தள்ளுபடி:" : "Volume Discount:"}</b> ${IS_TAMIL ? "<b>₹5,000</b>-க்கு மேல் ஆர்டர் செய்தால் மொத்த பில்லில் <b>கூடுதல் 5% தள்ளுபடி</b> வழங்கப்படும்." : "Orders above <b>₹5,000</b> qualify for an <b>Extra 5% Off</b> on wholesale invoice value."}</li>
    <li><b>${IS_TAMIL ? "டெலிவரி:" : "Delivery:"}</b> ${IS_TAMIL ? "<b>தமிழ்நாடு முழுவதும் இலவச டெலிவரி!</b> செந்துறை கிளையிலிருந்து விரைவான அனுப்புதல்." : "<b>Free delivery all over Tamil Nadu</b> on wholesale orders. Express same-day/next-day dispatch from Sendurai hub."}</li>
    <li><b>${IS_TAMIL ? "ஆர்டர் செய்ய:" : "Live Stock &amp; Booking:"}</b> ${IS_TAMIL ? "பொருளில் உள்ள <b>வாட்ஸ்அப் ஆர்டர் ↗</b> பட்டனை அழுத்தவும் அல்லது <b>+91 97876 08569</b>-க்கு மெசேஜ் செய்யவும்." : "Tap <b>Order ↗</b> on any card or message WhatsApp <b>+91 97876 08569</b> with product names &amp; quantities."}</li>
  </ul>
  <div class="termsCta">
    <div>
      <strong>${IS_TAMIL ? "மொத்த ஆர்டர் செய்ய தயாரா?" : "Ready to Place Your Wholesale Order?"}</strong><br />
      <span style="color:#cbd5e1;font-size:11px">${IS_TAMIL ? "ஆன்லைன் ஸ்டோர்" : "Online Store"}: https://yagagroup.vercel.app/yagawholesale</span>
    </div>
    <a href="https://wa.me/919787608569?text=Hi%20YAGA%20Mobiles%20Wholesale%2C%20I%20saw%20your%20PDF%20catalog%20and%20want%20to%20place%20an%20order.">${IS_TAMIL ? "வாட்ஸ்அப்பில் ஆர்டர் செய்யவும் ↗" : "Order on WhatsApp ↗"}</a>
  </div>
</div>

</body>
</html>`;
}

async function main() {
  await loadEnvLocal();
  const rtdbBase = process.env.FIREBASE_RTDB_URL?.replace(/\/$/, "");
  if (!rtdbBase) throw new Error("FIREBASE_RTDB_URL not set");
  const authSuffix = process.env.FIREBASE_DB_SECRET ? `?auth=${process.env.FIREBASE_DB_SECRET}` : "";

  console.log(`[wholesale-pdf] Fetching wholesale products from Firebase RTDB (lang=${LANG}, bigImages=${BIG_IMAGES})...`);
  const [prodRes, catTransRes] = await Promise.all([
    fetch(`${rtdbBase}/wholesale/products.json${authSuffix}`, { signal: AbortSignal.timeout(15000) }),
    fetch(`${rtdbBase}/wholesale/categoryTranslations.json${authSuffix}`, { signal: AbortSignal.timeout(10000) }).catch(() => null),
  ]);
  if (!prodRes.ok) throw new Error(`RTDB wholesale/products HTTP ${prodRes.status}`);
  const prodMap = await prodRes.json();
  const catTranslations = catTransRes && catTransRes.ok ? await catTransRes.json() : {};
  const rawProducts = Object.values(prodMap || {}).filter(
    (p) => p && typeof p === "object" && p.status !== "archived" && p.active !== false
  );
  console.log(`[wholesale-pdf] Loaded ${rawProducts.length} active wholesale SKUs. Fetching & optimizing thumbnails...`);

  const enriched = await mapWithConcurrency(rawProducts, 10, async (p) => {
    const { label: catLabel, slugBase: catSlugBase, order: catOrder } = normalizeCategory(p.category);
    const subCategory = normalizeSubCategory(p.category, catTranslations);
    const brand = detectBrand(p.name);
    const thumbDataUrl = await fetchProductThumbnailDataUrl(rtdbBase, authSuffix, p);
    return {
      id: p.id,
      name: IS_TAMIL ? formatTamilName(p) : String(p.name || "").trim(),
      price: Number(p.price) || 0,
      mrp: Number(p.mrp) || 0,
      moq: Number(p.moq) > 0 ? Number(p.moq) : 5,
      packSize: String(p.pack_size || "1"),
      catLabel,
      catSlugBase,
      catOrder,
      subCategory,
      brand,
      thumbDataUrl,
    };
  });

  // Group into Categories
  const catMap = new Map();
  for (const item of enriched) {
    if (!catMap.has(item.catLabel)) {
      catMap.set(item.catLabel, {
        label: item.catLabel,
        slugBase: item.catSlugBase,
        order: item.catOrder,
        items: [],
        subSet: new Set(),
      });
    }
    const entry = catMap.get(item.catLabel);
    entry.items.push(item);
    entry.subSet.add(item.subCategory);
  }
  const categories = [...catMap.values()]
    .sort((a, b) => a.order - b.order)
    .map((c) => {
      c.items.sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
      const prices = c.items.map((x) => x.price).filter((n) => n > 0);
      const moqs = c.items.map((x) => x.moq);
      return {
        label: c.label,
        slugBase: c.slugBase,
        items: c.items,
        subLabels: [...c.subSet],
        minPrice: prices.length ? Math.min(...prices) : 0,
        maxPrice: prices.length ? Math.max(...prices) : 0,
        minMoq: moqs.length ? Math.min(...moqs) : 5,
        maxMoq: moqs.length ? Math.max(...moqs) : 5,
      };
    });

  // Group into Brands
  const brandMap = new Map();
  for (const item of enriched) {
    if (!brandMap.has(item.brand)) {
      brandMap.set(item.brand, { brand: item.brand, items: [], catSet: new Set() });
    }
    const b = brandMap.get(item.brand);
    b.items.push(item);
    b.catSet.add(item.catLabel);
  }
  const brands = [...brandMap.values()]
    .sort((a, b) => {
      if (a.brand === "YAGA OEM") return 1;
      if (b.brand === "YAGA OEM") return -1;
      return b.items.length - a.items.length || a.brand.localeCompare(b.brand);
    })
    .map((b) => {
      const prices = b.items.map((x) => x.price).filter((n) => n > 0);
      return {
        brand: b.brand,
        items: b.items,
        categories: [...b.catSet],
        minPrice: prices.length ? Math.min(...prices) : 0,
      };
    });

  const generatedDateStr = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const html = buildCatalogHtml({ items: enriched, categories, brands, generatedDateStr });

  const outPdfFile = IS_TAMIL ? "yaga-wholesale-catalog-ta.pdf" : "yaga-wholesale-catalog.pdf";
  const outPdfPath = path.join(PROJECT_ROOT, "public", outPdfFile);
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
      const coverPng = path.join(PROJECT_ROOT, "reel-studio", "out", "ws_pdf_cover.png");
      await fs.mkdir(path.dirname(coverPng), { recursive: true });
      await page.screenshot({ path: coverPng });
      console.log(`[wholesale-pdf] Saved cover preview -> ${coverPng}`);
    }

    await page.pdf({
      path: outPdfPath,
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate:
        '<div style="width:100%;font-size:8px;color:#64748b;padding:0 11mm;display:flex;justify-content:space-between;font-family:sans-serif;"><span>YAGA MOBILES WHOLESALE · B2B RATE LIST</span><span>MOQ: 5 Pcs · Above ₹5,000: Extra 5% Offer · Free TN Delivery</span></div>',
      footerTemplate:
        '<div style="width:100%;font-size:8px;color:#64748b;padding:0 11mm;display:flex;justify-content:space-between;font-family:sans-serif;"><span>WhatsApp Order: +91 97876 08569 · yagagroup.vercel.app/yagawholesale</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
    });

    const stat = await fs.stat(outPdfPath);
    console.log(
      `[wholesale-pdf] Generated ${outPdfPath} (${(stat.size / (1024 * 1024)).toFixed(2)} MB, ${enriched.length} SKUs, ${categories.length} categories, ${brands.length} brands)`
    );

    if (SHOULD_UPLOAD && process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
      const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
      const apiKey = process.env.CLOUDINARY_API_KEY;
      const apiSecret = process.env.CLOUDINARY_API_SECRET;
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = "yaga-wholesale";
      const publicId = `${IS_TAMIL ? "yaga_wholesale_catalog_ta" : "yaga_wholesale_catalog"}_${timestamp}`;
      const signStr = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
      const signature = crypto.createHash("sha1").update(signStr).digest("hex");

      const pdfBytes = await fs.readFile(outPdfPath);
      const form = new FormData();
      form.append(
        "file",
        new Blob([pdfBytes], { type: "application/pdf" }),
        IS_TAMIL ? "YAGA-Mobiles-Wholesale-Catalog-Tamil.pdf" : "YAGA-Mobiles-Wholesale-Catalog.pdf"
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
        const rtdbMetaKey = IS_TAMIL ? "catalogPdfTa" : "catalogPdf";
        await fetch(`${rtdbBase}/wholesale/marketing/${rtdbMetaKey}.json${authSuffix}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: upJson.secure_url,
            skuCount: enriched.length,
            categoryCount: categories.length,
            brandCount: brands.length,
            sizeBytes: stat.size,
            updatedAt: Date.now(),
          }),
        });
        console.log(`[wholesale-pdf] Uploaded to Cloudinary & RTDB: ${upJson.secure_url}`);
      } else {
        console.warn("[wholesale-pdf] Cloudinary upload skipped:", upJson?.error?.message || upRes.status);
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[wholesale-pdf] Failed:", err);
  process.exit(1);
});
