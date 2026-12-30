import { createHash } from "node:crypto";
import { writeSystemAuditLog } from "@/app/lib/security/audit-log";
import { createAdminClient } from "@/app/lib/supabase/admin";
import { ResendRequestError, sendResendEmail } from "@/app/lib/utility/contact-email";
import {
  EMAIL_INBOX_LIST_LIMIT,
  claimEmailForward,
  countForwardedEmails,
  countUnforwardedEmails,
  finishEmailForward,
  listUnforwardedEmails,
  reparseOutdatedEmailInboxMessages,
  resetEmailForwardAttempts,
} from "@/app/lib/utility/email-inbox-repository";
import { findClientForParsedEmail, isValidEmail, normalizeEmail } from "@/app/lib/utility/helpers";
import { getResendCredentials } from "@/app/lib/utility/integrations";
import { READING_REMINDER_SEND_GAP_MS } from "@/app/lib/utility/reading-reminder-settings";
import { loadAdminSettings } from "@/app/lib/utility/repository";
import { loadMatchContextForMessages } from "@/app/lib/utility/email-match-context";
import { enrichParsedEmailWithClientMeters } from "@/app/lib/utility/match-parsed-email-readings";
import { TEXT_FORWARD_MAX_ATTEMPTS, isTextEmail } from "@/app/lib/utility/text-email";
import type { EmailInboxMessage } from "@/app/lib/utility/types";

const SEND_TIME_BUDGET_MS = 25_000;
const RESEND_OFF_MESSAGE = "Resend nav ieslēgts. Ieslēdziet to sadaļā Integrācijas.";

export type TextForwardSettings = {
  email: string;
  batchSize: number;
  intervalMinutes: number;
};

export type TextForwardStatus = TextForwardSettings & {
  lastRunAt: string | null;
  lastError: string;
  nextRunAt: string | null;
  forwardedCount: number;
  pendingCount: number;
  stoppedCount: number;
};

export type TextForwardRunResult = {
  outcome: "sent" | "skipped";
  message: string;
  sent: number;
  failed: number;
};

type SettingsRow = {
  forward_email: string;
  batch_size: number;
  interval_minutes: number;
  last_run_at: string | null;
  last_error: string;
};

async function loadSettingsRow(): Promise<SettingsRow> {
  const { data, error } = await createAdminClient()
    .from("text_forward_settings")
    .select("forward_email, batch_size, interval_minutes, last_run_at, last_error")
    .eq("id", 1)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as SettingsRow;
}

/** Rinda: teksta e-pasti, kas vēl nav pārsūtīti. Paša saņēmēja vēstules neņem, lai neveidotos aplis. */
async function loadQueue(forwardEmail: string): Promise<EmailInboxMessage[]> {
  const recipient = normalizeEmail(forwardEmail);
  const messages = await listUnforwardedEmails();
  if (messages.length === 0) {
    return [];
  }

  const { clients, meters } = await loadMatchContextForMessages(messages);

  return messages.filter(
    (message) =>
      isTextEmail(
        message,
        enrichParsedEmailWithClientMeters(
          message.parsed,
          findClientForParsedEmail(clients, message.parsed),
          meters,
        ).matchedReadings,
      ) &&
      !/^Rādījumi iesniegti\b/i.test(message.subject.trim()) &&
      (!recipient || normalizeEmail(message.fromAddress) !== recipient),
  );
}

export async function loadTextForwardStatus(): Promise<TextForwardStatus> {
  const row = await loadSettingsRow();
  const [queue, forwardedCount] = await Promise.all([
    loadQueue(row.forward_email),
    countForwardedEmails(),
  ]);
  const nextRun = row.last_run_at
    ? Date.parse(row.last_run_at) + row.interval_minutes * 60_000
    : Number.NaN;

  return {
    email: row.forward_email,
    batchSize: row.batch_size,
    intervalMinutes: row.interval_minutes,
    lastRunAt: row.last_run_at,
    lastError: row.last_error,
    nextRunAt: row.forward_email && nextRun > Date.now() ? new Date(nextRun).toISOString() : null,
    forwardedCount,
    pendingCount: queue.filter((item) => item.forwardAttempts < TEXT_FORWARD_MAX_ATTEMPTS).length,
    stoppedCount: queue.filter((item) => item.forwardAttempts >= TEXT_FORWARD_MAX_ATTEMPTS).length,
  };
}

export async function saveTextForwardSettings(input: TextForwardSettings): Promise<void> {
  const email = input.email.trim();
  if (email) {
    const { email: inboxEmail } = await loadAdminSettings();
    if (normalizeEmail(inboxEmail) === normalizeEmail(email)) {
      throw new Error(
        "Uz šo adresi pārsūtīt nevar, jo no tās sistēma ievāc e-pastus. Norādiet citu adresi.",
      );
    }
  }

  const current = await loadSettingsRow();
  const { error } = await createAdminClient()
    .from("text_forward_settings")
    .update({
      forward_email: email,
      batch_size: input.batchSize,
      interval_minutes: input.intervalMinutes,
      last_error: "",
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);

  if (error) {
    throw new Error(error.message);
  }

  // Jaunai adresei iepriekšējie neveiksmīgie mēģinājumi vairs neko nenozīmē.
  if (normalizeEmail(current.forward_email) !== normalizeEmail(email)) {
    await resetEmailForwardAttempts();
  }
}

async function setLastError(message: string): Promise<void> {
  await createAdminClient()
    .from("text_forward_settings")
    .update({ last_error: message.slice(0, 300) })
    .eq("id", 1);
}

/** Sāk porciju tikai tad, ja starplaikā to nav sācis cits izsaukums. */
async function claimRun(lastRunAt: string | null): Promise<boolean> {
  const update = createAdminClient()
    .from("text_forward_settings")
    .update({ last_run_at: new Date().toISOString() })
    .eq("id", 1);
  const { data, error } = await (
    lastRunAt ? update.eq("last_run_at", lastRunAt) : update.is("last_run_at", null)
  ).select("id");

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).length > 0;
}

/** Serveris strādā UTC laikā, tāpēc vēstulē laiku rēķina Rīgas joslā. */
function formatRigaDateTime(value: string): string {
  const parts = new Map(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Riga",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value]),
  );

  return `${parts.get("day")}.${parts.get("month")}.${parts.get("year")} ${parts.get("hour")}:${parts.get("minute")}`;
}

function forwardedEmailContent(message: EmailInboxMessage): { subject: string; text: string } {
  const subject = message.subject.trim() || "(bez tēmas)";
  return {
    subject: `Fwd: ${subject}`.slice(0, 300),
    text: [
      "Klienta teksta e-pasts. Atbildot šai vēstulei, atbilde aiziet klientam.",
      "",
      `No: ${message.fromAddress || "nezināms sūtītājs"}`,
      `Saņemts: ${formatRigaDateTime(message.receivedAt ?? message.fetchedAt)}`,
      `Tēma: ${subject}`,
      ...(message.parsed.clientNumber ? [`Klienta numurs: ${message.parsed.clientNumber}`] : []),
      "",
      "----------------------------------------",
      "",
      message.bodyText.trim(),
    ].join("\n"),
  };
}

function shouldPauseBatch(error: unknown): boolean {
  return error instanceof ResendRequestError
    ? error.status === 429 || error.status >= 500
    : error instanceof Error && error.message === RESEND_OFF_MESSAGE;
}

export async function runTextEmailForwarding(options: {
  force: boolean;
  source: "cron" | "admin";
}): Promise<TextForwardRunResult> {
  const skipped = (message: string): TextForwardRunResult => ({
    outcome: "skipped",
    message,
    sent: 0,
    failed: 0,
  });

  const settings = await loadSettingsRow();
  const to = settings.forward_email.trim();
  if (!isValidEmail(to)) {
    return skipped("Pārsūtīšana ir izslēgta, jo nav norādīta adrese.");
  }

  if (!options.force && settings.last_run_at) {
    const elapsed = Date.now() - Date.parse(settings.last_run_at);
    if (elapsed < settings.interval_minutes * 60_000) {
      return skipped("Intervāls vēl nav pagājis.");
    }
  }

  if ((await countUnforwardedEmails()) === 0) {
    if (!(await claimRun(settings.last_run_at))) {
      return skipped("Pārsūtīšana jau notiek. Mēģiniet pēc brīža.");
    }
    await setLastError("");
    return {
      outcome: "sent",
      message: "Nav teksta e-pastu, ko pārsūtīt.",
      sent: 0,
      failed: 0,
    };
  }

  if (!(await getResendCredentials().catch(() => null))) {
    await setLastError(RESEND_OFF_MESSAGE);
    return skipped(RESEND_OFF_MESSAGE);
  }

  if (!(await claimRun(settings.last_run_at))) {
    return skipped("Pārsūtīšana jau notiek. Mēģiniet pēc brīža.");
  }

  // Ar vecu parsētāju rādījumu e-pasts varētu izskatīties pēc teksta.
  await reparseOutdatedEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);
  const batch = (await loadQueue(to))
    .filter((message) => message.forwardAttempts < TEXT_FORWARD_MAX_ATTEMPTS)
    .slice(0, settings.batch_size);

  const recipientKey = createHash("sha256").update(normalizeEmail(to)).digest("hex").slice(0, 12);
  const startedAt = Date.now();
  let sent = 0;
  let failed = 0;
  let runError = "";

  for (const [index, message] of batch.entries()) {
    if (index > 0) {
      await new Promise((resolve) => setTimeout(resolve, READING_REMINDER_SEND_GAP_MS));
    }

    if (Date.now() - startedAt > SEND_TIME_BUDGET_MS) {
      break;
    }

    if (!(await claimEmailForward(message))) {
      continue;
    }

    try {
      await sendResendEmail({
        to,
        ...forwardedEmailContent(message),
        ...(isValidEmail(message.fromAddress) ? { replyTo: message.fromAddress.trim() } : {}),
        idempotencyKey: `text-forward/${message.id}/${recipientKey}`,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Neizdevās pārsūtīt e-pastu.";
      const pause = shouldPauseBatch(error);
      await finishEmailForward(message.id, {
        error: reason,
        attempts: pause ? message.forwardAttempts : message.forwardAttempts + 1,
      });
      runError = reason;
      if (pause) {
        break;
      }
      failed += 1;
      continue;
    }

    await finishEmailForward(message.id, { forwardedTo: to });
    sent += 1;
  }

  await setLastError(runError);

  if (options.source === "cron" && (sent > 0 || failed > 0)) {
    await writeSystemAuditLog({
      action: "text_forward_cron",
      entityType: "email_inbox",
      entityId: "inbox",
      details: { sent, failed },
    });
  }

  return {
    outcome: "sent",
    message:
      batch.length === 0
        ? "Nav teksta e-pastu, ko pārsūtīt."
        : `Pārsūtīti: ${sent}. Neizdevās: ${failed}.${runError ? ` ${runError}` : ""}`,
    sent,
    failed,
  };
}
