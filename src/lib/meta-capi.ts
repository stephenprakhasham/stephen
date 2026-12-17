import crypto from "crypto";

export type MetaCapiActionSource = "website" | "business_messaging" | "system_generated";

export interface MetaServerConversionInput {
  eventName: string;
  eventId?: string;
  value?: number;
  currency?: string;
  contentIds?: string[];
  contentType?: string;
  contents?: unknown[];
  numItems?: number;
  orderId?: string;
  contentName?: string;
  contentCategory?: string;
  leadTier?: "hot" | "warm" | "cold";
  leadScore?: number;
  eventSourceUrl?: string;
  actionSource?: MetaCapiActionSource;
  clientIp?: string;
  userAgent?: string;
  fbp?: string;
  fbc?: string;
  ctwaClid?: string;
  phone?: string;
  email?: string;
  externalId?: string;
  dryRun?: boolean;
}

export interface MetaServerConversionResult {
  ok: boolean;
  skipped?: boolean;
  eventId: string;
  eventName: string;
  actionSource: MetaCapiActionSource;
  reason?: string;
  data?: unknown;
}

function sha256Lower(value: string): string {
  return crypto.createHash("sha256").update(String(value).trim().toLowerCase()).digest("hex");
}

function normalizePhoneForMeta(raw?: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits.length >= 10 ? digits : "";
}

/**
 * Dispatches a server-side Meta Conversions API (v21.0) event for both browser-backed
 * actions and offline/WhatsApp/AI-Voice qualified leads & COD purchases.
 */
export async function sendMetaServerConversion(
  input: MetaServerConversionInput
): Promise<MetaServerConversionResult> {
  const eventName = String(input.eventName || "PageView").trim() || "PageView";
  const eventId = String(input.eventId || crypto.randomUUID()).trim();
  const hasCtwa = Boolean(input.ctwaClid?.trim());
  const actionSource: MetaCapiActionSource = hasCtwa
    ? "business_messaging"
    : input.actionSource || "website";

  if (input.dryRun) {
    return { ok: false, skipped: true, eventId, eventName, actionSource, reason: "dry_run" };
  }

  const token = process.env.META_CAPI_TOKEN?.trim();
  const pixel = process.env.META_PIXEL_ID?.trim() || "1155985870461154";
  const graphVersion = process.env.WHATSAPP_GRAPH_VERSION?.trim() || "v21.0";
  if (!token) {
    return {
      ok: false,
      skipped: true,
      eventId,
      eventName,
      actionSource,
      reason: "META_CAPI_TOKEN not set",
    };
  }

  const userData: Record<string, unknown> = {};
  const normalizedPhone = normalizePhoneForMeta(input.phone);
  if (normalizedPhone) userData.ph = [sha256Lower(normalizedPhone)];
  const email = String(input.email || "").trim().toLowerCase();
  if (email) userData.em = [sha256Lower(email)];
  const externalId = String(input.externalId || "").trim();
  if (externalId) userData.external_id = [sha256Lower(externalId)];
  if (input.clientIp) userData.client_ip_address = input.clientIp;
  if (input.userAgent) userData.client_user_agent = input.userAgent;
  if (input.fbp) userData.fbp = input.fbp;
  if (input.fbc) userData.fbc = input.fbc;
  if (hasCtwa && input.ctwaClid) {
    userData.ctwa_clid = input.ctwaClid.trim();
    const pageId = process.env.META_FB_PAGE_ID?.trim() || process.env.FB_PAGE_ID?.trim();
    if (pageId) userData.page_id = pageId;
  }

  const customData: Record<string, unknown> = {};
  if (input.value !== undefined && input.value !== null && !Number.isNaN(Number(input.value))) {
    customData.value = Number(input.value);
    customData.currency = String(input.currency || "INR");
  } else if (input.currency) {
    customData.currency = String(input.currency);
  }
  if (Array.isArray(input.contentIds) && input.contentIds.length > 0) {
    customData.content_ids = input.contentIds.map(String);
  }
  if (input.contentType) customData.content_type = String(input.contentType);
  if (Array.isArray(input.contents) && input.contents.length > 0) {
    customData.contents = input.contents;
  }
  if (typeof input.numItems === "number") customData.num_items = input.numItems;
  if (input.orderId) customData.order_id = String(input.orderId);
  if (input.contentName) customData.content_name = String(input.contentName);
  if (input.contentCategory) customData.content_category = String(input.contentCategory);
  if (input.leadTier) customData.lead_tier = input.leadTier;
  if (typeof input.leadScore === "number") customData.lead_score = input.leadScore;

  const eventRecord: Record<string, unknown> = {
    event_name: eventName,
    event_time: Math.floor(Date.now() / 1000),
    action_source: actionSource,
    event_id: eventId,
    user_data: userData,
  };
  if (hasCtwa) {
    eventRecord.messaging_channel = "whatsapp";
  }
  if (input.eventSourceUrl) {
    eventRecord.event_source_url = String(input.eventSourceUrl);
  }
  if (Object.keys(customData).length > 0) {
    eventRecord.custom_data = customData;
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(pixel)}/events?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: [eventRecord] }),
      }
    );
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      eventId,
      eventName,
      actionSource,
      data,
      reason: res.ok ? undefined : `http_${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      eventId,
      eventName,
      actionSource,
      reason: err instanceof Error ? err.message : "capi_fetch_failed",
    };
  }
}
