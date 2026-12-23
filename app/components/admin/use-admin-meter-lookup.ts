"use client";

import { useEffect, useMemo, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import { ADMIN_CLIENT_SEARCH_DEBOUNCE_MS } from "@/app/lib/utility/client-list";
import type { UtilityMeter } from "@/app/lib/utility/types";

type MeterListResponse = {
  success?: boolean;
  message?: string;
  data?: UtilityMeter[];
};

function mergeMeters(current: UtilityMeter[], incoming: UtilityMeter[]): UtilityMeter[] {
  const byId = new Map(current.map((meter) => [meter.id, meter]));
  for (const meter of incoming) {
    byId.set(meter.id, meter);
  }
  return [...byId.values()];
}

export function useAdminMeterLookup(clientId: string, query: string) {
  const { state } = useAdminData();
  const useLocalMeters = state.meters.length > 0;
  const [fetchedMeters, setFetchedMeters] = useState<UtilityMeter[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (useLocalMeters || !clientId) {
      return;
    }

    let ignore = false;

    void fetch(`/api/admin/meters?clientId=${encodeURIComponent(clientId)}`)
      .then(async (response) => {
        const json = (await response.json()) as MeterListResponse;
        return { response, json };
      })
      .then(({ response, json }) => {
        if (ignore || !response.ok || !json.success || !json.data) {
          return;
        }
        setFetchedMeters((current) => mergeMeters(current, json.data ?? []));
      })
      .catch(() => undefined);

    return () => {
      ignore = true;
    };
  }, [clientId, useLocalMeters]);

  useEffect(() => {
    if (useLocalMeters) {
      return;
    }

    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    let ignore = false;
    const handle = window.setTimeout(() => {
      setSearching(true);
      void fetch(`/api/admin/meters?q=${encodeURIComponent(trimmed)}`)
        .then(async (response) => {
          const json = (await response.json()) as MeterListResponse;
          return { response, json };
        })
        .then(({ response, json }) => {
          if (ignore) {
            return;
          }
          if (response.ok && json.success && json.data) {
            setFetchedMeters((current) => mergeMeters(current, json.data ?? []));
          }
          setSearching(false);
        })
        .catch(() => {
          if (!ignore) {
            setSearching(false);
          }
        });
    }, ADMIN_CLIENT_SEARCH_DEBOUNCE_MS);

    return () => {
      ignore = true;
      window.clearTimeout(handle);
    };
  }, [query, useLocalMeters]);

  const meters = useLocalMeters ? state.meters : fetchedMeters;
  const meterById = useMemo(() => new Map(meters.map((meter) => [meter.id, meter])), [meters]);
  const isSearching = searching && Boolean(query.trim());

  return { meters, meterById, searching: isSearching, useLocalMeters };
}
