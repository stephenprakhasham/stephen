/**
 * Modular Hybrid AI Video Generation Adapters & Product Fidelity Gate (V7.0)
 *
 * Provider priority order (no hardcoded vendor lock-in):
 *   1. fal_i2v           — When FAL_KEY is set (fast serverless Wan / LTX I2V)
 *   2. gemini_omni_veo   — When GEMINI_VEO_ENABLED=true + GEMINI_API_KEY
 *   3. hf_zero_gpu_i2v   — Free Hugging Face ZeroGPU Gradio API (Wan 2.1 / LTX-Video)
 *   4. deterministic_webgl — Zero-wait fallback to WebGL2 + Three.js + GSAP engine
 */

import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

function decodeDataUri(dataUrl) {
  const m = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  return m ? Buffer.from(m[2], "base64") : null;
}

async function fetchImageBytes(urlOrDataUri) {
  const rawBuf = decodeDataUri(urlOrDataUri);
  if (rawBuf) return rawBuf;
  const res = await fetch(urlOrDataUri, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Reference image fetch failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Adapter 1: fal.ai serverless Image-to-Video (when FAL_KEY env is configured).
 */
async function generateWithFal({ refImageUrl, prompt, negativePrompt, durationSec, workDir, shotIdx }) {
  const falKey = process.env.FAL_KEY?.trim();
  if (!falKey) return { ok: false, skipped: true, reason: "FAL_KEY not configured" };

  const modelId = process.env.FAL_I2V_MODEL?.trim() || "fal-ai/wan/v2.1/1.3b/image-to-video";
  try {
    const subRes = await fetch(`https://queue.fal.run/${modelId}`, {
      method: "POST",
      headers: {
        Authorization: `Key ${falKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        image_url: refImageUrl,
        prompt,
        negative_prompt: negativePrompt,
        aspect_ratio: "9:16",
        num_frames: Math.min(81, Math.max(49, Math.round((durationSec || 4) * 16))),
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!subRes.ok) {
      return { ok: false, providerId: "fal_i2v", reason: `fal enqueue ${subRes.status}` };
    }
    const sub = await subRes.json();
    const statusUrl = sub.status_url;
    const responseUrl = sub.response_url;
    if (!statusUrl || !responseUrl) {
      return { ok: false, providerId: "fal_i2v", reason: "fal missing status_url" };
    }

    for (let attempt = 0; attempt < 24; attempt++) {
      await new Promise((r) => setTimeout(r, 3500));
      const st = await (
        await fetch(statusUrl, {
          headers: { Authorization: `Key ${falKey}` },
          signal: AbortSignal.timeout(10000),
        })
      ).json();
      if (st.status === "COMPLETED") {
        const out = await (
          await fetch(responseUrl, {
            headers: { Authorization: `Key ${falKey}` },
            signal: AbortSignal.timeout(15000),
          })
        ).json();
        const videoUrl = out?.video?.url || out?.data?.video?.url;
        if (!videoUrl) break;
        const mp4Res = await fetch(videoUrl, { signal: AbortSignal.timeout(25000) });
        if (!mp4Res.ok) break;
        const outPath = path.join(workDir, `ai_shot_${shotIdx}_fal.mp4`);
        await fs.writeFile(outPath, Buffer.from(await mp4Res.arrayBuffer()));
        return { ok: true, providerId: "fal_i2v", localMp4Path: outPath };
      }
      if (st.status === "FAILED") {
        return { ok: false, providerId: "fal_i2v", reason: st.error || "fal job failed" };
      }
    }
    return { ok: false, providerId: "fal_i2v", reason: "fal job timed out" };
  } catch (err) {
    return { ok: false, providerId: "fal_i2v", reason: err?.message || "fal exception" };
  }
}

/**
 * Adapter 2: Google Gemini Omni / Veo I2V (when billing project & GEMINI_VEO_ENABLED=true).
 */
async function generateWithGeminiVeo({ refImageUrl, prompt, durationSec, workDir, shotIdx }) {
  const enabled = /^(1|true|yes)$/i.test(process.env.GEMINI_VEO_ENABLED || "");
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!enabled || !apiKey) {
    return { ok: false, skipped: true, reason: "GEMINI_VEO_ENABLED not set" };
  }
  const model = process.env.GEMINI_VEO_MODEL?.trim() || "veo-2.0-generate-001";
  try {
    const imgBuf = await fetchImageBytes(refImageUrl);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predictLongRunning?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instances: [
            {
              prompt,
              image: {
                bytesBase64Encoded: imgBuf.toString("base64"),
                mimeType: "image/jpeg",
              },
            },
          ],
          parameters: {
            aspectRatio: "9:16",
            durationSeconds: Math.min(8, Math.max(4, Math.round(durationSec || 5))),
            personGeneration: "dont_allow",
          },
        }),
        signal: AbortSignal.timeout(20000),
      }
    );
    if (!res.ok) {
      return { ok: false, providerId: "gemini_omni_veo", reason: `Veo HTTP ${res.status}` };
    }
    const op = await res.json();
    const opName = op.name;
    if (!opName) return { ok: false, providerId: "gemini_omni_veo", reason: "Missing operation name" };

    for (let attempt = 0; attempt < 24; attempt++) {
      await new Promise((r) => setTimeout(r, 4000));
      const poll = await (
        await fetch(`https://generativelanguage.googleapis.com/v1beta/${opName}?key=${encodeURIComponent(apiKey)}`, {
          signal: AbortSignal.timeout(10000),
        })
      ).json();
      if (poll.done) {
        const uri =
          poll?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri ||
          poll?.response?.generatedVideos?.[0]?.video?.uri;
        if (!uri) return { ok: false, providerId: "gemini_omni_veo", reason: "Veo done without video URI" };
        const dl = await fetch(`${uri}${uri.includes("?") ? "&" : "?"}key=${encodeURIComponent(apiKey)}`, {
          signal: AbortSignal.timeout(25000),
        });
        if (!dl.ok) return { ok: false, providerId: "gemini_omni_veo", reason: `Veo download ${dl.status}` };
        const outPath = path.join(workDir, `ai_shot_${shotIdx}_veo.mp4`);
        await fs.writeFile(outPath, Buffer.from(await dl.arrayBuffer()));
        return { ok: true, providerId: "gemini_omni_veo", localMp4Path: outPath };
      }
    }
    return { ok: false, providerId: "gemini_omni_veo", reason: "Veo polling timed out" };
  } catch (err) {
    return { ok: false, providerId: "gemini_omni_veo", reason: err?.message || "Veo exception" };
  }
}

/**
 * Adapter 3: Free Hugging Face Spaces ZeroGPU Gradio I2V Client (LTX-Video Distilled + Wan 2.1 Fast).
 * Uses exact Gradio /gradio_api/info schemas and aborts cleanly if ZeroGPU queue is busy.
 */
async function callHfGradioSpace({
  spaceBase,
  endpoint,
  buildData,
  resizedBuf,
  hfToken,
  workDir,
  shotIdx,
  tag,
}) {
  const authHeaders = hfToken ? { Authorization: `Bearer ${hfToken}` } : {};
  const uploadForm = new FormData();
  uploadForm.append("files", new Blob([resizedBuf], { type: "image/jpeg" }), "ref.jpg");
  const upRes = await fetch(`${spaceBase}/gradio_api/upload`, {
    method: "POST",
    headers: authHeaders,
    body: uploadForm,
    signal: AbortSignal.timeout(12000),
  });
  if (!upRes.ok) {
    return { ok: false, reason: `${tag} upload HTTP ${upRes.status}` };
  }
  const uploadedPaths = await upRes.json();
  const remotePath = Array.isArray(uploadedPaths) ? uploadedPaths[0] : null;
  if (!remotePath) {
    return { ok: false, reason: `${tag} upload empty path` };
  }
  const fileData = {
    path: remotePath,
    url: `${spaceBase}/gradio_api/file=${remotePath}`,
    orig_name: "ref.jpg",
    mime_type: "image/jpeg",
    meta: { _type: "gradio.FileData" },
  };

  const callRes = await fetch(`${spaceBase}/gradio_api/call/${endpoint}`, {
    method: "POST",
    headers: { ...authHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ data: buildData(fileData) }),
    signal: AbortSignal.timeout(12000),
  });
  if (!callRes.ok) {
    const errTxt = await callRes.text().catch(() => "");
    return { ok: false, reason: `${tag} call HTTP ${callRes.status} ${errTxt.slice(0, 80)}` };
  }
  const { event_id: eventId } = await callRes.json();
  if (!eventId) {
    return { ok: false, reason: `${tag} missing event_id` };
  }

  const sseRes = await fetch(`${spaceBase}/gradio_api/call/${endpoint}/${encodeURIComponent(eventId)}`, {
    headers: authHeaders,
    signal: AbortSignal.timeout(70000),
  });
  if (!sseRes.ok) {
    return { ok: false, reason: `${tag} SSE HTTP ${sseRes.status}` };
  }
  const sseText = await sseRes.text();
  if (/event:\s*error\b/i.test(sseText) && !/event:\s*complete\b/i.test(sseText)) {
    const errData = sseText.match(/event:\s*error\s*\r?\ndata:\s*(.+)/i)?.[1] || "ZeroGPU runtime/quota error";
    return { ok: false, reason: `${tag} ${errData.slice(0, 120)}` };
  }
  const completeMatch = sseText.match(/event:\s*complete\s*\r?\ndata:\s*(.+)/);
  if (!completeMatch) {
    return { ok: false, reason: `${tag} queue did not complete within 70s` };
  }
  const payload = JSON.parse(completeMatch[1]);
  const fileObj = Array.isArray(payload) ? payload.find((x) => x && (x.url || x.video?.url)) : null;
  const rawVidUrl = fileObj?.video?.url || fileObj?.url;
  if (!rawVidUrl) {
    return { ok: false, reason: `${tag} complete event had no video URL` };
  }
  const vidUrl = /^https?:\/\//i.test(rawVidUrl) ? rawVidUrl : `${spaceBase}/gradio_api/file=${rawVidUrl}`;
  const vidDl = await fetch(vidUrl, { headers: authHeaders, signal: AbortSignal.timeout(25000) });
  if (!vidDl.ok) {
    return { ok: false, reason: `${tag} video download ${vidDl.status}` };
  }
  const extMatch = vidUrl.match(/\.(mp4|webm|png|jpe?g|webp)(?:\?|$)/i);
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : ".mp4";
  const outPath = path.join(workDir, `ai_shot_${shotIdx}_${tag}${ext}`);
  await fs.writeFile(outPath, Buffer.from(await vidDl.arrayBuffer()));
  return { ok: true, localMp4Path: outPath, localAssetPath: outPath };
}

/**
 * Recreates an AI-staged commercial 9:16 image from an original product/banner reference
 * using free Hugging Face ZeroGPU Image-to-Image models (FLUX.1-Kontext -> Qwen-Image-Edit).
 * Used to generate non-repetitive middle scenes so the raw source appears only at Hook & Finale.
 */
async function recreateWithFalKontext({
  refImageUrl,
  prompt,
  workDir,
  shotIdx,
  seed = 42,
}) {
  const falKey = process.env.FAL_KEY?.trim();
  if (!falKey) {
    return { ok: false, skipped: true, reason: "FAL_KEY not set" };
  }
  const model = (process.env.FAL_IMAGE_MODEL || "fal-ai/flux-pro/kontext").trim();
  let imageInput = refImageUrl;
  if (!/^https?:\/\//i.test(refImageUrl) && !/^data:/i.test(refImageUrl)) {
    const buf = await fs.readFile(refImageUrl);
    imageInput = `data:image/jpeg;base64,${buf.toString("base64")}`;
  }

  const enrichedPrompt = `${prompt}. Treat the input image strictly as a product reference: preserve the exact product identity, shape, colors, and details, place it in a brand-new photorealistic 9:16 vertical commercial studio or lifestyle scene with cinematic lighting, and do not copy any promotional text, price tags, or borders from the reference image.`;

  const submitRes = await fetch(`https://queue.fal.run/${model}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${falKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      prompt: enrichedPrompt,
      image_url: imageInput,
      aspect_ratio: "9:16",
      seed,
      output_format: "jpeg",
      safety_tolerance: "4",
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!submitRes.ok) {
    const txt = await submitRes.text().catch(() => "");
    return { ok: false, reason: `fal kontext submit ${submitRes.status}: ${txt.slice(0, 180)}` };
  }

  const queued = await submitRes.json();
  const statusUrl = queued.status_url || `https://queue.fal.run/${model}/requests/${queued.request_id}/status`;
  const responseUrl = queued.response_url || `https://queue.fal.run/${model}/requests/${queued.request_id}`;

  for (let i = 0; i < 36; i++) {
    await sleep(2500);
    const stRes = await fetch(statusUrl, {
      headers: { Authorization: `Key ${falKey}` },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!stRes || !stRes.ok) continue;
    const st = await stRes.json().catch(() => ({}));
    if (st.status === "COMPLETED") {
      const outRes = await fetch(responseUrl, {
        headers: { Authorization: `Key ${falKey}` },
        signal: AbortSignal.timeout(15000),
      });
      if (!outRes.ok) {
        return { ok: false, reason: `fal kontext response ${outRes.status}` };
      }
      const outJson = await outRes.json().catch(() => ({}));
      const imgUrl = outJson?.images?.[0]?.url || outJson?.image?.url || outJson?.output?.url;
      if (!imgUrl) {
        return { ok: false, reason: "fal kontext returned no image url" };
      }
      const dlRes = await fetch(imgUrl, { signal: AbortSignal.timeout(25000) });
      if (!dlRes.ok) {
        return { ok: false, reason: `fal kontext download ${dlRes.status}` };
      }
      const outPath = path.join(workDir, `ai_recreated_${shotIdx}_fal_kontext.jpg`);
      const outBuf = await sharp(Buffer.from(await dlRes.arrayBuffer()))
        .resize(1080, 1920, { fit: "cover" })
        .jpeg({ quality: 94 })
        .toBuffer();
      await fs.writeFile(outPath, outBuf);
      return {
        ok: true,
        providerId: "fal_kontext",
        localImagePath: outPath,
        dataUrl: `data:image/jpeg;base64,${outBuf.toString("base64")}`,
      };
    }
    if (st.status === "FAILED") {
      return { ok: false, reason: st.error || "fal kontext failed" };
    }
  }
  return { ok: false, reason: "fal kontext poll timeout" };
}

async function generatePollinationsStudioScene({
  prompt,
  cutoutDataUrl,
  refImageUrl,
  workDir,
  shotIdx,
  seed = 42,
}) {
  try {
    const bgPrompt = `${prompt}, luxury empty commercial studio stage, dramatic volumetric spotlights, reflective dark obsidian pedestal, shallow depth of field, vertical 9:16, ultra detailed, no text, no watermark, no products`;
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(bgPrompt)}?width=720&height=1280&nologo=true&seed=${encodeURIComponent(String(seed))}`;
    const bgRes = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!bgRes.ok) {
      return { ok: false, reason: `pollinations HTTP ${bgRes.status}` };
    }
    const bgBuf = await sharp(Buffer.from(await bgRes.arrayBuffer()))
      .resize(1080, 1920, { fit: "cover" })
      .modulate({ brightness: 0.88, saturation: 1.12 })
      .toBuffer();

    let fgBuf = null;
    if (cutoutDataUrl && cutoutDataUrl.startsWith("data:")) {
      const rawCutout = Buffer.from(cutoutDataUrl.split(",")[1], "base64");
      fgBuf = await sharp(rawCutout)
        .resize(860, 1080, { fit: "inside", withoutEnlargement: false })
        .png()
        .toBuffer();
    } else {
      const rawSrc = await fetchImageBytes(refImageUrl);
      const cardW = 840;
      const cardH = 980;
      const roundedMask = Buffer.from(
        `<svg width="${cardW}" height="${cardH}"><rect x="0" y="0" width="${cardW}" height="${cardH}" rx="48" ry="48" fill="#fff"/></svg>`
      );
      const borderGlow = Buffer.from(
        `<svg width="${cardW}" height="${cardH}"><rect x="3" y="3" width="${cardW - 6}" height="${cardH - 6}" rx="46" ry="46" fill="none" stroke="rgba(253,224,71,0.55)" stroke-width="6"/></svg>`
      );
      fgBuf = await sharp(rawSrc)
        .resize(cardW, cardH, { fit: "cover", position: "centre" })
        .ensureAlpha()
        .composite([
          { input: roundedMask, blend: "dest-in" },
          { input: borderGlow, blend: "over" },
        ])
        .png()
        .toBuffer();
    }

    const fgMeta = await sharp(fgBuf).metadata();
    const fw = fgMeta.width || 840;
    const fh = fgMeta.height || 980;
    const left = Math.max(0, Math.round((1080 - fw) / 2));
    const top = Math.max(220, Math.round(920 - fh / 2));

    const shadowSvg = Buffer.from(
      `<svg width="1080" height="1920"><defs><radialGradient id="sh" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="rgba(0,0,0,0.72)"/><stop offset="100%" stop-color="rgba(0,0,0,0)"/></radialGradient></defs><ellipse cx="540" cy="${Math.min(1760, top + fh + 25)}" rx="${Math.round(fw * 0.48)}" ry="68" fill="url(#sh)"/></svg>`
    );

    const outPath = path.join(workDir, `ai_recreated_${shotIdx}_pollinations_free.jpg`);
    const outBuf = await sharp(bgBuf)
      .composite([
        { input: shadowSvg, blend: "over" },
        { input: fgBuf, left, top, blend: "over" },
      ])
      .jpeg({ quality: 94 })
      .toBuffer();
    await fs.writeFile(outPath, outBuf);
    return {
      ok: true,
      providerId: "pollinations_free_studio",
      localImagePath: outPath,
      dataUrl: `data:image/jpeg;base64,${outBuf.toString("base64")}`,
    };
  } catch (err) {
    return { ok: false, reason: err?.message || "pollinations failed" };
  }
}

export async function recreateCommercialSceneImage({
  refImageUrl,
  cutoutDataUrl,
  prompt,
  workDir,
  shotIdx,
  seed = 42,
}) {
  if (process.env.FAL_KEY?.trim()) {
    const falRes = await recreateWithFalKontext({
      refImageUrl,
      prompt,
      workDir,
      shotIdx,
      seed,
    }).catch((err) => ({ ok: false, reason: err?.message || "fal kontext exception" }));
    if (falRes.ok) return falRes;
    console.warn(`⚠️ fal.ai Kontext recreation failed for shot ${shotIdx}: ${falRes.reason}`);
  }

  if (process.env.AI_VIDEO_ENABLE_FREE_HF === "0") {
    return { ok: false, skipped: true, reason: "Free HF recreation disabled by AI_VIDEO_ENABLE_FREE_HF=0" };
  }
  const hfToken = process.env.HF_TOKEN?.trim();
  const authHeaders = hfToken ? { Authorization: `Bearer ${hfToken}` } : {};

  try {
    const srcBuf = await fetchImageBytes(refImageUrl);
    const resizedBuf = await sharp(srcBuf)
      .resize(576, 1024, { fit: "cover" })
      .jpeg({ quality: 92 })
      .toBuffer();

    const uploadToSpace = async (spaceBase) => {
      const form = new FormData();
      form.append("files", new Blob([resizedBuf], { type: "image/jpeg" }), "ref.jpg");
      const upRes = await fetch(`${spaceBase}/gradio_api/upload`, {
        method: "POST",
        headers: authHeaders,
        body: form,
        signal: AbortSignal.timeout(12000),
      });
      if (!upRes.ok) return null;
      const arr = await upRes.json().catch(() => null);
      const remotePath = Array.isArray(arr) ? arr[0] : null;
      if (!remotePath) return null;
      return {
        path: remotePath,
        url: `${spaceBase}/gradio_api/file=${remotePath}`,
        orig_name: "ref.jpg",
        mime_type: "image/jpeg",
        meta: { _type: "gradio.FileData" },
      };
    };

    const imageEditSpaces = [
      {
        spaceBase: "https://black-forest-labs-flux-1-kontext-dev.hf.space",
        endpoint: "infer",
        tag: "hf_kontext",
        buildData: (fileData) => [fileData, prompt, seed, true, 2.5, 24],
      },
      {
        spaceBase: "https://qwen-qwen-image-edit-2509.hf.space",
        endpoint: "infer",
        tag: "hf_qwen_2509",
        buildData: (fileData) => [[fileData], prompt, seed, true, 4, 28, 1024, 576, true],
      },
      {
        spaceBase: "https://qwen-qwen-image-edit.hf.space",
        endpoint: "infer",
        tag: "hf_qwen_edit",
        buildData: (fileData) => [fileData, prompt, seed, true, 4, 28, true],
      },
    ];

    const reasons = [];
    for (const sp of imageEditSpaces) {
      const fileData = await uploadToSpace(sp.spaceBase).catch(() => null);
      if (!fileData) {
        reasons.push(`${sp.tag} upload failed`);
        continue;
      }
      const callRes = await fetch(`${sp.spaceBase}/gradio_api/call/${sp.endpoint}`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ data: sp.buildData(fileData) }),
        signal: AbortSignal.timeout(12000),
      }).catch(() => null);
      if (!callRes || !callRes.ok) {
        reasons.push(`${sp.tag} call failed`);
        continue;
      }
      const { event_id: eventId } = await callRes.json().catch(() => ({}));
      if (!eventId) {
        reasons.push(`${sp.tag} missing event_id`);
        continue;
      }
      const sseRes = await fetch(
        `${sp.spaceBase}/gradio_api/call/${sp.endpoint}/${encodeURIComponent(eventId)}`,
        { headers: authHeaders, signal: AbortSignal.timeout(65000) }
      ).catch(() => null);
      if (!sseRes || !sseRes.ok) {
        reasons.push(`${sp.tag} SSE failed`);
        continue;
      }
      const sseText = await sseRes.text();
      const completeMatch = sseText.match(/event:\s*complete\s*\r?\ndata:\s*(.+)/);
      if (!completeMatch) {
        reasons.push(`${sp.tag} did not complete`);
        continue;
      }
      const payload = JSON.parse(completeMatch[1]);
      const imgObj = Array.isArray(payload) ? payload.find((x) => x && (x.url || x.image?.url)) : null;
      const rawImgUrl = imgObj?.image?.url || imgObj?.url;
      if (!rawImgUrl) {
        reasons.push(`${sp.tag} empty output`);
        continue;
      }
      const dlUrl = /^https?:\/\//i.test(rawImgUrl)
        ? rawImgUrl
        : `${sp.spaceBase}/gradio_api/file=${rawImgUrl}`;
      const dlRes = await fetch(dlUrl, { headers: authHeaders, signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (!dlRes || !dlRes.ok) {
        reasons.push(`${sp.tag} image download failed`);
        continue;
      }
      const outPath = path.join(workDir, `ai_recreated_${shotIdx}_${sp.tag}.jpg`);
      const outBuf = await sharp(Buffer.from(await dlRes.arrayBuffer()))
        .resize(1080, 1920, { fit: "cover" })
        .jpeg({ quality: 92 })
        .toBuffer();
      await fs.writeFile(outPath, outBuf);
      return {
        ok: true,
        providerId: sp.tag,
        localImagePath: outPath,
        dataUrl: `data:image/jpeg;base64,${outBuf.toString("base64")}`,
      };
    }
    const polRes = await generatePollinationsStudioScene({
      prompt,
      cutoutDataUrl,
      refImageUrl,
      workDir,
      shotIdx,
      seed,
    });
    if (polRes.ok) return polRes;
    return { ok: false, providerId: "deterministic_webgl", reason: `${reasons.join(" | ")} | ${polRes.reason}` };
  } catch (err) {
    const polRes = await generatePollinationsStudioScene({
      prompt,
      cutoutDataUrl,
      refImageUrl,
      workDir,
      shotIdx,
      seed,
    }).catch(() => ({ ok: false, reason: "pollinations exception" }));
    if (polRes.ok) return polRes;
    return { ok: false, providerId: "deterministic_webgl", reason: err?.message || "recreate failed" };
  }
}

async function generateWithHfZeroGpu({ refImageUrl, prompt, negativePrompt, workDir, shotIdx }) {
  if (process.env.AI_VIDEO_ENABLE_FREE_HF === "0") {
    return { ok: false, skipped: true, reason: "Free HF I2V disabled by AI_VIDEO_ENABLE_FREE_HF=0" };
  }
  const hfToken = process.env.HF_TOKEN?.trim();
  const customSpace = process.env.HF_I2V_SPACE_URL?.trim()?.replace(/\/$/, "");

  try {
    // 512x896 portrait input (multiples of 32 for LTX-Video & Wan 2.1)
    const srcBuf = await fetchImageBytes(refImageUrl);
    const resizedBuf = await sharp(srcBuf)
      .resize(512, 896, { fit: "cover" })
      .jpeg({ quality: 90 })
      .toBuffer();

    const spacesToTry = [
      {
        spaceBase: customSpace || "https://lightricks-ltx-video-distilled.hf.space",
        endpoint: "image_to_video",
        tag: "hf_ltx",
        // Exact 13-parameter schema from lightricks-ltx-video-distilled /gradio_api/info
        buildData: (fileData) => [
          prompt,
          negativePrompt,
          fileData,
          null,
          896,
          512,
          "image-to-video",
          3,
          9,
          42,
          true,
          1,
          true,
        ],
      },
      {
        spaceBase: "https://multimodalart-wan2-1-fast.hf.space",
        endpoint: "generate_video",
        tag: "hf_wan",
        // Exact 10-parameter schema from multimodalart-wan2-1-fast /gradio_api/info
        buildData: (fileData) => [
          fileData,
          prompt,
          896,
          512,
          negativePrompt,
          2.5,
          1,
          4,
          42,
          true,
        ],
      },
    ];

    const reasons = [];
    for (const sp of spacesToTry) {
      const res = await callHfGradioSpace({
        ...sp,
        resizedBuf,
        hfToken,
        workDir,
        shotIdx,
      }).catch((e) => ({ ok: false, reason: `${sp.tag} ${e?.message || "error"}` }));
      if (res.ok && res.localMp4Path) {
        return { ok: true, providerId: "hf_zero_gpu_i2v", localMp4Path: res.localMp4Path };
      }
      if (res.reason) reasons.push(res.reason);
    }
    return { ok: false, providerId: "hf_zero_gpu_i2v", reason: reasons.join(" | ") };
  } catch (err) {
    return { ok: false, providerId: "hf_zero_gpu_i2v", reason: err?.message || "HF I2V timeout/error" };
  }
}

export const VIDEO_GENERATION_ADAPTERS = [
  { id: "fal_i2v", run: generateWithFal },
  { id: "gemini_omni_veo", run: generateWithGeminiVeo },
  { id: "hf_zero_gpu_i2v", run: generateWithHfZeroGpu },
];

/**
 * Generates an AI video clip using the highest-priority configured adapter,
 * returning cleanly with fallback notice if no remote GPU completes in time.
 */
export async function generateAiShotClip(opts) {
  const attempts = [];
  for (const adapter of VIDEO_GENERATION_ADAPTERS) {
    const res = await adapter.run(opts);
    attempts.push({ id: adapter.id, ok: res.ok, skipped: Boolean(res.skipped), reason: res.reason });
    if (res.ok && res.localMp4Path) {
      return { ...res, attempts };
    }
  }
  return {
    ok: false,
    providerId: "deterministic_webgl",
    reason: attempts.map((a) => `${a.id}:${a.reason}`).join("; "),
    attempts,
  };
}

/**
 * Visual Product Fidelity Checker (Section 4 & 10):
 * Compares the generated AI video frame against the original reference image to detect
 * color shift or morphed geometry; routes failed clips to Hybrid Cutout compositing.
 */
export async function verifyGeneratedClipFidelity({
  refImageDataUri,
  generatedFramePath,
  desiredRole = "background_environment",
}) {
  try {
    const refBuf = await fetchImageBytes(refImageDataUri);
    const genBuf = await fs.readFile(generatedFramePath);

    // Compute 12x12 RGB perceptual distance on center crop
    const normOpts = { width: 12, height: 12, fit: "cover" };
    const [refRaw, genRaw] = await Promise.all([
      sharp(refBuf).removeAlpha().resize(12, 12, normOpts).raw().toBuffer(),
      sharp(genBuf).removeAlpha().resize(12, 12, normOpts).raw().toBuffer(),
    ]);

    let sumAbsDiff = 0;
    const len = Math.min(refRaw.length, genRaw.length);
    for (let i = 0; i < len; i++) {
      sumAbsDiff += Math.abs(refRaw[i] - genRaw[i]);
    }
    const similarityScore = Number(Math.max(0, 1 - sumAbsDiff / (Math.max(1, len) * 255)).toFixed(3));
    const passesHeroDirect = similarityScore >= 0.72 && desiredRole === "reference_hero_motion";

    return {
      passed: similarityScore >= 0.45,
      similarityScore,
      modeDecision: passesHeroDirect ? "ai_reference_video" : "ai_background_plus_cutout",
    };
  } catch (err) {
    return {
      passed: false,
      similarityScore: 0,
      modeDecision: "ai_background_plus_cutout",
      reason: err?.message || "fidelity check skipped",
    };
  }
}
