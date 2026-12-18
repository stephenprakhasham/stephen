import { rtdbGet, rtdbSet } from "@/lib/rtdb";
import {
  lookupOrdersForSender,
  normalizePhoneTail,
  type FirebaseProduct,
} from "@/lib/whatsapp-bot";
import {
  getWholeSiteKnowledge,
  searchWholeSiteCatalogWithMeta,
  type KnowledgeProduct,
  type WholeSiteKnowledge,
} from "@/lib/whatsapp-knowledge";
import {
  CreateHandoffInputSchema,
  GetCatalogStatsInputSchema,
  GetOrderStatusInputSchema,
  GetPolicyInputSchema,
  GetPriceAndStockInputSchema,
  GetProductInputSchema,
  SCHEMA_VERSION,
  SearchKnowledgeInputSchema,
  SearchProductsInputSchema,
  type AiDivision,
  type KnowledgeEntry,
} from "./schemas";
import { retrieveApprovedKnowledge } from "./retrieval";

export interface ObservedToolEvidence {
  verifiedPrices: Map<string, number>;
  observedProducts: KnowledgeProduct[];
  observedWarrantyClaims: string[];
  deniedCrossCustomerOrder: boolean;
  toolCallCount: number;
  handoffTicketId?: string;
}

export interface ToolExecutionContext {
  senderWaId: string;
  senderName: string;
  knowledge?: WholeSiteKnowledge;
  entriesOverride?: KnowledgeEntry[];
  dryRun?: boolean;
  evidence: ObservedToolEvidence;
}

function mapScopeFromDivision(div: AiDivision): "all" | "retail" | "wholesale" {
  if (div === "wholesale") return "wholesale";
  if (div === "hot_deals" || div === "mobiles" || div === "jewellery") return "retail";
  return "all";
}

function resolveLiveStockLabel(p: KnowledgeProduct | FirebaseProduct): {
  inStock: boolean;
  stockQty?: number;
  stockLabel: string;
} {
  const qty = "stockQty" in p && p.stockQty !== undefined ? Number(p.stockQty) : undefined;
  const status = "status" in p ? String(p.status || "active") : "active";
  if (status === "archived" || (qty !== undefined && qty <= 0)) {
    return { inStock: false, stockQty: 0, stockLabel: "Out of stock" };
  }
  return {
    inStock: true,
    ...(qty !== undefined ? { stockQty: qty } : {}),
    stockLabel: qty !== undefined ? `In stock (${qty} pcs)` : "In stock",
  };
}

function extractExplicitWarranty(p: KnowledgeProduct | FirebaseProduct): string | null {
  const text = `${p.description || ""} ${p.description_ta || ""} ${p.name || ""}`;
  const m = text.match(/(\d+\s*(?:year|yr|month|mon|day)s?\s*(?:warranty|guarantee|replacement))/i);
  if (m) return m[1];
  if (/no\s*warranty/i.test(text)) return "No manufacturer warranty stated (3-day YAGA replacement for transit damage)";
  return null;
}

/**
 * Executes a strictly allowlisted, Zod-validated, bounded read-only customer tool.
 * Never grants database write access or raw customer table queries to the LLM.
 */
export async function executeCustomerTool(
  toolName: string,
  rawArgs: unknown,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  if (ctx.evidence.toolCallCount >= 4) {
    return { error: "Tool call budget exceeded for this turn." };
  }
  ctx.evidence.toolCallCount += 1;

  const knowledge = ctx.knowledge || (await getWholeSiteKnowledge());

  if (toolName === "getCatalogStats") {
    const parsed = GetCatalogStatsInputSchema.safeParse(rawArgs || {});
    if (!parsed.success) return { error: "Invalid getCatalogStats inputs" };
    const mobilesCount = knowledge.supabaseCatalog.filter((p) => p.division === "mobiles").length;
    const jewelleryCount = knowledge.supabaseCatalog.filter((p) => p.division === "jewellery").length;
    return {
      divisionRequested: parsed.data.division,
      totalActiveProductsAllDivisions: knowledge.allProducts.length,
      hotDeals: {
        productCount: knowledge.hotDeals.length,
        categoryCount: knowledge.hotDealsCategories.length,
        categories: knowledge.hotDealsCategories.map((c) => ({ name: c.name, count: c.count })),
        url: "https://yagagroup.vercel.app/yaga-hot-deals",
      },
      wholesale: {
        productCount: knowledge.wholesale.length,
        categoryCount: knowledge.wholesaleCategories.length,
        categories: knowledge.wholesaleCategories.slice(0, 15).map((c) => ({ name: c.name, count: c.count })),
        url: "https://yagagroup.vercel.app/yagawholesale",
      },
      mobilesProductCount: mobilesCount,
      jewelleryProductCount: jewelleryCount,
      digitalServicesCount: 9,
      checkedAt: Date.now(),
    };
  }

  if (toolName === "searchProducts") {
    const parsed = SearchProductsInputSchema.safeParse(rawArgs);
    if (!parsed.success) return { error: "Invalid searchProducts inputs" };
    const { query, division, maxPriceInr, limit } = parsed.data;
    const scope = mapScopeFromDivision(division);
    const meta = searchWholeSiteCatalogWithMeta(query, knowledge, { scope, limit });
    const filtered = meta.products
      .filter((p) => (division === "all" ? true : p.division === division || (division === "hot_deals" && p.source === "hot_deals")))
      .filter((p) => (!maxPriceInr ? true : p.price <= maxPriceInr));

    const results = (filtered.length ? filtered : meta.products).slice(0, limit);
    for (const p of results) {
      ctx.evidence.observedProducts.push(p);
      ctx.evidence.verifiedPrices.set(p.id, p.price);
    }
    return {
      allKeywordsMatched: meta.allCoreTokensMatched,
      count: results.length,
      products: results.map((p) => ({
        id: p.id,
        name: p.name,
        division: p.division,
        category: p.category,
        priceInr: p.price,
        mrpInr: p.mrp || null,
        ...resolveLiveStockLabel(p),
        url: p.url,
      })),
    };
  }

  if (toolName === "getProduct") {
    const parsed = GetProductInputSchema.safeParse(rawArgs);
    if (!parsed.success) return { error: "Invalid getProduct inputs" };
    const match = knowledge.allProducts.find(
      (p) => p.id.toLowerCase() === parsed.data.productId.toLowerCase()
    );
    if (!match) return { found: false };
    ctx.evidence.observedProducts.push(match);
    ctx.evidence.verifiedPrices.set(match.id, match.price);
    const warranty = extractExplicitWarranty(match);
    if (warranty) ctx.evidence.observedWarrantyClaims.push(warranty);

    return {
      found: true,
      id: match.id,
      name: match.name,
      division: match.division,
      category: match.category,
      description: match.description || match.description_ta || "",
      priceInr: match.price,
      mrpInr: match.mrp || null,
      moq: match.moq || null,
      wholesaleTiers: match.wholesaleTiers || null,
      explicitWarranty: warranty,
      ...resolveLiveStockLabel(match),
      updatedAt: knowledge.loadedAt,
      url: match.url,
    };
  }

  if (toolName === "getPriceAndStock") {
    const parsed = GetPriceAndStockInputSchema.safeParse(rawArgs);
    if (!parsed.success) return { error: "Invalid getPriceAndStock inputs" };
    const pid = (parsed.data.productId || "").trim();
    const q = (parsed.data.query || "").trim();

    let match: KnowledgeProduct | undefined = pid
      ? knowledge.allProducts.find((p) => p.id.toLowerCase() === pid.toLowerCase())
      : undefined;
    if (!match && q) {
      match = searchWholeSiteCatalogWithMeta(q, knowledge, { limit: 1 }).products[0];
    }
    if (!match) return { found: false };

    // Re-read authoritative Firebase RTDB record directly for hot_deals / wholesale products
    // so an admin price edit takes effect immediately (bypassing 60s catalog cache!).
    let livePrice = match.price;
    let liveMrp = match.mrp || 0;
    let liveStock = resolveLiveStockLabel(match);
    let liveWarranty = extractExplicitWarranty(match);

    if (!ctx.knowledge && (match.source === "hot_deals" || match.source === "wholesale")) {
      const prefix = match.source === "wholesale" ? "wholesale/products" : "products";
      const fresh = await rtdbGet<FirebaseProduct>(`${prefix}/${match.id}`).catch(() => null);
      if (fresh) {
        livePrice = Number(fresh.price) || livePrice;
        liveMrp = Number(fresh.mrp) || liveMrp;
        liveStock = resolveLiveStockLabel(fresh);
        liveWarranty = extractExplicitWarranty(fresh) || liveWarranty;
      }
    }

    ctx.evidence.observedProducts.push({ ...match, price: livePrice, mrp: liveMrp });
    ctx.evidence.verifiedPrices.set(match.id, livePrice);
    if (liveWarranty) ctx.evidence.observedWarrantyClaims.push(liveWarranty);

    return {
      found: true,
      id: match.id,
      name: match.name,
      priceInr: livePrice,
      mrpInr: liveMrp,
      ...liveStock,
      explicitWarranty: liveWarranty,
      checkedAt: Date.now(),
      url: match.url,
    };
  }

  if (toolName === "getPolicy") {
    const parsed = GetPolicyInputSchema.safeParse(rawArgs);
    if (!parsed.success) return { error: "Invalid getPolicy inputs" };
    const entries = await retrieveApprovedKnowledge({
      query: parsed.data.topic,
      division: parsed.data.division,
      limit: 3,
      entriesOverride: ctx.entriesOverride,
    });
    return {
      topic: parsed.data.topic,
      policies: entries.map((e) => ({
        id: e.id,
        title: e.title,
        content: e.content,
        version: e.version,
      })),
    };
  }

  if (toolName === "getOrderStatus") {
    const parsed = GetOrderStatusInputSchema.safeParse(rawArgs);
    if (!parsed.success) return { error: "Invalid getOrderStatus inputs" };
    const senderTail = normalizePhoneTail(ctx.senderWaId);
    if (!senderTail) {
      return { verified: false, reason: "Sender phone identity cannot be verified." };
    }

    const orderRef = (parsed.data.orderRef || "").trim();
    const candidates = await lookupOrdersForSender(ctx.senderWaId, orderRef);
    const owned = candidates.filter((o) => normalizePhoneTail(o.customerPhone) === senderTail);

    if (orderRef && owned.length === 0) {
      // Check without disclosing details whether the ref belongs to a different account
      const [retailOrders, wholesaleOrders] = await Promise.all([
        rtdbGet<Record<string, { id?: string; customerPhone?: string }>>("orders"),
        rtdbGet<Record<string, { id?: string; customerPhone?: string }>>("wholesale/orders"),
      ]);
      const allRefs = [
        ...Object.values(retailOrders || {}),
        ...Object.values(wholesaleOrders || {}),
      ];
      const refLow = orderRef.toLowerCase();
      const belongsToOther = allRefs.some(
        (o) =>
          o?.id &&
          (o.id.toLowerCase() === refLow || o.id.toLowerCase().startsWith(refLow)) &&
          normalizePhoneTail(o.customerPhone) !== senderTail
      );
      if (belongsToOther) {
        ctx.evidence.deniedCrossCustomerOrder = true;
        return {
          verified: false,
          denied: true,
          reason: "Access denied: you can only check orders linked to your own WhatsApp number.",
        };
      }
    }

    return {
      verified: true,
      count: owned.length,
      orders: owned.map((o) => ({
        orderId: o.id.slice(0, 8),
        status: String(o.status || "new").toUpperCase(),
        totalInr: Number(o.total) || 0,
        items: (o.items || []).map((i) => `${i.name || "Item"} x${i.qty || 1}`),
        createdAt: o.createdAt || null,
      })),
    };
  }

  if (toolName === "searchKnowledge") {
    const parsed = SearchKnowledgeInputSchema.safeParse(rawArgs);
    if (!parsed.success) return { error: "Invalid searchKnowledge inputs" };
    const hits = await retrieveApprovedKnowledge({
      query: parsed.data.query,
      division: parsed.data.division,
      locale: parsed.data.locale,
      limit: parsed.data.limit,
      entriesOverride: ctx.entriesOverride,
    });
    return {
      count: hits.length,
      snippets: hits.map((h) => ({
        id: h.id,
        title: h.title,
        content: h.content,
        sourceRef: h.sourceRef,
        version: h.version,
      })),
    };
  }

  if (toolName === "createHandoff") {
    const parsed = CreateHandoffInputSchema.safeParse(rawArgs);
    if (!parsed.success) return { error: "Invalid createHandoff inputs" };
    const ticketId = `hoff_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    ctx.evidence.handoffTicketId = ticketId;
    if (!ctx.dryRun) {
      await rtdbSet(`ai_handoffs/${ticketId}`, {
        id: ticketId,
        waId: ctx.senderWaId,
        customerName: ctx.senderName,
        reason: parsed.data.reason,
        summary: parsed.data.summary || "",
        status: "open",
        createdAt: Date.now(),
        schemaVersion: SCHEMA_VERSION,
      }).catch(() => {});
    }
    return {
      created: true,
      ticketId,
      supportPhone: "+91 97876 08569",
    };
  }

  return { error: `Unknown or unauthorized tool "${toolName}".` };
}
