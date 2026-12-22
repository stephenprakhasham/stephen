import { rtdbGet } from "@/lib/whatsapp-bot";

export interface MeetScheduleInput {
  name: string;
  email: string;
  phone: string;
  service: string;
  date: string; // YYYY-MM-DD
  slot: string; // e.g. "04:00 PM - 04:30 PM IST"
  notes?: string;
}

export interface AutoMeetResult {
  ok: boolean;
  mode: "auto_api" | "manual_1click";
  meetLink?: string;
  htmlLink?: string;
  eventId?: string;
  calendarUrl: string;
  error?: string;
}

export interface GoogleCalendarAuthRecord {
  refreshToken: string;
  email?: string;
  connectedAt?: number;
}

const CALENDAR_AUTH_RTDB_PATH = "digitalMarketing/googleCalendarAuth";

const SLOT_START_HOUR_MAP: Array<{ pattern: RegExp; hour: number; minute: number; durationMin: number }> = [
  { pattern: /10\s*:\s*00\s*AM/i, hour: 10, minute: 0, durationMin: 30 },
  { pattern: /11\s*:\s*30\s*AM/i, hour: 11, minute: 30, durationMin: 30 },
  { pattern: /0?2\s*:\s*30\s*PM/i, hour: 14, minute: 30, durationMin: 30 },
  { pattern: /0?4\s*:\s*00\s*PM/i, hour: 16, minute: 0, durationMin: 30 },
  { pattern: /0?5\s*:\s*30\s*PM/i, hour: 17, minute: 30, durationMin: 30 },
  { pattern: /0?7\s*:\s*00\s*PM/i, hour: 19, minute: 0, durationMin: 30 },
];

/**
 * Parses YYYY-MM-DD + IST slot string into UTC start/end Date objects.
 * Defaults to 16:00 IST (30 min) if slot is custom/flexible.
 */
export function parseIstDateTimeRange(dateStr: string, slotStr: string): { start: Date; end: Date } {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? dateStr
    : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  let hour = 16;
  let minute = 0;
  let durationMin = 30;

  for (const item of SLOT_START_HOUR_MAP) {
    if (item.pattern.test(slotStr)) {
      hour = item.hour;
      minute = item.minute;
      durationMin = item.durationMin;
      break;
    }
  }

  if (!SLOT_START_HOUR_MAP.some((m) => m.pattern.test(slotStr))) {
    const m = slotStr.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
    if (m) {
      let h = Number(m[1]);
      const min = Number(m[2] || "0");
      const mer = (m[3] || "").toUpperCase();
      if (mer === "PM" && h < 12) h += 12;
      if (mer === "AM" && h === 12) h = 0;
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        hour = h;
        minute = min;
      }
    }
  }

  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const start = new Date(`${cleanDate}T${hh}:${mm}:00+05:30`);
  const end = new Date(start.getTime() + durationMin * 60 * 1000);
  return { start, end };
}

function toGCalUtcStamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildGoogleCalendarMeetUrl(input: MeetScheduleInput): string {
  const { start, end } = parseIstDateTimeRange(input.date, input.slot);
  const title = `YagaDigiNexus Live Demo — ${input.name} (${input.service})`;
  const detailsLines = [
    `Client Name: ${input.name}`,
    `WhatsApp / Phone: ${input.phone}`,
    `Email: ${input.email}`,
    `Service Interest: ${input.service}`,
    `Preferred Slot: ${input.date} · ${input.slot}`,
    input.notes ? `Notes: ${input.notes}` : "",
    "",
    "Booked via YagaDigiNexus AI Growth Platform (yagagroup.vercel.app/digital-marketing)",
  ].filter(Boolean);

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${toGCalUtcStamp(start)}/${toGCalUtcStamp(end)}`,
    details: detailsLines.join("\n"),
    location: "Google Meet",
    add: input.email,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function getGoogleCalendarOAuthCreds(): { clientId: string; clientSecret: string } {
  const clientId = (process.env.GOOGLE_CALENDAR_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CALENDAR_CLIENT_SECRET || process.env.YOUTUBE_CLIENT_SECRET || "").trim();
  return { clientId, clientSecret };
}

export async function getGoogleCalendarStatus(): Promise<{
  configured: boolean;
  email: string;
}> {
  const { clientId, clientSecret } = getGoogleCalendarOAuthCreds();
  if (!clientId || !clientSecret) {
    return { configured: false, email: "" };
  }
  const envRefresh = process.env.GOOGLE_CALENDAR_REFRESH_TOKEN?.trim();
  if (envRefresh) {
    return { configured: true, email: process.env.GOOGLE_CALENDAR_EMAIL?.trim() || "Configured via Env" };
  }
  const saved = await rtdbGet<GoogleCalendarAuthRecord>(CALENDAR_AUTH_RTDB_PATH).catch(() => null);
  if (saved?.refreshToken) {
    return { configured: true, email: saved.email || "Connected Google Account" };
  }
  return { configured: false, email: "" };
}

/**
 * Automatically creates a Google Calendar event with a live Google Meet conference link
 * and sends an official email invite (sendUpdates=all) to the customer's Email ID.
 */
export async function createGoogleCalendarMeetEvent(input: MeetScheduleInput): Promise<AutoMeetResult> {
  const calendarUrl = buildGoogleCalendarMeetUrl(input);
  const { clientId, clientSecret } = getGoogleCalendarOAuthCreds();

  let refresh = process.env.GOOGLE_CALENDAR_REFRESH_TOKEN?.trim() || "";
  if (!refresh) {
    const saved = await rtdbGet<GoogleCalendarAuthRecord>(CALENDAR_AUTH_RTDB_PATH).catch(() => null);
    refresh = saved?.refreshToken?.trim() || "";
  }

  if (!refresh || !clientId || !clientSecret) {
    return { ok: false, mode: "manual_1click", calendarUrl };
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refresh,
        grant_type: "refresh_token",
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: string };
    if (!tokenRes.ok || !tokenJson.access_token) {
      return {
        ok: false,
        mode: "manual_1click",
        calendarUrl,
        error: tokenJson.error || "Failed to refresh Google Calendar token",
      };
    }

    const { start, end } = parseIstDateTimeRange(input.date, input.slot);
    const requestId = `ydn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const eventRes = await fetch(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          summary: `YagaDigiNexus Live Demo — ${input.name}`,
          description: [
            `Service: ${input.service}`,
            `Client: ${input.name}`,
            `WhatsApp: +${input.phone}`,
            `Email: ${input.email}`,
            input.notes ? `Notes: ${input.notes}` : "",
            "",
            "Booked via YagaDigiNexus (https://yagagroup.vercel.app/digital-marketing)",
          ]
            .filter(Boolean)
            .join("\n"),
          start: { dateTime: start.toISOString(), timeZone: "Asia/Kolkata" },
          end: { dateTime: end.toISOString(), timeZone: "Asia/Kolkata" },
          attendees: [{ email: input.email, displayName: input.name }],
          reminders: {
            useDefault: false,
            overrides: [
              { method: "email", minutes: 30 },
              { method: "popup", minutes: 10 },
            ],
          },
          conferenceData: {
            createRequest: {
              requestId,
              conferenceSolutionKey: { type: "hangoutsMeet" },
            },
          },
        }),
      }
    );

    const eventJson = (await eventRes.json()) as {
      id?: string;
      htmlLink?: string;
      hangoutLink?: string;
      error?: { message?: string };
    };

    if (!eventRes.ok || !eventJson.hangoutLink) {
      return {
        ok: false,
        mode: "manual_1click",
        calendarUrl,
        error: eventJson.error?.message || "Calendar API did not return a Meet link",
      };
    }

    return {
      ok: true,
      mode: "auto_api",
      meetLink: eventJson.hangoutLink,
      htmlLink: eventJson.htmlLink,
      eventId: eventJson.id,
      calendarUrl,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "manual_1click",
      calendarUrl,
      error: err instanceof Error ? err.message : "Google Calendar request failed",
    };
  }
}
