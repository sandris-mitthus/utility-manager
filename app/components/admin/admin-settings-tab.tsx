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
import { IconCalendar, IconClock, IconGauge, IconHash, IconLink, IconMessage, IconPhone, IconSave, IconSettings } from "@/app/components/ui/icons";
import {
  CONSUMPTION_EMAIL_DEFAULT_BATCH_SIZE,
  CONSUMPTION_EMAIL_DEFAULT_INTERVAL_MINUTES,
  CONSUMPTION_EMAIL_MAX_BATCH_SIZE,
  CONSUMPTION_EMAIL_MAX_INTERVAL_MINUTES,
  normalizeConsumptionEmailBatchSize,
  normalizeConsumptionEmailIntervalMinutes,
} from "@/app/lib/utility/consumption-alert-settings";
import { readingWindowHint } from "@/app/lib/utility/reading-window";
import type { AdminContactSettings } from "@/app/lib/utility/types";
import { AdminConsumptionAlertCron } from "@/app/components/admin/admin-consumption-alert-cron";
import { AdminLogoField } from "@/app/components/admin/admin-logo-field";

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
    highConsumptionAlertBusinessM3: settings.highConsumptionAlertBusinessM3 ?? 0,
    consumptionEmailPrivateEnabled: settings.consumptionEmailPrivateEnabled === true,
    consumptionEmailBusinessEnabled: settings.consumptionEmailBusinessEnabled === true,
    consumptionEmailLowerEnabled: settings.consumptionEmailLowerEnabled === true,
    consumptionEmailBatchSize: normalizeConsumptionEmailBatchSize(
      settings.consumptionEmailBatchSize ?? CONSUMPTION_EMAIL_DEFAULT_BATCH_SIZE,
    ),
    consumptionEmailIntervalMinutes: normalizeConsumptionEmailIntervalMinutes(
      settings.consumptionEmailIntervalMinutes ?? CONSUMPTION_EMAIL_DEFAULT_INTERVAL_MINUTES,
    ),
  };
}

function EmailSwitch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-emerald-600" : "bg-zinc-300"
      }`}
    >
      <span
        className={`absolute top-0.5 size-5 rounded-full bg-white transition-transform ${
          checked ? "left-5" : "left-0.5"
        }`}
      />
    </button>
  );
}

/** Patēriņa robeža un aiz tās slēdzis, vai par to sūtīt e-pastu iesniedzējam. */
function ConsumptionLimitField({
  id,
  label,
  switchLabel,
  hint,
  value,
  emailEnabled,
  disabled,
  onValueChange,
  onEmailEnabledChange,
}: {
  id: string;
  label: string;
  switchLabel: string;
  hint: string;
  value: number;
  emailEnabled: boolean;
  disabled: boolean;
  onValueChange: (value: number) => void;
  onEmailEnabledChange: (enabled: boolean) => void;
}) {
  const checked = emailEnabled && value > 0;

  return (
    <div>
      <label htmlFor={id} className={labelClassName}>
        {label}
      </label>
      <div className="mt-1 flex items-center gap-3">
        <IconInput
          id={id}
          type="number"
          min={0}
          max={999999.999}
          step={0.001}
          inputMode="decimal"
          value={value}
          onChange={(event) => {
            const next = Number(event.target.value.replace(",", "."));
            onValueChange(Number.isFinite(next) ? Math.min(999999.999, Math.max(0, next)) : 0);
          }}
          placeholder="0"
          icon={<IconGauge className="size-4" />}
          wrapperClassName="min-w-0 flex-1"
        />
        <EmailSwitch
          label={switchLabel}
          checked={checked}
          disabled={disabled || value <= 0}
          onChange={onEmailEnabledChange}
        />
        <span className="shrink-0 text-sm text-zinc-600">Sūtīt e-pastu</span>
      </div>
      <p className="mt-1 text-xs text-zinc-500">{hint}</p>
    </div>
  );
}

export function AdminSettingsTab() {
  const router = useRouter();
  const { state, updateSettings } = useAdminData();
  const [draft, setDraft] = useState(() => toDraft(state.settings, state.appName, state.publicSiteUrl));
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [pendingAction, setPendingAction] = useState<"save" | null>(null);
  const isBusy = pendingAction !== null;
  const privateEmails = draft.consumptionEmailPrivateEnabled && draft.highConsumptionAlertM3 > 0;
  const businessEmails =
    draft.consumptionEmailBusinessEnabled && draft.highConsumptionAlertBusinessM3 > 0;
  const lowerEmails = draft.consumptionEmailLowerEnabled;
  const savedSettings = state.settings;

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
        highConsumptionAlertBusinessM3: draft.highConsumptionAlertBusinessM3,
        consumptionEmailPrivateEnabled: privateEmails,
        consumptionEmailBusinessEnabled: businessEmails,
        consumptionEmailLowerEnabled: lowerEmails,
        consumptionEmailBatchSize: draft.consumptionEmailBatchSize,
        consumptionEmailIntervalMinutes: draft.consumptionEmailIntervalMinutes,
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
            teksts. Jautājumi ir sadaļā FAQ. WhatsApp ir savā sadaļā. E-pasta konts, atgādinājumi,
            ievākšana, atskaites nosūtīšana un demo e-pasts ir sadaļā Epasti.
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

        <div className="grid items-start gap-4 sm:grid-cols-2">
          <ConsumptionLimitField
            id="settings-high-consumption"
            label="Patēriņa brīdinājums privātpersonām, m³"
            switchLabel="Sūtīt e-pastu privātpersonām par lielu patēriņu"
            hint="Ja patēriņš ir vienāds ar šo lielumu vai lielāks, rādījums ir sarkans. 0 nozīmē neatzīmēt."
            value={draft.highConsumptionAlertM3}
            emailEnabled={draft.consumptionEmailPrivateEnabled}
            disabled={isBusy}
            onValueChange={(value) => setDraft({ ...draft, highConsumptionAlertM3: value })}
            onEmailEnabledChange={(enabled) =>
              setDraft({ ...draft, consumptionEmailPrivateEnabled: enabled })
            }
          />
          <ConsumptionLimitField
            id="settings-high-consumption-business"
            label="Patēriņa brīdinājums juridiskām personām, m³"
            switchLabel="Sūtīt e-pastu juridiskām personām par lielu patēriņu"
            hint="Klienti, kuru nosaukumā ir «SIA» vai «Sabiedrība ar ierobežotu atbildību». 0 nozīmē neatzīmēt."
            value={draft.highConsumptionAlertBusinessM3}
            emailEnabled={draft.consumptionEmailBusinessEnabled}
            disabled={isBusy}
            onValueChange={(value) =>
              setDraft({ ...draft, highConsumptionAlertBusinessM3: value })
            }
            onEmailEnabledChange={(enabled) =>
              setDraft({ ...draft, consumptionEmailBusinessEnabled: enabled })
            }
          />
        </div>

        <div>
          <div className="flex items-center gap-3">
            <EmailSwitch
              label="Sūtīt e-pastu, ja rādījums ir mazāks par iepriekšējo"
              checked={lowerEmails}
              disabled={isBusy}
              onChange={(enabled) => setDraft({ ...draft, consumptionEmailLowerEnabled: enabled })}
            />
            <span className="text-sm text-zinc-600">
              Sūtīt e-pastu, ja rādījums ir mazāks par iepriekšējo
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-500">
            Attiecas uz visiem klientiem neatkarīgi no m³ robežas.
          </p>
        </div>

        {privateEmails || businessEmails || lowerEmails ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="settings-consumption-email-batch" className={labelClassName}>
                  E-pasti vienā porcijā
                </label>
                <IconInput
                  id="settings-consumption-email-batch"
                  type="number"
                  min={1}
                  max={CONSUMPTION_EMAIL_MAX_BATCH_SIZE}
                  step={1}
                  inputMode="numeric"
                  value={draft.consumptionEmailBatchSize}
                  disabled={isBusy}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      consumptionEmailBatchSize: normalizeConsumptionEmailBatchSize(
                        Number(event.target.value),
                      ),
                    })
                  }
                  icon={<IconHash className="size-4" />}
                  wrapperClassName="mt-1 max-w-xs"
                />
              </div>
              <div>
                <label htmlFor="settings-consumption-email-interval" className={labelClassName}>
                  Minūtes starp porcijām
                </label>
                <IconInput
                  id="settings-consumption-email-interval"
                  type="number"
                  min={1}
                  max={CONSUMPTION_EMAIL_MAX_INTERVAL_MINUTES}
                  step={1}
                  inputMode="numeric"
                  value={draft.consumptionEmailIntervalMinutes}
                  disabled={isBusy}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      consumptionEmailIntervalMinutes: normalizeConsumptionEmailIntervalMinutes(
                        Number(event.target.value),
                      ),
                    })
                  }
                  icon={<IconClock className="size-4" />}
                  wrapperClassName="mt-1 max-w-xs"
                />
              </div>
            </div>
            <AdminConsumptionAlertCron
              unsaved={
                privateEmails !== savedSettings.consumptionEmailPrivateEnabled ||
                businessEmails !== savedSettings.consumptionEmailBusinessEnabled ||
                lowerEmails !== savedSettings.consumptionEmailLowerEnabled ||
                draft.consumptionEmailBatchSize !== savedSettings.consumptionEmailBatchSize ||
                draft.consumptionEmailIntervalMinutes !== savedSettings.consumptionEmailIntervalMinutes
              }
              batchSize={draft.consumptionEmailBatchSize}
              intervalMinutes={draft.consumptionEmailIntervalMinutes}
              refreshKey={[
                savedSettings.highConsumptionAlertM3,
                savedSettings.highConsumptionAlertBusinessM3,
                savedSettings.consumptionEmailPrivateSince,
                savedSettings.consumptionEmailBusinessSince,
                savedSettings.consumptionEmailLowerSince,
                savedSettings.consumptionEmailBatchSize,
                savedSettings.consumptionEmailIntervalMinutes,
              ].join("|")}
              onFeedback={setFeedback}
            />
          </>
        ) : null}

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
