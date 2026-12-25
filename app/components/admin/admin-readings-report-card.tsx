"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import { ActionButton } from "@/app/components/ui/action-button";
import { FeedbackToast, type FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import { cardClassName, labelClassName, modalFooterClassName } from "@/app/components/ui/form-styles";
import { IconInput, PasswordInput } from "@/app/components/ui/icon-input";
import {
  IconCalendar,
  IconClock,
  IconCopy,
  IconEye,
  IconLink,
  IconMail,
  IconSave,
  IconX,
} from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { useModalKeyboard } from "@/app/components/ui/use-modal-keyboard";
import { runPendingAction } from "@/app/lib/run-pending-action";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import { publicSitePath } from "@/app/lib/settings/types";

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

type ReportStatus = {
  lastSentAt: string | null;
  lastError: string;
  cronUrl?: string;
  cronAuthorization?: string;
};

type ReportDraft = {
  email: string;
  day: string;
  time: string;
};

type ReportEmailPreview = {
  subject: string;
  html: string;
  monthLabel: string;
};

function draftFromSettings(settings: {
  readingsReportEmail: string;
  readingsReportSendDay: number | null;
  readingsReportSendTime: string;
}): ReportDraft {
  return {
    email: settings.readingsReportEmail,
    day: settings.readingsReportSendDay ? String(settings.readingsReportSendDay) : "",
    time: settings.readingsReportSendTime,
  };
}

function sanitizeDayInput(value: string): string {
  return value.replace(/[^\d]/g, "").slice(0, 2);
}

function parseDayInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const day = Number(trimmed);
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return null;
  }
  return day;
}

function sanitizeTimeInput(value: string): string {
  const digits = value.replace(/[^\d]/g, "").slice(0, 4);
  if (digits.length <= 2) {
    return digits;
  }
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

function isValidTime(value: string): boolean {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match) {
    return false;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

function ReportEmailPreviewModal({
  preview,
  onClose,
}: {
  preview: ReportEmailPreview;
  onClose: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const { requestBackdropClose } = useModalKeyboard({
    formRef,
    hasUnsavedChanges: false,
    onClose,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onClick={requestBackdropClose}
    >
      <div
        className="flex h-[min(90vh,820px)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="readings-report-preview-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 px-6 pt-6">
          <div>
            <h3 id="readings-report-preview-title" className="text-base font-semibold text-zinc-900">
              E-pasta dizains
            </h3>
            <p className="mt-1 text-sm text-zinc-500">{preview.subject}</p>
            <p className="mt-1 text-xs text-zinc-500">Priekšskatījums mēnesim: {preview.monthLabel}</p>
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
        <div className="min-h-0 flex-1 px-6 py-5">
          <iframe
            title="Atskaites e-pasta HTML priekšskatījums"
            sandbox=""
            srcDoc={preview.html}
            className="h-full w-full rounded-lg border border-zinc-200 bg-zinc-100"
          />
        </div>
        <form ref={formRef} onSubmit={(event) => event.preventDefault()}>
          <div className={modalFooterClassName}>
            <ActionButton type="button" variant="secondary" icon={<IconX />} onClick={onClose}>
              Aizvērt
            </ActionButton>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AdminReadingsReportCard() {
  const { state, updateSettings, csrfToken } = useAdminData();
  const [draft, setDraft] = useState(() => draftFromSettings(state.settings));
  const [status, setStatus] = useState<ReportStatus | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [preview, setPreview] = useState<ReportEmailPreview | null>(null);
  const [pendingAction, setPendingAction] = useState<"save" | "preview" | null>(null);
  const isBusy = pendingAction !== null;
  const saved = draftFromSettings(state.settings);
  const isDirty =
    draft.email !== saved.email ||
    draft.day !== saved.day ||
    draft.time !== saved.time;
  const cronUrl = publicSitePath(state.publicSiteUrl, "/api/cron/readings-report");
  const cronAuthorization = status?.cronAuthorization ?? "";

  const loadStatus = useCallback(async () => {
    const response = await fetch("/api/admin/readings-report", {
      headers: adminMutationHeaders(csrfToken),
    });
    const json = (await response.json()) as {
      success?: boolean;
      message?: string;
      data?: ReportStatus;
    };
    if (!response.ok || !json.success || !json.data) {
      throw new Error(json.message || "Neizdevās nolasīt atskaites iestatījumus.");
    }
    setStatus(json.data);
  }, [csrfToken]);

  useEffect(() => {
    let ignore = false;

    void (async () => {
      try {
        const response = await fetch("/api/admin/readings-report", {
          headers: adminMutationHeaders(csrfToken),
        });
        const json = (await response.json()) as {
          success?: boolean;
          message?: string;
          data?: ReportStatus;
        };

        if (ignore) {
          return;
        }

        if (!response.ok || !json.success || !json.data) {
          setFeedback({
            message: json.message || "Neizdevās nolasīt atskaites iestatījumus.",
            variant: "error",
          });
          return;
        }

        setStatus(json.data);
      } catch (error) {
        if (ignore) {
          return;
        }

        setFeedback({
          message:
            error instanceof Error ? error.message : "Neizdevās nolasīt atskaites iestatījumus.",
          variant: "error",
        });
      }
    })();

    return () => {
      ignore = true;
    };
  }, [csrfToken]);

  async function copyText(value: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback({ message: successMessage, variant: "success" });
    } catch {
      setFeedback({ message: "Neizdevās nokopēt.", variant: "error" });
    }
  }

  async function openPreview() {
    await runPendingAction("preview", setPendingAction, async () => {
      const params = new URLSearchParams({ preview: "1" });

      const response = await fetch(`/api/admin/readings-report?${params.toString()}`, {
        headers: adminMutationHeaders(csrfToken),
      });
      const json = (await response.json()) as {
        success?: boolean;
        message?: string;
        data?: ReportEmailPreview;
      };
      if (!response.ok || !json.success || !json.data?.html) {
        setFeedback({
          message: json.message || "Neizdevās atvērt e-pasta dizainu.",
          variant: "error",
        });
        return;
      }

      setPreview({
        subject: json.data.subject,
        html: json.data.html,
        monthLabel: json.data.monthLabel,
      });
    });
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runPendingAction("save", setPendingAction, async () => {
      const email = draft.email.trim();
      const day = parseDayInput(draft.day);
      const time = draft.time.trim();

      if (email || day !== null || time || draft.day.trim()) {
        if (!email) {
          setFeedback({ message: "Ievadiet e-pastu, uz kuru sūtīt atskaiti.", variant: "error" });
          return;
        }
        if (day === null) {
          setFeedback({ message: "Ievadiet mēneša dienu no 1 līdz 31.", variant: "error" });
          return;
        }
        if (!isValidTime(time)) {
          setFeedback({ message: "Ievadiet laiku formātā HH:MM.", variant: "error" });
          return;
        }
      }

      const result = await updateSettings({
        readingsReportEmail: email,
        readingsReportSendDay: day,
        readingsReportSendTime: time,
      });

      if (!result.ok) {
        setFeedback({ message: result.message, variant: "error" });
        return;
      }

      setDraft(draftFromSettings(result.data));
      await loadStatus().catch(() => undefined);
      setFeedback({ message: "Atskaites iestatījumi saglabāti.", variant: "success" });
    });
  }

  return (
    <>
      <section className={`${cardClassName} space-y-4`}>
      <div>
        <h2 className="text-base font-semibold text-zinc-900">Atskaites nosūtīšana</h2>
        <p className="mt-1 text-sm text-zinc-500">
          Katru mēnesi tikai norādītajā dienā, sākot no norādītā laika, sistēma nosūta šī mēneša
          rādījumu CSV failu uz šo e-pastu. Diena un laiks ir pēc Rīgas laika. Ja šī diena šajā
          mēnesī jau ir pagājusi, nākamā atskaite aiziet nākamajā mēnesī. Ja mēnesī šīs dienas nav,
          atskaite aiziet mēneša pēdējā dienā. Vēstule izmanto to pašu vizuālo dizainu, ko var
          apskatīt šeit.
        </p>
      </div>

      <form onSubmit={(event) => void handleSave(event)} className="space-y-4">
        <div>
          <label htmlFor="readings-report-email" className={labelClassName}>
            E-pasts
          </label>
          <IconInput
            id="readings-report-email"
            type="email"
            value={draft.email}
            onChange={(event) => setDraft((current) => ({ ...current, email: event.target.value }))}
            placeholder="atskaite@piemers.lv"
            maxLength={320}
            icon={<IconMail className="size-4" />}
            wrapperClassName="mt-1"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="readings-report-day" className={labelClassName}>
              Mēneša diena
            </label>
            <IconInput
              id="readings-report-day"
              value={draft.day}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  day: sanitizeDayInput(event.target.value),
                }))
              }
              placeholder="1–31"
              inputMode="numeric"
              maxLength={2}
              icon={<IconCalendar className="size-4" />}
              wrapperClassName="mt-1"
            />
          </div>
          <div>
            <label htmlFor="readings-report-time" className={labelClassName}>
              Laiks
            </label>
            <IconInput
              id="readings-report-time"
              value={draft.time}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  time: sanitizeTimeInput(event.target.value),
                }))
              }
              placeholder="HH:MM"
              inputMode="numeric"
              icon={<IconClock className="size-4" />}
              wrapperClassName="mt-1"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <ActionButton
            type="button"
            variant="secondary"
            loading={pendingAction === "preview"}
            disabled={isBusy}
            icon={<IconEye />}
            onClick={() => void openPreview()}
          >
            Apskatīt dizainu
          </ActionButton>
          <ActionButton
            type="submit"
            variant="primary"
            loading={pendingAction === "save"}
            disabled={!isDirty || isBusy}
            icon={<IconSave />}
          >
            Saglabāt
          </ActionButton>
        </div>
      </form>

      <div className="space-y-3 border-t border-zinc-100 pt-4">
        <div>
          <label htmlFor="readings-report-cron-url" className={labelClassName}>
            cron-job.org adrese
          </label>
          <div className="mt-1 flex items-center gap-2">
            <IconInput
              id="readings-report-cron-url"
              readOnly
              value={cronUrl}
              icon={<IconLink className="size-4" />}
              wrapperClassName="min-w-0 flex-1"
            />
            <TooltipIconButton
              tooltip="Kopēt adresi"
              icon={<IconCopy />}
              onClick={() => void copyText(cronUrl, "Adrese nokopēta.")}
            />
          </div>
        </div>
        {cronAuthorization ? (
          <div>
            <label htmlFor="readings-report-cron-auth" className={labelClassName}>
              Kopēt uz cron-job.org galveni Authorization
            </label>
            <div className="mt-1 flex items-center gap-2">
              <PasswordInput
                id="readings-report-cron-auth"
                readOnly
                autoComplete="off"
                value={cronAuthorization}
                wrapperClassName="min-w-0 flex-1"
              />
              <TooltipIconButton
                tooltip="Kopēt galveni"
                icon={<IconCopy />}
                onClick={() => void copyText(cronAuthorization, "Galvene nokopēta.")}
              />
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Šeit neko neraksti. Nokopē vērtību un ielīmē cron-job.org.
            </p>
          </div>
        ) : (
          <p className="text-sm text-zinc-600">
            Šeit nekas nav jāievada. cron-job.org papildu iestatījumos pievieno galveni ar
            nosaukumu Authorization. Vērtība ir Bearer un servera CRON_SECRET, tā pati, kas
            pārējiem cron uzdevumiem.
          </p>
        )}
        <p className="text-xs text-zinc-500">
          cron-job.org izveido uzdevumu ar šo adresi. Grafiks: katru minūti. Metode: GET. Atskaite
          aiziet tikai norādītajā mēneša dienā, sākot no norādītā laika. Ja diena jau ir pagājusi,
          cron gaida nākamo mēnesi.
        </p>
        {status?.lastError ? <p className="text-sm text-red-600">{status.lastError}</p> : null}
      </div>

      {feedback ? (
        <FeedbackToast
          message={feedback.message}
          variant={feedback.variant}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}
      </section>
      {preview ? <ReportEmailPreviewModal preview={preview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}
