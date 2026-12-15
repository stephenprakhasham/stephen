import { resolveMetaContentId } from "@/lib/meta-catalog-map";

const RTDB_BASE = "https://yaga-hot-deals-default-rtdb.asia-southeast1.firebasedatabase.app";
const SITE_ORIGIN = "https://yagagroup.vercel.app";

interface FirebaseProduct {
  id?: string;
  metaId?: string;
  name?: string;
  description?: string;
  category?: string;
  price?: number | string;
  mrp?: number | string;
  status?: string;
  hasImage?: boolean;
  imageVersion?: string | number;
}

function csvCell(value: unknown): string {
  const s = String(value ?? "").replace(/\r?\n/g, " ").trim();
  if (/[",]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function googleCategoryFor(cat?: string): string {
  const c = String(cat || "").toLowerCase();
  if (/bangle|jewel|necklace|earring/.test(c)) return "Apparel & Accessories > Jewelry";
  if (/mobile|charger|cable|earbud|neckband|watch|gadget/.test(c)) {
    return "Electronics > Communications > Telephony > Mobile Phone Accessories";
  }
  if (/toy|car|helicopter|rc/.test(c)) return "Toys & Games > Toys";
  if (/christ|chirst|decor|combo/.test(c)) return "Home & Garden > Decor";
  return "Home & Garden";
}

export async function GET(req: Request) {
  try {
    const reqUrl = new URL(req.url);
    const isWholesale = reqUrl.searchParams.get("shop") === "wholesale";
    const prefix = isWholesale ? "wholesale/" : "";

    const res = await fetch(`${RTDB_BASE}/${prefix}products.json`, {
      next: { revalidate: 300 },
    });
    if (!res.ok) {
      return new Response("Failed to fetch catalog", { status: 502 });
    }
    const raw = (await res.json()) as Record<string, FirebaseProduct> | null;
    const products = Object.values(raw || {}).filter(
      (p): p is FirebaseProduct => Boolean(p && p.id && p.status === "active" && p.name)
    );

    const headers = [
      "id",
      "title",
      "description",
      "availability",
      "condition",
      "price",
      "sale_price",
      "link",
      "image_link",
      "brand",
      "google_product_category",
    ];

    const seenIds = new Set<string>();
    const rows: string[] = [headers.join(",")];

    for (const p of products) {
      const contentId = resolveMetaContentId(p);
      if (!contentId || seenIds.has(contentId)) continue;
      seenIds.add(contentId);

      const offerPrice = Number(p.price) || 0;
      const mrp = Number(p.mrp) || 0;
      if (offerPrice <= 0) continue;

      const hasSale = mrp > offerPrice;
      const regularPriceStr = `${(hasSale ? mrp : offerPrice).toFixed(2)} INR`;
      const salePriceStr = hasSale ? `${offerPrice.toFixed(2)} INR` : "";

      const pagePath = isWholesale ? "/yagawholesale" : "/yaga-hot-deals";
      const link = `${SITE_ORIGIN}${pagePath}?category=${encodeURIComponent(p.category || "All")}`;
      const imageLink = p.hasImage
        ? `${SITE_ORIGIN}/api/meta/image/${encodeURIComponent(p.id!)}?v=${encodeURIComponent(
            String(p.imageVersion || "1")
          )}${isWholesale ? "&shop=wholesale" : ""}`
        : `${SITE_ORIGIN}/Festive%20YAGA%20Christmas%20Offer%20Sticker.png`;

      const row = [
        contentId,
        String(p.name).slice(0, 150),
        String(p.description || p.name).slice(0, 5000),
        "in stock",
        "new",
        regularPriceStr,
        salePriceStr,
        link,
        imageLink,
        "YAGA'S MART",
        googleCategoryFor(p.category),
      ].map(csvCell);

      rows.push(row.join(","));
    }

    return new Response(rows.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'inline; filename="yaga-meta-catalog.csv"',
        "Cache-Control": "public, max-age=300, s-maxage=300",
      },
    });
  } catch {
    return new Response("Failed to generate catalog feed", { status: 500 });
  }
}
