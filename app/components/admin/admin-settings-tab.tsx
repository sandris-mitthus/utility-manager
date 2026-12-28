"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useAdminData } from "@/app/components/admin-data-provider";
import {
  FeedbackToast,
  type FeedbackToastVariant,
} from "@/app/components/ui/feedback-toast";
import { ActionButton } from "@/app/components/ui/action-button";
import {
  cardClassName,
  inputClassName,
  labelClassName,
} from "@/app/components/ui/form-styles";
import { IconInput } from "@/app/components/ui/icon-input";
import { IconCalendar, IconGauge, IconLink, IconMessage, IconPhone, IconSave, IconSettings } from "@/app/components/ui/icons";
import { readingWindowHint } from "@/app/lib/utility/reading-window";
import type { AdminContactSettings } from "@/app/lib/utility/types";
import { AdminDemoEmailCard } from "@/app/components/admin/admin-demo-email-card";
import { AdminLogoField } from "@/app/components/admin/admin-logo-field";
import { AdminReadingsReportCard } from "@/app/components/admin/admin-readings-report-card";

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

async function runSettingsAction<T extends string>(
  action: T,
  setPending: (value: T | null) => void,
  fn: () => void | Promise<void>,
): Promise<void> {
  setPending(action);
  try {
    await fn();
  } finally {
    setPending(null);
  }
}

function toDraft(settings: AdminContactSettings, appName: string, publicSiteUrl: string) {
  return {
    appName,
    publicSiteUrl,
    smsNumber: settings.smsNumber,
    phoneNumber: settings.phoneNumber,
    readingSubmissionTemplate: settings.readingSubmissionTemplate,
    readingWindowDays: settings.readingWindowDays,
    highConsumptionAlertM3: settings.highConsumptionAlertM3 ?? 0,
  };
}

export function AdminSettingsTab() {
  const router = useRouter();
  const { state, updateSettings } = useAdminData();
  const [draft, setDraft] = useState(() => toDraft(state.settings, state.appName, state.publicSiteUrl));
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [pendingAction, setPendingAction] = useState<"save" | null>(null);
  const isBusy = pendingAction !== null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runSettingsAction("save", setPendingAction, async () => {
      const appName = draft.appName.trim();
      if (!appName) {
        setFeedback({ message: "Ievadiet sistēmas nosaukumu.", variant: "error" });
        return;
      }

      const publicSiteUrl = draft.publicSiteUrl.trim();
      if (!publicSiteUrl) {
        setFeedback({ message: "Ievadiet publisko domēnu.", variant: "error" });
        return;
      }

      const result = await updateSettings({
        appName,
        publicSiteUrl,
        smsNumber: draft.smsNumber.trim(),
        phoneNumber: draft.phoneNumber.trim(),
        readingSubmissionTemplate: draft.readingSubmissionTemplate.trim(),
        readingWindowDays: draft.readingWindowDays,
        highConsumptionAlertM3: draft.highConsumptionAlertM3,
      });

      if (!result.ok) {
        setFeedback({ message: result.message, variant: "error" });
        return;
      }

      setDraft(toDraft(result.data, result.appName || appName, result.publicSiteUrl || publicSiteUrl));
      router.refresh();
      setFeedback({ message: "Iestatījumi saglabāti.", variant: "success" });
    });
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className={`${cardClassName} space-y-4`}>
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Iestatījumi</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Sistēmas nosaukums, publiskais domēns, rādījumu periods, tālruņi un kopējamais rādījumu
            teksts. Jautājumi ir sadaļā FAQ. WhatsApp ir savā sadaļā. E-pasta konts, atgādinājumi un
            ievākšana ir šīs lapas apakšā.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="settings-app-name" className={labelClassName}>
              Sistēmas nosaukums
            </label>
            <IconInput
              id="settings-app-name"
              value={draft.appName}
              onChange={(event) => setDraft({ ...draft, appName: event.target.value })}
              placeholder="Utility Manager"
              maxLength={80}
              icon={<IconSettings className="size-4" />}
              wrapperClassName="mt-1"
              required
            />
            <p className="mt-1 text-xs text-zinc-500">
              Rādās pārlūka cilnē, administrācijas joslas tooltip un e-pasta sūtītāja vārdā.
            </p>
          </div>

          <div>
            <label htmlFor="settings-public-site-url" className={labelClassName}>
              Publiskais domēns
            </label>
            <IconInput
              id="settings-public-site-url"
              value={draft.publicSiteUrl}
              onChange={(event) => setDraft({ ...draft, publicSiteUrl: event.target.value })}
              placeholder="https://skaititajilimbazusiltums.lv"
              maxLength={300}
              icon={<IconLink className="size-4" />}
              wrapperClassName="mt-1"
              required
            />
            <p className="mt-1 text-xs text-zinc-500">
              E-pasta poga, klientu rādījumu saites, cron un API adrese izmanto šo domēnu.
            </p>
          </div>
        </div>

        <AdminLogoField
          aside={
            <div>
              <label htmlFor="settings-reading-window" className={labelClassName}>
                Rādījumus drīkst nodot pēdējās mēneša dienas
              </label>
              <IconInput
                id="settings-reading-window"
                type="number"
                min={0}
                max={31}
                step={1}
                inputMode="numeric"
                value={draft.readingWindowDays}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setDraft({
                    ...draft,
                    readingWindowDays: Number.isFinite(next) ? Math.min(31, Math.max(0, Math.trunc(next))) : 0,
                  });
                }}
                placeholder="0"
                icon={<IconCalendar className="size-4" />}
                wrapperClassName="mt-1"
              />
              <p className="mt-1 text-xs text-zinc-500">
                0 nozīmē visu mēnesi. Piemēram, 5 ir tikai pēdējās 5 dienas. {readingWindowHint(draft.readingWindowDays)}
              </p>
            </div>
          }
        />

        <div>
          <label htmlFor="settings-high-consumption" className={labelClassName}>
            Patēriņa brīdinājums, m³
          </label>
          <IconInput
            id="settings-high-consumption"
            type="number"
            min={0}
            max={999999.999}
            step={0.001}
            inputMode="decimal"
            value={draft.highConsumptionAlertM3}
            onChange={(event) => {
              const next = Number(event.target.value.replace(",", "."));
              setDraft({
                ...draft,
                highConsumptionAlertM3: Number.isFinite(next)
                  ? Math.min(999999.999, Math.max(0, next))
                  : 0,
              });
            }}
            placeholder="0"
            icon={<IconGauge className="size-4" />}
            wrapperClassName="mt-1"
          />
          <p className="mt-1 text-xs text-zinc-500">
            0 nozīmē neatzīmēt. Ja skaitītāja patēriņš ir lielāks par šo lielumu, e-pasta
            vai rādījumu rinda ir sarkanīga.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="settings-phone" className={labelClassName}>
              Tālrunis zvanīšanai
            </label>
            <IconInput
              id="settings-phone"
              type="tel"
              value={draft.phoneNumber}
              onChange={(event) => setDraft({ ...draft, phoneNumber: event.target.value })}
              placeholder="+371 2X XXX XXX"
              icon={<IconPhone className="size-4" />}
              wrapperClassName="mt-1"
            />
          </div>
          <div>
            <label htmlFor="settings-sms" className={labelClassName}>
              SMS numurs
            </label>
            <IconInput
              id="settings-sms"
              type="tel"
              value={draft.smsNumber}
              onChange={(event) => setDraft({ ...draft, smsNumber: event.target.value })}
              placeholder="+371 2X XXX XXX"
              icon={<IconMessage className="size-4" />}
              wrapperClassName="mt-1"
            />
          </div>
        </div>

        <div>
          <label htmlFor="settings-reading-template" className={labelClassName}>
            Ieteicamais rādījumu teksts FAQ blokiem
          </label>
          <textarea
            id="settings-reading-template"
            value={draft.readingSubmissionTemplate}
            onChange={(event) =>
              setDraft({ ...draft, readingSubmissionTemplate: event.target.value })
            }
            rows={5}
            className={`${inputClassName} mt-1 min-h-32 resize-y`}
            placeholder={`Klienta numurs: KLIENTA NUMURS
Aukstais ūdens: AUKSTA ŪDENS RĀDĪJUMI
Karstais ūdens: KARSTA ŪDENS RĀDĪJUMI
Kanalizācija: KANALIZĀCIJAS RĀDĪJUMI`}
          />
          <p className="mt-1 text-xs text-zinc-500">
            Šis teksts tiek rādīts publiskā FAQ sadaļā pie SMS, WhatsApp un e-pasta
            ieteicamā kopējamā parauga.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <ActionButton
            type="submit"
            variant="primary"
            loading={pendingAction === "save"}
            disabled={isBusy}
            icon={<IconSave />}
          >
            Saglabāt
          </ActionButton>
        </div>
      </form>

      <AdminReadingsReportCard />

      <AdminDemoEmailCard />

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
