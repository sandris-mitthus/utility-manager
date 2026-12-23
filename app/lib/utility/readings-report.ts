import { createAdminClient } from "@/app/lib/supabase/admin";
import { sendEmailWithAttachments } from "@/app/lib/utility/contact-email";
import { cronJobLink } from "@/app/lib/utility/cron-link";
import { loadAdminReadingsCsv, loadAdminSettings } from "@/app/lib/utility/repository";
import { getReadingMonthKey } from "@/app/lib/utility/reading-window";
import {
  readingsReportFilename,
  renderReadingsReportEmail,
} from "@/app/lib/utility/readings-report-email";

const REPORT_TIME_ZONE = "Europe/Riga";
const REPORT_LOCK_MS = 2 * 60_000;

export type ReadingsReportStatus = {
  email: string;
  sendDay: number | null;
  sendTime: string;
  lastSentAt: string | null;
  lastSentMonth: string;
  lastError: string;
  configured: boolean;
};

export type ReadingsReportSendResult = {
  sent: boolean;
  skipped: boolean;
  message: string;
  month: string;
  lastSentAt: string | null;
};

type ReportSettingsRow = {
  readings_report_email: string | null;
  readings_report_send_day: number | string | null;
  readings_report_send_time: string | null;
  readings_report_last_sent_at: string | null;
  readings_report_last_sent_month: string | null;
  readings_report_last_error: string | null;
  readings_report_sent_schedule: string | null;
  readings_report_lock_token: string | null;
  readings_report_locked_at: string | null;
};

type RigaDateTimeParts = {
  date: string;
  time: string;
  year: number;
  month: number;
  day: number;
};

function rigaDateTimeParts(now: Date): RigaDateTimeParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: REPORT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  const year = Number(read("year"));
  const month = Number(read("month"));
  const day = Number(read("day"));

  return {
    date: `${read("year")}-${read("month")}-${read("day")}`,
    time: `${read("hour")}:${read("minute")}`,
    year,
    month,
    day,
  };
}

function normalizeTime(value: string | null | undefined): string {
  const match = value?.trim().match(/^(\d{2}):(\d{2})/);
  return match ? `${match[1]}:${match[2]}` : "";
}

function normalizeDay(value: number | string | null | undefined): number | null {
  const day = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return null;
  }
  return day;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function scheduledDayForMonth(sendDay: number, year: number, month: number): number {
  return Math.min(sendDay, daysInMonth(year, month));
}

function monthScheduleKey(now: RigaDateTimeParts): string {
  return `${now.year}-${String(now.month).padStart(2, "0")}`;
}

function isMonthlyScheduleReached(
  now: RigaDateTimeParts,
  sendDay: number,
  sendTime: string,
): boolean {
  const targetDay = scheduledDayForMonth(sendDay, now.year, now.month);
  if (now.day > targetDay) {
    return true;
  }
  if (now.day < targetDay) {
    return false;
  }
  return now.time >= sendTime;
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function loadReportRow(): Promise<ReportSettingsRow> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("contact_settings")
    .select(
      "readings_report_email, readings_report_send_day, readings_report_send_time, readings_report_last_sent_at, readings_report_last_sent_month, readings_report_last_error, readings_report_sent_schedule, readings_report_lock_token, readings_report_locked_at",
    )
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error("Kontaktu iestatījumi nav atrasti.");
  }

  return data as ReportSettingsRow;
}

async function saveReportState(patch: Record<string, string | null>): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("contact_settings").update(patch).eq("id", 1);
  if (error) {
    throw new Error(error.message);
  }
}

export async function loadReadingsReportStatus(): Promise<ReadingsReportStatus> {
  const settings = await loadAdminSettings();
  const email = settings.readingsReportEmail.trim();
  const sendDay = settings.readingsReportSendDay;
  const sendTime = settings.readingsReportSendTime;

  return {
    email,
    sendDay,
    sendTime,
    lastSentAt: settings.readingsReportLastSentAt,
    lastSentMonth: settings.readingsReportLastSentMonth,
    lastError: settings.readingsReportLastError,
    configured: Boolean(email && sendDay && sendTime),
  };
}

export function readingsReportCronLink() {
  return cronJobLink("/api/cron/readings-report");
}

async function acquireReportLock(): Promise<string | null> {
  const token = crypto.randomUUID();
  const now = new Date();
  const staleBefore = new Date(now.getTime() - REPORT_LOCK_MS).toISOString();
  const supabase = createAdminClient();
  const current = await loadReportRow();
  const lockedAt = current.readings_report_locked_at;
  const lockHeld =
    Boolean(current.readings_report_lock_token?.trim()) &&
    lockedAt !== null &&
    lockedAt > staleBefore;

  if (lockHeld) {
    return null;
  }

  const { data, error } = await supabase
    .from("contact_settings")
    .update({
      readings_report_lock_token: token,
      readings_report_locked_at: now.toISOString(),
    })
    .eq("id", 1)
    .eq("readings_report_lock_token", current.readings_report_lock_token ?? "")
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? token : null;
}

async function releaseReportLock(token: string): Promise<void> {
  const supabase = createAdminClient();
  await supabase
    .from("contact_settings")
    .update({ readings_report_lock_token: "", readings_report_locked_at: null })
    .eq("id", 1)
    .eq("readings_report_lock_token", token);
}

async function sendReadingsReportCsv(month: string, email: string): Promise<string> {
  const csv = await loadAdminReadingsCsv(month);
  const rendered = renderReadingsReportEmail(month);
  await sendEmailWithAttachments({
    to: email,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    attachments: [
      {
        filename: readingsReportFilename(month),
        content: `\uFEFF${csv}`,
        contentType: "text/csv; charset=utf-8",
      },
    ],
  });
  return new Date().toISOString();
}

export async function sendReadingsReportNow(month: string): Promise<ReadingsReportSendResult> {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error("Nederīgs mēnesis.");
  }

  const row = await loadReportRow();
  const email = row.readings_report_email?.trim() ?? "";
  if (!isValidEmail(email)) {
    throw new Error("Iestatījumos norādiet e-pastu, uz kuru sūtīt atskaiti.");
  }

  const lock = await acquireReportLock();
  if (!lock) {
    throw new Error("Atskaite jau tiek sūtīta. Mēģiniet pēc brīža.");
  }

  try {
    const sentAt = await sendReadingsReportCsv(month, email);
    const sendDay = normalizeDay(row.readings_report_send_day);
    const sendTime = normalizeTime(row.readings_report_send_time);
    const now = rigaDateTimeParts(new Date());
    const scheduleReached =
      sendDay !== null && Boolean(sendTime) && isMonthlyScheduleReached(now, sendDay, sendTime);

    await saveReportState({
      readings_report_last_sent_at: sentAt,
      readings_report_last_sent_month: month,
      readings_report_last_error: "",
      ...(scheduleReached ? { readings_report_sent_schedule: monthScheduleKey(now) } : {}),
    });

    return {
      sent: true,
      skipped: false,
      message: `Atskaite nosūtīta uz ${email}.`,
      month,
      lastSentAt: sentAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Neizdevās nosūtīt atskaiti.";
    await saveReportState({ readings_report_last_error: message }).catch(() => undefined);
    throw error instanceof Error ? error : new Error(message);
  } finally {
    await releaseReportLock(lock);
  }
}

export async function runScheduledReadingsReport(): Promise<ReadingsReportSendResult> {
  const row = await loadReportRow();
  const email = row.readings_report_email?.trim() ?? "";
  const sendDay = normalizeDay(row.readings_report_send_day);
  const sendTime = normalizeTime(row.readings_report_send_time);
  const month = getReadingMonthKey();
  const now = rigaDateTimeParts(new Date());
  const scheduleKey = monthScheduleKey(now);

  if (!isValidEmail(email) || sendDay === null || !sendTime) {
    return {
      sent: false,
      skipped: true,
      message: "Atskaites e-pasts, mēneša diena vai laiks nav norādīts.",
      month,
      lastSentAt: row.readings_report_last_sent_at,
    };
  }

  if (!isMonthlyScheduleReached(now, sendDay, sendTime)) {
    return {
      sent: false,
      skipped: true,
      message: "Atskaites nosūtīšanas laiks vēl nav pienācis.",
      month,
      lastSentAt: row.readings_report_last_sent_at,
    };
  }

  if ((row.readings_report_sent_schedule ?? "") === scheduleKey) {
    return {
      sent: false,
      skipped: true,
      message: "Šī mēneša atskaite jau ir nosūtīta.",
      month,
      lastSentAt: row.readings_report_last_sent_at,
    };
  }

  const lock = await acquireReportLock();
  if (!lock) {
    return {
      sent: false,
      skipped: true,
      message: "Atskaite jau tiek sūtīta.",
      month,
      lastSentAt: row.readings_report_last_sent_at,
    };
  }

  try {
    const latest = await loadReportRow();
    if ((latest.readings_report_sent_schedule ?? "") === scheduleKey) {
      return {
        sent: false,
        skipped: true,
        message: "Šī mēneša atskaite jau ir nosūtīta.",
        month,
        lastSentAt: latest.readings_report_last_sent_at,
      };
    }

    const sentAt = await sendReadingsReportCsv(month, email);
    await saveReportState({
      readings_report_last_sent_at: sentAt,
      readings_report_last_sent_month: month,
      readings_report_last_error: "",
      readings_report_sent_schedule: scheduleKey,
    });

    return {
      sent: true,
      skipped: false,
      message: `Atskaite nosūtīta uz ${email}.`,
      month,
      lastSentAt: sentAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Neizdevās nosūtīt atskaiti.";
    await saveReportState({ readings_report_last_error: message }).catch(() => undefined);
    throw error instanceof Error ? error : new Error(message);
  } finally {
    await releaseReportLock(lock);
  }
}
