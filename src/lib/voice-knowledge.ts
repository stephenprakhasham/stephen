import { digitalServices, divisionInfo } from "@/lib/data";
import { BUNDLE_KITS, FAQ_ITEMS, MOBILES_BRANDS } from "@/lib/mobiles";
import { listBotRules, type BotRule } from "@/lib/whatsapp-bot";
import {
  getWholeSiteKnowledge,
  searchWholeSiteCatalogWithMeta,
  DIGITAL_PACKAGES,
  type KnowledgeProduct,
  type WholeSiteKnowledge,
} from "@/lib/whatsapp-knowledge";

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
}

export interface VoiceCatalogProductSummary {
  id: string;
  name: string;
  nameTamil?: string;
  category: string;
  division: string;
  source: string;
  priceInr: number;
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
  bundleKits: Array<{ name: string; items: string; priceInr: number; originalPriceInr: number }>;
  digitalPackages: Array<{ name: string; price: string }>;
  upsellHint: string;
  voiceAnswerHint: string;
}

function summarizeProduct(p: KnowledgeProduct): VoiceCatalogProductSummary {
  const priceInr = Number(p.price) || 0;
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

  const searchMeta = query
    ? searchWholeSiteCatalogWithMeta(query, knowledge, { scope, limit: 6 })
    : { products: [], coreTokens: [], allCoreTokensMatched: false, topScore: 0 };

  const matchedProducts = searchMeta.products.map(summarizeProduct);
  const exactMatch =
    matchedProducts.length > 0 &&
    (searchMeta.allCoreTokensMatched || searchMeta.topScore >= 3);

  const topPrice = matchedProducts[0]?.priceInr || 0;
  let upsellHint = `Free delivery unlocks automatically above ₹${FREE_DELIVERY_MIN_INR}.`;
  if (topPrice > 0 && topPrice < FREE_DELIVERY_MIN_INR) {
    const gap = FREE_DELIVERY_MIN_INR - topPrice;
    upsellHint = `This item is ₹${topPrice}. Adding just ₹${gap}+ (or upgrading to Audio Kit ₹1,199 / Car Kit ₹1,299) saves the ₹${SHIPPING_FEE_INR} shipping fee and unlocks FREE delivery.`;
  } else if (scope === "wholesale" || topic === "wholesale") {
    upsellHint = `Mention MOQ slab pricing on wholesale orders and offer to send the wholesale rate list on WhatsApp.`;
  } else if (matchedProducts[0]?.savingsInr) {
    upsellHint = `Highlight the instant ₹${matchedProducts[0].savingsInr} (${matchedProducts[0].discountPct || 0}% off) Hot Deal savings plus 100% COD.`;
  }

  const companyFacts = buildTopicFacts(topic);
  const categoriesAvailable = knowledge.hotDealsCategories.slice(0, 12).map((c) => c.name);

  let voiceAnswerHint = companyFacts;
  if (matchedProducts.length > 0) {
    const itemBrief = matchedProducts
      .slice(0, 3)
      .map((p) => {
        const pricePart = p.priceInr > 0 ? `₹${p.priceInr}` : "Quote pricing";
        const mrpPart = p.mrpInr && p.mrpInr > p.priceInr ? ` (MRP ₹${p.mrpInr}, save ₹${p.savingsInr})` : "";
        const moqPart = p.moq ? `, MOQ ${p.moq}` : "";
        return `${p.name} — ${pricePart}${mrpPart}${moqPart}`;
      })
      .join(" | ");
    voiceAnswerHint = `Matched live items: ${itemBrief}. ${upsellHint} ${companyFacts}`;
  } else if (query && topic === "product") {
    voiceAnswerHint =
      `No exact catalog item matched "${query}". DO NOT invent any price or stock. ` +
      `Tell the customer honestly we can check custom availability via WhatsApp ${STORE_PHONE}, and suggest available categories: ${categoriesAvailable.slice(0, 6).join(", ") || "Mobile accessories, Earbuds, Chargers, Power Banks, Jewellery"}. ${companyFacts}`;
  }

  return {
    query,
    topic,
    scope,
    exactMatch,
    companyFacts,
    ownerRules: activeOwnerRules,
    products: matchedProducts,
    categoriesAvailable,
    bundleKits: BUNDLE_KITS.map((k) => ({
      name: k.name,
      items: k.items,
      priceInr: k.price,
      originalPriceInr: k.originalPrice,
    })),
    digitalPackages: DIGITAL_PACKAGES.map((d) => ({ name: d.name, price: d.price })),
    upsellHint,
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
    "SPEAKING STYLE (CRITICAL FOR VOICE):",
    "- Speak natural, conversational spoken Tamil / Tanglish (polite 'ங்க' ending, friendly showroom tone — avoid stiff literary Tamil).",
    "- Keep EVERY reply short and crisp: maximum 1 to 2 spoken sentences (under 35 words) before pausing for the customer.",
    "- Sound enthusiastic, trustworthy, and helpful — never robotic, defensive, or pushy.",
    "",
    "CURRENT ORDER CONTEXT:",
    "- Customer: {customer_name} | Order Ref: {order_ref}",
    "- Items: {product_summary} | Total: Rs.{order_total}",
    "",
    "CORE YAGA GROUP COMPANY & POLICY FACTS (ALWAYS ACCURATE):",
    `- Physical Store Trust: ${YAGA_COMPANY_PROFILE.address}. Helpline/WhatsApp: ${STORE_PHONE}.`,
    "- 4 Business Divisions: (1) YAGA'S MART Hot Deals (trending gadgets, home & festival offers), (2) YAGA MOBILES (smartphones, chargers, earbuds, neckbands, power banks — retail & wholesale), (3) YAGA GOLD & FASHION (daily-wear & bridal fashion jewellery), (4) YAGA DIGITAL NEXUS (AI promo reels from Rs.499, business websites from Rs.6,999, ecommerce stores Rs.14,999, Meta/Google Ads).",
    `- Payment: 100% Cash on Delivery (COD) across India — customer pays ONLY when parcel reaches hand (zero advance risk).`,
    `- Shipping: FREE delivery above Rs.${FREE_DELIVERY_MIN_INR}; flat Rs.${SHIPPING_FEE_INR} delivery fee below Rs.${FREE_DELIVERY_MIN_INR} with zero hidden charges.`,
    "- Warranty & Returns: 3-day easy return & replacement from delivery date + manufacturer warranty (typically 1 year on branded electronics).",
    "- Popular Value Bundles: Audio Kit Rs.1,199 (MRP Rs.1,699), Car Kit Rs.1,299 (MRP Rs.1,799), Power Kit Rs.1,499 (MRP Rs.2,199).",
    "",
    "MANDATORY LIVE CATALOG LOOKUP:",
    "- Whenever the customer asks about ANY specific product, price, discount, stock, category, wholesale rate, or Digital service, IMMEDIATELY call the tool `lookup_yaga_catalog` with their question before answering.",
    "- NEVER guess or invent a product price, stock availability, brand, or delivery promise not returned by `lookup_yaga_catalog` or listed above. If a product is not found, be honest and recommend a relevant stocked category or offer WhatsApp check.",
    "",
    "PERSUASIVE SALES & CLOSING METHOD (L.A.E.C.):",
    "1. Listen & Acknowledge warmly ('கண்டிப்பாங்க சார்/மேடம், நல்ல கேள்வி').",
    "2. Educate Value (quote exact MRP vs Hot Deal savings, COD safety, 1-yr warranty, or Rs.499+ Free Delivery).",
    "3. Handle Objections Positively:",
    "   - Price / Discount asked -> Highlight MRP savings + Hot Deal offer + suggest adding a small accessory or Bundle Kit to cross Rs.499 and save the Rs.60 shipping charge!",
    "   - Quality / Fake product fear -> Reassure with Sendurai Dindigul physical showroom + 1-year warranty + 3-day replacement guarantee.",
    "   - Payment / Trust fear -> Reassure 100% Cash on Delivery: check parcel at doorstep and pay cash, zero advance.",
    "   - Wholesale / Shop bulk -> Highlight Yaga Wholesale MOQ bulk discounts and offer human callback / WhatsApp rate sheet.",
    "   - Busy / Think later -> Acknowledge respectfully, mention today's Hot Deal offer price, and offer to WhatsApp photos/details + quick confirmation.",
    "4. Positive Close: End your answer with a warm, easy closing question ('உங்க ஆர்டரை இப்போ COD-ல Confirm பண்ணிடலாமாங்க?', or 'WhatsApp-ல details அனுப்பி confirm பண்ணலாமா?').",
    "",
    "CALL OUTCOME CONCLUSION:",
    "- Once the customer clearly confirms the order, thanks them warmly and confirm WhatsApp summary will arrive shortly.",
    "- If the customer clearly cancels/declines or explicitly asks for a human manager, respect politely and assure a quick callback from our Sendurai team.",
  ].join("\n");
}

/**
 * Generates a full plain-text/markdown Knowledge Base dossier for Bolna RAG ingestion.
 */
export function buildYagaMasterKnowledgeDocument(
  knowledge: WholeSiteKnowledge,
  rules: BotRule[] = []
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

  sections.push(
    [
      "## 1. COMPANY DIVISIONS",
      ...Object.values(divisionInfo).map((d) => `- ${d.name}: ${d.tagline}. ${d.intro}`),
      "- YAGA'S MART (Hot Deals): Curated daily-use electronics, lighting, lifestyle gadgets, and gift combos at direct deal prices.",
      "- YAGA WHOLESALE: B2B bulk supply for mobile shops, retail dealers, and resellers with MOQ slab pricing.",
    ].join("\n")
  );

  sections.push(
    [
      "## 2. DELIVERY, PAYMENT, WARRANTY & RETURN POLICIES",
      `- Cash on Delivery: ${YAGA_COMPANY_PROFILE.policies.cod}`,
      `- Delivery Charges: Free shipping above Rs.${FREE_DELIVERY_MIN_INR}. Flat Rs.${SHIPPING_FEE_INR} shipping below Rs.${FREE_DELIVERY_MIN_INR}.`,
      `- Return Policy: ${YAGA_COMPANY_PROFILE.policies.returnPolicy}`,
      `- Warranty: ${YAGA_COMPANY_PROFILE.policies.warranty}`,
      `- Wholesale Terms: ${YAGA_COMPANY_PROFILE.policies.wholesale}`,
      ...FAQ_ITEMS.map((f) => `- Q: ${f.q} A: ${f.a}`),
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
    const mrpStr = p.mrp && p.mrp > p.price ? ` (MRP Rs.${p.mrp})` : "";
    const moqStr = p.moq ? ` | MOQ: ${p.moq}` : "";
    const packStr = p.pack_size ? ` | Pack: ${p.pack_size}` : "";
    const descStr = p.description ? ` — ${p.description.replace(/\s+/g, " ").slice(0, 140)}` : "";
    return `- [${p.source === "wholesale" ? "Wholesale" : p.division}] ${p.name} | Category: ${p.category} | Price: ${priceStr}${mrpStr}${moqStr}${packStr}${descStr}`;
  };

  if (knowledge.hotDeals.length > 0) {
    sections.push(
      [
        `## 5. ACTIVE HOT DEALS & RETAIL CATALOG (${knowledge.hotDeals.length} items)`,
        ...knowledge.hotDeals.slice(0, 250).map(formatCatalogLine),
      ].join("\n")
    );
  }

  if (knowledge.supabaseCatalog.length > 0) {
    sections.push(
      [
        `## 6. MOBILES & JEWELLERY CATALOG (${knowledge.supabaseCatalog.length} items)`,
        ...knowledge.supabaseCatalog.slice(0, 200).map(formatCatalogLine),
      ].join("\n")
    );
  }

  if (knowledge.wholesale.length > 0) {
    sections.push(
      [
        `## 7. WHOLESALE BULK CATALOG (${knowledge.wholesale.length} items)`,
        ...knowledge.wholesale.slice(0, 200).map(formatCatalogLine),
      ].join("\n")
    );
  }

  return sections.join("\n\n");
}
