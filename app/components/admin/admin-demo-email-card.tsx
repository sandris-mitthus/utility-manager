"use client";

import { FormEvent, SyntheticEvent, useEffect, useMemo, useRef, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import { useAdminClientLookup } from "@/app/components/admin/use-admin-client-lookup";
import { ActionButton } from "@/app/components/ui/action-button";
import { ConfirmCloseDialog } from "@/app/components/ui/confirm-close-dialog";
import { FeedbackToast, type FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import { cardClassName, labelClassName, modalFooterClassName } from "@/app/components/ui/form-styles";
import { IconInput } from "@/app/components/ui/icon-input";
import { IconCopy, IconEye, IconMail, IconSend, IconUsers, IconX } from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { useModalKeyboard } from "@/app/components/ui/use-modal-keyboard";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import { runPendingAction } from "@/app/lib/run-pending-action";
import { isValidEmail, normalizeEmail, normalizeLookup } from "@/app/lib/utility/helpers";
import type { UtilityClient } from "@/app/lib/utility/types";

type ClientReadingEmail = {
  subject: string;
  text: string;
  html: string;
  replyText: string;
};

const MAX_CLIENT_HINTS = 20;

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

type EntryMode = "client" | "email" | null;

type PendingAction =
  | { type: "preview"; clientId: string }
  | { type: "send"; clientId: string }
  | { type: "send-all" }
  | null;

function clientMatchesQuery(client: UtilityClient, query: string): boolean {
  const normalized = normalizeLookup(query);
  if (!normalized) {
    return false;
  }

  const haystack = normalizeLookup(
    `${client.clientNumber} ${client.name} ${client.address} ${client.email} ${client.phone}`,
  );
  return haystack.includes(normalized);
}

function meterCountFor(client: UtilityClient): number {
  return client.meterIds.length;
}

type ClientsByEmailResponse = {
  success?: boolean;
  data?: UtilityClient[];
};

async function loadClientsForEmail(email: string): Promise<UtilityClient[]> {
  const response = await fetch(`/api/admin/clients?email=${encodeURIComponent(email)}`);
  const json = (await response.json()) as ClientsByEmailResponse;
  if (!response.ok || !json.success || !json.data) {
    return [];
  }
  return json.data;
}

function splitRecipientEmails(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

type EmailRecipientClient = {
  client: UtilityClient;
  recipient: string;
};

function DemoEmailPreviewModal({
  preview,
  onClose,
}: {
  preview: ClientReadingEmail;
  onClose: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [copied, setCopied] = useState(false);
  const { requestBackdropClose } = useModalKeyboard({
    formRef,
    hasUnsavedChanges: false,
    onClose,
  });

  async function copyReply() {
    const text = preview.replyText;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.readOnly = true;
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      ok = document.execCommand("copy");
      area.remove();
    }

    if (!ok) {
      return;
    }

    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  function onPreviewLoad(event: SyntheticEvent<HTMLIFrameElement>) {
    const doc = event.currentTarget.contentDocument;
    const button = doc?.getElementById("copy-readings");
    if (!doc || !button || button.dataset.copyBound === "1") {
      return;
    }

    button.dataset.copyBound = "1";
    button.addEventListener("click", (clickEvent) => {
      clickEvent.preventDefault();
      clickEvent.stopPropagation();
      const area = doc.createElement("textarea");
      area.value = preview.replyText;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "0";
      area.style.top = "0";
      doc.body.appendChild(area);
      area.focus();
      area.select();
      let ok = false;
      try {
        ok = doc.execCommand("copy");
      } catch {
        ok = false;
      }
      area.remove();

      const label = doc.getElementById("copy-readings-label");
      if (ok) {
        if (label) {
          label.textContent = "Nokopēts";
        }
        setCopied(true);
        window.setTimeout(() => {
          setCopied(false);
          if (label) {
            label.textContent = "Kopēt";
          }
        }, 2000);
        return;
      }

      void navigator.clipboard.writeText(preview.replyText).then(() => {
        if (label) {
          label.textContent = "Nokopēts";
        }
        setCopied(true);
        window.setTimeout(() => {
          setCopied(false);
          if (label) {
            label.textContent = "Kopēt";
          }
        }, 2000);
      }).catch(() => {
        const href = button.getAttribute("href");
        if (href && href !== "#") {
          window.open(href, "_blank", "noopener,noreferrer");
        }
      });
    });
  }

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
        aria-labelledby="demo-email-preview-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 px-6 pt-6">
          <div>
            <h3 id="demo-email-preview-title" className="text-base font-semibold text-zinc-900">
              E-pasta dizains
            </h3>
            <p className="mt-1 text-sm text-zinc-500">{preview.subject}</p>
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
            title="E-pasta HTML priekšskatījums"
            sandbox="allow-scripts allow-same-origin"
            allow="clipboard-write"
            srcDoc={preview.html}
            onLoad={onPreviewLoad}
            className="h-full w-full rounded-lg border border-zinc-200 bg-zinc-100"
          />
        </div>
        <form ref={formRef} onSubmit={(event) => event.preventDefault()}>
          <div className={modalFooterClassName}>
            <ActionButton
              type="button"
              variant="secondary"
              icon={<IconCopy />}
              onClick={() => void copyReply()}
            >
              {copied ? "Nokopēts" : "Kopēt"}
            </ActionButton>
            <ActionButton type="button" variant="secondary" icon={<IconX />} onClick={onClose}>
              Aizvērt
            </ActionButton>
          </div>
        </form>
      </div>
    </div>
  );
}

function ClientSummary({
  client,
  meterCount,
}: {
  client: UtilityClient;
  meterCount: number;
}) {
  return (
    <>
      <p className="font-medium text-emerald-950">{client.address}</p>
      {client.name ? <p className="text-emerald-800">{client.name}</p> : null}
      <p className="text-emerald-800">{client.clientNumber}</p>
      <p className="text-emerald-800">Skaitītāji: {meterCount}</p>
      {client.email ? <p className="text-emerald-800">{client.email}</p> : null}
    </>
  );
}

export function AdminDemoEmailCard() {
  const { csrfToken } = useAdminData();
  const searchRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [hintsOpen, setHintsOpen] = useState(false);
  const [selectedClient, setSelectedClient] = useState<UtilityClient | null>(null);
  const [to, setTo] = useState("");
  const [addedEmails, setAddedEmails] = useState<string[]>([]);
  const [emailClientMap, setEmailClientMap] = useState<Record<string, UtilityClient[]>>({});
  const [draftLookup, setDraftLookup] = useState<{ email: string; clients: UtilityClient[] } | null>(
    null,
  );
  const [excludedClientIds, setExcludedClientIds] = useState<string[]>([]);
  const [entryMode, setEntryMode] = useState<EntryMode>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [preview, setPreview] = useState<ClientReadingEmail | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [confirmSendAll, setConfirmSendAll] = useState(false);
  const isBusy = pendingAction !== null;
  const lookup = useAdminClientLookup(query, [selectedClient]);

  const matchedEmailClients = useMemo(() => {
    const seen = new Set<string>();
    const matches: EmailRecipientClient[] = [];
    for (const email of addedEmails) {
      for (const client of emailClientMap[normalizeEmail(email)] ?? []) {
        if (seen.has(client.id)) {
          continue;
        }
        seen.add(client.id);
        matches.push({ client, recipient: email });
      }
    }
    return matches;
  }, [addedEmails, emailClientMap]);

  const emailClients = useMemo(
    () => matchedEmailClients.filter((item) => !excludedClientIds.includes(item.client.id)),
    [excludedClientIds, matchedEmailClients],
  );

  const draftEmail = to.trim();
  const draftHasNoContracts =
    entryMode !== "client" &&
    isValidEmail(draftEmail) &&
    draftLookup?.email === normalizeEmail(draftEmail) &&
    draftLookup.clients.length === 0;

  const hints = useMemo(() => {
    if (!query.trim() || isValidEmail(query)) {
      return [];
    }

    return lookup.clients
      .filter((client) => clientMatchesQuery(client, query))
      .slice(0, MAX_CLIENT_HINTS);
  }, [lookup.clients, query]);

  useEffect(() => {
    if (!hintsOpen) {
      return;
    }

    function onPointerDown(event: MouseEvent) {
      if (!searchRef.current?.contains(event.target as Node)) {
        setHintsOpen(false);
      }
    }

    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [hintsOpen]);

  function resetCard() {
    setQuery("");
    setHintsOpen(false);
    setSelectedClient(null);
    setTo("");
    setAddedEmails([]);
    setEmailClientMap({});
    setDraftLookup(null);
    setExcludedClientIds([]);
    setEntryMode(null);
    setConfirmSendAll(false);
  }

  async function addRecipientEmails(raw: string, reportUnmatched = false): Promise<boolean> {
    const emails = splitRecipientEmails(raw);
    if (emails.length === 0) {
      return false;
    }

    const nextEmails = [...addedEmails];
    const nextMap = { ...emailClientMap };
    const restoredIds = new Set<string>();
    let addedAny = false;
    let invalidEmail = "";

    for (const email of emails) {
      if (!isValidEmail(email)) {
        invalidEmail = email;
        continue;
      }

      const normalized = normalizeEmail(email);
      const matches = nextMap[normalized] ?? (await loadClientsForEmail(email));
      nextMap[normalized] = matches;
      if (matches.length === 0) {
        continue;
      }

      if (!nextEmails.some((item) => normalizeEmail(item) === normalized)) {
        nextEmails.push(email.trim());
      }
      for (const client of matches) {
        restoredIds.add(client.id);
      }
      addedAny = true;
    }

    setEmailClientMap(nextMap);

    if (!addedAny) {
      if (reportUnmatched) {
        setFeedback({
          message: invalidEmail && emails.length === 1
            ? "Norādiet derīgu saņēmēja e-pastu."
            : "Šim e-pastam nav piesaistītu līgumu.",
          variant: "error",
        });
      }
      return false;
    }

    setAddedEmails(nextEmails);
    setExcludedClientIds((current) => current.filter((id) => !restoredIds.has(id)));
    setEntryMode("email");
    setSelectedClient(null);
    setQuery("");
    setHintsOpen(false);
    setTo("");
    return true;
  }

  function enterEmailMode(email: string) {
    void addRecipientEmails(email, true).then((added) => {
      if (!added) {
        setEntryMode("email");
        setSelectedClient(null);
        setQuery("");
        setHintsOpen(false);
        setTo(email.trim());
        void loadClientsForEmail(email).then((clients) => {
          setDraftLookup({ email: normalizeEmail(email), clients });
        });
      }
    });
  }

  function removeEmailClient(clientId: string) {
    setExcludedClientIds((current) => (current.includes(clientId) ? current : [...current, clientId]));
  }

  function selectClient(client: UtilityClient) {
    if (addedEmails.length > 0 || entryMode === "email") {
      const email = client.email.trim();
      if (email) {
        void addRecipientEmails(email, true);
      } else {
        setFeedback({ message: "Šim klientam nav e-pasta.", variant: "error" });
      }
      setQuery("");
      setHintsOpen(false);
      return;
    }

    setTo((current) => {
      const previous = selectedClient?.email.trim() ?? "";
      const next = client.email.trim();
      if (!current.trim() || current.trim() === previous) {
        return next;
      }
      return current;
    });
    setSelectedClient(client);
    setEntryMode("client");
    setQuery("");
    setHintsOpen(false);
  }

  function onClientQueryChange(value: string) {
    setQuery(value);
    setHintsOpen(true);
    if (isValidEmail(value)) {
      enterEmailMode(value);
    }
  }

  function onRecipientChange(value: string) {
    if (entryMode === "client") {
      setTo(value);
      return;
    }

    const endsWithSeparator = /[,;\s]$/.test(value);
    const parts = splitRecipientEmails(value);
    if (endsWithSeparator || parts.length > 1) {
      void addRecipientEmails(value, endsWithSeparator).then((added) => {
        if (!added) {
          setTo(endsWithSeparator ? parts.join(" ") : value);
          if (addedEmails.length > 0 || parts.some((part) => isValidEmail(part))) {
            setEntryMode("email");
          }
        }
      });
      return;
    }

    if (isValidEmail(value)) {
      void loadClientsForEmail(value).then((matches) => {
        if (matches.length > 0) {
          void addRecipientEmails(value);
          return;
        }
        setTo(value);
        setEntryMode("email");
        setSelectedClient(null);
        setDraftLookup({ email: normalizeEmail(value), clients: matches });
      });
      return;
    }

    setTo(value);
    if (addedEmails.length > 0 || isValidEmail(value)) {
      setEntryMode("email");
      setSelectedClient(null);
      return;
    }

    if (entryMode === "email") {
      setEntryMode(null);
    }
  }

  function commitRecipientDraft() {
    if (entryMode === "client" || !to.trim()) {
      return;
    }
    void addRecipientEmails(to, true).then((added) => {
      if (!added && isValidEmail(to)) {
        setEntryMode("email");
        void loadClientsForEmail(to).then((clients) => {
          setDraftLookup({ email: normalizeEmail(to), clients });
        });
      }
    });
  }

  async function openPreview(clientId: string) {
    await runPendingAction(`preview:${clientId}`, (value) => {
      setPendingAction(value ? { type: "preview", clientId } : null);
    }, async () => {
      const response = await fetch(
        `/api/admin/settings/demo-email?clientId=${encodeURIComponent(clientId)}`,
        { headers: adminMutationHeaders(csrfToken) },
      );
      const json = (await response.json()) as ClientReadingEmail & {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || !json.success || !json.html) {
        setFeedback({
          message: json.message || "Neizdevās atvērt e-pasta dizainu.",
          variant: "error",
        });
        return;
      }

      setPreview({
        subject: json.subject,
        text: json.text,
        html: json.html,
        replyText: json.replyText,
      });
    });
  }

  async function sendOne(clientId: string, recipient: string) {
    if (!isValidEmail(recipient)) {
      setFeedback({ message: "Norādiet derīgu saņēmēja e-pastu.", variant: "error" });
      return;
    }

    await runPendingAction(`send:${clientId}`, (value) => {
      setPendingAction(value ? { type: "send", clientId } : null);
    }, async () => {
      const response = await fetch("/api/admin/settings/demo-email", {
        method: "POST",
        headers: adminMutationHeaders(csrfToken),
        body: JSON.stringify({
          clientId,
          to: recipient.trim(),
        }),
      });
      const json = (await response.json()) as { success?: boolean; message?: string };
      if (!response.ok || !json.success) {
        setFeedback({
          message: json.message || "Neizdevās nosūtīt demo e-pastu.",
          variant: "error",
        });
        return;
      }

      setFeedback({
        message: json.message || `Demo e-pasts nosūtīts uz ${recipient.trim()}.`,
        variant: "success",
      });
    });
  }

  async function sendAllForEmail() {
    if (emailClients.length === 0) {
      setFeedback({ message: "Ievadiet e-pastu, kuram ir piesaistīti līgumi.", variant: "error" });
      return;
    }

    const batches = new Map<string, string[]>();
    for (const item of emailClients) {
      const current = batches.get(item.recipient) ?? [];
      current.push(item.client.id);
      batches.set(item.recipient, current);
    }

    await runPendingAction("send-all", (value) => {
      setPendingAction(value ? { type: "send-all" } : null);
    }, async () => {
      const response = await fetch("/api/admin/settings/demo-email", {
        method: "POST",
        headers: adminMutationHeaders(csrfToken),
        body: JSON.stringify({
          batches: [...batches.entries()].map(([email, clientIds]) => ({ email, clientIds })),
        }),
      });
      const json = (await response.json()) as {
        success?: boolean;
        message?: string;
        failed?: number;
      };
      if (!response.ok || !json.success) {
        setFeedback({
          message: json.message || "Neizdevās nosūtīt demo e-pastus.",
          variant: "error",
        });
        return;
      }

      setFeedback({
        message: json.message || "Demo e-pasti nosūtīti.",
        variant: (json.failed ?? 0) > 0 ? "warning" : "success",
      });
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (entryMode === "client" && selectedClient) {
      void sendOne(selectedClient.id, to);
      return;
    }
    commitRecipientDraft();
  }

  const clientModeReady = entryMode === "client" && Boolean(selectedClient) && isValidEmail(to);
  const showHints = hintsOpen && query.trim().length > 0 && !isValidEmail(query);

  return (
    <>
      <form onSubmit={handleSubmit} className={`${cardClassName} space-y-4`}>
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Demo e-pasts klientiem</h2>
          <p className="mt-1 text-sm text-zinc-500">
            E-pasts izmanto saskaņoto dizainu. Vispirms izvēlieties līgumu, vai ievadiet klienta
            e-pastu, lai pievienotu visus šī e-pasta līgumus. Pēc pievienošanas lauks iztukšojas, un
            varat ierakstīt nākamo e-pastu. Katram līguma numuram aiziet sava vēstule, tāpat kā
            atgādinājumu cron. Sūta caur Resend.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div ref={searchRef}>
            <label htmlFor="demo-email-client" className={labelClassName}>
              Klients
            </label>
            <IconInput
              id="demo-email-client"
              type="text"
              value={query}
              autoComplete="off"
              placeholder="piem., 01012A, vārds, adrese vai e-pasts"
              role="combobox"
              aria-expanded={showHints}
              aria-controls="demo-email-client-hints"
              disabled={isBusy}
              onFocus={() => setHintsOpen(true)}
              onChange={(event) => onClientQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") {
                  return;
                }

                if (isValidEmail(query)) {
                  event.preventDefault();
                  enterEmailMode(query);
                  return;
                }

                if (hints[0]) {
                  event.preventDefault();
                  selectClient(hints[0]);
                }
              }}
              icon={<IconUsers className="size-4" />}
              wrapperClassName="mt-1"
            />
            {showHints ? (
              <ul
                id="demo-email-client-hints"
                role="listbox"
                className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-sm"
              >
                {hints.length === 0 ? (
                  <li className="px-3 py-2 text-sm text-zinc-500">Nav atrastu klientu</li>
                ) : (
                  hints.map((client) => (
                    <li key={client.id} role="option" aria-selected={client.id === selectedClient?.id}>
                      <button
                        type="button"
                        onClick={() => selectClient(client)}
                        className="flex w-full items-start px-3 py-2 text-left text-sm hover:bg-zinc-50"
                      >
                        <span>
                          <span className="block font-medium text-zinc-900">{client.address}</span>
                          {client.name ? <span className="block text-zinc-500">{client.name}</span> : null}
                          <span className="block text-zinc-500">{client.clientNumber}</span>
                        </span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            ) : null}
          </div>

          <div>
            <label htmlFor="demo-email-to" className={labelClassName}>
              Saņēmēja e-pasts
            </label>
            <IconInput
              id="demo-email-to"
              type="email"
              autoComplete="off"
              value={to}
              disabled={isBusy}
              onChange={(event) => onRecipientChange(event.target.value)}
              onBlur={commitRecipientDraft}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || entryMode === "client") {
                  return;
                }
                event.preventDefault();
                commitRecipientDraft();
              }}
              placeholder="klients@example.com"
              icon={<IconMail className="size-4" />}
              wrapperClassName="mt-1"
            />
            {emailClients.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-2">
                {emailClients.map(({ client, recipient }) => (
                  <li
                    key={client.id}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 py-1 pl-2.5 pr-1 text-sm text-emerald-950"
                    title={`${client.address} · ${recipient}`}
                  >
                    <span className="truncate font-medium">{client.clientNumber}</span>
                    <button
                      type="button"
                      aria-label={`Noņemt ${client.clientNumber}`}
                      title="Noņemt"
                      disabled={isBusy}
                      onClick={() => removeEmailClient(client.id)}
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <IconX className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-1 text-xs text-zinc-500">
              {entryMode === "email" || addedEmails.length > 0
                ? "Ievadiet e-pastu, lai pievienotu tā līgumus. Lauks pēc tam iztukšojas, un varat pievienot nākamo adresi. Vēstules aiziet uz attiecīgo e-pastu."
                : "Izvēloties klientu, lauks aizpildās ar viņa e-pastu, ja pats neesat ierakstījis citu adresi. Ja vispirms ierakstāt e-pastu, parādās visi šī e-pasta līgumi."}
            </p>
          </div>
        </div>

        {entryMode === "client" && selectedClient ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-emerald-800">Izvēlētais klients</p>
                <ClientSummary
                  client={selectedClient}
                  meterCount={meterCountFor(selectedClient)}
                />
              </div>
              <TooltipIconButton
                tooltip="Noņemt izvēli"
                icon={<IconX className="size-4" />}
                variant="none"
                disabled={isBusy}
                onClick={resetCard}
              />
            </div>
          </div>
        ) : addedEmails.length > 0 || draftHasNoContracts ? (
          <div className="space-y-2">
            {draftHasNoContracts ? (
              <p className="text-sm text-zinc-600">Šim e-pastam nav piesaistītu līgumu.</p>
            ) : null}
            {addedEmails.length > 0 ? (
              <p className="text-sm text-zinc-600">
                {emailClients.length === 0
                  ? "Nav atlasītu līgumu. Noņemtie klienti nesaņems demo e-pastu."
                  : emailClients.length === 1
                    ? "Atlasīts 1 līgums."
                    : `Atlasīti ${emailClients.length} līgumi. Katrs saņem savu vēstuli.`}
              </p>
            ) : null}
            {emailClients.map(({ client, recipient }) => {
              const previewLoading =
                pendingAction?.type === "preview" && pendingAction.clientId === client.id;
              const sendLoading = pendingAction?.type === "send" && pendingAction.clientId === client.id;
              return (
                <div
                  key={client.id}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm"
                >
                  <ClientSummary client={client} meterCount={meterCountFor(client)} />
                  <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                    <ActionButton
                      type="button"
                      variant="secondary"
                      icon={<IconEye />}
                      disabled={isBusy}
                      loading={previewLoading}
                      onClick={() => void openPreview(client.id)}
                    >
                      Apskatīt dizainu
                    </ActionButton>
                    <ActionButton
                      type="button"
                      variant="primary"
                      icon={<IconSend />}
                      disabled={isBusy}
                      loading={sendLoading}
                      onClick={() => void sendOne(client.id, recipient)}
                    >
                      Nosūtīt
                    </ActionButton>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-zinc-500">
            Ievadiet klienta numuru, vārdu vai adresi un izvēlieties no hint saraksta, vai ierakstiet
            e-pastu, lai pievienotu visus šī e-pasta līgumus.
          </p>
        )}

        {entryMode === "client" ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ActionButton
              type="button"
              variant="secondary"
              icon={<IconEye />}
              disabled={!selectedClient || isBusy}
              loading={pendingAction?.type === "preview"}
              onClick={() => selectedClient && void openPreview(selectedClient.id)}
            >
              Apskatīt dizainu
            </ActionButton>
            <ActionButton
              type="submit"
              variant="primary"
              icon={<IconSend />}
              loading={pendingAction?.type === "send"}
              disabled={!clientModeReady || isBusy}
            >
              Nosūtīt demo
            </ActionButton>
          </div>
        ) : null}

        {emailClients.length > 1 ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ActionButton
              type="button"
              variant="primary"
              icon={<IconSend />}
              loading={pendingAction?.type === "send-all"}
              disabled={isBusy}
              onClick={() => setConfirmSendAll(true)}
            >
              Nosūtīt visus
            </ActionButton>
          </div>
        ) : null}

        {entryMode || addedEmails.length > 0 || to.trim() ? (
          <div className="flex justify-end">
            <ActionButton
              type="button"
              variant="secondary"
              icon={<IconX />}
              disabled={isBusy}
              onClick={resetCard}
            >
              Notīrīt
            </ActionButton>
          </div>
        ) : null}
      </form>

      {preview ? <DemoEmailPreviewModal preview={preview} onClose={() => setPreview(null)} /> : null}

      {confirmSendAll ? (
        <ConfirmCloseDialog
          title="Nosūtīt visus e-pastus?"
          message={`Nosūtīt ${emailClients.length} vēstules? Katrs līguma numurs saņem savu e-pastu uz attiecīgo adresi, tāpat kā atgādinājumu cron.`}
          confirmLabel="Nosūtīt"
          cancelLabel="Atcelt"
          onCancel={() => setConfirmSendAll(false)}
          onConfirm={async () => {
            await sendAllForEmail();
            setConfirmSendAll(false);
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
    </>
  );
}
