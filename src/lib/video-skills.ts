import type { ReelThemePreset } from "@/lib/cloudinary";

export type VideoEditingSkillId =
  | "auto"
  | "random"
  | "neon_hyper_cut"
  | "luxury_velvet"
  | "tech_macro_grid"
  | "mega_flash_urgency"
  | "wholesale_catalogue"
  | "imax_anamorphic_blockbuster"
  | "cyber_glitch_trailerslam"
  | "hollywood_golden_slowmo";

export type BrandLogoVariant =
  | "auto"
  | "royal_crest"
  | "neon_crest"
  | "minimal_luxe";

export type TypographyStyle =
  | "cyber_kinetic"
  | "editorial_serif"
  | "tech_clean"
  | "flash_bold"
  | "trade_grid"
  | "hollywood_impact";

export type CameraMotionStyle =
  | "whip_snap_zoom"
  | "drone_orbital_glide"
  | "macro_pan_crop"
  | "strobe_punch"
  | "steady_showcase"
  | "anamorphic_dolly_push"
  | "glitch_whip_slam"
  | "cinematic_rack_focus";

export type LightLeakStyle =
  | "rgb_prism"
  | "gold_bokeh"
  | "cyan_scan"
  | "ember_spark"
  | "clean_grid"
  | "anamorphic_cyan";

export interface VideoEditingSkillProfile {
  id: Exclude<VideoEditingSkillId, "auto" | "random">;
  name: string;
  tagline: string;
  logoVariant: Exclude<BrandLogoVariant, "auto">;
  typographyStyle: TypographyStyle;
  themeDefault: Exclude<ReelThemePreset, "auto_rotate">;
  pacingMs: number;
  cameraMotion: CameraMotionStyle;
  shakeStrength: number;
  parallaxDepth: number;
  lightLeakStyle: LightLeakStyle;
  splitScreenAct2: boolean;
  sfxStyle: "tamil_kuthu" | "flash_sfx" | "pop_groove";
  cloudinaryTransitions: string[];
}

export const VIDEO_EDITING_SKILLS: VideoEditingSkillProfile[] = [
  {
    id: "neon_hyper_cut",
    name: "Neon Hyper-Cut",
    tagline: "Fast rhythmic cuts, whip-zooms, bass-drop shake & RGB strobe flash",
    logoVariant: "neon_crest",
    typographyStyle: "cyber_kinetic",
    themeDefault: "midnight_cyan",
    pacingMs: 1650,
    cameraMotion: "whip_snap_zoom",
    shakeStrength: 0.85,
    parallaxDepth: 0.9,
    lightLeakStyle: "rgb_prism",
    splitScreenAct2: true,
    sfxStyle: "flash_sfx",
    cloudinaryTransitions: ["squeezeh", "pixelize", "diagtl", "hblur", "circleopen"],
  },
  {
    id: "luxury_velvet",
    name: "Luxury Velvet Showcase",
    tagline: "Smooth orbital drone parallax, golden bokeh light leaks & editorial gold serif",
    logoVariant: "royal_crest",
    typographyStyle: "editorial_serif",
    themeDefault: "royal_gold",
    pacingMs: 2250,
    cameraMotion: "drone_orbital_glide",
    shakeStrength: 0.25,
    parallaxDepth: 1.0,
    lightLeakStyle: "gold_bokeh",
    splitScreenAct2: true,
    sfxStyle: "tamil_kuthu",
    cloudinaryTransitions: ["circleopen", "fade", "wipetr", "fadegrays", "diagbl"],
  },
  {
    id: "tech_macro_grid",
    name: "Tech Macro & Spec Grid",
    tagline: "Tight macro crops, dual split-screen comparisons & clean cyber scan lines",
    logoVariant: "minimal_luxe",
    typographyStyle: "tech_clean",
    themeDefault: "cyber_emerald",
    pacingMs: 2000,
    cameraMotion: "macro_pan_crop",
    shakeStrength: 0.45,
    parallaxDepth: 0.75,
    lightLeakStyle: "cyan_scan",
    splitScreenAct2: true,
    sfxStyle: "flash_sfx",
    cloudinaryTransitions: ["hlslice", "vdslice", "squeezev", "wipetl", "circleopen"],
  },
  {
    id: "mega_flash_urgency",
    name: "Mega Flash Urgency",
    tagline: "High-impact discount bursts, animated MRP slash & punchy countdown transitions",
    logoVariant: "royal_crest",
    typographyStyle: "flash_bold",
    themeDefault: "crimson_luxe",
    pacingMs: 1800,
    cameraMotion: "strobe_punch",
    shakeStrength: 0.75,
    parallaxDepth: 0.85,
    lightLeakStyle: "ember_spark",
    splitScreenAct2: true,
    sfxStyle: "tamil_kuthu",
    cloudinaryTransitions: ["diagbr", "squeezeh", "pixelize", "hlslice", "wipetr"],
  },
  {
    id: "wholesale_catalogue",
    name: "Wholesale Trade Reel",
    tagline: "Clean multi-SKU grid cards, B2B dealer pricing & steady showcase pan",
    logoVariant: "minimal_luxe",
    typographyStyle: "trade_grid",
    themeDefault: "royal_gold",
    pacingMs: 2150,
    cameraMotion: "steady_showcase",
    shakeStrength: 0.2,
    parallaxDepth: 0.65,
    lightLeakStyle: "clean_grid",
    splitScreenAct2: true,
    sfxStyle: "pop_groove",
    cloudinaryTransitions: ["wipetr", "wipetl", "fade", "hlslice", "circleopen"],
  },
  {
    id: "imax_anamorphic_blockbuster",
    name: "IMAX Anamorphic Blockbuster",
    tagline: "Hollywood 2.39:1 matte framing, cyan anamorphic lens flares, teal-orange grade & dolly crash zooms",
    logoVariant: "neon_crest",
    typographyStyle: "hollywood_impact",
    themeDefault: "midnight_cyan",
    pacingMs: 1750,
    cameraMotion: "anamorphic_dolly_push",
    shakeStrength: 0.72,
    parallaxDepth: 1.0,
    lightLeakStyle: "anamorphic_cyan",
    splitScreenAct2: true,
    sfxStyle: "flash_sfx",
    cloudinaryTransitions: ["diagtl", "squeezeh", "circleopen", "fade", "wipetr"],
  },
  {
    id: "cyber_glitch_trailerslam",
    name: "Cyber Glitch Trailer Slam",
    tagline: "Trailer impact slams, RGB chromatic aberration splits, speed-ramp whips & laser slice cuts",
    logoVariant: "neon_crest",
    typographyStyle: "cyber_kinetic",
    themeDefault: "cyber_emerald",
    pacingMs: 1550,
    cameraMotion: "glitch_whip_slam",
    shakeStrength: 0.9,
    parallaxDepth: 0.95,
    lightLeakStyle: "rgb_prism",
    splitScreenAct2: true,
    sfxStyle: "flash_sfx",
    cloudinaryTransitions: ["pixelize", "squeezeh", "hlslice", "vdslice", "diagbr"],
  },
  {
    id: "hollywood_golden_slowmo",
    name: "Hollywood Golden Slow-Mo",
    tagline: "Warm cinema bokeh flares, silky rack-focus zoom reveals & metallic gold display typography",
    logoVariant: "royal_crest",
    typographyStyle: "editorial_serif",
    themeDefault: "royal_gold",
    pacingMs: 2100,
    cameraMotion: "cinematic_rack_focus",
    shakeStrength: 0.35,
    parallaxDepth: 1.0,
    lightLeakStyle: "gold_bokeh",
    splitScreenAct2: true,
    sfxStyle: "pop_groove",
    cloudinaryTransitions: ["fade", "circleopen", "wipetl", "diagbl", "fadegrays"],
  },
];

export function listVideoEditingSkills(): VideoEditingSkillProfile[] {
  return VIDEO_EDITING_SKILLS;
}

export interface SkillSelectionInput {
  title: string;
  category: string;
  shop: "hot_deals" | "wholesale";
  kind: "product" | "banner";
  price?: number;
  mrp?: number;
  skillOverride?: VideoEditingSkillId;
  logoOverride?: BrandLogoVariant;
  recentSkillIds?: string[];
}

export interface SelectedVideoSkill extends VideoEditingSkillProfile {
  logoVariantResolved: Exclude<BrandLogoVariant, "auto">;
  discountPct: number;
  selectionReason: string;
}

/**
 * Selects the best Video Editing Skill (typography, animated YAGA crest,
 * camera physics, transition style, and SFX rhythm) for a candidate product/banner.
 */
export function selectVideoEditingSkill(
  input: SkillSelectionInput
): SelectedVideoSkill {
  const price = Number(input.price) || 0;
  const mrp = Number(input.mrp) || 0;
  const discountPct =
    price > 0 && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

  let chosenId: Exclude<VideoEditingSkillId, "auto" | "random"> | null =
    input.skillOverride && input.skillOverride !== "auto" && input.skillOverride !== "random"
      ? input.skillOverride
      : null;
  let selectionReason = chosenId ? `Manual override (${chosenId})` : "";

  if (!chosenId && input.skillOverride === "random") {
    const eligiblePool =
      input.shop === "wholesale"
        ? VIDEO_EDITING_SKILLS
        : VIDEO_EDITING_SKILLS.filter((s) => s.id !== "wholesale_catalogue");
    const recent = new Set((input.recentSkillIds || []).filter(Boolean));
    const fresh = eligiblePool.filter((s) => !recent.has(s.id));
    const pool =
      fresh.length > 0
        ? fresh
        : eligiblePool.filter((s) => s.id !== input.recentSkillIds?.[0]);
    const finalPool = pool.length > 0 ? pool : eligiblePool;
    const picked = finalPool[Math.floor(Math.random() * finalPool.length)] || finalPool[0];
    chosenId = picked.id;
    selectionReason = `Random Hollywood Skill rotation (${picked.name})`;
  }

  if (!chosenId) {
    const hay = `${input.title} ${input.category}`.toLowerCase();
    if (input.shop === "wholesale") {
      chosenId = "wholesale_catalogue";
      selectionReason = "Matched Wholesale B2B catalogue mode";
    } else if (
      /(charger|cable|adapter|neckband|earbud|buds|headphone|smartwatch|watch|usb|power|lamp|lighter|fan|tech|mobile)/i.test(
        hay
      )
    ) {
      chosenId = "tech_macro_grid";
      selectionReason = "Matched Gadgets / Mobile Accessories category";
    } else if (
      /(bangle|jhumka|earring|jewel|necklace|saree|silk|chain|ring|bracelet|anklet|beauty|gold|festive|gift)/i.test(
        hay
      )
    ) {
      chosenId = "luxury_velvet";
      selectionReason = "Matched Jewellery / Lifestyle luxury showcase";
    } else if (/(rc|remote|car|helicopter|drone|toy|kids|laser|aircraft|racing|stunt)/i.test(hay)) {
      chosenId = "neon_hyper_cut";
      selectionReason = "Matched RC Toys / High-Energy gadget category";
    } else if (discountPct >= 35 || input.kind === "banner") {
      chosenId = "mega_flash_urgency";
      selectionReason = discountPct >= 35
        ? `High ${discountPct}% discount triggered Mega Flash Urgency`
        : "Promotional banner triggered Mega Flash Urgency";
    } else {
      chosenId = "neon_hyper_cut";
      selectionReason = "Default high-retention fast-cut promo style";
    }
  }

  const profile =
    VIDEO_EDITING_SKILLS.find((s) => s.id === chosenId) || VIDEO_EDITING_SKILLS[0];

  const logoVariantResolved: Exclude<BrandLogoVariant, "auto"> =
    input.logoOverride && input.logoOverride !== "auto"
      ? input.logoOverride
      : profile.logoVariant;

  return {
    ...profile,
    logoVariantResolved,
    discountPct,
    selectionReason,
  };
}
