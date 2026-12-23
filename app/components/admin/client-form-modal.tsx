"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import { useAdminMeterLookup } from "@/app/components/admin/use-admin-meter-lookup";
import { ConfirmCloseDialog } from "@/app/components/ui/confirm-close-dialog";
import {
  FeedbackToast,
  type FeedbackToastVariant,
} from "@/app/components/ui/feedback-toast";
import { ActionButton } from "@/app/components/ui/action-button";
import {
  labelClassName,
  modalFooterClassName,
} from "@/app/components/ui/form-styles";
import { IconInput } from "@/app/components/ui/icon-input";
import { IconGauge, IconHash, IconLink, IconMail, IconMapPin, IconPhone, IconSave, IconUsers, IconX } from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { useModalKeyboard } from "@/app/components/ui/use-modal-keyboard";
import { formatMeterTypeLabel, normalizeLookup } from "@/app/lib/utility/helpers";
import { runPendingAction } from "@/app/lib/run-pending-action";
import type { UtilityClient, UtilityMeter } from "@/app/lib/utility/types";

type ClientFormModalProps = {
  client: UtilityClient;
  isExisting: boolean;
  onClose: () => void;
  onSaved?: () => void;
};

const MAX_METER_HINTS = 20;

function meterMatchesQuery(meter: UtilityMeter, query: string): boolean {
  const normalized = normalizeLookup(query);
  if (!normalized) {
    return false;
  }

  const haystack = normalizeLookup(
    `${meter.number} ${meter.typeCode} ${formatMeterTypeLabel(meter)} ${meter.address} ${meter.location}`,
  );
  return haystack.includes(normalized);
}

export function ClientFormModal({ client, isExisting, onClose, onSaved }: ClientFormModalProps) {
  const { saveClient, syncClientMeters } = useAdminData();
  const [clientNumber, setClientNumber] = useState(client.clientNumber);
  const [name, setName] = useState(client.name);
  const [address, setAddress] = useState(client.address);
  const [email, setEmail] = useState(client.email);
  const [phone, setPhone] = useState(client.phone);
  const [phoneExtra, setPhoneExtra] = useState(client.phoneExtra);
  const [extraCode, setExtraCode] = useState(client.extraCode);
  const [attachedIds, setAttachedIds] = useState<string[]>(client.meterIds);
  const [query, setQuery] = useState("");
  const [hintsOpen, setHintsOpen] = useState(false);
  const [meterToRemove, setMeterToRemove] = useState<UtilityMeter | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    variant: FeedbackToastVariant;
  } | null>(null);
  const [pendingAction, setPendingAction] = useState<"cancel" | "save" | null>(null);
  const isBusy = pendingAction !== null;
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const hasUnsavedChanges = useMemo(() => {
    if (query.trim()) {
      return true;
    }

    if (clientNumber.trim() !== client.clientNumber.trim()) {
      return true;
    }

    if (name.trim() !== client.name.trim()) {
      return true;
    }

    if (address.trim() !== client.address.trim()) {
      return true;
    }

    if (email.trim() !== client.email.trim()) {
      return true;
    }

    if (phone.trim() !== client.phone.trim()) {
      return true;
    }

    if (phoneExtra.trim() !== client.phoneExtra.trim()) {
      return true;
    }

    if (extraCode.trim() !== client.extraCode.trim()) {
      return true;
    }

    const currentIds = [...attachedIds].sort().join(",");
    const initialIds = [...client.meterIds].sort().join(",");
    return currentIds !== initialIds;
  }, [query, clientNumber, name, address, email, phone, phoneExtra, extraCode, attachedIds, client]);

  const { confirmCloseOpen, requestBackdropClose, dismissConfirmClose, confirmClose } =
    useModalKeyboard({
      onClose,
      formRef,
      blockKeyboard: Boolean(meterToRemove),
      hasUnsavedChanges,
    });

  const { meters, meterById, searching } = useAdminMeterLookup(client.id, query);
  const attachedIdSet = useMemo(() => new Set(attachedIds), [attachedIds]);
  const attachedMeters = useMemo(
    () =>
      attachedIds
        .map((id) => meterById.get(id))
        .filter((meter): meter is UtilityMeter => Boolean(meter)),
    [attachedIds, meterById],
  );

  const hints = useMemo(() => {
    if (!query.trim()) {
      return [];
    }

    const matches: UtilityMeter[] = [];
    for (const meter of meters) {
      if (!attachedIdSet.has(meter.id) && meterMatchesQuery(meter, query)) {
        matches.push(meter);
      }
      if (matches.length >= MAX_METER_HINTS) {
        break;
      }
    }
    return matches;
  }, [attachedIdSet, meters, query]);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!inputWrapRef.current?.contains(event.target as Node)) {
        setHintsOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  function addMeter(meterId: string) {
    setAttachedIds((current) => [...current, meterId]);
    setQuery("");
    setHintsOpen(false);
  }

  function removeMeter(meterId: string) {
    setAttachedIds((current) => current.filter((id) => id !== meterId));
  }

  function confirmRemoveMeter() {
    if (!meterToRemove) {
      return;
    }

    removeMeter(meterToRemove.id);
    setMeterToRemove(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedNumber = clientNumber.trim();
    const trimmedAddress = address.trim();
    if (!trimmedNumber || !trimmedAddress) {
      return;
    }

    const savedClient: UtilityClient = {
      ...client,
      clientNumber: trimmedNumber,
      name: name.trim(),
      address: trimmedAddress,
      email: email.trim(),
      phone: phone.trim(),
      phoneExtra: phoneExtra.trim(),
      extraCode: extraCode.trim(),
      meterIds: attachedIds,
    };

    await runPendingAction("save", setPendingAction, async () => {
      const saveResult = await saveClient(savedClient);
      if (!saveResult.ok) {
        setFeedback({ message: saveResult.message, variant: "error" });
        return;
      }

      const syncResult = await syncClientMeters(savedClient.id, attachedIds);
      if (!syncResult.ok) {
        setFeedback({ message: syncResult.message, variant: "error" });
        return;
      }

      onSaved?.();
      onClose();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onClick={requestBackdropClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="client-form-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 px-6 pt-6">
          <div>
            <h3 id="client-form-modal-title" className="text-base font-semibold text-zinc-900">
              {isExisting ? "Labot klientu" : "Jauns klients"}
            </h3>
            {isExisting ? (
              <p className="mt-1 text-sm text-zinc-500">
                Atjauniniet klienta datus un piesaistītos skaitītājus
              </p>
            ) : null}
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

        <form ref={formRef} className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 pt-5">
            <div className="space-y-4">
              <div>
                <label htmlFor="client-number" className={labelClassName}>
                  Klienta numurs
                </label>
                <IconInput
                  id="client-number"
                  value={clientNumber}
                  onChange={(event) => setClientNumber(event.target.value)}
                  placeholder="piem., 01012A"
                  icon={<IconHash className="size-4" />}
                  wrapperClassName="mt-1"
                />
              </div>
              <div>
                <label htmlFor="client-name" className={labelClassName}>
                  Nosaukums
                </label>
                <IconInput
                  id="client-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="piem., Bērziņš Jānis"
                  icon={<IconUsers className="size-4" />}
                  wrapperClassName="mt-1"
                />
              </div>
              <div>
                <label htmlFor="client-address" className={labelClassName}>
                  Adrese
                </label>
                <IconInput
                  id="client-address"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="piem., Brīvības iela 1, Rīga"
                  icon={<IconMapPin className="size-4" />}
                  wrapperClassName="mt-1"
                />
              </div>
              <div>
                <label htmlFor="client-email" className={labelClassName}>
                  E-pasts
                </label>
                <IconInput
                  id="client-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="piem., klientam@example.com"
                  icon={<IconMail className="size-4" />}
                  wrapperClassName="mt-1"
                />
              </div>
              <div>
                <label htmlFor="client-phone" className={labelClassName}>
                  Tālrunis
                </label>
                <IconInput
                  id="client-phone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="piem., +371 20000000"
                  icon={<IconPhone className="size-4" />}
                  wrapperClassName="mt-1"
                />
                <p className="mt-1 text-xs text-zinc-500">
                  Ja aizpildīts, WhatsApp rādījumu imports pārbauda, ka sūtītāja numurs sakrīt.
                </p>
              </div>
              <div>
                <label htmlFor="client-phone-extra" className={labelClassName}>
                  Papildu tālrunis
                </label>
                <IconInput
                  id="client-phone-extra"
                  value={phoneExtra}
                  onChange={(event) => setPhoneExtra(event.target.value)}
                  placeholder="piem., 26000000"
                  icon={<IconPhone className="size-4" />}
                  wrapperClassName="mt-1"
                />
              </div>
              <div>
                <label htmlFor="client-extra-code" className={labelClassName}>
                  Papildu kods
                </label>
                <IconInput
                  id="client-extra-code"
                  value={extraCode}
                  onChange={(event) => setExtraCode(event.target.value)}
                  placeholder="CUVc 146. lauks"
                  icon={<IconHash className="size-4" />}
                  wrapperClassName="mt-1"
                />
              </div>
            </div>

            <div>
              <p className="text-sm font-medium text-zinc-700">Piesaistītie skaitītāji</p>
              {attachedMeters.length === 0 ? (
                <p className="mt-2 text-sm text-zinc-500">Vēl nav piesaistītu skaitītāju.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {attachedMeters.map((meter) => (
                    <li
                      key={meter.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm"
                    >
                      <span className="text-zinc-800">
                        <span className="font-medium text-zinc-900">{meter.number}</span>
                        {" "}
                        {formatMeterTypeLabel(meter)}
                        {meter.address || meter.location
                          ? ` ${meter.address || meter.location}`
                          : ""}
                      </span>
                      <TooltipIconButton
                        tooltip="Noņemt"
                        icon={<IconX />}
                        variant="danger"
                        onClick={() => setMeterToRemove(meter)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div ref={inputWrapRef}>
              <label htmlFor="client-meter-query" className={labelClassName}>
                Meklēt skaitītāju
              </label>
              <IconInput
                id="client-meter-query"
                type="text"
                value={query}
                autoComplete="off"
                placeholder="piem., HW-1001, Virtuve, Karstais ūdens"
                role="combobox"
                aria-expanded={hintsOpen && hints.length > 0}
                aria-controls="client-meter-hints"
                onFocus={() => setHintsOpen(true)}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setHintsOpen(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && hints[0]) {
                    event.preventDefault();
                    addMeter(hints[0].id);
                  }
                }}
                icon={<IconGauge className="size-4" />}
                wrapperClassName="mt-1"
              />

              {hintsOpen && query.trim() ? (
                <ul
                  id="client-meter-hints"
                  role="listbox"
                  className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-sm"
                >
                  {searching && hints.length === 0 ? (
                    <li className="px-3 py-2 text-sm text-zinc-500">Meklē skaitītājus…</li>
                  ) : hints.length === 0 ? (
                    <li className="px-3 py-2 text-sm text-zinc-500">Nav atrastu skaitītāju</li>
                  ) : (
                    hints.map((meter) => (
                      <li key={meter.id} role="option" aria-selected={false}>
                        <button
                          type="button"
                          onClick={() => addMeter(meter.id)}
                          className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-zinc-50"
                        >
                          <IconLink className="mt-0.5 size-3.5 shrink-0 text-zinc-400" />
                          <span>
                            <span className="block font-medium text-zinc-900">{meter.number}</span>
                            <span className="block text-zinc-500">
                              {formatMeterTypeLabel(meter)}
                              {meter.address || meter.location
                                ? ` ${meter.address || meter.location}`
                                : ""}
                              {meter.clientId && meter.clientId !== client.id
                                ? " · pie cita klienta"
                                : ""}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              ) : null}
            </div>
          </div>

          <div className={modalFooterClassName}>
            <ActionButton
              type="button"
              variant="secondary"
              loading={pendingAction === "cancel"}
              disabled={isBusy}
              icon={<IconX />}
              onClick={() => void runPendingAction("cancel", setPendingAction, onClose)}
            >
              Atcelt
            </ActionButton>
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
      </div>

      {confirmCloseOpen ? (
        <ConfirmCloseDialog onConfirm={confirmClose} onCancel={dismissConfirmClose} />
      ) : null}

      {meterToRemove ? (
        <ConfirmCloseDialog
          title="Noņemt skaitītāju?"
          message={`Vai tiešām vēlaties noņemt skaitītāju ${meterToRemove.number} no šī klienta?`}
          confirmLabel="Noņemt"
          confirmVariant="danger"
          onConfirm={confirmRemoveMeter}
          onCancel={() => setMeterToRemove(null)}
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
