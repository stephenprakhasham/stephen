import crypto from "crypto";
import { getCloudinaryConfig, signCloudinaryParams } from "@/lib/cloudinary";
import { rtdbGet, rtdbSet } from "@/lib/rtdb";

export type SlideshowTransitionStyle =
  | "smoothleft"
  | "fadeblack"
  | "wipeup"
  | "dissolve"
  | "circleopen"
  | "mixed";

export interface SlideshowScenePreset {
  id: "hero_pedestal" | "lifestyle_desk" | "closeup_bokeh" | "dark_gold" | "festive_offer";
  label: string;
  badge: string;
  prompt: string;
  fallbackHex: string;
}

export const SLIDESHOW_SCENES: SlideshowScenePreset[] = [
  {
    id: "hero_pedestal",
    label: "Hero Studio Pedestal",
    badge: "🏛️ Scene 1 · Hero",
    prompt:
      "Keep the exact product completely unchanged and place it resting naturally on a luxury white marble studio pedestal with soft warm golden sunlight and creamy bokeh background, commercial editorial photography, vertical 9:16 framing, no text",
    fallbackHex: "f8fafc",
  },
  {
    id: "lifestyle_desk",
    label: "Warm Lifestyle Table",
    badge: "🪴 Scene 2 · Lifestyle",
    prompt:
      "Keep the exact product completely unchanged in a warm sunlit luxury lifestyle flat-lay on a natural oak wooden table with soft morning shadows and subtle floral accents, editorial commercial photography, vertical 9:16 framing, no text",
    fallbackHex: "fef3c7",
  },
  {
    id: "closeup_bokeh",
    label: "Luxury Crystal Bokeh",
    badge: "✨ Scene 3 · Detail",
    prompt:
      "Keep the exact product completely unchanged in a close-up dramatic angle on a sleek reflective glass surface with soft emerald and champagne bokeh lights, shallow depth of field, high-end commercial photography, vertical 9:16 framing, no text",
    fallbackHex: "ecfdf5",
  },
  {
    id: "dark_gold",
    label: "Luxury Dark & Gold",
    badge: "🖤 Scene 4 · Premium",
    prompt:
      "Keep the exact product completely unchanged resting on a matte black obsidian stone podium under a dramatic warm amber and gold studio spotlight, ultra luxury commercial photography, vertical 9:16 framing, no text",
    fallbackHex: "0f172a",
  },
  {
    id: "festive_offer",
    label: "Festive Silk Showcase",
    badge: "🎉 Scene 5 · Showcase",
    prompt:
      "Keep the exact product completely unchanged displayed on rich royal velvet silk fabric with soft warm festive golden rim lighting and luxury boutique atmosphere, commercial photography, vertical 9:16 framing, no text",
    fallbackHex: "1e1b4b",
  },
];

export interface GeneratedSlideItem {
  sceneId: SlideshowScenePreset["id"];
  label: string;
  badge: string;
  backdropUrl: string;
  compositeUrl: string;
  bgPublicId?: string;
  source: "flux_kontext" | "pollinations" | "fallback";
}

export interface AiSlideshowDraft {
  id: string;
  productTitle: string;
  price?: number;
  mrp?: number;
  sourceImageUrl: string;
  productPublicId: string;
  showPriceBadge: boolean;
  transitionStyle: SlideshowTransitionStyle;
  slideDurationSec: number;
  slides: GeneratedSlideItem[];
  updatedAt: number;
}

const SLIDESHOW_DRAFT_PATH = "marketing/aiSlideshowDraft";

export async function getAiSlideshowDraft(): Promise<AiSlideshowDraft | null> {
  return rtdbGet<AiSlideshowDraft>(SLIDESHOW_DRAFT_PATH).catch(() => null);
}

export async function saveAiSlideshowDraft(draft: AiSlideshowDraft | null): Promise<void> {
  await rtdbSet(SLIDESHOW_DRAFT_PATH, draft);
}

async function uploadBufferToCloudinary(
  buffer: Buffer,
  mimeType: string,
  folder: string,
  publicIdHint: string
): Promise<{ ok: boolean; publicId?: string; secureUrl?: string; reason?: string }> {
  const cfg = getCloudinaryConfig();
  if (!cfg) return { ok: false, reason: "Cloudinary credentials missing" };

  const timestamp = Math.floor(Date.now() / 1000);
  const cleanId = publicIdHint.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);
  const params = { folder, public_id: cleanId, timestamp, overwrite: "true" };
  const signature = signCloudinaryParams(params, cfg.apiSecret);

  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), `${cleanId}.jpg`);
  form.append("api_key", cfg.apiKey);
  form.append("timestamp", String(timestamp));
  form.append("folder", folder);
  form.append("public_id", cleanId);
  form.append("overwrite", "true");
  form.append("signature", signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`, {
    method: "POST",
    body: form,
  });
  const json = (await res.json().catch(() => null)) as {
    public_id?: string;
    secure_url?: string;
    error?: { message?: string };
  } | null;

  if (!res.ok || !json?.public_id || !json?.secure_url) {
    return { ok: false, reason: json?.error?.message || `Cloudinary upload HTTP ${res.status}` };
  }
  return { ok: true, publicId: json.public_id, secureUrl: json.secure_url };
}

async function fetchImageBuffer(imageUrl: string): Promise<{ buffer: Buffer; mimeType: string }> {
  if (imageUrl.startsWith("data:image/")) {
    const match = imageUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error("Invalid base64 image data URL");
    return { buffer: Buffer.from(match[2], "base64"), mimeType: match[1] };
  }
  const absUrl = imageUrl.startsWith("/")
    ? `${process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app"}${imageUrl}`
    : imageUrl;
  const res = await fetch(absUrl, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Failed to fetch source image (${res.status})`);
  const mimeType = res.headers.get("content-type") || "image/jpeg";
  return { buffer: Buffer.from(await res.arrayBuffer()), mimeType };
}

const FLUX_KONTEXT_SPACE = "https://black-forest-labs-flux-1-kontext-dev.hf.space";

async function uploadToFluxKontextSpace(buffer: Buffer, mimeType: string): Promise<string | null> {
  try {
    const form = new FormData();
    form.append("files", new Blob([new Uint8Array(buffer)], { type: mimeType || "image/jpeg" }), "product.jpg");
    const r = await fetch(`${FLUX_KONTEXT_SPACE}/gradio_api/upload`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return null;
    const files = (await r.json().catch(() => null)) as string[] | null;
    return files?.[0] || null;
  } catch {
    return null;
  }
}

async function generateWithFreeFluxKontext(gradioPath: string, prompt: string, seed: number): Promise<Buffer | null> {
  try {
    const postRes = await fetch(`${FLUX_KONTEXT_SPACE}/gradio_api/call/infer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: [
          { path: gradioPath, meta: { _type: "gradio.FileData" } },
          prompt,
          seed,
          false,
          2.5,
          18,
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!postRes.ok) return null;
    const pj = (await postRes.json().catch(() => null)) as { event_id?: string } | null;
    if (!pj?.event_id) return null;
    const sseRes = await fetch(`${FLUX_KONTEXT_SPACE}/gradio_api/call/infer/${pj.event_id}`, {
      signal: AbortSignal.timeout(90000),
    });
    if (!sseRes.ok) return null;
    const sseText = await sseRes.text();
    const match = sseText.match(/event:\s*complete[\s\S]*?data:\s*(\[[\s\S]*?\])\s*(?:\n|$)/);
    if (!match) return null;
    const arr = JSON.parse(match[1]) as Array<{ url?: string }>;
    const outUrl = arr?.[0]?.url;
    if (!outUrl) return null;
    const imgRes = await fetch(outUrl, { signal: AbortSignal.timeout(25000) });
    if (!imgRes.ok) return null;
    const buf = Buffer.from(await imgRes.arrayBuffer());
    return buf.byteLength > 3000 ? buf : null;
  } catch {
    return null;
  }
}

async function fetchPollinationsBackdrop(prompt: string, seed: number): Promise<Buffer | null> {
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(
    prompt
  )}?width=1080&height=1920&nologo=true&seed=${seed}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(28000) });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") || "";
    if (!ct.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.byteLength > 2000 ? buf : null;
  } catch {
    return null;
  }
}

export function buildCompositeSlideUrl(opts: {
  cloudName: string;
  bgPublicId?: string;
  fallbackHex: string;
  productPublicId: string;
  sceneId: SlideshowScenePreset["id"];
  productTitle: string;
  price?: number;
  showPriceBadge: boolean;
}): string {
  const prodOverlay = opts.productPublicId.replace(/\//g, ":");
  const transforms: string[] = [
    "w_1080,h_1920,c_fill",
    `l_${prodOverlay},w_820,h_820,c_fit,r_28,e_shadow:60,g_center,y_-60`,
  ];

  if (opts.showPriceBadge && (opts.sceneId === "hero_pedestal" || opts.sceneId === "festive_offer")) {
    const titleSafe = encodeURIComponent(
      opts.productTitle.replace(/[,/%]/g, " ").trim().slice(0, 34) || "YAGA SPECIAL"
    );
    transforms.push(
      `l_text:Arial_46_bold:${titleSafe},co_rgb:ffffff,b_rgb:0f172acc,g_south,y_280,r_18`
    );
    if (opts.price && opts.price > 0) {
      const badgeText = encodeURIComponent(`ONLY Rs.${Math.round(opts.price)}`);
      transforms.push(
        `l_text:Arial_54_bold:${badgeText},co_rgb:ffffff,b_rgb:ea580c,g_south,y_180,r_20`
      );
    }
  }

  const base = opts.bgPublicId
    ? `${opts.bgPublicId}.jpg`
    : `${opts.productPublicId}.jpg`;
  return `https://res.cloudinary.com/${opts.cloudName}/image/upload/${transforms.join("/")}/${base}`;
}

export async function generateAiStudioSlides(input: {
  imageUrl: string;
  productTitle: string;
  price?: number;
  mrp?: number;
  showPriceBadge?: boolean;
  transitionStyle?: SlideshowTransitionStyle;
  slideDurationSec?: number;
  onlySceneId?: SlideshowScenePreset["id"];
}): Promise<{ ok: boolean; draft?: AiSlideshowDraft; error?: string }> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    return { ok: false, error: "Cloudinary credentials are not configured." };
  }

  const existing = await getAiSlideshowDraft();
  const runSeed = Math.floor(Date.now() % 1000000);
  let productPublicId =
    existing && existing.sourceImageUrl === input.imageUrl && existing.productPublicId
      ? existing.productPublicId
      : "";

  let sourceBuffer: Buffer | null = null;
  let sourceMime = "image/jpeg";
  try {
    const fetched = await fetchImageBuffer(input.imageUrl);
    sourceBuffer = fetched.buffer;
    sourceMime = fetched.mimeType;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to load source image",
    };
  }

  if (!productPublicId && sourceBuffer) {
    const up = await uploadBufferToCloudinary(
      sourceBuffer,
      sourceMime,
      "yaga-slideshow-inputs",
      `prod_${runSeed}_${crypto.randomBytes(3).toString("hex")}`
    );
    if (!up.ok || !up.publicId) {
      return { ok: false, error: up.reason || "Failed to upload product image" };
    }
    productPublicId = up.publicId;
  }

  const gradioPath = sourceBuffer ? await uploadToFluxKontextSpace(sourceBuffer, sourceMime) : null;

  const targetScenes = input.onlySceneId
    ? SLIDESHOW_SCENES.filter((s) => s.id === input.onlySceneId)
    : SLIDESHOW_SCENES;

  const generated: GeneratedSlideItem[] = [];
  for (let idx = 0; idx < targetScenes.length; idx++) {
    const scene = targetScenes[idx];
    const seed = runSeed + idx * 137 + Math.floor(Math.random() * 97);
    const prompt = `${scene.prompt}. Subject: ${input.productTitle.slice(0, 45)}`;

    let buf: Buffer | null = null;
    let source: "flux_kontext" | "pollinations" | "fallback" = "fallback";
    if (gradioPath) {
      buf = await generateWithFreeFluxKontext(gradioPath, prompt, seed);
      if (buf) source = "flux_kontext";
    }
    if (!buf) {
      buf = await fetchPollinationsBackdrop(prompt, seed);
      if (buf) source = "pollinations";
    }

    let bgPublicId: string | undefined;
    let backdropUrl = "";
    if (buf) {
      const upBg = await uploadBufferToCloudinary(
        buf,
        source === "flux_kontext" ? "image/webp" : "image/jpeg",
        "yaga-slideshow-bgs",
        `bg_${scene.id}_${seed}`
      );
      if (upBg.ok && upBg.publicId && upBg.secureUrl) {
        bgPublicId = upBg.publicId;
        backdropUrl = upBg.secureUrl;
      }
    }

    // For FLUX.1-Kontext full-screen AI recreations, use the full recreated photo directly (no pasted square)!
    const compositeUrl =
      source === "flux_kontext" && backdropUrl
        ? backdropUrl.replace("/image/upload/", "/image/upload/w_1080,h_1920,c_fill,g_auto,q_auto/")
        : buildCompositeSlideUrl({
            cloudName: cfg.cloudName,
            bgPublicId,
            fallbackHex: scene.fallbackHex,
            productPublicId,
            sceneId: scene.id,
            productTitle: input.productTitle,
            price: input.price,
            showPriceBadge: input.showPriceBadge ?? false,
          });

    generated.push({
      sceneId: scene.id,
      label: scene.label,
      badge: scene.badge,
      backdropUrl: backdropUrl || compositeUrl,
      compositeUrl,
      bgPublicId,
      source,
    });
  }

  const mergedSlides =
    input.onlySceneId && existing?.slides?.length
      ? existing.slides.map((s) => generated.find((g) => g.sceneId === s.sceneId) || s)
      : generated;

  const draft: AiSlideshowDraft = {
    id: `sld_${Date.now()}`,
    productTitle: input.productTitle.trim() || "YAGA Special Offer",
    price: input.price,
    mrp: input.mrp,
    sourceImageUrl: input.imageUrl,
    productPublicId,
    showPriceBadge: input.showPriceBadge ?? false,
    transitionStyle: input.transitionStyle || "mixed",
    slideDurationSec: Math.max(3, Math.min(7, Number(input.slideDurationSec) || 4)),
    slides: mergedSlides,
    updatedAt: Date.now(),
  };

  await saveAiSlideshowDraft(draft);
  return { ok: true, draft };
}
