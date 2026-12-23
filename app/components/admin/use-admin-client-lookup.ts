"use client";

import { useEffect, useMemo, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import {
  ADMIN_CLIENT_SEARCH_DEBOUNCE_MS,
  type AdminClientListPage,
} from "@/app/lib/utility/client-list";
import type { UtilityClient } from "@/app/lib/utility/types";

type ClientPageResponse = {
  success?: boolean;
  message?: string;
  data?: AdminClientListPage;
};

function mergeClients(current: UtilityClient[], incoming: UtilityClient[]): UtilityClient[] {
  const byId = new Map(current.map((client) => [client.id, client]));
  for (const client of incoming) {
    byId.set(client.id, client);
  }
  return [...byId.values()];
}

export function useAdminClientLookup(query: string, pinnedClients: Array<UtilityClient | null>) {
  const { state } = useAdminData();
  const useLocalClients = state.clients.length > 0;
  const [fetchedClients, setFetchedClients] = useState<UtilityClient[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (useLocalClients) {
      return;
    }

    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    let ignore = false;
    const handle = window.setTimeout(() => {
      setSearching(true);
      const params = new URLSearchParams({
        offset: "0",
        limit: "20",
        q: trimmed,
      });
      void fetch(`/api/admin/clients?${params.toString()}`)
        .then(async (response) => {
          const json = (await response.json()) as ClientPageResponse;
          return { response, json };
        })
        .then(({ response, json }) => {
          if (ignore) {
            return;
          }
          if (response.ok && json.success && json.data) {
            setFetchedClients((current) =>
              mergeClients(
                current,
                json.data?.rows.map((row) => row.client) ?? [],
              ),
            );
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
  }, [query, useLocalClients]);

  const clients = useMemo(() => {
    if (useLocalClients) {
      return state.clients;
    }
    return mergeClients(
      pinnedClients.filter((client): client is UtilityClient => Boolean(client)),
      fetchedClients,
    );
  }, [fetchedClients, pinnedClients, state.clients, useLocalClients]);
  const clientById = useMemo(
    () => new Map(clients.map((client) => [client.id, client])),
    [clients],
  );
  const isSearching = searching && Boolean(query.trim());

  return { clients, clientById, searching: isSearching, useLocalClients };
}
