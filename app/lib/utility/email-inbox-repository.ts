import { createAdminClient } from "@/app/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/app/lib/supabase/env";
import {
  getReadingMonthKey,
  isInReadingMonth,
  readingMonthRange,
} from "@/app/lib/utility/reading-window";
import {
  EMAIL_PARSE_VERSION,
  getParseStatusFromParsed,
  parseMeterEmail,
} from "@/app/lib/utility/parse-meter-email";
import type {
  EmailFetchState,
  EmailFetchSummary,
  EmailInboxMessage,
  ParsedMeterEmail,
} from "@/app/lib/utility/types";

type InboxRow = {
  id: string;
  imap_uid: number;
  message_id: string | null;
  from_address: string;
  subject: string;
  body_text: string;
  received_at: string | null;
  parsed: ParsedMeterEmail | string;
  parse_status: EmailInboxMessage["parseStatus"];
  fetched_at: string;
  submission_imported_at: string | null;
  submission_month: string | null;
  submission_client_id: string | null;
  submission_import_error: string;
  forwarded_at: string | null;
  forwarded_to: string;
  forward_attempts: number;
  forward_error: string;
};

const INBOX_SELECT_COLUMNS =
  "id, imap_uid, message_id, from_address, subject, body_text, received_at, parsed, parse_status, fetched_at, submission_imported_at, submission_month, submission_client_id, submission_import_error, forwarded_at, forwarded_to, forward_attempts, forward_error";

type FetchStateRow = {
  last_imap_uid: number;
  last_fetch_at: string | null;
  last_fetch_status: string;
  last_error: string;
};

function requireDb() {
  if (!isSupabaseAdminConfigured()) {
    throw new Error("Supabase nav konfigurēts.");
  }
}

let parseVersionColumnAvailable: boolean | null = null;

function missingParseVersionColumn(message: string): boolean {
  return message.includes("parse_version");
}

function safeParseStoredParsed(value: ParsedMeterEmail | string | null | undefined): ParsedMeterEmail {
  const fallback: ParsedMeterEmail = {
    readings: [],
    warnings: [],
    confidence: "low",
  };

  if (!value) {
    return fallback;
  }

  if (typeof value === "object") {
    return {
      ...fallback,
      ...value,
      readings: Array.isArray(value.readings) ? value.readings : [],
      warnings: Array.isArray(value.warnings) ? value.warnings : [],
    };
  }

  try {
    const parsed = JSON.parse(value) as ParsedMeterEmail;
    return {
      ...fallback,
      ...parsed,
      readings: Array.isArray(parsed.readings) ? parsed.readings : [],
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
    };
  } catch {
    return fallback;
  }
}

function mapInboxRow(row: InboxRow): EmailInboxMessage {
  return {
    id: row.id,
    imapUid: Number(row.imap_uid),
    messageId: row.message_id,
    fromAddress: row.from_address ?? "",
    subject: row.subject ?? "",
    bodyText: row.body_text ?? "",
    receivedAt: row.received_at,
    parsed: safeParseStoredParsed(row.parsed),
    parseStatus: row.parse_status,
    fetchedAt: row.fetched_at,
    submissionImportedAt: row.submission_imported_at,
    submissionMonth: row.submission_month,
    submissionClientId: row.submission_client_id,
    submissionImportError: row.submission_import_error ?? "",
    forwardedAt: row.forwarded_at ?? null,
    forwardedTo: row.forwarded_to ?? "",
    forwardAttempts: Number(row.forward_attempts ?? 0),
    forwardError: row.forward_error ?? "",
  };
}

export async function loadEmailFetchState(): Promise<EmailFetchState> {
  requireDb();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("email_fetch_state")
    .select("last_imap_uid, last_fetch_at, last_fetch_status, last_error")
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  const row = data as FetchStateRow | null;
  return {
    lastImapUid: Number(row?.last_imap_uid ?? 0),
    lastFetchAt: row?.last_fetch_at ?? null,
    lastFetchStatus: row?.last_fetch_status ?? "never",
    lastError: row?.last_error ?? "",
  };
}

export async function updateEmailFetchState(input: {
  lastImapUid?: number;
  lastFetchAt: string;
  lastFetchStatus: string;
  lastError?: string;
}): Promise<void> {
  requireDb();
  const supabase = createAdminClient();
  const payload: Record<string, unknown> = {
    last_fetch_at: input.lastFetchAt,
    last_fetch_status: input.lastFetchStatus,
    last_error: input.lastError ?? "",
  };

  if (input.lastImapUid !== undefined) {
    payload.last_imap_uid = input.lastImapUid;
  }

  const { error } = await supabase.from("email_fetch_state").update(payload).eq("id", 1);
  if (error) {
    throw new Error(error.message);
  }
}

export const EMAIL_INBOX_LIST_LIMIT = 1000;

/** Importam: tikai vēl neieliktie e-pasti, lai cron nelasa visu iesūtni. */
export async function listPendingEmailInboxMessages(
  limit = EMAIL_INBOX_LIST_LIMIT,
): Promise<EmailInboxMessage[]> {
  requireDb();
  const { data, error } = await createAdminClient()
    .from("email_inbox_messages")
    .select(INBOX_SELECT_COLUMNS)
    .is("submission_imported_at", null)
    .is("forwarded_at", null)
    .order("fetched_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as InboxRow[]).map(mapInboxRow);
}

export async function listEmailInboxMessages(limit = EMAIL_INBOX_LIST_LIMIT): Promise<EmailInboxMessage[]> {
  requireDb();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("email_inbox_messages")
    .select(INBOX_SELECT_COLUMNS)
    .order("fetched_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as InboxRow[]).map(mapInboxRow);
}

/** Admin sarakstam: tikai aktuālā Rīgas mēneša e-pasti. */
export async function listCurrentMonthEmailInboxMessages(
  limit = EMAIL_INBOX_LIST_LIMIT,
): Promise<EmailInboxMessage[]> {
  requireDb();
  const month = getReadingMonthKey();
  const { startIso, endIso } = readingMonthRange(month);
  const supabase = createAdminClient();
  const [received, missingReceived] = await Promise.all([
    supabase
      .from("email_inbox_messages")
      .select(INBOX_SELECT_COLUMNS)
      .gte("received_at", startIso)
      .lt("received_at", endIso)
      .order("fetched_at", { ascending: false })
      .limit(limit),
    supabase
      .from("email_inbox_messages")
      .select(INBOX_SELECT_COLUMNS)
      .is("received_at", null)
      .gte("fetched_at", startIso)
      .lt("fetched_at", endIso)
      .order("fetched_at", { ascending: false })
      .limit(limit),
  ]);

  if (received.error) {
    throw new Error(received.error.message);
  }
  if (missingReceived.error) {
    throw new Error(missingReceived.error.message);
  }

  return [...((received.data ?? []) as InboxRow[]), ...((missingReceived.data ?? []) as InboxRow[])]
    .map(mapInboxRow)
    .filter((message) => isInReadingMonth(message.receivedAt ?? message.fetchedAt, month))
    .sort((left, right) => Date.parse(right.fetchedAt) - Date.parse(left.fetchedAt))
    .slice(0, limit);
}

/** Neieliktie un nepārsūtītie e-pasti, vecākie vispirms. */
export async function listUnforwardedEmails(): Promise<EmailInboxMessage[]> {
  requireDb();
  const { data, error } = await createAdminClient()
    .from("email_inbox_messages")
    .select(INBOX_SELECT_COLUMNS)
    .is("submission_imported_at", null)
    .is("forwarded_at", null)
    .order("received_at", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(EMAIL_INBOX_LIST_LIMIT);

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as InboxRow[]).map(mapInboxRow);
}

/** Cik teksta e-pastu vēl gaida pārsūtīšanu. */
export async function countUnforwardedEmails(): Promise<number> {
  requireDb();
  const { count, error } = await createAdminClient()
    .from("email_inbox_messages")
    .select("id", { count: "exact", head: true })
    .is("submission_imported_at", null)
    .is("forwarded_at", null);

  if (error) {
    throw new Error(error.message);
  }

  return count ?? 0;
}

/** Skaits kartei „Teksta e-pastu pārsūtīšana”. */
export async function countForwardedEmails(): Promise<number> {
  requireDb();
  const { count, error } = await createAdminClient()
    .from("email_inbox_messages")
    .select("id", { count: "exact", head: true })
    .not("forwarded_at", "is", null);

  if (error) {
    throw new Error(error.message);
  }

  return count ?? 0;
}

/** Rezervē e-pastu pirms sūtīšanas, lai divi vienlaicīgi izsaukumi to nenosūtītu divreiz. */
export async function claimEmailForward(message: EmailInboxMessage): Promise<boolean> {
  requireDb();
  const { data, error } = await createAdminClient()
    .from("email_inbox_messages")
    .update({ forward_attempts: message.forwardAttempts + 1 })
    .eq("id", message.id)
    .eq("forward_attempts", message.forwardAttempts)
    .is("forwarded_at", null)
    .is("submission_imported_at", null)
    .select("id");

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).length > 0;
}

export async function finishEmailForward(
  id: string,
  result: { forwardedTo: string } | { error: string; attempts: number },
): Promise<void> {
  requireDb();
  const { error } = await createAdminClient()
    .from("email_inbox_messages")
    .update(
      "forwardedTo" in result
        ? {
            forwarded_at: new Date().toISOString(),
            forwarded_to: result.forwardedTo,
            forward_error: "",
          }
        : { forward_error: result.error.slice(0, 500), forward_attempts: result.attempts },
    )
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }
}

export async function resetEmailForwardAttempts(): Promise<void> {
  requireDb();
  const { error } = await createAdminClient()
    .from("email_inbox_messages")
    .update({ forward_attempts: 0, forward_error: "" })
    .is("forwarded_at", null)
    .gt("forward_attempts", 0);

  if (error) {
    throw new Error(error.message);
  }
}

export async function listImportedEmailInboxMessagesForClientMonth(
  clientId: string,
  month: string,
): Promise<EmailInboxMessage[]> {
  requireDb();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("email_inbox_messages")
    .select(INBOX_SELECT_COLUMNS)
    .eq("submission_client_id", clientId)
    .eq("submission_month", month)
    .not("submission_imported_at", "is", null)
    .order("received_at", { ascending: false, nullsFirst: false })
    .order("fetched_at", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as InboxRow[]).map(mapInboxRow);
}

export async function getEmailInboxMessage(id: string): Promise<EmailInboxMessage | null> {
  requireDb();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("email_inbox_messages")
    .select(INBOX_SELECT_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? mapInboxRow(data as InboxRow) : null;
}

async function updateParsedInboxRow(
  id: string,
  subject: string,
  bodyText: string,
): Promise<void> {
  const supabase = createAdminClient();
  const reparsed = parseMeterEmail(subject, bodyText);
  const parseStatus = getParseStatusFromParsed(reparsed);
  const payload: Record<string, unknown> = { parsed: reparsed, parse_status: parseStatus };
  if (parseVersionColumnAvailable !== false) {
    payload.parse_version = reparsed.parseVersion ?? EMAIL_PARSE_VERSION;
  }

  const { error } = await supabase.from("email_inbox_messages").update(payload).eq("id", id);

  if (error && parseVersionColumnAvailable !== false && missingParseVersionColumn(error.message)) {
    parseVersionColumnAvailable = false;
    const retry = await supabase
      .from("email_inbox_messages")
      .update({ parsed: reparsed, parse_status: parseStatus })
      .eq("id", id);
    if (retry.error) {
      throw new Error(retry.error.message);
    }
    return;
  }

  if (error) {
    throw new Error(error.message);
  }

  parseVersionColumnAvailable = true;
}

async function listOutdatedInboxIdsFallback(batchSize: number): Promise<string[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("email_inbox_messages")
    .select("id, parsed")
    .order("fetched_at", { ascending: false })
    .limit(Math.max(batchSize, EMAIL_INBOX_LIST_LIMIT));

  if (error) {
    throw new Error(error.message);
  }

  const outdatedIds: string[] = [];
  for (const row of data ?? []) {
    const stored = safeParseStoredParsed(row.parsed);
    if ((stored.parseVersion ?? 0) >= EMAIL_PARSE_VERSION) {
      continue;
    }
    outdatedIds.push(row.id);
    if (outdatedIds.length >= batchSize) {
      break;
    }
  }

  return outdatedIds;
}

/** Pārparsē tikai vecās versijas ierakstus (ierobežots batches, lai neizsauktu 500). */
export async function reparseOutdatedEmailInboxMessages(batchSize = 20): Promise<number> {
  requireDb();
  const supabase = createAdminClient();
  let outdatedIds: string[] = [];

  if (parseVersionColumnAvailable !== false) {
    const { data, error } = await supabase
      .from("email_inbox_messages")
      .select("id")
      .lt("parse_version", EMAIL_PARSE_VERSION)
      .order("fetched_at", { ascending: false })
      .limit(batchSize);

    if (error && missingParseVersionColumn(error.message)) {
      parseVersionColumnAvailable = false;
    } else if (error) {
      throw new Error(error.message);
    } else {
      parseVersionColumnAvailable = true;
      outdatedIds = (data ?? []).map((row) => String(row.id));
    }
  }

  if (parseVersionColumnAvailable === false) {
    outdatedIds = await listOutdatedInboxIdsFallback(batchSize);
  }

  if (outdatedIds.length === 0) {
    return 0;
  }

  const { data: outdatedRows, error: outdatedError } = await supabase
    .from("email_inbox_messages")
    .select("id, subject, body_text")
    .in("id", outdatedIds);

  if (outdatedError) {
    throw new Error(outdatedError.message);
  }

  let updatedCount = 0;
  for (const row of outdatedRows ?? []) {
    await updateParsedInboxRow(row.id, row.subject ?? "", row.body_text ?? "");
    updatedCount += 1;
  }

  return updatedCount;
}

export async function insertEmailInboxMessage(input: {
  imapUid: number;
  messageId: string | null;
  fromAddress: string;
  subject: string;
  bodyText: string;
  receivedAt: string | null;
}): Promise<{ inserted: boolean; message: EmailInboxMessage | null }> {
  requireDb();
  const supabase = createAdminClient();

  if (input.messageId) {
    const { data: existing } = await supabase
      .from("email_inbox_messages")
      .select("id")
      .eq("message_id", input.messageId)
      .maybeSingle();

    if (existing) {
      return { inserted: false, message: null };
    }
  }

  const parsed = parseMeterEmail(input.subject, input.bodyText);
  const parseStatus = getParseStatusFromParsed(parsed);
  const payload: Record<string, unknown> = {
    imap_uid: input.imapUid,
    message_id: input.messageId,
    from_address: input.fromAddress,
    subject: input.subject,
    body_text: input.bodyText,
    received_at: input.receivedAt,
    parsed,
    parse_status: parseStatus,
  };
  if (parseVersionColumnAvailable !== false) {
    payload.parse_version = parsed.parseVersion ?? EMAIL_PARSE_VERSION;
  }

  let { data, error } = await supabase
    .from("email_inbox_messages")
    .insert(payload)
    .select(INBOX_SELECT_COLUMNS)
    .maybeSingle();

  if (error && parseVersionColumnAvailable !== false && missingParseVersionColumn(error.message)) {
    parseVersionColumnAvailable = false;
    delete payload.parse_version;
    const retry = await supabase
      .from("email_inbox_messages")
      .insert(payload)
      .select(INBOX_SELECT_COLUMNS)
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  } else if (!error) {
    parseVersionColumnAvailable = true;
  }

  if (error) {
    if (error.message.includes("duplicate") || error.message.includes("unique")) {
      return { inserted: false, message: null };
    }
    throw new Error(error.message);
  }

  return {
    inserted: true,
    message: data ? mapInboxRow(data as InboxRow) : null,
  };
}

export async function summarizeRecentEmailFetch(sinceIso: string): Promise<EmailFetchSummary> {
  requireDb();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("email_inbox_messages")
    .select("parse_status")
    .gte("fetched_at", sinceIso);

  if (error) {
    throw new Error(error.message);
  }

  const parseStatusCounts: Record<string, number> = {};
  for (const row of data ?? []) {
    const status = (row as { parse_status: string }).parse_status;
    parseStatusCounts[status] = (parseStatusCounts[status] ?? 0) + 1;
  }

  const newCount = data?.length ?? 0;

  return {
    fetchedCount: newCount,
    newCount,
    parseStatusCounts,
  };
}

export async function reparseAllEmailInboxMessages(): Promise<number> {
  requireDb();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("email_inbox_messages")
    .select("id, subject, body_text")
    .order("fetched_at", { ascending: false })
    .limit(200);

  if (error) {
    throw new Error(error.message);
  }

  let updatedCount = 0;

  for (const row of data ?? []) {
    await updateParsedInboxRow(row.id, row.subject ?? "", row.body_text ?? "");
    updatedCount += 1;
  }

  return updatedCount;
}

export async function deleteEmailInboxMessage(id: string): Promise<void> {
  requireDb();
  const supabase = createAdminClient();
  const { error } = await supabase.from("email_inbox_messages").delete().eq("id", id);

  if (error) {
    throw new Error(error.message);
  }
}

export async function markEmailInboxSubmissionImported(
  id: string,
  input: { clientId: string; month: string },
): Promise<void> {
  requireDb();
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("email_inbox_messages")
    .update({
      submission_imported_at: new Date().toISOString(),
      submission_month: input.month,
      submission_client_id: input.clientId,
      submission_import_error: "",
    })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }
}

export async function markEmailInboxSubmissionImportFailed(
  id: string,
  reason: string,
): Promise<void> {
  requireDb();
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("email_inbox_messages")
    .update({
      submission_import_error: reason.slice(0, 500),
    })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }
}
