import crypto from "crypto";

const hash = (v: string) =>
  crypto.createHash("sha256").update(String(v).trim().toLowerCase()).digest("hex");

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export async function POST(req: Request) {
  try {
    const payload = await req.json();
    const token = process.env.META_CAPI_TOKEN;
    const pixel = process.env.META_PIXEL_ID || "1155985870461154";
    if (!token) {
      return Response.json(
        { ok: false, skipped: true, reason: "META_CAPI_TOKEN not set" },
        { status: 200 }
      );
    }

    const cookies = parseCookies(req.headers.get("cookie"));
    const forwardedFor = req.headers.get("x-forwarded-for");
    const clientIp =
      forwardedFor?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip")?.trim() ||
      undefined;
    const userAgent = req.headers.get("user-agent") || undefined;

    const digits = String(payload.phone || "").replace(/\D/g, "");
    const normalizedPhone =
      digits.length === 10 ? `91${digits}` : digits.length >= 10 ? digits : "";
    const email = String(payload.email || "").trim().toLowerCase();
    const externalId = String(payload.externalId || "").trim();
    const fbp = String(payload.fbp || cookies._fbp || "").trim() || undefined;
    const fbc = String(payload.fbc || cookies._fbc || "").trim() || undefined;

    const user_data: Record<string, unknown> = {};
    if (normalizedPhone) user_data.ph = [hash(normalizedPhone)];
    if (email) user_data.em = [hash(email)];
    if (externalId) user_data.external_id = [hash(externalId)];
    if (clientIp) user_data.client_ip_address = clientIp;
    if (userAgent) user_data.client_user_agent = userAgent;
    if (fbp) user_data.fbp = fbp;
    if (fbc) user_data.fbc = fbc;

    const custom_data: Record<string, unknown> = {};
    if (payload.value !== undefined && payload.value !== null && !Number.isNaN(Number(payload.value))) {
      custom_data.value = Number(payload.value);
      custom_data.currency = String(payload.currency || "INR");
    } else if (payload.currency) {
      custom_data.currency = String(payload.currency);
    }
    if (Array.isArray(payload.contentIds) && payload.contentIds.length > 0) {
      custom_data.content_ids = payload.contentIds.map(String);
    }
    if (payload.contentType) {
      custom_data.content_type = String(payload.contentType);
    }
    if (Array.isArray(payload.contents) && payload.contents.length > 0) {
      custom_data.contents = payload.contents;
    }
    if (typeof payload.numItems === "number") {
      custom_data.num_items = payload.numItems;
    }
    if (payload.orderId) {
      custom_data.order_id = String(payload.orderId);
    }

    const eventRecord: Record<string, unknown> = {
      event_name: String(payload.eventName || "PageView"),
      event_time: Math.floor(Date.now() / 1000),
      action_source: "website",
      event_id: String(payload.eventId || crypto.randomUUID()),
      user_data,
    };

    if (payload.eventSourceUrl) {
      eventRecord.event_source_url = String(payload.eventSourceUrl);
    }
    if (Object.keys(custom_data).length > 0) {
      eventRecord.custom_data = custom_data;
    }

    const r = await fetch(
      `https://graph.facebook.com/v21.0/${pixel}/events?access_token=${token}`,
      {
        method: "POST",
        body: JSON.stringify({ data: [eventRecord] }),
        headers: { "Content-Type": "application/json" },
      }
    );
    const data = await r.json();
    return Response.json({ ok: r.ok, data }, { status: r.ok ? 200 : 502 });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "CAPI failed";
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
