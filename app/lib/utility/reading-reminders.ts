import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/app/lib/supabase/admin";
import { writeSystemAuditLog } from "@/app/lib/security/audit-log";
import { applyClientToEmailDesign } from "@/app/lib/utility/client-reading-email";
import { ResendRequestError, sendResendEmail } from "@/app/lib/utility/contact-email";
import { getResendCredentials } from "@/app/lib/utility/integrations";
import {
  getReadingMonthKey,
  getReadingWindowStatus,
  normalizeReadingWindowDays,
  readingReminderScheduleMessage,
} from "@/app/lib/utility/reading-window";
import {
  READING_REMINDER_SEND_GAP_MS,
  normalizeReminderBatchSize,
  normalizeReminderIntervalMinutes,
} from "@/app/lib/utility/reading-reminder-settings";
import { loadAdminSettings, loadClientForReadingEmail } from "@/app/lib/utility/repository";

const REMINDER_MIGRATION_MESSAGE =
  "Rādījumu atgādinājumi vēl nav datubāzē. Palaidiet migrāciju 024_reading_reminder_emails.sql.";
const SEND_TIME_BUDGET_MS = 25_000;

type ReminderControl = {
  enabled: boolean;
  batchSize: number;
  intervalMinutes: number;
  lastRunAt: string | null;
  lockToken: string;
  readingWindowDays: number;
};

type ReminderCandidate = {
  clientId: string;
  attempts: number;
};

type ReminderSnapshot = {
  sentCount: number;
  stoppedCount: number;
  pendingCount: number;
  candidates: ReminderCandidate[];
};

export type ReadingReminderStatus = {
  month: string;
  windowOpen: boolean;
  windowMessage: string;
  enabled: boolean;
  batchSize: number;
  intervalMinutes: number;
  lastRunAt: string | null;
  lastError: string;
  nextRunAt: string | null;
  sentCount: number;
  pendingCount: number;
  stoppedCount: number;
};

export type ReadingReminderRunResult = {
  outcome: "sent" | "skipped";
  message: string;
  sent: number;
  failed: number;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readableReminderError(message: string): string {
  if (
    message.includes("reading_reminder_snapshot") ||
    message.includes("reading_reminder_enabled") ||
    message.includes("reading_reminder_lock_token") ||
    message.includes("reading_reminder_sends")
  ) {
    return REMINDER_MIGRATION_MESSAGE;
  }

  return message;
}

const PUBLIC_CRON_ORIGIN = "https://www.uupis.com";

function publicSiteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim() ?? "";
  if (!configured) {
    return PUBLIC_CRON_ORIGIN;
  }

  try {
    const parsed = new URL(configured);
    const host = parsed.hostname.toLowerCase();
    if (host !== "localhost" && host !== "127.0.0.1") {
      return parsed.origin;
    }
  } catch {
    return PUBLIC_CRON_ORIGIN;
  }

  return PUBLIC_CRON_ORIGIN;
}

function reminderOrigin(): string {
  return publicSiteOrigin();
}

/** Adrese, ko cron-job.org izsauc katru minūti. Atslēga paliek galvenē, nevis saitē. */
export function readingReminderCronLink(): { url: string; authorization: string } {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  return {
    url: `${publicSiteOrigin()}/api/cron/reading-reminders`,
    authorization: secret ? `Bearer ${secret}` : "",
  };
}

function isDeliverableEmail(value: string): boolean {
  const email = value.trim();
  return email.length >= 5 && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function shouldPauseBatch(error: unknown): boolean {
  if (error instanceof ResendRequestError) {
    return error.status === 429 || error.status >= 500;
  }

  return error instanceof Error && error.message.includes("Resend nav ieslēgts");
}

function nextReminderRunAt(
  lastRunAt: string | null,
  intervalMinutes: number,
  enabled: boolean,
  windowOpen: boolean,
): string | null {
  if (!enabled || !windowOpen || !lastRunAt) {
    return null;
  }

  const last = Date.parse(lastRunAt);
  if (!Number.isFinite(last)) {
    return null;
  }

  const next = last + intervalMinutes * 60_000;
  if (next <= Date.now()) {
    return null;
  }

  return new Date(next).toISOString();
}

function readCount(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

function readSnapshot(data: unknown): ReminderSnapshot {
  let parsed = data;
  if (typeof data === "string") {
    try {
      parsed = JSON.parse(data) as unknown;
    } catch {
      throw new Error("Neizdevās nolasīt atgādinājumu rindu.");
    }
  }

  const row = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!row || typeof row !== "object") {
    throw new Error("Neizdevās nolasīt atgādinājumu rindu.");
  }

  const value = row as Record<string, unknown>;
  const candidates = Array.isArray(value.candidates) ? value.candidates : [];

  return {
    sentCount: readCount(value.sentCount),
    stoppedCount: readCount(value.stoppedCount),
    pendingCount: readCount(value.pendingCount),
    candidates: candidates.flatMap((item) => {
      if (!item || typeof item !== "object") {
        return [];
      }

      const clientId = String((item as { clientId?: unknown }).clientId ?? "");
      const attempts = Number((item as { attempts?: unknown }).attempts ?? 0);
      if (!/^[0-9a-f-]{36}$/i.test(clientId)) {
        return [];
      }

      return [{ clientId, attempts: Number.isFinite(attempts) ? Math.max(0, Math.trunc(attempts)) : 0 }];
    }),
  };
}

async function loadSnapshot(month: string, limit: number): Promise<ReminderSnapshot> {
  const supabase = createAdminClient();
  const result = await supabase.rpc("reading_reminder_snapshot", {
    p_month: month,
    p_limit: limit,
  });

  if (result.error) {
    throw new Error(readableReminderError(result.error.message));
  }

  return readSnapshot(result.data);
}

async function loadControl(): Promise<ReminderControl> {
  const supabase = createAdminClient();
  const result = await supabase
    .from("contact_settings")
    .select(
      "reading_reminder_enabled, reading_reminder_batch_size, reading_reminder_interval_minutes, reading_reminder_last_run_at, reading_reminder_lock_token, reading_window_days",
    )
    .eq("id", 1)
    .maybeSingle();

  if (result.error) {
    throw new Error(readableReminderError(result.error.message));
  }

  if (!result.data) {
    throw new Error("Kontaktu iestatījumi nav atrasti.");
  }

  const row = result.data as {
    reading_reminder_enabled?: boolean | null;
    reading_reminder_batch_size?: number | string | null;
    reading_reminder_interval_minutes?: number | string | null;
    reading_reminder_last_run_at?: string | null;
    reading_reminder_lock_token?: string | null;
    reading_window_days?: number | string | null;
  };

  return {
    enabled: row.reading_reminder_enabled === true,
    batchSize: normalizeReminderBatchSize(Number(row.reading_reminder_batch_size ?? 10)),
    intervalMinutes: normalizeReminderIntervalMinutes(Number(row.reading_reminder_interval_minutes ?? 1)),
    lastRunAt: row.reading_reminder_last_run_at ?? null,
    lockToken: row.reading_reminder_lock_token ?? "",
    readingWindowDays: normalizeReadingWindowDays(Number(row.reading_window_days ?? 0)),
  };
}

function loadEmailDesign(): string {
  try {
    return readFileSync(path.join(process.cwd(), "email-design.html"), "utf8");
  } catch {
    throw new Error("Nav e-pasta dizaina faila email-design.html.");
  }
}

async function claimRun(control: ReminderControl): Promise<string | null> {
  const supabase = createAdminClient();
  const token = randomUUID();
  const result = await supabase
    .from("contact_settings")
    .update({
      reading_reminder_last_run_at: new Date().toISOString(),
      reading_reminder_lock_token: token,
    })
    .eq("id", 1)
    .eq("reading_reminder_enabled", true)
    .eq("reading_reminder_lock_token", control.lockToken)
    .select("reading_reminder_lock_token")
    .maybeSingle();

  if (result.error) {
    throw new Error(readableReminderError(result.error.message));
  }

  return result.data ? token : null;
}

async function recordSend(input: {
  clientId: string;
  month: string;
  attempts: number;
  status: "sent" | "failed";
  error: string;
}): Promise<void> {
  const supabase = createAdminClient();
  const result = await supabase.from("reading_reminder_sends").upsert(
    {
      client_id: input.clientId,
      month: input.month,
      status: input.status,
      error: input.error.slice(0, 300),
      attempts: Math.min(10, input.attempts + 1),
      sent_at: new Date().toISOString(),
    },
    { onConflict: "client_id,month" },
  );

  if (result.error) {
    throw new Error(result.error.message);
  }
}

async function setLastError(lockToken: string, message: string): Promise<void> {
  const supabase = createAdminClient();
  await supabase
    .from("contact_settings")
    .update({ reading_reminder_last_error: message.slice(0, 300) })
    .eq("id", 1)
    .eq("reading_reminder_lock_token", lockToken);
}

export async function loadReadingReminderStatus(): Promise<ReadingReminderStatus> {
  const month = getReadingMonthKey();
  const [settings, snapshot] = await Promise.all([
    loadAdminSettings(),
    loadSnapshot(month, 0),
  ]);
  const window = getReadingWindowStatus(settings.readingWindowDays);

  return {
    month,
    windowOpen: window.open,
    windowMessage: readingReminderScheduleMessage(settings.readingWindowDays),
    enabled: settings.readingReminderEnabled,
    batchSize: settings.readingReminderBatchSize,
    intervalMinutes: settings.readingReminderIntervalMinutes,
    lastRunAt: settings.readingReminderLastRunAt,
    lastError: settings.readingReminderLastError,
    nextRunAt: nextReminderRunAt(
      settings.readingReminderLastRunAt,
      settings.readingReminderIntervalMinutes,
      settings.readingReminderEnabled,
      window.open,
    ),
    sentCount: snapshot.sentCount,
    pendingCount: snapshot.pendingCount,
    stoppedCount: snapshot.stoppedCount,
  };
}

async function finishRun(input: {
  message: string;
  sent: number;
  failed: number;
  source: "cron" | "admin";
}): Promise<ReadingReminderRunResult> {
  if (input.source === "cron" && (input.sent > 0 || input.failed > 0)) {
    await writeSystemAuditLog({
      action: "reading_reminder_cron",
      entityType: "reading_reminder",
      entityId: "1",
      details: { sent: input.sent, failed: input.failed },
    });
  }

  return {
    outcome: "sent",
    message: input.message,
    sent: input.sent,
    failed: input.failed,
  };
}

export async function runReadingReminders(options: {
  force: boolean;
  source: "cron" | "admin";
}): Promise<ReadingReminderRunResult> {
  const control = await loadControl();
  const window = getReadingWindowStatus(control.readingWindowDays);
  const month = getReadingMonthKey();

  const skipped = (message: string): ReadingReminderRunResult => ({
    outcome: "skipped",
    message,
    sent: 0,
    failed: 0,
  });

  if (!control.enabled) {
    return skipped("Atgādinājumi ir izslēgti.");
  }

  if (!window.open) {
    return skipped(readingReminderScheduleMessage(control.readingWindowDays));
  }

  if (!options.force && control.lastRunAt) {
    const elapsed = Date.now() - Date.parse(control.lastRunAt);
    if (Number.isFinite(elapsed) && elapsed < control.intervalMinutes * 60_000) {
      return skipped("Intervāls vēl nav pagājis.");
    }
  }

  const resend = await getResendCredentials().catch(() => null);
  if (!resend) {
    const supabase = createAdminClient();
    await supabase
      .from("contact_settings")
      .update({
        reading_reminder_last_error: "Resend nav ieslēgts. Ieslēdziet to sadaļā Integrācijas.",
      })
      .eq("id", 1);
    return skipped("Resend nav ieslēgts. Ieslēdziet to sadaļā Integrācijas.");
  }

  const design = loadEmailDesign();
  const lockToken = await claimRun(control);
  if (!lockToken) {
    return skipped("Izsūtīšanu šobrīd neizdevās sākt. Mēģiniet pēc brīža.");
  }

  const snapshot = await loadSnapshot(month, control.batchSize);
  const startedAt = Date.now();
  let sent = 0;
  let failed = 0;
  let pausedMessage = "";
  let firstFailure = "";

  try {
  for (const [index, candidate] of snapshot.candidates.entries()) {
    if (index > 0) {
      await sleep(READING_REMINDER_SEND_GAP_MS);
    }

    if (Date.now() - startedAt > SEND_TIME_BUDGET_MS) {
      pausedMessage = "Porcija apstājās, lai pieprasījums nepārsniegtu laiku. Atlikušie aizies nākamajā reizē.";
      break;
    }

    const loaded = await loadClientForReadingEmail(candidate.clientId);
    if (!loaded || !isDeliverableEmail(loaded.client.email)) {
      await recordSend({
        clientId: candidate.clientId,
        month,
        attempts: candidate.attempts,
        status: "failed",
        error: "Nav derīga e-pasta adrese.",
      });
      failed += 1;
      if (!firstFailure) {
        firstFailure = "Nav derīga e-pasta adrese.";
      }
      continue;
    }

    let rendered: ReturnType<typeof applyClientToEmailDesign>;
    try {
      rendered = applyClientToEmailDesign(design, {
        client: loaded.client,
        meters: loaded.meters,
        origin: reminderOrigin(),
      });
    } catch (error) {
      pausedMessage = error instanceof Error ? error.message : "Neizdevās sagatavot e-pastu.";
      break;
    }

    try {
      await sendResendEmail({
        to: loaded.client.email.trim(),
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
      await recordSend({
        clientId: candidate.clientId,
        month,
        attempts: candidate.attempts,
        status: "sent",
        error: "",
      });
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Neizdevās nosūtīt e-pastu.";
      if (shouldPauseBatch(error)) {
        pausedMessage = message;
        break;
      }

      await recordSend({
        clientId: candidate.clientId,
        month,
        attempts: candidate.attempts,
        status: "failed",
        error: message,
      });
      failed += 1;
      if (!firstFailure) {
        firstFailure = message;
      }
    }
  }
  } catch (error) {
    pausedMessage = error instanceof Error ? error.message : "Izsūtīšana apstājās.";
  }

  const runError = pausedMessage || (failed > 0 ? firstFailure : "");
  await setLastError(lockToken, runError);

  const message = pausedMessage
    ? `${pausedMessage} Nosūtīti: ${sent}. Neizdevās: ${failed}.`
    : snapshot.candidates.length === 0
      ? "Šomēnes vairs nav klientu, kuriem jāsūta atgādinājums."
      : `Nosūtīti: ${sent}. Neizdevās: ${failed}.`;

  return finishRun({ message, sent, failed, source: options.source });
}
