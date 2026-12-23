"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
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
import {
  IconAngleLeft,
  IconDownload,
  IconHome,
  IconSend,
  IconSpinner,
} from "@/app/components/ui/icons";
import { runPendingAction } from "@/app/lib/run-pending-action";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import {
  calculateConsumption,
  formatMonthLabel,
  formatMonthNameNominative,
  formatReading,
  getCurrentMonthKey,
  shiftMonthKey,
  METER_TYPE_LABELS,
} from "@/app/lib/utility/helpers";
import { formatDateTimeDisplay } from "@/app/lib/format-date";
import { downloadReadingsCsv } from "@/app/lib/utility/readings-csv";
import {
  readingSourceLabel,
  submissionSourceSummary,
} from "@/app/lib/utility/reading-source";
import {
  ADMIN_SUBMISSION_PAGE_SIZE,
  type AdminSubmissionBoardRow,
  type AdminSubmissionBoardSummary,
  type AdminSubmissionBoardView,
  type AdminSubmissionGroup,
  type AdminSubmissionGroupPage,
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
  };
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
  const { csrfToken, state } = useAdminData();
  const canSendReport = Boolean(state.settings.readingsReportEmail.trim());
  const currentMonth = getCurrentMonthKey();
  const [selectedMonth, setSelectedMonth] = useState(initialMonth ?? currentMonth);
  const [pendingAction, setPendingAction] = useState<"csv" | "send" | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [reportLastSentAt, setReportLastSentAt] = useState<string | null>(null);
  const [reportStatusLoaded, setReportStatusLoaded] = useState(false);
  const [summary, setSummary] = useState<AdminSubmissionBoardSummary | null>(
    initialBoard?.summary ?? null,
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
  const loadingMoreRef = useRef({ submitted: false, pending: false });
  const [useServerBoard, setUseServerBoard] = useState(Boolean(initialBoard && initialMonth));
  const previousMonthKey = shiftMonthKey(selectedMonth, -1);
  const previousMonthLabel = formatMonthNameNominative(previousMonthKey);
  const isCurrentMonth = selectedMonth === currentMonth;
  const isBusy = pendingAction !== null;
  const boardReady = summaryMonth === selectedMonth && summary !== null;
  const submittedMeterCount = boardReady ? summary.submittedMeterCount : 0;
  const meterCount = boardReady ? summary.meterCount : 0;
  const clientCount = boardReady ? summary.clientCount : 0;
  const submittedClientCount = boardReady ? summary.submittedClientCount : 0;

  const loadMoreGroup = useCallback(
    async (group: AdminSubmissionGroup) => {
      if (loadingMoreRef.current[group]) {
        return;
      }

      const current = group === "submitted" ? submittedGroup : pendingGroup;
      if (current.rows.length >= current.total) {
        return;
      }

      const setGroup = group === "submitted" ? setSubmittedGroup : setPendingGroup;
      loadingMoreRef.current[group] = true;
      setGroup((value) => ({ ...value, loadingMore: true }));

      try {
        const params = new URLSearchParams({
          month: selectedMonth,
          group,
          offset: String(current.rows.length),
          limit: String(ADMIN_SUBMISSION_PAGE_SIZE),
        });
        const response = await fetch(`/api/admin/submissions?${params.toString()}`);
        const json = (await response.json()) as SubmissionGroupResponse;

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
        setFeedback({
          message: "Neizdevās ielādēt nākamos ierakstus.",
          variant: "error",
        });
        setGroup((value) => ({ ...value, loadingMore: false }));
      } finally {
        loadingMoreRef.current[group] = false;
      }
    },
    [pendingGroup, selectedMonth, submittedGroup],
  );

  const loadMoreSubmitted = useCallback(() => {
    void loadMoreGroup("submitted");
  }, [loadMoreGroup]);
  const loadMorePending = useCallback(() => {
    void loadMoreGroup("pending");
  }, [loadMoreGroup]);

  useEffect(() => {
    if (useServerBoard && selectedMonth === initialMonth) {
      return;
    }

    let ignore = false;
    const month = selectedMonth;

    void fetch(
      `/api/admin/submissions?month=${encodeURIComponent(month)}&limit=${ADMIN_SUBMISSION_PAGE_SIZE}`,
    )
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
          setSummaryMonth(month);
          setSubmittedGroup(EMPTY_GROUP);
          setPendingGroup(EMPTY_GROUP);
          setFeedback({ message, variant: "error" });
          return;
        }

        setBoardError(null);
        setSummary(json.data.summary);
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
      })
      .catch(() => {
        if (ignore) {
          return;
        }
        const message = "Neizdevās ielādēt rādījumus.";
        setBoardError(message);
        setSummary(null);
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

  function selectMonth(month: string) {
    setUseServerBoard(false);
    setSelectedMonth(month);
  }

  async function handleDownloadCsv() {
    await runPendingAction("csv", setPendingAction, async () => {
      const response = await fetch(
        `/api/admin/submissions/csv?month=${encodeURIComponent(selectedMonth)}`,
      );

      if (!response.ok) {
        const json = (await response.json().catch(() => null)) as { message?: string } | null;
        setFeedback({
          message: json?.message || "Neizdevās sagatavot CSV.",
          variant: "error",
        });
        return;
      }

      const csv = await response.text();
      downloadReadingsCsv(`radijumi-${selectedMonth}.csv`, csv.replace(/^\uFEFF/, ""));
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
            <button
              type="button"
              className={secondaryButtonClassName}
              disabled={isBusy || showMonthLoading}
              onClick={() => selectMonth(previousMonthKey)}
            >
              <IconAngleLeft />
              {previousMonthLabel}
            </button>
            {!isCurrentMonth ? (
              <button
                type="button"
                className={secondaryButtonClassName}
                disabled={isBusy || showMonthLoading}
                onClick={() => selectMonth(currentMonth)}
              >
                <IconHome />
                Šis mēnesis
              </button>
            ) : null}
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
          <p className="text-sm text-zinc-500">Ielādējam rādījumu sarakstus…</p>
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
          <SubmissionGroup
            title="Iesnieguši"
            emptyText="Šim mēnesim vēl nav iesniegumu."
            rows={submittedGroup.rows}
            total={submittedGroup.total}
            loadingMore={submittedGroup.loadingMore}
            onLoadMore={loadMoreSubmitted}
          />

          <SubmissionGroup
            title="Nav iesnieguši"
            emptyText="Visi klienti ir iesnieguši rādījumus."
            rows={pendingGroup.rows}
            total={pendingGroup.total}
            loadingMore={pendingGroup.loadingMore}
            onLoadMore={loadMorePending}
          />
        </>
      )}
    </div>
    </>
  );
}

function SubmissionGroup({
  title,
  emptyText,
  rows,
  total,
  loadingMore,
  onLoadMore,
}: {
  title: string;
  emptyText: string;
  rows: AdminSubmissionBoardRow[];
  total: number;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const hasMore = rows.length < total;

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loadingMore) {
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
  }, [hasMore, loadingMore, onLoadMore, rows.length]);

  return (
    <section className={cardClassName}>
      <h3 className="text-base font-semibold text-zinc-900">{title}</h3>
      {total === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">{emptyText}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-zinc-500">
            Rāda {rows.length} no {total}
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
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {rows.map((row) => (
                  <tr key={row.client.id} className="align-top text-zinc-800">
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
                          const baselineReading =
                            row.submission?.previousReadings?.[meter.id] ?? meter.baselineReading;
                          const consumption =
                            submittedReading === undefined || baselineReading === undefined
                              ? null
                              : calculateConsumption(baselineReading, submittedReading);

                          return (
                            <li key={meter.id} className="text-xs">
                              <span className="font-medium text-zinc-900">
                                {meter.number}
                              </span>{" "}
                              · {METER_TYPE_LABELS[meter.type]}
                              {submittedReading !== undefined ? (
                                <>
                                  {" "}
                                  · rādījums {formatReading(submittedReading)} · patēriņš{" "}
                                  {consumption !== null ? `${formatReading(consumption)} m³` : "— m³"}
                                  {readingSourceLabel(row.submission?.sources?.[meter.id])
                                    ? ` · ${readingSourceLabel(row.submission?.sources?.[meter.id])}`
                                    : ""}
                                </>
                              ) : row.partial ? (
                                <> · nav iesniegts</>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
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
