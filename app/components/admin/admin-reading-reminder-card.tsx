"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import { ActionButton } from "@/app/components/ui/action-button";
import { ConfirmCloseDialog } from "@/app/components/ui/confirm-close-dialog";
import { FeedbackToast, type FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import { cardClassName, labelClassName, statusBadgeClassName } from "@/app/components/ui/form-styles";
import { IconInput, PasswordInput } from "@/app/components/ui/icon-input";
import { IconCopy, IconHash, IconLink, IconMail, IconSave, IconSend } from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { formatDateTimeDisplay } from "@/app/lib/format-date";
import { runPendingAction } from "@/app/lib/run-pending-action";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import {
  READING_REMINDER_DEFAULT_BATCH_SIZE,
  READING_REMINDER_DEFAULT_INTERVAL_MINUTES,
  READING_REMINDER_MAX_BATCH_SIZE,
  READING_REMINDER_MAX_INTERVAL_MINUTES,
} from "@/app/lib/utility/reading-reminder-settings";

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

type ReminderStatus = {
  month: string;
  windowOpen: boolean;
  windowMessage: string;
  enabled: boolean;
  batchSize: number;
  intervalMinutes: number;
  lastRunAt: string | null;
  lastError: string;
  nextRunAt: string | null;
  sentCount: number;
  pendingCount: number;
  stoppedCount: number;
  cronUrl?: string;
  cronAuthorization?: string;
};

type ReminderDraft = {
  enabled: boolean;
  batchSize: number;
  intervalMinutes: number;
};

const countFormat = new Intl.NumberFormat("lv-LV");
const CRON_URL_FALLBACK = "https://skaititajilimbazusiltums.lv/api/cron/reading-reminders";

function draftFromSettings(settings: {
  readingReminderEnabled: boolean;
  readingReminderBatchSize: number;
  readingReminderIntervalMinutes: number;
}): ReminderDraft {
  return {
    enabled: settings.readingReminderEnabled,
    batchSize: settings.readingReminderBatchSize,
    intervalMinutes: settings.readingReminderIntervalMinutes,
  };
}

function clampBatch(value: number): number {
  if (!Number.isFinite(value)) {
    return READING_REMINDER_DEFAULT_BATCH_SIZE;
  }

  return Math.min(READING_REMINDER_MAX_BATCH_SIZE, Math.max(1, Math.trunc(value)));
}

function clampInterval(value: number): number {
  if (!Number.isFinite(value)) {
    return READING_REMINDER_DEFAULT_INTERVAL_MINUTES;
  }

  return Math.min(READING_REMINDER_MAX_INTERVAL_MINUTES, Math.max(1, Math.trunc(value)));
}

export function AdminReadingReminderCard() {
  const { state, updateSettings, csrfToken } = useAdminData();
  const [draft, setDraft] = useState(() => draftFromSettings(state.settings));
  const [status, setStatus] = useState<ReminderStatus | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [pendingAction, setPendingAction] = useState<"save" | "send" | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const isBusy = pendingAction !== null;
  const saved = draftFromSettings(state.settings);
  const isDirty =
    draft.enabled !== saved.enabled ||
    draft.batchSize !== saved.batchSize ||
    draft.intervalMinutes !== saved.intervalMinutes;
  const sendCount = Math.min(saved.batchSize, status?.pendingCount ?? saved.batchSize);
  const cronUrl = status?.cronUrl || CRON_URL_FALLBACK;
  const cronAuthorization = status?.cronAuthorization ?? "";
  const canSend =
    !isDirty &&
    saved.enabled &&
    Boolean(status?.windowOpen) &&
    (status?.pendingCount ?? 0) > 0 &&
    !isBusy;

  const loadStatus = useCallback(async () => {
    const response = await fetch("/api/admin/reading-reminders", {
      headers: adminMutationHeaders(csrfToken),
    });
    const json = (await response.json()) as { success?: boolean; message?: string; data?: ReminderStatus };
    if (!response.ok || !json.success || !json.data) {
      throw new Error(json.message || "Neizdevās nolasīt atgādinājumu rindu.");
    }

    setStatus(json.data);
  }, [csrfToken]);

  useEffect(() => {
    let ignore = false;

    void (async () => {
      try {
        const response = await fetch("/api/admin/reading-reminders", {
          headers: adminMutationHeaders(csrfToken),
        });
        const json = (await response.json()) as {
          success?: boolean;
          message?: string;
          data?: ReminderStatus;
        };

        if (ignore) {
          return;
        }

        if (!response.ok || !json.success || !json.data) {
          setFeedback({
            message: json.message || "Neizdevās nolasīt atgādinājumu rindu.",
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
          message: error instanceof Error ? error.message : "Neizdevās nolasīt atgādinājumu rindu.",
          variant: "error",
        });
      }
    })();

    return () => {
      ignore = true;
    };
  }, [csrfToken]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runPendingAction("save", setPendingAction, async () => {
      const result = await updateSettings({
        readingReminderEnabled: draft.enabled,
        readingReminderBatchSize: draft.batchSize,
        readingReminderIntervalMinutes: draft.intervalMinutes,
      });

      if (!result.ok) {
        setFeedback({ message: result.message, variant: "error" });
        return;
      }

      setDraft(draftFromSettings(result.data));
      setFeedback({ message: "Atgādinājumu iestatījumi saglabāti.", variant: "success" });
      await loadStatus().catch(() => undefined);
    });
  }

  async function handleSend() {
    await runPendingAction("send", setPendingAction, async () => {
      const response = await fetch("/api/admin/reading-reminders", {
        method: "POST",
        headers: adminMutationHeaders(csrfToken),
      });
      const json = (await response.json()) as {
        success?: boolean;
        message?: string;
        data?: { outcome?: string; failed?: number };
      };

      if (!response.ok || !json.success) {
        setFeedback({
          message: json.message || "Neizdevās nosūtīt atgādinājumu porciju.",
          variant: "error",
        });
        return;
      }

      const failed = json.data?.failed ?? 0;
      setFeedback({
        message: json.message || "Porcija pabeigta.",
        variant: json.data?.outcome === "skipped" || failed > 0 ? "warning" : "success",
      });
      await loadStatus().catch(() => undefined);
    });
  }

  async function copyText(value: string, message: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback({ message, variant: "success" });
    } catch {
      setFeedback({ message: "Neizdevās nokopēt.", variant: "error" });
    }
  }

  return (
    <section className={`${cardClassName} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-zinc-900">Rādījumu atgādinājumi</h2>
            <span className={statusBadgeClassName(saved.enabled && Boolean(status?.windowOpen))}>
              {saved.enabled ? (status?.windowOpen ? "Ieslēgts" : "Gaida periodu") : "Izslēgts"}
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            E-pasti sākas tajā dienā, kad pēc iestatījuma «Rādījumus drīkst nodot pēdējās mēneša
            dienas» rādījumus drīkst nodot. Pirms tam neviens e-pasts netiek sūtīts. Katram līguma
            numuram aiziet sava vēstule. Klienti bez e-pasta un tie, kuri šomēnes jau nodevuši visus
            skaitītājus, tiek izlaisti.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={draft.enabled}
          aria-label="Sūtīt rādījumu atgādinājumus"
          disabled={isBusy}
          onClick={() => setDraft((current) => ({ ...current, enabled: !current.enabled }))}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            draft.enabled ? "bg-emerald-600" : "bg-zinc-300"
          }`}
        >
          <span
            className={`absolute top-0.5 size-5 rounded-full bg-white transition-transform ${
              draft.enabled ? "left-5" : "left-0.5"
            }`}
          />
        </button>
      </div>

      <form onSubmit={(event) => void handleSave(event)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="reading-reminder-batch" className={labelClassName}>
              E-pasti vienā porcijā
            </label>
            <IconInput
              id="reading-reminder-batch"
              type="number"
              min={1}
              max={READING_REMINDER_MAX_BATCH_SIZE}
              step={1}
              inputMode="numeric"
              value={draft.batchSize}
              onChange={(event) =>
                setDraft((current) => ({ ...current, batchSize: clampBatch(Number(event.target.value)) }))
              }
              icon={<IconMail className="size-4" />}
              wrapperClassName="mt-1 max-w-xs"
            />
          </div>
          <div>
            <label htmlFor="reading-reminder-interval" className={labelClassName}>
              Minūtes starp porcijām
            </label>
            <IconInput
              id="reading-reminder-interval"
              type="number"
              min={1}
              max={READING_REMINDER_MAX_INTERVAL_MINUTES}
              step={1}
              inputMode="numeric"
              value={draft.intervalMinutes}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  intervalMinutes: clampInterval(Number(event.target.value)),
                }))
              }
              icon={<IconHash className="size-4" />}
              wrapperClassName="mt-1 max-w-xs"
            />
          </div>
        </div>

        <p className="text-xs text-zinc-500">
          Resend noklusējums ir 10 pieprasījumi sekundē. Ieteikums maksas plānam ir 10 e-pasti ik
          pēc 1 minūtes: porcija aizņem dažas sekundes, un sistēma pēc tam atpūšas. Bezmaksas plāns
          ir 100 e-pasti dienā, tāpēc tur pietiek ar mazāku tempu, piemēram 10 ik pēc 180 minūtēm.
          Plānotājs var izsaukt adresi katru minūti. Ātrāk par iestatīto intervālu jauna porcija
          netiek sūtīta.
        </p>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <ActionButton
            type="button"
            variant="secondary"
            loading={pendingAction === "send"}
            disabled={!canSend}
            icon={<IconSend />}
            onClick={() => setConfirmSend(true)}
          >
            Nosūtīt nākamo porciju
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

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
          <p className="font-medium text-zinc-800">Nosūtīti šomēnes</p>
          <p className="mt-1">{status ? countFormat.format(status.sentCount) : "..."}</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
          <p className="font-medium text-zinc-800">Vēl rindā</p>
          <p className="mt-1">{status ? countFormat.format(status.pendingCount) : "..."}</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
          <p className="font-medium text-zinc-800">Apturēti</p>
          <p className="mt-1">{status ? countFormat.format(status.stoppedCount) : "..."}</p>
        </div>
      </div>

      <div className="space-y-1 text-sm text-zinc-600">
        <p>{status?.windowMessage || "Ielādē periodu..."}</p>
        <p>
          {status
            ? `Pēdējā porcija: ${status.lastRunAt ? formatDateTimeDisplay(status.lastRunAt) : "vēl nav bijusi"}.${
                status.nextRunAt ? ` Nākamā ne agrāk kā ${formatDateTimeDisplay(status.nextRunAt)}.` : ""
              }`
            : "Ielādē statusu..."}
        </p>
        {status?.lastError ? <p className="text-red-600">{status.lastError}</p> : null}
        <p className="text-xs text-zinc-500">
          Apturēti ir līgumi, kuriem šomēnes trīs reizes neizdevās nosūtīt e-pastu.
        </p>
      </div>

      <div className="space-y-3 border-t border-zinc-100 pt-4">
        <div>
          <label htmlFor="reading-reminder-cron-url" className={labelClassName}>
            cron-job.org adrese
          </label>
          <div className="mt-1 flex items-center gap-2">
            <IconInput
              id="reading-reminder-cron-url"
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
            <label htmlFor="reading-reminder-cron-auth" className={labelClassName}>
              Kopēt uz cron-job.org galveni Authorization
            </label>
            <div className="mt-1 flex items-center gap-2">
              <PasswordInput
                id="reading-reminder-cron-auth"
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
            <p className="mt-1 text-xs text-zinc-500">Šeit neko neraksti. Nokopē vērtību un ielīmē cron-job.org.</p>
          </div>
        ) : (
          <p className="text-sm text-zinc-600">
            Šeit nekas nav jāievada. cron-job.org papildu iestatījumos pievieno galveni ar nosaukumu
            Authorization. Vērtība ir Bearer un servera CRON_SECRET, tā pati, kas e-pastu ievākšanas
            uzdevumam.
          </p>
        )}
        <p className="text-xs text-zinc-500">
          cron-job.org izveido uzdevumu ar šo adresi. Grafiks: katru minūti. Metode: GET. Ātrāk par
          iestatīto intervālu jauna porcija netiek sūtīta.
        </p>
      </div>

      {confirmSend ? (
        <ConfirmCloseDialog
          title="Nosūtīt atgādinājumus?"
          message={`Nosūtīt nākamos ${countFormat.format(sendCount)} e-pastus? Katrs līguma numurs saņem savu vēstuli.`}
          confirmLabel="Nosūtīt"
          cancelLabel="Atcelt"
          onCancel={() => setConfirmSend(false)}
          onConfirm={async () => {
            await handleSend();
            setConfirmSend(false);
          }}
        />
      ) : null}

      {feedback ? (
        <FeedbackToast
          message={feedback.message}
          variant={feedback.variant}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}
    </section>
  );
}
