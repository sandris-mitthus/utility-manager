import type { ReadingSource } from "@/app/lib/utility/reading-source";

export type MeterType = "hot_water" | "cold_water" | "sewage" | "heating";

export type UtilityMeter = {
  id: string;
  number: string;
  type: MeterType;
  /** Eksporta tips, piemēram AU01 vai KU01. */
  typeCode: string;
  verificationDate: string;
  /** Derīguma termiņš (YYYY-MM-DD) vai tukša virkne. */
  validUntil: string;
  clientId: string;
  location: string;
  /** Objekta adrese, ja klientam ir vairākas adreses. */
  address: string;
  previousReading: number;
  baselineReading: number;
  readingRegisteredOn: string;
  readingPeriodEnd: string;
  readingRecordNumber: string;
};

export type UtilityClient = {
  id: string;
  clientNumber: string;
  name: string;
  address: string;
  email: string;
  /** Optional WhatsApp / phone for inbound sender verification. Empty = skip phone check. */
  phone: string;
  phoneExtra: string;
  /** CUVc 146. lauks. */
  extraCode: string;
  meterIds: string[];
  publicToken: string;
};

export type UtilitySubmission = {
  clientId: string;
  month: string;
  submittedAt: string;
  readings: Record<string, number>;
  previousReadings?: Record<string, number>;
  sources?: Record<string, ReadingSource>;
};

/** `off` — kanāls izslēgts, `link` — wa.me saite, `api` — WhatsApp Business Cloud API. */
export type WhatsappMode = "off" | "link" | "api";

export type PublicContactSettings = {
  email: string;
  smsNumber: string;
  whatsappNumber: string;
  phoneNumber: string;
  readingSubmissionTemplate: string;
  /** 0 = visu mēnesi. Citādi tikai pēdējās tik dienas. */
  readingWindowDays: number;
  whatsappMode: WhatsappMode;
  whatsappMessageTemplate: string;
};

export type AdminContactSettings = PublicContactSettings & {
  imapHost: string;
  emailPasswordConfigured: boolean;
  emailInboxConfigured: boolean;
  whatsappPhoneNumberId: string;
  whatsappNotifyNumber: string;
  whatsappTemplateName: string;
  whatsappTemplateLanguage: string;
  whatsappAccessTokenConfigured: boolean;
  whatsappApiConfigured: boolean;
  readingReminderEnabled: boolean;
  readingReminderBatchSize: number;
  readingReminderIntervalMinutes: number;
  readingReminderLastRunAt: string | null;
  readingReminderLastError: string;
  readingsReportEmail: string;
  readingsReportSendDay: number | null;
  readingsReportSendTime: string;
  readingsReportLastSentAt: string | null;
  readingsReportLastSentMonth: string;
  readingsReportLastError: string;
  /** Privātpersonām. 0 = neatzīmēt. Citādi sarkanīgs fons, ja patēriņš ir vienāds vai lielāks. */
  highConsumptionAlertM3: number;
  /** Tas pats juridiskām personām (SIA). */
  highConsumptionAlertBusinessM3: number;
  consumptionEmailPrivateEnabled: boolean;
  consumptionEmailPrivateSince: string | null;
  consumptionEmailBusinessEnabled: boolean;
  consumptionEmailBusinessSince: string | null;
  /** E-pasts arī tad, ja rādījums ir mazāks par iepriekšējo. Attiecas uz visiem klientiem. */
  consumptionEmailLowerEnabled: boolean;
  consumptionEmailLowerSince: string | null;
  consumptionEmailLastRunAt: string | null;
  consumptionEmailLastError: string;
  consumptionEmailBatchSize: number;
  consumptionEmailIntervalMinutes: number;
};

export type ContactSettingsUpdate = Partial<PublicContactSettings> & {
  imapHost?: string;
  emailPassword?: string;
  whatsappPhoneNumberId?: string;
  whatsappNotifyNumber?: string;
  whatsappTemplateName?: string;
  whatsappTemplateLanguage?: string;
  whatsappAccessToken?: string;
  readingReminderEnabled?: boolean;
  readingReminderBatchSize?: number;
  readingReminderIntervalMinutes?: number;
  readingsReportEmail?: string;
  readingsReportSendDay?: number | null;
  readingsReportSendTime?: string;
  highConsumptionAlertM3?: number;
  highConsumptionAlertBusinessM3?: number;
  consumptionEmailPrivateEnabled?: boolean;
  consumptionEmailBusinessEnabled?: boolean;
  consumptionEmailLowerEnabled?: boolean;
  consumptionEmailBatchSize?: number;
  consumptionEmailIntervalMinutes?: number;
  appName?: string;
  publicSiteUrl?: string;
};

export type ParsedEmailReading = {
  label?: string;
  meterNumber?: string;
  previousValue?: number;
  currentValue: number;
};

export type ParsedMeterEmail = {
  clientNumber?: string;
  addressHint?: string;
  readings: ParsedEmailReading[];
  warnings: string[];
  confidence: "high" | "medium" | "low";
  /** Parsētāja versija — vecie ieraksti tiek pārparsēti, ja mazāka par pašreizējo. */
  parseVersion?: number;
};

export type EmailInboxMessage = {
  id: string;
  imapUid: number;
  messageId: string | null;
  fromAddress: string;
  subject: string;
  bodyText: string;
  receivedAt: string | null;
  parsed: ParsedMeterEmail;
  parseStatus: "pending" | "parsed" | "partial" | "failed";
  fetchedAt: string;
  submissionImportedAt: string | null;
  submissionMonth: string | null;
  submissionClientId: string | null;
  submissionImportError: string;
  forwardedAt: string | null;
  forwardedTo: string;
  forwardAttempts: number;
  forwardError: string;
};

export type EmailFetchState = {
  lastImapUid: number;
  lastFetchAt: string | null;
  lastFetchStatus: string;
  lastError: string;
};

export type EmailFetchSummary = {
  fetchedCount: number;
  newCount: number;
  parseStatusCounts: Record<string, number>;
};

export type WhatsappInboxMessage = {
  id: string;
  waMessageId: string;
  fromWaId: string;
  fromProfileName: string;
  bodyText: string;
  receivedAt: string | null;
  parsed: ParsedMeterEmail;
  parseStatus: "pending" | "parsed" | "partial" | "failed";
  fetchedAt: string;
  submissionImportedAt: string | null;
  submissionMonth: string | null;
  submissionClientId: string | null;
  submissionImportError: string;
};

export type UtilityState = {
  clients: UtilityClient[];
  meters: UtilityMeter[];
  submissions: UtilitySubmission[];
  settings: AdminContactSettings;
  appName: string;
  logoVersion: string;
  logoHeightPx: number;
  publicSiteUrl: string;
};

export type FaqRecord = {
  id: string;
  question: string;
  answer: string;
  sortOrder: number;
  hidden: boolean;
  showCopy: boolean;
};

export type PublicPageSettings = {
  settings: PublicContactSettings;
  faqs?: FaqRecord[] | null;
};

export type PublicLookupResult = {
  client: UtilityClient;
  meters: UtilityMeter[];
  /** True only when every current meter already has a reading this month. */
  hasSubmissionThisMonth: boolean;
  /** Readings already stored this month. The public form locks these meters. */
  submittedReadings: Record<string, number>;
  /** Baseline saved with those readings, before the meter was updated. */
  submittedPreviousReadings: Record<string, number>;
  submissionToken: string;
};
