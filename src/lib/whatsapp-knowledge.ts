import { digitalServices, divisionInfo } from "@/lib/data";
import { BUNDLE_KITS, FAQ_ITEMS, MOBILES_BRANDS } from "@/lib/mobiles";
import {
  fetchActiveProducts,
  type FirebaseProduct,
  type Lang,
} from "@/lib/whatsapp-bot";

const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app";
const STORE_PHONE = "+91 97876 08569";
const CACHE_TTL_MS = 60_000;

export interface KnowledgeWholesaleTier {
  tier: string;
  minQty: number;
  price: number;
}

export interface KnowledgeProduct {
  id: string;
  source: "hot_deals" | "wholesale" | "supabase";
  division: "hot_deals" | "wholesale" | "mobiles" | "jewellery" | "digital";
  name: string;
  name_ta?: string;
  name_hi?: string;
  category: string;
  description?: string;
  description_ta?: string;
  price: number;
  wholesalePrice?: number;
  wholesaleTiers?: KnowledgeWholesaleTier[];
  stockQty?: number;
  mrp?: number;
  hasImage?: boolean;
  imageVersion?: string | number;
  imageUrl?: string;
  pack_size?: string;
  moq?: number | string;
  url: string;
}

export interface WholeSiteKnowledge {
  loadedAt: number;
  hotDeals: KnowledgeProduct[];
  wholesale: KnowledgeProduct[];
  supabaseCatalog: KnowledgeProduct[];
  allProducts: KnowledgeProduct[];
  hotDealsCategories: Array<{ name: string; count: number }>;
  wholesaleCategories: Array<{ name: string; count: number }>;
}

export const DIGITAL_PACKAGES = [
  { name: "AI Reels & Posters (30s Cinema V5 + Tamil Voice)", price: "₹499 / reel" },
  { name: "Daily Auto-Posting (2× Daily IG · FB · WhatsApp)", price: "Custom / Package" },
  { name: "Social & YouTube Packs (5 AI Reels + 5 Posts + IG/FB/YouTube)", price: "₹2,500 · ₹4,999" },
  { name: "WhatsApp API Bot (24/7 Official Cloud AI + Tamil + Orders)", price: "Starting ₹4,999" },
  { name: "AI Voice Calling (Auto Order & Lead Callback)", price: "Custom Quote" },
  { name: "Meta Ads & Auto-DM (CAPI Tracking + Catalog + Comment Bot)", price: "Custom Budget" },
  { name: "Google Ads & SEO Setup (Search Ads + On-Page SEO + Local)", price: "₹4,499 / setup" },
  { name: "Websites & Basic Store (Portfolio / Basic E-Commerce ₹2,999 · Company ₹6,999)", price: "₹2,999 · ₹6,999" },
  { name: "Online Store & B2B (Full E-Commerce + Wholesale + Admin)", price: "₹14,999+" },
] as const;

let cachedKnowledge: WholeSiteKnowledge | null = null;

/** Clears cached site knowledge (used by automated offline tests). */
export function clearKnowledgeCache(): void {
  cachedKnowledge = null;
}

function mapFirebaseProduct(
  p: FirebaseProduct,
  source: "hot_deals" | "wholesale"
): KnowledgeProduct {
  const category = p.category || (source === "wholesale" ? "Wholesale" : "General");
  const base = source === "wholesale" ? `${SITE_ORIGIN}/yagawholesale` : `${SITE_ORIGIN}/yaga-hot-deals`;
  return {
    id: p.id,
    source,
    division: source,
    name: p.name,
    name_ta: p.name_ta,
    name_hi: p.name_hi,
    category,
    description: p.description,
    description_ta: p.description_ta,
    price: Number(p.price) || 0,
    mrp: Number(p.mrp) || 0,
    hasImage: p.hasImage,
    imageVersion: p.imageVersion,
    ...(p.hasImage
      ? {
          imageUrl: `${SITE_ORIGIN}/api/meta/image/${encodeURIComponent(p.id)}?v=${encodeURIComponent(String(p.imageVersion || "1"))}${source === "wholesale" ? "&shop=wholesale" : ""}`,
        }
      : {}),
    pack_size: p.pack_size,
    moq: p.moq,
    url: `${base}?category=${encodeURIComponent(category)}`,
  };
}

interface SupabaseCatalogueRow {
  id: string;
  division_id: string;
  category_id?: string | null;
  name: string;
  slug?: string | null;
  short_description?: string | null;
  description?: string | null;
  retail_price?: number | null;
  wholesale_price?: number | null;
  compare_at_price?: number | null;
  stock_quantity?: number | null;
  image_urls?: string[] | null;
  status?: string | null;
}

interface SupabaseCategoryRow {
  id: string;
  name: string;
}

interface SupabaseVariantRow {
  id: string;
  product_id: string;
  stock_quantity?: number | null;
  is_active?: boolean | null;
  image_url?: string | null;
}

interface SupabaseWholesalePriceRow {
  product_variant_id: string;
  tier?: string | null;
  min_quantity?: number | null;
  price?: number | null;
}

async function fetchSupabaseCatalogProducts(): Promise<KnowledgeProduct[]> {
  const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!supaUrl || !anonKey) return [];

  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
  };

  try {
    const [prodRes, catRes, varRes, wsSlabRes] = await Promise.all([
      fetch(
        `${supaUrl}/rest/v1/catalogue_products?select=id,division_id,category_id,name,slug,short_description,description,retail_price,wholesale_price,compare_at_price,stock_quantity,image_urls,status&limit=150`,
        { headers, cache: "no-store" }
      ),
      fetch(`${supaUrl}/rest/v1/categories?select=id,name&limit=100`, {
        headers,
        cache: "no-store",
      }),
      fetch(
        `${supaUrl}/rest/v1/product_variants?select=id,product_id,stock_quantity,is_active,image_url&limit=300`,
        { headers, cache: "no-store" }
      ).catch(() => null),
      fetch(
        `${supaUrl}/rest/v1/wholesale_prices?select=product_variant_id,tier,min_quantity,price&limit=400`,
        { headers, cache: "no-store" }
      ).catch(() => null),
    ]);

    if (!prodRes.ok) return [];
    const rows = (await prodRes.json()) as SupabaseCatalogueRow[];
    if (!Array.isArray(rows)) return [];

    const catMap = new Map<string, string>();
    if (catRes.ok) {
      const cats = (await catRes.json()) as SupabaseCategoryRow[];
      if (Array.isArray(cats)) {
        for (const c of cats) {
          if (c?.id && c?.name) catMap.set(c.id, c.name);
        }
      }
    }

    const variantStockByProd = new Map<string, number>();
    const variantImageByProd = new Map<string, string>();
    const prodIdByVariant = new Map<string, string>();
    if (varRes?.ok) {
      const vars = (await varRes.json().catch(() => null)) as SupabaseVariantRow[] | null;
      if (Array.isArray(vars)) {
        for (const v of vars) {
          if (!v?.id || !v?.product_id || v.is_active === false) continue;
          prodIdByVariant.set(v.id, v.product_id);
          const qty = Math.max(0, Number(v.stock_quantity) || 0);
          variantStockByProd.set(v.product_id, (variantStockByProd.get(v.product_id) || 0) + qty);
          if (typeof v.image_url === "string" && /^https?:\/\//i.test(v.image_url) && !variantImageByProd.has(v.product_id)) {
            variantImageByProd.set(v.product_id, v.image_url.trim());
          }
        }
      }
    }

    const tiersByProd = new Map<string, KnowledgeWholesaleTier[]>();
    if (wsSlabRes?.ok) {
      const slabs = (await wsSlabRes.json().catch(() => null)) as SupabaseWholesalePriceRow[] | null;
      if (Array.isArray(slabs)) {
        for (const s of slabs) {
          const pid = s?.product_variant_id ? prodIdByVariant.get(s.product_variant_id) : undefined;
          const price = Number(s?.price) || 0;
          const minQty = Number(s?.min_quantity) || 0;
          if (!pid || price <= 0 || minQty <= 0) continue;
          const arr = tiersByProd.get(pid) || [];
          arr.push({ tier: String(s.tier || "dealer"), minQty, price });
          tiersByProd.set(pid, arr);
        }
      }
    }

    return rows
      .filter((r) => r && r.id && r.name && (!r.status || /^(published|active)$/i.test(r.status)))
      .map((r) => {
        const division =
          r.division_id === "jewellery" || r.division_id === "digital"
            ? r.division_id
            : "mobiles";
        const catName =
          (r.category_id && catMap.get(r.category_id)) ||
          (division === "jewellery" ? "Jewellery" : "Mobiles & Accessories");
        const slugPath = r.slug ? `/products/${encodeURIComponent(r.slug)}` : "";
        const rawTiers = (tiersByProd.get(r.id) || []).sort((a, b) => a.minQty - b.minQty);
        const lowestSlab = rawTiers[0];
        const wholesalePrice = Number(r.wholesale_price) || lowestSlab?.price || 0;
        const retailPrice = Number(r.retail_price) || 0;
        const variantStock = variantStockByProd.get(r.id);
        const stockQty =
          variantStock !== undefined
            ? variantStock
            : r.stock_quantity !== undefined && r.stock_quantity !== null
            ? Math.max(0, Number(r.stock_quantity) || 0)
            : undefined;
        const primaryImg =
          (Array.isArray(r.image_urls)
            ? r.image_urls.find((u) => typeof u === "string" && /^https?:\/\//i.test(u))
            : undefined)?.trim() ||
          variantImageByProd.get(r.id) ||
          undefined;
        return {
          id: r.id,
          source: "supabase",
          division,
          name: r.name.trim(),
          category: catName,
          description: r.short_description || r.description || undefined,
          price: retailPrice > 0 ? retailPrice : wholesalePrice,
          ...(wholesalePrice > 0 ? { wholesalePrice } : {}),
          ...(rawTiers.length > 0 ? { wholesaleTiers: rawTiers.slice(0, 4) } : {}),
          ...(lowestSlab ? { moq: lowestSlab.minQty } : {}),
          ...(stockQty !== undefined ? { stockQty } : {}),
          ...(primaryImg ? { hasImage: true, imageUrl: primaryImg } : {}),
          mrp: Number(r.compare_at_price) || 0,
          url: `${SITE_ORIGIN}/${division}${slugPath}`,
        };
      });
  } catch {
    return [];
  }
}

function summarizeCategories(list: KnowledgeProduct[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const p of list) {
    counts.set(p.category, (counts.get(p.category) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Loads live product/service knowledge across Firebase Hot Deals, Firebase Wholesale,
 * Supabase Mobiles & Jewellery, and Yaga Digital Nexus (with a 60s in-memory cache).
 */
export async function getWholeSiteKnowledge(options?: {
  forceRefresh?: boolean;
}): Promise<WholeSiteKnowledge> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedKnowledge && now - cachedKnowledge.loadedAt < CACHE_TTL_MS) {
    return cachedKnowledge;
  }

  const [retailRes, wholesaleRes, supaRes] = await Promise.allSettled([
    fetchActiveProducts(false),
    fetchActiveProducts(true),
    fetchSupabaseCatalogProducts(),
  ]);

  const hotDeals =
    retailRes.status === "fulfilled"
      ? retailRes.value.map((p) => mapFirebaseProduct(p, "hot_deals"))
      : [];
  const wholesale =
    wholesaleRes.status === "fulfilled"
      ? wholesaleRes.value.map((p) => mapFirebaseProduct(p, "wholesale"))
      : [];
  const supabaseCatalog = supaRes.status === "fulfilled" ? supaRes.value : [];

  const result: WholeSiteKnowledge = {
    loadedAt: now,
    hotDeals,
    wholesale,
    supabaseCatalog,
    allProducts: [...hotDeals, ...supabaseCatalog, ...wholesale],
    hotDealsCategories: summarizeCategories(hotDeals),
    wholesaleCategories: summarizeCategories(wholesale),
  };

  if (hotDeals.length > 0 || wholesale.length > 0 || supabaseCatalog.length > 0) {
    cachedKnowledge = result;
  }
  return result;
}

const MOBILE_WHOLESALE_CATEGORY_RE =
  /(charger|cable|keypad|earbud|neckband|bluetooth|speaker|battery|power\s*bank|headset|memory\s*card|pendrive|temper|glass|stand|adapter|otg|aux|protector|watch|receiver|microphone|soundbar|mobile|phone)/i;

const QUERY_STOP_WORDS = new Set([
  "hi",
  "hello",
  "hey",
  "vanakkam",
  "vanakam",
  "namaste",
  "please",
  "kindly",
  "pls",
  "plz",
  "price",
  "rate",
  "rates",
  "cost",
  "how",
  "much",
  "is",
  "are",
  "the",
  "a",
  "an",
  "for",
  "of",
  "at",
  "in",
  "on",
  "to",
  "with",
  "and",
  "or",
  "show",
  "give",
  "send",
  "tell",
  "share",
  "provide",
  "me",
  "i",
  "we",
  "you",
  "your",
  "our",
  "my",
  "want",
  "need",
  "looking",
  "under",
  "below",
  "above",
  "less",
  "than",
  "max",
  "rs",
  "inr",
  "rupees",
  "product",
  "products",
  "item",
  "items",
  "list",
  "range",
  "available",
  "avail",
  "stock",
  "what",
  "which",
  "any",
  "do",
  "have",
  "about",
  "details",
  "detail",
  "info",
  "information",
  "services",
  "service",
  "top",
  "best",
  "model",
  "models",
  "type",
  "types",
  "variety",
  "varieties",
  "collection",
  "collections",
  "category",
  "categories",
  "brand",
  "brands",
  "order",
  "buy",
  "book",
  "check",
  "tamil",
  "hindi",
  "english",
  "tanglish",
  "respond",
  "reply",
  "answer",
  "wholesale",
  "wholesales",
  "retail",
  "bulk",
  "dealer",
  "dealers",
  "reseller",
  "shopkeeper",
  "moq",
  "yaga",
  "group",
  "mart",
  "namma",
  "unga",
  "ungalukku",
  "irukka",
  "irukuma",
  "irukkuma",
  "kidaikuma",
  "kedakkuma",
  "kidaikkuma",
  "venum",
  "vendum",
  "sollunga",
  "sollu",
  "enna",
  "ennenna",
  "evlo",
  "evalo",
  "epdi",
  "eppo",
  "patti",
  "pathu",
  "konjam",
  "vera",
  "other",
  "another",
  "else",
  "more",
  "sir",
  "madam",
  "bro",
  "photo",
  "photos",
  "image",
  "images",
  "pic",
  "pics",
  "picture",
  "pictures",
  "direct",
  "email",
  "mail",
  "விலை",
  "ரேட்",
  "என்ன",
  "என்னென்ன",
  "எவ்வளவு",
  "பொருள்",
  "பொருட்கள்",
  "பட்டியல்",
  "விவரம்",
  "பத்தி",
  "இருக்கா",
  "கிடைக்குமா",
  "வேணும்",
  "சொல்லுங்க",
  "மாதிரி",
  "மொத்த",
  "ஹோல்சேல்",
  "விற்பனை",
  "வேற",
  "மத்த",
  "विवरण",
  "लिस्ट",
]);

const COMMERCE_SYNONYMS: Record<string, string[]> = {
  light: ["serial", "star", "lamp", "bulb", "torch"],
  lights: ["serial", "star", "lamp", "bulb", "torch"],
  lighting: ["serial", "star", "lamp", "bulb"],
  earphone: ["earbuds", "neckband", "headset"],
  earphones: ["earbuds", "neckband", "headset"],
  headphone: ["earbuds", "neckband", "headset"],
  headphones: ["earbuds", "neckband", "headset"],
  airpods: ["earbuds"],
  pods: ["earbuds"],
  earpod: ["earbuds"],
  earpods: ["earbuds"],
  tws: ["earbuds"],
  valayal: ["bangles"],
  valayalgal: ["bangles"],
  kammal: ["earring", "jhumka", "jewel"],
  jhumka: ["earring", "jewel"],
  earring: ["jhumka", "jewel", "necklace"],
  earrings: ["jhumka", "jewel", "necklace"],
  gift: ["frame", "combo", "watch", "toy"],
  gifts: ["frame", "combo", "watch", "toy"],
  present: ["frame", "combo", "watch"],
  smartwatch: ["watch"],
  mobile: ["keypad", "phone", "smartphone"],
  mobiles: ["keypad", "phone", "smartphone"],
  charger: ["adapter", "travel", "car"],
  chargers: ["adapter", "travel", "car"],
  cable: ["data", "aux", "otg", "type"],
  cables: ["data", "aux", "otg", "type"],
  powerbank: ["power", "bank"],
  temper: ["glass"],
  tempered: ["temper", "glass"],
  memory: ["card", "sd"],
  pendrive: ["pen", "drive", "flash"],
  சார்ஜர்: ["charger", "adapter", "travel", "car"],
  நெக்பேண்ட்: ["neckband", "earbuds"],
  இயர்பட்ஸ்: ["earbuds", "tws"],
  கேபிள்: ["cable", "data", "aux", "otg"],
  வயர்லெஸ்: ["wireless"],
  இயர்போன்: ["earbuds", "neckband", "headset"],
  ஹெட்செட்: ["headset", "neckband", "earbuds"],
  பவர்: ["power", "bank"],
  பேங்க்: ["bank", "power"],
  பேட்டரி: ["battery"],
  ஸ்பீக்கர்: ["speaker", "bluetooth", "soundbar"],
  ப்ளூடூத்: ["bluetooth", "speaker", "earbuds", "neckband"],
  கீபேட்: ["keypad", "phone"],
  மொபைல்: ["mobile", "keypad", "phone", "smartphone"],
  போன்: ["phone", "keypad", "smartphone"],
  டெம்பர்: ["temper", "glass"],
  வாட்ச்: ["watch", "smartwatch"],
  ஸ்மார்ட்வாட்ச்: ["smart", "watch"],
  வளையல்: ["bangles"],
  கம்மல்: ["earring", "jhumka", "jewel"],
  நகை: ["jewel", "jewels", "necklace", "bangles"],
  நகைகள்: ["jewel", "jewels", "necklace", "bangles"],
  நெக்லஸ்: ["necklace"],
  diwali: ["serial", "christmas", "chirstmas", "bangles"],
  ads: ["digital", "nexus"],
  marketing: ["digital", "nexus"],
  website: ["digital", "nexus"],
};

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWholeWord(text: string, token: string): boolean {
  if (!text || !token) return false;
  if (token.length <= 2) {
    return new RegExp(`(?:^|[^\\p{L}\\p{M}\\p{N}])${escapeRegex(token)}(?=$|[^\\p{L}\\p{M}\\p{N}])`, "iu").test(
      text
    );
  }
  return new RegExp(
    `(?:^|[^\\p{L}\\p{M}\\p{N}])${escapeRegex(token)}(?:s|es)?(?=$|[^\\p{L}\\p{M}\\p{N}])`,
    "iu"
  ).test(text);
}

export function extractQueryTokens(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

  const out: string[] = [];
  for (const w of cleaned) {
    if (QUERY_STOP_WORDS.has(w)) continue;
    if (/^\d+$/.test(w)) continue;
    if (w === "christmas" || w === "xmas") {
      out.push("christmas", "chirstmas");
      continue;
    }
    if (w === "jewels" || w === "jewellery" || w === "jewelry") {
      out.push("jewel", "jewels", "jewellery", "necklace", "bangles");
      continue;
    }
    if (w === "tream" || w === "treams") {
      out.push("tream", "treams");
      continue;
    }
    out.push(w);
    if (w.endsWith("s") && w.length > 3) {
      out.push(w.slice(0, -1));
    }
  }
  return [...new Set(out)];
}

export function extractPriceCeiling(query: string): number | null {
  const m = query.match(
    /(?:under|below|less\s+than|max|<|upto|up\s+to|within|kulla)\s*(?:rs\.?|₹)?\s*(\d{2,6})/i
  );
  return m ? Number(m[1]) : null;
}

export interface CatalogSearchMeta {
  products: KnowledgeProduct[];
  coreTokens: string[];
  allCoreTokensMatched: boolean;
  exactMatch: boolean;
  matchedPrimaryGroups: number;
  conceptGroupCount: number;
  topScore: number;
}

/**
 * Picks a diverse sample across YAGA MOBILES Wholesale categories (Chargers, Cables,
 * Earbuds, Neckbands, Keypad Phones, Speakers, Batteries, Power Banks, etc.) so
 * wholesale overviews never show random non-mobile items at the top.
 */
export function pickDiverseMobileWholesaleItems(
  knowledge: WholeSiteKnowledge,
  limit = 6
): KnowledgeProduct[] {
  const supaWs = knowledge.supabaseCatalog.filter(
    (p) => p.division === "mobiles" && (Number(p.wholesalePrice) || 0) > 0
  );
  const combined = [
    ...supaWs,
    ...knowledge.wholesale.filter((p) =>
      MOBILE_WHOLESALE_CATEGORY_RE.test(`${p.category} ${p.name}`)
    ),
    ...knowledge.wholesale,
  ];
  const out: KnowledgeProduct[] = [];
  const usedIds = new Set<string>();
  const usedCategories = new Set<string>();

  for (const p of combined) {
    if (out.length >= limit) break;
    const key = `${p.source}:${p.id}`;
    const catKey = (p.category || "").toLowerCase();
    if (usedIds.has(key) || (catKey && usedCategories.has(catKey))) continue;
    usedIds.add(key);
    if (catKey) usedCategories.add(catKey);
    out.push(p);
  }
  for (const p of combined) {
    if (out.length >= limit) break;
    const key = `${p.source}:${p.id}`;
    if (usedIds.has(key)) continue;
    usedIds.add(key);
    out.push(p);
  }
  return out;
}

/** Word-boundary + synonym catalog search returning both results and strict exactMatch confidence. */
export function searchWholeSiteCatalogWithMeta(
  query: string,
  knowledge: WholeSiteKnowledge,
  options?: { scope?: "all" | "wholesale" | "retail"; limit?: number }
): CatalogSearchMeta {
  const scope = options?.scope || "all";
  const limit = options?.limit || 5;
  const supabaseMobilesWholesale = knowledge.supabaseCatalog.filter(
    (p) => p.division === "mobiles" && (Number(p.wholesalePrice) || 0) > 0
  );
  const pool =
    scope === "wholesale"
      ? [...knowledge.wholesale, ...supabaseMobilesWholesale]
      : scope === "retail"
      ? [...knowledge.hotDeals, ...knowledge.supabaseCatalog]
      : knowledge.allProducts;

  const maxPrice = extractPriceCeiling(query);
  const filtered =
    maxPrice !== null
      ? pool.filter((p) => p.price > 0 && p.price <= maxPrice)
      : pool;

  const coreTokens = extractQueryTokens(query);
  if (coreTokens.length === 0) {
    if (maxPrice !== null) {
      return {
        products: [...filtered].sort((a, b) => a.price - b.price).slice(0, limit),
        coreTokens: [],
        allCoreTokensMatched: true,
        exactMatch: true,
        matchedPrimaryGroups: 0,
        conceptGroupCount: 0,
        topScore: 1,
      };
    }
    if (scope === "wholesale") {
      const diverse = pickDiverseMobileWholesaleItems(knowledge, limit);
      return {
        products: diverse,
        coreTokens: [],
        allCoreTokensMatched: true,
        exactMatch: diverse.length > 0,
        matchedPrimaryGroups: 0,
        conceptGroupCount: 0,
        topScore: diverse.length > 0 ? 4 : 0,
      };
    }
    return {
      products: [],
      coreTokens: [],
      allCoreTokensMatched: false,
      exactMatch: false,
      matchedPrimaryGroups: 0,
      conceptGroupCount: 0,
      topScore: 0,
    };
  }

  // Group normalized token variants (e.g. "christmas"/"chirstmas", "light"/"lights") as logical concepts
  const rawWords = query
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !QUERY_STOP_WORDS.has(w) && !/^\d+$/.test(w));

  const conceptGroups: Array<{ primary: string[]; synonyms: string[]; isNonAscii: boolean }> = [];
  for (const w of rawWords) {
    const isNonAscii = /[^\x00-\x7F]/.test(w);
    if (w === "christmas" || w === "xmas") {
      conceptGroups.push({ primary: ["christmas", "chirstmas"], synonyms: [], isNonAscii });
    } else if (w === "jewels" || w === "jewellery" || w === "jewelry") {
      conceptGroups.push({
        primary: ["jewel", "jewels", "jewellery", "necklace", "bangles"],
        synonyms: [],
        isNonAscii,
      });
    } else if (w === "tream" || w === "treams") {
      conceptGroups.push({ primary: ["tream", "treams"], synonyms: [], isNonAscii });
    } else {
      const base = w.endsWith("s") && w.length > 3 ? [w, w.slice(0, -1)] : [w];
      conceptGroups.push({
        primary: base,
        synonyms: COMMERCE_SYNONYMS[w] || COMMERCE_SYNONYMS[base[base.length - 1]] || [],
        isNonAscii,
      });
    }
  }

  const scored = filtered
    .map((p) => {
      const nameLow = p.name.toLowerCase();
      const catLow = p.category.toLowerCase();
      const hay = [nameLow, p.name_ta, p.name_hi, catLow, p.description, p.description_ta]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      let score = 0;
      let matchedGroups = 0;
      let matchedPrimaryGroups = 0;

      for (const grp of conceptGroups) {
        let hitPrimary = false;
        for (const t of grp.primary) {
          if (hasWholeWord(nameLow, t)) {
            score += 6;
            hitPrimary = true;
            break;
          }
          if (hasWholeWord(catLow, t)) {
            score += 3;
            hitPrimary = true;
            break;
          }
          if (hasWholeWord(hay, t)) {
            score += 2;
            hitPrimary = true;
            break;
          }
        }
        if (hitPrimary) {
          matchedGroups += 1;
          matchedPrimaryGroups += 1;
          continue;
        }
        for (const syn of grp.synonyms) {
          if (hasWholeWord(nameLow, syn) || hasWholeWord(catLow, syn)) {
            score += grp.isNonAscii ? 5 : 2;
            matchedGroups += 1;
            if (grp.isNonAscii) matchedPrimaryGroups += 1;
            break;
          }
          if (hasWholeWord(hay, syn)) {
            score += grp.isNonAscii ? 2 : 1;
            matchedGroups += 1;
            if (grp.isNonAscii) matchedPrimaryGroups += 1;
            break;
          }
        }
      }

      if (scope === "all" && p.source !== "wholesale" && score > 0) score += 0.5;
      return {
        product: p,
        score,
        matchedGroups,
        matchedPrimaryGroups,
      };
    })
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.matchedPrimaryGroups - a.matchedPrimaryGroups ||
        b.matchedGroups - a.matchedGroups ||
        b.score - a.score ||
        a.product.price - b.product.price
    );

  const top = scored[0];
  const allPrimaryMatched = Boolean(
    top &&
      conceptGroups.length > 0 &&
      top.matchedPrimaryGroups >= conceptGroups.length
  );
  const singleConceptSynonymMatched = Boolean(
    top && conceptGroups.length === 1 && top.matchedGroups >= 1 && top.score >= 2
  );
  const exactMatch = Boolean(
    top && (allPrimaryMatched || singleConceptSynonymMatched)
  );

  // Broad "mobile wholesale accessories" queries have only generic mobile tokens; show diverse mobile wholesale items if few matched
  if (
    scope === "wholesale" &&
    conceptGroups.length === 1 &&
    /^(mobile|mobiles|phone|phones|accessories|accessory)$/i.test(rawWords[0] || "") &&
    scored.length < limit
  ) {
    const existingKeys = new Set(scored.map((s) => `${s.product.source}:${s.product.id}`));
    const extras = pickDiverseMobileWholesaleItems(knowledge, limit).filter(
      (p) => !existingKeys.has(`${p.source}:${p.id}`)
    );
    const merged = [...scored.map((x) => x.product), ...extras].slice(0, limit);
    return {
      products: merged,
      coreTokens,
      allCoreTokensMatched: merged.length > 0,
      exactMatch: merged.length > 0,
      matchedPrimaryGroups: top?.matchedPrimaryGroups || 0,
      conceptGroupCount: conceptGroups.length,
      topScore: top?.score || 3,
    };
  }

  return {
    products: scored.slice(0, limit).map((x) => x.product),
    coreTokens,
    allCoreTokensMatched: allPrimaryMatched,
    exactMatch,
    matchedPrimaryGroups: top?.matchedPrimaryGroups || 0,
    conceptGroupCount: conceptGroups.length,
    topScore: top?.score || 0,
  };
}

/** Searches across Hot Deals, Wholesale, and Supabase (Mobiles + Jewellery) together. */
export function searchWholeSiteCatalog(
  query: string,
  knowledge: WholeSiteKnowledge,
  options?: { scope?: "all" | "wholesale" | "retail"; limit?: number }
): KnowledgeProduct[] {
  return searchWholeSiteCatalogWithMeta(query, knowledge, options).products;
}

/** Matches bundle kits in src/lib/mobiles.ts ("Car Kit", "Power Kit", "Audio Kit"). */
export function findMatchingBundleKits(query: string) {
  const q = query.toLowerCase();
  if (/\b(kit|bundle|combo\s*kit)\b/i.test(q)) {
    const specific = BUNDLE_KITS.filter((k) => q.includes(k.name.toLowerCase().split(" ")[0]));
    return specific.length > 0 ? specific : BUNDLE_KITS;
  }
  return BUNDLE_KITS.filter((k) => q.includes(k.name.toLowerCase()));
}

function formatInrSimple(val: number): string {
  return `₹${(Number(val) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function formatKnowledgeProductLine(
  p: KnowledgeProduct,
  index: number,
  lang: Lang
): string {
  const title =
    lang === "ta" && p.name_ta
      ? p.name_ta
      : lang === "hi" && p.name_hi
      ? p.name_hi
      : p.name;
  const priceText = p.price > 0 ? formatInrSimple(p.price) : "Ask for quote";
  const mrpDiscount =
    p.mrp && p.mrp > p.price && p.price > 0
      ? ` (MRP ${formatInrSimple(p.mrp)}, ${Math.round((1 - p.price / p.mrp) * 100)}% OFF)`
      : "";
  const wsMeta =
    p.source === "wholesale" && (p.pack_size || p.moq)
      ? ` · 📦 ${p.pack_size || "Bulk"}${p.moq ? ` (MOQ ${p.moq})` : ""}`
      : p.stockQty !== undefined && p.stockQty > 0
      ? ` · 📦 ${p.stockQty} in stock`
      : "";
  const slabLine =
    p.wholesaleTiers && p.wholesaleTiers.length > 0
      ? ` | Bulk: ${p.wholesaleTiers.map((t) => `${t.minQty}+ pcs ${formatInrSimple(t.price)}`).join(", ")}`
      : p.wholesalePrice && p.wholesalePrice > 0 && p.source !== "wholesale"
      ? ` | Wholesale: ${formatInrSimple(p.wholesalePrice)}`
      : "";
  return `${index + 1}. *${title}*${wsMeta}\n   💰 *${priceText}*${mrpDiscount}${slabLine}\n   🔗 ${p.url}`;
}

/** Localized reply covering Yaga Digital Nexus services & exact INR pricing. */
export function buildDigitalNexusReply(lang: Lang): string {
  const pkgLines = DIGITAL_PACKAGES.map((p) => `• *${p.name}* — ${p.price}`).join("\n");
  const serviceSummary = digitalServices.slice(0, 9).join(", ");
  const urls = `${SITE_ORIGIN}/digital-marketing\n🌐 ${SITE_ORIGIN}/digital`;

  if (lang === "ta") {
    return (
      `✧ *YAGA DIGITAL NEXUS — டிஜிட்டல் மார்க்கெட்டிங் & வெப்சைட் சேவைகள்*\n\n` +
      `${pkgLines}\n\n` +
      `📌 மேலும்: ${serviceSummary}\n\n` +
      `🔗 விவரங்கள் & மாதிரிகள்:\n${urls}\n\n` +
      `உங்கள் வணிகத் தேவையைப் பகிரவும் அல்லது *"agent"* என அனுப்பவும் (${STORE_PHONE}).`
    );
  }
  if (lang === "hi") {
    return (
      `✧ *YAGA DIGITAL NEXUS — डिजिटल मार्केटिंग और वेबसाइट सेवाएँ*\n\n` +
      `${pkgLines}\n\n` +
      `📌 अन्य सेवाएँ: ${serviceSummary}\n\n` +
      `🔗 पूरा विवरण देखें:\n${urls}\n\n` +
      `अपनी आवश्यकता लिखें या हमारी टीम से बात करने के लिए *"agent"* भेजें (${STORE_PHONE}).`
    );
  }
  return (
    `✧ *YAGA DIGITAL NEXUS — Digital Marketing & Website Services*\n\n` +
    `${pkgLines}\n\n` +
    `📌 Services: ${serviceSummary}, and more.\n\n` +
    `🔗 View packages & request a campaign:\n${urls}\n\n` +
    `Tell us what you need or reply *"agent"* (${STORE_PHONE}).`
  );
}

/** Localized reply for Return Policy, Warranty, Shipping Charges, COD & Mobiles Brands. */
export function buildPoliciesAndFaqReply(lang: Lang, query: string): string {
  const q = query.toLowerCase();
  const isReturnOrWarranty =
    /\b(return|refund|replace|exchange|warranty|guarantee)\b/i.test(q) ||
    /(ரிட்டர்ன்|வாரண்டி|வாபसी|वापसी|वारंटी)/.test(q);
  const isBrandQuery = /\b(brand|brands|vivo|oppo|realme|redmi|samsung|apple|boat|noise|oneplus|anker|treams)\b/i.test(q);

  if (lang === "ta") {
    if (isReturnOrWarranty) {
      return (
        `🛡️ *YAGA'S MART வாரண்டி & ரிட்டர்ன் கொள்கை*\n\n` +
        `• *வாரண்டி:* அனைத்துப் பொருட்களுக்கும் உற்பத்தியாளர் வாரண்டி (பொதுவாக 1 வருடம்)\n` +
        `• *ரிட்டர்ன்:* டெலிவரி நாளிலிருந்து *3 நாட்கள் Return / Replacement* வசதி\n` +
        `• உதவிக்கு Order ID-உடன் *"agent"* என அனுப்பவும் (${STORE_PHONE}).`
      );
    }
    return (
      `📍 *YAGA GROUP கடை, டெலிவரி & பிராண்டுகள்*\n` +
      `SMK காம்ப்ளக்ஸ், செந்துறை, நத்தம் தாலுக்கா, திண்டுக்கல் – 624403\n\n` +
      `🚚 ₹499 மேல் *இலவச டெலிவரி* (₹499-க்கு கீழ் ₹60 நிலையான கட்டணம்)\n` +
      `💵 Cash on Delivery (COD) இந்தியா முழுவதும் உள்ளது\n` +
      `🔄 3 நாட்கள் Return/Replacement · 🛡️ 1 வருட வாரண்டி\n` +
      (isBrandQuery ? `📱 பிராண்டுகள்: ${MOBILES_BRANDS.join(", ")}, Apple, Samsung, boAt\n` : "") +
      `📞 *${STORE_PHONE}* · 🌐 ${SITE_ORIGIN}/mobiles`
    );
  }

  if (lang === "hi") {
    if (isReturnOrWarranty) {
      return (
        `🛡️ *YAGA'S MART वारंटी और रिटर्न नीति*\n\n` +
        `• *वारंटी:* सभी उत्पादों पर मैन्युफैक्चरर वारंटी (आमतौर पर 1 वर्ष)\n` +
        `• *रिटर्न:* डिलीवरी की तारीख से *3-दिन Return / Replacement* उपलब्ध\n` +
        `• मदद के लिए Order ID के साथ *"agent"* लिखें (${STORE_PHONE}).`
      );
    }
    return (
      `📍 *YAGA GROUP दुकान, डिलीवरी और ब्रांड्स*\n` +
      `SMK कॉम्प्लेक्स, सेंदुरै, नथम तालुक, दिंडुक्कल – 624403\n\n` +
      `🚚 ₹499 से ऊपर *मुफ्त डिलीवरी* (₹499 से कम पर ₹60 शुल्क)\n` +
      `💵 पूरे भारत में Cash on Delivery (COD) उपलब्ध\n` +
      `🔄 3-दिन Return/Replacement · 🛡️ 1-वर्ष वारंटी\n` +
      (isBrandQuery ? `📱 ब्रांड्स: ${MOBILES_BRANDS.join(", ")}, Apple, Samsung, boAt\n` : "") +
      `📞 *${STORE_PHONE}* · 🌐 ${SITE_ORIGIN}/mobiles`
    );
  }

  if (isReturnOrWarranty) {
    return (
      `🛡️ *YAGA'S MART Warranty & Return Policy*\n\n` +
      `• *Warranty:* Manufacturer warranty on products (typically 1 year)\n` +
      `• *Returns:* *3-day return & replacement* window from delivery date\n` +
      `• Need help with an order? Send *"agent"* or call ${STORE_PHONE}.`
    );
  }
  return (
    `📍 *YAGA GROUP Store, Shipping & Policies*\n` +
    `SMK Complex, Sendurai, Natham Taluk, Dindigul – 624403\n\n` +
    `🚚 *Free delivery* above ₹499 (₹60 flat shipping below ₹499)\n` +
    `💵 *Cash on Delivery (COD)* available across India\n` +
    `🔄 3-day return & replacement · 🛡️ 1-year warranty\n` +
    (isBrandQuery ? `📱 Brands: ${MOBILES_BRANDS.join(", ")}, Apple, Samsung, boAt, Noise, OnePlus\n` : "") +
    `📞 *${STORE_PHONE}* · 🌐 ${SITE_ORIGIN}/yaga-hot-deals`
  );
}

/** Builds a compact, verified multi-division context block for grounded Gemini AI answers. */
export function buildGroundedSiteContext(options: {
  knowledge: WholeSiteKnowledge;
  query: string;
  history: Array<{ direction: "in" | "out"; text: string }>;
  lang: Lang;
  rules?: Array<{ text: string; active?: boolean }>;
  lastProductIds?: string[];
  preferredDivision?: string;
  honorific?: string;
}): string {
  const {
    knowledge,
    query,
    history,
    lang,
    rules = [],
    lastProductIds = [],
    preferredDivision,
    honorific,
  } = options;

  const isWholesaleQuery =
    /(wholesale|bulk|dealer|moq|resell|மொத்த|ஹோல்சேல்|थोक)/i.test(query) ||
    preferredDivision === "wholesale";
  const matched = searchWholeSiteCatalog(query, knowledge, {
    scope: isWholesaleQuery ? "wholesale" : "all",
    limit: 15,
  });
  const recentShown =
    lastProductIds.length > 0
      ? knowledge.allProducts.filter((p) => lastProductIds.includes(p.id))
      : [];
  const diverseMobileWs = pickDiverseMobileWholesaleItems(knowledge, 60);

  const uniqueCatalog = new Map<string, KnowledgeProduct>();
  const orderedSeed = isWholesaleQuery
    ? [...recentShown, ...matched, ...diverseMobileWs, ...knowledge.wholesale, ...knowledge.supabaseCatalog, ...knowledge.hotDeals]
    : [...recentShown, ...matched, ...knowledge.supabaseCatalog, ...diverseMobileWs, ...knowledge.hotDeals.slice(0, 120), ...knowledge.wholesale];
  for (const p of orderedSeed) {
    uniqueCatalog.set(`${p.source}:${p.id}`, p);
  }

  const catalogLines = [...uniqueCatalog.values()]
    .slice(0, 260)
    .map(
      (p) =>
        `- [${p.source === "wholesale" ? "Wholesale" : p.division}] ${p.name} (${p.category}): ${p.price > 0 ? formatInrSimple(p.price) : "Quote"}${p.wholesalePrice ? ` (WS ${formatInrSimple(p.wholesalePrice)})` : ""}${p.wholesaleTiers?.length ? ` [Slabs: ${p.wholesaleTiers.map((t) => `${t.minQty}+:${formatInrSimple(t.price)}`).join(",")}]` : ""}${p.stockQty !== undefined ? ` Stock:${p.stockQty}` : ""}${p.mrp && p.mrp > p.price ? ` MRP ${formatInrSimple(p.mrp)}` : ""}${p.moq ? ` MOQ ${p.moq}` : ""}${p.hasImage ? " [photo]" : ""} -> ${p.url} (id:${p.id})`
    )
    .join("\n");

  const activeRules = rules.filter((r) => r && r.active !== false && r.text?.trim());
  const rulesBlock =
    activeRules.length > 0
      ? `OWNER SPECIAL INSTRUCTIONS & RULES (HIGHEST PRIORITY — ALWAYS OBEY ABOVE ALL DEFAULTS):\n` +
        activeRules.map((r, i) => `${i + 1}. ${r.text.trim()}`).join("\n") +
        `\n\n`
      : "";

  const recentShownBlock =
    recentShown.length > 0
      ? `Products Recently Shown to Customer:\n` +
        recentShown.map((p) => `- ${p.name} (id:${p.id}, ${formatInrSimple(p.price)}, ${p.category})`).join("\n") +
        `\n\n`
      : "";

  const catSummary = knowledge.hotDealsCategories
    .slice(0, 15)
    .map((c) => `${c.name} (${c.count})`)
    .join(", ");

  const wsCatSummary = knowledge.wholesaleCategories
    .slice(0, 28)
    .map((c) => `${c.name} (${c.count})`)
    .join(", ");

  const digitalSummary = DIGITAL_PACKAGES.map((d) => `${d.name}: ${d.price}`).join(" | ");
  const bundleSummary = BUNDLE_KITS.map((k) => `${k.name} (${k.items}): ${formatInrSimple(k.price)}`).join(" | ");
  const faqSummary = FAQ_ITEMS.map((f) => `Q: ${f.q} A: ${f.a}`).join("\n");
  const divisionSummary = Object.values(divisionInfo)
    .map((d) => `${d.name}: ${d.tagline}`)
    .join(" | ");

  const historyLines =
    history.length > 0
      ? history
          .slice(-6)
          .map((m) => `${m.direction === "in" ? "Customer" : "Assistant"}: ${m.text.slice(0, 220)}`)
          .join("\n")
      : "(first message)";

  return (
    rulesBlock +
    `You are the official WhatsApp assistant for YAGA GROUP (${divisionSummary}).\n` +
    `Location: SMK Complex, Sendurai, Natham Taluk, Dindigul - 624403, Tamil Nadu. Phone/WhatsApp: ${STORE_PHONE}.\n` +
    `Websites: Hot Deals ${SITE_ORIGIN}/yaga-hot-deals | Wholesale ${SITE_ORIGIN}/yagawholesale | Mobiles ${SITE_ORIGIN}/mobiles | Jewellery ${SITE_ORIGIN}/jewellery | Digital Nexus ${SITE_ORIGIN}/digital-marketing\n` +
    `Policies:\n${faqSummary}\n` +
    `Brands: ${MOBILES_BRANDS.join(", ")}, Apple, Samsung, boAt, Noise, OnePlus, Anker.\n` +
    `Mobile Bundle Kits: ${bundleSummary}\n` +
    `Yaga Digital Nexus Services (${digitalServices.slice(0, 9).join(", ")}): ${digitalSummary}\n` +
    `Hot Deals Categories (${knowledge.hotDeals.length} active total): ${catSummary}\n` +
    `YAGA MOBILES WHOLESALE Catalog (${knowledge.wholesale.length} bulk products at ${SITE_ORIGIN}/yagawholesale) Categories: ${wsCatSummary || "Chargers, Data Cables, Keypad Phones, Earbuds, Neckbands, Batteries, Bluetooth Speakers, Power Banks, Tempered Glass"}\n` +
    (preferredDivision || honorific
      ? `Customer Memory: ${preferredDivision ? `Preferred Segment=${preferredDivision}` : ""}${preferredDivision && honorific ? " | " : ""}${honorific ? `Address politely as ${honorific} (NEVER say சார்/மேடம்)` : ""}\n`
      : "") +
    `STRICT RULES:\n` +
    `1. ONLY cite products, services, prices, emails, and policies explicitly listed in OWNER SPECIAL INSTRUCTIONS or below. NEVER invent stock, prices, emails, or tracking numbers.\n` +
    `2. ANSWER EXACTLY WHAT THE CUSTOMER ASKED FOR: If the exact product/brand/model requested (e.g. a specific phone model or Disco lights) is NOT listed in the catalog (` +
    "`allKeywordsMatched: false`" +
    `), NEVER silently substitute another random product as if it matched! Honestly say that exact model isn't currently listed, and clearly label any other items as similar/related stocked alternatives.\n` +
    `3. For Mobile Wholesale enquiries, call ` +
    "`search_catalog(scope='wholesale')`" +
    ` and quote verified Mobile Wholesale categories (Chargers, Cables, Neckbands, Earbuds, Keypad Phones, Speakers, Batteries, Power Banks), wholesale ₹ prices, and MOQ.\n` +
    `4. Never repeat greetings if Recent Chat Context already has assistant replies. When user asks for a photo of an exact matched item with [photo], call send_product_image first! Keep replies natural, scannable, and under 8 lines.\n` +
    `5. REAL WHATSAPP VOICE NOTES SUPPORTED: When the customer sends a voice note or asks for a voice note / audio reply / Voice-ல சொல்லுங்க, call \`send_voice_note\` with natural conversational Tamil/English spoken text so we send a REAL playable WhatsApp voice audio! NEVER say "I only support text" or "I cannot send voice notes". ` +
    (lang === "ta"
      ? `Reply in polite, natural Tamil Nadu spoken Tamil.`
      : lang === "hi"
      ? `Reply in polite, natural Hindi (Devanagari).`
      : `Reply in polite English (or match the customer's language).`) +
    `\n\n${recentShownBlock}Full Catalog Index:\n${catalogLines || "(none loaded)"}\n\nRecent Chat Context:\n${historyLines}`
  );
}
