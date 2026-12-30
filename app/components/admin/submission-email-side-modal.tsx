"use client";

import { useEffect, useState } from "react";
import { IconSpinner, IconX } from "@/app/components/ui/icons";
import { tableClassName } from "@/app/components/ui/form-styles";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { formatDateTimeDisplay } from "@/app/lib/format-date";
import { formatReading, METER_TYPE_LABELS } from "@/app/lib/utility/helpers";
import { stripQuotedEmailReply } from "@/app/lib/utility/parse-meter-email";
import {
  meterPreviousMonthReading,
  meterSubmissionConsumption,
  type AdminSubmissionBoardRow,
} from "@/app/lib/utility/submission-board";

type SubmissionEmail = {
  id: string;
  subject: string;
  fromAddress: string;
  receivedAt: string | null;
  fetchedAt: string;
  bodyText: string;
};

type SubmissionEmailSideModalProps = {
  row: AdminSubmissionBoardRow;
  onClose: () => void;
};

export function SubmissionEmailSideModal({ row, onClose }: SubmissionEmailSideModalProps) {
  const [emails, setEmails] = useState<SubmissionEmail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let ignore = false;

    void fetch(`/api/admin/submissions/email?clientId=${encodeURIComponent(row.client.id)}`)
      .then(async (response) => {
        const json = (await response.json()) as {
          success?: boolean;
          message?: string;
          data?: { emails?: SubmissionEmail[] };
        };
        return { response, json };
      })
      .then(({ response, json }) => {
        if (ignore) {
          return;
        }
        if (!response.ok || !json.success) {
          setError(json.message || "Neizdevās ielādēt e-pastu.");
          setEmails([]);
          return;
        }
        setEmails(json.data?.emails ?? []);
      })
      .catch(() => {
        if (!ignore) {
          setError("Neizdevās ielādēt e-pastu.");
          setEmails([]);
        }
      })
      .finally(() => {
        if (!ignore) {
          setLoading(false);
        }
      });

    return () => {
      ignore = true;
    };
  }, [row.client.id]);

  const title = row.client.name || row.client.clientNumber;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="presentation"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-xl flex-col border-l border-zinc-200 bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="submission-email-side-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-100 px-6 py-5">
          <div className="min-w-0">
            <h3
              id="submission-email-side-modal-title"
              className="break-words text-base font-semibold text-zinc-900"
            >
              E-pasta iesniegums
            </h3>
            <p className="mt-1 break-words text-sm text-zinc-500">{title}</p>
            <p className="mt-1 text-sm text-zinc-500">{row.client.clientNumber}</p>
          </div>
          <TooltipIconButton
            tooltip="Aizvērt"
            icon={<IconX className="size-4" />}
            variant="none"
            tooltipPlacement="bottom"
            className="shrink-0"
            onClick={onClose}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="overflow-x-auto">
            <table className={tableClassName}>
              <thead>
                <tr className="text-left text-zinc-500">
                  <th className="px-3 py-2 font-medium">Skaitītājs</th>
                  <th className="px-3 py-2 font-medium">Iepriekšējais</th>
                  <th className="px-3 py-2 font-medium">Esošais</th>
                  <th className="px-3 py-2 font-medium">Patēriņš</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {row.meters.map((meter) => {
                  const submittedReading = row.submission?.readings[meter.id];
                  const previousReading = meterPreviousMonthReading(row, meter);
                  const consumption = meterSubmissionConsumption(row, meter);

                  return (
                    <tr key={meter.id} className="align-top text-zinc-800">
                      <td className="px-3 py-3">
                        <span className="block font-medium text-zinc-900">{meter.number}</span>
                        <span className="block text-xs text-zinc-500">
                          {METER_TYPE_LABELS[meter.type]}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {previousReading !== undefined ? formatReading(previousReading) : "—"}
                      </td>
                      <td className="px-3 py-3">
                        {submittedReading !== undefined ? formatReading(submittedReading) : "—"}
                      </td>
                      <td className="px-3 py-3">
                        {consumption !== null ? `${formatReading(consumption)} m³` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-6 space-y-4">
            <h4 className="text-sm font-semibold text-zinc-900">E-pasta teksts</h4>
            {loading ? (
              <p className="flex items-center gap-2 text-sm text-zinc-500">
                <IconSpinner className="size-4 shrink-0 animate-spin" />
                Ielādē e-pastu...
              </p>
            ) : error ? (
              <p className="text-sm text-zinc-500">{error}</p>
            ) : emails.length === 0 ? (
              <p className="text-sm text-zinc-500">E-pasta teksts nav pieejams.</p>
            ) : (
              emails.map((email) => {
                const receivedLabel = email.receivedAt
                  ? formatDateTimeDisplay(email.receivedAt)
                  : formatDateTimeDisplay(email.fetchedAt);
                const bodyText =
                  stripQuotedEmailReply(email.bodyText) ||
                  email.subject.trim() ||
                  "E-pasta teksts nav pieejams.";

                return (
                  <article
                    key={email.id}
                    className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3"
                  >
                    <p className="break-words text-sm font-medium text-zinc-900">
                      {email.subject || "(bez tēmas)"}
                    </p>
                    <p className="mt-1 break-all text-sm text-zinc-500">
                      {email.fromAddress || "Nezināms sūtītājs"}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">{receivedLabel}</p>
                    <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-sm leading-6 text-zinc-700">
                      {bodyText}
                    </pre>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
