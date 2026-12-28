"use client";

import { FormEvent, useEffect, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import { ActionButton } from "@/app/components/ui/action-button";
import { ConfirmCloseDialog } from "@/app/components/ui/confirm-close-dialog";
import { FeedbackToast, type FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import { cardClassName, labelClassName, statusBadgeClassName } from "@/app/components/ui/form-styles";
import { IconInput, PasswordInput } from "@/app/components/ui/icon-input";
import {
  IconClock,
  IconCopy,
  IconHash,
  IconLink,
  IconMail,
  IconSave,
  IconSend,
  IconSpinner,
} from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { formatDateTimeDisplay } from "@/app/lib/format-date";
import { runPendingAction } from "@/app/lib/run-pending-action";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import { publicSitePath } from "@/app/lib/settings/types";
import {
  TEXT_FORWARD_DEFAULT_BATCH_SIZE,
  TEXT_FORWARD_DEFAULT_INTERVAL_MINUTES,
  TEXT_FORWARD_MAX_BATCH_SIZE,
  TEXT_FORWARD_MAX_INTERVAL_MINUTES,
} from "@/app/lib/utility/text-email";

type ForwardStatus = {
  email: string;
  batchSize: number;
  intervalMinutes: number;
  lastRunAt: string | null;
  lastError: string;
  nextRunAt: string | null;
  forwardedCount: number;
  pendingCount: number;
  stoppedCount: number;
  cronAuthorization: string;
  outcome?: "sent" | "skipped";
  failed?: number;
};

type ForwardResponse = { success?: boolean; message?: string; data?: ForwardStatus };

type Draft = { email: string; batchSize: string; intervalMinutes: string };

const API_PATH = "/api/admin/text-forward";

function draftFromStatus(status: ForwardStatus): Draft {
  return {
    email: status.email,
    batchSize: String(status.batchSize),
    intervalMinutes: String(status.intervalMinutes),
  };
}

export function AdminTextForwardCard({
  onCronAuthorization,
}: {
  onCronAuthorization?: (value: string) => void;
}) {
  const { state, csrfToken } = useAdminData();
  const [status, setStatus] = useState<ForwardStatus | null>(null);
  const [draft, setDraft] = useState<Draft>({
    email: "",
    batchSize: String(TEXT_FORWARD_DEFAULT_BATCH_SIZE),
    intervalMinutes: String(TEXT_FORWARD_DEFAULT_INTERVAL_MINUTES),
  });
  const [pendingAction, setPendingAction] = useState<"save" | "send" | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [feedback, setFeedback] = useState<{
    message: string;
    variant: FeedbackToastVariant;
  } | null>(null);

  const isBusy = pendingAction !== null;
  const saved = status ? draftFromStatus(status) : null;
  const isDirty =
    saved !== null &&
    (draft.email.trim() !== saved.email ||
      draft.batchSize !== saved.batchSize ||
      draft.intervalMinutes !== saved.intervalMinutes);
  const isActive = Boolean(status?.email);
  const canSend = isActive && !isDirty && !isBusy && (status?.pendingCount ?? 0) > 0;
  const cronUrl = publicSitePath(state.publicSiteUrl, "/api/cron/forward-text-emails");

  useEffect(() => {
    let ignore = false;

    void (async () => {
      try {
        const response = await fetch(API_PATH, { headers: adminMutationHeaders(csrfToken) });
        const json = (await response.json()) as ForwardResponse;
        if (ignore) {
          return;
        }

        if (!response.ok || !json.success || !json.data) {
          throw new Error(json.message);
        }

        setStatus(json.data);
        setDraft(draftFromStatus(json.data));
        onCronAuthorization?.(json.data.cronAuthorization);
      } catch (error) {
        if (!ignore) {
          setFeedback({
            message:
              (error instanceof Error && error.message) ||
              "Neizdevās nolasīt pārsūtīšanas iestatījumus.",
            variant: "error",
          });
        }
      }
    })();

    return () => {
      ignore = true;
    };
  }, [csrfToken, onCronAuthorization]);

  async function request(method: "PATCH" | "POST", fallback: string, body?: unknown) {
    try {
      const response = await fetch(API_PATH, {
        method,
        headers: adminMutationHeaders(csrfToken),
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const json = (await response.json()) as ForwardResponse;
      if (!response.ok || !json.success || !json.data) {
        setFeedback({ message: json.message || fallback, variant: "error" });
        return null;
      }

      setStatus(json.data);
      return json;
    } catch {
      setFeedback({ message: fallback, variant: "error" });
      return null;
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runPendingAction("save", setPendingAction, async () => {
      const json = await request("PATCH", "Neizdevās saglabāt pārsūtīšanas iestatījumus.", {
        email: draft.email.trim(),
        batchSize: Number(draft.batchSize),
        intervalMinutes: Number(draft.intervalMinutes),
      });
      if (json?.data) {
        setDraft(draftFromStatus(json.data));
        setFeedback({ message: "Pārsūtīšanas iestatījumi saglabāti.", variant: "success" });
      }
    });
  }

  async function handleSend() {
    await runPendingAction("send", setPendingAction, async () => {
      const json = await request("POST", "Neizdevās pārsūtīt teksta e-pastus.");
      if (json?.data) {
        setFeedback({
          message: json.message || "Porcija pabeigta.",
          variant:
            json.data.outcome === "skipped" || json.data.lastError ? "warning" : "success",
        });
      }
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
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-zinc-900">Teksta e-pastu pārsūtīšana</h2>
          <span className={statusBadgeClassName(isActive)}>
            {status ? (isActive ? "Ieslēgts" : "Izslēgts") : "Ielādē..."}
          </span>
        </div>
        <p className="mt-1 text-sm text-zinc-500">
          E-pastus, kuros nav rādījumu, ko pievienot skaitītājiem, sistēma pārsūta uz norādīto adresi. Atbildot uz pārsūtīto
          vēstuli, atbilde aiziet klientam. Pielikumi netiek pārsūtīti. Pārsūtītie e-pasti ir sadaļā
          Epasti, slēdzī «Pārsūtītie».
        </p>
      </div>

      <form onSubmit={(event) => void handleSave(event)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="text-forward-email" className={labelClassName}>
              Pārsūtīt uz e-pastu
            </label>
            <IconInput
              id="text-forward-email"
              type="email"
              maxLength={320}
              value={draft.email}
              disabled={!status || isBusy}
              onChange={(event) =>
                setDraft((current) => ({ ...current, email: event.target.value }))
              }
              placeholder="piemers@pasts.lv"
              icon={<IconMail className="size-4" />}
              wrapperClassName="mt-1"
            />
          </div>
          <div>
            <label htmlFor="text-forward-batch" className={labelClassName}>
              E-pasti vienā porcijā
            </label>
            <IconInput
              id="text-forward-batch"
              type="number"
              required
              min={1}
              max={TEXT_FORWARD_MAX_BATCH_SIZE}
              step={1}
              inputMode="numeric"
              value={draft.batchSize}
              disabled={!status || isBusy}
              onChange={(event) =>
                setDraft((current) => ({ ...current, batchSize: event.target.value }))
              }
              placeholder={String(TEXT_FORWARD_DEFAULT_BATCH_SIZE)}
              icon={<IconHash className="size-4" />}
              wrapperClassName="mt-1"
            />
          </div>
          <div>
            <label htmlFor="text-forward-interval" className={labelClassName}>
              Minūtes starp porcijām
            </label>
            <IconInput
              id="text-forward-interval"
              type="number"
              required
              min={1}
              max={TEXT_FORWARD_MAX_INTERVAL_MINUTES}
              step={1}
              inputMode="numeric"
              value={draft.intervalMinutes}
              disabled={!status || isBusy}
              onChange={(event) =>
                setDraft((current) => ({ ...current, intervalMinutes: event.target.value }))
              }
              placeholder={String(TEXT_FORWARD_DEFAULT_INTERVAL_MINUTES)}
              icon={<IconClock className="size-4" />}
              wrapperClassName="mt-1"
            />
          </div>
        </div>
        <p className="text-xs text-zinc-500">
          Lai pārsūtīšanu izslēgtu, atstājiet adresi tukšu. Porcijā var būt līdz{" "}
          {TEXT_FORWARD_MAX_BATCH_SIZE} e-pastiem.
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
            Pārsūtīt nākamo porciju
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
        {(
          [
            ["Pārsūtīti", status?.forwardedCount],
            ["Vēl rindā", status?.pendingCount],
            ["Apturēti", status?.stoppedCount],
          ] as const
        ).map(([label, count]) => (
          <div
            key={label}
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-600"
          >
            <p className="font-medium text-zinc-800">{label}</p>
            <p className="mt-1">
              {count ?? <IconSpinner className="size-3.5 shrink-0 animate-spin" />}
            </p>
          </div>
        ))}
      </div>

      <div className="space-y-1 text-sm text-zinc-600">
        {status ? (
          <p>
            Pēdējā porcija:{" "}
            {status.lastRunAt ? formatDateTimeDisplay(status.lastRunAt) : "vēl nav bijusi"}.
            {status.nextRunAt
              ? ` Nākamā ne agrāk kā ${formatDateTimeDisplay(status.nextRunAt)}.`
              : ""}
          </p>
        ) : null}
        {status?.lastError ? <p className="text-red-600">{status.lastError}</p> : null}
        <p className="text-xs text-zinc-500">
          Apturēti ir e-pasti, kurus trīs reizes neizdevās pārsūtīt.
        </p>
      </div>

      <div className="space-y-3 border-t border-zinc-100 pt-4">
        <div>
          <label htmlFor="text-forward-cron-url" className={labelClassName}>
            cron-job.org adrese
          </label>
          <div className="mt-1 flex items-center gap-2">
            <IconInput
              id="text-forward-cron-url"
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
        {status?.cronAuthorization ? (
          <div>
            <label htmlFor="text-forward-cron-auth" className={labelClassName}>
              Kopēt uz cron-job.org galveni Authorization
            </label>
            <div className="mt-1 flex items-center gap-2">
              <PasswordInput
                id="text-forward-cron-auth"
                readOnly
                autoComplete="off"
                value={status.cronAuthorization}
                wrapperClassName="min-w-0 flex-1"
              />
              <TooltipIconButton
                tooltip="Kopēt galveni"
                icon={<IconCopy />}
                onClick={() => void copyText(status.cronAuthorization, "Galvene nokopēta.")}
              />
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Šeit neko neraksti. Nokopē vērtību un ielīmē cron-job.org. Tā pati galvene ir arī
              pārējiem uzdevumiem.
            </p>
          </div>
        ) : status ? (
          <p className="text-sm text-zinc-600">
            Serverī nav iestatīts CRON_SECRET, tāpēc cron-job.org šo adresi izsaukt nevar.
          </p>
        ) : null}
        <p className="text-xs text-zinc-500">
          cron-job.org izveido atsevišķu uzdevumu ar šo adresi. Grafiks: katru minūti. Metode: GET.
          Ātrāk par iestatīto intervālu jauna porcija netiek sūtīta.
        </p>
      </div>

      {confirmSend ? (
        <ConfirmCloseDialog
          title="Pārsūtīt teksta e-pastus?"
          message={`Uz ${status?.email} tiks pārsūtīti e-pasti: ${Math.min(status?.batchSize ?? 0, status?.pendingCount ?? 0)}.`}
          confirmLabel="Pārsūtīt"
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
