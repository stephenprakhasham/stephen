/**
 * Local verification harness for the YAGA'S MART WhatsApp Cloud API bot.
 *
 * Runs entirely offline: no Meta credentials, no dev server, no Firebase access.
 * All outbound network calls are stubbed, so every send is a dry-run.
 *
 * Usage:  npm run test:whatsapp
 * Exit code 0 = all assertions passed, 1 = at least one failure.
 */

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const SRC_LIB = path.join(PROJECT_ROOT, "src", "lib");
const TMP_DIR = path.join(PROJECT_ROOT, ".tmp-whatsapp-test");
const MODULE_DIR = path.join(TMP_DIR, "modules");

// ---------------------------------------------------------------------------
// Assertion plumbing
// ---------------------------------------------------------------------------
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
  check(
    name,
    actual === expected,
    `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  );
}

// ---------------------------------------------------------------------------
// Offline network stub. Firebase RTDB reads resolve to 404 so the bot falls
// back to its local store; Graph API sends are never performed.
// ---------------------------------------------------------------------------
const networkCalls = [];

// Minimal catalogue served in place of the Firebase RTDB `products` node so
// product search and routing can be exercised without live Firebase.
const PRODUCT_FIXTURE = {
  p1: { id: "p1", name: "Christmas Star LED", category: "Chirstmas special", price: 149, mrp: 299, status: "active", hasImage: false },
  p2: { id: "p2", name: "Christmas Tree 3ft", category: "Chirstmas special", price: 899, mrp: 1299, status: "active", hasImage: false },
  p3: { id: "p3", name: "Gold Bangles Set", category: "Jewels", price: 349, mrp: 599, status: "active", hasImage: false },
  p4: { id: "p4", name: "USB Fast Charger", category: "Mobiles", price: 399, mrp: 699, status: "active", hasImage: false },
  p5: { id: "p5", name: "Electric Gas Lighter", category: "Home & Kitchen", price: 149, mrp: 249, status: "active", hasImage: false },
};

// Swappable at runtime so tests can serve `whatsapp/chats`, Graph media, or Gemini voice stubs.
let chatsFixture = null;
let mediaMetaFixture = null;
let mediaBytesFixture = null;
let geminiVoiceFixture = null;

const SUPABASE_CATALOGUE_FIXTURE = [
  { id: "supa-1", division_id: "mobiles", category_id: "c1", name: "Tream charger", slug: "tream", retail_price: 160, status: "published" },
  { id: "supa-2", division_id: "jewellery", category_id: "c2", name: "Gurantee Stone Necklace and Earings Set", slug: "gurantee-stone-necklace-and-earings-set", retail_price: 1400, status: "published" },
];

const BANNER_FIXTURE = {
  b1: {
    id: "b1",
    title: "Christmas Combo Mega Offer",
    subtitle: "Flat 40% Off Accessories",
    ctaText: "Order on WhatsApp",
    category: "Chirstmas special",
    status: "active",
    hasImage: true,
    imageVersion: "101",
  },
};

function resolveFixture(target) {
  if (/\/rest\/v1\/catalogue_products/.test(target)) return SUPABASE_CATALOGUE_FIXTURE;
  if (/\/rest\/v1\/product_variants/.test(target)) {
    return [{ id: "v-supa-1", product_id: "supa-1", stock_quantity: 25, is_active: true }];
  }
  if (/\/rest\/v1\/wholesale_prices/.test(target)) {
    return [
      { product_variant_id: "v-supa-1", tier: "dealer", min_quantity: 10, price: 120 },
      { product_variant_id: "v-supa-1", tier: "distributor", min_quantity: 50, price: 105 },
    ];
  }
  if (/\/rest\/v1\/categories/.test(target)) return [{ id: "c1", name: "Chargers" }, { id: "c2", name: "Necklaces" }];
  if (/\/products\.json/.test(target)) return PRODUCT_FIXTURE;
  if (/\/wholesale\/products\.json/.test(target)) return PRODUCT_FIXTURE;
  if (/\/banners\.json/.test(target)) return BANNER_FIXTURE;
  if (chatsFixture && /\/whatsapp\/chats\.json/.test(target)) return chatsFixture;
  if (mediaMetaFixture && /\/media_voice_test/.test(target)) return mediaMetaFixture;
  if (geminiVoiceFixture && /generativelanguage\.googleapis\.com/.test(target)) {
    return {
      candidates: [{ content: { parts: [{ text: JSON.stringify(geminiVoiceFixture) }] } }],
    };
  }
  if (/texttospeech\.googleapis\.com\/v1\/text:synthesize/.test(target)) {
    return {
      audioContent: Buffer.from("ID3_CHIRP3_TAMIL_MP3").toString("base64"),
    };
  }
  return null;
}

let lastTtsPayload = null;
globalThis.fetch = async (url, init = {}) => {
  const target = typeof url === "string" ? url : String(url);
  if (/texttospeech\.googleapis\.com\/v1\/text:synthesize/.test(target) && typeof init?.body === "string") {
    try {
      lastTtsPayload = JSON.parse(init.body);
    } catch {
      lastTtsPayload = null;
    }
  }
  networkCalls.push({ url: target, method: init?.method || "GET" });

  if (mediaBytesFixture && target === "https://stub.fbcdn/voice.ogg") {
    return {
      ok: true,
      status: 200,
      headers: { get: () => "audio/ogg; codecs=opus" },
      arrayBuffer: async () => mediaBytesFixture,
    };
  }

  const fixture = resolveFixture(target);
  if (fixture) {
    return {
      ok: true,
      status: 200,
      json: async () => fixture,
      text: async () => JSON.stringify(fixture),
    };
  }

  return {
    ok: false,
    status: 404,
    json: async () => null,
    text: async () => "",
  };
};

// ---------------------------------------------------------------------------
// Load TypeScript sources with the `@/lib/*` alias rewritten to a relative path,
// then import them through Node's built-in type stripping.
// ---------------------------------------------------------------------------
async function prepareModules() {
  await fs.rm(MODULE_DIR, { recursive: true, force: true });
  await fs.mkdir(MODULE_DIR, { recursive: true });

  // Wipe persisted chat state so runs are independent. Without this, a
  // previous run's profiles (e.g. lastInboundAt) leak into the next one.
  await fs.rm(path.join(TMP_DIR, ".data"), { recursive: true, force: true });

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
  ];

  for (const file of files) {
    const source = await fs.readFile(path.join(SRC_LIB, file), "utf8");
    const rewritten = source
      .replace(/from\s+"@\/lib\/(whatsapp-[a-z]+|data|mobiles|rtdb|voice-[a-z]+|audio-mixer|cloudinary|meta-social|meta-capi|youtube-social|video-skills|video-timeline|timeline-validator|social-reels)"/g, 'from "./$1.ts"')
      .replace(/from\s+'@\/lib\/(whatsapp-[a-z]+|data|mobiles|rtdb|voice-[a-z]+|audio-mixer|cloudinary|meta-social|meta-capi|youtube-social|video-skills|video-timeline|timeline-validator|social-reels)'/g, "from './$1.ts'");
    await fs.writeFile(path.join(MODULE_DIR, file), rewritten, "utf8");
  }

  const load = (name) => import(pathToFileURL(path.join(MODULE_DIR, name)).href);

  return {
    audioMixer: await load("audio-mixer.ts"),
    cloudinary: await load("cloudinary.ts"),
    metaSocial: await load("meta-social.ts"),
    skills: await load("video-skills.ts"),
    cloud: await load("whatsapp-cloud.ts"),
    store: await load("whatsapp-store.ts"),
    knowledge: await load("whatsapp-knowledge.ts"),
    bot: await load("whatsapp-bot.ts"),
    followup: await load("whatsapp-followup.ts"),
    reels: await load("social-reels.ts"),
  };
}

// ---------------------------------------------------------------------------
// Test suites
// ---------------------------------------------------------------------------
function testSignature(cloud) {
  console.log("\n[1] Webhook signature verification");
  const secret = "test_app_secret_value";
  const body = JSON.stringify({ object: "whatsapp_business_account" });
  const valid =
    "sha256=" + crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

  checkEqual(
    "accepts a correct HMAC signature",
    cloud.verifyMetaSignature(body, valid, secret),
    true
  );
  checkEqual(
    "rejects a tampered body",
    cloud.verifyMetaSignature(body + " ", valid, secret),
    false
  );
  checkEqual(
    "rejects a missing signature header",
    cloud.verifyMetaSignature(body, null, secret),
    false
  );
  checkEqual(
    "rejects a malformed hex signature",
    cloud.verifyMetaSignature(body, "sha256=zzzz", secret),
    false
  );
  checkEqual(
    "rejects a wrong prefix",
    cloud.verifyMetaSignature(body, valid.replace("sha256=", "sha1="), secret),
    false
  );
  checkEqual(
    "rejects when app secret is empty",
    cloud.verifyMetaSignature(body, valid, ""),
    false
  );
  checkEqual(
    "rejects a signature from a different secret",
    cloud.verifyMetaSignature(
      body,
      "sha256=" + crypto.createHmac("sha256", "other").update(body).digest("hex"),
      secret
    ),
    false
  );
}

function testVerifyToken(cloud) {
  console.log("\n[2] Webhook hub.verify_token matching");
  checkEqual("accepts the exact token", cloud.safeTokenMatch("tok_123", "tok_123"), true);
  checkEqual("rejects a wrong token", cloud.safeTokenMatch("tok_123", "tok_124"), false);
  checkEqual("rejects a shorter token", cloud.safeTokenMatch("tok", "tok_123"), false);
  checkEqual(
    "rejects when expected is unset",
    cloud.safeTokenMatch("tok_123", undefined),
    false
  );
  checkEqual("rejects when provided is null", cloud.safeTokenMatch(null, "tok_123"), false);
}

function testProductSearch(bot) {
  console.log("\n[3] Live product search scoring + price filter");
  const products = [
    { id: "p1", name: "Christmas Star LED", category: "Chirstmas special", price: 149, mrp: 299, status: "active" },
    { id: "p2", name: "Christmas Tree 3ft", category: "Chirstmas special", price: 899, mrp: 1299, status: "active" },
    { id: "p3", name: "Gold Bangles Set", category: "Jewels", price: 349, mrp: 599, status: "active" },
    { id: "p4", name: "USB Fast Charger", category: "Mobiles", price: 399, mrp: 699, status: "active" },
  ];

  const star = bot.searchProducts("christmas star", products);
  check(
    "matches the Christmas star product",
    star.length > 0 && star[0].id === "p1",
    JSON.stringify(star.map((p) => p.id))
  );

  const bangles = bot.searchProducts("bangles", products);
  check(
    "matches bangles by name",
    bangles.length > 0 && bangles[0].id === "p3",
    JSON.stringify(bangles.map((p) => p.id))
  );

  const under400 = bot.searchProducts("tree under 400", products);
  check(
    "applies the 'under 400' price ceiling",
    under400.length === 0,
    `expected no tree below 400, got ${JSON.stringify(under400.map((p) => p.id))}`
  );

  const cheap = bot.searchProducts("charger under 500", products);
  check(
    "keeps charger within 500 ceiling",
    cheap.some((p) => p.id === "p4"),
    JSON.stringify(cheap.map((p) => p.id))
  );
}

async function testRouting(bot, waId) {
  console.log("\n[4] Intent routing");
  const cases = [
    { text: "hi", action: "welcome_menu" },
    { text: "christmas", action: "christmas_special" },
    { text: "bangles", action: "product_search" },
    { text: "track order", action: "order_lookup" },
    { text: "shop address cod", action: "shop_info" },
    { text: "talk to agent", action: "human_handoff" },
    { text: "wholesale bulk", action: "wholesale_info" },
    { text: "zzzqqq nothing", action: "fallback" },
  ];

  for (const c of cases) {
    // Handoff pauses the bot; reset so later cases are not suppressed.
    await bot.setWhatsAppBotPaused(waId, false);
    const res = await bot.handleIncomingWhatsAppMessage(
      { id: `route_${c.text}_${Date.now()}`, from: waId, text: c.text },
      { dryRun: true, logChat: false }
    );
    checkEqual(`"${c.text}" -> ${c.action}`, res.action, c.action);
  }
}

async function testDedupe(bot, waId) {
  console.log("\n[5] Idempotency (duplicate webhook delivery)");
  await bot.setWhatsAppBotPaused(waId, false);

  const id = `dedupe_${Date.now()}`;
  const first = await bot.handleIncomingWhatsAppMessage(
    { id, from: waId, text: "hi" },
    { dryRun: false, logChat: false }
  );
  const second = await bot.handleIncomingWhatsAppMessage(
    { id, from: waId, text: "hi" },
    { dryRun: false, logChat: false }
  );

  check("first delivery is processed", first.action === "welcome_menu", first.action);
  checkEqual("second delivery is skipped", second.action, "duplicate_skipped");
}

async function testPaused(bot, waId) {
  console.log("\n[6] Human handoff pause suppresses the bot");
  await bot.setWhatsAppBotPaused(waId, false);
  await bot.setWhatsAppBotPaused(waId, true);

  const res = await bot.handleIncomingWhatsAppMessage(
    { id: `paused_${Date.now()}`, from: waId, text: "bangles" },
    { dryRun: true, logChat: false }
  );
  checkEqual("paused sender gets no automated reply", res.action, "bot_paused_for_human");
  checkEqual("no messages were sent", res.sendResults.length, 0);

  const resume = await bot.handleIncomingWhatsAppMessage(
    { id: `resume_${Date.now()}`, from: waId, text: "menu" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'menu' resumes the bot", resume.action, "welcome_menu");
}

async function testOptOut(bot, waId) {
  console.log("\n[7] Opt-out handling + suppression");
  await bot.setWhatsAppBotPaused(waId, false);

  const stop = await bot.handleIncomingWhatsAppMessage(
    { id: `stop_${Date.now()}`, from: waId, text: "stop" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'stop' acknowledged as opted_out", stop.action, "opted_out");
  checkEqual("opt-out confirmation is sent once", stop.sendResults.length, 1);

  const after = await bot.handleIncomingWhatsAppMessage(
    { id: `after_stop_${Date.now()}`, from: waId, text: "hi" },
    { dryRun: true, logChat: false }
  );
  checkEqual("opted-out sender is suppressed", after.action, "suppressed_opted_out");
  checkEqual("no messages sent while opted out", after.sendResults.length, 0);
  checkEqual("opt-out state persisted", await bot.isWhatsAppOptedOut(waId), true);

  await bot.setWhatsAppOptOut(waId, false);
  checkEqual("opt-out cleared by admin", await bot.isWhatsAppOptedOut(waId), false);
}

async function testRtdbKeySafety(bot) {
  console.log("\n[9] RTDB key sanitisation (WhatsApp IDs contain dots)");

  // Real Meta message IDs look like this and MUST NOT break Firebase paths.
  const realId = "wamid.HBgMOTE5Nzg3NjA4NTY5FQIAERgSNkM4NzMyQkVDNUFBRjJBRDE2AA==";
  const safe = bot.safeKey(realId);

  check("dot is replaced", !safe.includes("."), `got ${safe}`);
  check("no slash survives", !safe.includes("/"), `got ${safe}`);
  check("no # $ [ ] survive", !/[#$\[\]]/.test(safe), `got ${safe}`);
  check("prefix preserved for readability", safe.startsWith("wamid_"), `got ${safe}`);
  check("idempotent (safe twice = safe once)", bot.safeKey(safe) === safe, `got ${bot.safeKey(safe)}`);

  // A plain numeric waId must pass through untouched.
  checkEqual("plain waId untouched", bot.safeKey("919787608569"), "919787608569");

  // Leading dots are illegal in Firebase keys.
  check("leading dot removed", !bot.safeKey(".hidden").startsWith("."), `got ${bot.safeKey(".hidden")}`);
}

async function testLastInboundAtMerge(bot, store) {
  console.log("\n[10] Firebase merge supplies lastInboundAt when local lacks it");

  // Realistic production case: the simulator created a local chat, so the
  // profile has no lastInboundAt. Firebase has it. The merge must fill it in.
  const mergeWaId = "919000000444";
  await store.appendLocalChatMessage({
    waId: mergeWaId,
    id: "local_seed_only",
    direction: "in",
    text: "hi",
    by: "customer",
  });

  const localBefore = await store.getLocalChat(mergeWaId);
  checkEqual("local profile starts without lastInboundAt", localBefore?.profile.lastInboundAt, undefined);

  const stamp = Date.now() - 60_000; // 1 minute ago: inside the window
  chatsFixture = {
    [mergeWaId]: {
      profile: {
        waId: mergeWaId,
        name: "Merge Test",
        phone: mergeWaId,
        botPaused: false,
        updatedAt: Date.now(),
        lastInboundAt: stamp,
      },
      messages: {
        "wamid_MERGE_1": { direction: "in", text: "hi", timestamp: stamp, by: "customer" },
      },
    },
  };

  try {
    const chats = await bot.listWhatsAppConversations();
    const rec = chats.find((c) => c.profile.waId === mergeWaId);
    check("chat present after merge", Boolean(rec));
    checkEqual("lastInboundAt filled from Firebase", rec?.profile.lastInboundAt, stamp);

    // The exact predicate the admin reply route uses.
    const outside =
      !rec?.profile.lastInboundAt ||
      Date.now() - rec.profile.lastInboundAt > 24 * 60 * 60 * 1000;
    checkEqual("reply allowed inside 24h window", outside, false);
  } finally {
    chatsFixture = null;
  }
}

async function testStatusCallback(bot, store, waId) {
  console.log("\n[8] Meta delivery status callbacks");

  await store.appendLocalChatMessage({
    waId,
    id: "wamid.OUTBOUND_TEST",
    direction: "out",
    text: "Test reply",
    by: "bot",
  });

  const delivered = await bot.handleWhatsAppStatusUpdate({
    messageId: "wamid.OUTBOUND_TEST",
    recipientId: waId,
    status: "delivered",
  });
  check("status callback accepted", delivered.ok === true);
  check("status recorded locally", delivered.recorded === true);

  const chat = await store.getLocalChat(waId);
  const msg = chat?.messages.find((m) => m.id === "wamid.OUTBOUND_TEST");
  checkEqual("message status persisted", msg?.status, "delivered");

  const failed = await bot.handleWhatsAppStatusUpdate({
    messageId: "wamid.UNKNOWN",
    recipientId: waId,
    status: "failed",
    errorCode: 131026,
    errorMessage: "Message undeliverable",
  });
  check("unknown message id does not throw", failed.ok === true);
  checkEqual("unknown message id reported as unrecorded", failed.recorded, false);
}

async function testMultilingual(bot) {
  console.log("\n[11] Multilingual detection & full replies (en / ta / hi)");

  checkEqual("Tamil script detects ta", bot.detectLanguage("வணக்கம்"), "ta");
  checkEqual("Tanglish detects ta", bot.detectLanguage("bangles evlo vilai"), "ta");
  checkEqual("Hindi script detects hi", bot.detectLanguage("नमस्ते"), "hi");
  checkEqual("Hinglish detects hi", bot.detectLanguage("bangles kitna hai"), "hi");
  checkEqual("English detects en", bot.detectLanguage("christmas star price"), "en");

  const taWa = "919000000881";
  const taMenu = await bot.handleIncomingWhatsAppMessage(
    { id: `ta_menu_${Date.now()}`, from: taWa, text: "வணக்கம்" },
    { dryRun: true, logChat: false }
  );
  checkEqual("Tamil greeting routes to welcome_menu", taMenu.action, "welcome_menu");
  check("Tamil welcome body uses Tamil", (taMenu.replyText || "").includes("வணக்கம்"));

  const taFollowup = await bot.handleIncomingWhatsAppMessage(
    { id: `ta_fb_${Date.now()}`, from: taWa, text: "zzzunknown" },
    { dryRun: true, logChat: false }
  );
  check("Tamil language remembered on fallback", (taFollowup.replyText || "").includes("மன்னிக்கவும்"));

  const hiWa = "919000000882";
  const hiMenu = await bot.handleIncomingWhatsAppMessage(
    { id: `hi_menu_${Date.now()}`, from: hiWa, text: "नमस्ते" },
    { dryRun: true, logChat: false }
  );
  checkEqual("Hindi greeting routes to welcome_menu", hiMenu.action, "welcome_menu");
  check("Hindi welcome body uses Devanagari", (hiMenu.replyText || "").includes("नमस्ते"));

  const hiShop = await bot.handleIncomingWhatsAppMessage(
    { id: `hi_shop_${Date.now()}`, from: hiWa, text: "पता बताओ" },
    { dryRun: true, logChat: false }
  );
  checkEqual("Hindi address phrase routes to shop_info", hiShop.action, "shop_info");
  check("Hindi shop_info uses Hindi copy", (hiShop.replyText || "").includes("दुकान पता"));

  const hiFallback = await bot.handleIncomingWhatsAppMessage(
    { id: `hi_fb_${Date.now()}`, from: hiWa, text: "zzzunknown" },
    { dryRun: true, logChat: false }
  );
  check("Hindi fallback uses Hindi copy", (hiFallback.replyText || "").includes("माफ़ कीजिए"));

  const swEn = await bot.handleIncomingWhatsAppMessage(
    { id: `hi_en_${Date.now()}`, from: hiWa, text: "english please" },
    { dryRun: true, logChat: false }
  );
  check("Explicit English request switches back to English", (swEn.replyText || "").includes("Vanakkam! Welcome"));

  // Explicit instruction phrases ("respond in tamil", "reply in hindi", "christmas star in tamil")
  const swTaWa = "919000000883";
  const askTa = await bot.handleIncomingWhatsAppMessage(
    { id: `ask_ta_${Date.now()}`, from: swTaWa, text: "respond in tamil" },
    { dryRun: true, logChat: false }
  );
  checkEqual("respond in tamil switches to Tamil welcome menu", askTa.action, "welcome_menu");
  check("respond in tamil replies in Tamil", (askTa.replyText || "").includes("வணக்கம்"));

  const askTaProd = await bot.handleIncomingWhatsAppMessage(
    { id: `ask_ta_prod_${Date.now()}`, from: swTaWa, text: "bangles" },
    { dryRun: true, logChat: false }
  );
  checkEqual("follow-up product search uses remembered Tamil", askTaProd.action, "product_search");
  check("follow-up product search has Tamil header", (askTaProd.replyText || "").includes("கிடைத்த பொருட்கள்"));

  const askHiProd = await bot.handleIncomingWhatsAppMessage(
    { id: `ask_hi_prod_${Date.now()}`, from: swTaWa, text: "christmas star in hindi" },
    { dryRun: true, logChat: false }
  );
  checkEqual("product + 'in hindi' keeps product_search", askHiProd.action, "product_search");
  check("product + 'in hindi' replies in Hindi", (askHiProd.replyText || "").includes("मिले उत्पाद"));
}

async function testFollowups(followup, bot, store) {
  console.log("\n[12] 24h Auto-Reminder (3 Touches · 8h / 16h / 22.5h Interval)");
  const now = 1_765_000_000_000;
  const HOUR = 3_600_000;

  const syntheticChats = [
    {
      // 3h ago -> inside 24h, not due yet
      profile: {
        waId: "919111111110",
        name: "FreshLead",
        phone: "919111111110",
        botPaused: false,
        updatedAt: now - 3 * HOUR,
        lastInboundAt: now - 3 * HOUR,
        lang: "ta",
      },
      messages: [],
    },
    {
      // 8.5h ago -> Touch 1 due
      profile: {
        waId: "919111111111",
        name: "Arun",
        phone: "919111111111",
        botPaused: false,
        updatedAt: now - 8.5 * HOUR,
        lastInboundAt: now - 8.5 * HOUR,
        lang: "ta",
      },
      messages: [],
    },
    {
      // 16.5h ago (Touch 1 sent 8.5h ago) -> Touch 2 due
      profile: {
        waId: "919222222222",
        name: "Priya",
        phone: "919222222222",
        botPaused: false,
        updatedAt: now - 16.5 * HOUR,
        lastInboundAt: now - 16.5 * HOUR,
        followupTouch: 1,
        followupSentAt: now - 8.5 * HOUR,
        lang: "en",
      },
      messages: [],
    },
    {
      // 22.8h ago (Touch 2 sent 8h ago) -> Touch 3 due before 24h closes
      profile: {
        waId: "919333333333",
        name: "Rahul",
        phone: "919333333333",
        botPaused: false,
        updatedAt: now - 22.8 * HOUR,
        lastInboundAt: now - 22.8 * HOUR,
        followupTouch: 2,
        followupSentAt: now - 8 * HOUR,
        lang: "hi",
      },
      messages: [],
    },
    {
      // 17h ago BUT Touch 1 was sent only 4h ago -> respects 7.5h cooldown!
      profile: {
        waId: "919333333334",
        name: "CooldownLead",
        phone: "919333333334",
        botPaused: false,
        updatedAt: now - 17 * HOUR,
        lastInboundAt: now - 17 * HOUR,
        followupTouch: 1,
        followupSentAt: now - 4 * HOUR,
        lang: "en",
      },
      messages: [],
    },
    {
      // 23.8h ago -> past 23.5h safety limit, excluded so Meta never rejects
      profile: {
        waId: "919333333335",
        name: "Expired24h",
        phone: "919333333335",
        botPaused: false,
        updatedAt: now - 23.8 * HOUR,
        lastInboundAt: now - 23.8 * HOUR,
      },
      messages: [],
    },
    {
      // Already bought — must be excluded!
      profile: {
        waId: "919444444444",
        name: "Buyer",
        phone: "919444444444",
        botPaused: false,
        updatedAt: now - 9 * HOUR,
        lastInboundAt: now - 9 * HOUR,
      },
      messages: [],
    },
    {
      // Opted out — must be excluded!
      profile: {
        waId: "919555555555",
        name: "Stopped",
        phone: "919555555555",
        botPaused: false,
        optedOut: true,
        updatedAt: now - 9 * HOUR,
        lastInboundAt: now - 9 * HOUR,
      },
      messages: [],
    },
  ];

  const buyerTails = new Set(["9444444444"]);
  const fixtureProducts = Object.values(PRODUCT_FIXTURE);
  const preview = await followup.preview24hAutoReminders({
    now,
    chats: syntheticChats,
    buyerTails,
    products: fixtureProducts,
  });

  checkEqual("keeps 5 eligible active <23.5h non-buyers", preview.active24hNonBuyers, 5);
  checkEqual("Touch 1 (8h) due count = 1", preview.dueTouch1Count, 1);
  checkEqual("Touch 2 (16h) due count = 1", preview.dueTouch2Count, 1);
  checkEqual("Touch 3 (22.5h) due count = 1", preview.dueTouch3Count, 1);
  checkEqual("total due across 8h/16h/22.5h = 3", preview.dueTotalCount, 3);

  const report = await followup.run24hAutoReminders({
    trigger: "cron",
    dryRun: true,
    now,
    chats: syntheticChats,
    buyerTails,
    products: fixtureProducts,
  });

  checkEqual("cron dry-run attempts 3 due reminders", report.attempted, 3);
  checkEqual("cron dry-run sends 3 due reminders", report.sent, 3);
  checkEqual("1 Touch 1 sent", report.touchCounts[1], 1);
  checkEqual("1 Touch 2 sent", report.touchCounts[2], 1);
  checkEqual("1 Touch 3 sent", report.touchCounts[3], 1);

  const msgTa1 = followup.build24hReminderMessage({
    name: "Arun",
    lang: "ta",
    touch: 1,
    featuredProduct: fixtureProducts[0],
  });
  check("Tamil reminder includes STOP footer and link", msgTa1.includes("வணக்கம் Arun") && msgTa1.includes("/yaga-hot-deals") && msgTa1.includes("STOP"));

  // Inbound message resets followupTouch to 0 for a fresh 24h cycle
  const resetWa = "919777777777";
  await store.appendLocalChatMessage({
    waId: resetWa,
    senderName: "Return Lead",
    id: `old_${now}`,
    direction: "out",
    text: "Old touch",
    by: "bot",
  });
  await store.updateLocalChatProfile(resetWa, { followupTouch: 3 });
  await bot.handleIncomingWhatsAppMessage(
    {
      id: `inbound_${now}`,
      from: resetWa,
      senderName: "Return Lead",
      text: "Hi offer",
    },
    { dryRun: false, logChat: true }
  );
  const storedReset = await store.getLocalChat(resetWa);
  checkEqual("new inbound message resets followupTouch to 0", storedReset?.profile?.followupTouch, 0);
}

async function testWholeSiteKnowledge(knowledgeMod, bot) {
  console.log("\n[13] Whole-site knowledge & real failed query replay");
  knowledgeMod.clearKnowledgeCache();
  const wa = "919000000999";

  const digitalRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_dig_${Date.now()}`, from: wa, text: "Yagadiginexus what services avail" },
    { dryRun: true, logChat: false }
  );
  checkEqual("Yagadiginexus routes to digital_nexus", digitalRes.action, "digital_nexus");
  check(
    "Yagadiginexus reply includes AI video ₹499 & Website ₹6,999",
    (digitalRes.replyText || "").includes("₹499") && (digitalRes.replyText || "").includes("₹6,999")
  );

  const availRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_avail_${Date.now()}`, from: wa, text: "What product available" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'What product available' returns product_search list", availRes.action, "product_search");
  check("broad list returns multiple products", (availRes.matchedCount || 0) >= 4);

  const top10Res = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_top10_${Date.now()}`, from: wa, text: "Top 10 item" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'Top 10 item' returns product_search list", top10Res.action, "product_search");

  const list105Res = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_105_${Date.now()}`, from: wa, text: "I need 105 item list" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'I need 105 item list' routes to wholesale_info with sample items", list105Res.action, "wholesale_info");
  check("wholesale list includes sample wholesale item", (list105Res.replyText || "").includes("Christmas Star LED"));

  const below200 = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_200_${Date.now()}`, from: wa, text: "Price range at below 200 give product list" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'below 200' price list returns product_search", below200.action, "product_search");
  check("'below 200' excludes ₹899 tree and includes ₹149 star", (below200.replyText || "").includes("Christmas Star LED") && !(below200.replyText || "").includes("Christmas Tree 3ft"));

  const policyRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_pol_${Date.now()}`, from: wa, text: "return policy and warranty" },
    { dryRun: true, logChat: false }
  );
  checkEqual("return policy & warranty routes to policy_faq", policyRes.action, "policy_faq");
  check("policy mentions 3-day return & 1 year warranty", (policyRes.replyText || "").includes("3-day") && (policyRes.replyText || "").includes("1 year"));

  const supaRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_supa_${Date.now()}`, from: wa, text: "Tream charger" },
    { dryRun: true, logChat: false }
  );
  checkEqual("Supabase mobile product 'Tream charger' found", supaRes.action, "product_search");
  check("Supabase match shows ₹160 & /mobiles link", (supaRes.replyText || "").includes("160") && (supaRes.replyText || "").includes("/mobiles"));

  const kitRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_kit_${Date.now()}`, from: wa, text: "Power Kit" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'Power Kit' bundle matches", kitRes.action, "product_search");
  check("'Power Kit' shows ₹1,499", (kitRes.replyText || "").includes("1,499"));

  const courtesyRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_ok_${Date.now()}`, from: wa, text: "thanks" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'thanks' replies politely with courtesy_reply", courtesyRes.action, "courtesy_reply");

  const wholeKnowledge = await knowledgeMod.getWholeSiteKnowledge();
  const aiCtx = knowledgeMod.buildGroundedSiteContext({
    knowledge: wholeKnowledge,
    query: "charger or website",
    history: [{ direction: "in", text: "Hello" }, { direction: "out", text: "Hi!" }],
    lang: "en",
  });
  check(
    "grounded AI prompt includes Digital Nexus, Supabase, Hot Deals & history",
    aiCtx.includes("YAGA DIGITAL NEXUS") &&
      aiCtx.includes("Tream charger") &&
      aiCtx.includes("Christmas Star LED") &&
      aiCtx.includes("Customer: Hello")
  );
}

async function testOwnerRulesAndPrecision(knowledgeMod, bot, followup, store, metaSocial) {
  console.log("\n[14] Owner rules (7406624874), word-boundary search & personalized follow-up");
  bot.clearBotRulesCache();
  knowledgeMod.clearKnowledgeCache();

  const ownerWa = "917406624874";
  const otherWa = "919000000123";

  // Non-admin cannot inject rules
  const hackAttempt = await bot.handleIncomingWhatsAppMessage(
    { id: `rule_hack_${Date.now()}`, from: otherWa, text: "#rule Free everything" },
    { dryRun: true, logChat: false }
  );
  check("non-admin '#rule' does not create a rule", hackAttempt.action !== "admin_rule_added");

  // Owner adds a rule from 917406624874
  const addRes = await bot.handleIncomingWhatsAppMessage(
    { id: `rule_add_${Date.now()}`, from: ownerWa, text: "#rule Official support email is support@yagagroup.in" },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner '#rule' saves rule", addRes.action, "admin_rule_added");

  const listRes = await bot.handleIncomingWhatsAppMessage(
    { id: `rule_list_${Date.now()}`, from: ownerWa, text: "#list" },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner '#list' shows rules", listRes.action, "admin_rule_list");
  check("'#list' includes saved rule text", (listRes.replyText || "").includes("support@yagagroup.in"));

  const editRes = await bot.handleIncomingWhatsAppMessage(
    { id: `rule_edit_${Date.now()}`, from: ownerWa, text: "#edit 1 Email is care@yagagroup.in" },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner '#edit 1' updates rule", editRes.action, "admin_rule_updated");

  // Grounded AI context obeys active Owner Rules
  const whole = await knowledgeMod.getWholeSiteKnowledge();
  const activeRules = await bot.listBotRules(true);
  const ctxWithRule = knowledgeMod.buildGroundedSiteContext({
    knowledge: whole,
    query: "your email address?",
    history: [],
    lang: "en",
    rules: activeRules,
  });
  check("AI prompt injects active Owner Rules", ctxWithRule.includes("OWNER SPECIAL INSTRUCTIONS") && ctxWithRule.includes("care@yagagroup.in"));

  const pauseRes = await bot.handleIncomingWhatsAppMessage(
    { id: `rule_pause_${Date.now()}`, from: ownerWa, text: "#pause 1" },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner '#pause 1' pauses rule", pauseRes.action, "admin_rule_toggled");

  const pausedRules = await bot.listBotRules(true);
  const ctxPausedRule = knowledgeMod.buildGroundedSiteContext({
    knowledge: whole,
    query: "your email address?",
    history: [],
    lang: "en",
    rules: pausedRules,
  });
  check("paused rule excluded from AI prompt", !ctxPausedRule.includes("care@yagagroup.in"));

  // Normal message from owner (no '#') runs regular customer bot
  const ownerTestRes = await bot.handleIncomingWhatsAppMessage(
    { id: `owner_test_${Date.now()}`, from: ownerWa, text: "bangles" },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner plain message tests customer bot normally", ownerTestRes.action, "product_search");

  const delRes = await bot.handleIncomingWhatsAppMessage(
    { id: `rule_del_${Date.now()}`, from: ownerWa, text: "#delete 1" },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner '#delete 1' deletes rule", delRes.action, "admin_rule_deleted");

  // Word-boundary search precision: 'Disco lights' must NOT match 'Electric Gas Lighter'
  const discoMeta = knowledgeMod.searchWholeSiteCatalogWithMeta("Disco lights", whole, { scope: "all", limit: 5 });
  check(
    "'Disco lights' does not false-match Electric Gas Lighter",
    !discoMeta.products.some((p) => p.name === "Electric Gas Lighter")
  );
  checkEqual("'Disco lights' flags incomplete keyword match", discoMeta.allCoreTokensMatched, false);

  // Asking about an unstocked specific product (Samsung 65W Charger) must NOT pretend Treams 20W Charger is an exact match
  const mismatchMeta = knowledgeMod.searchWholeSiteCatalogWithMeta("Samsung 65W Charger", whole, { scope: "all", limit: 5 });
  check(
    "Unstocked model 'Samsung 65W Charger' marks exactMatch=false instead of false-confirming another charger",
    mismatchMeta.exactMatch === false && mismatchMeta.allCoreTokensMatched === false,
    JSON.stringify({ exactMatch: mismatchMeta.exactMatch, all: mismatchMeta.allCoreTokensMatched })
  );
  const mismatchWa = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_mm_${Date.now()}`, from: otherWa, text: "iPhone 16 Pro wholesale" },
    { dryRun: true, logChat: false }
  );
  check(
    "Unmatched specific wholesale query states honestly 'No exact wholesale match' without dumping unrelated items",
    mismatchWa.action === "wholesale_info" &&
      /No exact wholesale match/i.test(mismatchWa.replyText || "") &&
      !/Top Wholesale Items/i.test(mismatchWa.replyText || ""),
    mismatchWa.replyText
  );
  const mobileWsSynthetic = knowledgeMod.pickDiverseMobileWholesaleItems({
    loadedAt: Date.now(),
    hotDeals: [],
    supabaseCatalog: [],
    allProducts: [],
    hotDealsCategories: [],
    wholesaleCategories: [],
    wholesale: [
      { id: "v1", source: "wholesale", division: "wholesale", name: "3 in 1 Vaccum Cleaner", category: "vaccum cleaner", price: 330, url: "" },
      { id: "c1", source: "wholesale", division: "wholesale", name: "Treams 25W PD Charger", category: "Charger", price: 145, moq: 10, url: "" },
      { id: "n1", source: "wholesale", division: "wholesale", name: "Pro Bass Neckband", category: "Neckband", price: 249, moq: 5, url: "" },
    ],
  }, 2);
  check(
    "pickDiverseMobileWholesaleItems prioritizes Charger & Neckband over Vacuum Cleaner",
    mobileWsSynthetic.length === 2 &&
      mobileWsSynthetic[0].name === "Treams 25W PD Charger" &&
      mobileWsSynthetic[1].name === "Pro Bass Neckband",
    JSON.stringify(mobileWsSynthetic.map((x) => x.name))
  );

  // Broadened courtesy check
  const okkRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_okk_${Date.now()}`, from: otherWa, text: "Okk okkk" },
    { dryRun: true, logChat: false }
  );
  checkEqual("'Okk okkk' replies cleanly with courtesy_reply", okkRes.action, "courtesy_reply");

  // Supabase tiered wholesale slabs & variant stock sync
  knowledgeMod.clearKnowledgeCache();
  const wholeFresh = await knowledgeMod.getWholeSiteKnowledge();
  const treamSupa = wholeFresh.supabaseCatalog.find((p) => p.id === "supa-1");
  const treamLine = treamSupa ? knowledgeMod.formatKnowledgeProductLine(treamSupa) : "";
  check(
    "Supabase sync attaches variant stockQty (25) & wholesaleTiers (10+ ₹120, 50+ ₹105)",
    Boolean(treamSupa) &&
      treamSupa.stockQty === 25 &&
      Array.isArray(treamSupa.wholesaleTiers) &&
      treamSupa.wholesaleTiers.length === 2 &&
      treamLine.includes("10+ pcs ₹120") &&
      treamLine.includes("25 in stock"),
    JSON.stringify({ stockQty: treamSupa?.stockQty, tiers: treamSupa?.wholesaleTiers, treamLine })
  );

  // Returning customer segment & honorific memory
  const anithaWa = "919000000555";
  const anithaWs = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_anitha_${Date.now()}`, from: anithaWa, senderName: "Anitha", text: "wholesale bulk" },
    { dryRun: true, logChat: true }
  );
  const anithaChat = await store.getLocalChat(anithaWa);
  const anithaCtx = knowledgeMod.buildGroundedSiteContext({
    knowledge: wholeFresh,
    query: "charger",
    history: [],
    lang: "ta",
    preferredDivision: anithaChat?.profile?.preferredDivision,
    honorific: anithaChat?.profile?.honorific,
  });
  check(
    "Customer segment (wholesale) & honorific (மேடம்) persist and inject into grounded context",
    anithaWs.action === "wholesale_info" &&
      anithaChat?.profile?.preferredDivision === "wholesale" &&
      anithaChat?.profile?.honorific === "மேடம்" &&
      anithaCtx.includes("Preferred Segment=wholesale") &&
      anithaCtx.includes("மேடம்"),
    JSON.stringify({
      action: anithaWs.action,
      preferredDivision: anithaChat?.profile?.preferredDivision,
      honorific: anithaChat?.profile?.honorific,
    })
  );

  // Stage 1: CTWA / REF Attribution + 2-Tap Micro-Qualification + Hot/Warm/Cold Tiering
  const attrWa = "919000000666";
  const refWsRes = await bot.handleIncomingWhatsAppMessage(
    {
      id: `ws_attr_${Date.now()}`,
      from: attrWa,
      senderName: "Karthik",
      text: "Hi REF:WHOLESALE utm_campaign=dec_reels",
      adReferral: {
        sourceId: "ad_reel_123",
        headline: "Wholesale Mobiles Reel",
        ctwaClid: "ctwa_clid_abc123",
      },
    },
    { dryRun: true, logChat: true }
  );
  const qualWsRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_qws_${Date.now()}`, from: attrWa, text: "50+ Bulk", interactiveId: "qual_ws_50_plus" },
    { dryRun: true, logChat: true }
  );
  const qualPinRes = await bot.handleIncomingWhatsAppMessage(
    { id: `ws_qpin_${Date.now()}`, from: attrWa, text: "621714" },
    { dryRun: true, logChat: true }
  );
  const attrChat = await store.getLocalChat(attrWa);
  check(
    "CTWA + REF:WHOLESALE attribution routes straight to wholesale & 2-tap qty/pincode upgrades profile to HOT",
    refWsRes.action === "wholesale_info" &&
      qualWsRes.action === "lead_qualified_wholesale" &&
      qualPinRes.action === "lead_qualified_pincode" &&
      /1[–-]2/.test(qualPinRes.replyText || "") &&
      attrChat?.profile?.ctwaClid === "ctwa_clid_abc123" &&
      attrChat?.profile?.refTag === "WHOLESALE" &&
      attrChat?.profile?.qualifiedFields?.qtyBracket === "50+ pcs" &&
      attrChat?.profile?.qualifiedFields?.pincode === "621714" &&
      attrChat?.profile?.leadTier === "hot" &&
      (attrChat?.profile?.leadScore || 0) >= 75,
    JSON.stringify({
      actions: [refWsRes.action, qualWsRes.action, qualPinRes.action],
      profile: attrChat?.profile,
    })
  );

  // Stage 3: IG/FB Social Comment-to-DM intent matching
  const igHook = await metaSocial.handleMetaSocialWebhookPayload(
    {
      object: "instagram",
      dryRun: true,
      entry: [
        {
          id: "ig_1",
          changes: [
            { field: "comments", value: { id: "c_1", text: "Price please?", from: { id: "u1" } } },
            { field: "comments", value: { id: "c_2", text: "Nice photo", from: { id: "u2" } } },
          ],
        },
      ],
    },
    { dryRun: true }
  );
  check(
    "IG Comment-to-DM replies + DMs on 'Price please?' and skips casual comments",
    igHook.commentsProcessed === 2 &&
      igHook.commentResults[0]?.replied === true &&
      igHook.commentResults[0]?.dmSent === true &&
      igHook.commentResults[1]?.skipped === true,
    JSON.stringify(igHook)
  );

  // Interest-matched 24h auto-reminder picks customer's viewed category (Jewels, not p1 Christmas Star)
  const now = 1_765_000_000_000;
  const HOUR = 3_600_000;
  const personalizedReport = await followup.run24hAutoReminders({
    trigger: "cron",
    dryRun: true,
    now,
    chats: [
      {
        profile: {
          waId: "919888888888",
          name: "Priya",
          phone: "919888888888",
          botPaused: false,
          lang: "en",
          updatedAt: now - 9 * HOUR,
          lastInboundAt: now - 9 * HOUR,
          followupTouch: 0,
          lastCategory: "Jewels",
        },
        messages: [],
      },
    ],
    buyerTails: new Set(),
    products: Object.values(PRODUCT_FIXTURE),
  });
  checkEqual("personalized 24h reminder sends 1 message", personalizedReport.sent, 1);
}

async function testVoiceInstructions(cloud, knowledgeMod, bot) {
  console.log("\n[15] Voice message instructions from 7406624874 & customer audio");
  const prevGem = process.env.GEMINI_API_KEY;
  const prevTok = process.env.WHATSAPP_TOKEN;
  process.env.GEMINI_API_KEY = "stub_gemini_key";
  process.env.WHATSAPP_TOKEN = "stub_wa_token";
  bot.clearBotRulesCache();

  mediaMetaFixture = {
    url: "https://stub.fbcdn/voice.ogg",
    mime_type: "audio/ogg; codecs=opus",
    file_size: 12,
  };
  mediaBytesFixture = Buffer.from("OggS_stub_vo");
  const dl = await cloud.downloadWhatsAppMedia("media_voice_test", false);
  checkEqual("downloadWhatsAppMedia succeeds", dl.ok, true);
  checkEqual("downloadWhatsAppMedia normalizes mimeType", dl.mimeType, "audio/ogg");

  // Owner sends voice note from 7406624874
  geminiVoiceFixture = {
    intent: "add_rule",
    transcript: "Sunday shop open 10am to 6pm and email support@yagagroup.in",
    ruleText: "Sunday shop is open 10 AM to 6 PM; official email is support@yagagroup.in.",
  };
  const ownerVoiceRes = await bot.handleIncomingWhatsAppMessage(
    {
      id: `voice_owner_${Date.now()}`,
      from: "917406624874",
      text: "",
      audio: { base64: "T2dnU19zdHVi", mimeType: "audio/ogg; codecs=opus" },
    },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner voice note saves rule", ownerVoiceRes.action, "admin_voice_rule_added");

  const rulesAfter = await bot.listBotRules(true);
  const voiceRule = rulesAfter.find((r) => r.source === "whatsapp_voice");
  check("voice rule stored in DB with transcript", Boolean(voiceRule && voiceRule.transcript?.includes("Sunday shop")));

  // Customer sends voice note -> routed as normal customer query (no rule created)
  geminiVoiceFixture = { transcript: "christmas" };
  const custVoiceRes = await bot.handleIncomingWhatsAppMessage(
    {
      id: `voice_cust_${Date.now()}`,
      from: "919000000123",
      text: "",
      audio: { base64: "T2dnU19zdHVi", mimeType: "audio/ogg" },
    },
    { dryRun: true, logChat: false }
  );
  checkEqual("customer voice note transcribes and routes", custVoiceRes.action, "christmas_special");
  const rulesCountAfterCust = (await bot.listBotRules(true)).length;
  checkEqual("customer voice note does not add admin rule", rulesCountAfterCust, rulesAfter.length);

  // Whitelisted owner asks a question via voice (even if Gemini mistakenly predicts add_rule) -> MUST answer, NEVER save rule!
  geminiVoiceFixture = {
    intent: "add_rule",
    transcript: "அட்மின் பேனல்ல AI Brain-னு இருக்கு, அது என்ன?",
    ruleText: "Admin panel has AI Brain.",
  };
  const ownerAiBrainVoice = await bot.handleIncomingWhatsAppMessage(
    {
      id: `voice_owner_q_${Date.now()}`,
      from: "917406624874",
      text: "",
      audio: { base64: "T2dnU19zdHVi", mimeType: "audio/ogg; codecs=opus" },
    },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner voice AI Brain question answers instead of saving rule", ownerAiBrainVoice.action, "owner_platform_answer");
  check(
    "owner voice AI Brain reply explains AI Brain & Learning Queue",
    (ownerAiBrainVoice.replyText || "").includes("AI Brain") &&
      (ownerAiBrainVoice.replyText || "").includes("Learning Queue")
  );
  check(
    "owner voice AI Brain question sends audio voice note reply alongside text",
    ownerAiBrainVoice.sendResults.some((r) => r?.data?.type === "audio")
  );
  checkEqual("owner voice question creates zero rules", (await bot.listBotRules(true)).length, rulesAfter.length);

  // Whitelisted owner asks a product voice question -> routes to product/catalog answer, no rule created
  geminiVoiceFixture = { intent: "question", transcript: "christmas" };
  const ownerProdVoice = await bot.handleIncomingWhatsAppMessage(
    {
      id: `voice_owner_prod_${Date.now()}`,
      from: "917406624874",
      text: "",
      audio: { base64: "T2dnU19zdHVi", mimeType: "audio/ogg; codecs=opus" },
    },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner voice product question routes to christmas_special", ownerProdVoice.action, "christmas_special");
  checkEqual("owner voice product question creates zero rules", (await bot.listBotRules(true)).length, rulesAfter.length);

  // Whitelisted owner asks natural-language orders question (no # prefix) -> routes to admin_report_orders
  const ownerNaturalOrders = await bot.handleIncomingWhatsAppMessage(
    {
      id: `text_owner_orders_${Date.now()}`,
      from: "917406624874",
      text: "How many pending orders today?",
    },
    { dryRun: true, logChat: false }
  );
  checkEqual("owner natural orders question routes to admin_report_orders", ownerNaturalOrders.action, "admin_report_orders");

  // Whitelisted owner asks YAGA Hot Deals total product & category count with AI v2 enabled -> returns exact counts
  const prevAiV2Flag = process.env.AI_INTELLIGENCE_ENABLED;
  process.env.AI_INTELLIGENCE_ENABLED = "true";
  const ownerHotDealsCount = await bot.handleIncomingWhatsAppMessage(
    {
      id: `text_owner_hd_count_${Date.now()}`,
      from: "917406624874",
      text: "YAGA Hot Deals-ல மொத்தம் எத்தனை ப்ராடக்ட் இருக்கு, எத்தனை கேட்டகிரி இருக்கு?",
    },
    { dryRun: true, logChat: false }
  );
  check(
    "Hot Deals count query routes to ai_v2_orchestrator or catalog_summary",
    ownerHotDealsCount.action === "ai_v2_orchestrator" || ownerHotDealsCount.action === "catalog_summary",
    `got ${ownerHotDealsCount.action}`
  );
  check(
    "Hot Deals count reply includes product & category counts (never showroom address)",
    (ownerHotDealsCount.replyText || "").includes("YAGA Hot Deals") &&
      /(?:பொருட்கள்|products)/i.test(ownerHotDealsCount.replyText || "") &&
      !(ownerHotDealsCount.replyText || "").includes("SMK Complex")
  );
  if (prevAiV2Flag === undefined) delete process.env.AI_INTELLIGENCE_ENABLED;
  else process.env.AI_INTELLIGENCE_ENABLED = prevAiV2Flag;

  // Clean up test fixtures & rule
  if (voiceRule) await bot.deleteBotRule(voiceRule.id);
  mediaMetaFixture = null;
  mediaBytesFixture = null;
  geminiVoiceFixture = null;
  if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = prevGem;
  if (prevTok === undefined) delete process.env.WHATSAPP_TOKEN;
  else process.env.WHATSAPP_TOKEN = prevTok;
}

async function testDailyReelsAutoPost(audioMixer, cloudinary, metaSocial, skills, reels, cloud) {
  console.log("\n[16] Daily 6AM Reels Auto-Post (Cloudinary + Meta Social + Rotation)");

  const sig = cloudinary.signCloudinaryParams(
    { folder: "yaga-reels", overwrite: true, public_id: "p1", timestamp: 1700000000 },
    "secret123"
  );
  check("Cloudinary SHA-1 signature is 40 hex chars", /^[0-9a-f]{40}$/.test(sig));

  const reelUrl = cloudinary.buildCloudinaryReelUrl({
    cloudName: "yagatest",
    imagePublicId: "yaga-reels/p1",
    headline: "Christmas Star, LED / Pack",
    priceBadge: "Offer ₹149",
    durationSec: 12,
    audioPublicId: "yaga-audio/bg.mp3",
  });
  check(
    "Reel URL targets vertical 1080x1920 H264 MP4 with zoompan & audio",
    reelUrl.startsWith("https://res.cloudinary.com/yagatest/image/upload/e_zoompan:du_12;fps_30") &&
      reelUrl.includes("c_pad,w_1080,h_1920") &&
      reelUrl.includes("l_video:yaga-audio:bg") &&
      reelUrl.endsWith("/yaga-reels/p1.mp4") &&
      reelUrl.includes("Offer%20Rs.149"),
    reelUrl
  );

  const candidates = [
    {
      id: "p1",
      candidateKey: "hot_deals:product:p1",
      kind: "product",
      shop: "hot_deals",
      title: "LED Star",
      category: "Christmas",
      price: 149,
      imageUrl: "https://yagagroup.vercel.app/api/meta/image/p1",
      linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
    },
    {
      id: "b1",
      candidateKey: "hot_deals:banner:b1",
      kind: "banner",
      shop: "hot_deals",
      title: "Festive Banner",
      category: "Christmas",
      imageUrl: "https://yagagroup.vercel.app/api/meta/image/b1?kind=banner",
      linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
    },
  ];
  const history = [
    {
      id: "r1",
      candidateKey: "hot_deals:banner:b1",
      title: "Festive Banner",
      kind: "banner",
      shop: "hot_deals",
      category: "Christmas",
      videoUrl: reelUrl,
      caption: "test",
      dryRun: false,
      createdAt: Date.now() - 86400000,
      instagram: { ok: true },
      facebook: { ok: true },
      whatsapp: { mode: "owner_forward", sentCount: 1, results: [] },
    },
  ];
  const picked = reels.pickNextReelCandidate(candidates, "all", history);
  checkEqual("Skips recently posted banner and selects unposted product", picked?.candidateKey, "hot_deals:product:p1");

  const bannersOnly = reels.pickNextReelCandidate(candidates, "banners", []);
  checkEqual("Filters strictly to banners when sourceMode=banners", bannersOnly?.kind, "banner");

  const igDry = await metaSocial.publishInstagramReel({
    igUserId: "ig_1",
    accessToken: "tok",
    videoUrl: reelUrl,
    caption: "Hello Reel",
    dryRun: true,
  });
  check("Instagram publish dryRun succeeds without live API calls", igDry.ok && igDry.skipped);

  const fbDry = await metaSocial.publishFacebookReel({
    fbPageId: "pg_1",
    accessToken: "tok",
    videoUrl: reelUrl,
    description: "Hello Reel",
    dryRun: true,
  });
  check("Facebook publish dryRun succeeds without live API calls", fbDry.ok && fbDry.skipped);

  const pipelineDry = await reels.runDailyReelsPipeline({
    stage: "all",
    dryRun: true,
    trigger: "manual",
  });
  check(
    "Full daily Reels pipeline dryRun picks active banner fixture and prepares MP4",
    Boolean(pipelineDry.ok && pipelineDry.entry?.videoUrl?.endsWith(".mp4")),
    JSON.stringify(pipelineDry)
  );
  const waRes = pipelineDry.entry?.whatsapp?.results || [];
  check(
    "WhatsApp delivery sends greeting message FIRST and playable video SECOND",
    Boolean(
      waRes.length >= 2 &&
        waRes[0]?.data?.type === "text" &&
        waRes[0]?.data?.text?.body?.includes("Vanakkam") &&
        waRes[1]?.data?.type === "video"
    ),
    JSON.stringify(waRes)
  );

  const svg = cloudinary.buildStudioReelFrameSvg({
    badgeText: "MART · FLASH OFFER",
    headline: "Remote Control Stunt Car with Rechargeable Battery",
    priceLine: "Offer ₹499  (MRP ₹999)",
    discountBadge: "SAVE 50%",
  });
  check(
    "Luxury HUD renders vector YAGA logo crest, wrapped uppercase typography, WhatsApp icon & SAVE badge",
    svg.includes("YAGA") &&
      svg.includes("polygon points=") &&
      svg.includes("SAVE 50%") &&
      svg.includes("Offer Rs.499") &&
      svg.includes("TODAY ONLY"),
    svg.slice(0, 300)
  );

  const s = reels.defaultReelsSettings();
  checkEqual("Default audio preset is Tamil Folk-Bass Kuthu", reels.resolveReelAudioId(s), "yaga-audio/tamil-kuthu-sfx");
  checkEqual("Custom song resolves customAudioPublicId", reels.resolveReelAudioId({ ...s, audioPreset: "custom", customAudioPublicId: "yaga-audio/my_song" }), "yaga-audio/my_song");

  const vfxUrl = cloudinary.buildVfxFastCutReelUrl({
    cloudName: "clkgd1vg",
    cardPublicIds: ["yaga-reels/card_1", "yaga-reels/card_2"],
    hudOverlayPublicId: "yaga-reels/hud_1",
    audioPublicId: "yaga-audio/sfx-hype-128",
  });
  check(
    "Fast-cut VFX Reel URL alternates zoom-in/out with squeezeh, pixelize, diagtl, circleopen, hblur & SFX audio",
    vfxUrl.includes("from_(zoom_1.80);to_(zoom_1.00)") &&
      vfxUrl.includes("from_(zoom_1.00);to_(zoom_1.62)") &&
      vfxUrl.includes("name_squeezeh") &&
      vfxUrl.includes("name_pixelize") &&
      vfxUrl.includes("name_diagtl") &&
      vfxUrl.includes("name_circleopen") &&
      vfxUrl.includes("name_hblur") &&
      vfxUrl.includes("l_yaga-reels:hud_1") &&
      vfxUrl.includes("l_video:yaga-audio:sfx-hype-128") &&
      vfxUrl.endsWith("f_mp4,vc_h264,ac_aac/yaga-reels/card_1.mp4"),
    vfxUrl
  );

  // 30s+ Multi-Act Upgrade + Theme Rotation + Gemini Voice DSP Mixer + IG Finalize
  const t0 = cloudinary.selectReelThemePalette("auto_rotate", 0);
  const t1 = cloudinary.selectReelThemePalette("auto_rotate", 1);
  const tFixed = cloudinary.selectReelThemePalette("cyber_emerald", 0);
  check("Daily color theme rotates cleanly and honors fixed preset", t0.id !== t1.id && tFixed.id === "cyber_emerald");

  const segUrl = cloudinary.buildSegmentClipUrl({
    cloudName: "clkgd1vg",
    cardPublicIds: ["yaga-reels/c1", "yaga-reels/c2", "yaga-reels/c3"],
    actHudPublicId: "yaga-reels/hud_act1",
    actIndex: 1,
    cutDurationSec: 2.1,
  });
  check(
    "Segment URL builds 5-cut Act 2 H.264 clip with pixelize/squeezev/diagbr/hlslice",
    segUrl.includes("name_pixelize") &&
      segUrl.includes("name_squeezev") &&
      segUrl.includes("name_diagbr") &&
      segUrl.includes("name_hlslice") &&
      segUrl.includes("l_yaga-reels:hud_act1") &&
      segUrl.endsWith("f_mp4,vc_h264/yaga-reels/c3.mp4"),
    segUrl
  );

  const masterUrl = cloudinary.buildStitchedMasterVideoUrl({
    cloudName: "clkgd1vg",
    segmentPublicIds: ["yaga-reels-seg/s0", "yaga-reels-seg/s1", "yaga-reels-seg/s2"],
    audioPublicId: "yaga-audio/reel_mix_1",
    totalDurationSec: 31.5,
  });
  check(
    "Master stitch URL joins 3 video segments and attaches 31.5s mixed audio",
    masterUrl.includes("/video/upload/") &&
      masterUrl.includes("l_video:yaga-reels-seg:s1") &&
      masterUrl.includes("l_video:yaga-reels-seg:s2") &&
      masterUrl.includes("l_video:yaga-audio:reel_mix_1") &&
      masterUrl.includes("du_31.5"),
    masterUrl
  );

  const mixedWav = audioMixer.mixMasterReelAudioWav({
    durationSec: 31.5,
    style: "tamil_kuthu",
    voicePcm: Buffer.alloc(96000, 12),
    cutTimesSec: [0, 2.1, 4.2, 6.3],
  });
  check(
    "Audio mixer builds 31.5s WAV data URI with ducked voiceover",
    mixedWav.durationSec >= 30 &&
      mixedWav.hasVoice &&
      mixedWav.wavDataUri.startsWith("data:audio/wav;base64,"),
    JSON.stringify({ durationSec: mixedWav.durationSec, bytes: mixedWav.bytes })
  );

  const pool5 = Array.from({ length: 6 }, (_, i) => ({
    id: `p${i + 1}`,
    candidateKey: `hot_deals:product:p${i + 1}`,
    kind: "product",
    shop: "hot_deals",
    title: `Product ${i + 1}`,
    category: "Jewels",
    price: 199 + i * 50,
    mrp: 399 + i * 50,
    imageUrl: `https://yagagroup.vercel.app/api/meta/image/p${i + 1}`,
    linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
  }));
  const showcase5 = reels.pickShowcaseSlides(pool5[0], pool5, "hot_deals");
  checkEqual("pickShowcaseSlides selects up to 5 showcase items", showcase5.length, 5);

  const mixedCategoryPool = [
    {
      id: "x1",
      candidateKey: "hot_deals:product:x1",
      kind: "product",
      shop: "hot_deals",
      title: "Chirstmas Kudil Set",
      category: "Chirstmas special",
      price: 299,
      imageUrl: "https://yagagroup.vercel.app/api/meta/image/x1",
      linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
    },
    {
      id: "x2",
      candidateKey: "hot_deals:product:x2",
      kind: "product",
      shop: "hot_deals",
      title: "Multi Colourful LED Christmas Star",
      category: "Christmas special",
      price: 149,
      imageUrl: "https://yagagroup.vercel.app/api/meta/image/x2",
      linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
    },
    {
      id: "b1",
      candidateKey: "hot_deals:product:b1",
      kind: "product",
      shop: "hot_deals",
      title: "Raindrops Bangles",
      category: "Bangles",
      price: 199,
      imageUrl: "https://yagagroup.vercel.app/api/meta/image/b1",
      linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
    },
    {
      id: "b2",
      candidateKey: "hot_deals:product:b2",
      kind: "product",
      shop: "hot_deals",
      title: "Traditional Bracelet Bangles",
      category: "Bangles",
      price: 249,
      imageUrl: "https://yagagroup.vercel.app/api/meta/image/b2",
      linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
    },
    {
      id: "t1",
      candidateKey: "hot_deals:product:t1",
      kind: "product",
      shop: "hot_deals",
      title: "Remote Control Helicopter",
      category: "Toys",
      price: 499,
      imageUrl: "https://yagagroup.vercel.app/api/meta/image/t1",
      linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
    },
  ];
  const xmasOnlySlides = reels.pickShowcaseSlides(
    mixedCategoryPool[0],
    mixedCategoryPool,
    "hot_deals"
  );
  const banglesPicked = reels.pickNextReelCandidate(
    mixedCategoryPool,
    "hot_deals",
    [],
    false,
    "Bangles"
  );
  const banglesOnlySlides = reels.pickShowcaseSlides(
    banglesPicked,
    mixedCategoryPool,
    "hot_deals"
  );
  check(
    "Christmas videos strictly include ONLY Christmas items (never Bangles/Toys) & Bangles focus includes ONLY Bangles",
    xmasOnlySlides.length === 2 &&
      xmasOnlySlides.every((s) => /kudil|christmas/i.test(s.title)) &&
      !xmasOnlySlides.some((s) => /bangle|helicopter/i.test(s.title)) &&
      banglesOnlySlides.length === 2 &&
      banglesOnlySlides.every((s) => /bangles/i.test(s.category)),
    JSON.stringify({ xmasOnlySlides, banglesOnlySlides })
  );

  const igFinDry = await metaSocial.finalizeInstagramReelContainer({
    igUserId: "ig_1",
    accessToken: "tok",
    containerId: "18108939794338667",
    dryRun: true,
  });
  check("finalizeInstagramReelContainer dryRun succeeds cleanly", igFinDry.ok && igFinDry.skipped);

  const prep30 = await reels.runDailyReelsPipeline({
    stage: "prepare",
    dryRun: true,
    trigger: "manual",
  });
  check(
    "30s+ prepare stage generates voiceScript, 3 segments & >=30s duration",
    Boolean(
      prep30.ok &&
        prep30.prepared?.durationSec >= 30 &&
        Array.isArray(prep30.prepared?.segmentPublicIds) &&
        prep30.prepared.segmentPublicIds.length === 3 &&
        prep30.prepared?.voiceScript?.length > 10
    ),
    JSON.stringify(prep30)
  );
  check("Full 30s+ pipeline entry preserves >=30s durationSec", Number(pipelineDry.entry?.durationSec) >= 30);

  // Path A Video Editing Skills + Multi-Song Playlist + Studio Manifest
  const skJewel = skills.selectVideoEditingSkill({
    title: "Stone Studded Jhumka Earrings",
    category: "Jewels",
    shop: "hot_deals",
    kind: "product",
    price: 220,
    mrp: 299,
  });
  const skToy = skills.selectVideoEditingSkill({
    title: "RC Stunt Car Helicopter",
    category: "Toys",
    shop: "hot_deals",
    kind: "product",
    price: 699,
    mrp: 999,
  });
  const skWholesale = skills.selectVideoEditingSkill({
    title: "Bulk Type-C Cable",
    category: "Wholesale",
    shop: "wholesale",
    kind: "product",
    price: 45,
    mrp: 90,
  });
  checkEqual("Video Skills assigns luxury_velvet to Jewels", skJewel.id, "luxury_velvet");
  checkEqual("Video Skills assigns neon_hyper_cut to RC Toys", skToy.id, "neon_hyper_cut");
  checkEqual("Video Skills assigns wholesale_catalogue to wholesale items", skWholesale.id, "wholesale_catalogue");

  const skRand = skills.selectVideoEditingSkill({
    title: "Random Test Product",
    category: "Deals",
    shop: "hot_deals",
    kind: "product",
    price: 299,
    mrp: 599,
    skillOverride: "random",
    recentSkillIds: [
      "neon_hyper_cut",
      "luxury_velvet",
      "tech_macro_grid",
      "mega_flash_urgency",
      "cyber_glitch_trailerslam",
      "hollywood_golden_slowmo",
    ],
  });
  check(
    "Random skill skips recent skills and selects an unplayed trending skill",
    Boolean(
      skRand?.id &&
        ![
          "neon_hyper_cut",
          "luxury_velvet",
          "tech_macro_grid",
          "mega_flash_urgency",
          "cyber_glitch_trailerslam",
          "hollywood_golden_slowmo",
          "wholesale_catalogue",
        ].includes(skRand.id)
    ),
    JSON.stringify(skRand?.id)
  );

  const skCustomVid = skills.selectVideoEditingSkill({
    title: "AI Flow Bangles",
    category: "Bangles",
    shop: "hot_deals",
    kind: "product",
    hasCustomVideo: true,
  });
  check(
    "Custom AI video auto-selects a new viral skill",
    ["velocity_beat_freeze", "depth_kinetic_poster", "glass_3d_orbit", "analog_luxury_halation"].includes(skCustomVid.id),
    JSON.stringify(skCustomVid.id)
  );

  const skAutoTech = skills.selectVideoEditingSkill({
    title: "Fast Type-C Charger",
    category: "Chargers",
    shop: "hot_deals",
    kind: "product",
    skillOverride: "auto",
    recentSkillIds: ["tech_macro_grid", "cyber_glitch_trailerslam", "depth_kinetic_poster"],
  });
  checkEqual("Auto AI Director rotates Tech products into new Glass 3D Orbit skill", skAutoTech.id, "glass_3d_orbit");

  const tanglishNoLoc = audioMixer.buildFallbackVoiceScript({ title: "Smart Watch", category: "Tech", shop: "hot_deals", price: 499, mrp: 999 }, []);
  const tamilNoLoc = audioMixer.buildNativeTamilReelScript({ title: "Smart Watch", category: "Tech", shop: "hot_deals", price: 499, mrp: 999 }, []);
  check(
    "Voiceover scripts omit Sendurai and MRP while quoting direct offer rate",
    !/sendurai/i.test(tanglishNoLoc) &&
      !tamilNoLoc.includes("செந்துறை") &&
      !/\bMRP\b/i.test(tanglishNoLoc) &&
      !/\bMRP\b/i.test(tamilNoLoc) &&
      tanglishNoLoc.includes("499") &&
      tamilNoLoc.includes("499")
  );

  const song1 = { id: "s1", title: "Kuthu 1", publicId: "yaga-audio/k1", secureUrl: "https://res.cloudinary.com/demo/video/upload/k1.mp3", active: true, createdAt: 100 };
  const song2 = { id: "s2", title: "Melody 2", publicId: "yaga-audio/m2", secureUrl: "https://res.cloudinary.com/demo/video/upload/m2.mp3", active: true, createdAt: 200 };
  const songPicked = reels.pickNextReelSong([song2, song1], { ...s, songMode: "auto_rotate" }, [{ dryRun: false, songPublicId: "yaga-audio/m2" }]);
  checkEqual("Multi-song auto_rotate skips recently played song", songPicked?.id, "s1");
  const songPinned = reels.pickNextReelSong([song2, song1], { ...s, songMode: "pin_song", pinnedSongId: "s2" }, []);
  checkEqual("Multi-song pin_song honors pinnedSongId", songPinned?.id, "s2");

  const studioJobRes = await reels.buildStudioRenderJob({ dryRun: true, includeVoicePcm: false });
  check(
    "buildStudioRenderJob builds Path A manifest with skill, theme & >=30s duration",
    Boolean(studioJobRes.ok && studioJobRes.job?.skill?.id && studioJobRes.job?.theme?.id && studioJobRes.job.durationSec >= 30),
    JSON.stringify(studioJobRes)
  );

  process.env.GOOGLE_CLOUD_TTS_ACCESS_TOKEN = "stub_gcp_token";
  const chirpRes = await audioMixer.synthesizeWhatsAppTamilMp3WithEngine(
    "வணக்கம்! YAGA Earbuds Offer ₹599 + Free Delivery. உங்க ஆர்டர் Confirm பண்ணலாமா?"
  );
  delete process.env.GOOGLE_CLOUD_TTS_ACCESS_TOKEN;
  check(
    "Google Cloud Chirp 3 HD synthesizes native Tamil MP3 when GCP credentials exist",
    chirpRes.engine === "google_chirp3_hd" && chirpRes.buffer?.toString("utf8") === "ID3_CHIRP3_TAMIL_MP3",
    JSON.stringify({ engine: chirpRes.engine, len: chirpRes.buffer?.length })
  );
  check(
    "WhatsApp Tamil Nativity TTS uses Aoede @ 1.08x & pure phonetic Tamil script",
    lastTtsPayload?.voice?.name === "ta-IN-Chirp3-HD-Aoede" &&
      lastTtsPayload?.audioConfig?.speakingRate === 1.08 &&
      /யாகா/.test(lastTtsPayload?.input?.text || "") &&
      /இயர்பட்ஸ்/.test(lastTtsPayload?.input?.text || "") &&
      /599 ரூபாய்/.test(lastTtsPayload?.input?.text || "") &&
      /ஃப்ரீ டெலிவரி/.test(lastTtsPayload?.input?.text || ""),
    JSON.stringify(lastTtsPayload)
  );

  const waCompat720 = reels.buildWhatsAppCompatibleReelUrl(
    "https://res.cloudinary.com/clkgd1vg/video/upload/v1797423815/yaga-reels-master/master_test.mp4"
  );
  const waCompat540 = reels.buildWhatsAppCompatibleReelUrl(
    "https://res.cloudinary.com/clkgd1vg/video/upload/v1797423815/yaga-reels-master/master_test.mp4",
    true
  );
  check(
    "buildWhatsAppCompatibleReelUrl injects Baseline 3.0 720p & compact 540p presets",
    waCompat720.includes("vc_h264:baseline:3.0,ac_aac,af_44100,br_1200k") &&
      waCompat540.includes("c_limit,w_540,vc_h264:baseline:3.0,ac_aac,af_44100,br_800k") &&
      reels.buildWhatsAppCompatibleReelUrl(waCompat720) === waCompat720,
    JSON.stringify({ waCompat720, waCompat540 })
  );

  const vidTplRes = await cloud.sendWhatsAppVideoTemplate(
    "917406624874",
    "yaga_daily_reel_v1",
    "en",
    "media_vid_123",
    ["LED Elder Tree", "Offer Rs.470"],
    true
  );
  check(
    "sendWhatsAppVideoTemplate formats header VIDEO mediaId + body params cleanly",
    Boolean(
      vidTplRes.ok &&
        vidTplRes.data?.type === "template" &&
        vidTplRes.data?.template?.components?.[0]?.type === "header" &&
        vidTplRes.data?.template?.components?.[0]?.parameters?.[0]?.video?.id === "media_vid_123"
    ),
    JSON.stringify(vidTplRes)
  );

  const exactCaption = await reels.generateReelCaption({
    id: "prod_led_tree",
    sourceType: "product",
    title: "LED Elder couples tree Showpiece",
    subtitle: "",
    price: 470,
    mrp: 880,
    category: "Photo frame",
    imageUrls: ["https://res.cloudinary.com/clkgd1vg/image/upload/v1/sample.jpg"],
    linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals?category=Photo%20frame",
    division: "mart",
  });
  const captionLines = exactCaption.split("\n");
  check(
    "generateReelCaption enforces exact 7-line YAGA'S MART format even when subtitle is empty",
    captionLines.length === 7 &&
      captionLines[0] === "✨ LED Elder couples tree Showpiece" &&
      captionLines[1] === "இன்றைய சிறப்பு சலுகை — YAGA'S MART!" &&
      captionLines[2] === "🔥 Offer Price: ₹470 (MRP ₹880)" &&
      captionLines[3] === "📦 LED Elder couples tree Showpiece" &&
      captionLines[4] === "🛒 Order now: https://yagagroup.vercel.app/yaga-hot-deals?category=Photo%20frame" &&
      captionLines[5] === "📲 WhatsApp Order: +91 97876 08569" &&
      captionLines[6] === "#YagasMart #YagaGroup #DindigulShopping #TamilNaduDeals #DailyOffer #Photoframe",
    exactCaption
  );

  const cleanIsomBuf = Buffer.from("000000206674797069736f6d0000020069736f6d6d6f6f76617663430142c01e", "hex");
  const fragIso6Buf = Buffer.from("000000206674797069736f360000020069736f366d6f6f76617663430142c01e", "hex");
  const fragMoofBuf = Buffer.from("000000206674797069736f6d000002006d6f6f66617663430142c01e", "hex");
  check(
    "isWhatsAppIncompatibleMp4 rejects fragmented iso6/moof MP4s and accepts clean isom Baseline 3.0",
    !reels.isWhatsAppIncompatibleMp4(cleanIsomBuf) &&
      reels.isFragmentedMp4(fragIso6Buf) &&
      reels.isWhatsAppIncompatibleMp4(fragIso6Buf) &&
      reels.isWhatsAppIncompatibleMp4(fragMoofBuf)
  );

  const poolDiverse = [
    { id: "d1", candidateKey: "hot_deals:product:d1", kind: "product", shop: "hot_deals", title: "Bangle 1", category: "Bangles", imageUrl: "https://yagagroup.vercel.app/a.jpg", linkUrl: "https://yagagroup.vercel.app" },
    { id: "d2", candidateKey: "hot_deals:product:d2", kind: "product", shop: "hot_deals", title: "Bangle 2", category: "Bangles", imageUrl: "https://yagagroup.vercel.app/b.jpg", linkUrl: "https://yagagroup.vercel.app" },
    { id: "d3", candidateKey: "hot_deals:product:d3", kind: "product", shop: "hot_deals", title: "Car 1", category: "RC Toys", imageUrl: "https://yagagroup.vercel.app/c.jpg", linkUrl: "https://yagagroup.vercel.app" },
    { id: "d4", candidateKey: "hot_deals:product:d4", kind: "product", shop: "hot_deals", title: "Lamp 1", category: "Home Care", imageUrl: "https://yagagroup.vercel.app/d.jpg", linkUrl: "https://yagagroup.vercel.app" },
    { id: "d5", candidateKey: "hot_deals:product:d5", kind: "product", shop: "hot_deals", title: "Neckband 1", category: "Electronics", imageUrl: "https://yagagroup.vercel.app/e.jpg", linkUrl: "https://yagagroup.vercel.app" },
  ];
  const bangleHistory = [{ id: "h_b", candidateKey: "hot_deals:product:old_b", title: "Old Bangle", kind: "product", shop: "hot_deals", category: "Bangles", videoUrl: reelUrl, caption: "c", dryRun: false, createdAt: Date.now(), instagram: { ok: true }, facebook: { ok: true }, whatsapp: { mode: "owner_forward", sentCount: 1, results: [] } }];
  const pickedSet = new Set();
  for (let i = 0; i < 30; i++) {
    const p = reels.pickNextReelCandidate(poolDiverse, "hot_deals", bangleHistory);
    if (p) pickedSet.add(p.candidateKey);
  }
  check(
    "pickNextReelCandidate selects randomly across diverse categories and avoids recent category repeat",
    pickedSet.size >= 2 && !pickedSet.has("hot_deals:product:d1") && !pickedSet.has("hot_deals:product:d2"),
    JSON.stringify([...pickedSet])
  );

  const afterFemale = reels.resolveReelVoiceForRun("auto_alternate", [
    { id: "v1", candidateKey: "k1", title: "t1", kind: "product", shop: "hot_deals", category: "Bangles", videoUrl: reelUrl, caption: "c", dryRun: false, createdAt: Date.now(), voiceGender: "female", instagram: { ok: true }, facebook: { ok: true }, whatsapp: { mode: "owner_forward", sentCount: 1, results: [] } },
  ]);
  const afterMale = reels.resolveReelVoiceForRun("auto_alternate", [
    { id: "v2", candidateKey: "k2", title: "t2", kind: "product", shop: "hot_deals", category: "Toys", videoUrl: reelUrl, caption: "c", dryRun: false, createdAt: Date.now(), voiceGender: "male", instagram: { ok: true }, facebook: { ok: true }, whatsapp: { mode: "owner_forward", sentCount: 1, results: [] } },
  ]);
  check(
    "resolveReelVoiceForRun alternates Male <-> Female across Reels when auto_alternate is set",
    afterFemale.voiceGender === "male" &&
      afterFemale.voiceName === "tamil_male" &&
      afterMale.voiceGender === "female" &&
      afterMale.voiceName === "tamil_female",
    JSON.stringify({ afterFemale, afterMale })
  );

  await reels.saveCustomReelQueue({
    id: "cq_single_img_test",
    customTitle: "Single Custom Necklace",
    customPrice: 499,
    customCategory: "Jewels",
    media: [
      {
        id: "img_only_1",
        type: "image",
        url: "https://res.cloudinary.com/demo/image/upload/custom_only_one.jpg",
        title: "Single Custom Necklace",
      },
    ],
    createdAt: Date.now(),
  });
  const singleJobRes = await reels.buildStudioRenderJob({ dryRun: false, includeVoicePcm: false });
  await reels.saveCustomReelQueue(null);
  check(
    "Hybrid Studio with 1 uploaded image keeps showcase length = 1 without adding extra catalog images",
    Boolean(
      singleJobRes.ok &&
        singleJobRes.job &&
        singleJobRes.job.showcase.length === 1 &&
        singleJobRes.job.showcase[0].imageUrl === "https://res.cloudinary.com/demo/image/upload/custom_only_one.jpg" &&
        singleJobRes.job.candidate.imageUrl === "https://res.cloudinary.com/demo/image/upload/custom_only_one.jpg"
    ),
    JSON.stringify({
      ok: singleJobRes.ok,
      len: singleJobRes.job?.showcase?.length,
      imgs: singleJobRes.job?.showcase?.map((s) => s.imageUrl),
    })
  );

  await reels.saveCustomReelQueue({
    id: "cq_standalone_no_hijack",
    media: [
      {
        id: "img_only_2",
        type: "image",
        url: "https://res.cloudinary.com/demo/image/upload/pearl_jhumka.jpg",
        title: "Pearl Gold Jhumka",
      },
    ],
    createdAt: Date.now(),
  });
  const standaloneJobRes = await reels.buildStudioRenderJob({ dryRun: false, includeVoicePcm: false });
  await reels.saveCustomReelQueue(null);
  check(
    "Standalone custom upload never gets hijacked by random catalog item title or price",
    Boolean(
      standaloneJobRes.ok &&
        standaloneJobRes.job &&
        standaloneJobRes.job.candidate.title === "Pearl Gold Jhumka" &&
        standaloneJobRes.job.candidate.price === undefined &&
        !standaloneJobRes.job.voiceScript.includes("Christmas")
    ),
    JSON.stringify({
      title: standaloneJobRes.job?.candidate?.title,
      price: standaloneJobRes.job?.candidate?.price,
      script: standaloneJobRes.job?.voiceScript,
    })
  );
}

async function testOwnerBusinessReports(bot) {
  console.log("\n[17] Owner Business Intelligence Reports (#report / #orders / #leads / #stock)");
  const ownerWa = "917406624874";
  const buyerWa = "919000000777";

  const sumRes = await bot.handleIncomingWhatsAppMessage(
    { id: `bi_sum_${Date.now()}`, from: ownerWa, text: "#report" },
    { dryRun: true, logChat: false }
  );
  check(
    "Verified owner #report returns live Executive Business Brief",
    sumRes.action === "admin_report_summary" &&
      (sumRes.replyText || "").includes("YAGA Executive Business Brief") &&
      (sumRes.replyText || "").includes("Today's Sales"),
    sumRes.action
  );

  const ordRes = await bot.handleIncomingWhatsAppMessage(
    { id: `bi_ord_${Date.now()}`, from: ownerWa, text: "#orders" },
    { dryRun: true, logChat: false }
  );
  checkEqual("Verified owner #orders routes to admin_report_orders", ordRes.action, "admin_report_orders");

  const leadRes = await bot.handleIncomingWhatsAppMessage(
    { id: `bi_lead_${Date.now()}`, from: ownerWa, text: "#leads" },
    { dryRun: true, logChat: false }
  );
  checkEqual("Verified owner #leads routes to admin_report_leads", leadRes.action, "admin_report_leads");

  const stockRes = await bot.handleIncomingWhatsAppMessage(
    { id: `bi_stock_${Date.now()}`, from: ownerWa, text: "#stock" },
    { dryRun: true, logChat: false }
  );
  checkEqual("Verified owner #stock routes to admin_report_stock", stockRes.action, "admin_report_stock");

  const unauthRes = await bot.handleIncomingWhatsAppMessage(
    { id: `bi_unauth_${Date.now()}`, from: buyerWa, text: "#report" },
    { dryRun: true, logChat: false }
  );
  check(
    "Unverified buyer sending #report is blocked from admin brief",
    unauthRes.action !== "admin_report_summary" &&
      !(unauthRes.replyText || "").includes("YAGA Executive Business Brief"),
    unauthRes.action
  );
}

async function testCtwa72hAndHybridBroadcast(followup) {
  console.log("\n[18] 72h CTWA Free Entry Point Drip & Hybrid 3-Bucket Bulk Broadcast");
  const now = 1_775_000_000_000;
  const HOUR = 3_600_000;
  const chats = [
    // Bucket 1: replied recently (4h ago) even though original Ad referral was 90h ago!
    {
      profile: {
        waId: "919111111001",
        name: "Karthik Replied",
        phone: "919111111001",
        botPaused: false,
        updatedAt: now - 4 * HOUR,
        lastInboundAt: now - 4 * HOUR,
        adReferralAt: now - 90 * HOUR,
        adSourceId: "ad_reel_01",
        adHeadline: "YagaDigiNexus ₹499 AI Reel",
        lang: "ta",
      },
      messages: [],
    },
    // Bucket 2 (Due Touch 4 @ 36h): CTWA Ad 40h ago, past 24h inbound
    {
      profile: {
        waId: "919111111002",
        name: "Priya Day2",
        phone: "919111111002",
        botPaused: false,
        updatedAt: now - 40 * HOUR,
        lastInboundAt: now - 40 * HOUR,
        adReferralAt: now - 40 * HOUR,
        adSourceId: "ad_hot_02",
        adHeadline: "Christmas Star Combo",
        ctwaClid: "clid_40h",
        lang: "ta",
      },
      messages: [],
    },
    // Bucket 2 (Due Touch 5 @ 60h): CTWA Ad 63h ago, completed Touch 4
    {
      profile: {
        waId: "919111111003",
        name: "Suresh Day3",
        phone: "919111111003",
        botPaused: false,
        updatedAt: now - 63 * HOUR,
        lastInboundAt: now - 63 * HOUR,
        adReferralAt: now - 63 * HOUR,
        adSourceId: "ad_ws_03",
        adHeadline: "Wholesale Bulk Chargers",
        preferredDivision: "wholesale",
        ctwaTouch: 4,
        ctwaSentAt: now - 25 * HOUR,
        ctwaClid: "clid_63h",
        lang: "en",
      },
      messages: [],
    },
    // Bucket 3: Expired (>72h & >24h)
    {
      profile: {
        waId: "919111111004",
        name: "Meena Old",
        phone: "919111111004",
        botPaused: false,
        updatedAt: now - 100 * HOUR,
        lastInboundAt: now - 100 * HOUR,
        lang: "ta",
      },
      messages: [],
    },
    // Opted-out contact must always be excluded
    {
      profile: {
        waId: "919111111005",
        name: "Opted Out User",
        phone: "919111111005",
        botPaused: false,
        optedOut: true,
        updatedAt: now - 2 * HOUR,
        lastInboundAt: now - 2 * HOUR,
      },
      messages: [],
    },
  ];
  const buyerTails = new Set();
  const products = Object.values(PRODUCT_FIXTURE);

  const remPreview = await followup.preview24hAutoReminders({
    now,
    chats,
    buyerTails,
    products,
  });
  checkEqual("CTWA 72h non-buyers count = 2", remPreview.ctwa72hNonBuyers, 2);
  checkEqual("CTWA Day-2 (36h) Touch 4 due = 1", remPreview.dueCtwaTouch4Count, 1);
  checkEqual("CTWA Day-3 (60h) Touch 5 due = 1", remPreview.dueCtwaTouch5Count, 1);

  const dripReport = await followup.run72hCtwaFollowups({
    trigger: "cron",
    dryRun: true,
    now,
    chats,
    buyerTails,
    products,
  });
  checkEqual("CTWA 72h dry-run sends Touch 4 + Touch 5 (2 total)", dripReport.sent, 2);
  checkEqual("CTWA 72h dry-run Touch 4 = 1", dripReport.touchCounts[4], 1);
  checkEqual("CTWA 72h dry-run Touch 5 = 1", dripReport.touchCounts[5], 1);

  // Without approved template in live mode, 72h CTWA refuses cleanly instead of causing #131047
  const prevTpl2 = process.env.WHATSAPP_CTWA_TEMPLATE_DAY2;
  const prevTpl3 = process.env.WHATSAPP_CTWA_TEMPLATE_DAY3;
  delete process.env.WHATSAPP_CTWA_TEMPLATE_DAY2;
  delete process.env.WHATSAPP_CTWA_TEMPLATE_DAY3;
  const liveMissingTpl = await followup.run72hCtwaFollowups({
    trigger: "manual",
    dryRun: false,
    now,
    chats,
    buyerTails,
    products,
  });
  checkEqual("CTWA live skips cleanly when templates are unconfigured", liveMissingTpl.skippedMissingTemplate, 2);
  checkEqual("CTWA live skips prevent #131047 blind sends", liveMissingTpl.sent, 0);
  if (prevTpl2 !== undefined) process.env.WHATSAPP_CTWA_TEMPLATE_DAY2 = prevTpl2;
  if (prevTpl3 !== undefined) process.env.WHATSAPP_CTWA_TEMPLATE_DAY3 = prevTpl3;

  // Hybrid 3-Bucket Bulk Broadcast Preview & Dispatch
  const bcPreview = await followup.previewBulkBroadcast({
    now,
    chats,
    buyerTails,
    buckets: ["active_24h", "ctwa_72h_fep", "reengage_expired"],
    templateCategory: "marketing",
  });
  checkEqual("Broadcast Bucket 1 (0-24h incl. >72h responder) = 1", bcPreview.counts.active24h, 1);
  checkEqual("Broadcast Bucket 2 (24-72h CTWA FEP) = 2", bcPreview.counts.ctwa72hFep, 2);
  checkEqual("Broadcast Bucket 3 (72h+ Expired) = 1", bcPreview.counts.reengageExpired, 1);
  checkEqual("Broadcast optedOutExcluded = 1", bcPreview.counts.optedOutExcluded, 1);
  check(
    "Estimated paid template cost reflects only Bucket 3 (₹0.86)",
    Math.abs(bcPreview.estimatedPaidTemplateCostInr - 0.86) < 0.02,
    bcPreview.estimatedPaidTemplateCostInr
  );

  const bcRun = await followup.runHybridBulkBroadcast({
    now,
    chats,
    buyerTails,
    buckets: ["active_24h", "ctwa_72h_fep", "reengage_expired"],
    freeFormText: "Hi {{name}}! Special offer live now.",
    voiceText: "வணக்கம்! சிறப்பு ஆஃபர் இப்போது லைவ்!",
    templateName: "yaga_ctwa_day2_showcase",
    templateBodyParams: ["{{name}}", "Hot Deals"],
    dryRun: true,
  });
  checkEqual("Hybrid broadcast dry-run sends to all 4 non-opted-out buckets", bcRun.sent, 4);
  checkEqual("Bucket 1 free-form + voice sent = 1", bcRun.bucketStats.active24hSent, 1);
  checkEqual("Bucket 2 CTWA ₹0 template sent = 2", bcRun.bucketStats.ctwa72hFepSent, 2);
  checkEqual("Bucket 3 paid template sent = 1", bcRun.bucketStats.reengageSent, 1);
  checkEqual("Voice TTS dry-run engine marked", bcRun.voiceEngineUsed, "dry_run_tts");

  // CSV & Google Contacts Importer + Cross-Window Smart Routing
  const rawCsv = [
    "First Name,Last Name,Phone 1 - Value,City",
    "Karthik,S,9111111001,Sendurai", // overlaps active 24h responder!
    "Priya,K,+91 91111 11002 ::: 9876543210,Ariyalur", // overlaps 72h CTWA FEP!
    '"Meena, R", ,09876543210,Trichy', // new 0-prefixed mobile -> 919876543210 (Cold CSV)
    "Duplicate Priya, ,9111111002,Ariyalur", // duplicate phone dropped
    "Opted Out, ,9111111005,Madurai", // optedOut user excluded in preview
    "Invalid Short, ,12345,Chennai", // invalid phone skipped
  ].join("\n");

  const parsedCsv = followup.parseBulkContactsCsv(rawCsv);
  checkEqual("CSV parser extracts 4 unique valid contacts", parsedCsv.stats.validCount, 4);
  checkEqual("CSV parser drops duplicate mobile", parsedCsv.stats.duplicatesRemoved, 1);
  checkEqual("CSV parser skips invalid short number", parsedCsv.stats.invalidCount, 1);
  check(
    "0-prefixed Indian mobile normalizes to 919876543210",
    parsedCsv.contacts.some((c) => c.waId === "919876543210" && c.customTag === "Trichy"),
    JSON.stringify(parsedCsv.contacts)
  );

  const csvPrev = await followup.previewCsvBroadcast({
    now,
    rawContacts: rawCsv,
    chats,
    buyerTails,
    templateCategory: "marketing",
  });
  checkEqual("CSV preview excludes 1 opted-out user -> 3 ready", csvPrev.counts.totalReady, 3);
  checkEqual("CSV overlap detects 1 in 0-24h free window", csvPrev.counts.active24h, 1);
  checkEqual("CSV overlap detects 1 in 24-72h CTWA ₹0", csvPrev.counts.ctwa72hFep, 1);
  checkEqual("CSV cold contact needing paid template = 1", csvPrev.counts.paidTemplateNeeded, 1);

  const csvRun = await followup.runCsvBulkBroadcast({
    now,
    rawContacts: rawCsv,
    chats,
    buyerTails,
    templateName: "yaga_vip_offer_reengage",
    templateLanguage: "en",
    templateBodyParams: ["{{name}}", "Festive Offers", "https://yagagroup.vercel.app/yaga-hot-deals"],
    dryRun: true,
  });
  checkEqual("CSV broadcast dry-run sends to all 3 eligible contacts", csvRun.sent, 3);
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------
async function main() {
  console.log("YAGA'S MART - WhatsApp bot local verification");
  console.log("Offline mode: all network calls stubbed, no Meta credentials required.");

  await fs.mkdir(TMP_DIR, { recursive: true });
  process.chdir(TMP_DIR);
  process.env.META_APP_SECRET = "test_app_secret_value";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://stub.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "stub";

  const { audioMixer, cloudinary, metaSocial, skills, cloud, store, knowledge, bot, followup, reels } =
    await prepareModules();
  const waId = "919000000777";

  testSignature(cloud);
  testVerifyToken(cloud);
  testProductSearch(bot);
  await testRouting(bot, waId);
  await testDedupe(bot, waId);
  await testPaused(bot, waId);
  await testOptOut(bot, waId);
  await testRtdbKeySafety(bot);
  await testLastInboundAtMerge(bot, store);
  await testStatusCallback(bot, store, waId);
  await testMultilingual(bot);
  await testFollowups(followup, bot, store);
  await testWholeSiteKnowledge(knowledge, bot);
  await testOwnerRulesAndPrecision(knowledge, bot, followup, store, metaSocial);
  await testVoiceInstructions(cloud, knowledge, bot);
  await testDailyReelsAutoPost(audioMixer, cloudinary, metaSocial, skills, reels, cloud);
  await testOwnerBusinessReports(bot);
  await testCtwa72hAndHybridBroadcast(followup);

  console.log("\n" + "-".repeat(60));
  console.log(`Assertions passed: ${passed}`);
  console.log(`Assertions failed: ${failures.length}`);
  console.log(`Network calls attempted: ${networkCalls.length} (all stubbed)`);

  if (failures.length > 0) {
    console.log("\nFailures:");
    for (const f of failures) {
      console.log(`  - ${f.name}${f.detail ? ` (${f.detail})` : ""}`);
    }
    console.log("\nRESULT: FAILED");
    process.exit(1);
  }

  console.log("\nRESULT: PASSED");
  process.exit(0);
}

main().catch((err) => {
  console.error("\nHarness crashed:", err);
  process.exit(1);
});
