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
  | "hollywood_golden_slowmo"
  | "depth_kinetic_poster"
  | "velocity_beat_freeze"
  | "analog_luxury_halation"
  | "glass_3d_orbit";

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
  | "cinematic_rack_focus"
  | "depth_parallax_pedestal"
  | "velocity_speed_ramp"
  | "halation_bloom_glide"
  | "glass_orbit_split";

export type LightLeakStyle =
  | "rgb_prism"
  | "gold_bokeh"
  | "cyan_scan"
  | "ember_spark"
  | "clean_grid"
  | "anamorphic_cyan"
  | "warm_halation"
  | "glass_specular";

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
  {
    id: "depth_kinetic_poster",
    name: "Behind-Product Depth Poster",
    tagline: "Giant kinetic background text scrolling behind the product + triplet drop micro-cuts",
    logoVariant: "neon_crest",
    typographyStyle: "hollywood_impact",
    themeDefault: "midnight_cyan",
    pacingMs: 1450,
    cameraMotion: "depth_parallax_pedestal",
    shakeStrength: 0.65,
    parallaxDepth: 1.0,
    lightLeakStyle: "glass_specular",
    splitScreenAct2: true,
    sfxStyle: "flash_sfx",
    cloudinaryTransitions: ["circleopen", "squeezeh", "diagtl", "pixelize", "wipetr"],
  },
  {
    id: "velocity_beat_freeze",
    name: "Velocity Speed-Ramp & Beat Freeze",
    tagline: "1.8x speed-ramp crash into 0.5x slow-mo hero reveal + 6-frame freeze flash & triplet cuts",
    logoVariant: "neon_crest",
    typographyStyle: "cyber_kinetic",
    themeDefault: "crimson_luxe",
    pacingMs: 1400,
    cameraMotion: "velocity_speed_ramp",
    shakeStrength: 0.85,
    parallaxDepth: 0.95,
    lightLeakStyle: "rgb_prism",
    splitScreenAct2: true,
    sfxStyle: "flash_sfx",
    cloudinaryTransitions: ["squeezeh", "pixelize", "diagbr", "hlslice", "circleopen"],
  },
  {
    id: "analog_luxury_halation",
    name: "Kodak Luxury Halation Bloom",
    tagline: "Warm gold analog highlight bloom, 16mm grain shimmer & seamless match-zoom portals",
    logoVariant: "royal_crest",
    typographyStyle: "editorial_serif",
    themeDefault: "royal_gold",
    pacingMs: 1750,
    cameraMotion: "halation_bloom_glide",
    shakeStrength: 0.35,
    parallaxDepth: 1.0,
    lightLeakStyle: "warm_halation",
    splitScreenAct2: true,
    sfxStyle: "tamil_kuthu",
    cloudinaryTransitions: ["fade", "circleopen", "wipetr", "diagbl", "fadegrays"],
  },
  {
    id: "glass_3d_orbit",
    name: "Apple 3D Glass & Laser Split",
    tagline: "Floating 3D frosted glass spec pills, glossy specular sweep & glowing macro split beam",
    logoVariant: "minimal_luxe",
    typographyStyle: "tech_clean",
    themeDefault: "cyber_emerald",
    pacingMs: 1600,
    cameraMotion: "glass_orbit_split",
    shakeStrength: 0.48,
    parallaxDepth: 0.9,
    lightLeakStyle: "glass_specular",
    splitScreenAct2: true,
    sfxStyle: "pop_groove",
    cloudinaryTransitions: ["hlslice", "vdslice", "squeezev", "wipetl", "circleopen"],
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
  hasCustomVideo?: boolean;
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
    const hasHistoryArray = Array.isArray(input.recentSkillIds);
    const recent = new Set((input.recentSkillIds || []).filter(Boolean));
    const pickFromPool = (pool: Array<Exclude<VideoEditingSkillId, "auto" | "random">>) => {
      const fresh = pool.filter((id) => !recent.has(id));
      const candidatesPool = fresh.length > 0 ? fresh : pool.filter((id) => id !== input.recentSkillIds?.[0]);
      const finalPool = candidatesPool.length > 0 ? candidatesPool : pool;
      return finalPool[Math.floor(Math.random() * finalPool.length)] || finalPool[0];
    };

    if (input.hasCustomVideo) {
      chosenId = pickFromPool(["velocity_beat_freeze", "depth_kinetic_poster", "glass_3d_orbit", "analog_luxury_halation"]);
      selectionReason = `Matched uploaded AI video clip (${chosenId})`;
    } else if (input.shop === "wholesale") {
      chosenId = "wholesale_catalogue";
      selectionReason = "Matched Wholesale B2B catalogue mode";
    } else if (
      /(charger|cable|adapter|neckband|earbud|buds|headphone|smartwatch|watch|usb|power|lamp|lighter|fan|tech|mobile)/i.test(
        hay
      )
    ) {
      if (hasHistoryArray) {
        chosenId = pickFromPool(["glass_3d_orbit", "depth_kinetic_poster", "cyber_glitch_trailerslam", "tech_macro_grid"]);
        selectionReason = `Auto AI Director (Tech/Gadget rotation: ${chosenId})`;
      } else {
        chosenId = "tech_macro_grid";
        selectionReason = "Matched Gadgets / Mobile Accessories category";
      }
    } else if (
      /(bangle|jhumka|earring|jewel|necklace|saree|silk|chain|ring|bracelet|anklet|beauty|gold|festive|gift)/i.test(
        hay
      )
    ) {
      if (hasHistoryArray) {
        chosenId = pickFromPool(["analog_luxury_halation", "depth_kinetic_poster", "hollywood_golden_slowmo", "luxury_velvet"]);
        selectionReason = `Auto AI Director (Jewellery/Luxury rotation: ${chosenId})`;
      } else {
        chosenId = "luxury_velvet";
        selectionReason = "Matched Jewellery / Lifestyle luxury showcase";
      }
    } else if (/(rc|remote|car|helicopter|drone|toy|kids|laser|aircraft|racing|stunt)/i.test(hay)) {
      if (hasHistoryArray) {
        chosenId = pickFromPool(["velocity_beat_freeze", "imax_anamorphic_blockbuster", "cyber_glitch_trailerslam", "neon_hyper_cut"]);
        selectionReason = `Auto AI Director (Action/Toy rotation: ${chosenId})`;
      } else {
        chosenId = "neon_hyper_cut";
        selectionReason = "Matched RC Toys / High-Energy gadget category";
      }
    } else if (discountPct >= 35 || input.kind === "banner") {
      if (hasHistoryArray) {
        chosenId = pickFromPool(["velocity_beat_freeze", "depth_kinetic_poster", "mega_flash_urgency", "imax_anamorphic_blockbuster"]);
        selectionReason = `Auto AI Director (Mega Offer rotation: ${chosenId})`;
      } else {
        chosenId = "mega_flash_urgency";
        selectionReason = discountPct >= 35
          ? `High ${discountPct}% discount triggered Mega Flash Urgency`
          : "Promotional banner triggered Mega Flash Urgency";
      }
    } else {
      if (hasHistoryArray) {
        chosenId = pickFromPool([
          "depth_kinetic_poster",
          "velocity_beat_freeze",
          "glass_3d_orbit",
          "analog_luxury_halation",
          "neon_hyper_cut",
        ]);
        selectionReason = `Auto AI Director (Trending viral rotation: ${chosenId})`;
      } else {
        chosenId = "neon_hyper_cut";
        selectionReason = "Default high-retention fast-cut promo style";
      }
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

export type ReelArchetypeId =
  | "split_comparison"
  | "luxury_lookbook"
  | "hyper_checklist"
  | "cinematic_story"
  | "bento_3d_grid"
  | "flash_urgency_slam";

export const REEL_ARCHETYPES: ReadonlyArray<{
  id: ReelArchetypeId;
  name: string;
  captionStyle: "karaoke_gold" | "neon_pill" | "editorial_box" | "bold_pop";
}> = [
  { id: "split_comparison", name: "Split-Screen Problem vs Solution", captionStyle: "neon_pill" },
  { id: "luxury_lookbook", name: "Luxury Editorial Lookbook", captionStyle: "editorial_box" },
  { id: "hyper_checklist", name: "Hyper-Cut Feature Checklist", captionStyle: "bold_pop" },
  { id: "cinematic_story", name: "Cinematic Letterbox Story", captionStyle: "karaoke_gold" },
  { id: "bento_3d_grid", name: "3D Floating Bento Showcase", captionStyle: "neon_pill" },
  { id: "flash_urgency_slam", name: "Flash Deal Urgency Slam", captionStyle: "bold_pop" },
];

/**
 * Selects a distinct visual archetype that was NOT used in the most recent reels
 * so consecutive 6AM/4PM videos never share the same layout or animation pattern.
 */
export function selectUniqueReelArchetype(recentArchetypes: string[] = []): {
  id: ReelArchetypeId;
  name: string;
  captionStyle: "karaoke_gold" | "neon_pill" | "editorial_box" | "bold_pop";
} {
  const recentSet = new Set(recentArchetypes.filter(Boolean).slice(0, 3));
  const fresh = REEL_ARCHETYPES.filter((a) => !recentSet.has(a.id));
  const pool = fresh.length > 0 ? fresh : REEL_ARCHETYPES;
  return pool[Math.floor(Math.random() * pool.length)];
}
