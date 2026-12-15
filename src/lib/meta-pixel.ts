"use client";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

export interface MetaCapiUserData {
  phone?: string;
  email?: string;
  externalId?: string;
}

export interface MetaContentItem {
  id: string;
  quantity: number;
  item_price?: number;
}

function getCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : undefined;
}

export function trackMetaEvent(
  eventName: string,
  params: Record<string, unknown> = {},
  userData?: MetaCapiUserData
): string {
  const eventId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `ev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  try {
    if (typeof window !== "undefined" && typeof window.fbq === "function") {
      window.fbq("track", eventName, params, { eventID: eventId });
    }
  } catch {
    // ignore pixel errors
  }

  try {
    if (typeof window !== "undefined") {
      const payload = {
        eventName,
        eventId,
        value: typeof params.value === "number" ? params.value : Number(params.value) || undefined,
        currency: typeof params.currency === "string" ? params.currency : "INR",
        contentIds: Array.isArray(params.content_ids) ? params.content_ids : undefined,
        contentType: typeof params.content_type === "string" ? params.content_type : undefined,
        contents: Array.isArray(params.contents) ? params.contents : undefined,
        numItems: typeof params.num_items === "number" ? params.num_items : undefined,
        orderId: typeof params.order_id === "string" ? params.order_id : undefined,
        eventSourceUrl: window.location.href,
        fbp: getCookie("_fbp"),
        fbc: getCookie("_fbc"),
        phone: userData?.phone,
        email: userData?.email,
        externalId: userData?.externalId,
      };
      fetch("/api/meta/capi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // ignore beacon errors
  }

  return eventId;
}
