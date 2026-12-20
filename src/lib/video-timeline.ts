import type { ReelCandidate, ReelCaptionStyleId, ReelLayoutArchitecture, ReelProductionMode } from "@/lib/social-reels";
import type { SelectedVideoSkill } from "@/lib/video-skills";
import type { ReelThemePalette } from "@/lib/cloudinary";

export type CameraTechniqueId =
  | "dolly_in"
  | "dolly_out"
  | "truck_left"
  | "truck_right"
  | "pedestal_up"
  | "pedestal_down"
  | "crane_reveal"
  | "orbit_arc"
  | "macro_focus_pull"
  | "dolly_zoom_vertigo"
  | "handheld_micro"
  | "stabilized_track"
  | "velocity_speed_ramp";

export type TransitionTechniqueId =
  | "white_flash"
  | "radial_zoom_blur"
  | "dark_pulse"
  | "whip_pan_blur"
  | "cross_dissolve"
  | "motion_blur_dissolve"
  | "light_sweep"
  | "scale_match_cut"
  | "mask_iris_reveal";

export type MotionGraphicTechniqueId =
  | "3d_perspective_title"
  | "bounce_text"
  | "kinetic_typography"
  | "offer_badge"
  | "gold_text"
  | "product_label"
  | "logo_reveal"
  | "lower_third"
  | "animated_icon"
  | "cta_pulse";

export type VisualEffectTechniqueId =
  | "golden_sparkles"
  | "snow_particles"
  | "floating_gifts"
  | "light_leak_rgb"
  | "light_leak_gold"
  | "light_leak_cyan"
  | "light_leak_halation"
  | "vignette"
  | "lens_flare"
  | "spotlight"
  | "bloom"
  | "halation"
  | "film_grain"
  | "chromatic_aberration"
  | "dynamic_shadow"
  | "color_grade";

export type ColorGradePreset =
  | "warm_kodak_gold"
  | "teal_orange_imax"
  | "cyber_emerald"
  | "crimson_punch"
  | "clean_studio";

export type EasingType =
  | "linear"
  | "easeOutQuart"
  | "easeInOutCubic"
  | "easeOutBack"
  | "expoOut"
  | "springBounce";

export interface TechniqueKeyframe {
  atRatio: number; // 0..1 within technique or scene
  scale?: number;
  x?: number;
  y?: number;
  rotationDeg?: number;
  opacity?: number;
  blur?: number;
}

export interface TechniqueConfig<TId extends string = string> {
  techniqueId: TId;
  startSec: number;
  durationSec: number;
  intensity: number; // 0..1
  position: { x: number; y: number }; // normalized 0..1 canvas space
  scale: number;
  rotationDeg: number;
  opacity: number; // 0..1
  easing: EasingType;
  keyframes?: TechniqueKeyframe[];
  blendMode: "normal" | "screen" | "lighter" | "overlay";
  layerPriority: number;
  audioSync?: {
    triggerOn: "cut" | "beat" | "price_reveal" | "cta" | "voice_start";
    cueType?: "whoosh" | "impact" | "price_reveal_chime" | "sparkle_chime" | "shutter_snap";
  };
  preserveProduct: boolean;
}

export interface VirtualCameraSpec {
  primaryMotion: CameraTechniqueId;
  secondaryMotion?: CameraTechniqueId;
  focalLengthMm: 24 | 35 | 50 | 85;
  apertureF: 1.4 | 2.0 | 2.8 | 5.6;
  focusDistanceM: number;
  shutterAngleDeg: 90 | 180 | 270; // 180 cinematic motion blur, 90 crisp action
  shakeStrength: number; // 0..1
  parallaxDepth: number; // 0..1
  lensBreathing: number; // 0..0.06
  zoomStart: number;
  zoomEnd: number;
  panXStart: number; // -1..1
  panXEnd: number;
  panYStart: number;
  panYEnd: number;
  macroFocusPoint?: { x: number; y: number };
  speedCurve?: Array<{ ratio: number; rate: number }>;
}

export interface SceneOverlayText {
  slot: "kicker" | "headline" | "subtitle" | "lower_third" | "price_card" | "offer_badge" | "cta";
  text: string;
  graphicType: MotionGraphicTechniqueId;
  boxPx: { x: number; y: number; w: number; h: number };
  layerPriority: number;
  startSec: number;
  durationSec: number;
}

export interface AudioCueEvent {
  atSec: number;
  type: "whoosh" | "impact" | "price_reveal_chime" | "sparkle_chime" | "shutter_snap";
  gain: number; // 0..1
  pan?: number; // -1..1
  reason: string;
}

export type AdDomainBucket =
  | "jewellery_luxury"
  | "toys_action"
  | "tech_gadget"
  | "festive_seasonal"
  | "wholesale_b2b"
  | "general_offer";

export interface TimelineScene {
  sceneIndex: number;
  purpose:
    | "brand_hook_intro"
    | "hero_establish"
    | "macro_craftsmanship"
    | "collection_price_reveal"
    | "finale_cta";
  startSec: number;
  endSec: number;
  sourceMediaType: "product_image" | "ai_background_plus_cutout" | "ai_reference_video" | "custom_clip";
  sourceMediaUrl: string;
  sourceCandidateKey: string;
  layerOrder: string[];
  camera: VirtualCameraSpec;
  transitionIn: TechniqueConfig<TransitionTechniqueId>;
  overlays: SceneOverlayText[];
  vfx: Array<TechniqueConfig<VisualEffectTechniqueId>>;
  lightingMood: "golden_rim" | "neon_cyber" | "softbox_editorial" | "dramatic_spot";
  suppressDistractingFx: boolean;
  aiShotBrief?: {
    eligibleForAiGen: boolean;
    role: "background_environment" | "reference_hero_motion";
    lensHint: string;
    prompt: string;
    negativePrompt: string;
    durationSec: number;
  };
  qualityConstraints: {
    preserveProductIdentity: boolean;
    maxFlashOpacity: number;
    safeMarginsPx: { top: number; bottom: number; left: number; right: number };
  };
}

export interface EditingTimelineDocument {
  version: "v7.0";
  productionMode: ReelProductionMode;
  domain: AdDomainBucket;
  outputSpec: {
    width: 1080;
    height: 1920;
    aspectRatio: "9:16";
    fps: 30;
    durationSec: number;
  };
  productTruth: {
    candidateKey: string;
    title: string;
    category: string;
    shop: "hot_deals" | "wholesale";
    verifiedPrice?: number;
    verifiedMrp?: number;
    allowFestiveParticles: boolean;
    hasPresenterDialogue: boolean;
  };
  directorPlan: {
    skillId: string;
    layoutArch: ReelLayoutArchitecture;
    captionStyle: ReelCaptionStyleId;
    colorGrade: ColorGradePreset;
    visualMood: string;
    continuityColorHex: string;
    priceRevealSec: number;
    bpm: number;
    cutTimesSec: number[];
    opticalLook: {
      vignette: number;
      filmGrain: number;
      halation: number;
      bloom: number;
      chromaticAberration: number;
      anamorphicFlare: number;
    };
  };
  scenes: TimelineScene[];
  audioPlan: {
    bpm: number;
    hasVoice: boolean;
    voiceDuckRatio: number;
    cues: AudioCueEvent[];
  };
}

export function classifyAdDomain(candidate: ReelCandidate, hasCustomVideo = false): AdDomainBucket {
  const hay = `${candidate.title} ${candidate.category} ${candidate.subtitle || ""}`.toLowerCase();
  if (/(christmas|xmas|santa|kudil|star light|tinsel|diwali|pongal|festive|new year|holi)/i.test(hay)) {
    return "festive_seasonal";
  }
  if (candidate.shop === "wholesale" && !hasCustomVideo) {
    return "wholesale_b2b";
  }
  if (/(bangle|jhumka|earring|jewel|necklace|saree|silk|chain|bracelet|anklet|gold|bridal|beauty)/i.test(hay)) {
    return "jewellery_luxury";
  }
  if (/(rc|remote|car|helicopter|drone|toy|kids|aircraft|racing|stunt|laser)/i.test(hay)) {
    return "toys_action";
  }
  if (/(charger|cable|adapter|neckband|earbud|buds|headphone|smartwatch|watch|usb|power|lamp|lighter|speaker|mobile|tech)/i.test(hay)) {
    return "tech_gadget";
  }
  return "general_offer";
}

/**
 * Estimates the exact timestamp (sec) when the voice-over announces price/offer,
 * so the animated price card & price_reveal_chime SFX align deterministically.
 */
export function estimatePriceRevealSecond(options: {
  voiceScript?: string;
  voiceStartSec?: number;
  voiceDurationSec?: number;
  totalDurationSec: number;
}): number {
  const total = Math.max(12, options.totalDurationSec || 31);
  const start = options.voiceStartSec ?? 0.45;
  const span = Math.max(6, Math.min(total - 2, options.voiceDurationSec || total * 0.85));
  const raw = String(options.voiceScript || "").trim();
  if (!raw) {
    return Number(Math.min(total - 6, Math.max(8, total * 0.54)).toFixed(2));
  }
  const idx = raw.search(/₹|\b\d{2,5}\b|ரூபாய்|விலை|ஆஃபர்|offer\s*price|just\s*rs/i);
  if (idx < 0) {
    return Number(Math.min(total - 5, Math.max(7, start + span * 0.58)).toFixed(2));
  }
  const ratio = Math.max(0.18, Math.min(0.84, idx / Math.max(1, raw.length)));
  return Number((start + ratio * span).toFixed(2));
}

function buildAiShotPrompt(options: {
  candidate: ReelCandidate;
  domain: AdDomainBucket;
  purpose: TimelineScene["purpose"];
  theme: ReelThemePalette;
  lensMm: number;
  movementDesc: string;
}): { prompt: string; negativePrompt: string } {
  const cleanTitle = options.candidate.title.replace(/[^\w\s&'-]/g, " ").trim();
  const moodMap: Record<AdDomainBucket, string> = {
    jewellery_luxury: "warm 24k golden silk & obsidian velvet studio table, soft warm bokeh highlights, luxury boutique rim lighting",
    toys_action: "sleek dark neon studio arena floor, cyan & ember rim reflections, crisp kinetic spotlight energy",
    tech_gadget: "minimal brushed titanium pedestal, glass caustic specular reflections, cool emerald and anodized slate studio",
    festive_seasonal: "warm festive twilight bokeh backdrop, soft snow dust shimmer, fairy light depth of field",
    wholesale_b2b: "clean architectural showroom display turntable, crisp softbox lighting, modern neutral dark gradient",
    general_offer: "premium glossy obsidian studio stage, volumetric softbox spotlight, high-contrast commercial look",
  };
  const framing =
    options.purpose === "macro_craftsmanship"
      ? "extreme macro close-up slow pull-back showing surface sparkle and premium finish"
      : "cinematic commercial establishing hero reveal centered on reflective studio pedestal";

  const prompt = [
    `Vertical 9:16 commercial product film shot on ${options.lensMm}mm cinema lens.`,
    `Subject: ${cleanTitle} (${options.candidate.category}).`,
    `Composition: ${framing}, ${options.movementDesc}.`,
    `Environment: ${moodMap[options.domain]}, palette accent ${options.theme.accent}.`,
    `Keep original product geometry, logo, label colors and proportions completely intact and realistic.`,
  ].join(" ");

  const negativePrompt =
    "distorted text, garbled letters, altered product shape, extra limbs, morphed jewelry, fake price tags, low resolution, blurry smear, watermark, overexposed flash";

  return { prompt, negativePrompt };
}

export interface BuildTimelineInput {
  candidate: ReelCandidate;
  showcase: ReelCandidate[];
  skill: SelectedVideoSkill;
  theme: ReelThemePalette;
  layoutArch: ReelLayoutArchitecture;
  captionStyle: ReelCaptionStyleId;
  durationSec: number;
  voiceScript?: string;
  voiceEnabled?: boolean;
  voiceDurationSec?: number;
  hasCustomVideo?: boolean;
  featureCallouts?: string[];
  focalPoint?: { x: number; y: number };
  bpm?: number;
  productionMode?: ReelProductionMode;
}

/**
 * Generates a deterministic, category-intelligent 5-scene commercial editing timeline
 * unifying Camera Motions, Transitions, Motion Graphics, Optical VFX, Audio Cues & AI Shot Prompts.
 */
export function buildCommercialTimeline(input: BuildTimelineInput): EditingTimelineDocument {
  const durationSec = Math.max(15, Math.min(45, Number(input.durationSec) || 31));
  const productionMode: ReelProductionMode = input.productionMode || "hybrid_cinematic_pro";
  const hasPresenterDialogue = Boolean(input.hasCustomVideo);
  const domain = classifyAdDomain(input.candidate, hasPresenterDialogue);
  const allowFestiveParticles = domain === "festive_seasonal";
  const bpm =
    input.bpm ||
    (domain === "jewellery_luxury" || domain === "wholesale_b2b"
      ? 114
      : domain === "toys_action" || domain === "tech_gadget"
      ? 128
      : 122);

  const colorGrade: ColorGradePreset =
    domain === "jewellery_luxury" || domain === "festive_seasonal"
      ? "warm_kodak_gold"
      : domain === "toys_action"
      ? "teal_orange_imax"
      : domain === "tech_gadget" || input.theme.id === "cyber_emerald"
      ? "cyber_emerald"
      : input.theme.id === "crimson_luxe"
      ? "crimson_punch"
      : "clean_studio";

  const priceRevealSec = estimatePriceRevealSecond({
    voiceScript: input.voiceScript,
    voiceStartSec: 0.45,
    voiceDurationSec: input.voiceDurationSec,
    totalDurationSec: durationSec,
  });

  // Cut boundaries snapped lightly toward musical beats
  const cutTimesSec = [
    0.0,
    1.65,
    Number((durationSec * 0.24).toFixed(2)),
    Number((durationSec * 0.46).toFixed(2)),
    Number(Math.min(durationSec - 6.0, Math.max(durationSec * 0.68, priceRevealSec - 0.8)).toFixed(2)),
    Number(Math.max(durationSec - 5.6, 20.5).toFixed(2)),
  ];

  const isActionDomain = domain === "toys_action" || domain === "tech_gadget";
  const isGoldDomain = domain === "jewellery_luxury" || domain === "festive_seasonal";
  const baseShake = hasPresenterDialogue
    ? 0.08
    : Number(Math.min(0.85, Math.max(0.12, input.skill.shakeStrength ?? 0.35)).toFixed(2));

  // Category-calibrated camera & transition sequences (never repeating consecutive transitions)
  const transitionPool: TransitionTechniqueId[] = isGoldDomain
    ? ["light_sweep", "cross_dissolve", "mask_iris_reveal", "scale_match_cut", "dark_pulse"]
    : isActionDomain
    ? ["whip_pan_blur", "radial_zoom_blur", "scale_match_cut", "light_sweep", "motion_blur_dissolve"]
    : ["light_sweep", "scale_match_cut", "cross_dissolve", "whip_pan_blur", "mask_iris_reveal"];

  const cameraSequence: CameraTechniqueId[] = isGoldDomain
    ? ["crane_reveal", "orbit_arc", "macro_focus_pull", "dolly_in", "dolly_out"]
    : isActionDomain
    ? ["dolly_zoom_vertigo", "velocity_speed_ramp", "macro_focus_pull", "truck_right", "stabilized_track"]
    : ["crane_reveal", "dolly_in", "macro_focus_pull", "truck_left", "dolly_out"];

  const focalPoint = input.focalPoint || { x: 0.5, y: 0.44 };
  const calloutTag = (input.featureCallouts?.[0] || input.candidate.category || "FEATURED").toUpperCase().slice(0, 22);
  const priceLabel = input.candidate.price ? `₹${input.candidate.price}` : "DIRECT OFFER";

  const makeLightLeak = (startSec: number, durSec: number): TechniqueConfig<VisualEffectTechniqueId> => {
    const id: VisualEffectTechniqueId =
      input.skill.lightLeakStyle === "gold_bokeh" || isGoldDomain
        ? "light_leak_gold"
        : input.skill.lightLeakStyle === "cyan_scan" || input.skill.lightLeakStyle === "anamorphic_cyan"
        ? "light_leak_cyan"
        : input.skill.lightLeakStyle === "warm_halation"
        ? "light_leak_halation"
        : "light_leak_rgb";
    return {
      techniqueId: id,
      startSec,
      durationSec: durSec,
      intensity: hasPresenterDialogue ? 0.22 : isActionDomain ? 0.58 : 0.44,
      position: { x: 0.5, y: 0.42 },
      scale: 1,
      rotationDeg: 0,
      opacity: 0.55,
      easing: "easeInOutCubic",
      blendMode: "screen",
      layerPriority: 5,
      preserveProduct: true,
    };
  };

  const sceneSpecs: Array<{
    purpose: TimelineScene["purpose"];
    startSec: number;
    endSec: number;
    lensMm: 24 | 35 | 50 | 85;
    apertureF: 1.4 | 2.0 | 2.8 | 5.6;
    zoomStart: number;
    zoomEnd: number;
    panXStart: number;
    panXEnd: number;
    panYStart: number;
    panYEnd: number;
    mediaIdx: number;
    aiEligible: boolean;
    aiRole: "background_environment" | "reference_hero_motion";
    moveDesc: string;
    overlays: SceneOverlayText[];
  }> = [
    {
      purpose: "brand_hook_intro",
      startSec: 0,
      endSec: cutTimesSec[1],
      lensMm: 35,
      apertureF: 2.0,
      zoomStart: 1.0,
      zoomEnd: 1.14,
      panXStart: 0,
      panXEnd: 0,
      panYStart: 0.05,
      panYEnd: 0,
      mediaIdx: 0,
      aiEligible: false,
      aiRole: "background_environment",
      moveDesc: "slow crane drop crest reveal",
      overlays: [
        {
          slot: "headline",
          text: "YAGA'S MART",
          graphicType: "logo_reveal",
          boxPx: { x: 140, y: 680, w: 800, h: 240 },
          layerPriority: 9,
          startSec: 0.05,
          durationSec: 1.55,
        },
      ],
    },
    {
      purpose: "hero_establish",
      startSec: cutTimesSec[1],
      endSec: cutTimesSec[2],
      lensMm: isGoldDomain ? 50 : 24,
      apertureF: 2.0,
      zoomStart: isActionDomain ? 1.24 : 1.04,
      zoomEnd: isActionDomain ? 1.08 : 1.2,
      panXStart: -0.06,
      panXEnd: 0.06,
      panYStart: 0.03,
      panYEnd: -0.02,
      mediaIdx: 0,
      aiEligible: productionMode !== "cinematic_standard",
      aiRole: productionMode === "generative_film_studio" ? "reference_hero_motion" : "background_environment",
      moveDesc: isGoldDomain
        ? "smooth orbital gimbal arc right-to-left around pedestal"
        : "confident low-angle dolly push-in with subtle depth reveal",
      overlays: [
        {
          slot: "kicker",
          text: `${input.candidate.category.toUpperCase()} · SPOTLIGHT`,
          graphicType: "bounce_text",
          boxPx: { x: 80, y: 200, w: 680, h: 60 },
          layerPriority: 8,
          startSec: cutTimesSec[1] + 0.06,
          durationSec: cutTimesSec[2] - cutTimesSec[1] - 0.1,
        },
        {
          slot: "headline",
          text: input.candidate.title,
          graphicType: isGoldDomain ? "gold_text" : "3d_perspective_title",
          boxPx: { x: 80, y: 270, w: 840, h: 170 },
          layerPriority: 8,
          startSec: cutTimesSec[1] + 0.1,
          durationSec: cutTimesSec[2] - cutTimesSec[1] - 0.12,
        },
      ],
    },
    {
      purpose: "macro_craftsmanship",
      startSec: cutTimesSec[2],
      endSec: cutTimesSec[3],
      lensMm: 85,
      apertureF: 1.4,
      zoomStart: 1.38,
      zoomEnd: 1.68,
      panXStart: 0.08,
      panXEnd: -0.08,
      panYStart: 0,
      panYEnd: -0.04,
      mediaIdx: 0,
      aiEligible: productionMode === "generative_film_studio",
      aiRole: "reference_hero_motion",
      moveDesc: "85mm macro shallow depth-of-field slow track across fine textures",
      overlays: [
        {
          slot: "lower_third",
          text: calloutTag,
          graphicType: "lower_third",
          boxPx: { x: 80, y: 1260, w: 620, h: 86 },
          layerPriority: 8,
          startSec: cutTimesSec[2] + 0.12,
          durationSec: cutTimesSec[3] - cutTimesSec[2] - 0.2,
        },
      ],
    },
    {
      purpose: "collection_price_reveal",
      startSec: cutTimesSec[3],
      endSec: cutTimesSec[5],
      lensMm: isActionDomain ? 35 : 50,
      apertureF: 2.0,
      zoomStart: 1.06,
      zoomEnd: 1.24,
      panXStart: -0.09,
      panXEnd: 0.09,
      panYStart: -0.02,
      panYEnd: 0.02,
      mediaIdx: input.showcase.length > 1 ? 1 : 0,
      aiEligible: false,
      aiRole: "background_environment",
      moveDesc: "smooth horizontal slider truck pass across curated picks",
      overlays: [
        {
          slot: "offer_badge",
          text: input.skill.discountPct >= 5 ? `${input.skill.discountPct}% OFF` : "HOT DEAL",
          graphicType: "offer_badge",
          boxPx: { x: 740, y: 450, w: 260, h: 120 },
          layerPriority: 9,
          startSec: Math.max(cutTimesSec[3], priceRevealSec - 0.4),
          durationSec: Math.max(2.0, cutTimesSec[5] - priceRevealSec + 0.4),
        },
        {
          slot: "price_card",
          text: priceLabel,
          graphicType: "animated_icon",
          boxPx: { x: 80, y: 1460, w: 460, h: 130 },
          layerPriority: 9,
          startSec: Math.max(cutTimesSec[3], priceRevealSec - 0.15),
          durationSec: Math.max(2.0, durationSec - priceRevealSec),
        },
      ],
    },
    {
      purpose: "finale_cta",
      startSec: cutTimesSec[5],
      endSec: durationSec,
      lensMm: 50,
      apertureF: 2.8,
      zoomStart: 1.16,
      zoomEnd: 1.0,
      panXStart: 0,
      panXEnd: 0,
      panYStart: 0,
      panYEnd: 0,
      mediaIdx: 0,
      aiEligible: false,
      aiRole: "background_environment",
      moveDesc: "calm symmetrical pull-back revealing offer badge & booking bar",
      overlays: [
        {
          slot: "cta",
          text: "ORDER ON WHATSAPP · +91 97876 08569",
          graphicType: "cta_pulse",
          boxPx: { x: 64, y: 1580, w: 952, h: 110 },
          layerPriority: 10,
          startSec: cutTimesSec[5] + 0.1,
          durationSec: Math.max(1.5, durationSec - cutTimesSec[5] - 0.1),
        },
      ],
    },
  ];

  const scenes: TimelineScene[] = sceneSpecs.map((spec, idx) => {
    const camId = cameraSequence[idx] || "dolly_in";
    const transId = transitionPool[idx % transitionPool.length] || "cross_dissolve";
    const sourceCand = input.showcase[spec.mediaIdx] || input.candidate;
    const dur = Number(Math.max(0.75, spec.endSec - spec.startSec).toFixed(2));
    const aiBrief = buildAiShotPrompt({
      candidate: sourceCand,
      domain,
      purpose: spec.purpose,
      theme: input.theme,
      lensMm: spec.lensMm,
      movementDesc: spec.moveDesc,
    });

    const vfx: Array<TechniqueConfig<VisualEffectTechniqueId>> = [
      {
        techniqueId: "spotlight",
        startSec: spec.startSec,
        durationSec: dur,
        intensity: 0.72,
        position: { x: 0.5, y: 0.35 },
        scale: 1,
        rotationDeg: 0,
        opacity: 0.75,
        easing: "easeInOutCubic",
        blendMode: "lighter",
        layerPriority: 2,
        preserveProduct: true,
      },
      {
        techniqueId: "color_grade",
        startSec: spec.startSec,
        durationSec: dur,
        intensity: 0.65,
        position: { x: 0.5, y: 0.5 },
        scale: 1,
        rotationDeg: 0,
        opacity: 1,
        easing: "linear",
        blendMode: "normal",
        layerPriority: 3,
        preserveProduct: true,
      },
      makeLightLeak(spec.startSec, dur),
      {
        techniqueId: "vignette",
        startSec: spec.startSec,
        durationSec: dur,
        intensity: input.layoutArch === "anamorphic_film" ? 0.56 : 0.36,
        position: { x: 0.5, y: 0.5 },
        scale: 1,
        rotationDeg: 0,
        opacity: 0.9,
        easing: "linear",
        blendMode: "normal",
        layerPriority: 7,
        preserveProduct: true,
      },
    ];

    if (isGoldDomain && !hasPresenterDialogue) {
      vfx.push({
        techniqueId: "golden_sparkles",
        startSec: spec.startSec,
        durationSec: dur,
        intensity: 0.68,
        position: { x: 0.5, y: 0.45 },
        scale: 1,
        rotationDeg: 0,
        opacity: 0.85,
        easing: "linear",
        blendMode: "screen",
        layerPriority: 6,
        preserveProduct: true,
      });
    }
    if (allowFestiveParticles && !hasPresenterDialogue) {
      vfx.push({
        techniqueId: "snow_particles",
        startSec: spec.startSec,
        durationSec: dur,
        intensity: 0.55,
        position: { x: 0.5, y: 0.3 },
        scale: 1,
        rotationDeg: 0,
        opacity: 0.72,
        easing: "linear",
        blendMode: "screen",
        layerPriority: 6,
        preserveProduct: true,
      });
      if (idx === 1 || idx === 4) {
        vfx.push({
          techniqueId: "floating_gifts",
          startSec: spec.startSec,
          durationSec: dur,
          intensity: 0.45,
          position: { x: 0.5, y: 0.4 },
          scale: 0.9,
          rotationDeg: 0,
          opacity: 0.65,
          easing: "easeInOutCubic",
          blendMode: "normal",
          layerPriority: 6,
          preserveProduct: true,
        });
      }
    }

    return {
      sceneIndex: idx,
      purpose: spec.purpose,
      startSec: spec.startSec,
      endSec: spec.endSec,
      sourceMediaType:
        hasPresenterDialogue && idx > 0 && idx < 4
          ? "custom_clip"
          : spec.aiEligible
          ? spec.aiRole === "reference_hero_motion"
            ? "ai_reference_video"
            : "ai_background_plus_cutout"
          : "product_image",
      sourceMediaUrl: sourceCand.imageUrl,
      sourceCandidateKey: sourceCand.candidateKey,
      layerOrder: ["studio_backdrop", "three_stage", "ai_or_webgl_subject", "vfx_optical", "hud_typography", "kinetic_captions"],
      camera: {
        primaryMotion: camId,
        secondaryMotion: idx === 2 ? "macro_focus_pull" : undefined,
        focalLengthMm: spec.lensMm,
        apertureF: spec.apertureF,
        focusDistanceM: spec.lensMm === 85 ? 0.65 : 1.8,
        shutterAngleDeg: isActionDomain ? 90 : 180,
        shakeStrength: idx === 0 || idx === 4 ? Math.min(0.2, baseShake) : baseShake,
        parallaxDepth: input.skill.parallaxDepth ?? 0.9,
        lensBreathing: spec.lensMm === 85 ? 0.035 : 0.015,
        zoomStart: spec.zoomStart,
        zoomEnd: spec.zoomEnd,
        panXStart: spec.panXStart,
        panXEnd: spec.panXEnd,
        panYStart: spec.panYStart,
        panYEnd: spec.panYEnd,
        macroFocusPoint: focalPoint,
        speedCurve:
          camId === "velocity_speed_ramp"
            ? [
                { ratio: 0.0, rate: 1.75 },
                { ratio: 0.35, rate: 0.52 },
                { ratio: 0.72, rate: 0.45 },
                { ratio: 1.0, rate: 1.3 },
              ]
            : undefined,
      },
      transitionIn: {
        techniqueId: transId,
        startSec: spec.startSec,
        durationSec: idx === 0 ? 0.35 : 0.44,
        intensity: isActionDomain ? 0.85 : 0.62,
        position: { x: 0.5, y: 0.5 },
        scale: 1,
        rotationDeg: 0,
        opacity: transId === "white_flash" ? 0.25 : 0.95,
        easing: "easeOutQuart",
        blendMode: transId === "light_sweep" ? "screen" : "normal",
        layerPriority: 8,
        audioSync: {
          triggerOn: "cut",
          cueType: isGoldDomain ? "sparkle_chime" : "whoosh",
        },
        preserveProduct: true,
      },
      overlays: spec.overlays,
      vfx,
      lightingMood: isGoldDomain
        ? "golden_rim"
        : isActionDomain
        ? "neon_cyber"
        : domain === "wholesale_b2b"
        ? "softbox_editorial"
        : "dramatic_spot",
      suppressDistractingFx: hasPresenterDialogue,
      aiShotBrief: {
        eligibleForAiGen: spec.aiEligible,
        role: spec.aiRole,
        lensHint: `${spec.lensMm}mm f/${spec.apertureF}`,
        prompt: aiBrief.prompt,
        negativePrompt: aiBrief.negativePrompt,
        durationSec: Math.min(5, Math.max(3, Math.round(dur))),
      },
      qualityConstraints: {
        preserveProductIdentity: true,
        maxFlashOpacity: 0.35,
        safeMarginsPx: { top: 110, bottom: 210, left: 48, right: 64 },
      },
    };
  });

  // Event-driven Audio Cue list aligned cleanly to cuts, price reveal & finale
  const audioCues: AudioCueEvent[] = [];
  for (let i = 1; i < scenes.length; i++) {
    const tCut = scenes[i].startSec;
    audioCues.push({
      atSec: Number(Math.max(0.05, tCut - 0.22).toFixed(2)),
      type: "whoosh",
      gain: hasPresenterDialogue ? 0.28 : 0.62,
      pan: i % 2 === 0 ? -0.22 : 0.22,
      reason: `Pre-transition riser into ${scenes[i].purpose}`,
    });
    audioCues.push({
      atSec: Number(tCut.toFixed(2)),
      type: isGoldDomain ? "sparkle_chime" : i === 2 ? "shutter_snap" : "impact",
      gain: hasPresenterDialogue ? 0.32 : 0.72,
      reason: `Cut landing cue for ${scenes[i].purpose}`,
    });
  }
  audioCues.push({
    atSec: priceRevealSec,
    type: "price_reveal_chime",
    gain: 0.88,
    reason: `Synced to spoken price/offer reveal (${priceLabel})`,
  });

  return {
    version: "v7.0",
    productionMode,
    domain,
    outputSpec: {
      width: 1080,
      height: 1920,
      aspectRatio: "9:16",
      fps: 30,
      durationSec,
    },
    productTruth: {
      candidateKey: input.candidate.candidateKey,
      title: input.candidate.title,
      category: input.candidate.category,
      shop: input.candidate.shop,
      verifiedPrice: input.candidate.price,
      verifiedMrp: input.candidate.mrp,
      allowFestiveParticles,
      hasPresenterDialogue,
    },
    directorPlan: {
      skillId: input.skill.id,
      layoutArch: input.layoutArch,
      captionStyle: input.captionStyle,
      colorGrade,
      visualMood: scenes[1]?.lightingMood || "dramatic_spot",
      continuityColorHex: input.theme.accent,
      priceRevealSec,
      bpm,
      cutTimesSec,
      opticalLook: {
        vignette: input.layoutArch === "anamorphic_film" ? 0.56 : 0.36,
        filmGrain: isGoldDomain ? 0.08 : 0.05,
        halation: isGoldDomain ? 0.34 : 0.14,
        bloom: isActionDomain ? 0.32 : 0.24,
        chromaticAberration: isActionDomain ? 0.45 : 0.18,
        anamorphicFlare: input.layoutArch === "anamorphic_film" ? 0.65 : 0.32,
      },
    },
    scenes,
    audioPlan: {
      bpm,
      hasVoice: Boolean(input.voiceEnabled),
      voiceDuckRatio: 5.0,
      cues: audioCues.sort((a, b) => a.atSec - b.atSec),
    },
  };
}
