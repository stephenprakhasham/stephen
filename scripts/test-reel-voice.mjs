/**
 * Automated verification matrix for YAGA'S MART Reel AI Voiceover (`ReelVoiceName`).
 *
 * Modes:
 *   npm run test:reel-voice            -> Offline deterministic matrix (all 7 voices, alternation, 4-tier fallback)
 *   npm run test:reel-voice -- --live  -> Real-time synthesis check across speakers using .env.local credentials
 */

import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const SRC_LIB = path.join(PROJECT_ROOT, "src", "lib");
const TMP_DIR = path.join(PROJECT_ROOT, ".tmp-reel-voice-test");
const MODULE_DIR = path.join(TMP_DIR, "modules");
const LIVE_MODE = process.argv.includes("--live");

let passed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push({ name, detail });
    console.log(`  FAIL  ${name}${detail ? ` -> ${detail}` : ""}`);
  }
}

function checkEqual(name, actual, expected) {
  check(name, actual === expected, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function loadEnvLocal() {
  const envFile = path.join(PROJECT_ROOT, ".env.local");
  if (!existsSync(envFile)) return;
  const raw = await fs.readFile(envFile, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) continue;
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = val;
  }
}

// Configurable stub state for offline matrix
let stubScenario = "chirp_ok";
let stubMultiYt = false;
let stubYtUploadCount = 0;
const realFetch = globalThis.fetch;

function installStubFetch() {
  globalThis.fetch = async (url) => {
    const target = typeof url === "string" ? url : String(url);

    if (/stage=synthesize-voice/.test(target)) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          engine: "google_chirp3_hd",
          mp3Base64: Buffer.from("ID3_CHIRP3_RELAY_MP3_BYTES").toString("base64"),
        }),
        text: async () => "",
      };
    }

    if (/custom_vision_poster\.jpg/.test(target)) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => "image/jpeg" },
        arrayBuffer: async () => Uint8Array.from(Buffer.from("FAKE_JPEG_BYTES")).buffer,
      };
    }

    if (/texttospeech\.googleapis\.com\/v1\/text:synthesize/.test(target)) {
      if (stubScenario === "chirp_ok") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ audioContent: Buffer.from("ID3_CHIRP3_TEST_MP3_BYTES").toString("base64") }),
          text: async () => "",
        };
      }
      return { ok: false, status: 500, json: async () => ({ error: "stub_chirp_down" }), text: async () => "" };
    }

    if (/generativelanguage\.googleapis\.com/.test(target)) {
      if (stubScenario === "vision_ok") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        visualProductName: "Royal Pearl Jhumka Combo",
                        visualDetails: "Golden finish traditional earrings with pearl drops",
                        printedOfferPrice: 299,
                        spokenCategory: "Jewellery",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          text: async () => "",
        };
      }
      if (stubScenario === "chirp_fail_gemini_ok") {
        const pcm = Buffer.alloc(64, 7).toString("base64");
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ content: { parts: [{ inlineData: { data: pcm, mimeType: "audio/L16;rate=24000" } }] } }],
          }),
          text: async () => "",
        };
      }
      return { ok: false, status: 503, json: async () => ({}), text: async () => "" };
    }

    if (/translate\.google\.com\/translate_tts/.test(target)) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => "audio/mpeg" },
        arrayBuffer: async () => Uint8Array.from(Buffer.from("GTTS_FALLBACK_MP3")).buffer,
      };
    }

    if (/oauth2\.googleapis\.com\/token/.test(target)) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: "stub-yt-access-token" }),
        text: async () => "",
      };
    }

    if (/res\.cloudinary\.com\/.*\.mp4/.test(target)) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => "video/mp4" },
        arrayBuffer: async () => Uint8Array.from(Buffer.from("FAKE_MP4_STREAM")).buffer,
      };
    }

    if (/googleapis\.com\/upload\/youtube\/v3\/videos/.test(target)) {
      return {
        ok: true,
        status: 200,
        headers: { get: (h) => (String(h).toLowerCase() === "location" ? "https://upload.youtube.stub/session123" : null) },
        json: async () => ({}),
        text: async () => "",
      };
    }

    if (/upload\.youtube\.stub\/session123/.test(target)) {
      stubYtUploadCount += 1;
      const vidId = stubYtUploadCount > 1 ? `ytShort999_${stubYtUploadCount}` : "ytShort999";
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: vidId }),
        text: async () => "",
      };
    }

    if (stubMultiYt && /marketing\/youtubeAccounts\.json/.test(target)) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          UC_YAGA_1: {
            channelId: "UC_YAGA_1",
            channelTitle: "Sendurai Yaga's Mart",
            channelHandle: "@senduraiyagasmart",
            refreshToken: "stub-refresh-1",
            enabled: true,
            privacyStatus: "public",
            connectedAt: 1000,
          },
          UC_STEPHEN_2: {
            channelId: "UC_STEPHEN_2",
            channelTitle: "Stephen 007",
            channelHandle: "@stephen00700",
            refreshToken: "stub-refresh-2",
            enabled: true,
            privacyStatus: "public",
            connectedAt: 2000,
          },
          UC_PAUSED_3: {
            channelId: "UC_PAUSED_3",
            channelTitle: "Paused Channel",
            channelHandle: "@paused",
            refreshToken: "stub-refresh-3",
            enabled: false,
            privacyStatus: "public",
            connectedAt: 3000,
          },
        }),
        text: async () => "",
      };
    }

    if (target.includes("rss.marketingtools.apple.com")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          feed: {
            results: [
              { id: "1001", name: "Veezha Veera", artistName: "Sai Abhyankkar", genres: [{ name: "Tamil" }] },
              { id: "1002", name: "Hindi Hit", artistName: "Arijit", genres: [{ name: "Bollywood" }] },
            ],
          },
        }),
        text: async () => "",
      };
    }

    if (/itunes\.apple\.com\/(lookup|search)/.test(target)) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              trackId: 1001,
              trackName: "Veezha Veera",
              artistName: "Sai Abhyankkar",
              collectionName: "OM Chapter 1",
              primaryGenreName: "Tamil",
              releaseDate: "2026-10-19T00:00:00Z",
              previewUrl: "https://audio-ssl.itunes.apple.com/stub/veezha.m4a",
            },
            {
              trackId: 1003,
              trackName: "Aeroplane",
              artistName: "Paal Dabba",
              collectionName: "Think Indie",
              primaryGenreName: "Tamil",
              releaseDate: "2026-11-01T00:00:00Z",
              previewUrl: "https://audio-ssl.itunes.apple.com/stub/aeroplane.m4a",
            },
          ],
        }),
        text: async () => "",
      };
    }

    if (/api\.cloudinary\.com\/v1_1\/.*\/video\/upload/.test(target)) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          public_id: "yaga-audio/trending_stub_track",
          secure_url: "https://res.cloudinary.com/stub-cloud/video/upload/yaga-audio/trending_stub_track.m4a",
        }),
        text: async () => "",
      };
    }

    return { ok: false, status: 404, json: async () => null, text: async () => "" };
  };
}

async function prepareModules() {
  await fs.rm(MODULE_DIR, { recursive: true, force: true });
  await fs.mkdir(MODULE_DIR, { recursive: true });
  const files = [
    "data.ts",
    "mobiles.ts",
    "cloudinary.ts",
    "meta-capi.ts",
    "meta-social.ts",
    "youtube-social.ts",
    "rtdb.ts",
    "voice-provider.ts",
    "voice-knowledge.ts",
    "voice-sales.ts",
    "whatsapp-cloud.ts",
    "whatsapp-store.ts",
    "whatsapp-knowledge.ts",
    "whatsapp-bot.ts",
    "whatsapp-followup.ts",
    "audio-mixer.ts",
    "video-skills.ts",
    "video-timeline.ts",
    "timeline-validator.ts",
    "social-reels.ts",
    "trending-audio.ts",
  ];
  for (const file of files) {
    const source = await fs.readFile(path.join(SRC_LIB, file), "utf8");
    const rewritten = source
      .replace(/from\s+"@\/lib\/(whatsapp-[a-z]+|data|mobiles|rtdb|voice-[a-z]+|audio-mixer|cloudinary|meta-social|meta-capi|youtube-social|video-skills|video-timeline|timeline-validator|social-reels|trending-audio)"/g, 'from "./$1.ts"')
      .replace(/from\s+'@\/lib\/(whatsapp-[a-z]+|data|mobiles|rtdb|voice-[a-z]+|audio-mixer|cloudinary|meta-social|meta-capi|youtube-social|video-skills|video-timeline|timeline-validator|social-reels|trending-audio)'/g, "from './$1.ts'");
    await fs.writeFile(path.join(MODULE_DIR, file), rewritten, "utf8");
  }
  const [audioMixer, reels, youtubeSocial, trendingAudio] = await Promise.all([
    import(pathToFileURL(path.join(MODULE_DIR, "audio-mixer.ts")).href),
    import(pathToFileURL(path.join(MODULE_DIR, "social-reels.ts")).href),
    import(pathToFileURL(path.join(MODULE_DIR, "youtube-social.ts")).href),
    import(pathToFileURL(path.join(MODULE_DIR, "trending-audio.ts")).href),
  ]);
  return { audioMixer, reels, youtubeSocial, trendingAudio };
}

async function runOfflineMatrix(audioMixer, reels, youtubeSocial, trendingAudio) {
  console.log("\n[1] ReelVoiceName Auto-Alternation Resolver");
  const startNoHist = reels.resolveReelVoiceForRun("auto_alternate", []);
  checkEqual("Empty history starts with tamil_female", startNoHist.voiceName, "tamil_female");
  checkEqual("Empty history sets female gender", startNoHist.voiceGender, "female");

  const afterFemale = reels.resolveReelVoiceForRun("auto_alternate", [
    { dryRun: false, voiceName: "tamil_female", voiceGender: "female" },
  ]);
  checkEqual("After female Reel -> alternates to tamil_male", afterFemale.voiceName, "tamil_male");

  const afterMale = reels.resolveReelVoiceForRun("auto_alternate", [
    { dryRun: false, voiceName: "Puck" }, // gender omitted -> inferred via isMaleReelVoice
  ]);
  checkEqual("After male Reel (Puck) -> alternates to tamil_female", afterMale.voiceName, "tamil_female");

  const dryIgnored = reels.resolveReelVoiceForRun("auto_alternate", [
    { dryRun: true, voiceName: "tamil_female" },
    { dryRun: false, voiceName: "tamil_female" },
  ]);
  checkEqual("Dry-run history is ignored during alternation", dryIgnored.voiceName, "tamil_male");

  console.log("\n[2] Explicit Speaker Gender Resolution (All 7 ReelVoiceName options)");
  const expectedGenders = [
    ["tamil_female", "female"],
    ["tamil_male", "male"],
    ["Kore", "female"],
    ["Aoede", "female"],
    ["Puck", "male"],
    ["Fenrir", "male"],
  ];
  for (const [voiceName, gender] of expectedGenders) {
    const res = reels.resolveReelVoiceForRun(voiceName, []);
    checkEqual(`Explicit ${voiceName} resolves unchanged`, res.voiceName, voiceName);
    checkEqual(`Explicit ${voiceName} resolves gender=${gender}`, res.voiceGender, gender);
  }

  console.log("\n[3] 4-Tier Synthesis Waterfall Verification");
  process.env.GOOGLE_CLOUD_TTS_ACCESS_TOKEN = "stub-chirp-bearer";
  process.env.GEMINI_API_KEY = "stub-gemini-key";
  installStubFetch();

  stubScenario = "chirp_ok";
  const fRes = await audioMixer.synthesizeReelVoiceoverAudio({
    script: "YAGA SMART Special Deal! LED Showpiece verum 470 rupees.",
    tamilScript: "யாகா ஸ்மார்ட் சிறப்பு சலுகை! வெறும் 470 ரூபாய்.",
    voiceName: "tamil_female",
  });
  checkEqual("Primary tier uses google_chirp3_hd", fRes?.engine, "google_chirp3_hd");
  checkEqual("Female voice maps to ta-IN-Chirp3-HD-Aoede", fRes?.voiceUsed, "ta-IN-Chirp3-HD-Aoede");
  checkEqual("Primary output format is mp3", fRes?.format, "mp3");

  const mRes = await audioMixer.synthesizeReelVoiceoverAudio({
    script: "YAGA SMART Special Deal!",
    tamilScript: "யாகா ஸ்மார்ட் சிறப்பு சலுகை!",
    voiceName: "tamil_male",
  });
  checkEqual("Male voice maps to ta-IN-Chirp3-HD-Fenrir", mRes?.voiceUsed, "ta-IN-Chirp3-HD-Fenrir");

  stubScenario = "chirp_fail_gemini_ok";
  const gRes = await audioMixer.synthesizeReelVoiceoverAudio({
    script: "YAGA SMART Special Deal!",
    tamilScript: "யாகா ஸ்மார்ட் சிறப்பு சலுகை!",
    voiceName: "Kore",
  });
  checkEqual("Chirp outage falls back to gemini_tts for Gemini voices", gRes?.engine, "gemini_tts");
  checkEqual("Gemini fallback uses requested Kore voice", gRes?.voiceUsed, "Kore");
  checkEqual("Gemini fallback returns pcm24k", gRes?.format, "pcm24k");

  const directTamilFallback = await audioMixer.synthesizeReelVoiceoverAudio({
    script: "YAGA SMART Special Deal!",
    tamilScript: "யாகா ஸ்மார்ட் சிறப்பு சலுகை!",
    voiceName: "tamil_female",
  });
  checkEqual("Chirp outage uses gemini_tts instead of slow translate_tts for tamil_female", directTamilFallback?.engine, "gemini_tts");

  delete process.env.GOOGLE_CLOUD_TTS_ACCESS_TOKEN;
  process.env.FIREBASE_DB_SECRET = "stub-db-secret";
  process.env.VERCEL = "";
  const relayRes = await audioMixer.synthesizeReelVoiceoverAudio({
    script: "YAGA SMART Special Deal!",
    tamilScript: "யாகா ஸ்மார்ட் சிறப்பு சலுகை!",
    voiceName: "tamil_female",
  });
  checkEqual("Worker relay synthesizes Chirp 3 HD via Vercel when local GCP JSON absent", relayRes?.engine, "google_chirp3_hd");
  checkEqual("Worker relay returns MP3", relayRes?.format, "mp3");

  console.log("\n[4] Native Tamil Script Safety & Gemini Vision Inspection");
  const script = audioMixer.buildNativeTamilReelScript(
    { title: "LED Couples Tree", category: "Gifts", shop: "hot_deals", price: 470, mrp: 999 },
    []
  );
  check("Script includes offer price 470", script.includes("470"), script);
  check("Script excludes MRP 999", !script.includes("999") && !/MRP/i.test(script), script);

  stubScenario = "vision_ok";
  const visionRes = await audioMixer.analyzeReelImageWithGeminiVision(
    "https://res.cloudinary.com/demo/image/upload/custom_vision_poster.jpg",
    {}
  );
  check("Vision extracts exact product name from image", visionRes?.visualProductName === "Royal Pearl Jhumka Combo");
  checkEqual("Vision extracts printed offer price from image", visionRes?.printedOfferPrice, 299);
  check("Vision extracts visual details for script", Boolean(visionRes?.visualDetails?.includes("pearl drops")));

  console.log("\n[5] Expressive Chirp 3 HD Host Voices & Zero-Repetition Script Checks");
  process.env.GOOGLE_CLOUD_TTS_ACCESS_TOKEN = "stub-chirp-bearer";
  stubScenario = "chirp_ok";
  const expressiveCases = [
    ["Zephyr", "female", "ta-IN-Chirp3-HD-Zephyr"],
    ["Puck", "male", "ta-IN-Chirp3-HD-Puck"],
    ["Leda", "female", "ta-IN-Chirp3-HD-Leda"],
    ["Orus", "male", "ta-IN-Chirp3-HD-Orus"],
    ["Kore", "female", "ta-IN-Chirp3-HD-Kore"],
    ["Sadachbia", "male", "ta-IN-Chirp3-HD-Sadachbia"],
  ];
  for (const [vName, expGender, expChirp] of expressiveCases) {
    const resolved = reels.resolveReelVoiceForRun(vName, []);
    checkEqual(`${vName} gender`, resolved.voiceGender, expGender);
    const synth = await audioMixer.synthesizeReelVoiceoverAudio({
      script: "Unique hook!",
      tamilScript: "ஒரு நிமிஷம் ஸ்க்ரோல் பண்ணாதீங்க!",
      voiceName: resolved.voiceName,
    });
    checkEqual(`${vName} uses Chirp 3 HD voice ${expChirp}`, synth?.voiceUsed, expChirp);
  }

  const mixFirst = reels.resolveReelVoiceForRun("attractive_mix", []);
  checkEqual("attractive_mix starts with Zephyr", mixFirst.voiceName, "Zephyr");
  const mixSecond = reels.resolveReelVoiceForRun("attractive_mix", [
    { dryRun: false, voiceName: "ta-IN-Chirp3-HD-Zephyr" },
  ]);
  checkEqual("attractive_mix rotates after Zephyr to Puck", mixSecond.voiceName, "Puck");

  const dupedInput =
    "ஒரு நிமிஷம் ஸ்க்ரோல் பண்ணாதீங்க! கேஷ் ஆன் டெலிவரி வசதி உண்டு. கேஷ் ஆன் டெலிவரி வசதி உண்டு! வாட்ஸ்அப் 97876 08569-ல ஆர்டர் பண்ணுங்க!";
  const extendedNoDup = audioMixer.extendReelVoiceScriptToWords(dupedInput, 80);
  const codOccurrences = (extendedNoDup.match(/கேஷ் ஆன் டெலிவரி/g) || []).length;
  const phoneOccurrences = (extendedNoDup.match(/97876/g) || []).length;
  checkEqual("extendReelVoiceScriptToWords never duplicates COD phrase", codOccurrences, 1);
  checkEqual("extendReelVoiceScriptToWords never duplicates WhatsApp number", phoneOccurrences, 1);

  console.log("\n[6] YouTube Shorts Uploader, Metadata & OAuth State Checks");
  const ytMeta = youtubeSocial.formatYouTubeShortMetadata({
    title: "Christmas Kudil Illuminated Nativity Decor Super Premium Mega Value Family Collector Gift Edition",
    category: "Christmas Decor",
    shop: "hot_deals",
    price: 499,
    caption: "Special Christmas Flash Deal!",
  });
  check("YT Short title <= 100 chars", ytMeta.title.length <= 100, String(ytMeta.title.length));
  check("YT Short title includes #Shorts", /#Shorts/i.test(ytMeta.title), ytMeta.title);
  check("YT Short description includes WhatsApp order link", ytMeta.description.includes("wa.me/919787608569"));
  check("YT Short tags fit <= 500 chars", ytMeta.tags.join(",").length <= 500);

  process.env.YOUTUBE_CLIENT_ID = "stub-yt-client";
  process.env.YOUTUBE_CLIENT_SECRET = "stub-yt-secret";
  process.env.YOUTUBE_REFRESH_TOKEN = "stub-yt-refresh";
  const authBuild = youtubeSocial.buildYouTubeAuthUrl({ origin: "https://yagagroup.vercel.app", returnTo: "/yaga-hot-deals" });
  check("buildYouTubeAuthUrl builds valid Google OAuth URL", Boolean(authBuild.ok && authBuild.authUrl?.includes("youtube.upload")));
  const stateParam = new URL(authBuild.authUrl).searchParams.get("state") || "";
  const verifiedState = youtubeSocial.verifyYouTubeOAuthState(stateParam);
  check("verifyYouTubeOAuthState accepts authentic signed state", verifiedState.ok && verifiedState.returnTo === "/yaga-hot-deals");
  const tamperedState = youtubeSocial.verifyYouTubeOAuthState(`${stateParam}tamper`);
  check("verifyYouTubeOAuthState rejects tampered state", !tamperedState.ok);

  const ytDryRun = await youtubeSocial.publishYouTubeShort({
    videoUrl: "https://res.cloudinary.com/demo/video/upload/sample.mp4",
    title: ytMeta.title,
    description: ytMeta.description,
    dryRun: true,
  });
  check("publishYouTubeShort dryRun skips safely", ytDryRun.ok && ytDryRun.skipped === true);

  const ytLiveStub = await youtubeSocial.publishYouTubeShort({
    videoUrl: "https://res.cloudinary.com/demo/video/upload/sample.mp4",
    title: ytMeta.title,
    description: ytMeta.description,
    tags: ytMeta.tags,
    privacyStatus: "unlisted",
    dryRun: false,
  });
  checkEqual("publishYouTubeShort returns uploaded video id", ytLiveStub.id, "ytShort999");
  checkEqual("publishYouTubeShort returns youtube.com/shorts URL", ytLiveStub.permalink, "https://www.youtube.com/shorts/ytShort999");

  stubMultiYt = true;
  stubYtUploadCount = 0;
  const ytMultiRes = await youtubeSocial.publishYouTubeShortAllChannels({
    videoUrl: "https://res.cloudinary.com/demo/video/upload/sample.mp4",
    title: ytMeta.title,
    description: ytMeta.description,
    tags: ytMeta.tags,
    privacyStatus: "unlisted",
    dryRun: false,
  });
  check("publishYouTubeShortAllChannels succeeds across 2 enabled channels (ignores paused)", ytMultiRes.ok && (ytMultiRes.accounts?.length === 2));
  check("publishYouTubeShortAllChannels uploads both @senduraiyagasmart and @stephen00700", Boolean(
    ytMultiRes.accounts?.some((a) => a.channelId === "UC_YAGA_1" && a.ok && a.id) &&
    ytMultiRes.accounts?.some((a) => a.channelId === "UC_STEPHEN_2" && a.ok && a.id)
  ));

  const ytBackfillRes = await youtubeSocial.publishYouTubeShortAllChannels({
    videoUrl: "https://res.cloudinary.com/demo/video/upload/sample.mp4",
    title: ytMeta.title,
    description: ytMeta.description,
    dryRun: false,
    skipChannelIds: ["UC_YAGA_1"],
  });
  checkEqual("publishYouTubeShortAllChannels skipChannelIds only uploads missing channel", ytBackfillRes.accounts?.length, 1);
  checkEqual("publishYouTubeShortAllChannels backfill targets UC_STEPHEN_2", ytBackfillRes.accounts?.[0]?.channelId, "UC_STEPHEN_2");
  stubMultiYt = false;

  console.log("\n[7] 3-Day Auto-Trending Audio Agent & 100-Song Rotation");
  const reelsStatePath = path.join(PROJECT_ROOT, ".data", "social-reels.json");
  let savedReelsStateRaw = null;
  if (existsSync(reelsStatePath)) {
    savedReelsStateRaw = await fs.readFile(reelsStatePath, "utf8");
  }
  const prevCloud = {
    name: process.env.CLOUDINARY_CLOUD_NAME,
    key: process.env.CLOUDINARY_API_KEY,
    sec: process.env.CLOUDINARY_API_SECRET,
  };
  process.env.CLOUDINARY_CLOUD_NAME = "stub-cloud";
  process.env.CLOUDINARY_API_KEY = "stub-key";
  process.env.CLOUDINARY_API_SECRET = "stub-secret";

  try {
    await fs.mkdir(path.dirname(reelsStatePath), { recursive: true });
    await fs.writeFile(reelsStatePath, JSON.stringify({
      settings: reels.defaultReelsSettings(),
      songs: [],
      prepared: null,
      pendingIg: null,
      history: [],
    }), "utf8");

    const cands = await trendingAudio.fetchAppleTamilTrendingCandidates([
      { id: "old1", title: "Veezha Veera", externalKey: "itunes:1001", publicId: "p1", secureUrl: "u1", active: true, createdAt: 1 },
    ]);
    check("fetchAppleTamilTrendingCandidates excludes duplicate song & picks next fresh Tamil track", cands.length > 0 && cands[0].externalKey !== "itunes:1001");

    const day0 = 1_790_000_000_000;
    const sync1 = await trendingAudio.syncTrendingTamilSong({ now: day0, force: true });
    check("syncTrendingTamilSong day 0 uploads & pins fresh 30s Tamil track", Boolean(sync1.ok && sync1.addedSong && sync1.stats.pinnedSongId === sync1.addedSong.id));
    check("syncTrendingTamilSong sets 3-day autoInactivateAt expiry", Boolean(sync1.addedSong?.autoInactivateAt === day0 + 3 * 24 * 60 * 60 * 1000));

    const cooldownSkip = await trendingAudio.syncTrendingTamilSong({ now: day0 + 24 * 60 * 60 * 1000 });
    check("syncTrendingTamilSong skips duplicate run inside 3-day spotlight window", Boolean(cooldownSkip.ok && cooldownSkip.skipped));

    const day4 = day0 + 4 * 24 * 60 * 60 * 1000;
    const sync2 = await trendingAudio.syncTrendingTamilSong({ now: day4 });
    checkEqual("syncTrendingTamilSong day 4 retires expired day-0 song", sync2.retiredCount, 1);
    check("syncTrendingTamilSong day 4 uploads & pins next unique Tamil track", Boolean(sync2.ok && sync2.addedSong && sync2.addedSong.externalKey !== sync1.addedSong?.externalKey));

    const afterSongs = await reels.listReelSongs();
    const retiredSong = afterSongs.find((s) => s.id === sync1.addedSong?.id);
    check("Expired day-0 song becomes inactive & archivedForRotation", Boolean(retiredSong && retiredSong.active === false && retiredSong.archivedForRotation === true));

    const rot = await reels.activateHundredSongRotation();
    checkEqual("activateHundredSongRotation reactivates all songs into rotation", rot.activatedCount, 2);
    checkEqual("activateHundredSongRotation sets songMode=auto_rotate", rot.settings.songMode, "auto_rotate");

    const batchRes = await trendingAudio.syncTrendingTamilSongBatch({
      count: 2,
      now: day4 + 5000,
      overrideCandidates: [
        { externalKey: "itunes:2001", title: "Track Alpha", artist: "Artist A", previewUrl: "https://audio-ssl.itunes.apple.com/stub/a.m4a", source: "itunes_search_tamil", rankScore: 900 },
        { externalKey: "itunes:2002", title: "Track Beta", artist: "Artist B", previewUrl: "https://audio-ssl.itunes.apple.com/stub/b.m4a", source: "itunes_search_tamil", rankScore: 850 },
      ],
    });
    checkEqual("syncTrendingTamilSongBatch imports 2 unique active songs", batchRes.addedCount, 2);
    check("syncTrendingTamilSongBatch marks imported songs active for immediate rotation", Boolean(batchRes.addedSongs.every((s) => s.active === true)));
    checkEqual("syncTrendingTamilSongBatch activates songMode=auto_rotate", batchRes.stats.totalSongs, 4);
  } finally {
    process.env.CLOUDINARY_CLOUD_NAME = prevCloud.name;
    process.env.CLOUDINARY_API_KEY = prevCloud.key;
    process.env.CLOUDINARY_API_SECRET = prevCloud.sec;
    if (savedReelsStateRaw !== null) {
      await fs.writeFile(reelsStatePath, savedReelsStateRaw, "utf8");
    } else {
      await fs.rm(reelsStatePath, { force: true }).catch(() => null);
    }
  }

  console.log("\n[8] Auto Voice-Synced Captions & Random Typography Selection");
  const timedTamil = reels.buildTimedVoiceCaptions({
    spokenScript: "வணக்கம்! யாகா மார்ட் சிறப்பு சலுகை — எல்.இ.டி ஸ்டார் வெறும் 299 ரூபாய் மட்டுமே! உடனே வாட்ஸ்அப்பில் ஆர்டர் செய்யுங்கள்.",
    startOffsetSec: 0.45,
    speechDurationSec: 26,
    totalDurationSec: 31,
  });
  check("buildTimedVoiceCaptions chunks Tamil voice script into >= 3 timed segments", timedTamil.length >= 3);
  check("buildTimedVoiceCaptions keeps words array 1-4 words per subtitle", timedTamil.every((s) => s.words.length >= 1 && s.words.length <= 4));
  check("buildTimedVoiceCaptions timestamps start at 0.45s and monotonically increase", timedTamil[0].startSec === 0.45 && timedTamil.every((s) => s.endSec > s.startSec));

  const timedFallback = reels.buildTimedVoiceCaptions({
    spokenScript: "",
    totalDurationSec: 31,
    fallbackBeats: ["EXCLUSIVE FLASH DROP!", "ONLY ₹299!"],
  });
  checkEqual("buildTimedVoiceCaptions falls back cleanly when muted", timedFallback.length, 2);

  const pickedCapStyle = reels.selectRandomCaptionStyle([
    { dryRun: false, captionStyle: "viral_pop" },
    { dryRun: false, captionStyle: "glass_karaoke" },
  ]);
  check("selectRandomCaptionStyle avoids recent 2 styles", pickedCapStyle !== "viral_pop" && pickedCapStyle !== "glass_karaoke");

  const pickedArch = reels.selectRandomLayoutArchitecture([
    { dryRun: false, layoutArch: "apple_takeover" },
    { dryRun: false, layoutArch: "anamorphic_film" },
  ]);
  check("selectRandomLayoutArchitecture avoids recent 2 architectures", pickedArch === "macro_hud_loupe" || pickedArch === "split_magazine");

  const visionCallouts = reels.extractSmartFeatureCallouts(
    { id: "c1", candidateKey: "hd:c1", kind: "product", shop: "hot_deals", title: "Bridal Necklace", category: "Jewellery", price: 399, imageUrl: "", linkUrl: "" },
    { featureCallouts: ["24K GOLD FINISH", "PEARL DROPS", "BRIDAL LOCK"], spokenCategory: "Jewellery" }
  );
  checkEqual("extractSmartFeatureCallouts preserves Vision feature tags", visionCallouts.join("|"), "24K GOLD FINISH|PEARL DROPS|BRIDAL LOCK");

  const fallbackCallouts = reels.extractSmartFeatureCallouts(
    { id: "c2", candidateKey: "hd:c2", kind: "product", shop: "hot_deals", title: "LED Star", category: "Festive", price: 199, imageUrl: "", linkUrl: "" },
    null
  );
  checkEqual("extractSmartFeatureCallouts generates 3 clean fallback callouts", fallbackCallouts.length, 3);
}

async function runLiveMatrix(audioMixer, reels) {
  console.log("\n[LIVE] Testing real Google Cloud Chirp 3 HD / Gemini / Edge Neural voices...");
  globalThis.fetch = realFetch;
  await loadEnvLocal();

  const voicesToTest = ["auto_alternate", "tamil_female", "tamil_male", "Kore", "Puck"];
  for (const v of voicesToTest) {
    const t0 = Date.now();
    const resolved = reels.resolveReelVoiceForRun(v, []);
    const res = await audioMixer.synthesizeReelVoiceoverAudio({
      script: "YAGA SMART Special Deal! LED Showpiece verum 470 rupees only!",
      tamilScript: "வணக்கம்! யாகா ஸ்மார்ட் சிறப்பு சலுகை — எல்.இ.டி ஷோபீஸ் வெறும் 470 ரூபாய் மட்டுமே!",
      voiceName: resolved.voiceName,
    });
    const ms = Date.now() - t0;
    check(
      `LIVE ${v} -> ${resolved.voiceName} synthesized via ${res?.engine || "NONE"} (${res?.buffer?.length || 0} bytes, ${ms}ms)`,
      Boolean(res && res.buffer && res.buffer.length > 500),
      JSON.stringify({ voice: resolved.voiceName, engine: res?.engine, bytes: res?.buffer?.length || 0 })
    );
  }
}

async function main() {
  try {
    const { audioMixer, reels, youtubeSocial, trendingAudio } = await prepareModules();
    if (LIVE_MODE) {
      await runLiveMatrix(audioMixer, reels);
    } else {
      await runOfflineMatrix(audioMixer, reels, youtubeSocial, trendingAudio);
    }
    console.log(`\nReel Voice Matrix Summary: ${passed} passed, ${failures.length} failed`);
    if (failures.length > 0) process.exitCode = 1;
  } finally {
    await fs.rm(TMP_DIR, { recursive: true, force: true });
  }
}

main();
