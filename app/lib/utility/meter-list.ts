import type { UtilityClient, UtilityMeter } from "@/app/lib/utility/types";

export const ADMIN_METER_PAGE_SIZE = 40;
export const ADMIN_METER_PAGE_SIZE_MAX = 100;
export const ADMIN_METER_SEARCH_DEBOUNCE_MS = 250;

export type AdminMeterListRow = {
  meter: UtilityMeter;
  client: UtilityClient | null;
};

export type AdminMeterListPage = {
  rows: AdminMeterListRow[];
  total: number;
  offset: number;
  limit: number;
};
