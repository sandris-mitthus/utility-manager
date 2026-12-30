import { createHash } from "node:crypto";
import { createAdminClient } from "@/app/lib/supabase/admin";
import { writeSystemAuditLog } from "@/app/lib/security/audit-log";
import {
  consumptionLimitForClient,
  isBusinessClientName,
  isHighConsumption,
} from "@/app/lib/utility/consumption-alert";
import { renderConsumptionAlertEmail, type AlertMeter } from "@/app/lib/utility/consumption-alert-design";
import { ResendRequestError, sendResendEmail } from "@/app/lib/utility/contact-email";
import { isValidEmail, roundReading } from "@/app/lib/utility/helpers";
import { getResendCredentials } from "@/app/lib/utility/integrations";
import { normalizeConsumptionEmailBatchSize } from "@/app/lib/utility/consumption-alert-settings";
import { READING_REMINDER_SEND_GAP_MS } from "@/app/lib/utility/reading-reminder-settings";
import { getReadingMonthKey } from "@/app/lib/utility/reading-window";
import {
  loadAdminSettings,
  loadAdminSubmissions,
  loadClientsWithMeters,
  loadSubmissionsSince,
} from "@/app/lib/utility/repository";
import type {
  AdminContactSettings,
  UtilityClient,
  UtilityMeter,
  UtilitySubmission,
} from "@/app/lib/utility/types";

const MAX_ATTEMPTS = 3;
const SEND_TIME_BUDGET_MS = 25_000;
const PREVIEW_LOOKBACK_MS = 31 * 24 * 60 * 60_000;
/** Ja serveris apstājas sūtīšanas vidū, pēc šī laika mēģina vēlreiz. */
const STUCK_SENDING_MS = 10 * 60_000;
const RESEND_OFF_MESSAGE = "Resend nav ieslēgts. Ieslēdziet to sadaļā Integrācijas.";

type AlertCandidate = {
  client: UtilityClient;
  month: string;
  readingsKey: string;
  meters: AlertMeter[];
};

type SendRow = {
  client_id: string;
  month: string;
  readings_key: string;
  status: "sending" | "sent" | "failed";
  attempts: number;
  updated_at: string;
};

export type ConsumptionAlertStatus = {
  lastRunAt: string | null;
  lastError: string;
  sentCount: number;
  pendingCount: number;
  stoppedCount: number;
};

export type ConsumptionAlertPreviewKind = "high" | "lower" | "mixed";

export type ConsumptionAlertPreview = {
  subject: string;
  html: string;
  /** Nav neviena atbilstoša rādījuma, tāpēc dati ir izdomāti. */
  isSample: boolean;
};

export type ConsumptionAlertRunResult = {
  outcome: "sent" | "skipped";
  message: string;
  sent: number;
  failed: number;
};

function sendKey(row: { clientId: string; month: string; readingsKey: string }): string {
  return `${row.clientId}/${row.month}/${row.readingsKey}`;
}

/** 0 = lielu patēriņu nemeklē. */
type AlertRule = { limitM3: number; lower: boolean };

function matchesRule(consumption: number, rule: AlertRule): boolean {
  return consumption < 0 ? rule.lower : isHighConsumption(consumption, rule.limitM3);
}

/** Ātra atlase pirms klientu un skaitītāju lasīšanas. */
function mayMatch(submission: UtilitySubmission, rule: AlertRule): boolean {
  return Object.entries(submission.readings).some(([meterId, current]) => {
    const previous = submission.previousReadings?.[meterId];
    return previous === undefined || matchesRule(roundReading(current - previous), rule);
  });
}

function alertMeters(
  submission: UtilitySubmission,
  meters: UtilityMeter[],
  rule: AlertRule,
): AlertMeter[] {
  return meters.flatMap((meter) => {
    const current = submission.readings[meter.id];
    const previous = submission.previousReadings?.[meter.id] ?? meter.baselineReading;
    if (current === undefined) {
      return [];
    }

    const consumption = roundReading(current - previous);
    return matchesRule(consumption, rule) ? [{ meter, previous, current, consumption }] : [];
  });
}

function lowestLimit(settings: AdminContactSettings): number {
  const limits = [settings.highConsumptionAlertM3, settings.highConsumptionAlertBusinessM3].filter(
    (limit) => limit > 0,
  );
  return limits.length > 0 ? Math.min(...limits) : 0;
}

/** Aktuālā mēneša rādījumi, kas sasniedz robežu, un mazāki rādījumi pēc slēdža ieslēgšanas. */
async function loadCandidates(settings: AdminContactSettings): Promise<AlertCandidate[]> {
  const privateOn =
    settings.consumptionEmailPrivateEnabled && settings.highConsumptionAlertM3 > 0;
  const businessOn =
    settings.consumptionEmailBusinessEnabled && settings.highConsumptionAlertBusinessM3 > 0;
  const lowerSince = settings.consumptionEmailLowerEnabled
    ? Date.parse(settings.consumptionEmailLowerSince ?? "")
    : Number.NaN;
  if (!privateOn && !businessOn && !Number.isFinite(lowerSince)) {
    return [];
  }

  const month = getReadingMonthKey();
  const widestRule = {
    limitM3: privateOn || businessOn ? lowestLimit(settings) : 0,
    lower: Number.isFinite(lowerSince),
  };
  const submissions = (await loadAdminSubmissions(month)).filter((submission) =>
    mayMatch(submission, widestRule),
  );
  const loaded = await loadClientsWithMeters([...new Set(submissions.map((item) => item.clientId))]);

  return submissions.flatMap((submission) => {
    const entry = loaded.get(submission.clientId);
    if (!entry || !isValidEmail(entry.client.email)) {
      return [];
    }

    const business = isBusinessClientName(entry.client.name);
    const highOn = business ? businessOn : privateOn;
    const submittedAt = Date.parse(submission.submittedAt);
    const meters = alertMeters(submission, entry.meters, {
      limitM3: highOn ? consumptionLimitForClient(entry.client.name, settings) : 0,
      lower: submittedAt >= lowerSince,
    });
    if (meters.length === 0) {
      return [];
    }

    const readingsKey = createHash("sha256")
      .update(
        meters
          .map((item) => `${item.meter.id}=${item.current}`)
          .sort()
          .join("|"),
      )
      .digest("hex")
      .slice(0, 16);
    return [{ client: entry.client, month: submission.month, readingsKey, meters }];
  });
}

async function loadSends(candidates: AlertCandidate[]): Promise<Map<string, SendRow>> {
  const sends = new Map<string, SendRow>();
  const clientIds = [...new Set(candidates.map((candidate) => candidate.client.id))];

  for (let index = 0; index < clientIds.length; index += 100) {
    const { data, error } = await createAdminClient()
      .from("consumption_alert_sends")
      .select("client_id, month, readings_key, status, attempts, updated_at")
      .in("client_id", clientIds.slice(index, index + 100))
      .in("month", [...new Set(candidates.map((candidate) => candidate.month))]);
    if (error) {
      throw new Error(error.message);
    }

    for (const row of (data ?? []) as SendRow[]) {
      sends.set(
        sendKey({ clientId: row.client_id, month: row.month, readingsKey: row.readings_key }),
        row,
      );
    }
  }

  return sends;
}

function canSend(
  row: Pick<SendRow, "status" | "attempts" | "updated_at"> | undefined,
): boolean {
  if (!row) {
    return true;
  }

  if (row.status === "sent" || row.attempts >= MAX_ATTEMPTS) {
    return false;
  }

  return row.status === "failed" || Date.now() - Date.parse(row.updated_at) > STUCK_SENDING_MS;
}

async function loadQueue(
  settings: AdminContactSettings,
): Promise<Array<{ candidate: AlertCandidate; send: SendRow | undefined }>> {
  const candidates = await loadCandidates(settings);
  if (candidates.length === 0) {
    return [];
  }

  const sends = await loadSends(candidates);
  return candidates
    .map((candidate) => ({
      candidate,
      send: sends.get(
        sendKey({
          clientId: candidate.client.id,
          month: candidate.month,
          readingsKey: candidate.readingsKey,
        }),
      ),
    }))
    .filter((item) => canSend(item.send));
}

/** Rezervē sūtījumu datubāzē, lai divi vienlaicīgi izsaukumi klientam neaizsūta divas vēstules. */
async function claimSend(candidate: AlertCandidate, send: SendRow | undefined): Promise<boolean> {
  const table = createAdminClient().from("consumption_alert_sends");
  const next = { status: "sending", error: "", updated_at: new Date().toISOString() };

  if (!send) {
    const { error } = await table.insert({
      client_id: candidate.client.id,
      month: candidate.month,
      readings_key: candidate.readingsKey,
      attempts: 0,
      ...next,
    });
    if (error && error.code !== "23505") {
      throw new Error(error.message);
    }
    return !error;
  }

  const { data, error } = await table
    .update(next)
    .eq("client_id", candidate.client.id)
    .eq("month", candidate.month)
    .eq("readings_key", candidate.readingsKey)
    .eq("status", send.status)
    .eq("updated_at", send.updated_at)
    .select("id");
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).length > 0;
}

async function finishSend(
  candidate: AlertCandidate,
  result: { status: "sent" | "failed"; attempts: number; error: string },
): Promise<void> {
  const { error } = await createAdminClient()
    .from("consumption_alert_sends")
    .update({
      status: result.status,
      attempts: result.attempts,
      error: result.error.slice(0, 300),
      updated_at: new Date().toISOString(),
    })
    .eq("client_id", candidate.client.id)
    .eq("month", candidate.month)
    .eq("readings_key", candidate.readingsKey);
  if (error) {
    throw new Error(error.message);
  }
}

async function recordRun(errorMessage: string, idle?: boolean): Promise<void> {
  const payload: Record<string, string | boolean> = {
    consumption_email_last_run_at: new Date().toISOString(),
    consumption_email_last_error: errorMessage.slice(0, 300),
  };
  if (idle !== undefined) {
    payload.consumption_email_idle = idle;
  }

  const { error } = await createAdminClient().from("contact_settings").update(payload).eq("id", 1);
  if (error && idle !== undefined && error.message.includes("consumption_email_idle")) {
    const retry = await createAdminClient()
      .from("contact_settings")
      .update({
        consumption_email_last_run_at: payload.consumption_email_last_run_at,
        consumption_email_last_error: payload.consumption_email_last_error,
      })
      .eq("id", 1);
    if (retry.error) {
      throw new Error(retry.error.message);
    }
    return;
  }
  if (error) {
    throw new Error(error.message);
  }
}

async function loadConsumptionIdle(): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("contact_settings")
    .select("consumption_email_idle")
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    if (error.message.includes("consumption_email_idle")) {
      return false;
    }
    throw new Error(error.message);
  }

  return (data as { consumption_email_idle?: boolean | null } | null)?.consumption_email_idle === true;
}

async function hasRetryableConsumptionSends(month: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("consumption_alert_sends")
    .select("status, attempts, updated_at")
    .eq("month", month)
    .in("status", ["failed", "sending"]);

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as SendRow[]).some((row) => canSend(row));
}

function previewMatches(meters: AlertMeter[], kind: ConsumptionAlertPreviewKind): boolean {
  const hasLower = meters.some((item) => item.consumption < 0);
  const hasHigh = meters.some((item) => item.consumption >= 0);
  if (kind === "mixed") {
    return hasLower && hasHigh;
  }
  return kind === "lower" ? hasLower && !hasHigh : hasHigh && !hasLower;
}

function samplePreviewMeters(kind: ConsumptionAlertPreviewKind): AlertMeter[] {
  const high: AlertMeter = {
    meter: { id: "sample-high", type: "cold_water", typeCode: "", number: "12345678" },
    previous: 802.375,
    current: 862.5,
    consumption: 60.125,
  };
  const lower: AlertMeter = {
    meter: { id: "sample-lower", type: "hot_water", typeCode: "", number: "87654321" },
    previous: 120.5,
    current: 110.5,
    consumption: -10,
  };
  return kind === "mixed" ? [high, lower] : kind === "lower" ? [lower] : [high];
}

/** Pēdējais atbilstošais līgums tieši tādā vēstulē, kādu saņems klients: visi šī līguma skaitītāji vienā e-pastā. */
export async function loadConsumptionAlertPreview(
  kind: ConsumptionAlertPreviewKind,
): Promise<ConsumptionAlertPreview> {
  const settings = await loadAdminSettings();
  const since = new Date(Date.now() - PREVIEW_LOOKBACK_MS).toISOString();
  const widestRule = {
    limitM3: kind === "lower" ? 0 : lowestLimit(settings),
    lower: kind !== "high",
  };
  const recent = (await loadSubmissionsSince(since))
    .filter((submission) => mayMatch(submission, widestRule))
    .slice(-100)
    .reverse();
  const loaded = await loadClientsWithMeters([...new Set(recent.map((item) => item.clientId))]);

  for (const submission of recent) {
    const entry = loaded.get(submission.clientId);
    if (!entry) {
      continue;
    }

    const meters = alertMeters(submission, entry.meters, {
      limitM3: consumptionLimitForClient(entry.client.name, settings),
      lower: true,
    });
    if (!previewMatches(meters, kind)) {
      continue;
    }

    const { subject, html } = renderConsumptionAlertEmail({
      client: entry.client,
      month: submission.month,
      meters,
    });
    return { subject, html, isSample: false };
  }

  const { subject, html } = renderConsumptionAlertEmail({
    client: { clientNumber: "1234", address: "Pasta iela 1" },
    month: getReadingMonthKey(),
    meters: samplePreviewMeters(kind),
  });
  return { subject, html, isSample: true };
}

export async function loadConsumptionAlertStatus(): Promise<ConsumptionAlertStatus> {
  const settings = await loadAdminSettings();
  const month = getReadingMonthKey();
  const supabase = createAdminClient();
  const countSends = async (status: "sent" | "failed") => {
    const query = supabase
      .from("consumption_alert_sends")
      .select("id", { count: "exact", head: true })
      .eq("month", month)
      .eq("status", status);
    const { count, error } = await (status === "failed" ? query.gte("attempts", MAX_ATTEMPTS) : query);
    if (error) {
      throw new Error(error.message);
    }
    return count ?? 0;
  };
  const [queue, sentCount, stoppedCount] = await Promise.all([
    loadQueue(settings),
    countSends("sent"),
    countSends("failed"),
  ]);

  return {
    lastRunAt: settings.consumptionEmailLastRunAt,
    lastError: settings.consumptionEmailLastError,
    sentCount,
    pendingCount: queue.length,
    stoppedCount,
  };
}

export async function runConsumptionAlertEmails(): Promise<ConsumptionAlertRunResult> {
  const skipped = (message: string): ConsumptionAlertRunResult => ({
    outcome: "skipped",
    message,
    sent: 0,
    failed: 0,
  });

  const settings = await loadAdminSettings();
  if (
    !settings.consumptionEmailPrivateEnabled &&
    !settings.consumptionEmailBusinessEnabled &&
    !settings.consumptionEmailLowerEnabled
  ) {
    return skipped("Patēriņa e-pasti ir izslēgti.");
  }

  if (settings.consumptionEmailLastRunAt) {
    const elapsed = Date.now() - Date.parse(settings.consumptionEmailLastRunAt);
    if (
      Number.isFinite(elapsed) &&
      elapsed < settings.consumptionEmailIntervalMinutes * 60_000
    ) {
      return skipped("Intervāls vēl nav pagājis.");
    }
  }

  const month = getReadingMonthKey();
  if ((await loadConsumptionIdle()) && !(await hasRetryableConsumptionSends(month))) {
    await recordRun("", true);
    return skipped("Nav jaunu rādījumu, par kuriem jāsūta e-pasts.");
  }

  if (!(await getResendCredentials().catch(() => null))) {
    await recordRun(RESEND_OFF_MESSAGE);
    return skipped(RESEND_OFF_MESSAGE);
  }

  const fullQueue = await loadQueue(settings);
  const queue = fullQueue.slice(
    0,
    normalizeConsumptionEmailBatchSize(settings.consumptionEmailBatchSize),
  );
  const startedAt = Date.now();
  let sent = 0;
  let failed = 0;
  let runError = "";
  let paused = false;

  for (const [index, { candidate, send }] of queue.entries()) {
    if (index > 0) {
      await new Promise((resolve) => setTimeout(resolve, READING_REMINDER_SEND_GAP_MS));
    }

    if (Date.now() - startedAt > SEND_TIME_BUDGET_MS) {
      paused = true;
      break;
    }

    if (!(await claimSend(candidate, send))) {
      continue;
    }

    const attempts = send?.attempts ?? 0;
    try {
      await sendResendEmail({
        to: candidate.client.email.trim(),
        ...renderConsumptionAlertEmail(candidate),
        ...(isValidEmail(settings.email) ? { replyTo: settings.email.trim() } : {}),
        idempotencyKey: `consumption-alert/${candidate.client.id}/${candidate.month}/${candidate.readingsKey}`,
      });
    } catch (error) {
      runError = error instanceof Error ? error.message : "Neizdevās nosūtīt e-pastu.";
      const pause =
        error instanceof ResendRequestError && (error.status === 429 || error.status >= 500);
      await finishSend(candidate, {
        status: "failed",
        attempts: pause ? attempts : attempts + 1,
        error: runError,
      });
      if (pause) {
        paused = true;
        break;
      }
      failed += 1;
      continue;
    }

    await finishSend(candidate, { status: "sent", attempts: attempts + 1, error: "" });
    sent += 1;
  }

  const idle = fullQueue.length === 0 || (!paused && sent + failed >= fullQueue.length);
  await recordRun(runError, idle);
  if (sent > 0 || failed > 0) {
    await writeSystemAuditLog({
      action: "consumption_alert_cron",
      entityType: "readings_submission",
      entityId: "consumption",
      details: { sent, failed },
    });
  }

  return {
    outcome: "sent",
    message:
      fullQueue.length === 0
        ? "Nav rādījumu, par kuriem jāsūta e-pasts."
        : `Nosūtīti: ${sent}. Neizdevās: ${failed}.${runError ? ` ${runError}` : ""}`,
    sent,
    failed,
  };
}
