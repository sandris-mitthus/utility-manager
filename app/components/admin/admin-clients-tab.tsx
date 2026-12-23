"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ClientFormModal } from "@/app/components/admin/client-form-modal";
import { ClientMetersModal } from "@/app/components/admin/client-meters-modal";
import {
  createEmptyClient,
  useAdminData,
} from "@/app/components/admin-data-provider";
import {
  FeedbackToast,
  type FeedbackToastVariant,
} from "@/app/components/ui/feedback-toast";
import {
  cardClassName,
  primaryButtonClassName,
  secondaryButtonClassName,
  tableClassName,
} from "@/app/components/ui/form-styles";
import { ConfirmCloseDialog } from "@/app/components/ui/confirm-close-dialog";
import { IconInput } from "@/app/components/ui/icon-input";
import {
  IconCopy,
  IconGauge,
  IconHash,
  IconLink,
  IconPencil,
  IconPlus,
  IconSpinner,
  IconTrash,
} from "@/app/components/ui/icons";
import { TableEmptyRow } from "@/app/components/ui/table-empty-row";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { buildClientReadingUrl } from "@/app/lib/utility/client-reading-url";
import {
  ADMIN_CLIENT_PAGE_SIZE,
  ADMIN_CLIENT_SEARCH_DEBOUNCE_MS,
  type AdminClientListPage,
  type AdminClientListRow,
} from "@/app/lib/utility/client-list";
import type { UtilityClient } from "@/app/lib/utility/types";

type ClientListResponse = {
  success?: boolean;
  message?: string;
  data?: AdminClientListPage;
};

export function AdminClientsTab({
  initialPage,
}: {
  initialPage?: AdminClientListPage;
}) {
  const { state, deleteClient } = useAdminData();
  const [draft, setDraft] = useState<UtilityClient | null>(null);
  const [draftIsExisting, setDraftIsExisting] = useState(false);
  const [metersClient, setMetersClient] = useState<UtilityClient | null>(null);
  const [clientToDelete, setClientToDelete] = useState<UtilityClient | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    variant: FeedbackToastVariant;
  } | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [rows, setRows] = useState<AdminClientListRow[]>(initialPage?.rows ?? []);
  const [total, setTotal] = useState(initialPage?.total ?? 0);
  const [loading, setLoading] = useState(!initialPage);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const requestIdRef = useRef(0);
  const skipInitialFetchRef = useRef(Boolean(initialPage));
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const hasMore = rows.length < total;

  const fetchPage = useCallback(async (search: string, offset: number) => {
    const params = new URLSearchParams({
      offset: String(offset),
      limit: String(ADMIN_CLIENT_PAGE_SIZE),
      q: search,
    });
    const response = await fetch(`/api/admin/clients?${params.toString()}`);
    const json = (await response.json()) as ClientListResponse;

    if (!response.ok || !json.success || !json.data) {
      throw new Error(json.message || "Neizdevās ielādēt klientus.");
    }

    return json.data;
  }, []);

  const reloadFirstPage = useCallback(
    async (search: string) => {
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setLoading(true);

      try {
        const page = await fetchPage(search, 0);
        if (requestIdRef.current !== requestId) {
          return;
        }
        setRows(page.rows);
        setTotal(page.total);
      } catch (error) {
        if (requestIdRef.current !== requestId) {
          return;
        }
        setFeedback({
          message: error instanceof Error ? error.message : "Neizdevās ielādēt klientus.",
          variant: "error",
        });
      } finally {
        if (requestIdRef.current === requestId) {
          setLoading(false);
        }
      }
    },
    [fetchPage],
  );

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, ADMIN_CLIENT_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [query]);

  useEffect(() => {
    if (skipInitialFetchRef.current && debouncedQuery === "") {
      skipInitialFetchRef.current = false;
      return;
    }

    skipInitialFetchRef.current = false;
    void reloadFirstPage(debouncedQuery);
  }, [debouncedQuery, reloadFirstPage]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || loading || rows.length >= total) {
      return;
    }

    loadingMoreRef.current = true;
    setLoadingMore(true);
    const requestId = requestIdRef.current;

    try {
      const page = await fetchPage(debouncedQuery, rows.length);
      if (requestIdRef.current !== requestId) {
        return;
      }
      setRows((current) => {
        const seen = new Set(current.map((row) => row.client.id));
        return [...current, ...page.rows.filter((row) => !seen.has(row.client.id))];
      });
      setTotal(page.total);
    } catch (error) {
      if (requestIdRef.current === requestId) {
        setFeedback({
          message: error instanceof Error ? error.message : "Neizdevās ielādēt nākamos klientus.",
          variant: "error",
        });
      }
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [debouncedQuery, fetchPage, loading, rows.length, total]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loading || loadingMore) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadMore, loading, loadingMore, rows.length]);

  function openCreateForm() {
    setDraftIsExisting(false);
    setDraft(createEmptyClient());
  }

  function openEditForm(client: UtilityClient) {
    setDraftIsExisting(true);
    setDraft({ ...client });
  }

  function closeForm() {
    setDraft(null);
  }

  function handleClientSaved() {
    void reloadFirstPage(debouncedQuery);
  }

  function openClientReadingForm(client: UtilityClient) {
    if (!client.publicToken) {
      return;
    }

    window.open(
      buildClientReadingUrl(client.publicToken, state.publicSiteUrl),
      "_blank",
      "noopener,noreferrer",
    );
  }

  async function copyClientReadingLink(client: UtilityClient) {
    if (!client.publicToken) {
      return;
    }

    try {
      await navigator.clipboard.writeText(buildClientReadingUrl(client.publicToken, state.publicSiteUrl));
      setFeedback({ message: "Rādījumu saite nokopēta starpliktuvē.", variant: "success" });
    } catch {
      setFeedback({ message: "Neizdevās nokopēt saiti.", variant: "error" });
    }
  }

  async function confirmDeleteClient() {
    if (!clientToDelete) {
      return;
    }

    const result = await deleteClient(clientToDelete.id);
    if (!result.ok) {
      setFeedback({ message: result.message, variant: "error" });
      return;
    }

    setClientToDelete(null);
    setFeedback({ message: "Klients dzēsts.", variant: "success" });
    void reloadFirstPage(debouncedQuery);
  }

  return (
    <div className="space-y-6">
      <div className={`${cardClassName} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Klienti</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Pārvaldiet klienta numurus, kontaktus un piesaistītos skaitītājus
          </p>
        </div>
        <button type="button" className={primaryButtonClassName} onClick={openCreateForm}>
          <IconPlus />
          Pievienot
        </button>
      </div>

      <div className={`${cardClassName} overflow-x-auto`}>
        <IconInput
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Meklēt pēc numura, vārda, adreses vai tālruņa"
          icon={<IconHash className="size-4" />}
          wrapperClassName="mb-4"
        />
        {total > 0 || rows.length > 0 ? (
          <p className="mb-3 text-sm text-zinc-500">
            Rāda {rows.length} no {total}
            {loading ? " · Meklē..." : ""}
          </p>
        ) : loading ? (
          <p className="mb-3 text-sm text-zinc-500">Ielādējam klientus…</p>
        ) : null}
        <table className={tableClassName}>
          <thead>
            <tr className="text-left text-zinc-500">
              <th className="px-3 py-2 font-medium">Numurs</th>
              <th className="px-3 py-2 font-medium">Klients</th>
              <th className="px-3 py-2 font-medium">Kontakti</th>
              <th className="px-3 py-2 font-medium">Skaitītāji</th>
              <th className="px-3 py-2 font-medium">Darbības</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {!loading && total === 0 && !debouncedQuery ? (
              <TableEmptyRow
                colSpan={5}
                message="Nav klientu. Pievienojiet pirmo ierakstu ar pogu Pievienot."
              />
            ) : !loading && rows.length === 0 ? (
              <TableEmptyRow colSpan={5} message="Nav klientu, kas atbilst meklēšanai." />
            ) : (
              rows.map((row) => {
                const client = row.client;
                const shownAddresses = row.addresses.length > 0 ? row.addresses : [client.address];
                return (
                  <tr key={client.id}>
                    <td className="px-3 py-3 font-medium text-zinc-900">
                      {client.clientNumber}
                      {client.extraCode ? (
                        <span className="mt-1 block text-sm font-normal text-zinc-500">
                          {client.extraCode}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-zinc-700">
                      {client.name ? <p className="font-medium text-zinc-900">{client.name}</p> : null}
                      {shownAddresses.slice(0, 3).map((address) => (
                        <p key={address} className="text-sm text-zinc-500">
                          {address}
                        </p>
                      ))}
                      {shownAddresses.length > 3 ? (
                        <p className="text-sm text-zinc-500">un vēl {shownAddresses.length - 3}</p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-sm text-zinc-700">
                      {client.email ? <p>{client.email}</p> : null}
                      {client.phone ? <p>{client.phone}</p> : null}
                      {client.phoneExtra ? <p>{client.phoneExtra}</p> : null}
                      {!client.email && !client.phone && !client.phoneExtra ? "—" : null}
                    </td>
                    <td className="px-3 py-3 text-zinc-700">{client.meterIds.length}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-2">
                        <TooltipIconButton
                          tooltip="Atvērt klienta rādījumu formu"
                          icon={<IconLink />}
                          variant="secondary"
                          onClick={() => openClientReadingForm(client)}
                          disabled={!client.publicToken}
                        />
                        <TooltipIconButton
                          tooltip="Kopēt rādījumu saiti klientam"
                          icon={<IconCopy />}
                          variant="secondary"
                          onClick={() => void copyClientReadingLink(client)}
                          disabled={!client.publicToken}
                        />
                        <TooltipIconButton
                          tooltip="Piesaistīt skaitītājus klientam"
                          icon={<IconGauge />}
                          variant="secondary"
                          onClick={() => setMetersClient(client)}
                        />
                        <TooltipIconButton
                          tooltip="Labot klienta datus"
                          icon={<IconPencil />}
                          variant="secondary"
                          onClick={() => openEditForm(client)}
                        />
                        <TooltipIconButton
                          tooltip="Dzēst klientu"
                          icon={<IconTrash />}
                          variant="danger"
                          onClick={() => setClientToDelete(client)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        {hasMore ? (
          <div ref={sentinelRef} className="mt-4 flex justify-center">
            <button
              type="button"
              className={secondaryButtonClassName}
              disabled={loadingMore || loading}
              onClick={() => void loadMore()}
            >
              {loadingMore ? <IconSpinner /> : null}
              {loadingMore ? "Ielādē..." : "Rādīt vairāk"}
            </button>
          </div>
        ) : null}
      </div>

      {draft ? (
        <ClientFormModal
          client={draft}
          isExisting={draftIsExisting}
          onClose={closeForm}
          onSaved={handleClientSaved}
        />
      ) : null}

      {metersClient ? (
        <ClientMetersModal
          client={metersClient}
          onClose={() => setMetersClient(null)}
          onSaved={handleClientSaved}
        />
      ) : null}

      {clientToDelete ? (
        <ConfirmCloseDialog
          title="Dzēst klientu?"
          message={`Vai tiešām vēlaties dzēst klientu ${clientToDelete.clientNumber}? Šo darbību nevar atsaukt.`}
          confirmLabel="Dzēst"
          confirmVariant="danger"
          onConfirm={confirmDeleteClient}
          onCancel={() => setClientToDelete(null)}
        />
      ) : null}

      {feedback ? (
        <FeedbackToast
          message={feedback.message}
          variant={feedback.variant}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}
    </div>
  );
}
