/**
 * Synthesizes 48kHz stereo SFX hit track (risers, sub-bass booms, air whooshes,
 * sparkle chimes) synced to cut timestamps, plus procedural fallback backing beat.
 */

export function writeWavHeader(pcmBytes, sampleRate = 48000, channels = 2) {
  const hdr = Buffer.alloc(44);
  hdr.write("RIFF", 0);
  hdr.writeUInt32LE(36 + pcmBytes, 4);
  hdr.write("WAVEfmt ", 8);
  hdr.writeUInt32LE(16, 16);
  hdr.writeUInt16LE(1, 20);
  hdr.writeUInt16LE(channels, 22);
  hdr.writeUInt32LE(sampleRate, 24);
  hdr.writeUInt32LE(sampleRate * channels * 2, 28);
  hdr.writeUInt16LE(channels * 2, 32);
  hdr.writeUInt16LE(16, 34);
  hdr.write("data", 36);
  hdr.writeUInt32LE(pcmBytes, 40);
  return hdr;
}

export function getSkillBpm(skillId = "neon_hyper_cut", style = "tamil_kuthu") {
  if (skillId === "luxury_velvet" || skillId === "wholesale_catalogue") return 114;
  if (skillId === "mega_flash_urgency" || skillId === "neon_hyper_cut") return 128;
  return style === "pop_groove" ? 114 : style === "flash_sfx" ? 128 : 132;
}

export function buildCutSfxWavBuffer({
  durationSec = 31.5,
  cutTimesSec = [],
  audioCues = [],
  skillId = "neon_hyper_cut",
  sampleRate = 48000,
}) {
  const total = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(total * 4);
  const isLuxury = skillId === "luxury_velvet" || skillId === "wholesale_catalogue" || skillId === "analog_luxury_halation";
  const isTech = skillId === "tech_macro_grid" || skillId === "neon_hyper_cut" || skillId === "cyber_glitch_trailerslam";
  const actMarks = [0.08, 0.95, 8.5, 13.5, 18.5, 24.0];
  const cues = Array.isArray(audioCues) ? audioCues : [];

  let seed = 7331;
  let lp = 0;
  let hp = 0;
  let lastN = 0;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const n = rnd();
    hp = 0.89 * (hp + n - lastN);
    lastN = n;

    let left = 0;
    let right = 0;

    // Instant viral hook shimmer chime + sub drop at 0.08s
    if (t >= 0.05 && t < 1.15) {
      const dt = t - 0.05;
      const bell =
        0.18 *
        Math.exp(-dt * 3.1) *
        (Math.sin(2 * Math.PI * 1046.5 * dt) +
          0.55 * Math.sin(2 * Math.PI * 1567.98 * dt));
      left += bell;
      right += bell * 0.88;
    }

    // Major section swell chimes (Bento / Diag Split / 3D Coverflow / Finale)
    for (let m = 0; m < actMarks.length; m++) {
      const dm = t - actMarks[m];
      if (dm >= -0.22 && dm < 0.02) {
        const p = (dm + 0.22) / 0.24;
        lp = lp + (0.05 + 0.42 * p) * (n - lp);
        const swell = 0.26 * Math.pow(p, 1.7) * lp;
        left += swell * 0.92;
        right += swell * 1.08;
      }
      if (dm >= 0 && dm < 0.45) {
        const freq = isLuxury ? 1567.98 : 880;
        const sparkle =
          0.16 * Math.exp(-dm * 5.2) * Math.sin(2 * Math.PI * freq * dm);
        left += sparkle;
        right += sparkle * 0.9;
      }
    }

    for (let idx = 0; idx < cutTimesSec.length; idx++) {
      const ct = cutTimesSec[idx];
      const dt = t - ct;
      if (dt >= -0.24 && dt < 0.015) {
        // Air whoosh riser before beat cut
        const p = (dt + 0.24) / 0.255;
        lp = lp + (0.04 + 0.4 * p) * (n - lp);
        const w = 0.34 * Math.pow(p, 1.8) * lp;
        const pan = idx % 2 === 0 ? 0.82 : 1.18;
        left += w * pan;
        right += w * (2 - pan);
      }
      if (dt >= 0 && dt < 0.4) {
        if (isLuxury) {
          // Warm crystal sparkle + silky sub bloom
          const chime =
            0.2 *
            Math.exp(-dt * 4.4) *
            (Math.sin(2 * Math.PI * (idx % 2 === 0 ? 1318.5 : 1760) * dt) +
              0.45 * Math.sin(2 * Math.PI * 1975.53 * dt));
          const sub = 0.24 * Math.exp(-dt * 8.2) * Math.sin(2 * Math.PI * 48 * dt);
          left += chime + sub;
          right += chime * 0.88 + sub;
        } else {
          // Punchy sub-bass drop + mechanical camera shutter double-click + crisp snare crack
          const boomF = 44 + 132 * Math.exp(-dt * 28);
          const boom = 0.56 * Math.exp(-dt * 9.0) * Math.sin(2 * Math.PI * boomF * dt);
          const snap = 0.26 * Math.exp(-dt * 48) * hp;
          const laser = 0.16 * Math.exp(-dt * 16) * Math.sin(2 * Math.PI * (1200 * Math.exp(-dt * 14)) * dt);
          const shutter2 =
            isTech && dt >= 0.042 && dt < 0.095
              ? 0.28 * Math.exp(-(dt - 0.042) * 58) * hp
              : 0;
          left += boom + snap + laser + shutter2;
          right += boom - snap * 0.65 + laser * 0.85 + shutter2 * 0.8;
        }
      }
    }

    // Precision Timeline Event Cues (e.g. Price Reveal Shimmer Ding & Custom Scene Whooshes)
    for (let c = 0; c < cues.length; c++) {
      const cue = cues[c];
      const dt = t - Number(cue.atSec || 0);
      const gain = Math.min(1, Math.max(0.1, Number(cue.gain) || 0.7));
      if (cue.type === "price_reveal_chime" && dt >= 0 && dt < 0.65) {
        // Ascending gold 4-note shimmer bell synced to price announcement
        const noteIdx = Math.min(3, Math.floor(dt / 0.075));
        const freqs = [1046.5, 1318.51, 1567.98, 2093.0];
        const fNote = freqs[noteIdx];
        const localT = dt - noteIdx * 0.075;
        const env = Math.exp(-localT * 6.5) * Math.exp(-dt * 2.2);
        const ping = 0.34 * gain * env * (Math.sin(2 * Math.PI * fNote * localT) + 0.4 * Math.sin(4 * Math.PI * fNote * localT));
        const subPunch = 0.22 * gain * Math.exp(-dt * 10) * Math.sin(2 * Math.PI * 58 * dt);
        left += ping + subPunch;
        right += ping * 0.94 + subPunch;
      } else if (cue.type === "shutter_snap" && dt >= 0 && dt < 0.14) {
        const click1 = 0.35 * gain * Math.exp(-dt * 65) * hp;
        const click2 = dt > 0.045 ? 0.32 * gain * Math.exp(-(dt - 0.045) * 68) * hp : 0;
        left += click1 + click2;
        right += (click1 + click2) * 0.85;
      }
    }

    const l = Math.max(-1, Math.min(1, Math.tanh(left)));
    const r = Math.max(-1, Math.min(1, Math.tanh(right)));
    pcm.writeInt16LE(Math.round(l * 32767), i * 4);
    pcm.writeInt16LE(Math.round(r * 32767), i * 4 + 2);
  }

  return Buffer.concat([writeWavHeader(pcm.length, sampleRate, 2), pcm]);
}

export function buildProceduralBeatWavBuffer({
  durationSec = 31.5,
  style = "tamil_kuthu",
  sampleRate = 48000,
}) {
  const total = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(total * 4);
  const bpm = style === "pop_groove" ? 114 : style === "flash_sfx" ? 128 : 132;
  const beatSec = 60 / bpm;
  const stepSec = beatSec / 2;

  const melody =
    style === "tamil_kuthu"
      ? [523.25, 587.33, 659.25, 783.99, 880.0, 783.99, 659.25, 587.33]
      : style === "flash_sfx"
      ? [261.63, 392.0, 311.13, 466.16, 392.0, 523.25, 349.23, 392.0]
      : [261.63, 329.63, 392.0, 523.25, 440.0, 392.0, 329.63, 293.66];

  let seed = 9091;
  let hp = 0;
  let lastN = 0;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const n = rnd();
    hp = 0.9 * (hp + n - lastN);
    lastN = n;

    const sixteenth = t % (beatSec / 4);
    const stepIdx = Math.floor(t / (beatSec / 4));
    const beatPos = t % beatSec;

    const kickF = 44 + 140 * Math.exp(-beatPos * 40);
    const kick =
      (style === "pop_groove" ? 0.28 : 0.38) *
      Math.exp(-beatPos * 12) *
      Math.sin(2 * Math.PI * kickF * beatPos);

    const dappuHit = [0, 2, 3, 5, 6, 8, 10, 11, 13, 14].includes(stepIdx % 16);
    const dappuFreq = (stepIdx % 4 === 0 ? 115 : 165) + 115 * Math.exp(-sixteenth * 45);
    const perc = dappuHit
      ? 0.25 * Math.exp(-sixteenth * 22) * Math.sin(2 * Math.PI * dappuFreq * sixteenth) +
        0.1 * Math.exp(-sixteenth * 55) * hp
      : 0;

    const mIdx = Math.floor(t / stepSec) % melody.length;
    const mTime = t % stepSec;
    const vibrato = style === "tamil_kuthu" ? 1 + 0.008 * Math.sin(2 * Math.PI * 6.5 * t) : 1;
    const f = melody[mIdx] * vibrato;
    const leadEnv = Math.min(1, mTime / 0.018) * Math.exp(-mTime * 3.8);
    const lead =
      0.19 *
      leadEnv *
      Math.tanh(
        1.5 * (0.65 * Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(3 * Math.PI * f * t))
      );
    const bass =
      0.15 * (Math.sin(2 * Math.PI * 65.41 * t) + 0.5 * Math.sin(2 * Math.PI * 98.0 * t));

    const fade = Math.min(1, t / 0.15) * Math.min(1, (durationSec - t) / 0.8);
    const mono = Math.tanh((kick + perc + lead + bass) * 0.72 * fade) * 0.88;
    const widen = lead * 0.16;
    const l = Math.round(Math.max(-1, Math.min(1, mono + widen)) * 32767);
    const r = Math.round(Math.max(-1, Math.min(1, mono - widen)) * 32767);
    pcm.writeInt16LE(l, i * 4);
    pcm.writeInt16LE(r, i * 4 + 2);
  }

  return Buffer.concat([writeWavHeader(pcm.length, sampleRate, 2), pcm]);
}
