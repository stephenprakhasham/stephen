import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import {
  synthesizeFastTamilSpeechDataUri,
  type TamilNeuralVoiceName,
} from "@/lib/audio-mixer";
import { understandVoiceWithGemini } from "@/lib/whatsapp-bot";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { type VoiceCallScenario, type VoiceTranscriptEntry } from "@/lib/voice-provider";
import {
  dispatchRealMobileVoiceCall,
  enqueueOrderForVoiceCall,
  getCustomer360Timeline,
  getVoiceAdminSnapshot,
  markHumanFollowUpResolved,
  processLiveTamilTurn,
  processVoiceQueue,
  reconcileStaleVoiceCalls,
  saveVoiceConfig,
  simulateMockCallForOrder,
  startWhatsAppVoiceOrderSession,
  startWhatsAppVoiceOutreachForItem,
  syncNewOrdersToVoiceQueue,
  updateFollowUpMeta,
  type VoiceConfig,
} from "@/lib/voice-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authErrorResponse(err: unknown) {
  const status = err instanceof AuthError ? err.status : 401;
  const message = err instanceof Error ? err.message : "Authentication required.";
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    return authErrorResponse(err);
  }

  const url = new URL(req.url);
  const refreshWallet = url.searchParams.get("refreshWallet") === "1";
  const snapshot = await getVoiceAdminSnapshot(Date.now(), { refreshWallet });
  return NextResponse.json({ ok: true, ...snapshot });
}

type VoiceAdminBody =
  | { action: "save_config"; config: Partial<VoiceConfig> }
  | { action: "sync_new_orders" }
  | {
      action: "enqueue_order";
      orderId: string;
      allowMissingConsentOverride?: boolean;
      allowExistingOrderStatus?: boolean;
      forceRequeue?: boolean;
    }
  | {
      action: "simulate_call";
      orderId: string;
      scenario?: VoiceCallScenario;
      sendWhatsApp?: boolean;
      whatsappDryRun?: boolean;
      withAudio?: boolean;
    }
  | {
      action: "live_turn";
      orderId: string;
      customerText?: string;
      turnNumber?: number;
      transcriptSoFar?: VoiceTranscriptEntry[];
      startedAt?: number;
      sendWhatsApp?: boolean;
      whatsappDryRun?: boolean;
    }
  | { action: "tts"; text: string; voice?: TamilNeuralVoiceName; rate?: string }
  | { action: "transcribe_audio"; base64: string; mimeType?: string }
  | { action: "start_whatsapp_voice"; orderId: string; phone?: string; dryRun?: boolean }
  | { action: "send_wa_voice_item"; orderId: string; dryRun?: boolean }
  | { action: "call_mobile_live"; orderId: string; phone?: string; provider?: "bolna" | "exotel" }
  | { action: "retry_queue"; orderId: string }
  | { action: "resolve_handoff"; orderId: string; note?: string }
  | {
      action: "update_followup_meta";
      phone?: string;
      queueId?: string;
      leadId?: string;
      orderId?: string;
      assignedTo?: string;
      nextFollowUpAt?: number | null;
      autoCallAtScheduled?: boolean;
      staffNote?: string;
      resolved?: boolean;
    }
  | { action: "get_customer_360"; phoneOrId: string }
  | { action: "reconcile_calls"; staleAfterMs?: number }
  | { action: "process_due"; forceIgnoreKillSwitch?: boolean; dryRunWhatsApp?: boolean };

export async function POST(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    return authErrorResponse(err);
  }

  let body: VoiceAdminBody;
  try {
    body = (await req.json()) as VoiceAdminBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  if (body.action === "save_config") {
    await saveVoiceConfig(body.config || {});
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json({ ok: true, ...snapshot });
  }

  if (body.action === "sync_new_orders") {
    const sync = await syncNewOrdersToVoiceQueue();
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json({ ok: true, sync, ...snapshot });
  }

  if (body.action === "enqueue_order") {
    const res = await enqueueOrderForVoiceCall(body.orderId, {
      allowMissingConsentOverride: Boolean(body.allowMissingConsentOverride),
      allowExistingOrderStatus: Boolean(body.allowExistingOrderStatus),
      forceRequeue: Boolean(body.forceRequeue),
    });
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json({ ...res, ...snapshot }, { status: res.ok ? 200 : 400 });
  }

  if (body.action === "simulate_call") {
    const sim = await simulateMockCallForOrder(body.orderId, {
      scenario: body.scenario || "confirmed",
      sendWhatsApp: body.sendWhatsApp,
      whatsappDryRun: body.whatsappDryRun,
    });
    const spokenText =
      ("callLog" in sim && sim.callLog?.transcript?.find((t) => t.speaker === "agent")?.text) ||
      undefined;
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json(
      { ...sim, spokenText, ...snapshot },
      { status: sim.ok ? 200 : 400 }
    );
  }

  if (body.action === "live_turn") {
    const turn = await processLiveTamilTurn({
      orderId: body.orderId,
      customerText: body.customerText,
      turnNumber: body.turnNumber,
      transcriptSoFar: body.transcriptSoFar,
      startedAt: body.startedAt,
      sendWhatsApp: body.sendWhatsApp,
      whatsappDryRun: body.whatsappDryRun,
    });
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json({ ...turn, ...snapshot }, { status: turn.ok ? 200 : 400 });
  }

  if (body.action === "tts") {
    const tts = await synthesizeFastTamilSpeechDataUri(body.text || "", {
      voice: body.voice,
      rate: body.rate,
    });
    return NextResponse.json({
      ok: Boolean(tts.audioUri),
      agentAudioUri: tts.audioUri,
      engine: tts.engine,
    });
  }

  if (body.action === "transcribe_audio") {
    const parsed = await understandVoiceWithGemini({
      base64: String(body.base64 || ""),
      mimeType: String(body.mimeType || "audio/webm"),
      isOwner: false,
    });
    return NextResponse.json({
      ok: true,
      transcript: parsed?.transcript || "",
    });
  }

  if (body.action === "start_whatsapp_voice") {
    const waRes = await startWhatsAppVoiceOrderSession(
      body.orderId,
      body.phone,
      Boolean(body.dryRun)
    );
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json(
      { ...waRes, ...snapshot },
      { status: waRes.ok ? 200 : 400 }
    );
  }

  if (body.action === "send_wa_voice_item") {
    const waRes = await startWhatsAppVoiceOutreachForItem(body.orderId, {
      dryRun: Boolean(body.dryRun),
    });
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json(
      { ...waRes, ...snapshot },
      { status: waRes.ok ? 200 : 400 }
    );
  }

  if (body.action === "call_mobile_live") {
    const callRes = await dispatchRealMobileVoiceCall(body.orderId, {
      provider: body.provider,
      overridePhone: body.phone,
      allowMissingConsentOverride: true,
      mode: "simulator",
    });
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json(
      { ...callRes, ...snapshot },
      { status: callRes.ok ? 200 : 400 }
    );
  }

  if (body.action === "retry_queue") {
    const res = await enqueueOrderForVoiceCall(body.orderId, {
      allowMissingConsentOverride: true,
      allowExistingOrderStatus: true,
      forceRequeue: true,
      forceDirectCall: true,
    });
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json({ ...res, ...snapshot }, { status: res.ok ? 200 : 400 });
  }

  if (body.action === "resolve_handoff") {
    const ok = await markHumanFollowUpResolved(body.orderId, body.note || "Resolved in admin");
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json({ ok, ...snapshot }, { status: ok ? 200 : 400 });
  }

  if (body.action === "update_followup_meta") {
    const metaRes = await updateFollowUpMeta({
      phone: body.phone,
      queueId: body.queueId,
      leadId: body.leadId,
      orderId: body.orderId,
      assignedTo: body.assignedTo,
      nextFollowUpAt: body.nextFollowUpAt,
      autoCallAtScheduled: Boolean(body.autoCallAtScheduled),
      staffNote: body.staffNote,
      resolved: body.resolved,
    });
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json({ ...metaRes, ...snapshot });
  }

  if (body.action === "get_customer_360") {
    const profile = await getCustomer360Timeline(String(body.phoneOrId || ""));
    if (!profile) {
      return NextResponse.json({ ok: false, error: "Customer not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, profile });
  }

  if (body.action === "reconcile_calls") {
    const reconciled = await reconcileStaleVoiceCalls({
      staleAfterMs: typeof body.staleAfterMs === "number" ? body.staleAfterMs : 30_000,
    });
    const snapshot = await getVoiceAdminSnapshot(Date.now(), { refreshWallet: true });
    return NextResponse.json({ ok: true, reconciled, ...snapshot });
  }

  if (body.action === "process_due") {
    const proc = await processVoiceQueue({
      forceIgnoreKillSwitch: Boolean(body.forceIgnoreKillSwitch),
      dryRunWhatsApp: body.dryRunWhatsApp,
    });
    const snapshot = await getVoiceAdminSnapshot();
    return NextResponse.json({ ...proc, ...snapshot });
  }

  return NextResponse.json({ ok: false, error: "Unsupported action." }, { status: 400 });
}
