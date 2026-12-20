/**
 * Offline verification harness for YAGA AI Voice Sales Agent (Stage A ₹0).
 *
 * Tests idempotency, consent validation, WhatsApp opt-out suppression, IST
 * calling window scheduling, daily call cap, Tamil intent classification,
 * backend-owned order transitions, webhook deduplication, and WhatsApp failure
 * resilience with zero real calls or external network requests.
 *
 * Usage: npm run test:voice
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const SRC_LIB = path.join(PROJECT_ROOT, "src", "lib");
const TMP_DIR = path.join(PROJECT_ROOT, ".tmp-voice-test");
const MODULE_DIR = path.join(TMP_DIR, "modules");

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
    "video-skills.ts",
    "video-timeline.ts",
    "timeline-validator.ts",
    "social-reels.ts",
    "rtdb.ts",
    "audio-mixer.ts",
    "whatsapp-cloud.ts",
    "whatsapp-store.ts",
    "whatsapp-knowledge.ts",
    "whatsapp-bot.ts",
    "voice-provider.ts",
    "voice-knowledge.ts",
    "voice-sales.ts",
    "web-voice-demo.ts",
  ];

  for (const file of files) {
    const source = await fs.readFile(path.join(SRC_LIB, file), "utf8");
    const rewritten = source
      .replace(
        /from\s+"@\/lib\/(whatsapp-[a-z]+|data|mobiles|rtdb|audio-mixer|cloudinary|meta-social|meta-capi|youtube-social|voice-[a-z]+|web-voice-demo|video-skills|video-timeline|timeline-validator|social-reels)"/g,
        'from "./$1.ts"'
      )
      .replace(
        /from\s+'@\/lib\/(whatsapp-[a-z]+|data|mobiles|rtdb|audio-mixer|cloudinary|meta-social|meta-capi|youtube-social|voice-[a-z]+|web-voice-demo|video-skills|video-timeline|timeline-validator|social-reels)'/g,
        "from './$1.ts'"
      );
    await fs.writeFile(path.join(MODULE_DIR, file), rewritten, "utf8");
  }

  const load = (name) => import(pathToFileURL(path.join(MODULE_DIR, name)).href);
  return {
    provider: await load("voice-provider.ts"),
    knowledge: await load("voice-knowledge.ts"),
    waKnowledge: await load("whatsapp-knowledge.ts"),
    sales: await load("voice-sales.ts"),
    metaSocial: await load("meta-social.ts"),
    socialReels: await load("social-reels.ts"),
    webVoice: await load("web-voice-demo.ts"),
    waBot: await load("whatsapp-bot.ts"),
  };
}

function createMemoryStore(initial = {}, opts = {}) {
  const tree = structuredClone(initial);
  const waSent = [];
  const waAudioSent = [];
  const waButtonsSent = [];
  const waImagesSent = [];
  const waTemplatesSent = [];
  const capiSent = [];

  function splitPath(p) {
    return p.replace(/^\/+/, "").split("/").filter(Boolean);
  }

  function getAt(p) {
    const segs = splitPath(p);
    let cur = tree;
    for (const s of segs) {
      if (cur == null || typeof cur !== "object") return null;
      cur = cur[s];
    }
    return cur === undefined ? null : structuredClone(cur);
  }

  function setAt(p, val) {
    const segs = splitPath(p);
    let cur = tree;
    for (let i = 0; i < segs.length - 1; i += 1) {
      if (cur[segs[i]] == null || typeof cur[segs[i]] !== "object") {
        cur[segs[i]] = {};
      }
      cur = cur[segs[i]];
    }
    cur[segs[segs.length - 1]] = structuredClone(val);
  }

  function patchAt(p, partial) {
    const existing = getAt(p);
    const merged = { ...(existing && typeof existing === "object" ? existing : {}), ...partial };
    setAt(p, merged);
  }

  return {
    tree,
    waSent,
    waAudioSent,
    waButtonsSent,
    waImagesSent,
    waTemplatesSent,
    capiSent,
    port: {
      async get(p) {
        return getAt(p);
      },
      async set(p, data) {
        setAt(p, data);
        return true;
      },
      async patch(p, partial) {
        patchAt(p, partial);
        return true;
      },
      async sendWhatsAppText(to, body, dryRun) {
        if (opts.failWhatsApp) {
          throw new Error("Simulated Meta 500 error");
        }
        waSent.push({ to, body, dryRun });
        return { ok: true, skipped: Boolean(dryRun), reason: dryRun ? "dryRun" : undefined };
      },
      async sendWhatsAppButtons(to, bodyText, buttons, dryRun) {
        waButtonsSent.push({ to, bodyText, buttons, dryRun });
        return { ok: true, skipped: Boolean(dryRun), reason: dryRun ? "dryRun" : undefined };
      },
      async sendWhatsAppImage(to, imageUrl, caption, dryRun) {
        waImagesSent.push({ to, imageUrl, caption, dryRun });
        return { ok: true, skipped: Boolean(dryRun), reason: dryRun ? "dryRun" : undefined };
      },
      async sendWhatsAppTemplate(to, templateName, languageCode, bodyParams, dryRun) {
        waTemplatesSent.push({ to, templateName, languageCode, bodyParams, dryRun });
        return { ok: true, skipped: Boolean(dryRun), reason: dryRun ? "dryRun" : undefined };
      },
      async sendWhatsAppAudio(to, audioBuffer, dryRun) {
        waAudioSent.push({ to, bytes: audioBuffer.byteLength, dryRun });
        return { ok: true, skipped: Boolean(dryRun), reason: dryRun ? "dryRun" : undefined };
      },
      async synthesizeWhatsAppTamilMp3() {
        return Buffer.from("ID3_MOCK_MP3_BYTES");
      },
      async sendMetaConversion(payload) {
        capiSent.push(payload);
        return {
          ok: true,
          skipped: Boolean(payload.dryRun),
          eventId: payload.eventId || "ev_test",
          eventName: payload.eventName,
          actionSource: payload.actionSource || "website",
        };
      },
    },
  };
}

async function runTests() {
  const { provider, knowledge, waKnowledge, sales, metaSocial, socialReels, webVoice, waBot } = await prepareModules();

  console.log("\n[1] Phone normalisation & IST calling window");
  checkEqual("10-digit Indian mobile", sales.normalizeIndianPhone("9876543210"), "919876543210");
  checkEqual("0-prefixed mobile", sales.normalizeIndianPhone("098765 43210"), "919876543210");
  checkEqual("+91 prefixed mobile", sales.normalizeIndianPhone("+91 74066 24874"), "917406624874");
  checkEqual("reject invalid short number", sales.normalizeIndianPhone("12345"), null);
  checkEqual("mask normalized number", sales.maskPhoneNumber("919876543210"), "+91 ******3210");

  // 2026-12-15 11:00 AM IST = 05:30 UTC
  const dayIst = Date.UTC(2026, 11, 15, 5, 30, 0);
  const istDay = sales.computeIstTimeParts(dayIst, 9, 20);
  check("11:00 IST is inside 9-20 window", istDay.inCallingWindow === true);
  checkEqual("IST hour parsed accurately", istDay.hour, 11);

  // 2026-12-15 22:30 IST = 17:00 UTC
  const nightIst = Date.UTC(2026, 11, 15, 17, 0, 0);
  const istNight = sales.computeIstTimeParts(nightIst, 9, 20);
  check("22:30 IST is outside 9-20 window", istNight.inCallingWindow === false);
  const nextMorningIst = sales.computeIstTimeParts(istNight.nextWindowStartMs, 9, 20);
  checkEqual("Night order rescheduled to 09:00 IST next day", nextMorningIst.hour, 9);

  console.log("\n[2] Tamil & Tanglish customer reply intent classifier");
  checkEqual(
    "Tamil affirmative confirms",
    provider.classifyTamilCustomerReply("ஆமாம், Confirm பண்ணுங்க").outcome,
    "confirmed"
  );
  checkEqual(
    "Human request escalates cleanly before confirm",
    provider.classifyTamilCustomerReply("Manager கிட்ட பேசணும்").outcome,
    "human_handoff"
  );
  checkEqual(
    "Customer decline does not confirm",
    provider.classifyTamilCustomerReply("வேண்டாம், கேன்சல் பண்ணுங்க").outcome,
    "declined"
  );
  checkEqual(
    "Customer busy schedules callback",
    provider.classifyTamilCustomerReply("இப்போ பிஸியா இருக்கேன் அப்புறம் கூப்பிடுங்க").outcome,
    "busy"
  );
  checkEqual(
    "COD question answers helpfully without ending call",
    provider.classifyTamilCustomerReply("cod option available?", 1, {
      productSummary: "LED Tree x 1",
      approvedOrderTotal: 940,
    }).intent,
    "faq_cod"
  );
  check(
    "COD question keeps call open for confirmation",
    provider.classifyTamilCustomerReply("சிஓடி இருக்கா?", 1).isFinal === false
  );
  checkEqual(
    "Delivery timing question recognized in Tamil/English",
    provider.classifyTamilCustomerReply("Delivery எப்போ வரும்?", 1).intent,
    "faq_delivery"
  );
  check(
    "Price question quotes authoritative total",
    provider
      .classifyTamilCustomerReply("விலை எவ்வளவு?", 1, {
        productSummary: "LED Tree x 1",
        approvedOrderTotal: 940,
      })
      .replyTamil.includes("940")
  );
  checkEqual(
    "Unclear turn 1 asks polite clarification",
    provider.classifyTamilCustomerReply("ஹலோ என்ன?", 1).outcome,
    "clarify"
  );
  checkEqual(
    "Unclear turn 3 routes to unclear human review",
    provider.classifyTamilCustomerReply("ஹலோ என்ன?", 3).outcome,
    "unclear"
  );

  console.log("\n[3] Guarded Stage B paid providers stay locked at ₹0 in Stage A");
  delete process.env.VOICE_CALLS_ENABLED;
  const sarvamBlocked = await provider.getVoiceProvider("sarvam").createOutboundCall({
    callId: "c1",
    orderId: "ord-1",
    orderReference: "#ord-1",
    customerName: "Test",
    customerPhone: "919876543210",
    phoneMasked: "+91 ******3210",
    productSummary: "RC Car x 1",
    approvedOrderTotal: 999,
    currency: "INR",
  });
  checkEqual("Sarvam adapter blocked safely when VOICE_CALLS_ENABLED unset", sarvamBlocked.status, "failed");

  console.log("\n[4] Order eligibility, consent, opt-out & idempotent queue");
  const mem1 = createMemoryStore({
    orders: {
      "ord-consented-1": {
        id: "ord-consented-1",
        customerName: "Arun",
        customerPhone: "9876543210",
        customerAddress: "Sendurai, Ariyalur",
        items: [{ name: "RC Car", price: 999, qty: 1 }],
        total: 999,
        status: "new",
        callConsent: { granted: true, version: sales.VOICE_CONSENT_VERSION, consentedAt: dayIst },
        createdAt: dayIst,
      },
      "ord-noconsent-2": {
        id: "ord-noconsent-2",
        customerName: "Bala",
        customerPhone: "9876543211",
        items: [{ name: "Smart Watch", price: 1499, qty: 1 }],
        total: 1499,
        status: "new",
        callConsent: { granted: false },
        createdAt: dayIst,
      },
      "ord-optedout-3": {
        id: "ord-optedout-3",
        customerName: "Karthik",
        customerPhone: "9876543212",
        items: [{ name: "Toy Drone", price: 2499, qty: 1 }],
        total: 2499,
        status: "new",
        callConsent: { granted: true },
        createdAt: dayIst,
      },
    },
    whatsapp: {
      chats: {
        "919876543212": { profile: { optedOut: true } },
      },
    },
  });
  sales.setVoiceStorageForTests(mem1.port);

  const q1 = await sales.enqueueOrderForVoiceCall("ord-consented-1", { nowMs: dayIst });
  check("Consented order enqueues cleanly", q1.ok && q1.queued === true);
  const q1Dup = await sales.enqueueOrderForVoiceCall("ord-consented-1", { nowMs: dayIst });
  check("Duplicate enqueue is idempotent", q1Dup.ok && q1Dup.duplicate === true);

  const q2 = await sales.enqueueOrderForVoiceCall("ord-noconsent-2", { nowMs: dayIst });
  checkEqual("Missing consent blocked from calling", q2.item?.status, "no_call");
  checkEqual("Missing consent reason recorded", q2.reason, "consent_missing");

  const q3 = await sales.enqueueOrderForVoiceCall("ord-optedout-3", { nowMs: dayIst });
  checkEqual("WhatsApp STOP customer suppressed", q3.item?.status, "no_call");
  checkEqual("Opt-out suppression reason recorded", q3.reason, "customer_opted_out");

  console.log("\n[5] MockVoiceProvider state transitions & non-destructive decline/busy rules");
  const declineRes = await sales.simulateMockCallForOrder("ord-consented-1", {
    scenario: "declined",
    nowMs: dayIst,
  });
  checkEqual("Declined queue status goes to declined_review", declineRes.queueItem?.status, "declined_review");
  check("Declined call flags human handoff", declineRes.queueItem?.humanHandoffRequired === true);
  checkEqual("Declined call does NOT auto-cancel RTDB order", mem1.tree.orders["ord-consented-1"].status, "new");

  const busyRes = await sales.simulateMockCallForOrder("ord-consented-1", {
    scenario: "busy",
    nowMs: dayIst,
  });
  check("Busy on last allowed attempt escalates or schedules retry", Boolean(busyRes.queueItem?.status));
  checkEqual("Busy call leaves order status as new", mem1.tree.orders["ord-consented-1"].status, "new");

  const confirmRes = await sales.simulateMockCallForOrder("ord-consented-1", {
    scenario: "confirmed",
    sendWhatsApp: true,
    whatsappDryRun: true,
    nowMs: dayIst,
  });
  check("Confirm updates RTDB order status", confirmRes.orderUpdated === true);
  checkEqual("Order status becomes confirmed", mem1.tree.orders["ord-consented-1"].status, "confirmed");
  checkEqual("Confirmed by marked as ai_voice", mem1.tree.orders["ord-consented-1"].confirmedBy, "ai_voice");
  checkEqual("WhatsApp dry-run logged once", mem1.waSent.length, 1);
  check("WhatsApp dry-run flag preserved", mem1.waSent[0].dryRun === true);

  console.log("\n[6] Webhook event deduplication & WhatsApp failure resilience");
  const mem2 = createMemoryStore(
    {
      orders: {
        "ord-wa-fail": {
          id: "ord-wa-fail",
          customerName: "Surya",
          customerPhone: "9876543299",
          items: [{ name: "Neckband", price: 799, qty: 1 }],
          total: 799,
          status: "new",
          callConsent: { granted: true },
        },
      },
    },
    { failWhatsApp: true }
  );
  sales.setVoiceStorageForTests(mem2.port);
  await sales.enqueueOrderForVoiceCall("ord-wa-fail", { nowMs: dayIst });

  const firstHook = await sales.applyCallOutcome({
    orderId: "ord-wa-fail",
    callId: "call-wh-1",
    eventId: "evt-unique-1",
    provider: "sarvam",
    providerCallId: "sarvam-1",
    outcome: "confirmed",
    summary: "Confirmed via webhook",
    mode: "webhook",
    nowMs: dayIst,
    sendWhatsApp: true,
    whatsappDryRun: false,
  });
  check("Order confirms even when WhatsApp throws error", firstHook.orderUpdated === true);
  checkEqual("RTDB order stays confirmed despite WA failure", mem2.tree.orders["ord-wa-fail"].status, "confirmed");
  check("WhatsApp error captured on log", firstHook.callLog?.whatsappResult?.ok === false);

  const dupHook = await sales.applyCallOutcome({
    orderId: "ord-wa-fail",
    callId: "call-wh-1",
    eventId: "evt-unique-1",
    provider: "sarvam",
    providerCallId: "sarvam-1",
    outcome: "confirmed",
    summary: "Replayed duplicate webhook",
    mode: "webhook",
    nowMs: dayIst,
  });
  check("Duplicate webhook event safely ignored", dupHook.duplicate === true);

  console.log("\n[7] Kill switch & daily call cap in queue worker");
  const mem3 = createMemoryStore({
    voice: {
      config: {
        enabled: false,
        provider: "mock",
        outreachMode: "direct_call",
        dailyCallLimit: 1,
      },
    },
    orders: {
      "ord-q-1": {
        id: "ord-q-1",
        customerName: "Meena",
        customerPhone: "9876543215",
        items: [{ name: "Mixer", price: 1899, qty: 1 }],
        total: 1899,
        status: "new",
        callConsent: { granted: true },
      },
    },
  });
  sales.setVoiceStorageForTests(mem3.port);
  const pausedRun = await sales.processVoiceQueue({ nowMs: dayIst });
  check("Queue stops when kill switch is off", pausedRun.paused === true && pausedRun.reason === "kill_switch_off");

  await sales.saveVoiceConfig({ enabled: true, dailyCallLimit: 1 });
  const nightRun = await sales.processVoiceQueue({ nowMs: nightIst });
  check("Queue pauses outside IST hours", nightRun.paused === true && nightRun.reason === "outside_ist_calling_hours");

  const activeRun = await sales.processVoiceQueue({ nowMs: dayIst });
  checkEqual("Queue processes 1 order up to daily cap", activeRun.processed, 1);
  checkEqual("Queued order updated to confirmed", mem3.tree.orders["ord-q-1"].status, "confirmed");

  const cappedRun = await sales.processVoiceQueue({ nowMs: dayIst });
  check("Daily cap blocks extra calls once reached", cappedRun.paused === true && cappedRun.reason === "daily_call_limit_reached");

  console.log("\n[8] WhatsApp Tamil Voice-Note Order Confirmation");
  const mem4 = createMemoryStore({
    orders: {
      "ord-wa-voice-1": {
        id: "ord-wa-voice-1",
        customerName: "Stephen",
        customerPhone: "7406624874",
        items: [{ name: "LED Elder Tree", price: 940, qty: 1 }],
        total: 940,
        status: "new",
        callConsent: { granted: true },
        createdAt: dayIst,
      },
    },
  });
  sales.setVoiceStorageForTests(mem4.port);

  const startedWa = await sales.startWhatsAppVoiceOrderSession("ord-wa-voice-1", "917406624874", false);
  check("WhatsApp Voice session sends opening Tamil audio & text", startedWa.ok && mem4.waAudioSent.length === 1 && mem4.waSent.length === 1);
  checkEqual("WhatsApp Voice session activates for phone", mem4.tree.voice.whatsappSessions["917406624874"].active, true);

  const codTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "917406624874",
    customerText: "COD இருக்கா?",
    dryRun: false,
  });
  check("COD voice-note question keeps session open & sends Tamil audio", codTurn.handled && !codTurn.finalized && mem4.waAudioSent.length === 2);

  const confirmTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "917406624874",
    customerText: "ஆமாம் Confirm பண்ணுங்க",
    dryRun: false,
  });
  check("Affirmative Tamil voice note finalizes confirmation", confirmTurn.handled && confirmTurn.finalized);
  checkEqual("Order updated to confirmed via WhatsApp Voice", mem4.tree.orders["ord-wa-voice-1"].status, "confirmed");
  checkEqual("WhatsApp Voice session cleared after completion", mem4.tree.voice.whatsappSessions["917406624874"], null);
  checkEqual("Tamil audio sent for all 3 WhatsApp voice turns", mem4.waAudioSent.length, 3);

  console.log("\n[9] Trial Real Mobile Providers (Bolna AI & Exotel)");
  delete process.env.VOICE_CALLS_ENABLED;
  const bolnaBlocked = await provider.getVoiceProvider("bolna").createOutboundCall({
    callId: "c_b1",
    orderId: "ord-wa-voice-1",
    orderReference: "#ord-wa-v",
    customerName: "Stephen",
    customerPhone: "917406624874",
    phoneMasked: "+91 ******4874",
    productSummary: "LED Elder Tree",
    approvedOrderTotal: 940,
    currency: "INR",
  });
  check("Bolna blocked safely when VOICE_CALLS_ENABLED unset", bolnaBlocked.status === "failed");

  const origFetch = globalThis.fetch;
  const capturedCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    capturedCalls.push({ url: target, body: init.body ? String(init.body) : "" });
    if (target.includes("api.bolna.ai/call")) {
      return { ok: true, status: 200, json: async () => ({ execution_id: "bolna_exec_991" }) };
    }
    if (target.includes("Calls/connect.json")) {
      return { ok: true, status: 200, json: async () => ({ Call: { Sid: "exo_sid_882", Status: "queued" } }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  process.env.VOICE_CALLS_ENABLED = "true";
  process.env.BOLNA_API_KEY = "stub_bolna_key";
  process.env.BOLNA_AGENT_ID = "stub_agent_1";
  const bolnaDispatch = await sales.dispatchRealMobileVoiceCall("ord-wa-voice-1", {
    provider: "bolna",
    overridePhone: "7406624874",
    nowMs: dayIst,
  });
  check(
    "Bolna trial dispatches E.164 +91 call, address, channel & maps execution_id",
    Boolean(
      bolnaDispatch.ok &&
        bolnaDispatch.providerCallId === "bolna_exec_991" &&
        capturedCalls[0]?.body.includes("+917406624874") &&
        capturedCalls[0]?.body.includes("customer_address") &&
        capturedCalls[0]?.body.includes("order_channel") &&
        mem4.tree.voice.calls["bolna_exec_991"]?.orderId === "ord-wa-voice-1"
    ),
    JSON.stringify(bolnaDispatch)
  );

  process.env.EXOTEL_ACCOUNT_SID = "yagasid1";
  process.env.EXOTEL_API_KEY = "exokey";
  process.env.EXOTEL_API_TOKEN = "exotok";
  process.env.EXOTEL_CALLER_ID = "08047111111";
  process.env.EXOTEL_FLOW_URL = "http://my.exotel.com/yagasid1/exoml/start_voice/101";
  const exotelDispatch = await sales.dispatchRealMobileVoiceCall("ord-wa-voice-1", {
    provider: "exotel",
    overridePhone: "7406624874",
    nowMs: dayIst,
  });
  check(
    "Exotel trial dispatches connect.json & maps CallSid",
    Boolean(
      exotelDispatch.ok &&
        exotelDispatch.providerCallId === "exo_sid_882" &&
        capturedCalls[1]?.url.includes("/Accounts/yagasid1/Calls/connect.json") &&
        mem4.tree.voice.calls["exo_sid_882"]?.orderId === "ord-wa-voice-1"
    ),
    JSON.stringify(exotelDispatch)
  );

  delete process.env.VOICE_CALLS_ENABLED;
  delete process.env.BOLNA_API_KEY;
  delete process.env.BOLNA_AGENT_ID;
  delete process.env.EXOTEL_ACCOUNT_SID;
  delete process.env.EXOTEL_API_KEY;
  delete process.env.EXOTEL_API_TOKEN;
  delete process.env.EXOTEL_CALLER_ID;
  delete process.env.EXOTEL_FLOW_URL;
  globalThis.fetch = origFetch;

  console.log("\n[10] Live voice catalog lookup, sales prompt & master dossier");
  const salesPrompt = knowledge.buildYagaSalesSystemPrompt();
  check(
    "Sales prompt includes Sendurai trust anchor, L.A.E.C. closing, buyer persona & all 3 live tools",
    salesPrompt.includes("Sendurai") &&
      salesPrompt.includes("lookup_yaga_catalog") &&
      salesPrompt.includes("send_whatsapp_product_live") &&
      salesPrompt.includes("update_or_confirm_order") &&
      salesPrompt.includes("check_order_status") &&
      salesPrompt.includes("{customer_phone}") &&
      salesPrompt.includes("{customer_address}") &&
      salesPrompt.includes("{customer_history}") &&
      salesPrompt.includes("{delivery_eta}") &&
      salesPrompt.includes("{order_channel}") &&
      salesPrompt.includes("L.A.E.C.") &&
      salesPrompt.includes("{customer_name}") &&
      salesPrompt.includes("{order_total}")
  );

  const mockCatalog = {
    loadedAt: Date.now(),
    hotDeals: [
      {
        id: "hd-earbuds-1",
        source: "hot_deals",
        division: "hot_deals",
        name: "CMF Neckband Pro",
        category: "Earbuds",
        description: "50dB ANC fast charge Bluetooth neckband",
        price: 399,
        mrp: 999,
        hasImage: true,
        imageVersion: "7",
        url: "https://yagagroup.vercel.app/yaga-hot-deals?category=Earbuds",
      },
      {
        id: "hd-charger-2",
        source: "hot_deals",
        division: "hot_deals",
        name: "Treams 20W Fast Charger",
        category: "Chargers",
        description: "Type-C PD fast adapter",
        price: 599,
        mrp: 899,
        url: "https://yagagroup.vercel.app/yaga-hot-deals?category=Chargers",
      },
    ],
    wholesale: [
      {
        id: "ws-cable-1",
        source: "wholesale",
        division: "wholesale",
        name: "Treams Fast Cable Pack",
        category: "Cables",
        price: 75,
        moq: 20,
        url: "https://yagagroup.vercel.app/yagawholesale?category=Cables",
      },
    ],
    supabaseCatalog: [],
    allProducts: [],
    hotDealsCategories: [
      { name: "Earbuds", count: 1 },
      { name: "Chargers", count: 1 },
    ],
    wholesaleCategories: [{ name: "Cables", count: 1 }],
  };
  mockCatalog.allProducts = [...mockCatalog.hotDeals, ...mockCatalog.wholesale];

  const stubRules = [
    { id: "r1", text: "Push Audio Kit Rs.1,199 upsell for free delivery.", active: true, updatedAt: Date.now() },
  ];

  const productHit = await knowledge.answerVoiceCatalogToolQuery(
    { query: "CMF Neckband price enna?" },
    { loadKnowledge: async () => mockCatalog, loadRules: async () => stubRules }
  );
  check(
    "Catalog tool returns exact CMF Neckband price, savings, free-delivery upsell & owner rules",
    Boolean(
      productHit.exactMatch &&
        productHit.products[0]?.name === "CMF Neckband Pro" &&
        productHit.products[0]?.priceInr === 399 &&
        productHit.products[0]?.savingsInr === 600 &&
        productHit.upsellHint.includes("₹100+") &&
        productHit.ownerRules.length === 1
    ),
    JSON.stringify(productHit)
  );

  const companyHit = await knowledge.answerVoiceCatalogToolQuery(
    { query: "Yaga store address enga irukku?" },
    { loadKnowledge: async () => mockCatalog, loadRules: async () => stubRules }
  );
  check(
    "Catalog tool detects company topic & returns Sendurai showroom facts",
    companyHit.topic === "company" && companyHit.companyFacts.includes("Sendurai"),
    JSON.stringify(companyHit)
  );

  const missingHit = await knowledge.answerVoiceCatalogToolQuery(
    { query: "iPhone 17 Ultra Gold" },
    { loadKnowledge: async () => mockCatalog, loadRules: async () => stubRules }
  );
  check(
    "Catalog tool refuses to fabricate unmatched products",
    !missingHit.exactMatch && missingHit.voiceAnswerHint.includes("DO NOT invent"),
    JSON.stringify(missingHit)
  );

  const dossier = knowledge.buildYagaMasterKnowledgeDocument(mockCatalog, stubRules);
  check(
    "Master dossier includes all divisions, FAQs, bundles, digital packages & active items",
    dossier.includes("YAGA DIGITAL NEXUS") &&
      dossier.includes("Cash on Delivery") &&
      dossier.includes("CMF Neckband Pro") &&
      dossier.includes("Audio Kit")
  );

  console.log("\n[11] Phase 3 live WhatsApp product beam & live order add/confirm");
  const beamedImages = [];
  const beamedTexts = [];
  const beamImgRes = await knowledge.sendVoiceProductToWhatsAppLive(
    { phone: "7406624874", productQuery: "CMF Neckband" },
    {
      loadKnowledge: async () => mockCatalog,
      sendImage: async (to, imageUrl, caption) => {
        beamedImages.push({ to, imageUrl, caption });
        return { ok: true, skipped: false };
      },
      sendText: async (to, body) => {
        beamedTexts.push({ to, body });
        return { ok: true, skipped: false };
      },
    }
  );
  check(
    "Live WhatsApp product beam sends /api/meta/image photo & MRP savings caption",
    Boolean(
      beamImgRes.ok &&
        beamImgRes.sent &&
        beamImgRes.sentType === "image" &&
        beamedImages[0]?.to === "917406624874" &&
        beamedImages[0]?.imageUrl.includes("/api/meta/image/hd-earbuds-1?v=7") &&
        beamedImages[0]?.caption.includes("Save ₹600")
    ),
    JSON.stringify(beamImgRes)
  );

  const bundleResolved = await knowledge.resolveVoiceCatalogItemForAction("Audio Kit", {
    loadKnowledge: async () => mockCatalog,
  });
  check(
    "Action catalog resolver resolves Audio Kit bundle at Rs.1199",
    bundleResolved?.priceInr === 1199 && bundleResolved?.savingsInr === 500,
    JSON.stringify(bundleResolved)
  );

  const mem5 = createMemoryStore({
    orders: {
      "ord-combo-up-1": {
        id: "ord-combo-up-1",
        customerName: "Prakhasham",
        customerPhone: "7406624874",
        status: "new",
        total: 399,
        items: [{ name: "CMF Neckband Pro", qty: 1, price: 399 }],
      },
    },
  });
  sales.setVoiceStorageForTests(mem5.port);

  const rejectMissingProd = await sales.applyVoiceOrderAddOrConfirm({
    action: "add_item",
    orderId: "ord-combo-up-1",
  });
  check(
    "Order tool rejects add_item without backend-verified catalog item",
    !rejectMissingProd.ok && rejectMissingProd.reason === "verified_catalog_product_required"
  );

  const addConfirmRes = await sales.applyVoiceOrderAddOrConfirm({
    action: "add_and_confirm",
    orderId: "ord-combo-up-1",
    customerPhone: "7406624874",
    product: { id: "hd-charger-2", name: "Treams 20W Fast Charger", priceInr: 599 },
    quantity: 1,
    sendWhatsApp: true,
    whatsappDryRun: false,
    nowMs: dayIst,
  });
  check(
    "Order tool appends verified item, updates total to 998, unlocks Free Shipping, confirms & sends WA",
    Boolean(
      addConfirmRes.ok &&
        addConfirmRes.orderStatus === "confirmed" &&
        addConfirmRes.totalInr === 998 &&
        addConfirmRes.freeShippingUnlocked === true &&
        addConfirmRes.whatsappSent === true &&
        mem5.tree.orders["ord-combo-up-1"]?.status === "confirmed" &&
        mem5.tree.orders["ord-combo-up-1"]?.confirmedBy === "ai_voice" &&
        mem5.tree.orders["ord-combo-up-1"]?.items?.length === 2
    ),
    JSON.stringify(addConfirmRes)
  );

  console.log("\n[12] Delivery ETA, buying guides, VIP memory & check_order_status tool");
  checkEqual(
    "Sendurai pincode gets 1-2 day express ETA",
    knowledge.estimateIndiaDeliveryEta("Sendurai 624403").etaWindow,
    "1–2 working days"
  );
  checkEqual(
    "Chennai pincode gets 1-3 day TN ETA",
    knowledge.estimateIndiaDeliveryEta("Chennai 600001").etaWindow,
    "1–3 working days"
  );
  checkEqual(
    "Bengaluru pincode gets 2-4 day South India ETA",
    knowledge.estimateIndiaDeliveryEta("Bengaluru 560001").etaWindow,
    "2–4 working days"
  );
  checkEqual(
    "Mumbai pincode gets 4-6 day Pan-India ETA",
    knowledge.estimateIndiaDeliveryEta("Mumbai 400001").etaWindow,
    "4–6 working days"
  );

  const specCheck = await knowledge.answerVoiceCatalogToolQuery(
    { query: "CMF Neckband bluetooth charging specs", pincodeOrAddress: "Chennai 600001" },
    { loadKnowledge: async () => mockCatalog, loadRules: async () => stubRules }
  );
  check(
    "Catalog tool returns audio buying guide, TN delivery ETA & controlled negotiation tip",
    Boolean(
      specCheck.buyingGuide?.title.includes("Audio") &&
        specCheck.deliveryEta?.etaWindow === "1–3 working days" &&
        specCheck.negotiationTip.includes("Rs.60")
    ),
    JSON.stringify(specCheck)
  );

  const mem6 = createMemoryStore({
    orders: {
      "ord-hist-old-1": {
        id: "ord-hist-old-1",
        customerName: "Prakhasham",
        customerPhone: "7406624874",
        customerAddress: "Sendurai 624403",
        status: "delivered",
        total: 499,
        createdAt: dayIst - 86_400_000 * 5,
        items: [{ name: "Power Bank", qty: 1, price: 499 }],
      },
      "ord-hist-old-2": {
        id: "ord-hist-old-2",
        customerName: "Prakhasham",
        customerPhone: "7406624874",
        customerAddress: "Sendurai 624403",
        status: "confirmed",
        total: 399,
        createdAt: dayIst - 86_400_000 * 2,
        items: [{ name: "CMF Neckband Pro", qty: 1, price: 399 }],
      },
      "ord-hist-curr-3": {
        id: "ord-hist-curr-3",
        customerName: "Prakhasham",
        customerPhone: "7406624874",
        customerAddress: "Sendurai 624403",
        status: "new",
        total: 1199,
        createdAt: dayIst,
        items: [{ name: "Audio Kit", qty: 1, price: 1199 }],
      },
    },
    whatsapp: {
      chats: {
        "917406624874": {
          profile: { lastCategory: "Earbuds" },
        },
      },
    },
  });
  sales.setVoiceStorageForTests(mem6.port);

  const vipMem = await sales.buildCustomerVoiceMemory({
    phone: "7406624874",
    currentOrderId: "ord-hist-curr-3",
    address: "Sendurai 624403",
  });
  check(
    "Customer voice memory recognizes VIP repeat buyer, WhatsApp interest & express ETA",
    Boolean(
      vipMem.previousOrdersCount === 2 &&
        vipMem.historySummary.includes("VIP repeat buyer") &&
        vipMem.historySummary.includes("Earbuds") &&
        vipMem.deliveryEtaSummary.includes("1–2 working days")
    ),
    JSON.stringify(vipMem)
  );

  const orderLookup = await sales.lookupCustomerOrdersForVoice({ phone: "7406624874" });
  check(
    "Order status lookup returns newest-first matching orders with Tamil status",
    Boolean(
      orderLookup.ok &&
        orderLookup.foundCount === 3 &&
        orderLookup.orders[0]?.orderId === "ord-hist-curr-3" &&
        orderLookup.orders[1]?.statusTamil.includes("Confirmed")
    ),
    JSON.stringify(orderLookup)
  );

  console.log("\n[13] End-to-end automated Lead Intake, Instant Bolna Call, Night Queue & Lead Webhook Sync");
  const wholesaleGreeting = provider.buildTamilGreetingPrompt({
    customerName: "Arun",
    productSummary: "Wholesale Bulk Charger Enquiry",
    approvedOrderTotal: 0,
    leadType: "wholesale_qualify",
    shopName: "Arun Mobiles",
  });
  check(
    "Wholesale greeting adapts cleanly with shop name & bulk query",
    wholesaleGreeting.includes("Arun Mobiles") && wholesaleGreeting.includes("மொத்த விலை"),
    wholesaleGreeting
  );
  checkEqual(
    "inferVoiceLeadType detects digital enquiry",
    sales.inferVoiceLeadType({ division: "digital", productSummary: "Company Website" }),
    "digital_qualify"
  );

  const mem7 = createMemoryStore({
    voice: {
      config: {
        enabled: true,
        provider: "bolna",
        outreachMode: "direct_call",
        callingHoursIst: { start: 9, end: 20 },
        maxAttempts: 2,
        retryDelayMinutes: 30,
        dailyCallLimit: 10,
        autoWhatsAppOnConfirm: true,
        whatsappDryRun: false,
      },
    },
    leads: {
      "lead-ws-101": {
        leadId: "lead-ws-101",
        page: "wholesale",
        division: "wholesale",
        name: "Arun Kumar",
        mobile: "7406624874",
        address: "Madurai 625001",
        shopName: "Arun Mobiles",
        source: "instagram",
        consent: true,
        status: "new",
        createdAt: dayIst,
      },
    },
  });
  sales.setVoiceStorageForTests(mem7.port);

  const leadCallsCaptured = [];
  const origFetch7 = globalThis.fetch;
  provider.clearBolnaWalletCacheForTests();
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.endsWith("/me")) {
      return { ok: true, status: 200, json: async () => ({ wallet: 500 }) };
    }
    if (target.includes("api.bolna.ai/call")) {
      leadCallsCaptured.push({ url: target, body: String(init?.body || "") });
      return { ok: true, status: 200, json: async () => ({ execution_id: "bolna_lead_exec_777" }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  process.env.VOICE_CALLS_ENABLED = "true";
  process.env.BOLNA_API_KEY = "stub_bolna_key";
  process.env.BOLNA_AGENT_ID = "stub_agent_1";
  process.env.OWNER_WHATSAPP_PHONE = "917406624874";

  const instantLeadRes = await sales.enqueueLeadForVoiceCall(
    { leadId: "lead-ws-101" },
    { nowMs: dayIst, tryInstantDispatch: true }
  );
  check(
    "Wholesale lead instantly triggers Bolna call inside IST window with lead_type=wholesale_qualify",
    Boolean(
      instantLeadRes.ok &&
        instantLeadRes.instantDispatched === true &&
        instantLeadRes.providerCallId === "bolna_lead_exec_777" &&
        leadCallsCaptured[0]?.body.includes("wholesale_qualify") &&
        leadCallsCaptured[0]?.body.includes("Arun Mobiles") &&
        mem7.tree.voice.calls["bolna_lead_exec_777"]?.orderId === "lead_lead-ws-101"
    ),
    JSON.stringify(instantLeadRes)
  );

  const dupLeadRes = await sales.enqueueLeadForVoiceCall(
    { leadId: "lead-ws-101" },
    { nowMs: dayIst, tryInstantDispatch: true }
  );
  check(
    "Duplicate lead intake is idempotent & does not double-dial",
    dupLeadRes.duplicate === true && dupLeadRes.instantDispatched === false && leadCallsCaptured.length === 1
  );

  const nightLeadRes = await sales.enqueueLeadForVoiceCall(
    {
      leadId: "lead-night-202",
      name: "Karthik",
      phone: "9876543210",
      address: "Chennai 600001",
      division: "digital",
      productSummary: "Company Website Rs.6,999",
      consent: true,
    },
    { nowMs: nightIst, tryInstantDispatch: true }
  );
  check(
    "Night lead after 8 PM IST skips instant dial & schedules cleanly for 9:00 AM IST",
    Boolean(
      nightLeadRes.ok &&
        nightLeadRes.queued &&
        nightLeadRes.instantDispatched === false &&
        nightLeadRes.reason === "scheduled_for_ist_window" &&
        mem7.tree.leads["lead-night-202"]?.voiceQueueId === "lead_lead-night-202"
    ),
    JSON.stringify(nightLeadRes)
  );

  const leadWebhookConfirm = await sales.applyCallOutcome({
    orderId: "lead_lead-ws-101",
    callId: "vc_lead_test_1",
    eventId: "ev_lead_confirm_1",
    provider: "bolna",
    providerCallId: "bolna_lead_exec_777",
    outcome: "confirmed",
    summary: "Buyer confirmed 20 pcs Treams chargers bulk COD",
    customerIntent: "lead_converted",
    mode: "webhook",
    nowMs: dayIst + 60000,
    whatsappDryRun: false,
  });
  check(
    "Lead webhook outcome updates leads/{leadId} to converted & alerts owner on WhatsApp",
    Boolean(
      leadWebhookConfirm.ok &&
        leadWebhookConfirm.newOrderStatus === "converted" &&
        mem7.tree.leads["lead-ws-101"]?.status === "converted" &&
        mem7.waSent.some((m) => m.to === "917406624874" && m.body.includes("Lead Converted"))
    ),
    JSON.stringify({ leadWebhookConfirm, waSent: mem7.waSent, lead: mem7.tree.leads["lead-ws-101"] })
  );

  delete process.env.VOICE_CALLS_ENABLED;
  delete process.env.BOLNA_API_KEY;
  delete process.env.BOLNA_AGENT_ID;
  delete process.env.OWNER_WHATSAPP_PHONE;
  globalThis.fetch = origFetch7;

  console.log("\n[14] Live Bolna wallet balance, webhook cost capture, low-credit guard & stale call reconciler");
  checkEqual(
    "extractProviderCallCost parses Bolna total_cost cleanly",
    provider.extractProviderCallCost({ total_cost: 8.25 }),
    8.25
  );
  const parsedTurns = provider.parseBolnaTranscriptText("assistant: வணக்கம்\nuser: ஆமாம் confirm பண்ணுங்க");
  check(
    "parseBolnaTranscriptText separates assistant vs customer turns",
    parsedTurns.length === 2 && parsedTurns[0].speaker === "agent" && parsedTurns[1].speaker === "customer",
    JSON.stringify(parsedTurns)
  );
  const safeAgentPromptTranscript = provider.inferOutcomeFromProviderPayload("bolna", {
    status: "completed",
    transcript: "assistant: ஆமாம் சொல்லுங்க, இல்லனா COD கேளுங்க.\nuser: அப்புறம் பாப்போம்",
  });
  check(
    "inferOutcomeFromProviderPayload ignores agent's own ஆமாம் prompt & classifies only user line",
    safeAgentPromptTranscript?.outcome !== "confirmed",
    JSON.stringify(safeAgentPromptTranscript)
  );

  const mem8 = createMemoryStore({
    voice: {
      config: {
        enabled: true,
        provider: "bolna",
        outreachMode: "direct_call",
        callingHoursIst: { start: 9, end: 20 },
        maxAttempts: 2,
        dailyCallLimit: 10,
      },
      queue: {
        "ord-stale-1": {
          orderId: "ord-stale-1",
          idempotencyKey: "voice_order_confirm_ord-stale-1",
          customerName: "Surya",
          customerPhone: "917406624874",
          phoneMasked: "+91 ******4874",
          productSummary: "Earbuds x 1",
          approvedOrderTotal: 399,
          orderStatusAtQueue: "new",
          status: "calling",
          eligibilityReason: "eligible",
          consentStatus: "granted",
          attempts: 1,
          maxAttempts: 2,
          scheduledAt: dayIst - 300_000,
          lastCallId: "vc_stale_1",
          createdAt: dayIst - 300_000,
          updatedAt: dayIst - 300_000,
        },
      },
      logs: {
        vc_stale_1: {
          callId: "vc_stale_1",
          queueId: "ord-stale-1",
          orderId: "ord-stale-1",
          provider: "bolna",
          providerCallId: "bolna_exec_stale_1",
          phoneMasked: "+91 ******4874",
          customerName: "Surya",
          mode: "instant_lead",
          status: "initiated",
          durationSeconds: 0,
          summary: "Initiated",
          humanHandoffRequired: false,
          transcript: [],
          costAmount: 0,
          costCurrency: "CREDITS",
          istDateKey: sales.computeIstTimeParts(dayIst).dateKey,
          createdAt: dayIst - 300_000,
          endedAt: dayIst - 300_000,
        },
      },
    },
    orders: {
      "ord-stale-1": {
        id: "ord-stale-1",
        customerName: "Surya",
        customerPhone: "7406624874",
        status: "new",
        total: 399,
        items: [{ name: "Earbuds", qty: 1, price: 399 }],
        callConsent: { granted: true },
      },
    },
  });
  sales.setVoiceStorageForTests(mem8.port);
  provider.clearBolnaWalletCacheForTests();

  const origFetch8 = globalThis.fetch;
  let mockWalletAmount = 500;
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.endsWith("/me")) {
      return { ok: true, status: 200, json: async () => ({ wallet: mockWalletAmount }) };
    }
    if (target.includes("/executions/bolna_exec_stale_1")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: "completed",
          conversation_duration: 64,
          total_cost: 6.5,
          transcript: "assistant: வணக்கம்!\nuser: ஆமாம் confirm பண்ணுங்க சார்",
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  process.env.BOLNA_API_KEY = "stub_bolna_key";
  process.env.VOICE_CALLS_ENABLED = "true";

  const rec = await sales.reconcileStaleVoiceCalls({ staleAfterMs: 60_000, nowMs: dayIst });
  const snap8 = await sales.getVoiceAdminSnapshot(dayIst, { refreshWallet: true });
  check(
    "Stale call reconciler recovers missed webhook, saves 6.5 credits & confirms order",
    Boolean(
      rec.reconciled === 1 &&
        mem8.tree.orders["ord-stale-1"]?.status === "confirmed" &&
        mem8.tree.voice.logs.vc_stale_1?.costAmount === 6.5 &&
        snap8.walletStatus?.walletCredits === 500 &&
        snap8.stats.creditsUsedToday === 6.5 &&
        snap8.stats.creditsUsedTotal === 6.5
    ),
    JSON.stringify({ rec, stats: snap8.stats, wallet: snap8.walletStatus, log: mem8.tree.voice.logs.vc_stale_1 })
  );

  mockWalletAmount = 5;
  await sales.saveVoiceConfig({ outreachMode: "direct_call" });
  provider.clearBolnaWalletCacheForTests();
  const lowCreditLead = await sales.enqueueLeadForVoiceCall(
    { leadId: "lead-low-bal", name: "Test", phone: "7406624874", consent: true },
    { nowMs: dayIst, tryInstantDispatch: true }
  );
  check(
    "Low-credit guard safely pauses instant dispatch when Bolna wallet < 10 credits",
    lowCreditLead.instantDispatched === false && lowCreditLead.instantReason === "bolna_low_credits",
    JSON.stringify(lowCreditLead)
  );

  console.log("\n[14] WhatsApp-Voice-First gate, willingness auto-call & Phase 1 CRM Follow-Ups");
  let bolnaDialCount = 0;
  mockWalletAmount = 450;
  process.env.BOLNA_AGENT_ID = "stub_agent_1";
  provider.clearBolnaWalletCacheForTests();
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.endsWith("/me")) {
      return { ok: true, status: 200, json: async () => ({ wallet: mockWalletAmount }) };
    }
    if (target.endsWith("/call")) {
      bolnaDialCount += 1;
      return { ok: true, status: 200, json: async () => ({ execution_id: `bolna_promo_${bolnaDialCount}` }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const mem9 = createMemoryStore({
    voice: {
      config: {
        enabled: true,
        provider: "bolna",
        outreachMode: "whatsapp_first",
        highValueAutoCallMinInr: 2000,
        responseCallDelayMinutes: 0,
        autoVoiceOnWaEnquiry: true,
        callOnAnyWaResponse: false,
        waInitTemplateName: "yaga_voice_intro_v1",
        slaHours: 2,
        callingHoursIst: { start: 9, end: 20 },
        dailyCallLimit: 25,
        whatsappDryRun: false,
      },
    },
    whatsapp: {
      chats: {
        "919876543221": {
          profile: {
            waId: "919876543221",
            name: "Kavitha",
            lastInboundAt: dayIst - 3600_000,
            lastMessage: "Price details please",
          },
          messages: {
            m1: { direction: "in", text: "Price details please", timestamp: dayIst - 3600_000 },
          },
        },
      },
    },
    orders: {
      "ord-small-retail": {
        id: "ord-small-retail",
        customerName: "Suresh",
        customerPhone: "9876543222",
        items: [{ name: "Neon Lighter", price: 399, qty: 1 }],
        total: 399,
        status: "new",
        callConsent: { granted: true },
        createdAt: dayIst - 3 * 3600_000,
      },
    },
    team: {
      t1: { name: "Priya", role: "Telecaller", status: "active" },
    },
  });
  sales.setVoiceStorageForTests(mem9.port);

  // 14a: Lead WITH open <24h WA chat -> sends Tamil Voice Note #1 immediately & does NOT dial Bolna cold
  const waLead = await sales.enqueueLeadForVoiceCall(
    {
      leadId: "lead-wa-open-1",
      name: "Kavitha",
      phone: "9876543221",
      page: "wholesale",
      interest: "Wholesale Gift Set 25 pcs",
      consent: true,
    },
    { nowMs: dayIst, tryInstantDispatch: true }
  );
  check(
    "Open <24h WA lead receives Tamil voice recording first and skips cold Bolna call",
    waLead.instantDispatched === false &&
      waLead.item?.status === "awaiting_wa_response" &&
      waLead.waOutreachSent === true &&
      mem9.waAudioSent.length === 1 &&
      mem9.waButtonsSent.length === 1 &&
      bolnaDialCount === 0,
    JSON.stringify({ waLead, audio: mem9.waAudioSent.length, bolnaDialCount })
  );

  // 14b: Cold Website Order (NO <24h WA chat) -> sends Meta Utility Template, still 0 Bolna calls
  const tplOrder = await sales.enqueueOrderForVoiceCall("ord-small-retail", {
    nowMs: dayIst,
    dispatchWhatsAppFirst: true,
  });
  check(
    "Cold website order outside 24h window sends Utility Template & holds Bolna dial",
    tplOrder.item?.status === "awaiting_wa_template" &&
      mem9.waTemplatesSent.length === 1 &&
      mem9.waTemplatesSent[0].templateName === "yaga_voice_intro_v1" &&
      bolnaDialCount === 0,
    JSON.stringify({ status: tplOrder.item?.status, templates: mem9.waTemplatesSent.length, bolnaDialCount })
  );

  // 14c: Customer replies "just checking" -> keeps nurturing at ₹0, 0 Bolna calls
  const coldReply = await sales.handleWhatsAppEngagementForCustomer({
    waId: "919876543221",
    customerText: "just checking options",
    nowMs: dayIst + 60_000,
  });
  check(
    "Browsing reply stays in WA without triggering paid Bolna call",
    coldReply.handled === false && coldReply.decision === "keep_nurturing" && bolnaDialCount === 0,
    JSON.stringify(coldReply)
  );

  // 14d: Retail < ₹2,000 confirms cleanly on WA -> confirmed at ₹0 without Bolna call
  const zeroCostConfirm = await sales.handleWhatsAppEngagementForCustomer({
    waId: "919876543222",
    customerText: "ஆமாம் confirm பண்ணுங்க",
    interactiveId: "vo_confirm",
    dryRun: false,
    nowMs: dayIst + 120_000,
  });
  check(
    "Small retail confirm (< ₹2000) closes at ₹0 on WhatsApp without burning Bolna call",
    zeroCostConfirm.handled === true &&
      zeroCostConfirm.decision === "close_zero_cost" &&
      zeroCostConfirm.zeroCostConfirmed === true &&
      mem9.tree.orders["ord-small-retail"]?.status === "confirmed" &&
      bolnaDialCount === 0,
    JSON.stringify({ zeroCostConfirm, bolnaDialCount })
  );

  // 14e: Warm lead shows closing willingness ("final price & bulk rate?") -> auto-promotes & dials Bolna!
  const hotReply = await sales.handleWhatsAppEngagementForCustomer({
    waId: "919876543221",
    customerText: "Final price and bulk wholesale rate என்ன வரும்?",
    nowMs: dayIst + 180_000,
  });
  check(
    "Warm wholesale willingness triggers automatic Bolna mobile call",
    hotReply.handled === true &&
      hotReply.decision === "promote_to_call" &&
      hotReply.callDispatched === true &&
      bolnaDialCount === 1,
    JSON.stringify({ hotReply, bolnaDialCount })
  );

  // 14f: Phase 1 Follow-Up metadata save + Customer 360 Timeline aggregation + SLA Overdue surfacing
  await sales.updateFollowUpMeta({
    phone: "919876543221",
    queueId: "lead_lead-wa-open-1",
    leadId: "lead-wa-open-1",
    assignedTo: "Priya",
    nextFollowUpAt: dayIst - 60_000,
    staffNote: "Customer wants 25 gift sets quote at 5 PM",
    nowMs: dayIst + 240_000,
  });
  const snap9 = await sales.getVoiceAdminSnapshot(dayIst + 300_000);
  const c360 = await sales.getCustomer360Timeline("9876543221");
  const kavithaFu = snap9.followUps.find((f) => f.phone === "919876543221");
  check(
    "Phase 1 CRM Follow-Up metadata, SLA overdue detection & Customer 360 timeline work end-to-end",
    Boolean(
      kavithaFu &&
        kavithaFu.assignedTo === "Priya" &&
        kavithaFu.slaOverdue === true &&
        kavithaFu.bucket === "sla_overdue" &&
        c360 &&
        c360.leadsCount === 1 &&
        c360.waMessagesCount >= 1 &&
        c360.voiceCallsCount >= 1 &&
        c360.timeline.some((e) => e.channel === "staff_note")
    ),
    JSON.stringify({ kavithaFu, c360Counts: c360 && { leads: c360.leadsCount, wa: c360.waMessagesCount, calls: c360.voiceCallsCount } })
  );

  console.log("\n[15] Smart IST 'Call Me Tomorrow' & Scheduled Auto-Callback");
  const cbTomorrow = provider.parseRequestedCallbackIstMs("Call me tomorrow", dayIst);
  const cbTomorrowEve = provider.parseRequestedCallbackIstMs("நாளை மாலை கால் பண்ணுங்க", dayIst);
  const cbRel2h = provider.parseRequestedCallbackIstMs("after 2 hours", dayIst);
  const cbPlainBusy = provider.parseRequestedCallbackIstMs("busy now", dayIst);
  const cbTomorrowParts = cbTomorrow ? sales.computeIstTimeParts(cbTomorrow.scheduledAtMs) : null;
  const cbTomorrowEveParts = cbTomorrowEve ? sales.computeIstTimeParts(cbTomorrowEve.scheduledAtMs) : null;
  check(
    "Callback parser maps 'tomorrow' -> 10 AM IST, 'நாளை மாலை' -> 5 PM IST & ignores plain busy",
    Boolean(
      cbTomorrow &&
        cbTomorrow.scheduledAtMs > dayIst + 12 * 3600_000 &&
        cbTomorrowParts?.hour === 10 &&
        cbTomorrowEveParts?.hour === 17 &&
        cbRel2h &&
        cbRel2h.scheduledAtMs === dayIst + 2 * 3600_000 &&
        cbPlainBusy === null
    ),
    JSON.stringify({ cbTomorrow, cbTomorrowEve, cbRel2h, cbPlainBusy })
  );

  const preTmrwDials = bolnaDialCount;
  await sales.enqueueLeadForVoiceCall(
    {
      leadId: "lead-tmrw-1",
      name: "Meenakshi",
      phone: "9876543223",
      page: "wholesale",
      interest: "Wholesale Chargers 50 pcs",
      consent: true,
    },
    { nowMs: dayIst, tryInstantDispatch: true }
  );
  const waTmrwReply = await sales.handleWhatsAppEngagementForCustomer({
    waId: "919876543223",
    customerText: "Call me tomorrow",
    nowMs: dayIst + 60_000,
  });
  check(
    "WhatsApp 'Call me tomorrow' schedules tomorrow 10 AM IST without dialing right now",
    Boolean(
      waTmrwReply.handled &&
        waTmrwReply.decision === "schedule_callback" &&
        waTmrwReply.callDispatched === false &&
        bolnaDialCount === preTmrwDials &&
        mem9.tree.voice.queue["lead_lead-tmrw-1"]?.status === "callback_requested" &&
        mem9.tree.leads["lead-tmrw-1"]?.status === "callback"
    ),
    JSON.stringify({ waTmrwReply, bolnaDialCount, preTmrwDials })
  );

  // Cron before scheduled time must NOT dial; cron AFTER tomorrow 10 AM MUST auto-dial
  const earlyCron = await sales.processVoiceQueue({ nowMs: dayIst + 3 * 3600_000 });
  const tmrw1005Ms = (waTmrwReply.scheduledAtMs || dayIst) + 5 * 60_000;
  const tmrwCron = await sales.processVoiceQueue({ nowMs: tmrw1005Ms });
  check(
    "Queue cron skips callback today and automatically dials tomorrow at 10 AM IST",
    earlyCron.processed === 0 &&
      tmrwCron.processed >= 1 &&
      tmrwCron.results.some((r) => r.orderId === "lead_lead-tmrw-1" && r.ok) &&
      bolnaDialCount === preTmrwDials + 1,
    JSON.stringify({ earlyCron, tmrwCron, bolnaDialCount })
  );

  // Bolna call outcome where customer says "நாளை 5 மணிக்கு கால் பண்ணுங்க" even at maxAttempts still arms tomorrow 5 PM
  const callCbRes = await sales.applyCallOutcome({
    orderId: "lead_lead-tmrw-1",
    callId: "vc_cb_tmrw_1",
    eventId: "ev_cb_tmrw_1",
    provider: "bolna",
    providerCallId: "bolna_cb_tmrw_1",
    outcome: "busy",
    summary: "Customer asked to call tomorrow 5 PM",
    customerIntent: "customer_callback_scheduled",
    transcript: [{ speaker: "customer", text: "நாளை 5 மணிக்கு கால் பண்ணுங்க", occurredAt: tmrw1005Ms }],
    mode: "webhook",
    nowMs: tmrw1005Ms,
  });
  const callCbParts = callCbRes.queueItem?.scheduledAt
    ? sales.computeIstTimeParts(callCbRes.queueItem.scheduledAt)
    : null;
  check(
    "Bolna transcript callback at 'நாளை 5 மணி' overrides maxAttempts & arms 5 PM tomorrow",
    Boolean(
      callCbRes.queueItem?.status === "callback_requested" &&
        callCbParts?.hour === 17 &&
        callCbRes.queueItem?.outreachStage === "call_promoted"
    ),
    JSON.stringify({ status: callCbRes.queueItem?.status, callCbParts, scheduledAt: callCbRes.queueItem?.scheduledAt })
  );

  // Admin CRM nextFollowUpAt + autoCallAtScheduled=true arms automatic cron call
  const targetAdminCallMs = tmrw1005Ms + 48 * 3600_000;
  const metaArmRes = await sales.updateFollowUpMeta({
    phone: "919876543223",
    queueId: "lead_lead-tmrw-1",
    leadId: "lead-tmrw-1",
    nextFollowUpAt: targetAdminCallMs,
    autoCallAtScheduled: true,
    staffNote: "Follow up on Friday quote",
    nowMs: tmrw1005Ms + 10_000,
  });
  check(
    "Admin autoCallAtScheduled arms voice queue scheduledAt & callback_requested cleanly",
    metaArmRes.autoCallArmed === true &&
      mem9.tree.voice.queue["lead_lead-tmrw-1"]?.scheduledAt === targetAdminCallMs &&
      mem9.tree.voice.queue["lead_lead-tmrw-1"]?.status === "callback_requested",
    JSON.stringify({ metaArmRes, q: mem9.tree.voice.queue["lead_lead-tmrw-1"] })
  );

  console.log("\n[16] WhatsApp Enquiry & Website Order -> Auto Voice Note -> Response -> 1-Hour Delayed Call");
  await sales.saveVoiceConfig({
    enabled: true,
    provider: "bolna",
    outreachMode: "whatsapp_first",
    highValueAutoCallMinInr: 2000,
    responseCallDelayMinutes: 60,
    autoVoiceOnWaEnquiry: true,
    callOnAnyWaResponse: true,
    dailyCallLimit: 25,
    whatsappDryRun: false,
  });
  const preSec16Dials = bolnaDialCount;
  const preSec16Audio = mem9.waAudioSent.length;

  // 16a: WhatsApp Enquiry arrives -> automatically sends Tamil Voice Message once per 24h (0 calls dialed)
  const waEnq = await sales.triggerAutoVoiceMessageForWhatsAppEnquiry({
    waId: "919876543230",
    customerName: "Anitha",
    enquiryText: "LED showpiece rate enna?",
    division: "hot_deals",
    dryRun: false,
    nowMs: dayIst,
  });
  const waEnqDup = await sales.triggerAutoVoiceMessageForWhatsAppEnquiry({
    waId: "919876543230",
    customerName: "Anitha",
    enquiryText: "Color options irukka?",
    division: "hot_deals",
    dryRun: false,
    nowMs: dayIst + 60_000,
  });
  check(
    "WhatsApp enquiry sends auto Tamil Voice Note once per 24h with zero immediate mobile calls",
    waEnq.sent === true &&
      waEnq.queueItem?.status === "awaiting_wa_response" &&
      waEnq.queueItem?.outreachStage === "wa_voice" &&
      mem9.waAudioSent.length === preSec16Audio + 1 &&
      waEnqDup.sent === false &&
      waEnqDup.reason === "already_sent_24h" &&
      bolnaDialCount === preSec16Dials,
    JSON.stringify({ waEnq, waEnqDup, bolnaDialCount })
  );

  // 16b: Customer responds to voice note ("Ok thank you, delivery details?") -> schedules direct call for +60 mins (NOT T=0!)
  const waRespMs = dayIst + 120_000;
  const respPromote = await sales.handleWhatsAppEngagementForCustomer({
    waId: "919876543230",
    customerText: "Ok thank you, delivery details?",
    dryRun: false,
    nowMs: waRespMs,
  });
  const cronAt30m = await sales.processVoiceQueue({ nowMs: waRespMs + 30 * 60_000 });
  const cronAt61m = await sales.processVoiceQueue({ nowMs: waRespMs + 61 * 60_000 });
  check(
    "Response schedules direct mobile call for +1 hour (no call at T=0 or T+30m, auto-dials at T+61m)",
    respPromote.handled === true &&
      respPromote.decision === "promote_to_call" &&
      respPromote.callDispatched === false &&
      respPromote.scheduledAtMs === waRespMs + 60 * 60_000 &&
      cronAt30m.processed === 0 &&
      cronAt61m.processed >= 1 &&
      bolnaDialCount === preSec16Dials + 1,
    JSON.stringify({ respPromote, cronAt30m, cronAt61m, bolnaDialCount })
  );

  // 16c: Evening response at 19:30 IST (+60m = 20:30 IST) snaps cleanly to 9:00 AM next day
  const eveningIst = Date.UTC(2026, 3, 20, 19, 30, 0) - 330 * 60 * 1000;
  const evDelayed = sales.computeDelayedCallIstMs(eveningIst, 60, { start: 9, end: 20 });
  const evParts = sales.computeIstTimeParts(evDelayed.scheduledAtMs, 9, 20);
  check(
    "1-hour delay crossing 8 PM IST snaps cleanly to 9:00 AM IST next morning",
    evParts.hour === 9 && evParts.minute === 0 && evDelayed.scheduledAtMs > eveningIst + 60 * 60_000,
    JSON.stringify({ evDelayed, evParts })
  );

  delete process.env.BOLNA_API_KEY;
  delete process.env.BOLNA_AGENT_ID;
  delete process.env.VOICE_CALLS_ENABLED;
  provider.clearBolnaWalletCacheForTests();
  globalThis.fetch = origFetch8;

  console.log("\n[17] WhatsApp Voice Test Whole-Site Catalog + Persuasive Sales Intelligence");
  const prevFetch17 = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("wholesale/products.json")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ws_neckband: {
            id: "ws_neckband",
            name: "Pro Bass Bluetooth Neckband Wholesale",
            category: "Mobile Accessories",
            price: 299,
            mrp: 799,
            moq: "10 pcs",
            status: "active",
          },
        }),
      };
    }
    if (u.includes("products.json")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          hd_earbuds: {
            id: "hd_earbuds",
            name: "YAGA Pro TWS Wireless Earbuds",
            category: "Electronics & Audio",
            price: 599,
            mrp: 1299,
            description: "ANC clear mic, 30H battery backup, Type-C fast charging",
            status: "active",
          },
          hd_tree: {
            id: "hd_tree",
            name: "LED Elder couples tree Showpiece",
            category: "Photo frame",
            price: 470,
            mrp: 880,
            hasImage: true,
            status: "active",
          },
          hd_cable: {
            id: "hd_cable",
            name: "Treams Fast Type-C Cable",
            category: "Cables",
            price: 75,
            mrp: 199,
            hasImage: true,
            status: "active",
          },
        }),
      };
    }
    if (u.includes("translate.google.com/translate_tts")) {
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Uint8Array.from([1, 2, 3, 4]).buffer,
      };
    }
    if (u.includes("translate.google.com/translate_tts")) {
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Uint8Array.from([73, 68, 51, 4]).buffer,
      };
    }
    return { ok: false, status: 404, json: async () => null };
  };
  waKnowledge.clearKnowledgeCache();

  const mem17 = createMemoryStore({
    orders: {
      "ord-sec17": {
        id: "ord-sec17",
        customerName: "Saravanan",
        customerPhone: "9876543255",
        customerAddress: "Dindigul",
        totalAmount: 470,
        status: "pending",
        items: [{ name: "LED Elder couples tree Showpiece", qty: 1, price: 470 }],
      },
    },
  });
  sales.setVoiceStorageForTests(mem17.port);

  const started17 = await sales.startWhatsAppVoiceOrderSession(
    "ord-sec17",
    undefined,
    true
  );
  const earbudsTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "வயர்லெஸ் இயர்பட்ஸ் இருக்கா? என்ன விலை?",
    dryRun: true,
  });
  const digitalTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "Website அல்லது AI reel பண்ணி தருவீங்களா?",
    dryRun: true,
  });
  const wholesaleTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "Mobile wholesale products details sollunga",
    dryRun: true,
  });
  const unstockedTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "Samsung 100W Earbuds price?",
    dryRun: true,
  });
  const bargainTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "விலை கொஞ்சம் கம்மி பண்ண முடியுமா?",
    dryRun: true,
  });
  const hesitateTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "யோசிச்சு சொல்றேன்",
    dryRun: true,
  });
  const trustTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "Quality original-ஆ இருக்குமா?",
    dryRun: true,
  });
  const tapAddBtnTurn = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "➕ FreeShip ₹75",
    interactiveId: "wv_add:hd_cable",
    dryRun: true,
  });
  const confirmTurn17 = await sales.handleWhatsAppVoiceOrderReply({
    waId: "919876543255",
    customerText: "ஆமாம் Confirm பண்ணுங்க",
    interactiveId: "wv_confirm",
    dryRun: true,
  });

  const allBtnsValid =
    mem17.waButtonsSent.length >= 6 &&
    mem17.waButtonsSent.every(
      (b) =>
        Array.isArray(b.buttons) &&
        b.buttons.length >= 2 &&
        b.buttons.length <= 3 &&
        b.buttons.every((btn) => btn.title.length > 0 && btn.title.length <= 20)
    );

  check(
    "WhatsApp Voice session answers Mobile Wholesale, honest unstocked-model alternatives, Digital Nexus, objections, exact links, multiple-choice buttons, 1-tap FreeShip add & confirms cleanly",
    started17.ok === true &&
      earbudsTurn.handled === true &&
      earbudsTurn.finalized === false &&
      /YAGA Pro TWS Wireless Earbuds/i.test(earbudsTurn.replyText || "") &&
      /599/.test(earbudsTurn.replyText || "") &&
      /Free Delivery/i.test(earbudsTurn.replyText || "") &&
      /https:\/\/yagagroup\.vercel\.app\/yaga-hot-deals\?category=/i.test(earbudsTurn.replyText || "") &&
      digitalTurn.handled === true &&
      digitalTurn.finalized === false &&
      /6,999|499|Digital Nexus/i.test(digitalTurn.replyText || "") &&
      /https:\/\/yagagroup\.vercel\.app\/digital-marketing/i.test(digitalTurn.replyText || "") &&
      wholesaleTurn.handled === true &&
      wholesaleTurn.finalized === false &&
      /Pro Bass Bluetooth Neckband Wholesale/i.test(wholesaleTurn.replyText || "") &&
      /MOQ 10 pcs/i.test(wholesaleTurn.replyText || "") &&
      /https:\/\/yagagroup\.vercel\.app\/yagawholesale\?category=/i.test(wholesaleTurn.replyText || "") &&
      unstockedTurn.handled === true &&
      unstockedTurn.finalized === false &&
      /நேரடி ஸ்டாக்ல இல்லைங்க/.test(unstockedTurn.replyText || "") &&
      /YAGA Pro TWS Wireless Earbuds/i.test(unstockedTurn.replyText || "") &&
      bargainTurn.handled === true &&
      bargainTurn.finalized === false &&
      /Treams Fast Type-C Cable/i.test(bargainTurn.replyText || "") &&
      /Free Delivery/i.test(bargainTurn.replyText || "") &&
      hesitateTurn.handled === true &&
      hesitateTurn.finalized === false &&
      trustTurn.handled === true &&
      trustTurn.finalized === false &&
      mem17.waImagesSent.length >= 1 &&
      tapAddBtnTurn.handled === true &&
      tapAddBtnTurn.outcome === "item_added" &&
      /545/.test(tapAddBtnTurn.replyText || "") &&
      mem17.tree.orders["ord-sec17"].total === 545 &&
      allBtnsValid &&
      provider.resolveCustomerHonorificTamil("Saravanan").honorific === "சார்" &&
      provider.resolveCustomerHonorificTamil("Anitha").honorific === "மேடம்" &&
      provider.buildTamilGreetingPrompt({ customerName: "Priya", productSummary: "Earbuds", approvedOrderTotal: 599 }).includes("மேடம்") &&
      /ஆமாங்க\s+சார்/.test(earbudsTurn.replyText || "") &&
      !/சார்\/மேடம்/.test((earbudsTurn.replyText || "") + (hesitateTurn.replyText || "")) &&
      confirmTurn17.handled === true &&
      confirmTurn17.finalized === true &&
      confirmTurn17.outcome === "confirmed",
    JSON.stringify({
      started17Ok: started17.ok,
      earbudsReply: earbudsTurn.replyText,
      digitalReply: digitalTurn.replyText,
      wholesaleReply: wholesaleTurn.replyText,
      bargainReply: bargainTurn.replyText,
      hesitateReply: hesitateTurn.replyText,
      trustImages: mem17.waImagesSent.length,
      tapAddReply: tapAddBtnTurn.replyText,
      btnsCount: mem17.waButtonsSent.length,
      allBtnsValid,
      orderTotal: mem17.tree.orders["ord-sec17"]?.total,
      confirmOutcome: confirmTurn17.outcome,
    })
  );

  const snap17 = await sales.getVoiceAdminSnapshot();
  const funnel17 = snap17.conversionAnalytics || {};
  check(
    "WhatsApp Funnel analytics tracks objection counts, quick-reply button taps & attributed conversions",
    (funnel17.totalTurns || 0) >= 6 &&
      (funnel17.objections?.price || 0) >= 1 &&
      (funnel17.objections?.trust || 0) >= 1 &&
      (funnel17.objections?.hesitation || 0) >= 1 &&
      (funnel17.buttonTaps?.addItem || 0) >= 1 &&
      (funnel17.buttonTaps?.confirm || 0) >= 1 &&
      (funnel17.conversions?.total || 0) >= 1 &&
      (funnel17.conversions?.afterAddItem || 0) >= 1 &&
      (funnel17.conversions?.afterPhoto || 0) >= 1 &&
      (funnel17.conversions?.afterTrustObjection || 0) >= 1,
    JSON.stringify(funnel17)
  );

  waKnowledge.clearKnowledgeCache();
  globalThis.fetch = prevFetch17;

  console.log("\n[18] Lead Tier Scoring, Server-Side Meta CAPI & Meta Leadgen Webhook");
  const hotScored = sales.scoreLeadTier({
    division: "wholesale",
    leadType: "wholesale_qualify",
    shopName: "Selvam Mobiles",
    qtyBracket: "50+ pcs",
    pincode: "621714",
    ctwaClid: "ctwa_99",
  });
  const coldScored = sales.scoreLeadTier({ text: "hi" });
  const mem18 = createMemoryStore({
    "voice/config": { ...sales.DEFAULT_VOICE_CONFIG, enabled: true, outreachMode: "whatsapp_first", whatsappDryRun: false },
    orders: {
      "ord-capi-1": {
        id: "ord-capi-1",
        customerName: "Senthil",
        customerPhone: "9876543211",
        customerAddress: "Sendurai 621714",
        items: [{ productId: "p1", name: "TWS Earbuds", price: 599, qty: 1 }],
        total: 599,
        fbp: "fb.1.111",
        fbc: "fb.1.222",
        status: "new",
        callConsent: { granted: true },
        createdAt: Date.now(),
      },
    },
    leads: {},
    "voice/queue": {},
  });
  sales.setVoiceStorageForTests(mem18.port);
  await sales.enqueueOrderForVoiceCall("ord-capi-1", { nowMs: Date.now() });
  await sales.applyCallOutcome({
    orderId: "ord-capi-1",
    callId: "call-capi-1",
    eventId: "ev-capi-1",
    provider: "mock",
    providerCallId: "prov-capi-1",
    outcome: "confirmed",
    summary: "Confirmed COD order",
    whatsappDryRun: false,
  });
  const lgRes = await metaSocial.handleMetaSocialWebhookPayload(
    {
      object: "facebook",
      dryRun: true,
      entry: [
        {
          id: "pg_1",
          changes: [
            {
              field: "leadgen",
              value: {
                leadgen_id: "fb_form_777",
                ad_id: "ad_777",
                form_id: "form_wholesale",
                name: "Bala Mobiles",
                phone: "9876501234",
                city: "Ariyalur",
                shop_name: "Bala Communications",
                interest: "Wholesale chargers bulk",
              },
            },
          ],
        },
      ],
    },
    { dryRun: true }
  );
  await sales.recordLeadQualificationSignal({
    phone: "919876501234",
    leadId: "lg_fb_form_777",
    division: "wholesale",
    shopName: "Bala Communications",
    qualifiedFields: { qtyBracket: "50+ pcs", pincode: "621714" },
    attribution: { ctwaClid: "ctwa_fb_777" },
    dryRun: false,
  });
  const purchaseEv = mem18.capiSent.find((e) => e.eventName === "Purchase");
  const leadEv = mem18.capiSent.find((e) => e.eventName === "Lead");
  const snap18 = await sales.getVoiceAdminSnapshot();
  const lgFollowupRow = snap18.followUps.find((r) => r.leadId === "lg_fb_form_777");
  check(
    "Lead tiers, Meta CAPI Purchase & Qualified Lead events, and Meta Leadgen ingestion work end-to-end",
    hotScored.leadTier === "hot" &&
      hotScored.leadScore >= 75 &&
      coldScored.leadTier === "cold" &&
      coldScored.leadScore < 40 &&
      purchaseEv?.value === 599 &&
      purchaseEv?.orderId === "ord-capi-1" &&
      purchaseEv?.fbp === "fb.1.111" &&
      leadEv?.actionSource === "business_messaging" &&
      leadEv?.ctwaClid === "ctwa_fb_777" &&
      lgRes.leadsIngested === 1 &&
      lgFollowupRow?.leadTier === "hot" &&
      (lgFollowupRow?.leadScore || 0) >= 75,
    JSON.stringify({ hotScored, coldScored, purchaseEv, leadEv, lgRes, lgFollowupRow })
  );

  // [19] Public Web Voice Assistant (Speak -> Print -> Grounded AI -> Native Voice + Security)
  console.log("\n[19] Public Web Voice Assistant (Tamil/English Grounded + #report Security)");
  const taWebVoice = await webVoice.handleWebVoiceDemoTurn({
    message: "WhatsApp API Bot விலை எவ்வளவு?",
    lang: "ta",
    skipTts: true,
  });
  const seoWebVoice = await webVoice.handleWebVoiceDemoTurn({
    message: "What is the price of Google Ads and SEO setup?",
    lang: "ta",
    skipTts: true,
  });
  const blockedOwnerWeb = await webVoice.handleWebVoiceDemoTurn({
    message: "#report",
    lang: "en",
    skipTts: true,
  });
  const bundleWebVoice = await webVoice.handleWebVoiceDemoTurn({
    message: "Do you have Audio Kit combo and Cash on Delivery?",
    lang: "en",
    skipTts: true,
  });
  const locWebVoice = await webVoice.handleWebVoiceDemoTurn({
    message: "உங்க கடை எங்க இருக்கு, COD உண்டா?",
    lang: "ta",
    skipTts: true,
  });
  check(
    "Web Voice Assistant returns grounded Tamil & English answers, Audio Kit / Sendurai store facts, and blocks #report",
    taWebVoice.ok === true &&
      taWebVoice.lang === "ta" &&
      taWebVoice.replyText.includes("4,999") &&
      taWebVoice.suggestedService === "WhatsApp API Bot (Starting ₹4,999)" &&
      seoWebVoice.ok === true &&
      seoWebVoice.lang === "en" &&
      seoWebVoice.replyText.includes("4,499") &&
      seoWebVoice.suggestedService === "Google Ads & SEO Setup (₹4,499)" &&
      bundleWebVoice.ok === true &&
      bundleWebVoice.replyText.includes("1199") &&
      locWebVoice.ok === true &&
      /Sendurai|Dindigul/i.test(locWebVoice.replyText) &&
      blockedOwnerWeb.source === "blocked_owner_cmd" &&
      !blockedOwnerWeb.replyText.includes("Today's Sales"),
    JSON.stringify({ taWebVoice, seoWebVoice, bundleWebVoice, locWebVoice, blockedOwnerWeb })
  );

  // [20] DigiNexus-scoped Web Voice + Pure Tamil Cleanup (No bracketed English double-read)
  console.log("\n[20] DigiNexus-Scoped Web Voice + Bracket-Free Tamil Cleaner");
  const dnRetailRedirect = await webVoice.handleWebVoiceDemoTurn({
    message: "கடை எங்க இருக்கு, சார்ஜர் எவ்வளவு?",
    lang: "ta",
    scope: "diginexus",
    skipTts: true,
  });
  const cleanedTamilSample = webVoice.cleanTamilSpokenReply(
    "யாகா டிஜிட்டல் நெக்ஸஸ் (Yaga DigiNexus) மூலம் வாட்ஸ்அப் ஏபிஐ போட் (WhatsApp API Bot) ₹4,999-க்கு வாய்ஸ் நோட்ஸ் (Voice Notes) உடன் கிடைக்கும்."
  );
  check(
    "DigiNexus scope excludes retail products & cleanTamilSpokenReply strips English bracketed duplicates",
    dnRetailRedirect.ok === true &&
      dnRetailRedirect.lang === "ta" &&
      (!dnRetailRedirect.matchedProducts || dnRetailRedirect.matchedProducts.length === 0) &&
      dnRetailRedirect.replyText.includes("யாகா டிஜிநெக்ஸ்") &&
      !cleanedTamilSample.includes("(") &&
      !cleanedTamilSample.includes("WhatsApp API Bot") &&
      !cleanedTamilSample.includes("Voice Notes") &&
      cleanedTamilSample.includes("₹4,999"),
    JSON.stringify({ dnRetailRedirect, cleanedTamilSample })
  );

  // [21] Fix 1h delayed-call hijacking Q&A + Inbound WhatsApp Image-to-Catalog Search
  console.log("\n[21] Delayed-Call Non-Hijack Guard & WhatsApp Inbound Image Search");
  const prevFetch21 = globalThis.fetch;
  const prevGemKey21 = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("products.json") && !u.includes("wholesale")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          hd_star1: {
            id: "hd_star1",
            name: "LED Warm White Christmas Star",
            category: "Chirstmas special",
            price: 149,
            mrp: 399,
            hasImage: true,
            status: "active",
          },
          hd_earbuds1: {
            id: "hd_earbuds1",
            name: "YAGA Pro TWS Wireless Earbuds",
            category: "Electronics & Audio",
            price: 599,
            mrp: 1299,
            hasImage: true,
            status: "active",
          },
        }),
      };
    }
    if (u.includes("translate.google.com/translate_tts")) {
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Uint8Array.from([73, 68, 51, 4]).buffer,
      };
    }
    return { ok: false, status: 404, json: async () => null };
  };
  waKnowledge.clearKnowledgeCache();

  const mem21 = createMemoryStore({
    voice: {
      queue: {
        q_prasanna_cb: {
          orderId: "lead_prasanna_1",
          leadId: "prasanna_1",
          entityType: "lead",
          customerName: "prasanna",
          customerPhone: "919876543288",
          status: "callback_requested",
          outreachStage: "call_promoted",
          approvedOrderTotal: 0,
          createdAt: dayIst - 60_000,
          updatedAt: dayIst,
        },
        q_first_wait: {
          orderId: "lead_first_1",
          leadId: "first_1",
          entityType: "lead",
          customerName: "Karthik",
          customerPhone: "919876543289",
          status: "awaiting_wa_response",
          outreachStage: "wa_voice",
          approvedOrderTotal: 0,
          createdAt: dayIst - 60_000,
          updatedAt: dayIst,
        },
      },
    },
  });
  sales.setVoiceStorageForTests(mem21.port);

  const cbFollowupAsk = await waBot.handleIncomingWhatsAppMessage(
    {
      id: "m21_star_q",
      from: "919876543288",
      senderName: "prasanna",
      text: "Christmas star price?",
    },
    { dryRun: true, logChat: false }
  );
  const firstWaitAsk = await waBot.handleIncomingWhatsAppMessage(
    {
      id: "m21_earbuds_q",
      from: "919876543289",
      senderName: "Karthik",
      text: "earbuds rate?",
    },
    { dryRun: true, logChat: false }
  );
  const imgSearchRes = await waBot.handleIncomingWhatsAppMessage(
    {
      id: "m21_img_star",
      from: "919876543288",
      senderName: "prasanna",
      text: "christmas star",
      image: {
        base64: Buffer.from("fakeimg").toString("base64"),
        mimeType: "image/jpeg",
        caption: "christmas star",
      },
    },
    { dryRun: true, logChat: false }
  );

  check(
    "Callback-scheduled & awaiting-response buyers still receive relevant product answers + image search photos",
    cbFollowupAsk.action === "product_search" &&
      !(cbFollowupAsk.replyText || "").includes("பதில் பதிவானது") &&
      (cbFollowupAsk.replyText || "").includes("Christmas Star") &&
      firstWaitAsk.action === "product_search" &&
      !(firstWaitAsk.replyText || "").includes("பதில் பதிவானது") &&
      (firstWaitAsk.replyText || "").includes("Earbuds") &&
      imgSearchRes.action === "image_product_search" &&
      imgSearchRes.matchedCount === 1 &&
      (imgSearchRes.replyText || "").includes("LED Warm White Christmas Star") &&
      !(imgSearchRes.replyText || "").includes("Earbuds") &&
      imgSearchRes.sendResults.some((r) => r.data?.type === "image"),
    JSON.stringify({ cbFollowupAsk, firstWaitAsk, imgSearchRes })
  );

  if (prevGemKey21 !== undefined) process.env.GEMINI_API_KEY = prevGemKey21;
  globalThis.fetch = prevFetch21;

  // [22] Customer WhatsApp Voice Note Reply Request + 6 AM / 4 PM Dual-Slot Idempotency Guard
  console.log("\n[22] WhatsApp Voice Note Companion Reply & 6 AM / 4 PM Reel Slot Guard");
  const prevFetch22 = globalThis.fetch;
  const prevGem22 = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("products.json") && !u.includes("wholesale")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          hd_star1: {
            id: "hd_star1",
            name: "LED Warm White Christmas Star",
            category: "Chirstmas special",
            price: 149,
            mrp: 399,
            hasImage: true,
            status: "active",
          },
        }),
      };
    }
    if (u.includes("translate.google.com/translate_tts")) {
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Uint8Array.from([73, 68, 51, 9]).buffer,
      };
    }
    return { ok: false, status: 404, json: async () => null };
  };
  waKnowledge.clearKnowledgeCache();

  const voiceReqRes = await waBot.handleIncomingWhatsAppMessage(
    {
      id: "m22_voice_req",
      from: "919876543288",
      senderName: "prasanna",
      text: "Christmas star price voice note anuppu",
    },
    { dryRun: true, logChat: false }
  );
  const amIst = Date.UTC(2026, 11, 18, 0, 30, 0); // 6:00 AM IST
  const pmIst = Date.UTC(2026, 11, 18, 10, 30, 0); // 4:00 PM IST
  const amPostedHistory = [
    {
      id: "r_am",
      candidateKey: "k1",
      title: "Morning Item",
      kind: "product",
      shop: "hot_deals",
      category: "Gifts",
      videoUrl: "https://example.com/a.mp4",
      caption: "a",
      dryRun: false,
      createdAt: amIst + 60_000,
      facebook: { ok: true, id: "fb_am" },
      instagram: { ok: true, id: "ig_am" },
    },
  ];
  const slotMorningCheck = socialReels.hasReelPostedInCurrentSlot(amPostedHistory, amIst + 30 * 60_000);
  const slotEveningCheck = socialReels.hasReelPostedInCurrentSlot(amPostedHistory, pmIst);

  check(
    "Voice note request dispatches WhatsApp audio + morning slot does NOT block 4 PM evening reel slot",
    voiceReqRes.sendResults.some((r) => r.data?.type === "audio") &&
      slotMorningCheck.posted === true &&
      slotMorningCheck.slot === "morning" &&
      slotEveningCheck.posted === false &&
      slotEveningCheck.slot === "evening",
    JSON.stringify({ voiceReqRes, slotMorningCheck, slotEveningCheck })
  );

  // [23] Hourly Reels Slot Watchdog auto-recovery verification
  console.log("\n[23] Daily Reels Hourly Watchdog Auto-Recovery");
  const missedEveningMs = Date.UTC(2026, 11, 18, 11, 0, 0); // 4:30 PM IST (after 4:15 PM cutoff)
  const watchdogDryMiss = await socialReels.runReelsSlotWatchdog({
    dryRun: true,
    nowMs: missedEveningMs,
  });
  let watchdogDispatchCalls = 0;
  const prevFetch23 = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("marketing/reelsHistory") || u.includes("marketing/reelsConfig")) {
      return {
        ok: true,
        status: 200,
        json: async () => (u.includes("reelsConfig") ? { enabled: true } : {}),
      };
    }
    return { ok: true, status: 200, json: async () => null };
  };
  const watchdogLiveMiss = await socialReels.runReelsSlotWatchdog({
    dryRun: false,
    nowMs: missedEveningMs,
    dispatchFn: async () => {
      watchdogDispatchCalls += 1;
      return { ok: true, reason: "dispatched" };
    },
  });
  globalThis.fetch = prevFetch23;
  check(
    "Reels Watchdog triggers auto-recovery dispatch after missed 4:15 PM IST cutoff",
    watchdogDryMiss.action === "recovery_dispatched" &&
      watchdogDryMiss.slot === "evening" &&
      watchdogLiveMiss.action === "recovery_dispatched" &&
      watchdogDispatchCalls === 1,
    JSON.stringify({ watchdogDryMiss, watchdogLiveMiss, watchdogDispatchCalls })
  );

  // [24] Multi-Instagram pending container finalization preserves all accounts
  console.log("\n[24] Multi-Instagram Pending Container Queue & History Merge");
  const prevIgId24 = process.env.IG_USER_ID;
  const prevMetaTok24 = process.env.META_SOCIAL_TOKEN;
  const prevRtdbUrl24 = process.env.FIREBASE_RTDB_URL;
  process.env.IG_USER_ID = "ig_1,ig_2,ig_3";
  process.env.META_SOCIAL_TOKEN = "mock_meta_token";
  process.env.FIREBASE_RTDB_URL = "https://mock-rtdb.firebaseio.com";
  let savedPendingIg24 = [
    { containerId: "cnt_1", igUserId: "ig_1", historyId: "hist_multi_1", candidateKey: "k1", title: "Test Reel", createdAt: Date.now() - 120_000 },
    { containerId: "cnt_2", igUserId: "ig_2", historyId: "hist_multi_1", candidateKey: "k1", title: "Test Reel", createdAt: Date.now() - 120_000 },
    { containerId: "cnt_3", igUserId: "ig_3", historyId: "hist_multi_1", candidateKey: "k1", title: "Test Reel", createdAt: Date.now() - 120_000 },
  ];
  let savedHistory24 = [
    {
      id: "hist_multi_1",
      candidateKey: "k1",
      title: "Test Reel",
      kind: "banner",
      shop: "hot_deals",
      category: "Bangles",
      videoUrl: "https://example.com/v.mp4",
      caption: "cap",
      dryRun: false,
      createdAt: Date.now() - 120_000,
      instagram: {
        ok: false,
        raw: [
          { igUserId: "ig_1", ok: false, containerId: "cnt_1", pendingContainer: true },
          { igUserId: "ig_2", ok: false, containerId: "cnt_2", pendingContainer: true },
          { igUserId: "ig_3", ok: false, containerId: "cnt_3", pendingContainer: true },
        ],
      },
    },
  ];
  const prevFetch24 = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const method = (init?.method || "GET").toUpperCase();
    if (u.includes("marketing/reelsPendingIg")) {
      if (method === "PUT") {
        savedPendingIg24 = JSON.parse(String(init?.body || "null"));
        return { ok: true, status: 200, json: async () => savedPendingIg24 };
      }
      return { ok: true, status: 200, json: async () => savedPendingIg24 };
    }
    if (u.includes("marketing/reelsHistory/hist_multi_1") && method === "PUT") {
      const updated = JSON.parse(String(init?.body || "{}"));
      savedHistory24 = [updated];
      return { ok: true, status: 200, json: async () => updated };
    }
    if (u.includes("marketing/reelsHistory")) {
      return {
        ok: true,
        status: 200,
        json: async () => Object.fromEntries(savedHistory24.map((h) => [h.id, h])),
      };
    }
    if (u.includes("cnt_") && u.includes("fields=status_code")) {
      return { ok: true, status: 200, json: async () => ({ status_code: "FINISHED" }) };
    }
    if (u.includes("/media_publish")) {
      const body = JSON.parse(String(init?.body || "{}"));
      const cid = String(body.creation_id || "");
      const pubId = `pub_${cid}`;
      return { ok: true, status: 200, json: async () => ({ id: pubId }) };
    }
    if (u.includes("pub_cnt_") && u.includes("fields=permalink")) {
      const idPart = u.split("/pub_cnt_")[1]?.split("?")[0] || "x";
      return {
        ok: true,
        status: 200,
        json: async () => ({ permalink: `https://www.instagram.com/reel/mock_${idPart}/` }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const fin24 = await socialReels.finalizePendingInstagramReel({ dryRun: false });
  globalThis.fetch = prevFetch24;
  if (prevIgId24 !== undefined) process.env.IG_USER_ID = prevIgId24;
  else delete process.env.IG_USER_ID;
  if (prevMetaTok24 !== undefined) process.env.META_SOCIAL_TOKEN = prevMetaTok24;
  else delete process.env.META_SOCIAL_TOKEN;
  if (prevRtdbUrl24 !== undefined) process.env.FIREBASE_RTDB_URL = prevRtdbUrl24;
  else delete process.env.FIREBASE_RTDB_URL;

  const mergedIg24 = savedHistory24[0]?.instagram || {};
  check(
    "finalizePendingInstagramReel finishes all 3 pending IG containers without dropping siblings",
    fin24.ok === true &&
      fin24.finalizedCount === 3 &&
      fin24.remainingPendingCount === 0 &&
      savedPendingIg24 === null &&
      Array.isArray(mergedIg24.raw) &&
      mergedIg24.raw.length === 3 &&
      mergedIg24.raw.every((x) => x.ok === true),
    JSON.stringify({ fin24, savedPendingIg24, mergedIg24 })
  );

  // [25] Single-flight publish lock, IG finalize lock & publishWhenReady handoff
  console.log("\n[25] Single-Flight Locks & Publish-When-Ready Handoff");
  const prevRtdb25 = process.env.FIREBASE_RTDB_URL;
  process.env.FIREBASE_RTDB_URL = "https://mock-rtdb.firebaseio.com";
  const currentSlot25 = socialReels.hasReelPostedInCurrentSlot([], Date.now()).slot;
  let storedWhenReady25 = null;
  const prevFetch25 = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const method = (init?.method || "GET").toUpperCase();
    if (u.includes("marketing/reelsConfig")) {
      return { ok: true, status: 200, json: async () => ({ enabled: true }) };
    }
    if (u.includes("marketing/reelsPublishLock")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ slot: currentSlot25, owner: "other_worker", expiresAt: Date.now() + 120_000 }),
      };
    }
    if (u.includes("marketing/reelsPendingIg")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          containerId: "cnt_locked",
          igUserId: "ig_1",
          historyId: "h1",
          candidateKey: "k1",
          title: "Lock Test",
          createdAt: Date.now() - 120_000,
        }),
      };
    }
    if (u.includes("marketing/reelsIgFinalizeLockAt")) {
      return { ok: true, status: 200, json: async () => Date.now() - 10_000 };
    }
    if (u.includes("marketing/reelsPublishWhenReady")) {
      if (method === "PUT") {
        storedWhenReady25 = JSON.parse(String(init?.body || "null"));
        return { ok: true, status: 200, json: async () => storedWhenReady25 };
      }
      return { ok: true, status: 200, json: async () => storedWhenReady25 };
    }
    return { ok: true, status: 200, json: async () => null };
  };
  const lockPubRes25 = await socialReels.runDailyReelsPipeline({
    stage: "publish",
    dryRun: false,
    trigger: "cron",
  });
  const lockIgFin25 = await socialReels.finalizePendingInstagramReel({ dryRun: false });
  await socialReels.setPublishWhenReadySlot("morning");
  const readWhenReady25 = await socialReels.getPublishWhenReadySlot();
  globalThis.fetch = prevFetch25;
  if (prevRtdb25 !== undefined) process.env.FIREBASE_RTDB_URL = prevRtdb25;
  else delete process.env.FIREBASE_RTDB_URL;

  check(
    "Single-flight locks prevent concurrent duplicate slot publishes/finalizes & handoff roundtrips cleanly",
    lockPubRes25.skipped === true &&
      /in-flight/i.test(lockPubRes25.reason || "") &&
      lockIgFin25.skipped === true &&
      /already in progress/i.test(lockIgFin25.reason || "") &&
      readWhenReady25?.slot === "morning",
    JSON.stringify({ lockPubRes25, lockIgFin25, readWhenReady25 })
  );

  // [26] WhatsApp Reel delivery never falls into silent #131047 when 24h window is closed
  console.log("\n[26] WhatsApp Reel Delivery Beyond 24h Window (#131047 Prevention)");
  const prevWaTok26 = process.env.WHATSAPP_TOKEN;
  const prevWaPn26 = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const prevRtdb26 = process.env.FIREBASE_RTDB_URL;
  const prevTpl26 = process.env.WHATSAPP_REEL_TEMPLATE_NAME;
  process.env.WHATSAPP_TOKEN = "mock_wa_token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567890";
  process.env.FIREBASE_RTDB_URL = "https://mock-rtdb.firebaseio.com";
  delete process.env.WHATSAPP_REEL_TEMPLATE_NAME;
  const sentPayloads26 = [];
  const prevFetch26 = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes("whatsapp/chats")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          "917406624874": { profile: { phone: "917406624874", lastInboundAt: Date.now() - 30 * 3600_000 } },
        }),
      };
    }
    if (u.includes("message_templates")) {
      return { ok: true, status: 200, json: async () => ({ data: [{ name: "yaga_daily_reel_video", status: "PENDING" }] }) };
    }
    if (u.includes("wa_test.mp4")) {
      const headMethod = (init?.method || "GET").toUpperCase() === "HEAD";
      if (headMethod) {
        return { ok: true, status: 200, headers: new Headers({ "content-length": "1024", "content-type": "video/mp4" }) };
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Buffer.from("ftypmp42testvideo"),
      };
    }
    if (u.includes("/media")) {
      return { ok: true, status: 200, json: async () => ({ id: "wa_media_26" }) };
    }
    if (u.includes("/messages")) {
      const body = JSON.parse(String(init?.body || "{}"));
      sentPayloads26.push(body);
      return { ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.test26" }] }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const waRes26 = await socialReels.sendReelViaWhatsApp(
    {
      candidate: {
        candidateKey: "k26",
        id: "p26",
        shop: "hot_deals",
        kind: "banner",
        title: "YAGA BANGLES",
        category: "Bangles",
        imageUrl: "https://example.com/i.jpg",
        linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
      },
      caption: "Test Caption",
      videoUrl: "https://example.com/wa_test.mp4",
      waVideoUrl: "https://example.com/wa_test.mp4",
      durationSec: 31,
      themeId: "cyber_emerald",
      stitched: true,
      preparedAt: Date.now(),
    },
    {
      ...socialReels.defaultReelsSettings?.() || {
        enabled: true,
        whatsappMode: "owner_forward",
        ownerPhone: "917406624874",
      },
      whatsappMode: "owner_forward",
      ownerPhone: "917406624874",
    },
    false
  );
  globalThis.fetch = prevFetch26;
  if (prevWaTok26 !== undefined) process.env.WHATSAPP_TOKEN = prevWaTok26;
  else delete process.env.WHATSAPP_TOKEN;
  if (prevWaPn26 !== undefined) process.env.WHATSAPP_PHONE_NUMBER_ID = prevWaPn26;
  else delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (prevRtdb26 !== undefined) process.env.FIREBASE_RTDB_URL = prevRtdb26;
  else delete process.env.FIREBASE_RTDB_URL;
  if (prevTpl26 !== undefined) process.env.WHATSAPP_REEL_TEMPLATE_NAME = prevTpl26;
  else delete process.env.WHATSAPP_REEL_TEMPLATE_NAME;

  check(
    "Closed 24h window sends approved template (yaga_vip_offer_reengage) instead of doomed free-form text/video (#131047)",
    waRes26.sentCount === 1 &&
      sentPayloads26.length === 1 &&
      sentPayloads26[0]?.type === "template" &&
      sentPayloads26[0]?.template?.name === "yaga_vip_offer_reengage",
    JSON.stringify({ waRes26, sentPayloads26 })
  );

  // [27] V7.0 Commercial Timeline Director + Validator + Category FX Gates
  console.log("\n[27] V7.0 AI Film Director Timeline & Quality Validator");
  const skills27 = await import(pathToFileURL(path.join(MODULE_DIR, "video-skills.ts")).href);
  const videoTimeline = await import(pathToFileURL(path.join(MODULE_DIR, "video-timeline.ts")).href);
  const timelineValidator = await import(pathToFileURL(path.join(MODULE_DIR, "timeline-validator.ts")).href);

  const jewelCand27 = {
    id: "j27",
    candidateKey: "hot_deals:product:j27",
    kind: "product",
    shop: "hot_deals",
    title: "Traditional Matte Gold Bangles Set",
    category: "Bangles",
    price: 399,
    mrp: 799,
    imageUrl: "https://example.com/bangles.jpg",
    linkUrl: "https://yagagroup.vercel.app/yaga-hot-deals",
  };
  const jewelSkill27 = skills27.selectVideoEditingSkill({
    title: jewelCand27.title,
    category: jewelCand27.category,
    shop: jewelCand27.shop,
    kind: jewelCand27.kind,
    price: jewelCand27.price,
    mrp: jewelCand27.mrp,
  });
  const jewelTl27 = videoTimeline.buildCommercialTimeline({
    candidate: jewelCand27,
    showcase: [jewelCand27],
    skill: jewelSkill27,
    theme: { id: "royal_gold", accent: "#f59e0b", highlight: "#fde047" },
    layoutArch: "apple_takeover",
    captionStyle: "editorial_luxe",
    durationSec: 31,
    voiceScript: "வணக்கம்! சூப்பர் தங்க வளையல் வெறும் ₹399 மட்டுமே. இப்போதே ஆர்டர் செய்யுங்க.",
    voiceEnabled: true,
    voiceDurationSec: 25,
    productionMode: "hybrid_cinematic_pro",
  });
  // Inject deliberate violations to confirm validator catches and auto-repairs all of them
  jewelTl27.scenes[2].transitionIn.techniqueId = jewelTl27.scenes[1].transitionIn.techniqueId;
  jewelTl27.scenes[1].transitionIn.opacity = 0.95;
  if (jewelTl27.scenes[1].transitionIn.techniqueId !== "white_flash") {
    jewelTl27.scenes[0].transitionIn.techniqueId = "white_flash";
    jewelTl27.scenes[0].transitionIn.opacity = 0.92;
  }
  jewelTl27.scenes[1].vfx.push({
    techniqueId: "snow_particles",
    startSec: 1.65,
    durationSec: 4,
    intensity: 0.7,
    position: { x: 0.5, y: 0.5 },
    scale: 1,
    rotationDeg: 0,
    opacity: 0.8,
    easing: "linear",
    blendMode: "screen",
    layerPriority: 6,
    preserveProduct: true,
  });
  jewelTl27.scenes[1].overlays.push({
    slot: "lower_third",
    text: "2 year warranty included",
    graphicType: "lower_third",
    boxPx: { x: 80, y: 270, w: 700, h: 90 },
    layerPriority: 8,
    startSec: 2,
    durationSec: 3,
  });

  const valJewel27 = timelineValidator.validateCommercialTimeline(jewelTl27, jewelCand27);
  const priceCue27 = valJewel27.timeline.audioPlan.cues.find((c) => c.type === "price_reveal_chime");
  const hasNoSnow27 = valJewel27.timeline.scenes.every((s) =>
    s.vfx.every((f) => f.techniqueId !== "snow_particles" && f.techniqueId !== "floating_gifts")
  );
  const hasGoldSparkles27 = valJewel27.timeline.scenes.some((s) =>
    s.vfx.some((f) => f.techniqueId === "golden_sparkles")
  );
  const noConsecutiveRepeat27 = valJewel27.timeline.scenes.every(
    (s, i, arr) => i === 0 || s.transitionIn.techniqueId !== arr[i - 1].transitionIn.techniqueId
  );
  const noFakeWarranty27 = valJewel27.timeline.scenes.every((s) =>
    s.overlays.every((o) => !/warranty/i.test(o.text))
  );

  const xmasCand27 = {
    ...jewelCand27,
    id: "x27",
    title: "Christmas LED Star Combo",
    category: "Christmas",
  };
  const xmasTl27 = videoTimeline.buildCommercialTimeline({
    candidate: xmasCand27,
    showcase: [xmasCand27],
    skill: jewelSkill27,
    theme: { id: "crimson_luxe", accent: "#ef4444", highlight: "#fde047" },
    layoutArch: "anamorphic_film",
    captionStyle: "neon_impact",
    durationSec: 31,
    productionMode: "generative_film_studio",
  });
  const xmasHasSnow27 = xmasTl27.scenes.some((s) =>
    s.vfx.some((f) => f.techniqueId === "snow_particles")
  );

  check(
    "V7.0 Director + Validator enforces category FX gates, anti-repeat transitions, price sync & no invented warranties",
    valJewel27.valid === true &&
      valJewel27.timeline.directorPlan.colorGrade === "warm_kodak_gold" &&
      hasGoldSparkles27 &&
      hasNoSnow27 &&
      noConsecutiveRepeat27 &&
      noFakeWarranty27 &&
      Boolean(priceCue27 && priceCue27.atSec > 5 && priceCue27.atSec < 26) &&
      xmasHasSnow27 &&
      valJewel27.fixesApplied.length >= 3,
    JSON.stringify({
      valid: valJewel27.valid,
      grade: valJewel27.timeline.directorPlan.colorGrade,
      hasGoldSparkles27,
      hasNoSnow27,
      noConsecutiveRepeat27,
      noFakeWarranty27,
      priceCue27,
      xmasHasSnow27,
      fixesApplied: valJewel27.fixesApplied,
    })
  );

  // [28] V7.0 Price-Synced SFX Synthesizer + Video Provider Adapter Fallback
  console.log("\n[28] V7.0 Event SFX Synthesis & Provider Adapter Safety");
  const sfxMod = await import(pathToFileURL(path.resolve("reel-studio/sfx-synth.mjs")).href);
  const sfxWav = sfxMod.buildCutSfxWavBuffer({
    durationSec: 12,
    cutTimesSec: [0, 1.65, 6.0],
    audioCues: [{ atSec: 8.5, type: "price_reveal_chime", gain: 0.9 }, { atSec: 6.0, type: "shutter_snap", gain: 0.8 }],
    skillId: "luxury_velvet",
    sampleRate: 48000,
  });
  // Verify non-zero audio sample amplitude around t=8.55s (price_reveal_chime)
  const sampleByteOffset = 44 + Math.floor(8.55 * 48000) * 4;
  const priceAmp = Math.abs(sfxWav.readInt16LE(sampleByteOffset));

  let providersTestedOk = false;
  try {
    const vpMod = await import(pathToFileURL(path.resolve("reel-studio/video-providers.mjs")).href);
    const prevHfFlag = process.env.AI_VIDEO_ENABLE_FREE_HF;
    const prevFalKey = process.env.FAL_KEY;
    const prevVeoFlag = process.env.GEMINI_VEO_ENABLED;
    process.env.AI_VIDEO_ENABLE_FREE_HF = "0";
    delete process.env.FAL_KEY;
    delete process.env.GEMINI_VEO_ENABLED;
    const fallbackOut = await vpMod.generateAiShotClip({
      refImageUrl: "https://example.com/a.jpg",
      prompt: "test",
      negativePrompt: "none",
      durationSec: 4,
      shotIdx: 1,
      workDir: TMP_DIR,
    });
    const { createRequire } = await import("node:module");
    const studioRequire = createRequire(path.resolve("reel-studio/package.json"));
    const sharpMod = studioRequire("sharp");
    const refPng = await sharpMod({
      create: { width: 64, height: 64, channels: 3, background: { r: 240, g: 190, b: 40 } },
    }).png().toBuffer();
    const sameFramePath = path.join(TMP_DIR, "same.jpg");
    await sharpMod(refPng).jpeg().toFile(sameFramePath);
    const diffFramePath = path.join(TMP_DIR, "diff.jpg");
    await sharpMod({
      create: { width: 64, height: 64, channels: 3, background: { r: 10, g: 15, b: 230 } },
    }).jpeg().toFile(diffFramePath);
    const refUri = `data:image/png;base64,${refPng.toString("base64")}`;
    const fidSame = await vpMod.verifyGeneratedClipFidelity({
      refImageDataUri: refUri,
      generatedFramePath: sameFramePath,
      desiredRole: "reference_hero_motion",
    });
    const fidDiff = await vpMod.verifyGeneratedClipFidelity({
      refImageDataUri: refUri,
      generatedFramePath: diffFramePath,
      desiredRole: "reference_hero_motion",
    });
    if (prevHfFlag !== undefined) process.env.AI_VIDEO_ENABLE_FREE_HF = prevHfFlag;
    else delete process.env.AI_VIDEO_ENABLE_FREE_HF;
    if (prevFalKey !== undefined) process.env.FAL_KEY = prevFalKey;
    if (prevVeoFlag !== undefined) process.env.GEMINI_VEO_ENABLED = prevVeoFlag;

    providersTestedOk =
      fallbackOut.ok === false &&
      fallbackOut.providerId === "deterministic_webgl" &&
      fidSame.passed === true &&
      fidSame.modeDecision === "ai_reference_video" &&
      fidDiff.modeDecision === "ai_background_plus_cutout";
  } catch (e) {
    console.warn("Provider module check note:", e?.message || e);
  }

  check(
    "SFX synthesizer emits price-reveal chime & video provider adapter cleanly enforces product fidelity gate",
    sfxWav.subarray(0, 4).toString("ascii") === "RIFF" && priceAmp > 100 && providersTestedOk,
    JSON.stringify({ wavBytes: sfxWav.length, priceAmp, providersTestedOk })
  );

  if (prevGem22 !== undefined) process.env.GEMINI_API_KEY = prevGem22;
  globalThis.fetch = prevFetch22;

  sales.setVoiceStorageForTests(null);
  await fs.rm(TMP_DIR, { recursive: true, force: true });

  console.log(`\nVoice Sales Suite Summary: ${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    process.exitCode = 1;
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
