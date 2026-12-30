import { getAppSettings } from "@/app/lib/settings/repository";
import { createAdminClient } from "@/app/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/app/lib/supabase/env";
import { readableSupabaseError } from "@/app/lib/supabase/fetch";
import { isContactEmailTransportConfigured } from "@/app/lib/utility/email-password";
import { isContactInboxConfigured } from "@/app/lib/utility/imap-config";
import {
  hasStoredOrEnvWhatsappAccessToken,
  isWhatsappApiConfigured,
} from "@/app/lib/utility/whatsapp-config";
import type {
  AdminContactSettings,
  ContactSettingsUpdate,
  MeterType,
  PublicContactSettings,
  PublicLookupResult,
  UtilityClient,
  UtilityMeter,
  UtilityState,
  UtilitySubmission,
  WhatsappMode,
} from "@/app/lib/utility/types";
import { createLookupSubmissionToken } from "@/app/lib/security/lookup-token";
import {
  getCurrentMonthKey,
  METER_TYPE_LABELS,
  normalizeEmail,
  normalizeHighConsumptionAlertM3,
  normalizeLookup,
  resolveImpliedThousandthsReading,
  roundReading,
} from "@/app/lib/utility/helpers";
import { buildReadingsCsv, type ReadingsExportInput } from "@/app/lib/utility/readings-csv";
import { buildReadingsXlsx } from "@/app/lib/utility/readings-xlsx";
import {
  parseReadingSources,
  type ReadingSource,
} from "@/app/lib/utility/reading-source";
import {
  ADMIN_CLIENT_PAGE_SIZE_MAX,
  type AdminClientListPage,
} from "@/app/lib/utility/client-list";
import {
  ADMIN_METER_PAGE_SIZE_MAX,
  type AdminMeterListPage,
} from "@/app/lib/utility/meter-list";
import {
  buildAdminSubmissionBoard,
  countAdminSubmissionHighlights,
  filterAdminSubmissionRows,
  sliceAdminSubmissionGroup,
  type AdminSubmissionBoard,
  type AdminSubmissionBoardView,
  type AdminSubmissionGroup,
  type AdminSubmissionHighlightFilter,
} from "@/app/lib/utility/submission-board";
import {
  getReadingWindowStatus,
  normalizeReadingWindowDays,
  readingWindowClosedMessage,
} from "@/app/lib/utility/reading-window";
import {
  CONSUMPTION_EMAIL_DEFAULT_BATCH_SIZE,
  CONSUMPTION_EMAIL_DEFAULT_INTERVAL_MINUTES,
  normalizeConsumptionEmailBatchSize,
  normalizeConsumptionEmailIntervalMinutes,
} from "@/app/lib/utility/consumption-alert-settings";
import {
  normalizeReminderBatchSize,
  normalizeReminderIntervalMinutes,
  READING_REMINDER_DEFAULT_BATCH_SIZE,
  READING_REMINDER_DEFAULT_INTERVAL_MINUTES,
} from "@/app/lib/utility/reading-reminder-settings";

type ClientRow = {
  id: string;
  client_number: string;
  name?: string | null;
  address: string;
  email?: string | null;
  phone?: string | null;
  phone_extra?: string | null;
  extra_code?: string | null;
  public_token: string;
};

const CLIENT_SELECT_COLUMNS =
  "id, client_number, name, address, email, phone, phone_extra, extra_code, public_token";

function mapClientRow(client: ClientRow, meterIds: string[] = []): UtilityClient {
  return {
    id: client.id,
    clientNumber: client.client_number,
    name: client.name?.trim() ?? "",
    address: client.address,
    email: client.email?.trim() ?? "",
    phone: client.phone?.trim() ?? "",
    phoneExtra: client.phone_extra?.trim() ?? "",
    extraCode: client.extra_code?.trim() ?? "",
    meterIds,
    publicToken: client.public_token,
  };
}

type MeterRow = {
  id: string;
  number: string;
  type: MeterType;
  type_code?: string | null;
  verification_date: string | null;
  valid_until?: string | null;
  client_id: string | null;
  location: string;
  address?: string | null;
  previous_reading: number | string;
  baseline_reading?: number | string | null;
  reading_registered_on?: string | null;
  reading_period_end?: string | null;
  reading_record_number?: string | null;
};

function isoDate(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  return value.slice(0, 10);
}

function toDbDate(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

type ContactSettingsRow = {
  email: string;
  sms_number: string;
  whatsapp_number: string;
  phone_number: string;
  reading_submission_template?: string;
  reading_window_days?: number | string | null;
  imap_host?: string;
  email_password?: string;
  whatsapp_mode?: string;
  whatsapp_message_template?: string;
  whatsapp_phone_number_id?: string;
  whatsapp_notify_number?: string;
  whatsapp_template_name?: string;
  whatsapp_template_language?: string;
  whatsapp_access_token?: string;
  reading_reminder_enabled?: boolean | null;
  reading_reminder_batch_size?: number | string | null;
  reading_reminder_interval_minutes?: number | string | null;
  reading_reminder_last_run_at?: string | null;
  reading_reminder_last_error?: string | null;
  readings_report_email?: string | null;
  readings_report_send_day?: number | string | null;
  readings_report_send_time?: string | null;
  readings_report_last_sent_at?: string | null;
  readings_report_last_sent_month?: string | null;
  readings_report_last_error?: string | null;
  readings_report_sent_schedule?: string | null;
  high_consumption_alert_m3?: number | string | null;
  high_consumption_alert_business_m3?: number | string | null;
  consumption_email_private_enabled?: boolean | null;
  consumption_email_private_since?: string | null;
  consumption_email_business_enabled?: boolean | null;
  consumption_email_business_since?: string | null;
  consumption_email_lower_enabled?: boolean | null;
  consumption_email_lower_since?: string | null;
  consumption_email_last_run_at?: string | null;
  consumption_email_last_error?: string | null;
  consumption_email_batch_size?: number | string | null;
  consumption_email_interval_minutes?: number | string | null;
};

type SubmissionRow = {
  client_id: string;
  month: string;
  submitted_at: string;
  readings: Record<string, number> | string;
  sources?: Record<string, string> | string | null;
};

const SUBMISSION_SELECT_COLUMNS = "client_id, month, submitted_at, readings, sources";

const METER_COLUMNS_BASE =
  "id, number, type, verification_date, client_id, location, previous_reading";
const METER_COLUMNS_WITH_BASELINE = [
  METER_COLUMNS_BASE,
  "baseline_reading",
  "type_code",
  "valid_until",
  "address",
  "reading_registered_on",
  "reading_period_end",
  "reading_record_number",
].join(", ");

const CONTACT_SETTINGS_BASE_COLUMNS = ["email", "sms_number", "whatsapp_number", "phone_number"];
const CONTACT_SETTINGS_ADMIN_COLUMNS = ["imap_host", "email_password"];
const READING_TEMPLATE_COLUMNS = ["reading_submission_template"];
const READING_WINDOW_COLUMNS = ["reading_window_days"];
const HIGH_CONSUMPTION_ALERT_COLUMNS = [
  "high_consumption_alert_m3",
  "high_consumption_alert_business_m3",
  "consumption_email_private_enabled",
  "consumption_email_private_since",
  "consumption_email_business_enabled",
  "consumption_email_business_since",
  "consumption_email_lower_enabled",
  "consumption_email_lower_since",
  "consumption_email_last_run_at",
  "consumption_email_last_error",
  "consumption_email_batch_size",
  "consumption_email_interval_minutes",
];
const WHATSAPP_PUBLIC_COLUMNS = ["whatsapp_mode", "whatsapp_message_template"];
const WHATSAPP_ADMIN_COLUMNS = [
  "whatsapp_phone_number_id",
  "whatsapp_notify_number",
  "whatsapp_template_name",
  "whatsapp_template_language",
  "whatsapp_access_token",
];
const READING_REMINDER_COLUMNS = [
  "reading_reminder_enabled",
  "reading_reminder_batch_size",
  "reading_reminder_interval_minutes",
  "reading_reminder_last_run_at",
  "reading_reminder_last_error",
];
const READINGS_REPORT_COLUMNS = [
  "readings_report_email",
  "readings_report_send_day",
  "readings_report_send_time",
  "readings_report_last_sent_at",
  "readings_report_last_sent_month",
  "readings_report_last_error",
  "readings_report_sent_schedule",
];
const CONTACT_SETTINGS_ATTEMPTS = 7;
const ADMIN_DATA_PAGE_SIZE = 1000;
const ID_QUERY_CHUNK_SIZE = 100;

let meterBaselineColumnAvailable: boolean | null = null;
let readingSubmissionTemplateColumnAvailable: boolean | null = null;
let readingWindowDaysColumnAvailable: boolean | null = null;
let highConsumptionAlertColumnAvailable: boolean | null = null;
let whatsappColumnsAvailable: boolean | null = null;
let readingReminderColumnsAvailable: boolean | null = null;
let readingsReportColumnsAvailable: boolean | null = null;

function isMissingBaselineColumnError(message: string | undefined): boolean {
  if (!message) {
    return false;
  }

  return message.includes("baseline_reading") && message.includes("does not exist");
}

function isMissingColumnError(message: string | undefined, column: string): boolean {
  if (!message) {
    return false;
  }

  return (
    message.includes(column) &&
    (message.includes("does not exist") || message.includes("schema cache"))
  );
}

function isMissingWhatsappColumnError(message: string | undefined): boolean {
  return [...WHATSAPP_PUBLIC_COLUMNS, ...WHATSAPP_ADMIN_COLUMNS].some((column) =>
    isMissingColumnError(message, column),
  );
}

function isMissingReadingReminderColumnError(message: string | undefined): boolean {
  return READING_REMINDER_COLUMNS.some((column) => isMissingColumnError(message, column));
}

function isMissingReadingsReportColumnError(message: string | undefined): boolean {
  return READINGS_REPORT_COLUMNS.some((column) => isMissingColumnError(message, column));
}

function normalizeReportTime(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  const match = trimmed.match(/^(\d{2}):(\d{2})/);
  return match ? `${match[1]}:${match[2]}` : "";
}

function normalizeReportDay(value: number | string | null | undefined): number | null {
  const day = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return null;
  }
  return day;
}

function hasCustomReadingSubmissionTemplate(value: string | undefined): boolean {
  return Boolean(value?.trim());
}

function buildContactSettingsColumns(includeAdminFields: boolean): string {
  const columns = [...CONTACT_SETTINGS_BASE_COLUMNS];

  if (includeAdminFields) {
    columns.push(...CONTACT_SETTINGS_ADMIN_COLUMNS);
  }

  if (readingSubmissionTemplateColumnAvailable !== false) {
    columns.push(...READING_TEMPLATE_COLUMNS);
  }

  if (readingWindowDaysColumnAvailable !== false) {
    columns.push(...READING_WINDOW_COLUMNS);
  }

  if (includeAdminFields && highConsumptionAlertColumnAvailable !== false) {
    columns.push(...HIGH_CONSUMPTION_ALERT_COLUMNS);
  }

  if (whatsappColumnsAvailable !== false) {
    columns.push(...WHATSAPP_PUBLIC_COLUMNS);
    if (includeAdminFields) {
      columns.push(...WHATSAPP_ADMIN_COLUMNS);
    }
  }

  if (includeAdminFields && readingReminderColumnsAvailable !== false) {
    columns.push(...READING_REMINDER_COLUMNS);
  }

  if (includeAdminFields && readingsReportColumnsAvailable !== false) {
    columns.push(...READINGS_REPORT_COLUMNS);
  }

  return columns.join(", ");
}

function markOptionalContactSettingsColumnsAvailable() {
  if (readingSubmissionTemplateColumnAvailable === null) {
    readingSubmissionTemplateColumnAvailable = true;
  }

  if (readingWindowDaysColumnAvailable === null) {
    readingWindowDaysColumnAvailable = true;
  }

  if (highConsumptionAlertColumnAvailable === null) {
    highConsumptionAlertColumnAvailable = true;
  }

  if (whatsappColumnsAvailable === null) {
    whatsappColumnsAvailable = true;
  }

  if (readingReminderColumnsAvailable === null) {
    readingReminderColumnsAvailable = true;
  }

  if (readingsReportColumnsAvailable === null) {
    readingsReportColumnsAvailable = true;
  }
}

/** Atgriež true, ja kļūda bija par vēl nemigrētu kolonnu un pieprasījumu var atkārtot bez tās. */
function markMissingOptionalContactSettingsColumn(message: string | undefined): boolean {
  if (
    readingSubmissionTemplateColumnAvailable !== false &&
    isMissingColumnError(message, "reading_submission_template")
  ) {
    readingSubmissionTemplateColumnAvailable = false;
    return true;
  }

  if (
    readingWindowDaysColumnAvailable !== false &&
    isMissingColumnError(message, "reading_window_days")
  ) {
    readingWindowDaysColumnAvailable = false;
    return true;
  }

  if (
    highConsumptionAlertColumnAvailable !== false &&
    HIGH_CONSUMPTION_ALERT_COLUMNS.some((column) => isMissingColumnError(message, column))
  ) {
    highConsumptionAlertColumnAvailable = false;
    return true;
  }

  if (whatsappColumnsAvailable !== false && isMissingWhatsappColumnError(message)) {
    whatsappColumnsAvailable = false;
    return true;
  }

  if (readingReminderColumnsAvailable !== false && isMissingReadingReminderColumnError(message)) {
    readingReminderColumnsAvailable = false;
    return true;
  }

  if (readingsReportColumnsAvailable !== false && isMissingReadingsReportColumnError(message)) {
    readingsReportColumnsAvailable = false;
    return true;
  }

  return false;
}

type MeterQueryResult = {
  data: unknown;
  error: { message: string } | null;
};

async function queryMeterRows(
  supabase: ReturnType<typeof createAdminClient>,
  runQuery: (columns: string) => Promise<MeterQueryResult>,
): Promise<MeterRow[]> {
  if (meterBaselineColumnAvailable !== false) {
    const withBaseline = await runQuery(METER_COLUMNS_WITH_BASELINE);
    if (!withBaseline.error) {
      meterBaselineColumnAvailable = true;
      return (withBaseline.data ?? []) as MeterRow[];
    }

    if (isMissingBaselineColumnError(withBaseline.error.message)) {
      meterBaselineColumnAvailable = false;
    } else {
      throw new Error(withBaseline.error.message);
    }
  }

  const withoutBaseline = await runQuery(METER_COLUMNS_BASE);
  if (withoutBaseline.error) {
    throw new Error(withoutBaseline.error.message);
  }

  return (withoutBaseline.data ?? []) as MeterRow[];
}

async function queryContactSettingsRow(
  supabase: ReturnType<typeof createAdminClient>,
  options: { includeAdminFields: boolean },
): Promise<ContactSettingsRow> {
  // Migrācija var parādīties pēc pirmā neveiksmīgā lasījuma, tāpēc kolonnu mēģinām nolasīt atkārtoti.
  if (highConsumptionAlertColumnAvailable === false) {
    highConsumptionAlertColumnAvailable = null;
  }

  for (let attempt = 0; attempt < CONTACT_SETTINGS_ATTEMPTS; attempt += 1) {
    const result = await supabase
      .from("contact_settings")
      .select(buildContactSettingsColumns(options.includeAdminFields))
      .eq("id", 1)
      .maybeSingle();

    if (!result.error) {
      markOptionalContactSettingsColumnsAvailable();

      if (!result.data) {
        throw new Error("Kontaktu iestatījumi nav atrasti.");
      }

      return result.data as unknown as ContactSettingsRow;
    }

    if (!markMissingOptionalContactSettingsColumn(result.error.message)) {
      throw new Error(readableSupabaseError(result.error.message));
    }
  }

  throw new Error("Neizdevās nolasīt kontaktu iestatījumus.");
}

function requireDb() {
  if (!isSupabaseAdminConfigured()) {
    throw new Error("Supabase nav konfigurēts. Pievienojiet vides mainīgos.");
  }
}

function normalizeWhatsappMode(value: string | undefined): WhatsappMode {
  return value === "link" || value === "api" ? value : "off";
}

function mapPublicSettings(row: ContactSettingsRow): PublicContactSettings {
  return {
    email: row.email,
    smsNumber: row.sms_number,
    whatsappNumber: row.whatsapp_number,
    phoneNumber: row.phone_number,
    readingSubmissionTemplate: row.reading_submission_template?.trim() ?? "",
    readingWindowDays: normalizeReadingWindowDays(Number(row.reading_window_days ?? 0)),
    whatsappMode: normalizeWhatsappMode(row.whatsapp_mode),
    whatsappMessageTemplate: row.whatsapp_message_template?.trim() ?? "",
  };
}

function mapAdminSettings(row: ContactSettingsRow): AdminContactSettings {
  const whatsappPhoneNumberId = row.whatsapp_phone_number_id?.trim() ?? "";
  const whatsappNotifyNumber = row.whatsapp_notify_number?.trim() ?? "";

  return {
    ...mapPublicSettings(row),
    imapHost: row.imap_host?.trim() ?? "",
    emailPasswordConfigured: isContactEmailTransportConfigured() || Boolean(row.email_password?.trim()),
    emailInboxConfigured: isContactInboxConfigured(
      row.email,
      row.imap_host ?? "",
      row.email_password,
    ),
    whatsappPhoneNumberId,
    whatsappNotifyNumber,
    whatsappTemplateName: row.whatsapp_template_name?.trim() ?? "",
    whatsappTemplateLanguage: row.whatsapp_template_language?.trim() ?? "lv",
    whatsappAccessTokenConfigured: hasStoredOrEnvWhatsappAccessToken(row.whatsapp_access_token),
    whatsappApiConfigured: isWhatsappApiConfigured(
      whatsappPhoneNumberId,
      whatsappNotifyNumber,
      row.whatsapp_access_token,
    ),
    readingReminderEnabled: row.reading_reminder_enabled === true,
    readingReminderBatchSize: normalizeReminderBatchSize(
      Number(row.reading_reminder_batch_size ?? READING_REMINDER_DEFAULT_BATCH_SIZE),
    ),
    readingReminderIntervalMinutes: normalizeReminderIntervalMinutes(
      Number(row.reading_reminder_interval_minutes ?? READING_REMINDER_DEFAULT_INTERVAL_MINUTES),
    ),
    readingReminderLastRunAt: row.reading_reminder_last_run_at ?? null,
    readingReminderLastError: row.reading_reminder_last_error?.trim() ?? "",
    readingsReportEmail: row.readings_report_email?.trim() ?? "",
    readingsReportSendDay: normalizeReportDay(row.readings_report_send_day),
    readingsReportSendTime: normalizeReportTime(row.readings_report_send_time),
    readingsReportLastSentAt: row.readings_report_last_sent_at ?? null,
    readingsReportLastSentMonth: row.readings_report_last_sent_month?.trim() ?? "",
    readingsReportLastError: row.readings_report_last_error?.trim() ?? "",
    highConsumptionAlertM3: normalizeHighConsumptionAlertM3(
      Number(row.high_consumption_alert_m3 ?? 0),
    ),
    highConsumptionAlertBusinessM3: normalizeHighConsumptionAlertM3(
      Number(row.high_consumption_alert_business_m3 ?? 0),
    ),
    consumptionEmailPrivateEnabled: row.consumption_email_private_enabled === true,
    consumptionEmailPrivateSince: row.consumption_email_private_since ?? null,
    consumptionEmailBusinessEnabled: row.consumption_email_business_enabled === true,
    consumptionEmailBusinessSince: row.consumption_email_business_since ?? null,
    consumptionEmailLowerEnabled: row.consumption_email_lower_enabled === true,
    consumptionEmailLowerSince: row.consumption_email_lower_since ?? null,
    consumptionEmailLastRunAt: row.consumption_email_last_run_at ?? null,
    consumptionEmailLastError: row.consumption_email_last_error?.trim() ?? "",
    consumptionEmailBatchSize: normalizeConsumptionEmailBatchSize(
      Number(row.consumption_email_batch_size ?? CONSUMPTION_EMAIL_DEFAULT_BATCH_SIZE),
    ),
    consumptionEmailIntervalMinutes: normalizeConsumptionEmailIntervalMinutes(
      Number(row.consumption_email_interval_minutes ?? CONSUMPTION_EMAIL_DEFAULT_INTERVAL_MINUTES),
    ),
  };
}

function mapMeter(row: MeterRow): UtilityMeter {
  const verificationDate = isoDate(row.verification_date);
  const validUntil = isoDate(row.valid_until) || verificationDate;

  return {
    id: row.id,
    number: row.number,
    type: row.type,
    typeCode: row.type_code?.trim() ?? "",
    verificationDate,
    validUntil,
    clientId: row.client_id ?? "",
    location: row.location,
    address: row.address?.trim() ?? "",
    previousReading: roundReading(Number(row.previous_reading)),
    baselineReading: roundReading(Number(row.baseline_reading ?? row.previous_reading)),
    readingRegisteredOn: isoDate(row.reading_registered_on),
    readingPeriodEnd: isoDate(row.reading_period_end),
    readingRecordNumber: row.reading_record_number?.trim() ?? "",
  };
}

function enrichSubmissionsWithBaselines(
  submissions: UtilitySubmission[],
  meters: UtilityMeter[],
): UtilitySubmission[] {
  const meterById = new Map(meters.map((meter) => [meter.id, meter]));

  return submissions.map((submission) => {
    if (submission.previousReadings) {
      return submission;
    }

    const previousReadings: Record<string, number> = {};
    for (const meterId of Object.keys(submission.readings)) {
      const meter = meterById.get(meterId);
      if (meter) {
        previousReadings[meterId] = meter.baselineReading;
      }
    }

    return { ...submission, previousReadings };
  });
}

function attachMeterIds(clients: ClientRow[], meters: UtilityMeter[]): UtilityClient[] {
  const meterIdsByClientId = new Map<string, string[]>();
  for (const meter of meters) {
    const current = meterIdsByClientId.get(meter.clientId) ?? [];
    current.push(meter.id);
    meterIdsByClientId.set(meter.clientId, current);
  }

  return clients.map((client) =>
    mapClientRow(client, meterIdsByClientId.get(client.id) ?? []),
  );
}

type StoredSubmissionReadings =
  | Record<string, number>
  | {
      values: Record<string, number>;
      previous?: Record<string, number>;
    };

function isWrappedSubmissionReadings(
  raw: StoredSubmissionReadings,
): raw is { values: Record<string, number>; previous?: Record<string, number> } {
  return (
    typeof raw === "object" &&
    raw !== null &&
    "values" in raw &&
    typeof raw.values === "object" &&
    raw.values !== null
  );
}

function coerceReading(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return roundReading(value);
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return roundReading(parsed);
    }
  }

  return undefined;
}

function mapSubmission(row: SubmissionRow): UtilitySubmission {
  const raw =
    typeof row.readings === "string"
      ? (JSON.parse(row.readings) as StoredSubmissionReadings)
      : row.readings;

  let parsedSources: unknown = row.sources;
  if (typeof row.sources === "string") {
    try {
      parsedSources = JSON.parse(row.sources);
    } catch {
      parsedSources = {};
    }
  }
  const sources = parseReadingSources(parsedSources);

  if (isWrappedSubmissionReadings(raw)) {
    return {
      clientId: row.client_id,
      month: row.month,
      submittedAt: row.submitted_at,
      readings: raw.values,
      previousReadings: raw.previous,
      sources,
    };
  }

  return {
    clientId: row.client_id,
    month: row.month,
    submittedAt: row.submitted_at,
    readings: raw as Record<string, number>,
    sources,
  };
}

function sourcesForReadings(
  readings: Record<string, number>,
  source: ReadingSource,
  existing: Record<string, ReadingSource> = {},
): Record<string, ReadingSource> {
  const next = { ...existing };
  for (const meterId of Object.keys(readings)) {
    next[meterId] = source;
  }
  return next;
}

async function updateMeterPreviousReadings(
  supabase: ReturnType<typeof createAdminClient>,
  clientId: string,
  readings: Record<string, number>,
): Promise<void> {
  const meterResults = await Promise.all(
    Object.entries(readings).map(([meterId, reading]) =>
      supabase
        .from("meters")
        .update({ previous_reading: roundReading(reading) })
        .eq("id", meterId)
        .eq("client_id", clientId),
    ),
  );

  const meterError = meterResults.find((result) => result.error)?.error;
  if (meterError) {
    throw new Error(meterError.message);
  }
}

function previousReadingsForSubmitted(
  readings: Record<string, number>,
  previousReadings: Record<string, number>,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const meterId of Object.keys(readings)) {
    const previous = previousReadings[meterId];
    if (previous !== undefined) {
      result[meterId] = previous;
    }
  }
  return result;
}

function readStoredSubmissionValues(raw: SubmissionRow["readings"]): {
  values: Record<string, number>;
  previous: Record<string, number>;
} {
  const parsed =
    typeof raw === "string" ? (JSON.parse(raw) as StoredSubmissionReadings) : raw;
  if (isWrappedSubmissionReadings(parsed)) {
    return {
      values: parsed.values,
      previous: parsed.previous ?? {},
    };
  }

  return {
    values: parsed as Record<string, number>,
    previous: {},
  };
}

async function restoreMeterPreviousReadings(
  supabase: ReturnType<typeof createAdminClient>,
  clientId: string,
  previousReadings: Record<string, number>,
): Promise<void> {
  const rollbackResults = await Promise.all(
    Object.entries(previousReadings).map(([meterId, reading]) =>
      supabase
        .from("meters")
        .update({ previous_reading: roundReading(reading) })
        .eq("id", meterId)
        .eq("client_id", clientId),
    ),
  );

  const rollbackError = rollbackResults.find((result) => result.error)?.error;
  if (rollbackError) {
    throw new Error(rollbackError.message);
  }
}

async function rollbackSubmittedReadings(
  supabase: ReturnType<typeof createAdminClient>,
  clientId: string,
  month: string,
  previousReadings: Record<string, number>,
): Promise<void> {
  const { error: deleteError } = await supabase
    .from("readings_submissions")
    .delete()
    .eq("client_id", clientId)
    .eq("month", month);

  if (deleteError) {
    throw new Error(deleteError.message);
  }

  await restoreMeterPreviousReadings(supabase, clientId, previousReadings);
}

async function countTableRows(
  supabase: ReturnType<typeof createAdminClient>,
  table: "clients" | "meters" | "readings_submissions",
  month?: string,
): Promise<number> {
  let query = supabase.from(table).select("id", { count: "exact", head: true });
  if (month) {
    query = query.eq("month", month);
  }

  const result = await query;
  if (result.error) {
    throw new Error(result.error.message || `Failed to count ${table}`);
  }

  return result.count ?? 0;
}

async function loadAllPages<T>(
  total: number,
  loadPage: (from: number, to: number) => Promise<T[]>,
): Promise<T[]> {
  if (total <= 0) {
    return [];
  }

  const pageCount = Math.ceil(total / ADMIN_DATA_PAGE_SIZE);
  const pages = await Promise.all(
    Array.from({ length: pageCount }, (_, index) => {
      const from = index * ADMIN_DATA_PAGE_SIZE;
      return loadPage(from, from + ADMIN_DATA_PAGE_SIZE - 1);
    }),
  );

  return pages.flat();
}

async function loadClientRows(supabase: ReturnType<typeof createAdminClient>): Promise<ClientRow[]> {
  const total = await countTableRows(supabase, "clients");
  return loadAllPages(total, async (from, to) => {
    const clientsResult = await supabase
      .from("clients")
      .select(CLIENT_SELECT_COLUMNS)
      .order("client_number")
      .order("id")
      .range(from, to);

    if (clientsResult.error) {
      throw new Error(clientsResult.error.message || "Failed to load utility clients");
    }

    return (clientsResult.data ?? []) as ClientRow[];
  });
}

async function loadMappedMeters(supabase: ReturnType<typeof createAdminClient>): Promise<UtilityMeter[]> {
  const firstPage = await queryMeterRows(supabase, async (columns) =>
    supabase
      .from("meters")
      .select(columns)
      .order("number")
      .order("id")
      .range(0, ADMIN_DATA_PAGE_SIZE - 1),
  );

  if (firstPage.length < ADMIN_DATA_PAGE_SIZE) {
    return firstPage.map(mapMeter);
  }

  const total = await countTableRows(supabase, "meters");
  const rest = await loadAllPages(Math.max(0, total - ADMIN_DATA_PAGE_SIZE), async (from, to) =>
    queryMeterRows(supabase, async (columns) =>
      supabase
        .from("meters")
        .select(columns)
        .order("number")
        .order("id")
        .range(from + ADMIN_DATA_PAGE_SIZE, to + ADMIN_DATA_PAGE_SIZE),
    ),
  );

  return [...firstPage, ...rest].map(mapMeter);
}

async function loadClientsAndMeters(
  supabase: ReturnType<typeof createAdminClient>,
) {
  const [clientRows, meters] = await Promise.all([
    loadClientRows(supabase),
    loadMappedMeters(supabase),
  ]);

  return { clients: attachMeterIds(clientRows, meters), meters };
}

async function loadSubmissionRows(
  supabase: ReturnType<typeof createAdminClient>,
  submissionsMonth: string,
): Promise<SubmissionRow[]> {
  const firstPageResult = await supabase
    .from("readings_submissions")
    .select(SUBMISSION_SELECT_COLUMNS)
    .eq("month", submissionsMonth)
    .order("submitted_at", { ascending: false })
    .order("client_id")
    .range(0, ADMIN_DATA_PAGE_SIZE - 1);

  if (firstPageResult.error) {
    throw new Error(firstPageResult.error.message || "Failed to load utility submissions");
  }

  const firstPage = (firstPageResult.data ?? []) as SubmissionRow[];
  if (firstPage.length < ADMIN_DATA_PAGE_SIZE) {
    return firstPage;
  }

  const total = await countTableRows(supabase, "readings_submissions", submissionsMonth);
  const rest = await loadAllPages(Math.max(0, total - ADMIN_DATA_PAGE_SIZE), async (from, to) => {
    const submissionsResult = await supabase
      .from("readings_submissions")
      .select(SUBMISSION_SELECT_COLUMNS)
      .eq("month", submissionsMonth)
      .order("submitted_at", { ascending: false })
      .order("client_id")
      .range(from + ADMIN_DATA_PAGE_SIZE, to + ADMIN_DATA_PAGE_SIZE);

    if (submissionsResult.error) {
      throw new Error(submissionsResult.error.message || "Failed to load utility submissions");
    }

    return (submissionsResult.data ?? []) as SubmissionRow[];
  });

  return [...firstPage, ...rest];
}

async function loadSubmissionsForMonth(
  supabase: ReturnType<typeof createAdminClient>,
  submissionsMonth: string,
  meters: UtilityMeter[],
): Promise<UtilitySubmission[]> {
  const submissionRows = await loadSubmissionRows(supabase, submissionsMonth);
  return enrichSubmissionsWithBaselines(submissionRows.map(mapSubmission), meters);
}

export async function loadPublicContactSettings(): Promise<PublicContactSettings> {
  requireDb();
  const supabase = createAdminClient();
  const data = await queryContactSettingsRow(supabase, { includeAdminFields: false });
  return mapPublicSettings(data);
}

export async function loadAdminClients(): Promise<UtilityClient[]> {
  requireDb();
  const supabase = createAdminClient();
  const [clientRows, meters] = await Promise.all([loadClientRows(supabase), loadMappedMeters(supabase)]);
  return attachMeterIds(clientRows, meters);
}

export async function loadAdminClientsByIds(clientIds: string[]): Promise<UtilityClient[]> {
  requireDb();
  const supabase = createAdminClient();
  const rows = await loadClientRowsByIds(supabase, [...new Set(clientIds.filter(Boolean))]);
  return rows.map((row) => mapClientRow(row));
}

export async function loadAdminMetersForClientIds(clientIds: string[]): Promise<UtilityMeter[]> {
  requireDb();
  const supabase = createAdminClient();
  return loadMeterRowsForClientIds(supabase, [...new Set(clientIds.filter(Boolean))]);
}

export async function loadAdminClientSortIndex(): Promise<Array<{ id: string; clientNumber: string }>> {
  requireDb();
  const supabase = createAdminClient();
  const total = await countTableRows(supabase, "clients");
  const rows = await loadAllPages(total, async (from, to) => {
    const result = await supabase
      .from("clients")
      .select("id, client_number")
      .order("client_number")
      .order("id")
      .range(from, to);

    if (result.error) {
      throw new Error(result.error.message || "Neizdevās nolasīt klientus.");
    }

    return (result.data ?? []) as Array<{ id: string; client_number: string }>;
  });

  return rows.map((row) => ({ id: row.id, clientNumber: row.client_number }));
}

function stubMatchClient(row: {
  id: string;
  client_number: string;
  name?: string | null;
  address: string;
}): UtilityClient {
  return {
    id: row.id,
    clientNumber: row.client_number,
    name: row.name?.trim() ?? "",
    address: row.address,
    email: "",
    phone: "",
    phoneExtra: "",
    extraCode: "",
    meterIds: [],
    publicToken: "",
  };
}

/** Viegls klientu indekss e-pasta piesaistei pēc adreses. */
export async function loadAdminClientMatchIndex(): Promise<UtilityClient[]> {
  requireDb();
  const supabase = createAdminClient();
  const total = await countTableRows(supabase, "clients");
  const rows = await loadAllPages(total, async (from, to) => {
    const result = await supabase
      .from("clients")
      .select("id, client_number, name, address")
      .order("client_number")
      .order("id")
      .range(from, to);

    if (result.error) {
      throw new Error(result.error.message || "Neizdevās nolasīt klientus.");
    }

    return (result.data ?? []) as Array<{
      id: string;
      client_number: string;
      name?: string | null;
      address: string;
    }>;
  });

  return rows.map(stubMatchClient);
}

const NUMBER_LOOKUP_CHUNK_SIZE = 20;

/** Klienti pēc e-pasta numuriem, ieskaitot 8424A tipa burtu sufiksus. */
export async function loadAdminClientsForNumberLookups(
  clientNumbers: string[],
): Promise<UtilityClient[]> {
  requireDb();
  const unique = [...new Set(clientNumbers.map((value) => value.trim()).filter(Boolean))];
  if (unique.length === 0) {
    return [];
  }

  const supabase = createAdminClient();
  const rows: ClientRow[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < unique.length; index += NUMBER_LOOKUP_CHUNK_SIZE) {
    const chunk = unique.slice(index, index + NUMBER_LOOKUP_CHUNK_SIZE);
    const filters = chunk.flatMap((number) => {
      const exact = `client_number.ilike.${quotePostgrestFilterValue(escapeIlikeExact(number))}`;
      if (/^\d{2,8}$/.test(normalizeLookup(number))) {
        return [
          exact,
          `client_number.ilike.${quotePostgrestFilterValue(`${escapeIlike(number)}%`)}`,
        ];
      }
      return [exact];
    });

    let from = 0;
    while (true) {
      const result = await supabase
        .from("clients")
        .select(CLIENT_SELECT_COLUMNS)
        .or(filters.join(","))
        .order("client_number")
        .order("id")
        .range(from, from + ADMIN_DATA_PAGE_SIZE - 1);

      if (result.error) {
        throw new Error(result.error.message || "Neizdevās nolasīt klientus.");
      }

      const page = (result.data ?? []) as ClientRow[];
      for (const row of page) {
        if (!seen.has(row.id)) {
          seen.add(row.id);
          rows.push(row);
        }
      }

      if (page.length < ADMIN_DATA_PAGE_SIZE) {
        break;
      }
      from += ADMIN_DATA_PAGE_SIZE;
    }
  }

  return rows.map((row) => mapClientRow(row));
}

export const ADMIN_METER_SEARCH_LIMIT = 20;

export {
  ADMIN_CLIENT_PAGE_SIZE,
  ADMIN_CLIENT_PAGE_SIZE_MAX,
} from "@/app/lib/utility/client-list";
export type { AdminClientListPage, AdminClientListRow } from "@/app/lib/utility/client-list";

type AdminClientListRpcRow = {
  id: string;
  client_number: string;
  name?: string | null;
  address: string;
  email?: string | null;
  phone?: string | null;
  phone_extra?: string | null;
  extra_code?: string | null;
  public_token: string;
};

function clientListAddresses(client: UtilityClient, meters: UtilityMeter[]): string[] {
  const addresses: string[] = [];
  for (const meter of meters) {
    if (meter.clientId !== client.id) {
      continue;
    }
    const address = meter.address.trim();
    if (address && !addresses.includes(address)) {
      addresses.push(address);
    }
  }
  return addresses;
}

export async function loadAdminClientListPage(options: {
  query?: string;
  offset: number;
  limit: number;
}): Promise<AdminClientListPage> {
  requireDb();
  const supabase = createAdminClient();
  const offset = Math.max(0, options.offset);
  const limit = Math.min(Math.max(1, options.limit), ADMIN_CLIENT_PAGE_SIZE_MAX);
  const result = await supabase.rpc("admin_client_list_page", {
    search: options.query?.trim() ?? "",
    page_offset: offset,
    page_limit: limit,
  });

  if (result.error) {
    throw new Error(result.error.message || "Neizdevās ielādēt klientus.");
  }

  const rawPayload =
    typeof result.data === "string" ? (JSON.parse(result.data) as unknown) : result.data;
  const payload = (rawPayload ?? {}) as {
    total?: number;
    rows?: AdminClientListRpcRow[];
  };
  const clientRows = (payload.rows ?? []).map((row) => ({
    id: row.id,
    client_number: row.client_number,
    name: row.name,
    address: row.address,
    email: row.email,
    phone: row.phone,
    phone_extra: row.phone_extra,
    extra_code: row.extra_code,
    public_token: row.public_token,
  }));
  const meters = await loadMeterRowsForClientIds(
    supabase,
    clientRows.map((row) => row.id),
  );
  const clients = attachMeterIds(clientRows, meters);

  return {
    rows: clients.map((client) => ({
      client,
      addresses: clientListAddresses(client, meters),
    })),
    total: Number(payload.total ?? 0),
    offset,
    limit,
  };
}

type AdminMeterListRpcClient = {
  id: string;
  client_number: string;
  name?: string | null;
  address: string;
  email?: string | null;
  phone?: string | null;
  phone_extra?: string | null;
  extra_code?: string | null;
  public_token: string;
};

type AdminMeterListRpcRow = MeterRow & {
  client?: AdminMeterListRpcClient | null;
};

function mapMeterListClient(client: AdminMeterListRpcClient | null | undefined): UtilityClient | null {
  if (!client?.id) {
    return null;
  }

  return mapClientRow(
    {
      id: client.id,
      client_number: client.client_number,
      name: client.name,
      address: client.address,
      email: client.email,
      phone: client.phone,
      phone_extra: client.phone_extra,
      extra_code: client.extra_code,
      public_token: client.public_token,
    },
    [],
  );
}

export async function loadAdminMeterListPage(options: {
  query?: string;
  offset: number;
  limit: number;
}): Promise<AdminMeterListPage> {
  requireDb();
  const supabase = createAdminClient();
  const offset = Math.max(0, options.offset);
  const limit = Math.min(Math.max(1, options.limit), ADMIN_METER_PAGE_SIZE_MAX);
  const result = await supabase.rpc("admin_meter_list_page", {
    search: options.query?.trim() ?? "",
    page_offset: offset,
    page_limit: limit,
  });

  if (result.error) {
    throw new Error(result.error.message || "Neizdevās ielādēt skaitītājus.");
  }

  const rawPayload =
    typeof result.data === "string" ? (JSON.parse(result.data) as unknown) : result.data;
  const payload = (rawPayload ?? {}) as {
    total?: number;
    rows?: AdminMeterListRpcRow[];
  };

  return {
    rows: (payload.rows ?? []).map((row) => ({
      meter: mapMeter(row),
      client: mapMeterListClient(row.client),
    })),
    total: Number(payload.total ?? 0),
    offset,
    limit,
  };
}

export async function loadAdminMetersForClient(clientId: string): Promise<UtilityMeter[]> {
  requireDb();
  const supabase = createAdminClient();
  return loadMeterRowsForClientIds(supabase, [clientId]);
}

export async function searchAdminMeters(query: string): Promise<UtilityMeter[]> {
  requireDb();
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const supabase = createAdminClient();
  const normalized = normalizeLookup(trimmed);
  const matchingTypes = (Object.keys(METER_TYPE_LABELS) as Array<keyof typeof METER_TYPE_LABELS>).filter(
    (type) => normalizeLookup(METER_TYPE_LABELS[type]).includes(normalized),
  );
  const orFilter = [
    postgrestIlikeOrFilter(["number", "type_code", "address", "location"], trimmed),
    ...matchingTypes.map((type) => `type.eq.${type}`),
  ].join(",");
  const meterRows = await queryMeterRows(supabase, async (columns) =>
    supabase
      .from("meters")
      .select(columns)
      .or(orFilter)
      .order("number")
      .order("id")
      .limit(ADMIN_METER_SEARCH_LIMIT),
  );

  return meterRows.map(mapMeter);
}

export async function loadAdminMeters(): Promise<UtilityMeter[]> {
  requireDb();
  const supabase = createAdminClient();
  return loadMappedMeters(supabase);
}

export async function loadClientForReadingEmail(
  clientId: string,
): Promise<{ client: UtilityClient; meters: UtilityMeter[] } | null> {
  requireDb();
  const supabase = createAdminClient();
  const clientResult = await supabase
    .from("clients")
    .select(CLIENT_SELECT_COLUMNS)
    .eq("id", clientId)
    .maybeSingle();

  if (clientResult.error) {
    throw new Error(clientResult.error.message || "Neizdevās nolasīt klientu.");
  }

  if (!clientResult.data) {
    return null;
  }

  const meterRows = await queryMeterRows(supabase, async (columns) =>
    supabase.from("meters").select(columns).eq("client_id", clientId).order("number"),
  );
  const meters = meterRows.map(mapMeter);

  return {
    client: mapClientRow(clientResult.data as ClientRow, meters.map((meter) => meter.id)),
    meters,
  };
}

function escapeIlikeExact(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

export async function loadClientsByEmail(email: string): Promise<UtilityClient[]> {
  requireDb();
  const trimmed = email.trim();
  const normalized = normalizeEmail(trimmed);
  if (!normalized) {
    return [];
  }

  const supabase = createAdminClient();
  const result = await supabase
    .from("clients")
    .select(CLIENT_SELECT_COLUMNS)
    .ilike("email", escapeIlikeExact(trimmed))
    .order("client_number");

  if (result.error) {
    throw new Error(result.error.message || "Neizdevās nolasīt klientus.");
  }

  return ((result.data ?? []) as ClientRow[])
    .map((row) => mapClientRow(row))
    .filter((client) => normalizeEmail(client.email) === normalized);
}

export async function loadAdminSettings(): Promise<AdminContactSettings> {
  requireDb();
  const supabase = createAdminClient();
  const settingsRow = await queryContactSettingsRow(supabase, { includeAdminFields: true });
  return mapAdminSettings(settingsRow);
}

export async function loadAdminSubmissions(submissionsMonth = getCurrentMonthKey()): Promise<UtilitySubmission[]> {
  requireDb();
  const supabase = createAdminClient();
  const submissionRows = await loadSubmissionRows(supabase, submissionsMonth);
  const meters = await loadMeterRowsForClientIds(supabase, [
    ...new Set(submissionRows.map((row) => row.client_id)),
  ]);
  return enrichSubmissionsWithBaselines(submissionRows.map(mapSubmission), meters);
}

/** Iesniegumi, kas saglabāti vai laboti kopš norādītā laika, vecākie vispirms. */
export async function loadSubmissionsSince(sinceIso: string): Promise<UtilitySubmission[]> {
  requireDb();
  const supabase = createAdminClient();
  const rows: SubmissionRow[] = [];

  for (let from = 0; ; from += ADMIN_DATA_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("readings_submissions")
      .select(SUBMISSION_SELECT_COLUMNS)
      .gte("submitted_at", sinceIso)
      .order("submitted_at")
      .order("id")
      .range(from, from + ADMIN_DATA_PAGE_SIZE - 1);
    if (error) {
      throw new Error(error.message);
    }

    rows.push(...((data ?? []) as SubmissionRow[]));
    if ((data ?? []).length < ADMIN_DATA_PAGE_SIZE) {
      return rows.map(mapSubmission);
    }
  }
}

export async function loadClientsWithMeters(
  clientIds: string[],
): Promise<Map<string, { client: UtilityClient; meters: UtilityMeter[] }>> {
  requireDb();
  const supabase = createAdminClient();
  const loaded = new Map<string, { client: UtilityClient; meters: UtilityMeter[] }>();

  for (let index = 0; index < clientIds.length; index += 100) {
    const ids = clientIds.slice(index, index + 100);
    const [clientRows, meters] = await Promise.all([
      loadClientRowsByIds(supabase, ids),
      loadMeterRowsForClientIds(supabase, ids),
    ]);
    for (const row of clientRows) {
      loaded.set(row.id, {
        client: mapClientRow(row),
        meters: meters.filter((meter) => meter.clientId === row.id),
      });
    }
  }

  return loaded;
}

export async function loadClientMonthSubmission(
  clientId: string,
  month: string,
): Promise<UtilitySubmission | null> {
  requireDb();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("readings_submissions")
    .select(SUBMISSION_SELECT_COLUMNS)
    .eq("client_id", clientId)
    .eq("month", month)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? mapSubmission(data as SubmissionRow) : null;
}

export async function loadClientMonthSubmissions(
  clientIds: string[],
  month: string,
): Promise<Map<string, UtilitySubmission>> {
  requireDb();
  const loaded = new Map<string, UtilitySubmission>();
  if (clientIds.length === 0) {
    return loaded;
  }

  const supabase = createAdminClient();
  for (let index = 0; index < clientIds.length; index += ID_QUERY_CHUNK_SIZE) {
    const chunk = clientIds.slice(index, index + ID_QUERY_CHUNK_SIZE);
    const { data, error } = await supabase
      .from("readings_submissions")
      .select(SUBMISSION_SELECT_COLUMNS)
      .eq("month", month)
      .in("client_id", chunk);

    if (error) {
      throw new Error(error.message);
    }

    for (const row of (data ?? []) as SubmissionRow[]) {
      loaded.set(row.client_id, mapSubmission(row));
    }
  }

  return loaded;
}

export async function loadAdminSubmissionBoard(submissionsMonth = getCurrentMonthKey()) {
  requireDb();
  const supabase = createAdminClient();
  const { clients, meters } = await loadClientsAndMeters(supabase);
  const submissions = await loadSubmissionsForMonth(supabase, submissionsMonth, meters);
  return buildAdminSubmissionBoard(clients, meters, submissions, submissionsMonth);
}

const submissionBoardViewInflight = new Map<string, Promise<AdminSubmissionBoardView>>();

async function invalidateAdminSubmissionBoardCache(month?: string) {
  void month;
  await markConsumptionEmailDirty();
}

/** Jauni vai laboti rādījumi atkal jāpārbauda patēriņa e-pastiem. */
export async function markConsumptionEmailDirty(): Promise<void> {
  try {
    const { error } = await createAdminClient()
      .from("contact_settings")
      .update({ consumption_email_idle: false })
      .eq("id", 1);
    if (error && !error.message.includes("consumption_email_idle")) {
      throw new Error(error.message);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("consumption_email_idle")) {
      return;
    }
    throw error;
  }
}

async function loadClientRowsByIds(
  supabase: ReturnType<typeof createAdminClient>,
  clientIds: string[],
): Promise<ClientRow[]> {
  if (clientIds.length === 0) {
    return [];
  }

  const rows: ClientRow[] = [];
  for (let index = 0; index < clientIds.length; index += ID_QUERY_CHUNK_SIZE) {
    const chunk = clientIds.slice(index, index + ID_QUERY_CHUNK_SIZE);
    const result = await supabase
      .from("clients")
      .select(CLIENT_SELECT_COLUMNS)
      .in("id", chunk)
      .order("client_number")
      .order("id");

    if (result.error) {
      throw new Error(result.error.message || "Failed to load utility clients");
    }

    rows.push(...((result.data ?? []) as ClientRow[]));
  }

  return rows.sort((left, right) => {
    const numberCompare = left.client_number.localeCompare(right.client_number, "lv", { numeric: true });
    return numberCompare !== 0 ? numberCompare : left.id.localeCompare(right.id);
  });
}

async function loadMeterRowsForClientIds(
  supabase: ReturnType<typeof createAdminClient>,
  clientIds: string[],
): Promise<UtilityMeter[]> {
  if (clientIds.length === 0) {
    return [];
  }

  const meterRows: MeterRow[] = [];
  for (let index = 0; index < clientIds.length; index += ID_QUERY_CHUNK_SIZE) {
    const chunk = clientIds.slice(index, index + ID_QUERY_CHUNK_SIZE);
    let from = 0;
    while (true) {
      const chunkRows = await queryMeterRows(supabase, async (columns) =>
        supabase
          .from("meters")
          .select(columns)
          .in("client_id", chunk)
          .order("number")
          .order("id")
          .range(from, from + ADMIN_DATA_PAGE_SIZE - 1),
      );
      meterRows.push(...chunkRows);
      if (chunkRows.length < ADMIN_DATA_PAGE_SIZE) {
        break;
      }
      from += ADMIN_DATA_PAGE_SIZE;
    }
  }

  return meterRows.map(mapMeter);
}

function clientRowsInIdOrder(rows: ClientRow[], ids: string[]): ClientRow[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)).filter((row): row is ClientRow => Boolean(row));
}

function compactLookup(value: string): string {
  return normalizeLookup(value).replace(/[\s-]/g, "");
}

function clientRowMatchesBoardQuery(row: ClientRow, query: string): boolean {
  const normalized = normalizeLookup(query);
  if (!normalized) {
    return true;
  }

  const compactQuery = compactLookup(query);
  return [row.client_number, row.name ?? "", row.address].some((value) => {
    const normalizedValue = normalizeLookup(value);
    return (
      normalizedValue.includes(normalized) ||
      (compactQuery.length > 0 && compactLookup(value).includes(compactQuery))
    );
  });
}

async function loadMetersMatchingBoardQuery(
  supabase: ReturnType<typeof createAdminClient>,
  query: string,
): Promise<UtilityMeter[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const normalized = normalizeLookup(trimmed);
  const matchingTypes = (Object.keys(METER_TYPE_LABELS) as Array<keyof typeof METER_TYPE_LABELS>).filter(
    (type) => normalizeLookup(METER_TYPE_LABELS[type]).includes(normalized),
  );
  const numericReading = Number(trimmed.replace(",", "."));
  const orFilter = [
    postgrestIlikeOrFilter(["number", "type_code", "address", "location"], trimmed),
    ...matchingTypes.map((type) => `type.eq.${type}`),
    ...(Number.isFinite(numericReading)
      ? [`previous_reading.eq.${numericReading}`, `baseline_reading.eq.${numericReading}`]
      : []),
  ].join(",");

  const meterRows: MeterRow[] = [];
  let from = 0;
  while (true) {
    const chunkRows = await queryMeterRows(supabase, async (columns) =>
      supabase
        .from("meters")
        .select(columns)
        .or(orFilter)
        .order("number")
        .order("id")
        .range(from, from + ADMIN_DATA_PAGE_SIZE - 1),
    );
    meterRows.push(...chunkRows);
    if (chunkRows.length < ADMIN_DATA_PAGE_SIZE) {
      break;
    }
    from += ADMIN_DATA_PAGE_SIZE;
  }

  return meterRows.map(mapMeter);
}

async function loadClientRowsMatchingBoardQuery(
  supabase: ReturnType<typeof createAdminClient>,
  query: string,
): Promise<ClientRow[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const normalized = normalizeLookup(trimmed);
  const compactQuery = compactLookup(trimmed);
  const orFilter = [
    postgrestIlikeOrFilter(["client_number", "name", "address"], trimmed),
    ...(compactQuery && compactQuery !== normalized
      ? [postgrestIlikeOrFilter(["client_number", "name", "address"], compactQuery)]
      : []),
  ].join(",");

  const rows: ClientRow[] = [];
  let from = 0;
  while (true) {
    const result = await supabase
      .from("clients")
      .select(CLIENT_SELECT_COLUMNS)
      .or(orFilter)
      .order("client_number")
      .order("id")
      .range(from, from + ADMIN_DATA_PAGE_SIZE - 1);

    if (result.error) {
      throw new Error(result.error.message || "Failed to load utility clients");
    }

    const page = (result.data ?? []) as ClientRow[];
    rows.push(...page);
    if (page.length < ADMIN_DATA_PAGE_SIZE) {
      break;
    }
    from += ADMIN_DATA_PAGE_SIZE;
  }

  return rows;
}

async function loadPendingSearchClientRows(
  supabase: ReturnType<typeof createAdminClient>,
  pendingIds: string[],
  query: string,
  clientIndex: Array<{ id: string; clientNumber: string }>,
): Promise<ClientRow[]> {
  const pendingIdSet = new Set(pendingIds);
  const matchedIds = new Set<string>();
  const normalized = normalizeLookup(query);
  const compactQuery = compactLookup(query);

  for (const client of clientIndex) {
    if (!pendingIdSet.has(client.id)) {
      continue;
    }
    const normalizedNumber = normalizeLookup(client.clientNumber);
    if (
      normalizedNumber.includes(normalized) ||
      (compactQuery.length > 0 && compactLookup(client.clientNumber).includes(compactQuery))
    ) {
      matchedIds.add(client.id);
    }
  }

  const [matchingClients, matchingMeters] = await Promise.all([
    loadClientRowsMatchingBoardQuery(supabase, query),
    loadMetersMatchingBoardQuery(supabase, query),
  ]);

  for (const row of matchingClients) {
    if (pendingIdSet.has(row.id) && clientRowMatchesBoardQuery(row, query)) {
      matchedIds.add(row.id);
    }
  }
  for (const meter of matchingMeters) {
    if (pendingIdSet.has(meter.clientId)) {
      matchedIds.add(meter.clientId);
    }
  }

  const matchedPendingIds = pendingIds.filter((id) => matchedIds.has(id));
  return clientRowsInIdOrder(await loadClientRowsByIds(supabase, matchedPendingIds), matchedPendingIds);
}

function fullySubmittedClientIds(
  submissions: UtilitySubmission[],
  meters: UtilityMeter[],
): { fullySubmittedIds: string[]; submittedMeterCount: number } {
  const metersByClientId = new Map<string, UtilityMeter[]>();
  for (const meter of meters) {
    const current = metersByClientId.get(meter.clientId) ?? [];
    current.push(meter);
    metersByClientId.set(meter.clientId, current);
  }

  const fullySubmittedIds: string[] = [];
  let submittedMeterCount = 0;

  for (const submission of submissions) {
    const clientMeters = metersByClientId.get(submission.clientId) ?? [];
    const clientSubmittedMeterCount = clientMeters.filter(
      (meter) => submission.readings[meter.id] !== undefined,
    ).length;
    submittedMeterCount += clientSubmittedMeterCount;

    if (clientMeters.length > 0 && clientSubmittedMeterCount === clientMeters.length) {
      fullySubmittedIds.push(submission.clientId);
    }
  }

  return { fullySubmittedIds, submittedMeterCount };
}

async function buildBoardRowsForClients(
  supabase: ReturnType<typeof createAdminClient>,
  month: string,
  clientRows: ClientRow[],
  submissions: UtilitySubmission[],
  knownMeters?: UtilityMeter[],
): Promise<AdminSubmissionBoard> {
  const clientIds = clientRows.map((client) => client.id);
  const clientIdSet = new Set(clientIds);
  const reusedMeters = knownMeters?.filter((meter) => clientIdSet.has(meter.clientId)) ?? [];
  const reusedClientIds = new Set(reusedMeters.map((meter) => meter.clientId));
  const missingClientIds = clientIds.filter((clientId) => !reusedClientIds.has(clientId));
  const meters = [
    ...reusedMeters,
    ...(await loadMeterRowsForClientIds(supabase, missingClientIds)),
  ];
  const clients = clientRows.map((client) => mapClientRow(client));
  const pageSubmissions = submissions.filter((submission) => clientIdSet.has(submission.clientId));
  return buildAdminSubmissionBoard(
    clients,
    meters,
    enrichSubmissionsWithBaselines(pageSubmissions, meters),
    month,
  );
}

function groupPageSlice(
  group: AdminSubmissionGroup | undefined,
  target: AdminSubmissionGroup,
  offset: number,
  limit: number,
): { offset: number; limit: number } {
  if (!group || group === target) {
    return { offset, limit };
  }

  return { offset: 0, limit: 1 };
}

async function loadTargetedAdminSubmissionBoardView(
  month: string,
  submittedOffset: number,
  partialOffset: number,
  pendingOffset: number,
  submittedLimit: number,
  partialLimit: number,
  pendingLimit: number,
  query: string,
  submittedHighlight: AdminSubmissionHighlightFilter,
  partialHighlight: AdminSubmissionHighlightFilter,
  group?: AdminSubmissionGroup,
): Promise<AdminSubmissionBoardView> {
  const supabase = createAdminClient();
  const [submissionRows, clientCount, meterCount, clientIndex, settings] = await Promise.all([
    loadSubmissionRows(supabase, month),
    countTableRows(supabase, "clients"),
    countTableRows(supabase, "meters"),
    loadAdminClientSortIndex(),
    loadAdminSettings(),
  ]);

  const submissions = submissionRows.map(mapSubmission);
  const submittedClientIds = [...new Set(submissions.map((submission) => submission.clientId))];
  const submittedClientMeters = await loadMeterRowsForClientIds(supabase, submittedClientIds);
  const { fullySubmittedIds: fullySubmittedIdList, submittedMeterCount } = fullySubmittedClientIds(
    submissions,
    submittedClientMeters,
  );
  const fullySubmittedIds = [...new Set(fullySubmittedIdList)];
  const fullySubmittedIdSet = new Set(fullySubmittedIds);
  const partialIds = submittedClientIds.filter((clientId) => !fullySubmittedIdSet.has(clientId));
  const submittedOrPartialIdSet = new Set([...fullySubmittedIds, ...partialIds]);
  const pendingIds = clientIndex
    .filter((client) => !submittedOrPartialIdSet.has(client.id))
    .map((client) => client.id);

  const [submittedClientRows, partialClientRows] = await Promise.all([
    loadClientRowsByIds(supabase, fullySubmittedIds),
    loadClientRowsByIds(supabase, partialIds),
  ]);
  const [submittedCountBoard, partialCountBoard] = await Promise.all([
    buildBoardRowsForClients(
      supabase,
      month,
      submittedClientRows,
      submissions,
      submittedClientMeters,
    ),
    buildBoardRowsForClients(
      supabase,
      month,
      partialClientRows,
      submissions,
      submittedClientMeters,
    ),
  ]);

  const queriedSubmittedRows = filterAdminSubmissionRows(submittedCountBoard.submittedRows, query);
  const submittedRows = filterAdminSubmissionRows(
    queriedSubmittedRows,
    "",
    submittedHighlight,
    settings,
  );
  const queriedPartialRows = filterAdminSubmissionRows(partialCountBoard.partialRows, query);
  const partialRows = filterAdminSubmissionRows(
    queriedPartialRows,
    "",
    partialHighlight,
    settings,
  );

  let pendingRows: AdminSubmissionBoard["pendingRows"];
  let pendingTotal: number;
  const needsPendingSearch = Boolean(query) && (!group || group === "pending");
  if (needsPendingSearch) {
    const pendingClientRows = await loadPendingSearchClientRows(
      supabase,
      pendingIds,
      query,
      clientIndex,
    );
    const pendingBoard = await buildBoardRowsForClients(
      supabase,
      month,
      pendingClientRows,
      submissions,
      submittedClientMeters,
    );
    pendingRows = filterAdminSubmissionRows(pendingBoard.pendingRows, query);
    pendingTotal = pendingRows.length;
    pendingRows = pendingRows.slice(pendingOffset, pendingOffset + pendingLimit);
  } else if (query) {
    pendingRows = [];
    pendingTotal = 0;
  } else {
    const pendingPageIds = pendingIds.slice(pendingOffset, pendingOffset + pendingLimit);
    const pendingClientRows = clientRowsInIdOrder(
      await loadClientRowsByIds(supabase, pendingPageIds),
      pendingPageIds,
    );
    const pendingBoard = await buildBoardRowsForClients(
      supabase,
      month,
      pendingClientRows,
      submissions,
      submittedClientMeters,
    );
    pendingRows = pendingBoard.pendingRows;
    pendingTotal = pendingIds.length;
  }

  return {
    summary: {
      clientCount,
      submittedClientCount: fullySubmittedIds.length,
      partialClientCount: partialIds.length,
      pendingClientCount: pendingIds.length,
      meterCount,
      submittedMeterCount,
    },
    highlightCounts: countAdminSubmissionHighlights(queriedSubmittedRows, settings),
    partialHighlightCounts: countAdminSubmissionHighlights(queriedPartialRows, settings),
    submitted: sliceAdminSubmissionGroup(submittedRows, submittedOffset, submittedLimit),
    partial: sliceAdminSubmissionGroup(partialRows, partialOffset, partialLimit),
    pending: {
      rows: pendingRows,
      total: pendingTotal,
      offset: pendingOffset,
      limit: pendingLimit,
    },
  };
}

export async function loadAdminSubmissionBoardView(options: {
  month: string;
  group?: AdminSubmissionGroup;
  offset: number;
  limit: number;
  query?: string;
  highlight?: AdminSubmissionHighlightFilter;
}): Promise<AdminSubmissionBoardView> {
  requireDb();

  const query = options.query?.trim() ?? "";
  const highlight = options.highlight ?? "all";
  const submittedPage = groupPageSlice(options.group, "submitted", options.offset, options.limit);
  const partialPage = groupPageSlice(options.group, "partial", options.offset, options.limit);
  const pendingPage = groupPageSlice(options.group, "pending", options.offset, options.limit);
  const submittedHighlight =
    !options.group || options.group === "submitted" ? highlight : "all";
  const partialHighlight = !options.group || options.group === "partial" ? highlight : "all";
  const inflightKey = [
    options.month,
    options.group ?? "both",
    options.offset,
    options.limit,
    query,
    highlight,
  ].join(":");

  const existing = submissionBoardViewInflight.get(inflightKey);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    return loadTargetedAdminSubmissionBoardView(
      options.month,
      submittedPage.offset,
      partialPage.offset,
      pendingPage.offset,
      submittedPage.limit,
      partialPage.limit,
      pendingPage.limit,
      query,
      submittedHighlight,
      partialHighlight,
      options.group,
    );
  })();

  submissionBoardViewInflight.set(inflightKey, promise);

  try {
    return await promise;
  } finally {
    submissionBoardViewInflight.delete(inflightKey);
  }
}

export async function loadUtilityAdminShellState(): Promise<UtilityState> {
  requireDb();
  const supabase = createAdminClient();
  const [settingsRow, appSettings] = await Promise.all([
    queryContactSettingsRow(supabase, { includeAdminFields: true }),
    getAppSettings(),
  ]);

  return {
    clients: [],
    meters: [],
    submissions: [],
    settings: mapAdminSettings(settingsRow),
    appName: appSettings.appName,
    logoVersion: appSettings.hasLogo ? appSettings.logoVersion : "",
    logoHeightPx: appSettings.logoHeightPx,
    publicSiteUrl: appSettings.publicSiteUrl,
  };
}

async function loadAdminReadingsExportInput(month: string): Promise<ReadingsExportInput> {
  requireDb();
  const supabase = createAdminClient();
  const [submissionRows, settings] = await Promise.all([
    loadSubmissionRows(supabase, month),
    loadAdminSettings(),
  ]);
  const submissions = submissionRows.map(mapSubmission);
  const clientIds = [...new Set(submissions.map((submission) => submission.clientId))];
  const [clientRows, meters] = await Promise.all([
    loadClientRowsByIds(supabase, clientIds),
    loadMeterRowsForClientIds(supabase, clientIds),
  ]);

  return {
    clients: clientRows.map((client) => mapClientRow(client)),
    meters,
    submissions: enrichSubmissionsWithBaselines(submissions, meters),
    month,
    consumptionLimits: settings,
  };
}

export async function loadAdminReadingsCsv(month: string): Promise<string> {
  return buildReadingsCsv(await loadAdminReadingsExportInput(month));
}

export async function loadAdminReadingsXlsx(month: string): Promise<Uint8Array> {
  return buildReadingsXlsx(await loadAdminReadingsExportInput(month));
}

function escapeIlike(value: string): string {
  return value.replace(/[%_\\]/g, (match) => `\\${match}`);
}

function quotePostgrestFilterValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function postgrestIlikeOrFilter(columns: string[], raw: string): string {
  const quoted = quotePostgrestFilterValue(`%${escapeIlike(raw)}%`);
  return columns.map((column) => `${column}.ilike.${quoted}`).join(",");
}

async function findPublicClientRow(
  supabase: ReturnType<typeof createAdminClient>,
  query: string,
): Promise<ClientRow | null> {
  const trimmed = query.trim();
  const normalized = normalizeLookup(query);
  if (!trimmed || !normalized) {
    return null;
  }

  const exactNumber = await supabase
    .from("clients")
    .select(CLIENT_SELECT_COLUMNS)
    .eq("client_number", trimmed)
    .maybeSingle();

  if (exactNumber.error) {
    throw new Error(exactNumber.error.message || "Lookup failed");
  }

  if (exactNumber.data) {
    return exactNumber.data as ClientRow;
  }

  const caseInsensitive = await supabase
    .from("clients")
    .select(CLIENT_SELECT_COLUMNS)
    .ilike("client_number", escapeIlike(trimmed))
    .maybeSingle();

  if (caseInsensitive.error) {
    throw new Error(caseInsensitive.error.message || "Lookup failed");
  }

  return (caseInsensitive.data as ClientRow | null) ?? null;
}

async function buildPublicLookupResult(
  supabase: ReturnType<typeof createAdminClient>,
  clientRow: ClientRow,
): Promise<PublicLookupResult> {
  const month = getCurrentMonthKey();
  const [meterRows, submissionResult] = await Promise.all([
    queryMeterRows(supabase, async (columns) =>
      supabase.from("meters").select(columns).eq("client_id", clientRow.id).order("number"),
    ),
    supabase
      .from("readings_submissions")
      .select(SUBMISSION_SELECT_COLUMNS)
      .eq("client_id", clientRow.id)
      .eq("month", month)
      .maybeSingle(),
  ]);

  if (submissionResult.error) {
    throw new Error(submissionResult.error.message);
  }

  const clientMeters = meterRows.map(mapMeter);
  const client = {
    ...mapClientRow(
      clientRow,
      clientMeters.map((meter) => meter.id),
    ),
    name: "",
  };
  const submission = submissionResult.data
    ? mapSubmission(submissionResult.data as SubmissionRow)
    : null;
  const submittedReadings: Record<string, number> = {};
  const submittedPreviousReadings: Record<string, number> = {};

  for (const meter of clientMeters) {
    const reading = coerceReading(submission?.readings[meter.id]);
    if (reading === undefined) {
      continue;
    }

    submittedReadings[meter.id] = reading;
    const previous = coerceReading(submission?.previousReadings?.[meter.id]);
    if (previous !== undefined) {
      submittedPreviousReadings[meter.id] = previous;
    }
  }

  return {
    client,
    meters: clientMeters,
    hasSubmissionThisMonth:
      clientMeters.length > 0 &&
      clientMeters.every((meter) => submittedReadings[meter.id] !== undefined),
    submittedReadings,
    submittedPreviousReadings,
    submissionToken: createLookupSubmissionToken(client.id),
  };
}

export async function lookupPublicClientInDb(query: string): Promise<PublicLookupResult | null> {
  requireDb();
  const supabase = createAdminClient();

  const clientRow = await findPublicClientRow(supabase, query);
  if (!clientRow) {
    return null;
  }

  return buildPublicLookupResult(supabase, clientRow);
}

export async function lookupPublicClientByTokenInDb(token: string): Promise<PublicLookupResult | null> {
  requireDb();
  const trimmed = token.trim();
  if (!trimmed) {
    return null;
  }

  const supabase = createAdminClient();
  const clientResult = await supabase
    .from("clients")
    .select(CLIENT_SELECT_COLUMNS)
    .eq("public_token", trimmed)
    .maybeSingle();

  if (clientResult.error) {
    throw new Error(clientResult.error.message || "Lookup failed");
  }

  if (!clientResult.data) {
    return null;
  }

  return buildPublicLookupResult(supabase, clientResult.data as ClientRow);
}

export type PublicSubmissionValidation =
  | {
      ok: true;
      month: string;
      client: UtilityClient;
      meters: UtilityMeter[];
      readings: Record<string, number>;
    }
  | { ok: false; status: number; message: string };

export async function validatePublicSubmissionInDb(
  clientId: string,
  readings: Record<string, number>,
): Promise<PublicSubmissionValidation> {
  requireDb();
  const supabase = createAdminClient();
  const month = getCurrentMonthKey();

  const [clientResult, meterRows, submissionResult, publicSettings] = await Promise.all([
    supabase
      .from("clients")
      .select(CLIENT_SELECT_COLUMNS)
      .eq("id", clientId)
      .maybeSingle(),
    queryMeterRows(supabase, async (columns) =>
      supabase.from("meters").select(columns).eq("client_id", clientId),
    ),
    supabase
      .from("readings_submissions")
      .select(SUBMISSION_SELECT_COLUMNS)
      .eq("client_id", clientId)
      .eq("month", month)
      .maybeSingle(),
    loadPublicContactSettings(),
  ]);

  if (clientResult.error) {
    throw new Error(clientResult.error.message);
  }

  if (!clientResult.data) {
    return { ok: false, status: 404, message: "Klients nav atrasts." };
  }

  const readingWindow = getReadingWindowStatus(publicSettings.readingWindowDays);
  if (!readingWindow.open) {
    return { ok: false, status: 403, message: readingWindowClosedMessage(readingWindow) };
  }

  const meters = meterRows.map(mapMeter);
  if (meters.length === 0) {
    return { ok: false, status: 400, message: "Klientam nav piesaistītu skaitītāju." };
  }

  if (submissionResult.error) {
    throw new Error(submissionResult.error.message);
  }

  const existingSubmission = submissionResult.data
    ? mapSubmission(submissionResult.data as SubmissionRow)
    : null;
  const existingReadings = existingSubmission?.readings ?? {};
  const meterById = new Map(meters.map((meter) => [meter.id, meter]));
  const pendingMeters = meters.filter((meter) => coerceReading(existingReadings[meter.id]) === undefined);

  if (meters.length > 0 && pendingMeters.length === 0) {
    return { ok: false, status: 409, message: "Rādījumi šim mēnesim jau ir iesniegti." };
  }

  const acceptedReadings: Record<string, number> = {};
  for (const [meterId, current] of Object.entries(readings)) {
    const meter = meterById.get(meterId);
    if (!meter) {
      return { ok: false, status: 400, message: "Norādīts skaitītājs, kas nepieder klientam." };
    }

    const resolved = resolveImpliedThousandthsReading(current, meter.previousReading);
    const alreadySubmitted = coerceReading(existingReadings[meterId]);
    if (alreadySubmitted !== undefined) {
      if (alreadySubmitted !== roundReading(resolved)) {
        return {
          ok: false,
          status: 409,
          message: `Skaitītāja ${meter.number} rādījums jau ir iesniegts un to nevar labot.`,
        };
      }
      continue;
    }

    if (resolved < meter.previousReading) {
      return {
        ok: false,
        status: 400,
        message: `Skaitītājam ${meter.number} rādījums nevar būt mazāks par iepriekšējo periodu.`,
      };
    }

    acceptedReadings[meterId] = roundReading(resolved);
  }

  if (Object.keys(acceptedReadings).length === 0) {
    return {
      ok: false,
      status: 400,
      message: "Ievadiet rādījumu vismaz vienam skaitītājam, kurš vēl nav iesniegts.",
    };
  }

  return {
    ok: true,
    month,
    client: mapClientRow(
      clientResult.data as ClientRow,
      meters.map((meter) => meter.id),
    ),
    meters,
    readings: acceptedReadings,
  };
}

export async function loadUtilityAdminState(submissionsMonth = getCurrentMonthKey()): Promise<UtilityState> {
  requireDb();
  const supabase = createAdminClient();
  const [settingsRow, clientRows, meters, submissionRows, appSettings] = await Promise.all([
    queryContactSettingsRow(supabase, { includeAdminFields: true }),
    loadClientRows(supabase),
    loadMappedMeters(supabase),
    loadSubmissionRows(supabase, submissionsMonth),
    getAppSettings(),
  ]);

  return {
    clients: attachMeterIds(clientRows, meters),
    meters,
    submissions: enrichSubmissionsWithBaselines(submissionRows.map(mapSubmission), meters),
    settings: mapAdminSettings(settingsRow),
    appName: appSettings.appName,
    logoVersion: appSettings.hasLogo ? appSettings.logoVersion : "",
    logoHeightPx: appSettings.logoHeightPx,
    publicSiteUrl: appSettings.publicSiteUrl,
  };
}

function buildContactSettingsUpdatePayload(
  settings: ContactSettingsUpdate,
): Record<string, string | number | boolean | null> {
  const payload: Record<string, string | number | boolean | null> = {};

  if (settings.email !== undefined) {
    payload.email = settings.email;
  }

  if (settings.smsNumber !== undefined) {
    payload.sms_number = settings.smsNumber;
  }

  if (settings.whatsappNumber !== undefined) {
    payload.whatsapp_number = settings.whatsappNumber;
  }

  if (settings.phoneNumber !== undefined) {
    payload.phone_number = settings.phoneNumber;
  }

  if (settings.imapHost !== undefined) {
    payload.imap_host = settings.imapHost.trim();
  }

  if (settings.emailPassword?.trim()) {
    payload.email_password = settings.emailPassword.trim();
  }

  if (settings.readingSubmissionTemplate !== undefined) {
    if (readingSubmissionTemplateColumnAvailable === false) {
      if (hasCustomReadingSubmissionTemplate(settings.readingSubmissionTemplate)) {
        throw new Error(
          "FAQ rādījumu teksta lauks vēl nav aktivizēts datubāzē. Palaidiet migrāciju 015_contact_settings_reading_submission_template.sql un mēģiniet vēlreiz.",
        );
      }
    } else {
      payload.reading_submission_template = settings.readingSubmissionTemplate;
    }
  }

  if (settings.readingWindowDays !== undefined) {
    if (readingWindowDaysColumnAvailable === false) {
      if (normalizeReadingWindowDays(settings.readingWindowDays) > 0) {
        throw new Error(
          "Rādījumu perioda lauks vēl nav aktivizēts datubāzē. Palaidiet migrāciju 021_reading_window_days.sql un mēģiniet vēlreiz.",
        );
      }
    } else {
      payload.reading_window_days = normalizeReadingWindowDays(settings.readingWindowDays);
    }
  }

  if (settings.highConsumptionAlertM3 !== undefined) {
    if (highConsumptionAlertColumnAvailable === false) {
      if (normalizeHighConsumptionAlertM3(settings.highConsumptionAlertM3) > 0) {
        throw new Error(
          "Patēriņa brīdinājuma lauks vēl nav aktivizēts datubāzē. Palaidiet migrāciju 039_lower_reading_emails.sql un mēģiniet vēlreiz.",
        );
      }
    } else {
      payload.high_consumption_alert_m3 = normalizeHighConsumptionAlertM3(
        settings.highConsumptionAlertM3,
      );
    }
  }

  if (highConsumptionAlertColumnAvailable !== false) {
    if (settings.highConsumptionAlertBusinessM3 !== undefined) {
      payload.high_consumption_alert_business_m3 = normalizeHighConsumptionAlertM3(
        settings.highConsumptionAlertBusinessM3,
      );
    }

    if (settings.consumptionEmailPrivateEnabled !== undefined) {
      payload.consumption_email_private_enabled = settings.consumptionEmailPrivateEnabled;
    }

    if (settings.consumptionEmailBusinessEnabled !== undefined) {
      payload.consumption_email_business_enabled = settings.consumptionEmailBusinessEnabled;
    }

    if (settings.consumptionEmailLowerEnabled !== undefined) {
      payload.consumption_email_lower_enabled = settings.consumptionEmailLowerEnabled;
    }

    if (settings.consumptionEmailBatchSize !== undefined) {
      payload.consumption_email_batch_size = normalizeConsumptionEmailBatchSize(
        settings.consumptionEmailBatchSize,
      );
    }

    if (settings.consumptionEmailIntervalMinutes !== undefined) {
      payload.consumption_email_interval_minutes = normalizeConsumptionEmailIntervalMinutes(
        settings.consumptionEmailIntervalMinutes,
      );
    }
  }

  const updatesWhatsapp =
    settings.whatsappMode !== undefined ||
    settings.whatsappMessageTemplate !== undefined ||
    settings.whatsappPhoneNumberId !== undefined ||
    settings.whatsappNotifyNumber !== undefined ||
    settings.whatsappTemplateName !== undefined ||
    settings.whatsappTemplateLanguage !== undefined ||
    Boolean(settings.whatsappAccessToken?.trim());

  if (updatesWhatsapp) {
    if (whatsappColumnsAvailable === false) {
      if (settings.whatsappMode && settings.whatsappMode !== "off") {
        throw new Error(
          "WhatsApp iestatījumi vēl nav aktivizēti datubāzē. Palaidiet migrāciju 018_contact_settings_whatsapp_business.sql un mēģiniet vēlreiz.",
        );
      }
    } else {
      if (settings.whatsappMode !== undefined) {
        payload.whatsapp_mode = settings.whatsappMode;
      }

      if (settings.whatsappMessageTemplate !== undefined) {
        payload.whatsapp_message_template = settings.whatsappMessageTemplate;
      }

      if (settings.whatsappPhoneNumberId !== undefined) {
        payload.whatsapp_phone_number_id = settings.whatsappPhoneNumberId.trim();
      }

      if (settings.whatsappNotifyNumber !== undefined) {
        payload.whatsapp_notify_number = settings.whatsappNotifyNumber.trim();
      }

      if (settings.whatsappTemplateName !== undefined) {
        payload.whatsapp_template_name = settings.whatsappTemplateName.trim();
      }

      if (settings.whatsappTemplateLanguage !== undefined) {
        payload.whatsapp_template_language = settings.whatsappTemplateLanguage.trim();
      }

      if (settings.whatsappAccessToken?.trim()) {
        payload.whatsapp_access_token = settings.whatsappAccessToken.trim();
      }
    }
  }

  const updatesReadingReminder =
    settings.readingReminderEnabled !== undefined ||
    settings.readingReminderBatchSize !== undefined ||
    settings.readingReminderIntervalMinutes !== undefined;

  if (updatesReadingReminder) {
    if (readingReminderColumnsAvailable === false) {
      throw new Error(
        "Rādījumu atgādinājumi vēl nav datubāzē. Palaidiet migrāciju 024_reading_reminder_emails.sql un mēģiniet vēlreiz.",
      );
    }

    if (settings.readingReminderEnabled !== undefined) {
      payload.reading_reminder_enabled = settings.readingReminderEnabled;
    }

    if (settings.readingReminderBatchSize !== undefined) {
      payload.reading_reminder_batch_size = normalizeReminderBatchSize(settings.readingReminderBatchSize);
    }

    if (settings.readingReminderIntervalMinutes !== undefined) {
      payload.reading_reminder_interval_minutes = normalizeReminderIntervalMinutes(
        settings.readingReminderIntervalMinutes,
      );
    }
  }

  const updatesReadingsReport =
    settings.readingsReportEmail !== undefined ||
    settings.readingsReportSendDay !== undefined ||
    settings.readingsReportSendTime !== undefined;

  if (updatesReadingsReport) {
    if (readingsReportColumnsAvailable === false) {
      throw new Error(
        "Atskaites nosūtīšana vēl nav datubāzē. Palaidiet migrācijas 034_readings_report_email.sql un 035_readings_report_send_day.sql un mēģiniet vēlreiz.",
      );
    }

    if (settings.readingsReportEmail !== undefined) {
      payload.readings_report_email = settings.readingsReportEmail.trim();
    }

    if (settings.readingsReportSendDay !== undefined) {
      payload.readings_report_send_day = normalizeReportDay(settings.readingsReportSendDay);
    }

    if (settings.readingsReportSendTime !== undefined) {
      payload.readings_report_send_time = settings.readingsReportSendTime.trim() || null;
    }

    if (
      settings.readingsReportSendDay !== undefined ||
      settings.readingsReportSendTime !== undefined
    ) {
      payload.readings_report_sent_schedule = "";
    }
  }

  if (Object.keys(payload).length === 0) {
    throw new Error("Nav ko saglabāt.");
  }

  return payload;
}

/**
 * Liela patēriņa e-pasts iet par aktuālā mēneša rādījumiem, kas sasniedz robežu.
 * Mazāka rādījuma e-pasts iet tikai par rādījumiem, kas iesniegti pēc slēdža ieslēgšanas.
 * Patēriņa slēdzis bez robežas nevar būt ieslēgts. Mazākiem rādījumiem robežas nav.
 */
async function applyConsumptionEmailStart(
  payload: Record<string, string | number | boolean | null>,
): Promise<void> {
  const kinds = [
    ["private", "Private", "high_consumption_alert_m3", "highConsumptionAlertM3"],
    ["business", "Business", "high_consumption_alert_business_m3", "highConsumptionAlertBusinessM3"],
    ["lower", "Lower", null, null],
  ] as const;
  if (
    !kinds.some(
      ([kind, , column]) =>
        payload[`consumption_email_${kind}_enabled`] !== undefined ||
        (column !== null && payload[column] !== undefined),
    )
  ) {
    return;
  }

  const current = await loadAdminSettings();
  for (const [kind, field, column, limitField] of kinds) {
    const wasEnabled = current[`consumptionEmail${field}Enabled`];
    const hasLimit = column === null || Number(payload[column] ?? current[limitField]) > 0;
    const enabled = (payload[`consumption_email_${kind}_enabled`] ?? wasEnabled) === true && hasLimit;
    if (enabled === wasEnabled) {
      delete payload[`consumption_email_${kind}_enabled`];
      continue;
    }

    payload[`consumption_email_${kind}_enabled`] = enabled;
    payload[`consumption_email_${kind}_since`] = enabled ? new Date().toISOString() : null;
  }
}

export async function updateContactSettings(
  settings: ContactSettingsUpdate,
): Promise<AdminContactSettings> {
  const supabase = createAdminClient();

  for (let attempt = 0; attempt < CONTACT_SETTINGS_ATTEMPTS; attempt += 1) {
    const payload = buildContactSettingsUpdatePayload(settings);
    if (
      payload.readings_report_sent_schedule === "" &&
      (settings.readingsReportSendDay !== undefined ||
        settings.readingsReportSendTime !== undefined)
    ) {
      const current = await loadAdminSettings();
      const nextDay =
        settings.readingsReportSendDay !== undefined
          ? normalizeReportDay(settings.readingsReportSendDay)
          : current.readingsReportSendDay;
      const nextTime =
        settings.readingsReportSendTime !== undefined
          ? normalizeReportTime(settings.readingsReportSendTime)
          : current.readingsReportSendTime;
      if (
        nextDay === current.readingsReportSendDay &&
        nextTime === current.readingsReportSendTime
      ) {
        delete payload.readings_report_sent_schedule;
      }
    }

    await applyConsumptionEmailStart(payload);

    const update = await supabase
      .from("contact_settings")
      .update(payload)
      .eq("id", 1)
      .select(buildContactSettingsColumns(true))
      .single();

    if (!update.error && update.data) {
      markOptionalContactSettingsColumnsAvailable();
      if (
        settings.highConsumptionAlertM3 !== undefined ||
        settings.highConsumptionAlertBusinessM3 !== undefined ||
        settings.consumptionEmailPrivateEnabled !== undefined ||
        settings.consumptionEmailBusinessEnabled !== undefined ||
        settings.consumptionEmailLowerEnabled !== undefined
      ) {
        await markConsumptionEmailDirty();
      }
      return mapAdminSettings(update.data as unknown as ContactSettingsRow);
    }

    if (!markMissingOptionalContactSettingsColumn(update.error?.message)) {
      throw new Error(update.error?.message || "Failed to update settings");
    }
  }

  throw new Error("Neizdevās saglabāt kontaktu iestatījumus.");
}

export async function submitReadingsInDb(
  clientId: string,
  month: string,
  readings: Record<string, number>,
  previousReadings: Record<string, number>,
  source: ReadingSource = "web",
): Promise<void> {
  const supabase = createAdminClient();
  const submittedAt = new Date().toISOString();

  const { data: existing, error: existingError } = await supabase
    .from("readings_submissions")
    .select("id, readings, submitted_at, sources")
    .eq("client_id", clientId)
    .eq("month", month)
    .maybeSingle();

  if (existingError) {
    throw new Error(existingError.message);
  }

  const storedPreviousReadings = previousReadingsForSubmitted(readings, previousReadings);
  const appliedReadings: Record<string, number> = {};

  if (existing) {
    const stored = readStoredSubmissionValues(existing.readings as SubmissionRow["readings"]);
    const mergedValues = { ...stored.values };
    const mergedPrevious = { ...stored.previous };

    for (const [meterId, reading] of Object.entries(readings)) {
      const current = coerceReading(stored.values[meterId]);
      const previous = previousReadings[meterId];
      const rounded = roundReading(
        previous === undefined ? reading : resolveImpliedThousandthsReading(reading, previous),
      );
      if (current !== undefined) {
        if (current !== rounded) {
          throw new Error("Iesniegtais rādījums jau ir saglabāts un to nevar labot.");
        }
        continue;
      }

      mergedValues[meterId] = rounded;
      appliedReadings[meterId] = rounded;
      if (mergedPrevious[meterId] === undefined && previousReadings[meterId] !== undefined) {
        mergedPrevious[meterId] = previousReadings[meterId];
      }
    }

    if (Object.keys(appliedReadings).length === 0) {
      throw new Error("Rādījumi šim mēnesim jau ir iesniegti.");
    }

    const { error: updateError } = await supabase
      .from("readings_submissions")
      .update({
        readings: {
          values: mergedValues,
          previous: mergedPrevious,
        },
        sources: sourcesForReadings(
          appliedReadings,
          source,
          parseReadingSources(existing.sources),
        ),
        submitted_at: submittedAt,
      })
      .eq("id", existing.id);

    if (updateError) {
      throw new Error(updateError.message);
    }
  } else {
    for (const [meterId, reading] of Object.entries(readings)) {
      const previous = previousReadings[meterId];
      appliedReadings[meterId] = roundReading(
        previous === undefined ? reading : resolveImpliedThousandthsReading(reading, previous),
      );
    }

    const { error: insertError } = await supabase.from("readings_submissions").insert({
      client_id: clientId,
      month,
      submitted_at: submittedAt,
      readings: {
        values: appliedReadings,
        previous: storedPreviousReadings,
      },
      sources: sourcesForReadings(appliedReadings, source),
    });

    if (insertError) {
      const duplicate = insertError.code === "23505";
      throw new Error(
        duplicate
          ? "Daļa rādījumu jau ir iesniegta. Atveriet formu vēlreiz un iesniedziet tikai atlikušos skaitītājus."
          : insertError.message,
      );
    }
  }

  const rollbackPrevious = previousReadingsForSubmitted(appliedReadings, previousReadings);

  try {
    await updateMeterPreviousReadings(supabase, clientId, appliedReadings);
    await invalidateAdminSubmissionBoardCache(month);
  } catch (error) {
    await invalidateAdminSubmissionBoardCache(month);
    try {
      if (existing) {
        const { error: restoreError } = await supabase
          .from("readings_submissions")
          .update({
            readings: existing.readings,
            sources: existing.sources ?? {},
            submitted_at: existing.submitted_at,
          })
          .eq("id", existing.id);
        if (restoreError) {
          throw new Error(restoreError.message);
        }
        await restoreMeterPreviousReadings(supabase, clientId, rollbackPrevious);
      } else {
        await rollbackSubmittedReadings(supabase, clientId, month, rollbackPrevious);
      }
    } catch (rollbackError) {
      console.error("Failed to roll back readings after meter update failure:", rollbackError);
    }
    throw error;
  }
}

export async function correctAdminReadingsInDb(
  clientId: string,
  readings: Record<string, number>,
): Promise<{ month: string; changedMeterIds: string[] }> {
  requireDb();
  const supabase = createAdminClient();
  const month = getCurrentMonthKey();

  const [clientResult, meterRows, submissionResult] = await Promise.all([
    supabase.from("clients").select("id").eq("id", clientId).maybeSingle(),
    queryMeterRows(supabase, async (columns) =>
      supabase.from("meters").select(columns).eq("client_id", clientId),
    ),
    supabase
      .from("readings_submissions")
      .select("id, readings, submitted_at, sources")
      .eq("client_id", clientId)
      .eq("month", month)
      .maybeSingle(),
  ]);

  if (clientResult.error) {
    throw new Error(clientResult.error.message);
  }
  if (!clientResult.data) {
    throw new Error("Klients nav atrasts.");
  }
  if (submissionResult.error) {
    throw new Error(submissionResult.error.message);
  }

  const meters = meterRows.map(mapMeter);
  if (meters.length === 0) {
    throw new Error("Klientam nav piesaistītu skaitītāju.");
  }

  const meterById = new Map(meters.map((meter) => [meter.id, meter]));
  const existing = submissionResult.data;
  const stored = existing
    ? readStoredSubmissionValues(existing.readings as SubmissionRow["readings"])
    : { values: {}, previous: {} };
  const changedReadings: Record<string, number> = {};
  const nextValues = { ...stored.values };
  const nextPrevious = { ...stored.previous };
  const newMeterIds: string[] = [];

  for (const [meterId, current] of Object.entries(readings)) {
    const meter = meterById.get(meterId);
    if (!meter) {
      throw new Error("Norādīts skaitītājs, kas nepieder klientam.");
    }

    const alreadySubmitted = coerceReading(stored.values[meterId]);
    const previous =
      alreadySubmitted !== undefined
        ? (coerceReading(stored.previous[meterId]) ?? meter.baselineReading)
        : meter.previousReading;
    const rounded = roundReading(resolveImpliedThousandthsReading(current, previous));
    if (alreadySubmitted !== undefined && alreadySubmitted === rounded) {
      continue;
    }

    changedReadings[meterId] = rounded;
    nextValues[meterId] = rounded;
    if (nextPrevious[meterId] === undefined) {
      nextPrevious[meterId] = previous;
    }
    if (alreadySubmitted === undefined) {
      newMeterIds.push(meterId);
    }
  }

  if (Object.keys(changedReadings).length === 0) {
    throw new Error("Nav izmaiņu, ko saglabāt.");
  }

  const nextSources = sourcesForReadings(
    Object.fromEntries(newMeterIds.map((meterId) => [meterId, changedReadings[meterId]])),
    "web",
    parseReadingSources(existing?.sources),
  );
  const readingsPayload = { values: nextValues, previous: nextPrevious };

  if (existing) {
    const { error: updateError } = await supabase
      .from("readings_submissions")
      .update({
        readings: readingsPayload,
        sources: nextSources,
        submitted_at: newMeterIds.length > 0 ? new Date().toISOString() : existing.submitted_at,
      })
      .eq("id", existing.id);

    if (updateError) {
      throw new Error(updateError.message);
    }
  } else {
    const { error: insertError } = await supabase.from("readings_submissions").insert({
      client_id: clientId,
      month,
      submitted_at: new Date().toISOString(),
      readings: readingsPayload,
      sources: sourcesForReadings(changedReadings, "web"),
    });

    if (insertError) {
      throw new Error(insertError.message);
    }
  }

  const rollbackPrevious: Record<string, number> = {};
  for (const meterId of Object.keys(changedReadings)) {
    const previousValue = coerceReading(stored.values[meterId]);
    rollbackPrevious[meterId] =
      previousValue ?? meterById.get(meterId)?.previousReading ?? changedReadings[meterId];
  }

  try {
    await updateMeterPreviousReadings(supabase, clientId, changedReadings);
    await invalidateAdminSubmissionBoardCache(month);
  } catch (error) {
    await invalidateAdminSubmissionBoardCache(month);
    try {
      if (existing) {
        const { error: restoreError } = await supabase
          .from("readings_submissions")
          .update({
            readings: existing.readings,
            sources: existing.sources ?? {},
            submitted_at: existing.submitted_at,
          })
          .eq("id", existing.id);
        if (restoreError) {
          throw new Error(restoreError.message);
        }
        await restoreMeterPreviousReadings(supabase, clientId, rollbackPrevious);
      } else {
        await rollbackSubmittedReadings(supabase, clientId, month, rollbackPrevious);
      }
    } catch (rollbackError) {
      console.error("Failed to roll back admin reading correction:", rollbackError);
    }
    throw error;
  }

  return { month, changedMeterIds: Object.keys(changedReadings) };
}

export async function upsertEmailReadingsInDb(
  clientId: string,
  month: string,
  readings: Record<string, number>,
  previousReadings: Record<string, number>,
  source: ReadingSource = "email",
): Promise<"created" | "merged"> {
  const supabase = createAdminClient();
  const submittedAt = new Date().toISOString();

  const { data: existing, error: existingError } = await supabase
    .from("readings_submissions")
    .select("id, readings, sources")
    .eq("client_id", clientId)
    .eq("month", month)
    .maybeSingle();

  if (existingError) {
    throw new Error(existingError.message);
  }

  if (existing) {
    const raw =
      typeof existing.readings === "string"
        ? (JSON.parse(existing.readings) as StoredSubmissionReadings)
        : existing.readings;
    const currentValues = isWrappedSubmissionReadings(raw) ? raw.values : (raw as Record<string, number>);
    const currentPrevious = isWrappedSubmissionReadings(raw) ? raw.previous : {};

    const mergedValues = { ...currentValues, ...readings };
    const mergedPrevious = { ...currentPrevious, ...previousReadings };

    const { error: updateError } = await supabase
      .from("readings_submissions")
      .update({
        readings: {
          values: mergedValues,
          previous: mergedPrevious,
        },
        sources: sourcesForReadings(readings, source, parseReadingSources(existing.sources)),
        submitted_at: submittedAt,
      })
      .eq("id", existing.id);

    if (updateError) {
      throw new Error(updateError.message);
    }
  } else {
    const { error: insertError } = await supabase.from("readings_submissions").insert({
      client_id: clientId,
      month,
      submitted_at: submittedAt,
      readings: {
        values: readings,
        previous: previousReadings,
      },
      sources: sourcesForReadings(readings, source),
    });

    if (insertError) {
      throw new Error(insertError.message);
    }
  }

  for (const [meterId, reading] of Object.entries(readings)) {
    const { error: meterError } = await supabase
      .from("meters")
      .update({ previous_reading: roundReading(reading) })
      .eq("id", meterId)
      .eq("client_id", clientId);

    if (meterError) {
      throw new Error(meterError.message);
    }
  }

  await invalidateAdminSubmissionBoardCache(month);
  return existing ? "merged" : "created";
}

export async function upsertClient(client: UtilityClient): Promise<UtilityClient> {
  const supabase = createAdminClient();
  const payload = {
    id: client.id,
    client_number: client.clientNumber.trim(),
    name: client.name.trim(),
    address: client.address.trim(),
    email: client.email.trim(),
    phone: client.phone.trim(),
    phone_extra: client.phoneExtra.trim(),
    extra_code: client.extraCode.trim(),
  };

  const { data, error } = await supabase
    .from("clients")
    .upsert(payload)
    .select(CLIENT_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to save client");
  }

  return mapClientRow(data as ClientRow, client.meterIds);
}

export async function deleteClientById(clientId: string): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("clients").delete().eq("id", clientId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function upsertMeter(meter: UtilityMeter): Promise<UtilityMeter> {
  const supabase = createAdminClient();
  const validUntil = toDbDate(meter.validUntil || meter.verificationDate);
  const basePayload = {
    id: meter.id,
    number: meter.number.trim(),
    type: meter.type,
    type_code: meter.typeCode.trim(),
    verification_date: toDbDate(meter.verificationDate) ?? validUntil,
    valid_until: validUntil,
    client_id: meter.clientId || null,
    location: meter.location.trim(),
    address: meter.address.trim(),
    previous_reading: roundReading(meter.previousReading),
    reading_registered_on: toDbDate(meter.readingRegisteredOn),
    reading_period_end: toDbDate(meter.readingPeriodEnd),
    reading_record_number: meter.readingRecordNumber.trim(),
  };

  if (meterBaselineColumnAvailable !== false) {
    const withBaseline = await supabase
      .from("meters")
      .upsert({ ...basePayload, baseline_reading: roundReading(meter.baselineReading) })
      .select(METER_COLUMNS_WITH_BASELINE)
      .single();

    if (!withBaseline.error && withBaseline.data) {
      meterBaselineColumnAvailable = true;
      return mapMeter(withBaseline.data as unknown as MeterRow);
    }

    if (
      withBaseline.error &&
      !isMissingBaselineColumnError(withBaseline.error.message)
    ) {
      throw new Error(withBaseline.error.message || "Failed to save meter");
    }

    meterBaselineColumnAvailable = false;
  }

  const { data, error } = await supabase
    .from("meters")
    .upsert(basePayload)
    .select(METER_COLUMNS_BASE)
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to save meter");
  }

  return mapMeter(data as MeterRow);
}

export async function deleteMeterById(meterId: string): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("meters").delete().eq("id", meterId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function syncClientMetersInDb(
  clientId: string,
  meterIds: string[],
): Promise<void> {
  const supabase = createAdminClient();
  const uniqueMeterIds = [...new Set(meterIds)];

  const { data: currentMeters, error: listError } = await supabase
    .from("meters")
    .select("id")
    .eq("client_id", clientId);

  if (listError) {
    throw new Error(listError.message);
  }

  const currentIds = (currentMeters ?? []).map((row) => row.id);
  const detachIds = currentIds.filter((id) => !uniqueMeterIds.includes(id));

  if (detachIds.length > 0) {
    const { error: detachError } = await supabase
      .from("meters")
      .update({ client_id: null })
      .in("id", detachIds);

    if (detachError) {
      throw new Error(detachError.message);
    }
  }

  if (uniqueMeterIds.length > 0) {
    const { error: attachError } = await supabase
      .from("meters")
      .update({ client_id: clientId })
      .in("id", uniqueMeterIds);

    if (attachError) {
      throw new Error(attachError.message);
    }
  }
}

export async function attachMeterToClientInDb(
  meterId: string,
  clientId: string | null,
): Promise<void> {
  const supabase = createAdminClient();

  const { error: updateError } = await supabase
    .from("meters")
    .update({ client_id: clientId })
    .eq("id", meterId);

  if (updateError) {
    throw new Error(updateError.message);
  }
}
