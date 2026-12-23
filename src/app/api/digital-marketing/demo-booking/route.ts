import { NextRequest, NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { rtdbDelete, rtdbGet, rtdbPatch, rtdbSet } from "@/lib/whatsapp-bot";
import { sendWhatsAppText } from "@/lib/whatsapp-cloud";
import {
  buildGoogleCalendarMeetUrl,
  createGoogleCalendarMeetEvent,
  getGoogleCalendarStatus,
} from "@/lib/google-meet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type DemoBookingStatus = "pending_chat" | "meet_scheduled" | "completed" | "cancelled";

export interface DemoBookingRecord {
  bookingId: string;
  name: string;
  phone: string;
  email: string;
  service: string;
  preferredDate: string;
  preferredSlot: string;
  confirmedDate: string;
  confirmedSlot: string;
  meetLink: string;
  calendarUrl: string;
  meetMode: "auto_api" | "manual_1click";
  status: DemoBookingStatus;
  source: "website_form" | "website_chat" | "whatsapp" | "admin_manual";
  notes: string;
  createdAt: number;
  updatedAt: number;
}

const RTDB_PATH = "digitalMarketing/demoBookings";

function normalizeWaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function getOwnerWaPhone(): string {
  const raw = process.env.NEXT_PUBLIC_YAGA_WHATSAPP || "919787608569";
  return normalizeWaPhone(raw);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function unauthorizedOrError(err: unknown) {
  const status = err instanceof AuthError ? err.status : 401;
  const message = err instanceof Error ? err.message : "Authentication required.";
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function GET(req: NextRequest) {
  try {
    await requireWhatsAppAdmin(req);
    const raw = (await rtdbGet<Record<string, DemoBookingRecord>>(RTDB_PATH)) || {};
    const bookings = Object.values(raw)
      .filter((b): b is DemoBookingRecord => Boolean(b && b.bookingId))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const calStatus = await getGoogleCalendarStatus();

    return NextResponse.json({
      ok: true,
      autoMeetConfigured: calStatus.configured,
      connectedEmail: calStatus.email,
      bookings,
    });
  } catch (err) {
    return unauthorizedOrError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      name?: string;
      phone?: string;
      email?: string;
      service?: string;
      preferredDate?: string;
      preferredSlot?: string;
      source?: "website_form" | "website_chat" | "whatsapp" | "admin_manual";
      notes?: string;
    };

    const name = String(body?.name || "").trim();
    const phone = normalizeWaPhone(String(body?.phone || ""));
    const email = String(body?.email || "").trim().toLowerCase();
    const service = String(body?.service || "YagaDigiNexus Live Demo").trim();
    const preferredDate =
      String(body?.preferredDate || "").trim() ||
      new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const preferredSlot = String(body?.preferredSlot || "Flexible — Confirm on Chat").trim();
    const source = body?.source || "website_form";
    const notes = String(body?.notes || "").trim();

    if (!name || phone.length < 10) {
      return NextResponse.json(
        { ok: false, error: "Valid name and 10-digit WhatsApp number are required." },
        { status: 400 }
      );
    }
    if (!isValidEmail(email)) {
      return NextResponse.json(
        { ok: false, error: "Valid email ID is required to send the Google Meet invite." },
        { status: 400 }
      );
    }

    const bookingId = `demo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const meetResult = await createGoogleCalendarMeetEvent({
      name,
      email,
      phone,
      service,
      date: preferredDate,
      slot: preferredSlot,
      notes,
    });

    const now = Date.now();
    const booking: DemoBookingRecord = {
      bookingId,
      name,
      phone,
      email,
      service,
      preferredDate,
      preferredSlot,
      confirmedDate: preferredDate,
      confirmedSlot: preferredSlot,
      meetLink: meetResult.meetLink || "",
      calendarUrl: meetResult.calendarUrl,
      meetMode: meetResult.mode,
      status: meetResult.meetLink ? "meet_scheduled" : "pending_chat",
      source,
      notes,
      createdAt: now,
      updatedAt: now,
    };

    await rtdbSet(`${RTDB_PATH}/${bookingId}`, booking);

    // Best-effort WhatsApp notifications (Owner alert + Customer confirmation)
    const ownerPhone = getOwnerWaPhone();
    const ownerMsg = [
      `📅 *NEW YagaDigiNexus LIVE DEMO BOOKING*`,
      `• *Name:* ${name}`,
      `• *WhatsApp:* +${phone}`,
      `• *Email:* ${email}`,
      `• *Service:* ${service}`,
      `• *Preferred:* ${preferredDate} (${preferredSlot})`,
      notes ? `• *Notes:* ${notes}` : "",
      meetResult.meetLink
        ? `• *Auto Google Meet:* ${meetResult.meetLink}`
        : `• *1-Click Create Meet:* ${meetResult.calendarUrl}`,
      `• *Chat with Client:* https://wa.me/${phone}`,
    ]
      .filter(Boolean)
      .join("\n");

    const customerMsg = meetResult.meetLink
      ? [
          `வணக்கம் *${name}*! 🙏`,
          `உங்கள் *YagaDigiNexus Live Demo* புக் செய்யப்பட்டுவிட்டது.`,
          `• *Service:* ${service}`,
          `• *Date & Time:* ${preferredDate} · ${preferredSlot}`,
          `• *Email Invite Sent:* ${email}`,
          `• *Google Meet Link:* ${meetResult.meetLink}`,
          `நேரத்தை மாற்ற வேண்டுமா? இங்கே மெசேஜ் செய்யுங்கள்!`,
        ].join("\n")
      : [
          `வணக்கம் *${name}*! 🙏`,
          `உங்கள் *YagaDigiNexus Live Demo* கோரிக்கை பதிவாகிவிட்டது.`,
          `• *Service:* ${service}`,
          `• *Preferred:* ${preferredDate} · ${preferredSlot}`,
          `• *Email:* ${email}`,
          `எங்கள் டீம் இப்போது உங்களிடம் சாட்டில் நேரத்தை உறுதி செய்து, *Google Meet Invite*-ஐ உங்கள் ஈமெயிலுக்கு அனுப்புவார்கள்!`,
        ].join("\n");

    await Promise.allSettled([
      sendWhatsAppText(ownerPhone, ownerMsg),
      sendWhatsAppText(phone, customerMsg),
    ]);

    return NextResponse.json({
      ok: true,
      booking,
      meetMode: meetResult.mode,
      meetLink: booking.meetLink,
      calendarUrl: booking.calendarUrl,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save demo booking" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireWhatsAppAdmin(req);
    const body = (await req.json()) as {
      bookingId?: string;
      status?: DemoBookingStatus;
      confirmedDate?: string;
      confirmedSlot?: string;
      meetLink?: string;
      notes?: string;
      notifyCustomer?: boolean;
      action?: "create_meet";
    };

    const bookingId = String(body?.bookingId || "").trim();
    if (!bookingId) {
      return NextResponse.json({ ok: false, error: "bookingId is required." }, { status: 400 });
    }

    const existing = await rtdbGet<DemoBookingRecord>(`${RTDB_PATH}/${bookingId}`);
    if (!existing) {
      return NextResponse.json({ ok: false, error: "Demo booking not found." }, { status: 404 });
    }

    const confirmedDate = body.confirmedDate ?? existing.confirmedDate ?? existing.preferredDate;
    const confirmedSlot = body.confirmedSlot ?? existing.confirmedSlot ?? existing.preferredSlot;
    const notes = body.notes ?? existing.notes ?? "";
    let meetLink = body.meetLink ?? existing.meetLink ?? "";
    let status = body.status ?? existing.status;

    const calendarUrl = buildGoogleCalendarMeetUrl({
      name: existing.name,
      email: existing.email,
      phone: existing.phone,
      service: existing.service,
      date: confirmedDate,
      slot: confirmedSlot,
      notes,
    });

    let autoMeetError = "";
    if (body.action === "create_meet" && !meetLink) {
      const auto = await createGoogleCalendarMeetEvent({
        name: existing.name,
        email: existing.email,
        phone: existing.phone,
        service: existing.service,
        date: confirmedDate,
        slot: confirmedSlot,
        notes,
      });
      if (auto.meetLink) {
        meetLink = auto.meetLink;
        status = "meet_scheduled";
      } else if (auto.error) {
        autoMeetError = auto.error;
      }
    }

    const patchData: Partial<DemoBookingRecord> = {
      confirmedDate,
      confirmedSlot,
      meetLink,
      calendarUrl,
      status,
      notes,
      updatedAt: Date.now(),
    };

    await rtdbPatch(`${RTDB_PATH}/${bookingId}`, patchData);

    let whatsappNotified = false;
    if (body.notifyCustomer) {
      const msg = [
        `வணக்கம் *${existing.name}*! ✅`,
        `உங்கள் *YagaDigiNexus Live Google Meet Demo* உறுதி செய்யப்பட்டுவிட்டது:`,
        `• *Service:* ${existing.service}`,
        `• *Date & Time:* ${confirmedDate} · ${confirmedSlot}`,
        `• *Email Invite:* ${existing.email}`,
        meetLink ? `• *Google Meet Link:* ${meetLink}` : "",
        `சரியான நேரத்தில் சந்திப்போம்!`,
      ]
        .filter(Boolean)
        .join("\n");
      const res = await sendWhatsAppText(existing.phone, msg).catch(() => null);
      whatsappNotified = Boolean(res?.ok);
    }

    return NextResponse.json({
      ok: true,
      booking: { ...existing, ...patchData },
      calendarUrl,
      whatsappNotified,
      autoMeetError,
    });
  } catch (err) {
    return unauthorizedOrError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireWhatsAppAdmin(req);
    const bookingId = req.nextUrl.searchParams.get("bookingId")?.trim();
    if (!bookingId) {
      return NextResponse.json({ ok: false, error: "bookingId is required." }, { status: 400 });
    }
    await rtdbDelete(`${RTDB_PATH}/${bookingId}`);
    return NextResponse.json({ ok: true, deleted: bookingId });
  } catch (err) {
    return unauthorizedOrError(err);
  }
}
