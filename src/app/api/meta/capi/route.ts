import { sendMetaServerConversion } from "@/lib/meta-capi";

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
    const cookies = parseCookies(req.headers.get("cookie"));
    const forwardedFor = req.headers.get("x-forwarded-for");
    const clientIp =
      forwardedFor?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip")?.trim() ||
      undefined;
    const userAgent = req.headers.get("user-agent") || undefined;

    const result = await sendMetaServerConversion({
      eventName: String(payload.eventName || "PageView"),
      eventId: typeof payload.eventId === "string" ? payload.eventId : undefined,
      value:
        payload.value !== undefined && payload.value !== null && !Number.isNaN(Number(payload.value))
          ? Number(payload.value)
          : undefined,
      currency: typeof payload.currency === "string" ? payload.currency : "INR",
      contentIds: Array.isArray(payload.contentIds) ? payload.contentIds.map(String) : undefined,
      contentType: typeof payload.contentType === "string" ? payload.contentType : undefined,
      contents: Array.isArray(payload.contents) ? payload.contents : undefined,
      numItems: typeof payload.numItems === "number" ? payload.numItems : undefined,
      orderId: typeof payload.orderId === "string" ? payload.orderId : undefined,
      eventSourceUrl: typeof payload.eventSourceUrl === "string" ? payload.eventSourceUrl : undefined,
      actionSource: "website",
      clientIp,
      userAgent,
      fbp: String(payload.fbp || cookies._fbp || "").trim() || undefined,
      fbc: String(payload.fbc || cookies._fbc || "").trim() || undefined,
      phone: typeof payload.phone === "string" ? payload.phone : undefined,
      email: typeof payload.email === "string" ? payload.email : undefined,
      externalId: typeof payload.externalId === "string" ? payload.externalId : undefined,
    });

    if (result.skipped) {
      return Response.json(
        { ok: false, skipped: true, reason: result.reason || "META_CAPI_TOKEN not set" },
        { status: 200 }
      );
    }

    return Response.json({ ok: result.ok, data: result.data }, { status: result.ok ? 200 : 502 });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "CAPI failed";
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
