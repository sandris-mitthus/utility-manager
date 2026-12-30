import {
  findClientForParsedEmail,
  getCurrentMonthKey,
  resolveImpliedThousandthsReading,
  roundReading,
} from "@/app/lib/utility/helpers";
import {
  markEmailInboxSubmissionImportFailed,
  markEmailInboxSubmissionImported,
} from "@/app/lib/utility/email-inbox-repository";
import {
  enrichParsedEmailWithClientMeters,
  type MatchedEmailReading,
} from "@/app/lib/utility/match-parsed-email-readings";
import {
  loadClientMonthSubmission,
  loadClientMonthSubmissions,
  upsertEmailReadingsInDb,
} from "@/app/lib/utility/repository";
import type {
  EmailInboxMessage,
  UtilityClient,
  UtilityMeter,
  UtilitySubmission,
} from "@/app/lib/utility/types";

export type EmailImportReadiness =
  | { ready: false; reason: string }
  | {
      ready: true;
      client: UtilityClient;
      month: string;
      readings: Record<string, number>;
      previousReadings: Record<string, number>;
      matchedReadings: MatchedEmailReading[];
    };

export type EmailImportBatchSummary = {
  imported: number;
  skipped: number;
  failed: number;
};

function resolveSubmissionMonth(message: EmailInboxMessage): string {
  const source = message.receivedAt ?? message.fetchedAt;
  return getCurrentMonthKey(new Date(source));
}

function isSystemSubmissionNotification(message: EmailInboxMessage): boolean {
  return /^Rādījumi iesniegti\b/i.test((message.subject ?? "").trim());
}

function comparableSubmittedReading(value: number, baseline: number | undefined): number {
  if (baseline === undefined || !Number.isFinite(baseline)) {
    return roundReading(value);
  }

  return roundReading(resolveImpliedThousandthsReading(value, baseline));
}

function submissionAlreadyHasReadings(
  stored: Record<string, number>,
  readings: Record<string, number>,
  previousReadings: Record<string, number> = {},
): boolean {
  const entries = Object.entries(readings);
  if (entries.length === 0) {
    return false;
  }

  return entries.every(([meterId, value]) => {
    const current = stored[meterId];
    if (current === undefined) {
      return false;
    }

    const baseline = previousReadings[meterId];
    return (
      comparableSubmittedReading(Number(current), baseline) ===
      comparableSubmittedReading(value, baseline)
    );
  });
}

export function emailImportSkipMessage(reason: string): string {
  switch (reason) {
    case "already_imported":
      return "Šis e-pasts jau ir pievienots rādījumiem.";
    case "system_notification":
      return "Sistēmas paziņojumu atzīmē kā ieliktu tikai tad, ja rādījumi jau ir iesniegti.";
    case "parse_incomplete":
      return "E-pastā nav atrasts derīgs rādījumu teksts.";
    case "no_client_lookup":
      return "Nav atrasts klienta numurs vai adrese.";
    case "client_not_found":
      return "Klients nav atrasts.";
    case "no_readings":
      return "Nav atrasts neviens rādījums.";
    case "unmatched_readings":
      return "Ne visi rādījumi ir piesaistīti skaitītājiem.";
    case "invalid_readings":
      return "Kāds rādījums nav derīgs.";
    default:
      return "Rādījumus neizdevās pievienot.";
  }
}

export function evaluateEmailImportReadiness(
  message: EmailInboxMessage,
  clients: UtilityClient[],
  meters: UtilityMeter[],
  options?: { allowSystemNotification?: boolean },
): EmailImportReadiness {
  if (message.submissionImportedAt) {
    return { ready: false, reason: "already_imported" };
  }

  if (!options?.allowSystemNotification && isSystemSubmissionNotification(message)) {
    return { ready: false, reason: "system_notification" };
  }

  if (message.parseStatus !== "parsed") {
    return { ready: false, reason: "parse_incomplete" };
  }

  if (!message.parsed.clientNumber && !message.parsed.addressHint) {
    return { ready: false, reason: "no_client_lookup" };
  }

  const client = findClientForParsedEmail(clients, message.parsed);
  if (!client) {
    return { ready: false, reason: "client_not_found" };
  }

  const enriched = enrichParsedEmailWithClientMeters(message.parsed, client, meters);

  if (enriched.readings.length === 0) {
    return { ready: false, reason: "no_readings" };
  }

  if (enriched.matchedReadings.length !== enriched.readings.length) {
    return { ready: false, reason: "unmatched_readings" };
  }

  const unmatched = enriched.matchedReadings.filter((item) => !item.meterId);
  if (unmatched.length > 0) {
    return { ready: false, reason: "unmatched_readings" };
  }

  const readings: Record<string, number> = {};
  const previousReadings: Record<string, number> = {};

  for (const match of enriched.matchedReadings) {
    if (!match.meterId || match.baselineReading === null) {
      return { ready: false, reason: "invalid_readings" };
    }

    readings[match.meterId] = match.source.currentValue;
    previousReadings[match.meterId] = match.baselineReading;
  }

  return {
    ready: true,
    client,
    month: resolveSubmissionMonth(message),
    readings,
    previousReadings,
    matchedReadings: enriched.matchedReadings,
  };
}

export async function importEmailInboxMessageToSubmissions(
  message: EmailInboxMessage,
  clients: UtilityClient[],
  meters: UtilityMeter[],
  options?: { allowSystemNotification?: boolean },
): Promise<"imported" | "skipped" | "failed"> {
  const notification = isSystemSubmissionNotification(message);
  const readiness = evaluateEmailImportReadiness(message, clients, meters, {
    allowSystemNotification: Boolean(options?.allowSystemNotification || notification),
  });

  if (!readiness.ready) {
    return "skipped";
  }

  try {
    const existing = await loadClientMonthSubmission(readiness.client.id, readiness.month);
    if (
      existing &&
      submissionAlreadyHasReadings(
        existing.readings,
        readiness.readings,
        existing.previousReadings ?? readiness.previousReadings,
      )
    ) {
      await markEmailInboxSubmissionImported(message.id, {
        clientId: readiness.client.id,
        month: readiness.month,
      });
      return "imported";
    }

    if (notification && !options?.allowSystemNotification) {
      return "skipped";
    }

    await upsertEmailReadingsInDb(
      readiness.client.id,
      readiness.month,
      readiness.readings,
      readiness.previousReadings,
    );

    await markEmailInboxSubmissionImported(message.id, {
      clientId: readiness.client.id,
      month: readiness.month,
    });

    return "imported";
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Neizdevās importēt rādījumus.";
    await markEmailInboxSubmissionImportFailed(message.id, reason);
    return "failed";
  }
}

export async function markAlreadySubmittedEmailInboxMessages(
  messages: EmailInboxMessage[],
  clients: UtilityClient[],
  meters: UtilityMeter[],
): Promise<number> {
  const readyMessages: Array<{
    message: EmailInboxMessage;
    readiness: Extract<EmailImportReadiness, { ready: true }>;
  }> = [];

  for (const message of messages) {
    if (message.submissionImportedAt) {
      continue;
    }

    const readiness = evaluateEmailImportReadiness(message, clients, meters, {
      allowSystemNotification: true,
    });
    if (!readiness.ready) {
      continue;
    }

    readyMessages.push({ message, readiness });
  }

  if (readyMessages.length === 0) {
    return 0;
  }

  const submissionsByMonth = new Map<string, Map<string, UtilitySubmission>>();
  const clientIdsByMonth = new Map<string, Set<string>>();
  for (const item of readyMessages) {
    const ids = clientIdsByMonth.get(item.readiness.month) ?? new Set<string>();
    ids.add(item.readiness.client.id);
    clientIdsByMonth.set(item.readiness.month, ids);
  }

  for (const [month, clientIds] of clientIdsByMonth) {
    submissionsByMonth.set(month, await loadClientMonthSubmissions([...clientIds], month));
  }

  let marked = 0;
  for (const { message, readiness } of readyMessages) {
    const existing = submissionsByMonth.get(readiness.month)?.get(readiness.client.id) ?? null;
    if (
      !existing ||
      !submissionAlreadyHasReadings(
        existing.readings,
        readiness.readings,
        existing.previousReadings ?? readiness.previousReadings,
      )
    ) {
      continue;
    }

    await markEmailInboxSubmissionImported(message.id, {
      clientId: readiness.client.id,
      month: readiness.month,
    });
    marked += 1;
  }

  return marked;
}

export async function importPendingEmailInboxSubmissions(
  messages: EmailInboxMessage[],
  clients: UtilityClient[],
  meters: UtilityMeter[],
  batchSize = 30,
): Promise<EmailImportBatchSummary> {
  const summary: EmailImportBatchSummary = {
    imported: 0,
    skipped: 0,
    failed: 0,
  };

  // No vecākā uz jaunāko: ja klients atsūta labojumu, paliek pēdējais e-pasts.
  const receivedTime = (message: EmailInboxMessage) =>
    new Date(message.receivedAt ?? message.fetchedAt).getTime();
  const pending = messages
    .filter((message) => !message.submissionImportedAt)
    .reverse()
    .sort((left, right) => receivedTime(left) - receivedTime(right));
  let processedReady = 0;

  for (const message of pending) {
    const result = await importEmailInboxMessageToSubmissions(message, clients, meters);
    summary[result] += 1;

    if (result === "imported" || result === "failed") {
      processedReady += 1;
      if (processedReady >= batchSize) {
        break;
      }
    }
  }

  return summary;
}

export async function runEmailInboxImportPipeline(batchSize = 30): Promise<EmailImportBatchSummary> {
  const { loadMatchContextForMessages } = await import("@/app/lib/utility/email-match-context");
  const { EMAIL_INBOX_LIST_LIMIT, listPendingEmailInboxMessages } = await import(
    "@/app/lib/utility/email-inbox-repository"
  );

  const messages = await listPendingEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);
  if (messages.length === 0) {
    return { imported: 0, skipped: 0, failed: 0 };
  }

  const match = await loadMatchContextForMessages(messages);
  await markAlreadySubmittedEmailInboxMessages(messages, match.clients, match.meters);
  const latestMessages = await listPendingEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);
  if (latestMessages.length === 0) {
    return { imported: 0, skipped: 0, failed: 0 };
  }

  const latestMatch = await loadMatchContextForMessages(latestMessages);
  return importPendingEmailInboxSubmissions(
    latestMessages,
    latestMatch.clients,
    latestMatch.meters,
    batchSize,
  );
}
