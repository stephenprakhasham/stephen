import sharp from "sharp";
import { pipeline, RawImage } from "@huggingface/transformers";

let segPipelinePromise = null;
let depthPipelinePromise = null;

async function getSegmentationPipeline() {
  if (!segPipelinePromise) {
    segPipelinePromise = pipeline("background-removal", "Xenova/modnet");
  }
  return segPipelinePromise;
}

async function getDepthPipeline() {
  if (!depthPipelinePromise) {
    depthPipelinePromise = pipeline("depth-estimation", "Xenova/depth-anything-small-hf");
  }
  return depthPipelinePromise;
}

function decodeDataUri(dataUrl) {
  const str = String(dataUrl || "");
  const m = str.match(/^data:([^;]+);base64,(.+)$/);
  if (m) return Buffer.from(m[2], "base64");
  return null;
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(Number(n) || 0)));
}

function rgbToHex(r, g, b) {
  return (
    "#" +
    [r, g, b]
      .map((v) => clampByte(v).toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Computes subject bounding box & foreground coverage from RGBA raw pixel data.
 */
function analyzeCutoutAlpha(rgba, width, height) {
  const total = Math.max(1, width * height);
  let fg = 0;
  let centerFg = 0;
  let centerTotal = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  const cxMin = Math.floor(width * 0.28);
  const cxMax = Math.ceil(width * 0.72);
  const cyMin = Math.floor(height * 0.25);
  const cyMax = Math.ceil(height * 0.75);

  for (let y = 0; y < height; y++) {
    const inCy = y >= cyMin && y <= cyMax;
    for (let x = 0; x < width; x++) {
      const a = rgba[(y * width + x) * 4 + 3];
      const inCenter = inCy && x >= cxMin && x <= cxMax;
      if (inCenter) centerTotal++;
      if (a > 96) {
        fg++;
        if (inCenter) centerFg++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const fgRatio = fg / total;
  const centerRatio = centerFg / Math.max(1, centerTotal);
  if (maxX < minX || maxY < minY) {
    return { fgRatio, centerRatio, centerX: 0.5, centerY: 0.5, bottomY: 0.88, spanW: 0.7, spanH: 0.7 };
  }
  const padX = Math.max(6, Math.round((maxX - minX) * 0.035));
  const padY = Math.max(6, Math.round((maxY - minY) * 0.035));
  const cropLeft = Math.max(0, minX - padX);
  const cropTop = Math.max(0, minY - padY);
  const cropRight = Math.min(width - 1, maxX + padX);
  const cropBottom = Math.min(height - 1, maxY + padY);
  return {
    fgRatio,
    centerRatio,
    centerX: ((minX + maxX) * 0.5) / width,
    centerY: ((minY + maxY) * 0.5) / height,
    bottomY: maxY / height,
    spanW: Math.max(0.15, (maxX - minX) / width),
    spanH: Math.max(0.15, (maxY - minY) / height),
    cropBox: {
      left: cropLeft,
      top: cropTop,
      width: Math.max(16, cropRight - cropLeft + 1),
      height: Math.max(16, cropBottom - cropTop + 1),
      srcWidth: width,
      srcHeight: height,
    },
  };
}

/**
 * Checks whether outer edges look like a uniform/studio backdrop vs. a full-bleed dark/colorful graphic poster.
 */
function hasUniformStudioEdge(rawImg) {
  const { data, width, height, channels } = rawImg;
  if (!data || width < 16 || height < 16 || channels < 3) return false;
  let sumR = 0, sumG = 0, sumB = 0, sumSq = 0, count = 0;
  const step = Math.max(2, Math.floor(Math.min(width, height) / 40));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (x > 6 && x < width - 7 && y > 6 && y < height - 7) continue;
      const idx = (y * width + x) * channels;
      const lum = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
      sumR += data[idx]; sumG += data[idx + 1]; sumB += data[idx + 2];
      sumSq += lum * lum;
      count++;
    }
  }
  if (!count) return false;
  const meanLum = (sumR + sumG + sumB) / (3 * count);
  const variance = Math.max(0, sumSq / count - meanLum * meanLum);
  const stdDev = Math.sqrt(variance);
  // Accept if bright/studio backdrop OR very smooth low-variance solid studio backdrop
  return (meanLum >= 165 && stdDev <= 55) || stdDev <= 26;
}

/**
 * Builds a feathered PNG cutout from Xenova/modnet output + strict subject-integrity checks.
 */
async function extractCutout(rawImg) {
  if (!hasUniformStudioEdge(rawImg)) {
    return { hasCutout: false, fgRatio: 1, centerRatio: 1, centerX: 0.5, centerY: 0.5, bottomY: 0.96 };
  }
  const seg = await getSegmentationPipeline();
  const outRaw = await seg(rawImg);
  const out = Array.isArray(outRaw) ? outRaw[0] : outRaw;
  if (!out || out.channels < 4) return null;

  const stats = analyzeCutoutAlpha(out.data, out.width, out.height);
  // Guard against erasing the hero subject in the middle of the frame!
  if (stats.fgRatio < 0.16 || stats.fgRatio > 0.86 || stats.centerRatio < 0.34) {
    return { hasCutout: false, ...stats };
  }

  // Soften cutout edge alpha slightly so it integrates naturally with studio rim lights
  const rgbaBuf = Buffer.from(out.data);
  const rgbBuf = await sharp(rgbaBuf, {
    raw: { width: out.width, height: out.height, channels: 4 },
  })
    .removeAlpha()
    .raw()
    .toBuffer();

  const softAlpha = await sharp(rgbaBuf, {
    raw: { width: out.width, height: out.height, channels: 4 },
  })
    .extractChannel(3)
    .blur(0.75)
    .raw()
    .toBuffer();

  let composite = sharp(rgbBuf, {
    raw: { width: out.width, height: out.height, channels: 3 },
  }).joinChannel(softAlpha, {
    raw: { width: out.width, height: out.height, channels: 1 },
  });

  let finalStats = { ...stats };
  if (stats.cropBox && (stats.spanW < 0.88 || stats.spanH < 0.88)) {
    composite = composite
      .extract({
        left: stats.cropBox.left,
        top: stats.cropBox.top,
        width: stats.cropBox.width,
        height: stats.cropBox.height,
      })
      .resize(1040, 1040, { fit: "inside" });
    finalStats = {
      ...stats,
      centerX: 0.5,
      centerY: 0.5,
      bottomY: 0.96,
      spanW: 0.93,
      spanH: 0.93,
    };
  }

  const pngBuf = await composite.png({ compressionLevel: 7 }).toBuffer();

  return {
    hasCutout: true,
    cutoutDataUrl: `data:image/png;base64,${pngBuf.toString("base64")}`,
    ...finalStats,
  };
}

/**
 * Generates a smoothed grayscale depth map PNG data URI for WebGL 2.5D parallax.
 */
async function extractDepthMap(rawImg, cutoutInfo) {
  try {
    const estimator = await getDepthPipeline();
    const res = await estimator(rawImg);
    const depth = res?.depth;
    if (!depth || !depth.data) return null;

    let depthPipe = sharp(Buffer.from(depth.data), {
      raw: { width: depth.width, height: depth.height, channels: depth.channels || 1 },
    })
      .greyscale()
      .normalise()
      .blur(2.4);

    if (
      cutoutInfo?.hasCutout &&
      cutoutInfo?.cropBox &&
      (cutoutInfo.spanW < 0.88 || cutoutInfo.spanH < 0.88) &&
      cutoutInfo.cropBox.srcWidth > 0 &&
      cutoutInfo.cropBox.srcHeight > 0
    ) {
      const sx = depth.width / cutoutInfo.cropBox.srcWidth;
      const sy = depth.height / cutoutInfo.cropBox.srcHeight;
      const left = Math.max(0, Math.floor(cutoutInfo.cropBox.left * sx));
      const top = Math.max(0, Math.floor(cutoutInfo.cropBox.top * sy));
      const width = Math.max(16, Math.min(depth.width - left, Math.ceil(cutoutInfo.cropBox.width * sx)));
      const height = Math.max(16, Math.min(depth.height - top, Math.ceil(cutoutInfo.cropBox.height * sy)));
      depthPipe = depthPipe.extract({ left, top, width, height });
    }

    const pngBuf = await depthPipe.png({ compressionLevel: 7 }).toBuffer();

    return `data:image/png;base64,${pngBuf.toString("base64")}`;
  } catch (err) {
    console.warn("[studio-fx] depth fallback:", err?.message || err);
    if (cutoutInfo?.hasCutout && cutoutInfo.cutoutDataUrl) {
      // Synthesize subtle radial depth gradient from cutout luminance as fallback
      const buf = decodeDataUri(cutoutInfo.cutoutDataUrl);
      if (buf) {
        const pngBuf = await sharp(buf)
          .greyscale()
          .normalise()
          .blur(8)
          .png()
          .toBuffer();
        return `data:image/png;base64,${pngBuf.toString("base64")}`;
      }
    }
    return null;
  }
}

/**
 * Enriches showcase items with AI subject cutouts, 2.5D depth maps, and color accents.
 * Fails gracefully per item so Reels always render even if a model call errors.
 */
export async function enrichShowcaseWithCinemaFx(items = []) {
  const cache = new Map();
  const maxDepthItems = 3;
  let depthUsed = 0;
  const tStart = Date.now();

  const out = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const cacheKey = item.imageUrl || item.dataUrl || `idx_${i}`;
    if (cache.has(cacheKey)) {
      out.push({ ...item, ...cache.get(cacheKey) });
      continue;
    }

    let extra = {
      hasCutout: false,
      cutoutDataUrl: undefined,
      depthDataUrl: undefined,
      dominantHex: undefined,
      centerX: 0.5,
      centerY: 0.5,
      bottomY: 0.88,
    };

    try {
      let srcBuf = decodeDataUri(item.dataUrl);
      if (!srcBuf && item.imageUrl) {
        const r = await fetch(item.imageUrl, { signal: AbortSignal.timeout(12000) });
        if (r.ok) srcBuf = Buffer.from(await r.arrayBuffer());
      }
      if (srcBuf) {
        let resizedPng = await sharp(srcBuf)
          .rotate()
          .resize(1040, 1040, { fit: "inside" })
          .png()
          .toBuffer();

        // Strip empty solid/white padding around e-commerce photos while keeping subject generous
        try {
          const preMeta = await sharp(resizedPng).metadata();
          const trimmedBuf = await sharp(resizedPng).trim({ threshold: 16 }).png().toBuffer();
          const trimMeta = await sharp(trimmedBuf).metadata();
          if (
            preMeta.width &&
            preMeta.height &&
            trimMeta.width &&
            trimMeta.height &&
            trimMeta.width >= preMeta.width * 0.32 &&
            trimMeta.height >= preMeta.height * 0.32 &&
            (trimMeta.width < preMeta.width * 0.92 || trimMeta.height < preMeta.height * 0.92)
          ) {
            resizedPng = await sharp(trimmedBuf)
              .extend({ top: 18, bottom: 18, left: 18, right: 18, background: { r: 255, g: 255, b: 255, alpha: 0 } })
              .resize(1040, 1040, { fit: "inside" })
              .png()
              .toBuffer();
            extra.dataUrl = `data:image/png;base64,${resizedPng.toString("base64")}`;
          }
        } catch {
          // Non-uniform image or trim unsupported: keep full image safely
        }

        const stats = await sharp(resizedPng).stats().catch(() => null);
        if (stats?.dominant) {
          extra.dominantHex = rgbToHex(
            Math.min(255, stats.dominant.r + 32),
            Math.min(255, stats.dominant.g + 32),
            Math.min(255, stats.dominant.b + 32)
          );
        }

        const rawImg = await RawImage.fromBlob(new Blob([resizedPng], { type: "image/png" }));
        const cutout = await extractCutout(rawImg).catch((e) => {
          console.warn("[studio-fx] cutout skipped:", e?.message || e);
          return null;
        });
        if (cutout) {
          extra = { ...extra, ...cutout };
        }

        if (depthUsed < maxDepthItems) {
          const depthDataUrl = await extractDepthMap(rawImg, cutout);
          if (depthDataUrl) {
            extra.depthDataUrl = depthDataUrl;
            depthUsed++;
          }
        }
      }
    } catch (e) {
      console.warn(`[studio-fx] item ${i} fx skipped:`, e?.message || e);
    }

    cache.set(cacheKey, extra);
    out.push({ ...item, ...extra });
  }

  const cutoutCount = out.filter((x) => x.hasCutout).length;
  const depthCount = out.filter((x) => Boolean(x.depthDataUrl)).length;
  console.log(
    `[studio-fx] AI Cinema Prep done in ${((Date.now() - tStart) / 1000).toFixed(1)}s: ` +
      `${cutoutCount}/${out.length} transparent cutouts, ${depthCount}/${out.length} 2.5D depth maps`
  );
  return out;
}
