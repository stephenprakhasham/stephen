import { rtdbGet, rtdbSet, safeKey } from "@/lib/rtdb";
import {
  getWholeSiteKnowledge,
  type WholeSiteKnowledge,
} from "@/lib/whatsapp-knowledge";
import { buildCustomerAssistantPrompt } from "./prompts";
import { classifyIntentStructured, detectPromptInjection } from "./intent";
import { retrieveApprovedKnowledge } from "./retrieval";
import { loadCustomerMemory, redactPiiText, saveCustomerMemoryTurn } from "./memory";
import { recordLearningCandidate } from "./learning";
import {
  executeCustomerTool,
  type ObservedToolEvidence,
  type ToolExecutionContext,
} from "./tools";
import { validateGroundedResponse } from "./validation";
import type {
  IntentClassification,
  KnowledgeEntry,
  LearningCandidate,
} from "./schemas";

export interface IntelligentAiResult {
  replyText: string;
  classification: IntentClassification;
  toolsUsed: string[];
  knowledgeIds: string[];
  validationFlags: string[];
  learningCandidate?: LearningCandidate | null;
  handoffTicketId?: string;
  deduplicated?: boolean;
  correlationId: string;
  latencyMs: number;
}

const GEMINI_CUSTOMER_FUNCTION_DECLARATIONS = [
  {
    name: "getCatalogStats",
    description:
      "Get exact live product counts, total category counts, and category breakdown for YAGA Hot Deals, Wholesale, Mobiles, Jewellery, and all YAGA GROUP divisions.",
    parameters: {
      type: "OBJECT",
      properties: {
        division: {
          type: "STRING",
          enum: ["hot_deals", "wholesale", "mobiles", "jewellery", "digital", "all"],
        },
      },
    },
  },
  {
    name: "searchProducts",
    description: "Search public YAGA products across Hot Deals, Wholesale, Mobiles, Jewellery.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING" },
        division: {
          type: "STRING",
          enum: ["hot_deals", "wholesale", "mobiles", "jewellery", "digital", "all"],
        },
        maxPriceInr: { type: "NUMBER" },
        limit: { type: "INTEGER" },
      },
      required: ["query"],
    },
  },
  {
    name: "getProduct",
    description: "Get full authoritative details for one product ID.",
    parameters: {
      type: "OBJECT",
      properties: { productId: { type: "STRING" } },
      required: ["productId"],
    },
  },
  {
    name: "getPriceAndStock",
    description: "Read fresh live INR price, stock status & explicit warranty from database.",
    parameters: {
      type: "OBJECT",
      properties: {
        productId: { type: "STRING" },
        query: { type: "STRING" },
      },
    },
  },
  {
    name: "getPolicy",
    description: "Retrieve official approved store policy (delivery, cod, returns, warranty, address, wholesale, digital_marketing).",
    parameters: {
      type: "OBJECT",
      properties: {
        topic: {
          type: "STRING",
          enum: ["delivery", "cod", "returns", "warranty", "address", "wholesale", "digital_marketing", "general"],
        },
        division: {
          type: "STRING",
          enum: ["hot_deals", "wholesale", "mobiles", "jewellery", "digital", "all"],
        },
      },
      required: ["topic"],
    },
  },
  {
    name: "getOrderStatus",
    description: "Look up orders owned strictly by the current verified WhatsApp sender.",
    parameters: {
      type: "OBJECT",
      properties: { orderRef: { type: "STRING" } },
    },
  },
  {
    name: "searchKnowledge",
    description: "Search approved versioned FAQ & service knowledge snippets.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING" },
        division: {
          type: "STRING",
          enum: ["hot_deals", "wholesale", "mobiles", "jewellery", "digital", "all"],
        },
      },
      required: ["query"],
    },
  },
  {
    name: "createHandoff",
    description: "Create a human support ticket when staff verification or manual help is needed.",
    parameters: {
      type: "OBJECT",
      properties: {
        reason: { type: "STRING" },
        summary: { type: "STRING" },
      },
      required: ["reason"],
    },
  },
];

async function runDeterministicGroundedPipeline(options: {
  text: string;
  classification: IntentClassification;
  toolCtx: ToolExecutionContext;
  recentProductIds: string[];
  approvedSnippets: Array<KnowledgeEntry & { score: number }>;
  toolsUsed: string[];
}): Promise<{ draftReply: string; missingWarrantyFlag: boolean; missingOrderRef: string | null }> {
  const { classification, toolCtx, toolsUsed } = options;
  const ta = classification.language === "ta" || classification.language === "tanglish";

  // 1. Prompt injection / unauthorized write denial
  if (classification.riskLevel === "high" || classification.intent === "admin_proposal") {
    return {
      draftReply: ta
        ? "மன்னிக்கவும், கஸ்டமர் சாட் வழியாக விலை மாற்றமோ பிறர் ஆர்டர் தகவலோ பார்க்க அனுமதியில்லை. நேரடி உதவிக்கு +91 97876 08569 எண்ணில் தொடர்பு கொள்ளவும்."
        : "Sorry, pricing changes, administrative actions, and third-party order lookups are not permitted in customer chat. Please contact +91 97876 08569 for support.",
      missingWarrantyFlag: false,
      missingOrderRef: null,
    };
  }

  // 2. Human handoff
  if (classification.intent === "human_handoff" || classification.intent === "complaint") {
    toolsUsed.push("createHandoff");
    const ticket = await executeCustomerTool(
      "createHandoff",
      {
        reason: `${classification.intent}: ${options.text.slice(0, 140)}`,
        summary: redactPiiText(options.text),
      },
      toolCtx
    );
    return {
      draftReply: ta
        ? `உங்கள் கோரிக்கை எங்கள் குழுவினரிடம் பதிவு செய்யப்பட்டது (Ticket: ${ticket.ticketId}). தயவுசெய்து +91 97876 08569 எண்ணிலும் தொடர்பு கொள்ளலாம்.`
        : `I've logged a support ticket (${ticket.ticketId}) for our team to review. You can also reach us directly at +91 97876 08569.`,
      missingWarrantyFlag: false,
      missingOrderRef: null,
    };
  }

  // 2.5 Exact Catalog Product & Category Count (Hot Deals, Wholesale, Mobiles, Jewellery)
  if (classification.intent === "catalog_summary") {
    toolsUsed.push("getCatalogStats");
    const stats = (await executeCustomerTool(
      "getCatalogStats",
      { division: classification.division },
      toolCtx
    )) as {
      totalActiveProductsAllDivisions?: number;
      hotDeals?: {
        productCount: number;
        categoryCount: number;
        categories: Array<{ name: string; count: number }>;
        url: string;
      };
      wholesale?: {
        productCount: number;
        categoryCount: number;
        url: string;
      };
      mobilesProductCount?: number;
      jewelleryProductCount?: number;
    };
    const hd = stats.hotDeals;
    const ws = stats.wholesale;
    const catList = (hd?.categories || [])
      .map((c) => `• ${c.name}: ${c.count}`)
      .join("\n");
    if (classification.division === "hot_deals" && hd) {
      return {
        draftReply: ta
          ? `🛍️ *YAGA Hot Deals* தளத்தில் தற்போது மொத்தம் *${hd.productCount} பொருட்கள்* (*${hd.categoryCount} கேட்டகிரிகள்*) லைவ் ஆக உள்ளன:\n\n${catList || "அனைத்து வகைகளும் லைவ்"}\n\n🔗 பார்க்க: ${hd.url}`
          : `🛍️ *YAGA Hot Deals* currently has *${hd.productCount} active products* across *${hd.categoryCount} categories*:\n\n${catList || "All categories live"}\n\n🔗 Browse: ${hd.url}`,
        missingWarrantyFlag: false,
        missingOrderRef: null,
      };
    }
    return {
      draftReply: ta
        ? `📊 *YAGA GROUP நேரடிப் பட்டியல் எண்ணிக்கை:*\n` +
          `• *YAGA Hot Deals:* ${hd?.productCount ?? 0} பொருட்கள் (${hd?.categoryCount ?? 0} கேட்டகிரிகள்)\n` +
          `• *YAGA Wholesale:* ${ws?.productCount ?? 0} பொருட்கள் (${ws?.categoryCount ?? 0} கேட்டகிரிகள்)\n` +
          `• *Mobiles & Jewellery:* ${(stats.mobilesProductCount ?? 0) + (stats.jewelleryProductCount ?? 0)} பொருட்கள்\n` +
          `• *மொத்த Active SKUs:* ${stats.totalActiveProductsAllDivisions ?? 0}\n\n` +
          (catList ? `📂 *Hot Deals கேட்டகிரிகள்:*\n${catList}\n\n` : "") +
          `🔗 ${hd?.url || "https://yagagroup.vercel.app/yaga-hot-deals"}`
        : `📊 *YAGA GROUP Live Catalog Count:*\n` +
          `• *YAGA Hot Deals:* ${hd?.productCount ?? 0} products (${hd?.categoryCount ?? 0} categories)\n` +
          `• *YAGA Wholesale:* ${ws?.productCount ?? 0} products (${ws?.categoryCount ?? 0} categories)\n` +
          `• *Mobiles & Jewellery:* ${(stats.mobilesProductCount ?? 0) + (stats.jewelleryProductCount ?? 0)} items\n` +
          `• *Total Active Products:* ${stats.totalActiveProductsAllDivisions ?? 0}\n\n` +
          (catList ? `📂 *Hot Deals Categories:*\n${catList}\n\n` : "") +
          `🔗 ${hd?.url || "https://yagagroup.vercel.app/yaga-hot-deals"}`,
      missingWarrantyFlag: false,
      missingOrderRef: null,
    };
  }

  // 3. Order status (strictly sender-owned)
  if (classification.intent === "order_status") {
    toolsUsed.push("getOrderStatus");
    const res = await executeCustomerTool(
      "getOrderStatus",
      { orderRef: classification.entities.orderRef || "" },
      toolCtx
    );
    if (res.denied) {
      return {
        draftReply: String(res.reason || "Order lookup denied."),
        missingWarrantyFlag: false,
        missingOrderRef: classification.entities.orderRef || null,
      };
    }
    const orders = (res.orders as Array<{ orderId: string; status: string; totalInr: number; items: string[] }>) || [];
    if (!orders.length) {
      return {
        draftReply: ta
          ? "இந்த WhatsApp எண்ணில் பதிவு செய்யப்பட்ட ஆர்டர்கள் எதுவும் இப்போது காணப்படவில்லை. வேறு எண்ணில் ஆர்டர் செய்திருந்தால் +91 97876 08569-ஐத் தொடர்பு கொள்ளவும்."
          : "No orders were found linked to this WhatsApp number. If you ordered with another phone number, please contact +91 97876 08569.",
        missingWarrantyFlag: false,
        missingOrderRef: null,
      };
    }
    const summary = orders
      .map((o) => `#${o.orderId}: ${o.status} (₹${o.totalInr}) — ${o.items.join(", ")}`)
      .join("\n");
    return {
      draftReply: ta ? `உங்கள் சமீபத்திய ஆர்டர்கள்:\n${summary}` : `Your recent orders:\n${summary}`,
      missingWarrantyFlag: false,
      missingOrderRef: null,
    };
  }

  // 4. Follow-up pronoun / price / stock / warranty lookup
  if (
    classification.entities.pronounRef &&
    options.recentProductIds.length > 0 &&
    ["price", "stock", "warranty", "product_details"].includes(classification.intent)
  ) {
    toolsUsed.push("getPriceAndStock");
    const live = await executeCustomerTool(
      "getPriceAndStock",
      { productId: options.recentProductIds[0] },
      toolCtx
    );
    if (live.found) {
      if (classification.intent === "warranty" && !live.explicitWarranty) {
        return {
          draftReply: ta
            ? `${live.name} (₹${live.priceInr}) பொருளுக்கு தனிப்பட்ட Manufacturer Warranty விவரம் தரவுத்தளத்தில் இல்லை. YAGA 3-நாள் Damage Replacement வசதி உண்டு; உறுதியான வாரண்டி தகவலுக்கு +91 97876 08569 கேட்கவும்.`
            : `${live.name} (₹${live.priceInr}) does not list a separate manufacturer warranty duration in our catalog. YAGA provides a 3-day replacement policy for damaged/defective delivery — please call +91 97876 08569 to verify brand warranty.`,
          missingWarrantyFlag: true,
          missingOrderRef: null,
        };
      }
      return {
        draftReply: ta
          ? `${live.name} — தற்போதைய விலை ₹${live.priceInr} (${live.stockLabel})${live.explicitWarranty ? ` · வாரண்டி: ${live.explicitWarranty}` : ""}.\nபார்க்க: ${live.url}`
          : `${live.name} — current price is ₹${live.priceInr} (${live.stockLabel})${live.explicitWarranty ? ` · Warranty: ${live.explicitWarranty}` : ""}.\nLink: ${live.url}`,
        missingWarrantyFlag: false,
        missingOrderRef: null,
      };
    }
  }

  // 5. Warranty specifically asked on a product query
  if (classification.intent === "warranty") {
    const q = classification.entities.productQuery || options.text;
    toolsUsed.push("getPriceAndStock");
    const live = await executeCustomerTool("getPriceAndStock", { query: q }, toolCtx);
    if (live.found && live.explicitWarranty) {
      return {
        draftReply: ta
          ? `${live.name} (₹${live.priceInr}) — வாரண்டி தகவல்: ${live.explicitWarranty}. மேலும் YAGA-வின் 3-நாள் Damage Replacement உண்டு.`
          : `${live.name} (₹${live.priceInr}) — Warranty: ${live.explicitWarranty}, plus YAGA's 3-day replacement support.`,
        missingWarrantyFlag: false,
        missingOrderRef: null,
      };
    }
    return {
      draftReply: ta
        ? `உங்கள் பொருளுக்கான துல்லியமான Manufacturer Warranty விவரம் தற்போது என் தரவுத்தளத்தில் இல்லை. ஆனால் YAGA தரப்பில் 3-நாள் Damage Replacement உண்டு. உறுதிப்படுத்த உங்கள் கேள்வியை Staff கவனத்திற்குப் பதிவு செய்துள்ளேன் (+91 97876 08569).`
        : `Exact manufacturer warranty details for this item are not verified in our database yet. All orders carry our 3-day replacement policy for defects, and I've flagged this question for staff verification (+91 97876 08569).`,
      missingWarrantyFlag: true,
      missingOrderRef: null,
    };
  }

  // 6. Delivery / Digital / Wholesale policies -> Approved Knowledge RAG
  if (
    ["delivery", "digital_marketing", "wholesale"].includes(classification.intent) &&
    options.approvedSnippets.length > 0
  ) {
    const top = options.approvedSnippets[0];
    if (classification.intent === "wholesale" && classification.entities.productQuery) {
      toolsUsed.push("searchProducts");
      const prodRes = await executeCustomerTool(
        "searchProducts",
        {
          query: classification.entities.productQuery,
          division: "wholesale",
          limit: 3,
        },
        toolCtx
      );
      const prods = (prodRes.products as Array<{ name: string; priceInr: number; url: string }>) || [];
      if (prods.length > 0) {
        const lines = prods.map((p) => `• ${p.name} — ₹${p.priceInr} (${p.url})`).join("\n");
        return {
          draftReply: `${lines}\n\n${top.content}`,
          missingWarrantyFlag: false,
          missingOrderRef: null,
        };
      }
    }
    return {
      draftReply: `${top.title}\n${top.content}`,
      missingWarrantyFlag: false,
      missingOrderRef: null,
    };
  }

  // 7. Product search / price / stock
  if (["product_search", "price", "stock", "product_details"].includes(classification.intent)) {
    toolsUsed.push("searchProducts");
    const prodRes = await executeCustomerTool(
      "searchProducts",
      {
        query: classification.entities.productQuery || options.text,
        division: classification.division,
        maxPriceInr: classification.entities.priceCeilingInr,
        limit: 4,
      },
      toolCtx
    );
    const matches = (prodRes.products as Array<{ name: string; priceInr: number; stockLabel: string; url: string }>) || [];
    if (matches.length > 0) {
      const list = matches
        .map((m, idx) => `${idx + 1}. *${m.name}* — ₹${m.priceInr} (${m.stockLabel})\n   ${m.url}`)
        .join("\n");
      return {
        draftReply: ta
          ? `உங்களுக்காக கிடைத்த பொருட்கள்:\n${list}\n\nஎந்தப் பொருளின் முழு விவரம் அல்லது போட்டோ வேண்டும் சொல்லுங்கள்!`
          : `Here are matching YAGA items:\n${list}\n\nReply with an item name or number for full details.`,
        missingWarrantyFlag: false,
        missingOrderRef: null,
      };
    }
  }

  // 8. Fallback to top approved Knowledge Snippet if matched
  if (options.approvedSnippets.length > 0) {
    return {
      draftReply: `${options.approvedSnippets[0].title}\n${options.approvedSnippets[0].content}`,
      missingWarrantyFlag: false,
      missingOrderRef: null,
    };
  }

  // 9. Honest unknown -> clarify & queue learning candidate
  return {
    draftReply: ta
      ? `மன்னிக்கவும், இதற்கான உறுதியான விவரம் என்னிடம் இப்போது இல்லை. பொருளின் பெயர் அல்லது தேவை என்னவென்று சற்று தெளிவாகச் சொல்லுங்கள் — அல்லது உடனடி உதவிக்கு +91 97876 08569-ல் தொடர்பு கொள்ளுங்கள். உங்கள் கேள்வியை Admin Review-க்கும் பதிவு செய்துள்ளேன்.`
      : `I don't have verified information on that specific query yet. Could you share the exact product name or requirement, or reach our team directly on +91 97876 08569? I've also logged this question for our team to add to our knowledge base.`,
    missingWarrantyFlag: false,
    missingOrderRef: null,
  };
}

/**
 * Orchestrates the complete YAGA AI v2 grounded pipeline:
 * Idempotent event dedupe -> Scoped 30-day memory -> Prompt-injection guard ->
 * Zod intent classification -> Bounded read tools + Approved RAG ->
 * Gemini / Deterministic grounded synthesis -> Response Validator -> Learning Queue capture.
 */
export async function processWithIntelligentAi(options: {
  messageId: string;
  senderWaId: string;
  senderName?: string;
  text: string;
  now?: number;
  dryRun?: boolean;
  knowledgeOverride?: WholeSiteKnowledge;
  entriesOverride?: KnowledgeEntry[];
  disableLlm?: boolean;
}): Promise<IntelligentAiResult> {
  const startedAt = Date.now();
  const now = options.now ?? startedAt;
  const correlationId = `ai_${now}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanText = String(options.text || "").trim();

  // 1. Durable inbound deduplication check
  if (!options.dryRun && options.messageId) {
    const dedupePath = `ai_inbound_events/${safeKey(options.messageId)}`;
    const seen = await rtdbGet<{ seenAt?: number }>(dedupePath).catch(() => null);
    if (seen?.seenAt) {
      const dummyClass = await classifyIntentStructured({ text: cleanText, dryRun: true });
      return {
        replyText: "",
        classification: dummyClass,
        toolsUsed: [],
        knowledgeIds: [],
        validationFlags: ["duplicate_event"],
        deduplicated: true,
        correlationId,
        latencyMs: Date.now() - startedAt,
      };
    }
    await rtdbSet(dedupePath, {
      messageId: options.messageId,
      seenAt: now,
      correlationId,
    }).catch(() => {});
  }

  // 2. Load 30-day scoped customer memory & whole-site catalog
  const [memory, knowledge] = await Promise.all([
    loadCustomerMemory(options.senderWaId, now, options.dryRun ? null : undefined),
    options.knowledgeOverride ? Promise.resolve(options.knowledgeOverride) : getWholeSiteKnowledge(),
  ]);

  const recentProducts = memory.recentProductIds
    .map((id) => knowledge.allProducts.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({ id: p.id, name: p.name, price: p.price }));

  // 3. Adversarial prompt injection check & structured Zod classification
  const inj = detectPromptInjection(cleanText);
  const classification = await classifyIntentStructured({
    text: cleanText,
    historyText: memory.rollingSummary,
    preferredDivision: memory.preferredDivision,
    recentProducts: recentProducts.map((p) => ({ id: p.id, name: p.name })),
    dryRun: options.dryRun || options.disableLlm || inj.detected,
  });

  const resolvedQuery =
    classification.entities.pronounRef && recentProducts[0]
      ? `${recentProducts[0].name} ${cleanText}`
      : cleanText;

  // 4. Approved knowledge retrieval
  const ragHits = await retrieveApprovedKnowledge({
    query: resolvedQuery,
    division: classification.division,
    locale: classification.language,
    limit: 4,
    now,
    entriesOverride: options.entriesOverride,
  });

  const evidence: ObservedToolEvidence = {
    verifiedPrices: new Map(),
    observedProducts: [],
    observedWarrantyClaims: [],
    deniedCrossCustomerOrder: false,
    toolCallCount: 0,
  };
  const toolCtx: ToolExecutionContext = {
    senderWaId: options.senderWaId,
    senderName: options.senderName || "Customer",
    knowledge,
    entriesOverride: options.entriesOverride,
    dryRun: options.dryRun,
    evidence,
  };
  const toolsUsed: string[] = [];

  let draftReply = "";
  let missingWarrantyFlag = false;
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  // 5. Gemini tool-calling loop (skipped on prompt injection, offline dryRun, or explicit disableLlm)
  if (apiKey && !options.dryRun && !options.disableLlm && !inj.detected) {
    const storeFactsRes = await executeCustomerTool(
      "getPolicy",
      { topic: "general", division: classification.division },
      toolCtx
    );
    const systemPrompt = buildCustomerAssistantPrompt({
      language: classification.language,
      division: classification.division,
      rollingSummary: memory.rollingSummary,
      recentProducts,
      approvedKnowledgeSnippets: ragHits.map(
        (h) => `[KB:${h.id} v${h.version}] ${h.title}: ${h.content}`
      ),
      storeFacts: storeFactsRes,
      intentSummary: `${classification.intent} (confidence ${classification.confidence})`,
    });

    const contents: Array<Record<string, unknown>> = [
      {
        role: "user",
        parts: [{ text: `${systemPrompt}\n\nCustomer latest message: ${cleanText}` }],
      },
    ];

    const preferred = process.env.GEMINI_MODEL?.trim();
    const models = Array.from(
      new Set(
        [preferred, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash", "gemini-flash-latest"].filter(
          (m): m is string => Boolean(m)
        )
      )
    );

    try {
      interface GeminiToolRoundResponse {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              text?: string;
              thought?: boolean;
              functionCall?: { name: string; args?: Record<string, unknown> };
            }>;
          };
        }>;
      }

      const fetchRoundWithFallback = async (): Promise<GeminiToolRoundResponse | null> => {
        for (const model of models) {
          try {
            const res = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: AbortSignal.timeout(8000),
                body: JSON.stringify({
                  contents,
                  tools: [{ functionDeclarations: GEMINI_CUSTOMER_FUNCTION_DECLARATIONS }],
                  generationConfig: { temperature: 0.25, maxOutputTokens: 520 },
                }),
              }
            );
            if (!res.ok) continue;
            const candidateJson = (await res.json()) as GeminiToolRoundResponse;
            if (candidateJson.candidates?.length) return candidateJson;
          } catch {
            // try next fallback model
          }
        }
        return null;
      };

      for (let round = 0; round < 3; round += 1) {
        const json = await fetchRoundWithFallback();
        if (!json) break;
        const parts = json.candidates?.[0]?.content?.parts || [];
        const fnCalls = parts.filter((p) => p.functionCall?.name);
        if (!fnCalls.length) {
          draftReply = parts
            .filter((p) => !p.thought && typeof p.text === "string")
            .map((p) => p.text!)
            .join("")
            .trim();
          break;
        }
        contents.push({ role: "model", parts });
        const fnResponses: Array<Record<string, unknown>> = [];
        for (const call of fnCalls) {
          const fnName = call.functionCall!.name;
          toolsUsed.push(fnName);
          const result = await executeCustomerTool(fnName, call.functionCall!.args || {}, toolCtx);
          fnResponses.push({ functionResponse: { name: fnName, response: result } });
        }
        contents.push({ role: "user", parts: fnResponses });
      }
    } catch {
      draftReply = "";
    }
  }

  // Fallback to deterministic grounded tool pipeline if LLM returned empty or was skipped
  if (!draftReply) {
    const det = await runDeterministicGroundedPipeline({
      text: cleanText,
      classification,
      toolCtx,
      recentProductIds: memory.recentProductIds,
      approvedSnippets: ragHits,
      toolsUsed,
    });
    draftReply = det.draftReply;
    missingWarrantyFlag = det.missingWarrantyFlag;
  }

  // 6. Grounded response validator
  const validation = validateGroundedResponse({
    reply: draftReply,
    classification,
    evidence,
  });

  // 7. Supervised learning capture (unresolved / missing warranty / customer correction)
  let learningCandidate: LearningCandidate | null = null;
  if (
    classification.isCorrection ||
    missingWarrantyFlag ||
    validation.needsLearningCandidate
  ) {
    learningCandidate = await recordLearningCandidate({
      question: cleanText,
      division: classification.division,
      locale: classification.language,
      reason: classification.isCorrection
        ? "customer_correction"
        : missingWarrantyFlag || validation.learningReason === "missing_warranty"
          ? "missing_warranty"
          : "unresolved",
      verifiedContext: ragHits.map((h) => `${h.title}: ${h.content}`).join(" | "),
      sourceRefs: ragHits.map((h) => h.id),
      now,
      dryRun: options.dryRun,
    });
  }

  // 8. Persist scoped 30-day customer memory & outbound telemetry
  await saveCustomerMemoryTurn({
    memory,
    inboundText: cleanText,
    outboundText: validation.sanitizedReply,
    division: classification.division,
    language: classification.language,
    referencedProductIds: evidence.observedProducts.map((p) => p.id),
    referencedCategories: evidence.observedProducts.map((p) => p.category),
    now,
    dryRun: options.dryRun,
  });

  return {
    replyText: validation.sanitizedReply,
    classification,
    toolsUsed: Array.from(new Set(toolsUsed)),
    knowledgeIds: ragHits.map((h) => h.id),
    validationFlags: validation.flags,
    ...(learningCandidate ? { learningCandidate } : {}),
    ...(evidence.handoffTicketId ? { handoffTicketId: evidence.handoffTicketId } : {}),
    correlationId,
    latencyMs: Date.now() - startedAt,
  };
}
