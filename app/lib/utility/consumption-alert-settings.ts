export const CONSUMPTION_EMAIL_DEFAULT_BATCH_SIZE = 20;
export const CONSUMPTION_EMAIL_DEFAULT_INTERVAL_MINUTES = 5;
export const CONSUMPTION_EMAIL_MAX_BATCH_SIZE = 30;
export const CONSUMPTION_EMAIL_MAX_INTERVAL_MINUTES = 24 * 60;

export function normalizeConsumptionEmailBatchSize(value: number): number {
  if (!Number.isFinite(value)) {
    return CONSUMPTION_EMAIL_DEFAULT_BATCH_SIZE;
  }

  return Math.min(CONSUMPTION_EMAIL_MAX_BATCH_SIZE, Math.max(1, Math.trunc(value)));
}

export function normalizeConsumptionEmailIntervalMinutes(value: number): number {
  if (!Number.isFinite(value)) {
    return CONSUMPTION_EMAIL_DEFAULT_INTERVAL_MINUTES;
  }

  return Math.min(CONSUMPTION_EMAIL_MAX_INTERVAL_MINUTES, Math.max(1, Math.trunc(value)));
}
