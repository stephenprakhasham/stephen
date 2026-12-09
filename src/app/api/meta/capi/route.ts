import crypto from "crypto";

const hash = (v: string) =>
  crypto.createHash("sha256").update(String(v).trim().toLowerCase()).digest("hex");

export async function POST(req: Request) {
  try {
    const { phone, email, eventId, value, eventName } = await req.json();
    const token = process.env.META_CAPI_TOKEN;
    const pixel = process.env.META_PIXEL_ID || "1155985870461154";
    if (!token) {
      return Response.json({ ok: false, error: "META_CAPI_TOKEN not set" }, { status: 400 });
    }
    const digits = String(phone || "").replace(/\D/g, "");
    if (digits.length < 10) {
      return Response.json({ ok: false, error: "Invalid phone" }, { status: 400 });
    }
    const body = {
      data: [
        {
          event_name: eventName || "Lead",
          event_time: Math.floor(Date.now() / 1000),
          user_data: {
            ph: [hash(digits)],
            ...(email ? { em: [hash(email)] } : {}),
          },
          custom_data: { value: Number(value) || 0, currency: "INR" },
          event_id: eventId || crypto.randomUUID(),
        },
      ],
    };
    const r = await fetch(
      `https://graph.facebook.com/v21.0/${pixel}/events?access_token=${token}`,
      {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }
    );
    const data = await r.json();
    return Response.json({ ok: r.ok, data });
  } catch (e: any) {
    return Response.json({ ok: false, error: e?.message || "CAPI failed" }, { status: 500 });
  }
}