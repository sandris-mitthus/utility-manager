import type { UtilityClient } from "@/app/lib/utility/types";

export const ADMIN_CLIENT_PAGE_SIZE = 40;
export const ADMIN_CLIENT_PAGE_SIZE_MAX = 100;
export const ADMIN_CLIENT_SEARCH_DEBOUNCE_MS = 250;

export type AdminClientListRow = {
  client: UtilityClient;
  addresses: string[];
};

export type AdminClientListPage = {
  rows: AdminClientListRow[];
  total: number;
  offset: number;
  limit: number;
};
