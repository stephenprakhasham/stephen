import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { sendWhatsAppTemplate } from "@/lib/whatsapp-cloud";
import {
  addBotRule,
  deleteBotRule,
  getWhatsAppConversation,
  handleIncomingWhatsAppMessage,
  listBotRules,
  listWhatsAppConversations,
  rtdbGet,
  sendHumanWhatsAppReply,
  setWhatsAppBotPaused,
  setWhatsAppOptOut,
  updateBotRule,
} from "@/lib/whatsapp-bot";
import {
  deleteSavedContactList,
  fetchMetaMessageTemplates,
  getCtwaTemplateConfig,
  listSavedContactLists,
  preview24hAutoReminders,
  previewBulkBroadcast,
  previewCsvBroadcast,
  run24hAutoReminders,
  run72hCtwaFollowups,
  runCsvBulkBroadcast,
  runHybridBulkBroadcast,
  type BroadcastBucket,
  type CampaignIntent,
  type CsvContactItem,
} from "@/lib/whatsapp-followup";

export const runtime = "nodejs";

/** Meta permits free-form messages only within 24h of the customer's last reply. */
const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

function unauthorizedOrError(err: unknown) {
  const status = err instanceof AuthError ? err.status : 401;
  const message = err instanceof Error ? err.message : "Authentication required.";
  return NextResponse.json({ ok: false, error: message }, { status });
}

function getConfigStatus() {
  return {
    hasToken: Boolean(process.env.WHATSAPP_TOKEN),
    hasPhoneNumberId: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID),
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "",
    hasAppSecret: Boolean(process.env.META_APP_SECRET),
    hasVerifyToken: Boolean(process.env.WHATSAPP_VERIFY_TOKEN),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    hasFirebaseSecret: Boolean(process.env.FIREBASE_DB_SECRET),
    hasCronSecret: Boolean(process.env.CRON_SECRET),
  };
}

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    return unauthorizedOrError(err);
  }

  const url = new URL(req.url);
  const waId = url.searchParams.get("waId")?.trim();

  if (waId) {
    const chat = await getWhatsAppConversation(waId);
    return NextResponse.json({
      ok: true,
      chat,
      config: getConfigStatus(),
    });
  }

  const [chats, rules] = await Promise.all([
    listWhatsAppConversations(),
    listBotRules().catch(() => []),
  ]);
  const reminderPreview = await preview24hAutoReminders({ chats }).catch(() => null);
  return NextResponse.json({
    ok: true,
    chats,
    rules,
    config: getConfigStatus(),
    reminderPreview,
  });
}

export async function POST(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    return unauthorizedOrError(err);
  }

  const body = (await req.json().catch(() => null)) as {
    action?:
      | "toggle_pause"
      | "send_reply"
      | "send_template"
      | "resubscribe"
      | "simulate"
      | "preview_24h_reminders"
      | "run_24h_reminders"
      | "run_72h_ctwa"
      | "preview_bulk_broadcast"
      | "run_bulk_broadcast"
      | "list_meta_templates"
      | "preview_csv_broadcast"
      | "run_csv_broadcast"
      | "delete_contact_list"
      | "add_rule"
      | "update_rule"
      | "delete_rule";
    id?: string;
    active?: boolean;
    waId?: string;
    paused?: boolean;
    pauseBot?: boolean;
    text?: string;
    interactiveId?: string;
    senderName?: string;
    dryRun?: boolean;
    templateName?: string;
    languageCode?: string;
    bodyParams?: string[];
    buckets?: BroadcastBucket[];
    onlyNonBuyers?: boolean;
    onlyCtwaLeads?: boolean;
    division?: CampaignIntent | "all";
    leadTier?: "all" | "hot" | "warm" | "cold";
    adSourceId?: string;
    search?: string;
    maxRecipients?: number;
    freeFormText?: string;
    imageUrl?: string;
    voiceText?: string;
    templateLanguage?: string;
    templateBodyParams?: string[];
    templateVideoMediaId?: string;
    templateCategory?: "marketing" | "utility";
    day2TemplateOverride?: string;
    day3TemplateOverride?: string;
    rawContacts?: string;
    contacts?: CsvContactItem[];
    listName?: string;
    saveList?: boolean;
  } | null;

  if (!body?.action) {
    return NextResponse.json(
      { ok: false, error: "action is required." },
      { status: 400 }
    );
  }

  const waId = (body.waId || "").replace(/\D/g, "");

  if (body.action === "toggle_pause") {
    if (!waId) {
      return NextResponse.json(
        { ok: false, error: "waId is required." },
        { status: 400 }
      );
    }
    const paused = Boolean(body.paused);
    await setWhatsAppBotPaused(waId, paused);
    const chat = await getWhatsAppConversation(waId);
    return NextResponse.json({ ok: true, paused, chat });
  }

  if (body.action === "send_reply") {
    const text = (body.text || "").trim();
    if (!waId || !text) {
      return NextResponse.json(
        { ok: false, error: "waId and text are required." },
        { status: 400 }
      );
    }

    // A business number cannot message itself. This happens when a test chat was
    // created using the business's own number; Meta rejects it with (#100).
    const businessNumber = (process.env.NEXT_PUBLIC_YAGA_WHATSAPP || "").replace(/\D/g, "");
    if (businessNumber && waId === businessNumber) {
      return NextResponse.json(
        {
          ok: false,
          selfSend: true,
          error:
            "This conversation is with the business's own number, so WhatsApp cannot deliver a reply. Test from a different phone number.",
        },
        { status: 400 }
      );
    }

    // Meta only permits free-form text within 24h of the customer's last message.
    const existing = await getWhatsAppConversation(waId);
    const lastInboundAt = existing?.profile.lastInboundAt || 0;
    const outsideServiceWindow =
      !lastInboundAt || Date.now() - lastInboundAt > SERVICE_WINDOW_MS;

    if (outsideServiceWindow) {
      return NextResponse.json({
        ok: false,
        outsideServiceWindow: true,
        error:
          "Outside the 24-hour customer service window. Send an approved Meta template message instead.",
        lastInboundAt,
        chat: existing,
      });
    }

    if (existing?.profile.optedOut) {
      return NextResponse.json({
        ok: false,
        optedOut: true,
        error:
          "This customer has opted out of WhatsApp messages. Re-subscribe them before sending.",
        chat: existing,
      });
    }

    const { sendResult, record } = await sendHumanWhatsAppReply(waId, text, {
      pauseBot: body.pauseBot ?? false,
      dryRun: Boolean(body.dryRun),
    });

    // A silent success here is worse than an error: staff would believe the
    // customer received the message. Report the real Meta failure instead.
    if (!sendResult.ok) {
      const metaError = sendResult.data as
        | { error?: { message?: string; code?: number } }
        | undefined;
      return NextResponse.json(
        {
          ok: false,
          error:
            metaError?.error?.message ||
            sendResult.reason ||
            "WhatsApp rejected the message.",
          errorCode: metaError?.error?.code,
          sendResult,
          chat: record,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      sendResult,
      skipped: Boolean(sendResult.skipped),
      chat: record,
    });
  }

  if (body.action === "send_template") {
    const templateName = (body.templateName || "").trim();
    if (!waId || !templateName) {
      return NextResponse.json(
        { ok: false, error: "waId and templateName are required." },
        { status: 400 }
      );
    }
    const sendResult = await sendWhatsAppTemplate(
      waId,
      templateName,
      (body.languageCode || "en").trim(),
      body.bodyParams || [],
      Boolean(body.dryRun)
    );
    const chat = await getWhatsAppConversation(waId);
    return NextResponse.json({ ok: sendResult.ok, sendResult, chat });
  }

  if (body.action === "resubscribe") {
    if (!waId) {
      return NextResponse.json(
        { ok: false, error: "waId is required." },
        { status: 400 }
      );
    }
    await setWhatsAppOptOut(waId, false);
    const chat = await getWhatsAppConversation(waId);
    return NextResponse.json({ ok: true, optedOut: false, chat });
  }

  if (body.action === "simulate") {
    const text = (body.text || "").trim();
    if (!text && !body.interactiveId) {
      return NextResponse.json(
        { ok: false, error: "text or interactiveId is required." },
        { status: 400 }
      );
    }
    const simWaId = waId || "919000000001";
    const result = await handleIncomingWhatsAppMessage(
      {
        id: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        from: simWaId,
        senderName: body.senderName?.trim() || "Test Simulator",
        text,
        interactiveId: body.interactiveId?.trim() || undefined,
      },
      {
        dryRun: body.dryRun !== false,
        logChat: true,
      }
    );
    const chat = await getWhatsAppConversation(simWaId);
    return NextResponse.json({ ok: true, result, chat });
  }

  if (body.action === "preview_24h_reminders") {
    const preview = await preview24hAutoReminders();
    return NextResponse.json({ ok: true, preview });
  }

  if (body.action === "run_24h_reminders") {
    const report = await run24hAutoReminders({
      trigger: "manual",
      dryRun: body.dryRun === true,
    });
    return NextResponse.json({ ok: true, report });
  }

  if (body.action === "run_72h_ctwa") {
    const report = await run72hCtwaFollowups({
      trigger: "manual",
      dryRun: body.dryRun === true,
      day2TemplateOverride: body.day2TemplateOverride,
      day3TemplateOverride: body.day3TemplateOverride,
      languageCodeOverride: body.languageCode,
    });
    return NextResponse.json({ ok: true, report });
  }

  if (body.action === "preview_bulk_broadcast") {
    const [preview, historyMap, reminderPreview, metaTemplates, savedLists] = await Promise.all([
      previewBulkBroadcast({
        buckets: body.buckets,
        onlyNonBuyers: body.onlyNonBuyers,
        onlyCtwaLeads: body.onlyCtwaLeads,
        division: body.division,
        leadTier: body.leadTier,
        adSourceId: body.adSourceId,
        search: body.search,
        maxRecipients: body.maxRecipients,
        templateCategory: body.templateCategory,
      }),
      rtdbGet<Record<string, Record<string, unknown>>>("whatsapp/broadcasts").catch(() => null),
      preview24hAutoReminders().catch(() => null),
      fetchMetaMessageTemplates().catch(() => ({ ok: false, templates: [] })),
      listSavedContactLists().catch(() => []),
    ]);
    const history = Object.values(historyMap || {})
      .filter(Boolean)
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
      .slice(0, 12);
    return NextResponse.json({
      ok: true,
      preview,
      ctwaTemplates: getCtwaTemplateConfig(),
      metaTemplates: metaTemplates.templates || [],
      savedLists,
      reminderPreview,
      history,
    });
  }

  if (body.action === "list_meta_templates") {
    const [tplRes, savedLists] = await Promise.all([
      fetchMetaMessageTemplates(),
      listSavedContactLists().catch(() => []),
    ]);
    return NextResponse.json({
      ok: tplRes.ok,
      templates: tplRes.templates,
      savedLists,
      error: tplRes.error,
    });
  }

  if (body.action === "preview_csv_broadcast") {
    const [csvPreview, savedLists] = await Promise.all([
      previewCsvBroadcast({
        rawContacts: body.rawContacts,
        contacts: body.contacts,
        onlyNonBuyers: body.onlyNonBuyers,
        templateCategory: body.templateCategory,
        maxRecipients: body.maxRecipients,
      }),
      listSavedContactLists().catch(() => []),
    ]);
    return NextResponse.json({ ok: true, csvPreview, savedLists });
  }

  if (body.action === "run_csv_broadcast") {
    const report = await runCsvBulkBroadcast({
      rawContacts: body.rawContacts,
      contacts: body.contacts,
      listName: body.listName,
      saveList: Boolean(body.saveList),
      onlyNonBuyers: body.onlyNonBuyers,
      maxRecipients: body.maxRecipients,
      freeFormText: body.freeFormText,
      imageUrl: body.imageUrl,
      voiceText: body.voiceText,
      templateName: body.templateName,
      templateLanguage: body.templateLanguage || body.languageCode,
      templateBodyParams: body.templateBodyParams,
      templateVideoMediaId: body.templateVideoMediaId,
      templateCategory: body.templateCategory,
      dryRun: body.dryRun === true,
    });
    const savedLists = await listSavedContactLists().catch(() => []);
    return NextResponse.json({ ok: true, report, savedLists });
  }

  if (body.action === "delete_contact_list") {
    const deleted = await deleteSavedContactList(body.id || "");
    const savedLists = await listSavedContactLists().catch(() => []);
    return NextResponse.json({ ok: deleted, savedLists });
  }

  if (body.action === "run_bulk_broadcast") {
    const report = await runHybridBulkBroadcast({
      buckets: body.buckets,
      onlyNonBuyers: body.onlyNonBuyers,
      onlyCtwaLeads: body.onlyCtwaLeads,
      division: body.division,
      leadTier: body.leadTier,
      adSourceId: body.adSourceId,
      search: body.search,
      maxRecipients: body.maxRecipients,
      freeFormText: body.freeFormText,
      imageUrl: body.imageUrl,
      voiceText: body.voiceText,
      templateName: body.templateName,
      templateLanguage: body.templateLanguage || body.languageCode,
      templateBodyParams: body.templateBodyParams,
      templateVideoMediaId: body.templateVideoMediaId,
      templateCategory: body.templateCategory,
      dryRun: body.dryRun === true,
    });
    return NextResponse.json({ ok: true, report });
  }

  if (body.action === "add_rule") {
    const text = (body.text || "").trim();
    if (!text) {
      return NextResponse.json({ ok: false, error: "Rule text is required." }, { status: 400 });
    }
    try {
      const rule = await addBotRule(text, { source: "admin_panel" });
      const rules = await listBotRules(true);
      return NextResponse.json({ ok: true, rule, rules });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "Could not save rule." },
        { status: 400 }
      );
    }
  }

  if (body.action === "update_rule") {
    const id = (body.id || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Rule id is required." }, { status: 400 });
    }
    const updated = await updateBotRule(id, {
      ...(body.text !== undefined ? { text: body.text } : {}),
      ...(body.active !== undefined ? { active: Boolean(body.active) } : {}),
    });
    if (!updated) {
      return NextResponse.json({ ok: false, error: "Rule not found." }, { status: 404 });
    }
    const rules = await listBotRules(true);
    return NextResponse.json({ ok: true, rule: updated, rules });
  }

  if (body.action === "delete_rule") {
    const id = (body.id || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Rule id is required." }, { status: 400 });
    }
    const deleted = await deleteBotRule(id);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: "Rule not found." }, { status: 404 });
    }
    const rules = await listBotRules(true);
    return NextResponse.json({ ok: true, deleted, rules });
  }

  return NextResponse.json(
    { ok: false, error: "Unsupported action." },
    { status: 400 }
  );
}
