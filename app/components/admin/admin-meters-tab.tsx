"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MeterAddressModal } from "@/app/components/admin/meter-address-modal";
import { MeterFormModal } from "@/app/components/admin/meter-form-modal";
import {
  createEmptyMeter,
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
  IconHash,
  IconMapPin,
  IconPencil,
  IconPlus,
  IconSpinner,
  IconTrash,
} from "@/app/components/ui/icons";
import { TableEmptyRow } from "@/app/components/ui/table-empty-row";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { formatMeterTypeLabel, formatReading } from "@/app/lib/utility/helpers";
import { formatDateDisplay } from "@/app/lib/format-date";
import {
  ADMIN_METER_PAGE_SIZE,
  ADMIN_METER_SEARCH_DEBOUNCE_MS,
  type AdminMeterListPage,
  type AdminMeterListRow,
} from "@/app/lib/utility/meter-list";
import type { UtilityClient, UtilityMeter } from "@/app/lib/utility/types";

type MeterListResponse = {
  success?: boolean;
  message?: string;
  data?: AdminMeterListPage;
};

export function AdminMetersTab({
  initialPage,
}: {
  initialPage?: AdminMeterListPage;
}) {
  const { deleteMeter } = useAdminData();
  const [draft, setDraft] = useState<UtilityMeter | null>(null);
  const [draftClient, setDraftClient] = useState<UtilityClient | null>(null);
  const [draftIsExisting, setDraftIsExisting] = useState(false);
  const [addressMeter, setAddressMeter] = useState<UtilityMeter | null>(null);
  const [addressClient, setAddressClient] = useState<UtilityClient | null>(null);
  const [meterToDelete, setMeterToDelete] = useState<UtilityMeter | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    variant: FeedbackToastVariant;
  } | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [rows, setRows] = useState<AdminMeterListRow[]>(initialPage?.rows ?? []);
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
      limit: String(ADMIN_METER_PAGE_SIZE),
      q: search,
    });
    const response = await fetch(`/api/admin/meters?${params.toString()}`);
    const json = (await response.json()) as MeterListResponse;

    if (!response.ok || !json.success || !json.data) {
      throw new Error(json.message || "Neizdevās ielādēt skaitītājus.");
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
          message: error instanceof Error ? error.message : "Neizdevās ielādēt skaitītājus.",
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
    }, ADMIN_METER_SEARCH_DEBOUNCE_MS);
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
        const seen = new Set(current.map((row) => row.meter.id));
        return [...current, ...page.rows.filter((row) => !seen.has(row.meter.id))];
      });
      setTotal(page.total);
    } catch (error) {
      if (requestIdRef.current === requestId) {
        setFeedback({
          message: error instanceof Error ? error.message : "Neizdevās ielādēt nākamos skaitītājus.",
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
    setDraftClient(null);
    setDraft(createEmptyMeter());
  }

  function openEditForm(row: AdminMeterListRow) {
    setDraftIsExisting(true);
    setDraftClient(row.client);
    setDraft({ ...row.meter });
  }

  function closeForm() {
    setDraft(null);
    setDraftClient(null);
  }

  function handleMeterSaved() {
    void reloadFirstPage(debouncedQuery);
  }

  async function confirmDeleteMeter() {
    if (!meterToDelete) {
      return;
    }

    const result = await deleteMeter(meterToDelete.id);
    if (!result.ok) {
      setFeedback({ message: result.message, variant: "error" });
      return;
    }

    setMeterToDelete(null);
    setFeedback({ message: "Skaitītājs dzēsts.", variant: "success" });
    void reloadFirstPage(debouncedQuery);
  }

  return (
    <div className="space-y-6">
      <div className={`${cardClassName} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Skaitītāji</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Pārvaldiet skaitītāju numurus, tipus, derīguma termiņus un pēdējos rādījumus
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
          placeholder="Meklēt pēc numura, klienta numura, adreses vai klienta"
          icon={<IconHash className="size-4" />}
          wrapperClassName="mb-4"
        />
        {total > 0 || rows.length > 0 ? (
          <p className="mb-3 text-sm text-zinc-500">
            Rāda {rows.length} no {total}
            {loading ? " · Meklē..." : ""}
          </p>
        ) : loading ? (
          <p className="mb-3 text-sm text-zinc-500">Ielādējam skaitītājus…</p>
        ) : null}
        <table className={tableClassName}>
          <thead>
            <tr className="text-left text-zinc-500">
              <th className="px-3 py-2 font-medium">Numurs</th>
              <th className="px-3 py-2 font-medium">Klients</th>
              <th className="px-3 py-2 font-medium">Darbības</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {!loading && total === 0 && !debouncedQuery ? (
              <TableEmptyRow
                colSpan={3}
                message="Nav skaitītāju. Pievienojiet pirmo ierakstu ar pogu Pievienot."
              />
            ) : !loading && rows.length === 0 ? (
              <TableEmptyRow colSpan={3} message="Nav skaitītāju, kas atbilst meklēšanai." />
            ) : (
              rows.map((row) => {
                const meter = row.meter;
                const client = row.client;
                return (
                  <tr key={meter.id}>
                    <td className="px-3 py-3">
                      <span className="block font-medium text-zinc-900">{meter.number}</span>
                      <span className="block text-sm text-zinc-500">
                        {formatMeterTypeLabel(meter)}
                      </span>
                      <span className="block text-sm text-zinc-500">
                        Derīgums {formatDateDisplay(meter.validUntil || meter.verificationDate)}
                      </span>
                      <span className="block text-sm text-zinc-500">
                        Rādījums {formatReading(meter.previousReading)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-zinc-700">
                      {client ? (
                        <>
                          <span className="block font-medium text-zinc-900">
                            {meter.address || client.address}
                          </span>
                          {client.name ? (
                            <span className="block text-zinc-500">{client.name}</span>
                          ) : null}
                          <span className="block text-zinc-500">{client.clientNumber}</span>
                          {meter.location ? (
                            <span className="block text-sm text-zinc-500">{meter.location}</span>
                          ) : null}
                        </>
                      ) : (
                        <>
                          <span className="block text-zinc-500">—</span>
                          {meter.location ? (
                            <span className="block text-sm text-zinc-500">{meter.location}</span>
                          ) : null}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-2">
                        <TooltipIconButton
                          tooltip="Piesaistīt adresi skaitītājam"
                          icon={<IconMapPin />}
                          variant="secondary"
                          onClick={() => {
                            setAddressClient(client);
                            setAddressMeter(meter);
                          }}
                        />
                        <TooltipIconButton
                          tooltip="Labot skaitītāja datus"
                          icon={<IconPencil />}
                          variant="secondary"
                          onClick={() => openEditForm(row)}
                        />
                        <TooltipIconButton
                          tooltip="Dzēst skaitītāju"
                          icon={<IconTrash />}
                          variant="danger"
                          onClick={() => setMeterToDelete(meter)}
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
        <MeterFormModal
          meter={draft}
          isExisting={draftIsExisting}
          initialClient={draftClient}
          onClose={closeForm}
          onSaved={handleMeterSaved}
        />
      ) : null}

      {addressMeter ? (
        <MeterAddressModal
          meter={addressMeter}
          initialClient={addressClient}
          onClose={() => {
            setAddressMeter(null);
            setAddressClient(null);
          }}
          onSaved={handleMeterSaved}
        />
      ) : null}

      {meterToDelete ? (
        <ConfirmCloseDialog
          title="Dzēst skaitītāju?"
          message={`Vai tiešām vēlaties dzēst skaitītāju ${meterToDelete.number}? Šo darbību nevar atsaukt.`}
          confirmLabel="Dzēst"
          confirmVariant="danger"
          onConfirm={confirmDeleteMeter}
          onCancel={() => setMeterToDelete(null)}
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
