import type { ReelCandidate } from "@/lib/social-reels";
import type { EditingTimelineDocument, TransitionTechniqueId } from "@/lib/video-timeline";

export interface TimelineValidationResult {
  valid: boolean;
  timeline: EditingTimelineDocument;
  fixesApplied: string[];
  errors: string[];
}

const TRANSITION_ROTATION: TransitionTechniqueId[] = [
  "light_sweep",
  "scale_match_cut",
  "whip_pan_blur",
  "cross_dissolve",
  "radial_zoom_blur",
  "mask_iris_reveal",
];

function boxesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

/**
 * Deterministic Pre-Render Quality Gate (Master Instruction Section 10).
 * Validates verified catalog truth, continuous timing, anti-repeat transitions,
 * safe-area boundaries (9:16), non-overlapping HUD boxes, and festival FX rules.
 */
export function validateCommercialTimeline(
  timelineInput: EditingTimelineDocument,
  candidateTruth: ReelCandidate
): TimelineValidationResult {
  const timeline: EditingTimelineDocument = structuredClone(timelineInput);
  const fixesApplied: string[] = [];
  const errors: string[] = [];

  // 1. Output frame sanity
  if (timeline.outputSpec.width !== 1080 || timeline.outputSpec.height !== 1920) {
    errors.push(`Invalid output geometry ${timeline.outputSpec.width}x${timeline.outputSpec.height}`);
  }

  // 2. Product identity & verified price protection
  if (timeline.productTruth.title.trim() !== candidateTruth.title.trim()) {
    timeline.productTruth.title = candidateTruth.title;
    fixesApplied.push("Synced productTruth.title with verified candidate title");
  }
  if ((timeline.productTruth.verifiedPrice || 0) !== (candidateTruth.price || 0)) {
    timeline.productTruth.verifiedPrice = candidateTruth.price;
    fixesApplied.push("Corrected productTruth.verifiedPrice to catalog truth");
  }

  // Guard against invented warranty claims inside scene overlays
  const truthHasWarranty = /\bwarrant/i.test(`${candidateTruth.title} ${candidateTruth.subtitle || ""}`);
  for (const scene of timeline.scenes) {
    for (const ov of scene.overlays) {
      if (!truthHasWarranty && /\bwarrant|\bguarantee/i.test(ov.text) && !/rate guaranteed/i.test(ov.text)) {
        ov.text = candidateTruth.title;
        fixesApplied.push(`Removed unverified warranty text in scene ${scene.sceneIndex}`);
      }
      if (ov.slot === "price_card" && candidateTruth.price && !ov.text.includes(String(candidateTruth.price))) {
        ov.text = `₹${candidateTruth.price}`;
        fixesApplied.push(`Aligned price_card overlay to verified ₹${candidateTruth.price}`);
      }
    }
  }

  // 3. Scene continuity + minimum duration guard (>= 0.75s)
  const totalDur = timeline.outputSpec.durationSec;
  for (let i = 0; i < timeline.scenes.length; i++) {
    const sc = timeline.scenes[i];
    if (i === 0 && sc.startSec !== 0) {
      sc.startSec = 0;
      fixesApplied.push("Anchored scene 0 startSec to 0.00s");
    }
    if (i > 0 && Math.abs(sc.startSec - timeline.scenes[i - 1].endSec) > 0.02) {
      sc.startSec = timeline.scenes[i - 1].endSec;
      fixesApplied.push(`Closed timeline gap before scene ${i}`);
    }
    if (sc.endSec - sc.startSec < 0.75) {
      sc.endSec = Number(Math.min(totalDur, sc.startSec + 0.75).toFixed(2));
      fixesApplied.push(`Extended short scene ${i} to minimum 0.75s`);
    }
  }
  if (timeline.scenes.length > 0) {
    const last = timeline.scenes[timeline.scenes.length - 1];
    if (Math.abs(last.endSec - totalDur) > 0.05) {
      last.endSec = totalDur;
      fixesApplied.push("Snapped final scene endSec to total durationSec");
    }
  }

  // 4. Transition anti-repetition & max flash clamp
  for (let i = 0; i < timeline.scenes.length; i++) {
    const tr = timeline.scenes[i].transitionIn;
    if (i > 0 && tr.techniqueId === timeline.scenes[i - 1].transitionIn.techniqueId) {
      const nextAlt =
        TRANSITION_ROTATION.find((t) => t !== timeline.scenes[i - 1].transitionIn.techniqueId) ||
        "cross_dissolve";
      tr.techniqueId = nextAlt;
      fixesApplied.push(`Replaced repeated transition at scene ${i} with ${nextAlt}`);
    }
    if (tr.techniqueId === "white_flash" && tr.opacity > 0.35) {
      tr.opacity = 0.32;
      fixesApplied.push(`Clamped white_flash opacity in scene ${i} to 0.32`);
    }
  }

  // 5. Category-specific FX enforcement (block snow/gifts on non-festive products)
  for (const sc of timeline.scenes) {
    if (!timeline.productTruth.allowFestiveParticles) {
      const before = sc.vfx.length;
      sc.vfx = sc.vfx.filter(
        (fx) => fx.techniqueId !== "snow_particles" && fx.techniqueId !== "floating_gifts"
      );
      if (sc.vfx.length !== before) {
        fixesApplied.push(`Stripped seasonal festive FX from non-festive scene ${sc.sceneIndex}`);
      }
    }

    // Safe-zone clamp & overlap nudging for 1080x1920 HUD overlays
    const safe = sc.qualityConstraints.safeMarginsPx;
    const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (const ov of sc.overlays) {
      const minX = safe.left;
      const maxW = 1080 - safe.left - safe.right;
      if (ov.boxPx.w > maxW) {
        ov.boxPx.w = maxW;
        fixesApplied.push(`Clamped overlay "${ov.slot}" width inside safe margins`);
      }
      if (ov.boxPx.x < minX) {
        ov.boxPx.x = minX;
        fixesApplied.push(`Clamped overlay "${ov.slot}" X inside left safe margin`);
      }
      if (ov.boxPx.x + ov.boxPx.w > 1080 - safe.right) {
        ov.boxPx.x = Math.max(minX, 1080 - safe.right - ov.boxPx.w);
        fixesApplied.push(`Clamped overlay "${ov.slot}" X inside right safe margin`);
      }
      if (ov.boxPx.y < safe.top) {
        ov.boxPx.y = safe.top;
        fixesApplied.push(`Clamped overlay "${ov.slot}" Y below top safe margin`);
      }
      if (ov.boxPx.y + ov.boxPx.h > 1920 - safe.bottom) {
        ov.boxPx.y = Math.max(safe.top, 1920 - safe.bottom - ov.boxPx.h);
        fixesApplied.push(`Clamped overlay "${ov.slot}" Y above bottom Reels UI safe zone`);
      }
      for (const prev of placed) {
        if (boxesOverlap(ov.boxPx, prev)) {
          ov.boxPx.y = Math.max(safe.top, prev.y - ov.boxPx.h - 14);
          fixesApplied.push(`Nudged overlapping "${ov.slot}" box in scene ${sc.sceneIndex}`);
        }
      }
      placed.push({ ...ov.boxPx });
    }
  }

  return {
    valid: errors.length === 0,
    timeline,
    fixesApplied,
    errors,
  };
}
