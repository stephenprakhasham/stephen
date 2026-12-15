import { resolveFirebaseProductId } from "@/lib/meta-catalog-map";

const RTDB_BASE = "https://yaga-hot-deals-default-rtdb.asia-southeast1.firebasedatabase.app";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const productId = resolveFirebaseProductId(decodeURIComponent(id));
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(productId)) {
      return new Response("Invalid product ID", { status: 400 });
    }

    const url = new URL(req.url);
    let version = url.searchParams.get("v")?.trim() || "";
    const shopPrefix = url.searchParams.get("shop") === "wholesale" ? "wholesale/" : "";
    const kind = url.searchParams.get("kind") === "banner" ? "banner" : "product";
    const metaNode = kind === "banner" ? "banners" : "products";
    const imageNode = kind === "banner" ? "bannerImages" : "images";

    if (!version) {
      const prodRes = await fetch(
        `${RTDB_BASE}/${shopPrefix}${metaNode}/${encodeURIComponent(productId)}.json`,
        { next: { revalidate: 300 } }
      );
      if (prodRes.ok) {
        const prod = await prodRes.json();
        if (prod?.imageVersion) version = String(prod.imageVersion);
      }
    }
    if (!version) version = "1";

    const imgRes = await fetch(
      `${RTDB_BASE}/${shopPrefix}${imageNode}/${encodeURIComponent(productId)}/${encodeURIComponent(version)}.json`,
      { next: { revalidate: 3600 } }
    );
    if (!imgRes.ok) {
      return new Response("Image not found", { status: 404 });
    }
    const imgRec = await imgRes.json();
    const dataUrl = String(imgRec?.dataUrl || "");
    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
    if (!match) {
      return new Response("Image unavailable", { status: 404 });
    }

    const mime = match[1];
    const buffer = Buffer.from(match[2], "base64");
    return new Response(buffer, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
      },
    });
  } catch {
    return new Response("Failed to load image", { status: 500 });
  }
}
