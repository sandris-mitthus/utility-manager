"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import {
  consumptionLimitForClient,
  isHighConsumption,
  type ConsumptionLimits,
} from "@/app/lib/utility/consumption-alert";
import { ConfirmCloseDialog } from "@/app/components/ui/confirm-close-dialog";
import {
  FeedbackToast,
  type FeedbackToastVariant,
} from "@/app/components/ui/feedback-toast";
import {
  cardClassName,
  secondaryButtonClassName,
  statusBadgeClassName,
  tableClassName,
} from "@/app/components/ui/form-styles";
import { IconInput } from "@/app/components/ui/icon-input";
import {
  IconCheck,
  IconDownload,
  IconHash,
  IconLink,
  IconSend,
  IconSpinner,
  IconUsers,
} from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { runPendingAction } from "@/app/lib/run-pending-action";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import {
  formatMonthLabel,
  formatReading,
  METER_TYPE_LABELS,
} from "@/app/lib/utility/helpers";
import { getReadingMonthKey } from "@/app/lib/utility/reading-window";
import { formatDateTimeDisplay } from "@/app/lib/format-date";
import { buildClientReadingUrl } from "@/app/lib/utility/client-reading-url";
import { downloadReadingsFile } from "@/app/lib/utility/readings-csv";
import {
  readingSourceLabel,
  submissionSourceSummary,
} from "@/app/lib/utility/reading-source";
import {
  ADMIN_SUBMISSION_PAGE_SIZE,
  ADMIN_SUBMISSION_SEARCH_DEBOUNCE_MS,
  ADMIN_SUBMISSION_SEARCH_MAX_LENGTH,
  meterPreviousMonthReading,
  meterReadingIsLower,
  meterSubmissionConsumption,
  submissionRowHasHighConsumption,
  submissionRowHasLowerReading,
  type AdminSubmissionBoardRow,
  type AdminSubmissionBoardSummary,
  type AdminSubmissionBoardView,
  type AdminSubmissionGroup,
  type AdminSubmissionGroupPage,
  type AdminSubmissionHighlightCounts,
  type AdminSubmissionHighlightFilter,
  type AdminSubmissionPendingCounts,
  type AdminSubmissionPendingFilter,
} from "@/app/lib/utility/submission-board";

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

type SubmissionBoardResponse = {
  success?: boolean;
  message?: string;
  data?: {
    summary: AdminSubmissionBoardSummary;
    highlightCounts: AdminSubmissionHighlightCounts;
    pendingCounts: AdminSubmissionPendingCounts;
    submitted: AdminSubmissionGroupPage;
    pending: AdminSubmissionGroupPage;
  };
};

type SubmissionGroupResponse = {
  success?: boolean;
  message?: string;
  data?: AdminSubmissionGroupPage & {
    group: AdminSubmissionGroup;
    summary: AdminSubmissionBoardSummary;
    highlightCounts?: AdminSubmissionHighlightCounts;
    pendingCounts?: AdminSubmissionPendingCounts;
  };
};

const EMPTY_HIGHLIGHT_COUNTS: AdminSubmissionHighlightCounts = {
  all: 0,
  high: 0,
  lower: 0,
};

const EMPTY_PENDING_COUNTS: AdminSubmissionPendingCounts = {
  all: 0,
  missing: 0,
  partial: 0,
};

type GroupState = {
  rows: AdminSubmissionBoardRow[];
  total: number;
  loadingMore: boolean;
};

const EMPTY_GROUP: GroupState = {
  rows: [],
  total: 0,
  loadingMore: false,
};

export function AdminSubmissionsTab({
  initialMonth,
  initialBoard,
}: {
  initialMonth?: string;
  initialBoard?: AdminSubmissionBoardView;
}) {
  const { csrfToken, state, reloadSettings } = useAdminData();
  const canSendReport = Boolean(state.settings.readingsReportEmail.trim());
  const currentMonth = getReadingMonthKey();
  const [selectedMonth] = useState(currentMonth);
  const [pendingAction, setPendingAction] = useState<"csv" | "send" | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [reportLastSentAt, setReportLastSentAt] = useState<string | null>(null);
  const [reportStatusLoaded, setReportStatusLoaded] = useState(false);
  const [summary, setSummary] = useState<AdminSubmissionBoardSummary | null>(
    initialBoard?.summary ?? null,
  );
  const [highlightCounts, setHighlightCounts] = useState<AdminSubmissionHighlightCounts>(
    initialBoard?.highlightCounts ?? EMPTY_HIGHLIGHT_COUNTS,
  );
  const [pendingCounts, setPendingCounts] = useState<AdminSubmissionPendingCounts>(
    initialBoard?.pendingCounts ?? EMPTY_PENDING_COUNTS,
  );
  const [summaryMonth, setSummaryMonth] = useState<string | null>(
    initialBoard && initialMonth ? initialMonth : null,
  );
  const [submittedGroup, setSubmittedGroup] = useState<GroupState>(
    initialBoard
      ? {
          rows: initialBoard.submitted.rows,
          total: initialBoard.submitted.total,
          loadingMore: false,
        }
      : EMPTY_GROUP,
  );
  const [pendingGroup, setPendingGroup] = useState<GroupState>(
    initialBoard
      ? {
          rows: initialBoard.pending.rows,
          total: initialBoard.pending.total,
          loadingMore: false,
        }
      : EMPTY_GROUP,
  );
  const [boardError, setBoardError] = useState<string | null>(null);
  const [listFilter, setListFilter] = useState<AdminSubmissionGroup>("submitted");
  const [highlightFilter, setHighlightFilter] = useState<AdminSubmissionHighlightFilter>("all");
  const [pendingFilter, setPendingFilter] = useState<AdminSubmissionPendingFilter>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const loadingMoreRef = useRef({ submitted: false, pending: false });
  const searchRequestIdRef = useRef(0);
  const searchingRef = useRef(false);
  const appliedQueryRef = useRef({ submitted: "", pending: "" });
  const appliedHighlightRef = useRef<AdminSubmissionHighlightFilter>("all");
  const highlightFilterRef = useRef<AdminSubmissionHighlightFilter>("all");
  const appliedPendingRef = useRef<AdminSubmissionPendingFilter>("all");
  const pendingFilterRef = useRef<AdminSubmissionPendingFilter>("all");
  const debouncedQueryRef = useRef("");
  const useServerBoard = Boolean(initialBoard && initialMonth);
  const isBusy = pendingAction !== null;
  const boardReady = summaryMonth === selectedMonth && summary !== null;
  const submittedMeterCount = boardReady ? summary.submittedMeterCount : 0;
  const meterCount = boardReady ? summary.meterCount : 0;
  const clientCount = boardReady ? summary.clientCount : 0;
  const submittedClientCount = boardReady ? summary.submittedClientCount : 0;
  const pendingClientCount = boardReady ? summary.pendingClientCount : 0;

  const loadMoreGroup = useCallback(
    async (group: AdminSubmissionGroup) => {
      if (loadingMoreRef.current[group]) {
        return;
      }

      const current = group === "submitted" ? submittedGroup : pendingGroup;
      if (current.rows.length >= current.total || searchingRef.current) {
        return;
      }

      const setGroup = group === "submitted" ? setSubmittedGroup : setPendingGroup;
      const requestId = searchRequestIdRef.current;
      const search = appliedQueryRef.current[group];
      loadingMoreRef.current[group] = true;
      setGroup((value) => ({ ...value, loadingMore: true }));

      try {
        const params = new URLSearchParams({
          month: selectedMonth,
          group,
          offset: String(current.rows.length),
          limit: String(ADMIN_SUBMISSION_PAGE_SIZE),
        });
        if (search) {
          params.set("q", search);
        }
        if (group === "submitted" && highlightFilter !== "all") {
          params.set("highlight", highlightFilter);
        }
        if (group === "pending" && pendingFilter !== "all") {
          params.set("pending", pendingFilter);
        }
        const response = await fetch(`/api/admin/submissions?${params.toString()}`);
        const json = (await response.json()) as SubmissionGroupResponse;

        if (searchRequestIdRef.current !== requestId) {
          return;
        }

        if (!response.ok || !json.success || !json.data) {
          setFeedback({
            message: json.message || "Neizdevās ielādēt nākamos ierakstus.",
            variant: "error",
          });
          setGroup((value) => ({ ...value, loadingMore: false }));
          return;
        }

        const nextRows = json.data.rows;
        setGroup((value) => {
          const seen = new Set(value.rows.map((row) => row.client.id));
          return {
            rows: [...value.rows, ...nextRows.filter((row) => !seen.has(row.client.id))],
            total: json.data?.total ?? value.total,
            loadingMore: false,
          };
        });
      } catch {
        if (searchRequestIdRef.current !== requestId) {
          return;
        }
        setFeedback({
          message: "Neizdevās ielādēt nākamos ierakstus.",
          variant: "error",
        });
        setGroup((value) => ({ ...value, loadingMore: false }));
      } finally {
        if (searchRequestIdRef.current === requestId) {
          loadingMoreRef.current[group] = false;
        }
      }
    },
    [highlightFilter, pendingFilter, pendingGroup, selectedMonth, submittedGroup],
  );

  const reloadGroup = useCallback(
    async (
      group: AdminSubmissionGroup,
      search: string,
      highlight: AdminSubmissionHighlightFilter = "all",
      pending: AdminSubmissionPendingFilter = "all",
    ) => {
      const requestId = searchRequestIdRef.current + 1;
      searchRequestIdRef.current = requestId;
      const setGroup = group === "submitted" ? setSubmittedGroup : setPendingGroup;
      searchingRef.current = true;
      loadingMoreRef.current[group] = false;
      setSearching(true);

      try {
        const params = new URLSearchParams({
          month: selectedMonth,
          group,
          offset: "0",
          limit: String(ADMIN_SUBMISSION_PAGE_SIZE),
        });
        if (search) {
          params.set("q", search);
        }
        if (group === "submitted" && highlight !== "all") {
          params.set("highlight", highlight);
        }
        if (group === "pending" && pending !== "all") {
          params.set("pending", pending);
        }

        const response = await fetch(`/api/admin/submissions?${params.toString()}`);
        const json = (await response.json()) as SubmissionGroupResponse;

        if (searchRequestIdRef.current !== requestId) {
          return;
        }

        if (!response.ok || !json.success || !json.data) {
          setFeedback({
            message: json.message || "Neizdevās meklēt rādījumus.",
            variant: "error",
          });
          return;
        }

        setGroup({
          rows: json.data.rows,
          total: json.data.total,
          loadingMore: false,
        });
        if (json.data.summary) {
          setSummary(json.data.summary);
        }
        if (json.data.highlightCounts) {
          setHighlightCounts(json.data.highlightCounts);
        }
        if (json.data.pendingCounts) {
          setPendingCounts(json.data.pendingCounts);
        }
        appliedQueryRef.current[group] = search;
        if (group === "submitted") {
          appliedHighlightRef.current = highlight;
        }
        if (group === "pending") {
          appliedPendingRef.current = pending;
        }
        loadingMoreRef.current[group] = false;
      } catch {
        if (searchRequestIdRef.current !== requestId) {
          return;
        }
        setFeedback({
          message: "Neizdevās meklēt rādījumus.",
          variant: "error",
        });
      } finally {
        if (searchRequestIdRef.current === requestId) {
          searchingRef.current = false;
          setSearching(false);
        }
      }
    },
    [selectedMonth],
  );

  const loadMoreSubmitted = useCallback(() => {
    void loadMoreGroup("submitted");
  }, [loadMoreGroup]);
  const loadMorePending = useCallback(() => {
    void loadMoreGroup("pending");
  }, [loadMoreGroup]);

  useEffect(() => {
    void reloadSettings();
  }, [reloadSettings]);

  useEffect(() => {
    highlightFilterRef.current = highlightFilter;
  }, [highlightFilter]);

  useEffect(() => {
    pendingFilterRef.current = pendingFilter;
  }, [pendingFilter]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const nextQuery = query.trim();
      debouncedQueryRef.current = nextQuery;
      setDebouncedQuery(nextQuery);
    }, ADMIN_SUBMISSION_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [query]);

  useEffect(() => {
    if (!boardReady) {
      return;
    }

    const highlight = listFilter === "submitted" ? highlightFilter : "all";
    const pending = listFilter === "pending" ? pendingFilter : "all";
    if (
      appliedQueryRef.current[listFilter] === debouncedQuery &&
      (listFilter !== "submitted" || appliedHighlightRef.current === highlight) &&
      (listFilter !== "pending" || appliedPendingRef.current === pending)
    ) {
      return;
    }

    const handle = window.setTimeout(() => {
      void reloadGroup(listFilter, debouncedQuery, highlight, pending);
    }, 0);
    return () => window.clearTimeout(handle);
  }, [boardReady, debouncedQuery, highlightFilter, listFilter, pendingFilter, reloadGroup]);

  useEffect(() => {
    if (useServerBoard && selectedMonth === initialMonth) {
      return;
    }

    let ignore = false;
    const month = selectedMonth;
    const search = debouncedQueryRef.current;
    const highlight = highlightFilterRef.current;
    const pending = pendingFilterRef.current;
    searchRequestIdRef.current += 1;
    searchingRef.current = false;
    const params = new URLSearchParams({
      month,
      limit: String(ADMIN_SUBMISSION_PAGE_SIZE),
    });
    if (search) {
      params.set("q", search);
    }
    if (highlight !== "all") {
      params.set("highlight", highlight);
    }
    if (pending !== "all") {
      params.set("pending", pending);
    }

    void fetch(`/api/admin/submissions?${params.toString()}`)
      .then(async (response) => {
        const json = (await response.json()) as SubmissionBoardResponse;
        return { response, json };
      })
      .then(({ response, json }) => {
        if (ignore) {
          return;
        }

        if (!response.ok || !json.success || !json.data) {
          const message = json.message || "Neizdevās ielādēt rādījumus.";
          setBoardError(message);
          setSummary(null);
          setHighlightCounts(EMPTY_HIGHLIGHT_COUNTS);
          setPendingCounts(EMPTY_PENDING_COUNTS);
          setSummaryMonth(month);
          setSubmittedGroup(EMPTY_GROUP);
          setPendingGroup(EMPTY_GROUP);
          setFeedback({ message, variant: "error" });
          return;
        }

        setBoardError(null);
        setSummary(json.data.summary);
        setHighlightCounts(json.data.highlightCounts);
        setPendingCounts(json.data.pendingCounts);
        setSummaryMonth(month);
        setSubmittedGroup({
          rows: json.data.submitted.rows,
          total: json.data.submitted.total,
          loadingMore: false,
        });
        setPendingGroup({
          rows: json.data.pending.rows,
          total: json.data.pending.total,
          loadingMore: false,
        });
        loadingMoreRef.current = { submitted: false, pending: false };
        appliedQueryRef.current = { submitted: search, pending: search };
        appliedHighlightRef.current = highlight;
        appliedPendingRef.current = pending;
        setSearching(false);
      })
      .catch(() => {
        if (ignore) {
          return;
        }
        const message = "Neizdevās ielādēt rādījumus.";
        setBoardError(message);
        setSummary(null);
        setHighlightCounts(EMPTY_HIGHLIGHT_COUNTS);
        setPendingCounts(EMPTY_PENDING_COUNTS);
        setSummaryMonth(month);
        setSubmittedGroup(EMPTY_GROUP);
        setPendingGroup(EMPTY_GROUP);
        setFeedback({ message, variant: "error" });
      });

    return () => {
      ignore = true;
    };
  }, [initialMonth, selectedMonth, useServerBoard]);

  useEffect(() => {
    let ignore = false;

    void fetch("/api/admin/readings-report", {
      headers: adminMutationHeaders(csrfToken),
    })
      .then(async (response) => {
        const json = (await response.json()) as {
          success?: boolean;
          data?: { lastSentAt?: string | null };
        };
        return { response, json };
      })
      .then(({ response, json }) => {
        if (ignore) {
          return;
        }
        if (response.ok && json.success) {
          setReportLastSentAt(json.data?.lastSentAt ?? null);
        }
        setReportStatusLoaded(true);
      })
      .catch(() => {
        if (!ignore) {
          setReportStatusLoaded(true);
        }
      });

    return () => {
      ignore = true;
    };
  }, [csrfToken]);

  async function handleDownloadCsv() {
    await runPendingAction("csv", setPendingAction, async () => {
      const response = await fetch(
        `/api/admin/submissions/csv?month=${encodeURIComponent(selectedMonth)}&format=xlsx`,
      );

      if (!response.ok) {
        const json = (await response.json().catch(() => null)) as { message?: string } | null;
        setFeedback({
          message: json?.message || "Neizdevās sagatavot CSV.",
          variant: "error",
        });
        return;
      }

      const file = await response.blob();
      downloadReadingsFile(`radijumi-${selectedMonth}.xlsx`, file);
    });
  }

  async function handleSendReport() {
    await runPendingAction("send", setPendingAction, async () => {
      const response = await fetch("/api/admin/readings-report", {
        method: "POST",
        headers: adminMutationHeaders(csrfToken),
        body: JSON.stringify({ month: selectedMonth }),
      });
      const json = (await response.json()) as {
        success?: boolean;
        message?: string;
        data?: { lastSentAt?: string | null };
      };

      if (!response.ok || !json.success) {
        setFeedback({
          message: json.message || "Neizdevās nosūtīt atskaiti.",
          variant: "error",
        });
        return;
      }

      setReportLastSentAt(json.data?.lastSentAt ?? new Date().toISOString());
      setConfirmSend(false);
      setFeedback({
        message: json.message || "Atskaite nosūtīta.",
        variant: "success",
      });
    });
  }

  const showMonthLoading = !boardReady && summaryMonth !== selectedMonth;

  return (
    <>
      {feedback ? (
        <FeedbackToast
          message={feedback.message}
          variant={feedback.variant}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}
      {confirmSend && canSendReport ? (
        <ConfirmCloseDialog
          title="Nosūtīt atskaiti?"
          message={`CSV fails par ${formatMonthLabel(selectedMonth)} tiks nosūtīts uz iestatījumos norādīto e-pastu.`}
          confirmLabel="Sūtīt"
          onCancel={() => setConfirmSend(false)}
          onConfirm={() => handleSendReport()}
        />
      ) : null}
      <div className="space-y-6">
      <div className={`${cardClassName} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Iesniegtie rādījumi</h2>
          <p className="mt-1 text-sm text-zinc-500">
            {showMonthLoading
              ? `${formatMonthLabel(selectedMonth)} tiek ielādēts...`
              : `${formatMonthLabel(selectedMonth)}, iesnieguši ${submittedClientCount} no ${clientCount} klientiem`}
          </p>
          {showMonthLoading ? null : (
            <p className="mt-1 text-sm text-zinc-500">
              iesniegti {submittedMeterCount} no {meterCount} skaitītājiem
            </p>
          )}
        </div>
        <div className="flex flex-col items-stretch gap-1 sm:items-end">
          <div className="flex flex-wrap gap-2">
            <div className="inline-flex">
              {canSendReport ? (
                <button
                  type="button"
                  disabled={isBusy || showMonthLoading}
                  onClick={() => setConfirmSend(true)}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-l-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {pendingAction === "send" ? <IconSpinner /> : <IconSend />}
                  Sūtīt
                </button>
              ) : null}
              <button
                type="button"
                disabled={isBusy || showMonthLoading || submittedMeterCount === 0}
                onClick={() => void handleDownloadCsv()}
                className={`inline-flex cursor-pointer items-center justify-center gap-2 border border-zinc-300 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 ${
                  canSendReport ? "rounded-r-lg border-l-0" : "rounded-lg"
                }`}
              >
                <IconDownload />
                CSV
              </button>
            </div>
          </div>
          {canSendReport ? (
            <p className="text-xs text-zinc-500">
              {reportStatusLoaded
                ? reportLastSentAt
                  ? `Atskaite nosūtīta: ${formatDateTimeDisplay(reportLastSentAt)}`
                  : "Atskaite vēl nav nosūtīta"
                : "Ielādē atskaites statusu..."}
            </p>
          ) : null}
        </div>
      </div>

      {boardError ? (
        <section className={cardClassName}>
          <p className="text-sm text-zinc-500">{boardError}</p>
        </section>
      ) : !boardReady && summaryMonth !== selectedMonth ? (
        <section className={cardClassName}>
          <p className="flex items-center gap-2 text-sm text-zinc-500">
            <IconSpinner className="size-4 shrink-0 animate-spin" />
            Ielādējam rādījumu sarakstus…
          </p>
        </section>
      ) : clientCount === 0 ? (
        <section className={cardClassName}>
          <p className="text-sm text-zinc-500">
            Nav klientu, tāpēc šeit nebūs iesniegumu. Vispirms pievienojiet klientus cilnē
            Klienti.
          </p>
        </section>
      ) : (
        <>
          <div className="space-y-3">
            <div
              className="inline-flex rounded-full bg-zinc-100 p-1"
              role="group"
              aria-label="Rādījumu saraksts"
            >
              <button
                type="button"
                aria-pressed={listFilter === "submitted"}
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${
                  listFilter === "submitted"
                    ? "bg-white text-zinc-900 shadow-sm"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
                onClick={() => setListFilter("submitted")}
              >
                <IconCheck className="size-4" />
                Iesnieguši
                <span className="text-xs text-zinc-500">{submittedClientCount}</span>
              </button>
              <button
                type="button"
                aria-pressed={listFilter === "pending"}
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${
                  listFilter === "pending"
                    ? "bg-white text-zinc-900 shadow-sm"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
                onClick={() => setListFilter("pending")}
              >
                <IconUsers className="size-4" />
                Nav iesnieguši
                <span className="text-xs text-zinc-500">{pendingClientCount}</span>
              </button>
            </div>

            <IconInput
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Meklēt pēc klienta numura, skaitītāja, adreses vai vārda"
              icon={<IconHash className="size-4" />}
              aria-label="Meklēt rādījumu sarakstā"
              maxLength={ADMIN_SUBMISSION_SEARCH_MAX_LENGTH}
            />

            {listFilter === "submitted" ? (
              <div
                className="inline-flex rounded-full bg-zinc-100 p-1"
                role="group"
                aria-label="Iesniegto rādījumu filtrs"
              >
                {(
                  [
                    ["all", "Visi"],
                    ["high", "Pārsniegtie"],
                    ["lower", "Mazāks kā iepriekšējais"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={highlightFilter === value}
                    className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${
                      highlightFilter === value
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                    onClick={() => setHighlightFilter(value)}
                  >
                    {label}
                    <span className="text-xs text-zinc-500">{highlightCounts[value]}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div
                className="inline-flex rounded-full bg-zinc-100 p-1"
                role="group"
                aria-label="Neiesniegto rādījumu filtrs"
              >
                {(
                  [
                    ["all", "Visi"],
                    ["missing", "Nav iesnieguši"],
                    ["partial", "Daļēji iesnieguši"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={pendingFilter === value}
                    className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${
                      pendingFilter === value
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                    onClick={() => setPendingFilter(value)}
                  >
                    {label}
                    <span className="text-xs text-zinc-500">{pendingCounts[value]}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {listFilter === "submitted" ? (
            <SubmissionGroup
              title="Iesnieguši"
              emptyText={
                highlightFilter === "high"
                  ? debouncedQuery
                    ? "Nav pārsniegto rādījumu, kas atbilst meklēšanai."
                    : "Nav pārsniegto rādījumu."
                  : highlightFilter === "lower"
                    ? debouncedQuery
                      ? "Nav mazāku rādījumu, kas atbilst meklēšanai."
                      : "Nav rādījumu, kas ir mazāki par iepriekšējo."
                    : debouncedQuery
                      ? "Nav iesniegušo klientu, kas atbilst meklēšanai."
                      : "Šim mēnesim vēl nav iesniegumu."
              }
              rows={submittedGroup.rows}
              total={submittedGroup.total}
              loadingMore={submittedGroup.loadingMore}
              searching={searching}
              consumptionLimits={state.settings}
              publicSiteUrl={state.publicSiteUrl}
              onLoadMore={loadMoreSubmitted}
            />
          ) : (
            <SubmissionGroup
              title="Nav iesnieguši"
              emptyText={
                pendingFilter === "partial"
                  ? debouncedQuery
                    ? "Nav daļēji iesniegušu klientu, kas atbilst meklēšanai."
                    : "Nav daļēji iesniegušu klientu."
                  : pendingFilter === "missing"
                    ? debouncedQuery
                      ? "Nav klientu bez iesnieguma, kas atbilst meklēšanai."
                      : "Nav klientu, kas nav iesnieguši rādījumus."
                    : debouncedQuery
                      ? "Nav neiesniegušo klientu, kas atbilst meklēšanai."
                      : "Visi klienti ir iesnieguši rādījumus."
              }
              rows={pendingGroup.rows}
              total={pendingGroup.total}
              loadingMore={pendingGroup.loadingMore}
              searching={searching}
              consumptionLimits={state.settings}
              publicSiteUrl={state.publicSiteUrl}
              onLoadMore={loadMorePending}
            />
          )}
        </>
      )}
    </div>
    </>
  );
}

function meterSubmissionDelta(
  row: AdminSubmissionBoardRow,
  meter: AdminSubmissionBoardRow["meters"][number],
): number | null {
  const submittedReading = row.submission?.readings[meter.id];
  const previousReading = meterPreviousMonthReading(row, meter);
  if (submittedReading === undefined || previousReading === undefined) {
    return null;
  }

  return submittedReading - previousReading;
}

function openClientReadingForm(publicToken: string, publicSiteUrl: string) {
  if (!publicToken) {
    return;
  }

  window.open(buildClientReadingUrl(publicToken, publicSiteUrl), "_blank", "noopener,noreferrer");
}

function SubmissionGroup({
  title,
  emptyText,
  rows,
  total,
  loadingMore,
  searching,
  consumptionLimits,
  publicSiteUrl,
  onLoadMore,
}: {
  title: string;
  emptyText: string;
  rows: AdminSubmissionBoardRow[];
  total: number;
  loadingMore: boolean;
  searching: boolean;
  consumptionLimits: ConsumptionLimits;
  publicSiteUrl: string;
  onLoadMore: () => void;
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const hasMore = rows.length < total;

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loadingMore || searching) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, onLoadMore, rows.length, searching]);

  return (
    <section className={cardClassName}>
      <h3 className="text-base font-semibold text-zinc-900">{title}</h3>
      {total === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">{emptyText}</p>
      ) : (
        <>
          <p className="mt-1 flex items-center gap-2 text-sm text-zinc-500">
            Rāda {rows.length} no {total}
            {searching ? (
              <>
                <IconSpinner className="size-3.5 shrink-0 animate-spin" />
                Ielādē...
              </>
            ) : null}
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className={tableClassName}>
              <thead>
                <tr className="text-left text-zinc-500">
                  <th className="px-3 py-2 font-medium">Klients</th>
                  <th className="px-3 py-2 font-medium">Adrese</th>
                  <th className="px-3 py-2 font-medium">Statuss</th>
                  <th className="px-3 py-2 font-medium">Avots</th>
                  <th className="px-3 py-2 font-medium">Skaitītāji</th>
                  <th className="px-3 py-2 font-medium">Darbības</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {rows.map((row) => (
                  <tr
                    key={row.client.id}
                    className={`align-top text-zinc-800 ${
                      submissionRowHasHighConsumption(row, consumptionLimits)
                        ? "bg-red-100"
                        : submissionRowHasLowerReading(row)
                          ? "bg-yellow-100"
                          : ""
                    }`}
                  >
                    <td className="px-3 py-3">
                      {row.client.name ? (
                        <span className="block font-medium text-zinc-900">{row.client.name}</span>
                      ) : null}
                      <span className={row.client.name ? "block text-zinc-500" : "font-medium"}>
                        {row.client.clientNumber}
                      </span>
                    </td>
                    <td className="px-3 py-3">{row.client.address}</td>
                    <td className="px-3 py-3">
                      <span className={statusBadgeClassName(row.submitted)}>
                        {row.submitted
                          ? "Iesniegts"
                          : row.partial
                            ? "Daļēji iesniegts"
                            : "Nav iesniegts"}
                      </span>
                      {row.submission ? (
                        <p className="mt-1 text-xs text-zinc-500">
                          {formatDateTimeDisplay(row.submission.submittedAt)}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3">
                      {row.submission
                        ? submissionSourceSummary(
                            row.submission.sources,
                            row.meters
                              .filter((meter) => row.submission?.readings[meter.id] !== undefined)
                              .map((meter) => meter.id),
                          ) || "—"
                        : "—"}
                    </td>
                    <td className="px-3 py-3">
                      <ul className="space-y-2">
                        {row.meters.map((meter) => {
                          const submittedReading = row.submission?.readings[meter.id];
                          const previousReading = meterPreviousMonthReading(row, meter);
                          const previousReadingLabel =
                            previousReading !== undefined ? formatReading(previousReading) : "—";
                          const consumption = meterSubmissionConsumption(row, meter);
                          const delta = meterSubmissionDelta(row, meter);
                          const sourceLabel = readingSourceLabel(
                            row.submission?.sources?.[meter.id],
                          );
                          const highConsumption = isHighConsumption(
                            consumption,
                            consumptionLimitForClient(row.client.name, consumptionLimits),
                          );
                          const lowerReading = meterReadingIsLower(row, meter);

                          return (
                            <li
                              key={meter.id}
                              className={`rounded px-1 text-xs ${
                                highConsumption
                                  ? "font-medium text-red-700"
                                  : lowerReading
                                    ? "bg-yellow-100 font-medium text-yellow-900"
                                    : ""
                              }`}
                            >
                              <span
                                className={`font-medium ${
                                  highConsumption ? "text-red-700" : "text-zinc-900"
                                }`}
                              >
                                {meter.number}
                              </span>
                              {" · "}
                              {METER_TYPE_LABELS[meter.type]}
                              {submittedReading !== undefined ? (
                                <>
                                  {" - "}
                                  {formatReading(submittedReading)} ({previousReadingLabel})
                                  {" - "}
                                  {delta !== null
                                    ? `${formatReading(delta)} m³`
                                    : "— m³"}
                                  {sourceLabel ? ` - ${sourceLabel}` : ""}
                                </>
                              ) : (
                                <>
                                  {" - "}({previousReadingLabel})
                                  {row.partial ? " - nav iesniegts" : ""}
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </td>
                    <td className="px-3 py-3">
                      <TooltipIconButton
                        tooltip="Atvērt klienta rādījumu formu"
                        icon={<IconLink />}
                        variant="secondary"
                        disabled={!row.client.publicToken}
                        onClick={() => openClientReadingForm(row.client.publicToken, publicSiteUrl)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasMore ? (
            <div ref={sentinelRef} className="mt-4 flex justify-center">
              <button
                type="button"
                className={secondaryButtonClassName}
                disabled={loadingMore}
                onClick={onLoadMore}
              >
                {loadingMore ? <IconSpinner /> : null}
                {loadingMore ? "Ielādē..." : "Rādīt vairāk"}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
