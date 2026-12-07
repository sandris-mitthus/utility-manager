export const READING_REMINDER_DEFAULT_BATCH_SIZE = 10;
export const READING_REMINDER_DEFAULT_INTERVAL_MINUTES = 1;
export const READING_REMINDER_MAX_BATCH_SIZE = 30;
export const READING_REMINDER_MAX_INTERVAL_MINUTES = 24 * 60;
export const READING_REMINDER_MAX_ATTEMPTS = 3;
/** Atstāj rezervi zem Resend 10 pieprasījumiem sekundē. */
export const READING_REMINDER_SEND_GAP_MS = 200;

export function normalizeReminderBatchSize(value: number): number {
  if (!Number.isFinite(value)) {
    return READING_REMINDER_DEFAULT_BATCH_SIZE;
  }

  return Math.min(READING_REMINDER_MAX_BATCH_SIZE, Math.max(1, Math.trunc(value)));
}

export function normalizeReminderIntervalMinutes(value: number): number {
  if (!Number.isFinite(value)) {
    return READING_REMINDER_DEFAULT_INTERVAL_MINUTES;
  }

  return Math.min(READING_REMINDER_MAX_INTERVAL_MINUTES, Math.max(1, Math.trunc(value)));
}
