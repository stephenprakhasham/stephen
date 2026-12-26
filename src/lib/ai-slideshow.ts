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
      "luxury white marble studio pedestal empty center stage soft warm golden rim lighting commercial product photography background minimal clean vertical 9:16",
    fallbackHex: "f8fafc",
  },
  {
    id: "lifestyle_desk",
    label: "Warm Lifestyle Table",
    badge: "🪴 Scene 2 · Lifestyle",
    prompt:
      "minimalist warm oak wooden tabletop empty center soft morning window sunlight subtle indoor plant bokeh commercial photography background vertical 9:16",
    fallbackHex: "fef3c7",
  },
  {
    id: "closeup_bokeh",
    label: "Luxury Crystal Bokeh",
    badge: "✨ Scene 3 · Detail",
    prompt:
      "sleek frosted glass studio surface empty center soft emerald and champagne bokeh lights shallow depth of field commercial photography background vertical 9:16",
    fallbackHex: "ecfdf5",
  },
  {
    id: "dark_gold",
    label: "Luxury Dark & Gold",
    badge: "🖤 Scene 4 · Premium",
    prompt:
      "matte black obsidian stone podium empty center dramatic warm amber and gold spotlight studio photography background ultra clean vertical 9:16",
    fallbackHex: "0f172a",
  },
  {
    id: "festive_offer",
    label: "Festive Offer Spotlight",
    badge: "🎉 Scene 5 · Offer CTA",
    prompt:
      "vibrant royal indigo and warm saffron gradient studio stage empty center soft celebratory light rays clean luxury e-commerce backdrop vertical 9:16",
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
  source: "pollinations" | "fallback";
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

  if (!productPublicId) {
    try {
      const { buffer, mimeType } = await fetchImageBuffer(input.imageUrl);
      const up = await uploadBufferToCloudinary(
        buffer,
        mimeType,
        "yaga-slideshow-inputs",
        `prod_${runSeed}_${crypto.randomBytes(3).toString("hex")}`
      );
      if (!up.ok || !up.publicId) {
        return { ok: false, error: up.reason || "Failed to upload product image" };
      }
      productPublicId = up.publicId;
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to load source image",
      };
    }
  }

  const targetScenes = input.onlySceneId
    ? SLIDESHOW_SCENES.filter((s) => s.id === input.onlySceneId)
    : SLIDESHOW_SCENES;

  const generated: GeneratedSlideItem[] = [];
  for (let idx = 0; idx < targetScenes.length; idx++) {
    const scene = targetScenes[idx];
    const seed = runSeed + idx * 137 + Math.floor(Math.random() * 97);
    const prompt = `${scene.prompt}, tailored for ${input.productTitle.slice(0, 40)}`;
    let buf = await fetchPollinationsBackdrop(prompt, seed);
    if (!buf) {
      await new Promise((r) => setTimeout(r, 1200));
      buf = await fetchPollinationsBackdrop(prompt, seed + 7);
    }
    let bgPublicId: string | undefined;
    let backdropUrl = "";
    let source: "pollinations" | "fallback" = "fallback";

    if (buf) {
      const upBg = await uploadBufferToCloudinary(
        buf,
        "image/jpeg",
        "yaga-slideshow-bgs",
        `bg_${scene.id}_${seed}`
      );
      if (upBg.ok && upBg.publicId && upBg.secureUrl) {
        bgPublicId = upBg.publicId;
        backdropUrl = upBg.secureUrl;
        source = "pollinations";
      }
    }

    const compositeUrl = buildCompositeSlideUrl({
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
    if (idx < targetScenes.length - 1) {
      await new Promise((r) => setTimeout(r, 500));
    }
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
