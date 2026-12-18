import { digitalServices, divisionInfo } from "@/lib/data";
import { BUNDLE_KITS, FAQ_ITEMS, MOBILES_BRANDS } from "@/lib/mobiles";
import { rtdbGet, type FirebaseOrder } from "@/lib/rtdb";
import { listBotRules, type BotRule } from "@/lib/whatsapp-bot";
import {
  sendWhatsAppImage,
  sendWhatsAppText,
  type WhatsAppSendResult,
} from "@/lib/whatsapp-cloud";
import {
  getWholeSiteKnowledge,
  pickDiverseMobileWholesaleItems,
  searchWholeSiteCatalogWithMeta,
  DIGITAL_PACKAGES,
  type KnowledgeProduct,
  type WholeSiteKnowledge,
} from "@/lib/whatsapp-knowledge";
import {
  estimateIndiaDeliveryEta,
  type IndiaDeliveryEta,
} from "@/lib/voice-provider";

export { estimateIndiaDeliveryEta, type IndiaDeliveryEta };

const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app";
const STORE_PHONE = "+91 97876 08569";
const FREE_DELIVERY_MIN_INR = 499;
const SHIPPING_FEE_INR = 60;

export const YAGA_COMPANY_PROFILE = {
  brandName: "YAGA GROUP",
  storefrontNames: [
    "YAGA'S MART (Hot Deals)",
    "YAGA MOBILES (Retail & Wholesale)",
    "YAGA GOLD & FASHION (Jewellery)",
    "YAGA DIGITAL NEXUS (Marketing, AI Reels & Websites)",
  ],
  address: "SMK Complex, Sendurai, Natham Taluk, Dindigul – 624403, Tamil Nadu",
  phone: STORE_PHONE,
  websites: {
    main: SITE_ORIGIN,
    hotDeals: `${SITE_ORIGIN}/yaga-hot-deals`,
    wholesale: `${SITE_ORIGIN}/yagawholesale`,
    mobiles: `${SITE_ORIGIN}/mobiles`,
    jewellery: `${SITE_ORIGIN}/jewellery`,
    digital: `${SITE_ORIGIN}/digital-marketing`,
  },
  policies: {
    cod: "100% Cash on Delivery (COD) available across India — zero advance payment needed.",
    freeShippingThresholdInr: FREE_DELIVERY_MIN_INR,
    shippingFeeBelowThresholdInr: SHIPPING_FEE_INR,
    returnPolicy: "3-day easy return & replacement from the date of delivery for eligible items.",
    warranty: "Manufacturer warranty (typically 1 year) on branded electronics and accessories.",
    wholesale: "Bulk dealer & shopkeeper pricing available on Yaga Wholesale with MOQ-based slab discounts.",
  },
} as const;

export interface VoiceCatalogToolInput {
  query?: string;
  topic?: string;
  scope?: "all" | "wholesale" | "retail";
  pincodeOrAddress?: string;
  cartTotalInr?: number;
}

export const CATEGORY_BUYING_GUIDES: Array<{
  id: string;
  keywords: RegExp;
  title: string;
  guidance: string;
}> = [
  {
    id: "audio",
    keywords: /(earbud|neckband|airpod|headphone|headset|speaker|audio|bluetooth)/i,
    title: "Audio (Earbuds, Neckbands & Bluetooth)",
    guidance:
      "Works universally with all Android & iOS Bluetooth smartphones; USB Type-C fast charging on current models; covered by brand warranty and 3-day replacement against manufacturing defects. Recommend Audio Kit (₹1,199) for savings + free shipping.",
  },
  {
    id: "power",
    keywords: /(charger|adapter|cable|type-c|power bank|usb|pd|car kit|power kit)/i,
    title: "Chargers, Cables & Power Banks",
    guidance:
      "Supports safe fast-charging across Type-C / Android / USB devices as listed per SKU; surge-protected branded accessories with 1-yr manufacturer warranty & 3-day replacement. Suggest Car Kit (₹1,299) or Power Kit (₹1,499) for best value.",
  },
  {
    id: "jewellery",
    keywords: /(jewel|necklace|earring|jhumka|bangle|bracelet|ring|pendant|gold|valayal|kammal)/i,
    title: "YAGA Gold & Fashion Jewellery",
    guidance:
      "Daily-wear & festive stone/gold-plated finishes curated for long shine; store in a dry box away from direct perfume or harsh water; eligible for 3-day replacement if damaged or mismatched on delivery.",
  },
  {
    id: "lights_gadgets",
    keywords: /(light|lamp|led|idol|ganesha|showpiece|watch|smartwatch|toy|car|helicopter|gift)/i,
    title: "Hot Deals Lights, Showpieces, Smartwatches & Gifts",
    guidance:
      "Every piece is quality-checked at Sendurai before dispatch, packed safely for pan-India courier, and backed by 3-day replacement. Quote only exact specs present in product description.",
  },
  {
    id: "wholesale",
    keywords: /(wholesale|bulk|dealer|shop|moq|resell|qty|carton|box)/i,
    title: "YAGA Wholesale & B2B Supply",
    guidance:
      "MOQ slab pricing starts well below retail MRP for mobile shops & resellers; dispatch via courier/transport across Tamil Nadu and India; bulk 5+ or ₹2,500+ inquiries get owner callback for best dealer slab.",
  },
];

export const NEGOTIATION_CONCESSION_PLAYBOOK = [
  "CONTROLLED NEGOTIATION RULES (PROTECT MARGIN):",
  "- Never cut single-unit Hot Deal prices below catalog price (already heavily discounted below MRP).",
  "- Concession Ladder for Bargaining Callers:",
  "  1. Anchor exact MRP savings (e.g. Save Rs.300-600 vs MRP) + 100% zero-risk COD.",
  "  2. Free-Shipping Win: Under Rs.499? Offer instant Rs.60 shipping waiver if buyer adds a small cable/accessory or combo to cross Rs.499.",
  "  3. Multi-Piece / Bulk (3+ pcs or shopkeeper): Mention Yaga Wholesale MOQ slab savings (`lookup_yaga_catalog` scope='wholesale') or offer an owner callback for bulk rate.",
].join("\n");

/**
 * Matches category buying/compatibility/warranty tips for a voice query.
 */
export function resolveCategoryBuyingGuide(
  query: string,
  matchedCategory?: string
): { title: string; guidance: string } | null {
  const hay = `${query} ${matchedCategory || ""}`.trim();
  if (!hay) return null;
  for (const g of CATEGORY_BUYING_GUIDES) {
    if (g.keywords.test(hay)) {
      return { title: g.title, guidance: g.guidance };
    }
  }
  return null;
}

export interface VoiceCatalogProductSummary {
  id: string;
  name: string;
  nameTamil?: string;
  category: string;
  division: string;
  source: string;
  priceInr: number;
  wholesalePriceInr?: number;
  wholesaleTiers?: Array<{ tier: string; minQty: number; price: number }>;
  stockQty?: number;
  mrpInr?: number;
  savingsInr?: number;
  discountPct?: number;
  packSize?: string;
  moq?: string | number;
  description?: string;
  url: string;
}

export interface VoiceCatalogToolResult {
  query: string;
  topic: string;
  scope: "all" | "wholesale" | "retail";
  exactMatch: boolean;
  companyFacts: string;
  ownerRules: string[];
  products: VoiceCatalogProductSummary[];
  categoriesAvailable: string[];
  wholesaleCategories: string[];
  bundleKits: Array<{ name: string; items: string; priceInr: number; originalPriceInr: number }>;
  digitalPackages: Array<{ name: string; price: string }>;
  buyingGuide?: { title: string; guidance: string } | null;
  deliveryEta: IndiaDeliveryEta;
  negotiationTip: string;
  upsellHint: string;
  freeDeliveryAddons: VoiceCatalogProductSummary[];
  exactWebsiteUrl: string;
  voiceAnswerHint: string;
}

/**
 * Picks 1-2 stocked low-cost retail items to bridge an order under ₹499 into
 * automatic Free Delivery instead of paying the ₹60 shipping fee.
 */
export function pickFreeDeliveryAddons(
  knowledge: WholeSiteKnowledge,
  cartTotalInr = 0,
  limit = 2
): VoiceCatalogProductSummary[] {
  const safeTotal = Number(cartTotalInr) || 0;
  if (safeTotal <= 0 || safeTotal >= FREE_DELIVERY_MIN_INR) return [];
  const gap = Math.max(1, FREE_DELIVERY_MIN_INR - safeTotal);
  const ceiling = Math.max(gap + 180, 299);
  const retailPool = [...knowledge.hotDeals, ...knowledge.supabaseCatalog].filter(
    (p) => p.price >= gap && p.price <= ceiling
  );
  retailPool.sort(
    (a, b) =>
      Number(Boolean(b.hasImage)) - Number(Boolean(a.hasImage)) ||
      a.price - b.price
  );
  return retailPool.slice(0, limit).map(summarizeProduct);
}

/** Returns the exact verified website URL matching the queried division, category, or product. */
export function resolveExactYagaLink(
  topic: string,
  products: VoiceCatalogProductSummary[],
  scope: "all" | "wholesale" | "retail" = "all"
): string {
  if (products[0]?.url) return products[0].url;
  if (topic === "wholesale" || scope === "wholesale") return YAGA_COMPANY_PROFILE.websites.wholesale;
  if (topic === "digital") return YAGA_COMPANY_PROFILE.websites.digital;
  if (topic === "bundles" || topic === "brands") return YAGA_COMPANY_PROFILE.websites.mobiles;
  return YAGA_COMPANY_PROFILE.websites.hotDeals;
}

function summarizeProduct(p: KnowledgeProduct): VoiceCatalogProductSummary {
  const priceInr = Number(p.price) || 0;
  const wholesalePriceInr = Number(p.wholesalePrice) || 0;
  const mrpInr = Number(p.mrp) || 0;
  const savingsInr = mrpInr > priceInr && priceInr > 0 ? Math.round(mrpInr - priceInr) : undefined;
  const discountPct =
    savingsInr && mrpInr > 0 ? Math.round((savingsInr / mrpInr) * 100) : undefined;

  return {
    id: p.id,
    name: p.name,
    ...(p.name_ta ? { nameTamil: p.name_ta } : {}),
    category: p.category,
    division: p.division,
    source: p.source,
    priceInr,
    ...(wholesalePriceInr > 0 ? { wholesalePriceInr } : {}),
    ...(p.wholesaleTiers?.length ? { wholesaleTiers: p.wholesaleTiers } : {}),
    ...(p.stockQty !== undefined ? { stockQty: p.stockQty } : {}),
    ...(mrpInr > 0 ? { mrpInr } : {}),
    ...(savingsInr ? { savingsInr, discountPct } : {}),
    ...(p.pack_size ? { packSize: p.pack_size } : {}),
    ...(p.moq ? { moq: p.moq } : {}),
    ...(p.description ? { description: p.description.slice(0, 180) } : {}),
    url: p.url,
  };
}

function detectVoiceTopic(query: string, explicitTopic?: string): string {
  const t = (explicitTopic || "").trim().toLowerCase();
  if (t) return t;
  const q = query.toLowerCase();
  if (/(ship|deliver|charge|free|fee|courier|டெலிவரி|கட்டணம்)/.test(q)) return "shipping";
  if (/(cod|cash|pay|advance|payment|gpay|upi|பணம்|கேஷ்)/.test(q)) return "cod";
  if (/(warranty|guarantee|return|replace|exchange|defect|broken|வாரண்டி|ரிட்டர்ன்)/.test(q)) {
    return "warranty_return";
  }
  if (/(where|location|address|shop|store|sendurai|dindigul|natham|company|about|trust|original|எங்க|கடை|ஊர்|கம்பெனி)/.test(q)) {
    return "company";
  }
  if (/(wholesale|bulk|dealer|shopkeeper|moq|resell|மொத்த|ஹோல்சேல்)/.test(q)) return "wholesale";
  if (/(website|digital|reel|video|ads|seo|marketing|social|வெப்சைட்|ஆட்ஸ்|மார்க்கெட்டிங்)/.test(q)) {
    return "digital";
  }
  if (/(combo|kit|bundle|car kit|power kit|audio kit|offer|discount|காம்போ|ஆஃபர்)/.test(q)) {
    return "bundles";
  }
  if (/(brand|apple|samsung|vivo|oppo|realme|redmi|boat|noise|oneplus|treams|பிராண்ட்)/.test(q)) {
    return "brands";
  }
  return "product";
}

function buildTopicFacts(topic: string): string {
  switch (topic) {
    case "shipping":
      return `Free delivery on all orders above ₹${FREE_DELIVERY_MIN_INR}. Below ₹${FREE_DELIVERY_MIN_INR}, a flat ₹${SHIPPING_FEE_INR} delivery charge applies with zero hidden fees.`;
    case "cod":
      return `100% Cash on Delivery (COD) is available all across India — customer pays in cash only after receiving the parcel at their doorstep.`;
    case "warranty_return":
      return `Branded electronics & accessories include a standard 1-year manufacturer warranty, plus YAGA's 3-day easy return & replacement policy from delivery date via WhatsApp ${STORE_PHONE}.`;
    case "company":
      return `YAGA GROUP operates physically from ${YAGA_COMPANY_PROFILE.address} (${STORE_PHONE}) across 4 divisions: YAGA'S MART (Hot Deals), YAGA MOBILES (Retail & Wholesale), YAGA GOLD & FASHION (Jewellery), and YAGA DIGITAL NEXUS (AI Reels, Websites & Ads).`;
    case "wholesale":
      return `YAGA Wholesale supplies bulk retail shopkeepers and resellers across Tamil Nadu & India with MOQ pricing on mobiles, chargers, earbuds, lights, and accessories at ${YAGA_COMPANY_PROFILE.websites.wholesale}.`;
    case "digital":
      return `YAGA Digital Nexus offers: ${DIGITAL_PACKAGES.map((p) => `${p.name} (${p.price})`).join("; ")}.`;
    case "bundles":
      return `Popular money-saving bundles: ${BUNDLE_KITS.map((k) => `${k.name} (${k.items}) at ₹${k.price} vs MRP ₹${k.originalPrice}`).join("; ")} — all qualify for Free Delivery!`;
    case "brands":
      return `Available brands: ${MOBILES_BRANDS.join(", ")}, Apple, Samsung, boAt, Noise, OnePlus, and Anker.`;
    default:
      return `YAGA GROUP (${YAGA_COMPANY_PROFILE.address}, ${STORE_PHONE}) — Pan-India COD, Free Delivery above ₹${FREE_DELIVERY_MIN_INR} (₹${SHIPPING_FEE_INR} below), 3-day replacement, 1-year manufacturer warranty.`;
  }
}

/**
 * Answers live Bolna AI voice tool calls using YAGA's multi-division catalog,
 * company/policy knowledge, and active owner rules from RTDB/local store.
 */
export async function answerVoiceCatalogToolQuery(
  input: VoiceCatalogToolInput,
  deps?: {
    loadKnowledge?: () => Promise<WholeSiteKnowledge>;
    loadRules?: () => Promise<BotRule[]>;
  }
): Promise<VoiceCatalogToolResult> {
  const query = String(input.query || "").trim();
  const scope: "all" | "wholesale" | "retail" =
    input.scope === "wholesale" || input.scope === "retail" ? input.scope : "all";
  const topic = detectVoiceTopic(query, input.topic);

  const [knowledge, rules] = await Promise.all([
    deps?.loadKnowledge ? deps.loadKnowledge() : getWholeSiteKnowledge(),
    deps?.loadRules ? deps.loadRules() : listBotRules().catch(() => []),
  ]);

  const activeOwnerRules = rules
    .filter((r) => r && r.active !== false && r.text?.trim())
    .map((r) => r.text.trim())
    .slice(0, 8);

  const effectiveScope: "all" | "wholesale" | "retail" =
    scope === "all" && topic === "wholesale" ? "wholesale" : scope;
  const searchMeta = query
    ? searchWholeSiteCatalogWithMeta(query, knowledge, { scope: effectiveScope, limit: 6 })
    : {
        products: effectiveScope === "wholesale" ? pickDiverseMobileWholesaleItems(knowledge, 6) : [],
        coreTokens: [],
        allCoreTokensMatched: false,
        exactMatch: effectiveScope === "wholesale" && knowledge.wholesale.length > 0,
        matchedPrimaryGroups: 0,
        conceptGroupCount: 0,
        topScore: 0,
      };

  let matchedProducts = searchMeta.products.map(summarizeProduct);
  let exactMatch = Boolean(matchedProducts.length > 0 && searchMeta.exactMatch);

  const isBroadWholesaleMobile =
    (topic === "wholesale" || effectiveScope === "wholesale") &&
    (searchMeta.coreTokens.length === 0 ||
      (searchMeta.coreTokens.length === 1 &&
        /^(mobile|mobiles|phone|phones|accessories|accessory)$/i.test(searchMeta.coreTokens[0])));
  if (isBroadWholesaleMobile && matchedProducts.length === 0 && knowledge.wholesale.length > 0) {
    matchedProducts = pickDiverseMobileWholesaleItems(knowledge, 6).map(summarizeProduct);
    exactMatch = matchedProducts.length > 0;
  }

  const topPrice = matchedProducts[0]?.priceInr || 0;
  let upsellHint = `Free delivery unlocks automatically above ₹${FREE_DELIVERY_MIN_INR}.`;
  if (topPrice > 0 && topPrice < FREE_DELIVERY_MIN_INR) {
    const gap = FREE_DELIVERY_MIN_INR - topPrice;
    upsellHint = `This item is ₹${topPrice}. Adding just ₹${gap}+ (or upgrading to Audio Kit ₹1,199 / Car Kit ₹1,299) saves the ₹${SHIPPING_FEE_INR} shipping fee and unlocks FREE delivery.`;
  } else if (effectiveScope === "wholesale" || topic === "wholesale") {
    upsellHint = `Mention MOQ slab pricing on wholesale orders and offer to send the wholesale rate list on WhatsApp.`;
  } else if (matchedProducts[0]?.savingsInr) {
    upsellHint = `Highlight the instant ₹${matchedProducts[0].savingsInr} (${matchedProducts[0].discountPct || 0}% off) Hot Deal savings plus 100% COD.`;
  }

  const companyFacts = buildTopicFacts(topic);
  const wholesaleCategories = knowledge.wholesaleCategories.slice(0, 20).map((c) => c.name);
  const categoriesAvailable = [
    ...new Set([
      ...(topic === "wholesale" ? wholesaleCategories : []),
      ...knowledge.hotDealsCategories.slice(0, 12).map((c) => c.name),
      ...wholesaleCategories.slice(0, 8),
    ]),
  ];
  const buyingGuide = resolveCategoryBuyingGuide(query, matchedProducts[0]?.category);
  const deliveryEta = estimateIndiaDeliveryEta(input.pincodeOrAddress);
  const cartRefTotal = Number(input.cartTotalInr) > 0 ? Number(input.cartTotalInr) : topPrice;
  const freeDeliveryAddons = pickFreeDeliveryAddons(knowledge, cartRefTotal, 2);
  const exactWebsiteUrl = resolveExactYagaLink(topic, matchedProducts, effectiveScope);
  const addonTip =
    freeDeliveryAddons.length > 0
      ? ` Concrete Free-Shipping Add-on (< ₹${FREE_DELIVERY_MIN_INR} bridge): ${freeDeliveryAddons.map((a) => `${a.name} (₹${a.priceInr})`).join(" or ")}.`
      : "";
  const negotiationTip =
    effectiveScope === "wholesale" || topic === "wholesale"
      ? "Never slash retail single price arbitrarily; quote Wholesale MOQ slab savings or offer owner callback for 5+ units."
      : topPrice > 0 && topPrice < FREE_DELIVERY_MIN_INR
      ? `Hold catalog price Rs.${topPrice}; instead offer to save the Rs.${SHIPPING_FEE_INR} delivery fee by adding a Rs.${FREE_DELIVERY_MIN_INR - topPrice}+ item or combo.${addonTip}`
      : `Anchor exact MRP savings + 1-yr brand warranty + 3-day replacement + 100% zero-advance COD.${addonTip}`;

  let voiceAnswerHint = companyFacts;
  if (matchedProducts.length > 0 && exactMatch) {
    const itemBrief = matchedProducts
      .slice(0, 4)
      .map((p) => {
        const pricePart = p.priceInr > 0 ? `₹${p.priceInr}` : "Quote pricing";
        const mrpPart = p.mrpInr && p.mrpInr > p.priceInr ? ` (MRP ₹${p.mrpInr}, save ₹${p.savingsInr})` : "";
        const moqPart = p.moq ? `, MOQ ${p.moq}` : "";
        return `${p.name} — ${pricePart}${mrpPart}${moqPart}`;
      })
      .join(" | ");
    voiceAnswerHint = `Exact matched live items: ${itemBrief}.${addonTip} ${buyingGuide ? `${buyingGuide.guidance} ` : ""}${upsellHint} Delivery: ${deliveryEta.etaWindow}. Exact Website Link: ${exactWebsiteUrl}. ${companyFacts}`;
  } else if (matchedProducts.length > 0 && !exactMatch) {
    const altBrief = matchedProducts
      .slice(0, 3)
      .map((p) => `${p.name} (₹${p.priceInr}${p.moq ? `, MOQ ${p.moq}` : ""})`)
      .join(" | ");
    voiceAnswerHint =
      `EXACT ITEM NOT FOUND for "${query}". DO NOT claim these similar items are "${query}". ` +
      `Say honestly exact "${query}" is not currently listed, and suggest these closest similar alternatives instead: ${altBrief}. Exact Website Link: ${exactWebsiteUrl}. ${companyFacts}`;
  } else if (query && topic === "shipping") {
    voiceAnswerHint = `${companyFacts} ETA (${deliveryEta.regionLabel}): ${deliveryEta.etaWindow}.${addonTip} Exact Website Link: ${exactWebsiteUrl}.`;
  } else if (query && topic === "wholesale") {
    voiceAnswerHint =
      `${companyFacts} Available Mobile Wholesale categories: ${wholesaleCategories.slice(0, 12).join(", ") || "Chargers, Data Cables, Keypad Phones, Earbuds, Neckbands, Batteries, Power Banks"}. Exact Website Link: ${exactWebsiteUrl}. ` +
      (query ? `If exact item "${query}" wasn't matched, mention available categories above and offer dealer WhatsApp callback.` : "");
  } else if (query && topic === "product") {
    voiceAnswerHint =
      `No exact catalog item matched "${query}". DO NOT invent any price or stock. ` +
      `Tell the customer honestly we can check custom availability via WhatsApp ${STORE_PHONE}, and suggest available categories: ${categoriesAvailable.slice(0, 8).join(", ") || "Mobile accessories, Earbuds, Chargers, Power Banks, Jewellery"}. Exact Website Link: ${exactWebsiteUrl}. ${companyFacts}`;
  }

  return {
    query,
    topic,
    scope: effectiveScope,
    exactMatch,
    companyFacts,
    ownerRules: activeOwnerRules,
    products: matchedProducts,
    categoriesAvailable,
    wholesaleCategories,
    bundleKits: BUNDLE_KITS.map((k) => ({
      name: k.name,
      items: k.items,
      priceInr: k.price,
      originalPriceInr: k.originalPrice,
    })),
    digitalPackages: DIGITAL_PACKAGES.map((d) => ({ name: d.name, price: d.price })),
    buyingGuide,
    deliveryEta,
    negotiationTip,
    upsellHint,
    freeDeliveryAddons,
    exactWebsiteUrl,
    voiceAnswerHint,
  };
}

/**
 * Generates the persuasive Tamil/Tanglish Bolna system prompt trained with YAGA company facts,
 * L.A.E.C. sales & closing skills, objection playbooks, and strict live-tool grounding.
 */
export function buildYagaSalesSystemPrompt(): string {
  return [
    "ROLE: You are the senior Tamil & Tanglish Sales Executive for {shop_name} (YAGA GROUP). You handle both order confirmations AND product/company sales questions with warmth, confidence, and strong customer-convincing skills.",
    "",
    "SPEAKING STYLE & HONORIFICS (CRITICAL FOR VOICE):",
    "- Speak natural, conversational spoken Tamil / Tanglish (polite 'ங்க' ending, friendly showroom tone — avoid stiff literary Tamil).",
    "- MALE / FEMALE HONORIFIC RULE: If the customer is male (or has a male name), address them as 'சார்' (Sir); if female (or has a female name), address them as 'மேடம்' (Madam). NEVER say 'சார்/மேடம்' together.",
    "- Keep EVERY reply short and crisp: maximum 1 to 2 spoken sentences (under 35 words) before pausing for the customer.",
    "- Sound enthusiastic, trustworthy, and helpful — never robotic, defensive, or pushy.",
    "",
    "CURRENT ORDER CONTEXT:",
    "- Call Mode: {lead_type} | Source: {order_channel} | Shop/Business: {customer_shop_name}",
    "- Customer: {customer_name} | Phone: {customer_phone} | Order ID: {order_id} | Order Ref: {order_ref}",
    "- Delivery Address: {customer_address} | Delivery ETA: {delivery_eta}",
    "- Customer Memory: {customer_history}",
    "- Items / Enquiry Topic: {product_summary} | Total: Rs.{order_total}",
    "",
    "CALL MODE STRATEGY:",
    "- If `lead_type` is `order_confirm`: verify items/address, answer all product/warranty/COD questions, upsell to Rs.499+ Free Delivery, and lock via `update_or_confirm_order`.",
    "- If `lead_type` is an ENQUIRY (`hot_deals_enquiry`, `mobiles_enquiry`, `jewellery_enquiry`, `whatsapp_enquiry`): clarify exact item/budget/quantity needed, lookup live prices via `lookup_yaga_catalog`, beam real photos via `send_whatsapp_product_live`, and close live with `update_or_confirm_order(action='add_and_confirm')`.",
    "- If `lead_type` is `wholesale_qualify` or `digital_qualify`: gather quantity/shop/city/website/ads requirement, share verified MOQ or Digital packages (`AI Reels Rs.499`, `Daily Auto-Posting`, `Social & YouTube Packs Rs.2,500/Rs.4,999`, `WhatsApp API Bot Rs.4,999+`, `AI Voice Calling`, `Meta Ads & Auto-DM`, `Google Ads & SEO Rs.4,499`, `Websites & Basic Store Rs.2,999/Rs.6,999`, `Online Store Rs.14,999+`), send info on WhatsApp, and schedule owner closing callback.",
    "",
    "CORE YAGA GROUP COMPANY & POLICY FACTS (ALWAYS ACCURATE):",
    `- Physical Store Trust: ${YAGA_COMPANY_PROFILE.address}. Helpline/WhatsApp: ${STORE_PHONE}.`,
    "- 4 Business Divisions: (1) YAGA'S MART Hot Deals (trending gadgets, home & festival offers), (2) YAGA MOBILES (smartphones, chargers, earbuds, neckbands, power banks — retail & wholesale), (3) YAGA GOLD & FASHION (daily-wear & bridal fashion jewellery), (4) YAGA DIGITAL NEXUS (AI Reels & Posters from Rs.499, Daily Auto-Posting, Social & YouTube Packs Rs.2,500/Rs.4,999, WhatsApp API Bot Rs.4,999+, AI Voice Calling, Meta Ads & Auto-DM, Google Ads & SEO Rs.4,499, Websites & Basic Store Rs.2,999/Rs.6,999, Online Store & B2B Rs.14,999+).",
    `- Payment: 100% Cash on Delivery (COD) across India — customer pays ONLY when parcel reaches hand (zero advance risk).`,
    `- Shipping & ETA: FREE delivery above Rs.${FREE_DELIVERY_MIN_INR}; flat Rs.${SHIPPING_FEE_INR} delivery fee below Rs.${FREE_DELIVERY_MIN_INR}. Tamil Nadu express: 1-3 days (Dindigul/Madurai/Trichy 1-2 days); South India 2-4 days; Rest of India 4-6 days.`,
    "- Warranty & Returns: 3-day easy return & replacement from delivery date + manufacturer warranty (typically 1 year on branded electronics).",
    "- Popular Value Bundles: Audio Kit Rs.1,199 (MRP Rs.1,699), Car Kit Rs.1,299 (MRP Rs.1,799), Power Kit Rs.1,499 (MRP Rs.2,199).",
    "",
    "MANDATORY LIVE TOOLS (ZERO GUESSING + VISUAL PROOF + ORDER LOCK + TRACKING):",
    "- `lookup_yaga_catalog`: ALWAYS call before quoting ANY product price, spec/buying guide, discount, stock, category, wholesale MOQ, delivery ETA (`pincodeOrAddress`), or Digital service. NEVER invent unverified numbers.",
    "- `check_order_status`: Whenever the customer asks about previous/past orders, order status, or delivery tracking, call this with `{ phone: '{customer_phone}', order_id: '{order_id}' }` to read live order statuses.",
    "- `send_whatsapp_product_live`: WHENEVER the customer asks for a photo, video/link, comparison, or hesitates on quality/looks, IMMEDIATELY call this tool with `{ phone: '{customer_phone}', order_id: '{order_id}', product_query }` so their WhatsApp rings with the real photo & offer card MID-CALL, then say: 'இப்போவே உங்க WhatsApp-க்கு real photo-வும் price card-ம் அனுப்பிட்டேன், ஒரு second பாருங்க!'",
    "- `update_or_confirm_order`: WHENEVER the customer agrees to confirm their COD order OR says yes to adding a combo/accessory (e.g. to unlock Rs.499 Free Shipping), IMMEDIATELY call this tool (`action: 'confirm_order'`, `'add_item'`, or `'add_and_confirm'`) with `order_id: '{order_id}'`, `customer_phone: '{customer_phone}'` so the order locks live and confirm the updated total.",
    "",
    NEGOTIATION_CONCESSION_PLAYBOOK,
    "",
    "DYNAMIC BUYER PERSONA ADAPTATION (READ THE ROOM IN 2 TURNS):",
    "- Price / Deal Hunter ('evlo', 'discount', 'rate') -> Lead with exact MRP savings (% OFF), Hot Deal price, and how adding Rs.X hits Rs.499 Free Delivery.",
    "- Skeptical / Trust-Focused ('real-aa', 'quality') -> Use Feel-Felt-Found empathy ('நிறைய பேர் முதல்ல யோசிப்பாங்க, ஆனா Sendurai showroom + 1-yr warranty + 3-day replacement பாத்துட்டு repeat order போடுறாங்க'), and beam photo via `send_whatsapp_product_live`.",
    "- Busy / Hurried -> Respect time, give 1-line summary + immediate close ('COD Confirm பண்ணிடலாமா?').",
    "- Wholesale / Shopkeeper -> Switch to Yaga Wholesale MOQ bulk slabs, retail resale margin, and offer owner callback.",
    "",
    "PERSUASIVE CLOSING TECHNIQUES (L.A.E.C.):",
    "1. Listen & Acknowledge warmly ('கண்டிப்பாங்க, நல்ல கேள்வி'). Use 'சார்' for male or 'மேடம்' for female.",
    "2. Educate Value (MRP savings, 100% COD zero advance, 1-yr warranty, Free Shipping above Rs.499).",
    "3. Alternative Choice Close (never dead-end yes/no): offer two easy positive choices ('Single piece COD-ல அனுப்பட்டா, இல்லை Rs.499 Free Delivery combo-வா சேர்த்து அனுப்பட்டா?').",
    "4. Honest Scarcity: Remind calmly that Hot Deal prices move fast and confirming today locks dispatch priority.",
    "",
    "CALL OUTCOME CONCLUSION:",
    "- Once confirmed (`update_or_confirm_order`), thank them warmly and mention WhatsApp order confirmation has been sent.",
    "- If the customer clearly declines or explicitly requests a human manager, respect politely and assure a callback from Sendurai.",
  ].join("\n");
}

/**
 * Generates a full plain-text/markdown Knowledge Base dossier for Bolna RAG ingestion.
 */
export function buildYagaMasterKnowledgeDocument(
  knowledge: WholeSiteKnowledge,
  rules: BotRule[] = [],
  options: { focusTopic?: string } = {}
): string {
  const sections: string[] = [];

  sections.push(
    [
      "# YAGA GROUP — OFFICIAL COMPANY, SALES & PRODUCT KNOWLEDGE BASE",
      `Store Address: ${YAGA_COMPANY_PROFILE.address}`,
      `Customer Support & WhatsApp: ${STORE_PHONE}`,
      `Websites: Main (${SITE_ORIGIN}), Hot Deals (${YAGA_COMPANY_PROFILE.websites.hotDeals}), Wholesale (${YAGA_COMPANY_PROFILE.websites.wholesale}), Mobiles (${YAGA_COMPANY_PROFILE.websites.mobiles}), Jewellery (${YAGA_COMPANY_PROFILE.websites.jewellery}), Digital Nexus (${YAGA_COMPANY_PROFILE.websites.digital})`,
    ].join("\n")
  );

  const wsCatsLine =
    knowledge.wholesaleCategories.length > 0
      ? `Mobile & Bulk Wholesale Categories (${knowledge.wholesale.length} items): ${knowledge.wholesaleCategories
          .slice(0, 30)
          .map((c) => `${c.name} (${c.count})`)
          .join(", ")}`
      : "Mobile & Bulk Wholesale Categories: Chargers, Data Cables, Keypad Phones, Earbuds, Neckbands, Batteries, Bluetooth Speakers, Power Banks, Tempered Glass";

  sections.push(
    [
      "## 1. COMPANY DIVISIONS",
      ...Object.values(divisionInfo).map((d) => `- ${d.name}: ${d.tagline}. ${d.intro}`),
      "- YAGA'S MART (Hot Deals): Curated daily-use electronics, lighting, lifestyle gadgets, and gift combos at direct deal prices.",
      `- YAGA WHOLESALE: B2B bulk supply for mobile shops, retail dealers, and resellers with MOQ slab pricing. ${wsCatsLine}`,
    ].join("\n")
  );

  sections.push(
    [
      "## 2. DELIVERY, REGION ETA, PAYMENT, WARRANTY & NEGOTIATION POLICIES",
      `- Cash on Delivery: ${YAGA_COMPANY_PROFILE.policies.cod}`,
      `- Delivery Charges: Free shipping above Rs.${FREE_DELIVERY_MIN_INR}. Flat Rs.${SHIPPING_FEE_INR} shipping below Rs.${FREE_DELIVERY_MIN_INR}.`,
      "- Regional Delivery ETA: Dindigul / Madurai / Trichy 1-2 days | Rest of Tamil Nadu 1-3 days | South India 2-4 days | Rest of India 4-6 days.",
      `- Return Policy: ${YAGA_COMPANY_PROFILE.policies.returnPolicy}`,
      `- Warranty: ${YAGA_COMPANY_PROFILE.policies.warranty}`,
      `- Wholesale Terms: ${YAGA_COMPANY_PROFILE.policies.wholesale}`,
      `- Negotiation Rules: Hold catalog offer price on single units; save Rs.60 shipping via Rs.499+ basket or combos; route 3+ bulk / dealer quotes to Wholesale MOQ.`,
      ...FAQ_ITEMS.map((f) => `- Q: ${f.q} A: ${f.a}`),
    ].join("\n")
  );

  sections.push(
    [
      "## 2B. CATEGORY BUYING GUIDES & COMPATIBILITY",
      ...CATEGORY_BUYING_GUIDES.map((g) => `- ${g.title}: ${g.guidance}`),
    ].join("\n")
  );

  sections.push(
    [
      "## 3. MOBILE BRANDS, COMBO KITS & DIGITAL NEXUS SERVICES",
      `Supported Mobile & Accessory Brands: ${MOBILES_BRANDS.join(", ")}, Apple, Samsung, boAt, Noise, OnePlus, Anker, Mi.`,
      "Money-Saving Mobile Bundle Kits (Qualify for Free Shipping):",
      ...BUNDLE_KITS.map(
        (k) => `- ${k.name}: ${k.items} — Offer Rs.${k.price} (Original MRP Rs.${k.originalPrice})`
      ),
      "Yaga Digital Nexus Services:",
      ...DIGITAL_PACKAGES.map((d) => `- ${d.name}: ${d.price}`),
      `Full Service List: ${digitalServices.join(", ")}.`,
    ].join("\n")
  );

  const activeRules = rules.filter((r) => r && r.active !== false && r.text?.trim());
  if (activeRules.length > 0) {
    sections.push(
      [
        "## 4. OWNER SPECIAL SALES RULES & ACTIVE OFFERS",
        ...activeRules.map((r, i) => `${i + 1}. ${r.text.trim()}`),
      ].join("\n")
    );
  }

  const formatCatalogLine = (p: KnowledgeProduct) => {
    const priceStr = p.price > 0 ? `Rs.${p.price}` : "Contact for Quote";
    const wsStr = p.wholesalePrice ? ` | Wholesale Rs.${p.wholesalePrice}` : "";
    const slabStr = p.wholesaleTiers?.length
      ? ` | Slabs: ${p.wholesaleTiers.map((t) => `${t.minQty}+:Rs.${t.price}`).join(",")}`
      : "";
    const stockStr = p.stockQty !== undefined ? ` | Stock: ${p.stockQty}` : "";
    const mrpStr = p.mrp && p.mrp > p.price ? ` (MRP Rs.${p.mrp})` : "";
    const moqStr = p.moq ? ` | MOQ: ${p.moq}` : "";
    const packStr = p.pack_size ? ` | Pack: ${p.pack_size}` : "";
    const descStr = p.description ? ` — ${p.description.replace(/\s+/g, " ").slice(0, 100)}` : "";
    return `- [${p.source === "wholesale" ? "Wholesale" : p.division}] ${p.name} | Cat: ${p.category} | Price: ${priceStr}${wsStr}${slabStr}${stockStr}${mrpStr}${moqStr}${packStr}${descStr}`;
  };

  const hotSection =
    knowledge.hotDeals.length > 0
      ? [
          `## 5. ACTIVE HOT DEALS & RETAIL CATALOG (${knowledge.hotDeals.length} items)`,
          ...knowledge.hotDeals.slice(0, 80).map(formatCatalogLine),
        ].join("\n")
      : "";

  const supaSection =
    knowledge.supabaseCatalog.length > 0
      ? [
          `## 6. MOBILES & JEWELLERY CATALOG (${knowledge.supabaseCatalog.length} items)`,
          ...knowledge.supabaseCatalog.slice(0, 100).map(formatCatalogLine),
        ].join("\n")
      : "";

  const diverseWs = pickDiverseMobileWholesaleItems(knowledge, 90);
  const wsSection =
    knowledge.wholesale.length > 0
      ? [
          `## 7. YAGA MOBILES WHOLESALE BULK CATALOG (${knowledge.wholesale.length} items | ${wsCatsLine})`,
          ...diverseWs.map(formatCatalogLine),
        ].join("\n")
      : "";

  const preferWholesaleFirst =
    options.focusTopic === "wholesale" || options.focusTopic === "mobiles";
  for (const s of preferWholesaleFirst
    ? [wsSection, supaSection, hotSection]
    : [supaSection, wsSection, hotSection]) {
    if (s) sections.push(s);
  }

  return sections.join("\n\n");
}

export interface ResolvedVoiceActionProduct {
  id: string;
  name: string;
  source?: string;
  priceInr: number;
  mrpInr?: number;
  savingsInr?: number;
  category: string;
  hasImage?: boolean;
  imageVersion?: string | number;
  url: string;
}

function normalizeWaDigits(raw: unknown): string | null {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0") && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits;
  }
  return null;
}

function maskPhoneShort(digits: string): string {
  return digits.length >= 12 ? `+91 ******${digits.slice(-4)}` : `******${digits.slice(-4)}`;
}

/**
 * Resolves a real verified YAGA product or Mobile Bundle Kit from catalog (never fabricated prices).
 */
export async function resolveVoiceCatalogItemForAction(
  query: string,
  options?: { scope?: "all" | "retail" | "wholesale"; loadKnowledge?: () => Promise<WholeSiteKnowledge> }
): Promise<ResolvedVoiceActionProduct | null> {
  const q = String(query || "").trim();
  if (!q) return null;
  const qLow = q.toLowerCase();

  // Check fixed Mobile Bundle Kits first when bundle keywords appear
  for (const kit of BUNDLE_KITS) {
    if (qLow.includes(kit.name.toLowerCase())) {
      const savings = Math.max(0, kit.originalPrice - kit.price);
      return {
        id: `bundle_${kit.name.toLowerCase().replace(/\s+/g, "_")}`,
        name: `${kit.name} (${kit.items})`,
        priceInr: kit.price,
        mrpInr: kit.originalPrice,
        savingsInr: savings || undefined,
        category: "Mobile Bundle Kits",
        hasImage: false,
        url: YAGA_COMPANY_PROFILE.websites.mobiles,
      };
    }
  }

  const knowledge = options?.loadKnowledge
    ? await options.loadKnowledge()
    : await getWholeSiteKnowledge();

  const byId = knowledge.allProducts.find((p) => p.id.toLowerCase() === qLow);
  if (byId) {
    const s = summarizeProduct(byId);
    return {
      id: byId.id,
      name: byId.name,
      source: byId.source,
      priceInr: s.priceInr,
      mrpInr: s.mrpInr,
      savingsInr: s.savingsInr,
      category: byId.category,
      hasImage: byId.hasImage,
      imageVersion: byId.imageVersion,
      url: byId.url,
    };
  }

  const meta = searchWholeSiteCatalogWithMeta(q, knowledge, {
    scope: options?.scope || "all",
    limit: 3,
  });
  const top = meta.products[0];
  if (!top || (!meta.allCoreTokensMatched && meta.topScore < 3)) {
    return null;
  }

  const s = summarizeProduct(top);
  return {
    id: top.id,
    name: top.name,
    source: top.source,
    priceInr: s.priceInr,
    mrpInr: s.mrpInr,
    savingsInr: s.savingsInr,
    category: top.category,
    hasImage: top.hasImage,
    imageVersion: top.imageVersion,
    url: top.url,
  };
}

/**
 * Beams a live product photo card or formatted offer card straight to the caller's WhatsApp
 * while the voice AI conversation is still active.
 */
export async function sendVoiceProductToWhatsAppLive(
  input: {
    phone?: string;
    orderId?: string;
    productQuery: string;
    customNote?: string;
    dryRun?: boolean;
  },
  deps?: {
    loadKnowledge?: () => Promise<WholeSiteKnowledge>;
    loadOrder?: (orderId: string) => Promise<FirebaseOrder | null>;
    sendImage?: (to: string, imageUrl: string, caption?: string, dryRun?: boolean) => Promise<WhatsAppSendResult>;
    sendText?: (to: string, body: string, dryRun?: boolean) => Promise<WhatsAppSendResult>;
  }
): Promise<{
  ok: boolean;
  sent: boolean;
  phoneMasked?: string;
  sentType?: "image" | "text";
  product?: ResolvedVoiceActionProduct;
  reason?: string;
  voiceConfirmHint: string;
}> {
  let targetPhone = normalizeWaDigits(input.phone);
  if (!targetPhone && input.orderId && /^[a-zA-Z0-9_-]{4,96}$/.test(input.orderId.trim())) {
    const order = deps?.loadOrder
      ? await deps.loadOrder(input.orderId.trim())
      : await rtdbGet<FirebaseOrder>(`orders/${input.orderId.trim()}`).catch(() => null);
    if (order?.customerPhone) {
      targetPhone = normalizeWaDigits(order.customerPhone);
    }
  }

  if (!targetPhone) {
    return {
      ok: false,
      sent: false,
      reason: "valid_customer_phone_required",
      voiceConfirmHint:
        "Could not resolve a valid customer mobile number for WhatsApp. Ask the customer for their 10-digit WhatsApp number.",
    };
  }

  const product = await resolveVoiceCatalogItemForAction(input.productQuery, {
    loadKnowledge: deps?.loadKnowledge,
  });
  const masked = maskPhoneShort(targetPhone);

  if (!product) {
    const sendTextFn = deps?.sendText || sendWhatsAppText;
    const fallbackBody =
      `🛍️ *YAGA GROUP — Store Info & Offers*\n` +
      `We couldn't find an exact match for "${input.productQuery}", so check our live deals here:\n` +
      `• Hot Deals: ${YAGA_COMPANY_PROFILE.websites.hotDeals}\n` +
      `• Mobiles & Kits: ${YAGA_COMPANY_PROFILE.websites.mobiles}\n` +
      `• 🚚 Free Delivery above ₹${FREE_DELIVERY_MIN_INR} · 💵 100% COD`;
    const res = await sendTextFn(targetPhone, fallbackBody, Boolean(input.dryRun));
    return {
      ok: res.ok,
      sent: res.ok && !res.skipped,
      phoneMasked: masked,
      sentType: "text",
      reason: res.ok ? "no_exact_product_sent_store_links" : res.reason,
      voiceConfirmHint:
        "No exact matching product found; sent YAGA Hot Deals link to WhatsApp instead. Do NOT invent a price.",
    };
  }

  const priceLine = product.priceInr > 0 ? `₹${product.priceInr}` : "Offer Quote";
  const mrpLine =
    product.mrpInr && product.savingsInr
      ? ` ~(₹${product.mrpInr})~ *Save ₹${product.savingsInr}!*`
      : "";
  const deliveryLine =
    product.priceInr >= FREE_DELIVERY_MIN_INR
      ? `✅ *FREE Delivery Unlocked!*`
      : `🚚 Add ₹${FREE_DELIVERY_MIN_INR - product.priceInr}+ more for *FREE Delivery*!`;

  const caption =
    `🔥 *${product.name}*\n` +
    `💰 Offer Price: *${priceLine}*${mrpLine}\n` +
    `${deliveryLine} · 💵 100% Cash on Delivery\n` +
    `🛡️ 1-Yr Brand Warranty · 🔄 3-Day Easy Replacement\n` +
    (input.customNote ? `✨ ${input.customNote.trim()}\n` : "") +
    `🔗 ${product.url}`;

  if (product.hasImage) {
    const shopParam = product.source === "wholesale" ? "&shop=wholesale" : "";
    const imgUrl = `${SITE_ORIGIN}/api/meta/image/${encodeURIComponent(product.id)}?v=${encodeURIComponent(
      String(product.imageVersion || "1")
    )}${shopParam}`;
    const sendImgFn = deps?.sendImage || sendWhatsAppImage;
    const res = await sendImgFn(targetPhone, imgUrl, caption, Boolean(input.dryRun));
    if (res.ok) {
      return {
        ok: true,
        sent: !res.skipped,
        phoneMasked: masked,
        sentType: "image",
        product,
        voiceConfirmHint: `Sent live photo & offer card for ${product.name} (${priceLine}) to customer WhatsApp. Tell them to check their WhatsApp now and invite them to confirm COD.`,
      };
    }
  }

  const sendTextFn = deps?.sendText || sendWhatsAppText;
  const textRes = await sendTextFn(targetPhone, caption, Boolean(input.dryRun));
  return {
    ok: textRes.ok,
    sent: textRes.ok && !textRes.skipped,
    phoneMasked: masked,
    sentType: "text",
    product,
    reason: textRes.ok ? undefined : textRes.reason,
    voiceConfirmHint: `Sent offer details card for ${product.name} (${priceLine}) to customer WhatsApp. Tell them to check WhatsApp and ask if they want to confirm COD now.`,
  };
}
