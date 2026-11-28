"use client";

import { FormEvent, SyntheticEvent, useEffect, useMemo, useRef, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import { ActionButton } from "@/app/components/ui/action-button";
import { FeedbackToast, type FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import { cardClassName, labelClassName, modalFooterClassName } from "@/app/components/ui/form-styles";
import { IconInput } from "@/app/components/ui/icon-input";
import { IconCopy, IconEye, IconMail, IconSend, IconUsers, IconX } from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { useModalKeyboard } from "@/app/components/ui/use-modal-keyboard";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import { runPendingAction } from "@/app/lib/run-pending-action";
import { type ClientReadingEmail } from "@/app/lib/utility/client-reading-email";
import { getClientMeters, normalizeLookup } from "@/app/lib/utility/helpers";
import type { UtilityClient } from "@/app/lib/utility/types";

const MAX_CLIENT_HINTS = 20;

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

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

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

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
      }).catch(() => undefined);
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

export function AdminDemoEmailCard() {
  const { state, csrfToken } = useAdminData();
  const searchRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [hintsOpen, setHintsOpen] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [to, setTo] = useState("");
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [preview, setPreview] = useState<ClientReadingEmail | null>(null);
  const [pendingAction, setPendingAction] = useState<"preview" | "send" | null>(null);
  const isBusy = pendingAction !== null;

  const selectedClient = useMemo(
    () => state.clients.find((client) => client.id === selectedClientId) ?? null,
    [selectedClientId, state.clients],
  );

  const hints = useMemo(() => {
    if (!query.trim()) {
      return [];
    }

    const matches: UtilityClient[] = [];
    for (const client of state.clients) {
      if (clientMatchesQuery(client, query)) {
        matches.push(client);
      }
      if (matches.length >= MAX_CLIENT_HINTS) {
        break;
      }
    }
    return matches;
  }, [query, state.clients]);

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

  function selectClient(client: UtilityClient) {
    setTo((current) => {
      const previous = selectedClient?.email.trim() ?? "";
      const next = client.email.trim();
      if (!current.trim() || current.trim() === previous) {
        return next;
      }
      return current;
    });
    setSelectedClientId(client.id);
    setQuery("");
    setHintsOpen(false);
  }

  async function openPreview() {
    if (!selectedClient) {
      return;
    }

    await runPendingAction("preview", setPendingAction, async () => {
      const response = await fetch(
        `/api/admin/settings/demo-email?clientId=${encodeURIComponent(selectedClient.id)}`,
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

  async function sendDemo() {
    if (!selectedClient || !isEmail(to)) {
      setFeedback({ message: "Izvēlieties klientu un norādiet saņēmēja e-pastu.", variant: "error" });
      return;
    }

    await runPendingAction("send", setPendingAction, async () => {
      const response = await fetch("/api/admin/settings/demo-email", {
        method: "POST",
        headers: adminMutationHeaders(csrfToken),
        body: JSON.stringify({
          clientId: selectedClient.id,
          to: to.trim(),
          origin: window.location.origin,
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
        message: json.message || `Demo e-pasts nosūtīts uz ${to.trim()}.`,
        variant: "success",
      });
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendDemo();
  }

  const canSend = Boolean(selectedClient) && isEmail(to);
  const meterCount = selectedClient ? getClientMeters(state, selectedClient.id).length : 0;

  return (
    <>
      <form onSubmit={handleSubmit} className={`${cardClassName} space-y-4`}>
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Demo e-pasts klientiem</h2>
          <p className="mt-1 text-sm text-zinc-500">
            E-pasts izmanto saskaņoto dizainu un aizpilda izvēlētā klienta numuru un viņa skaitītāju rindas.
            Saņēmējs var būt klienta adrese vai cita, piemēram, jūsu. Sūta caur Resend.
          </p>
        </div>

        <div ref={searchRef}>
          <label htmlFor="demo-email-client" className={labelClassName}>
            Klients
          </label>
          <IconInput
            id="demo-email-client"
            type="text"
            value={query}
            autoComplete="off"
            placeholder="piem., 01012A, vārds vai adrese"
            role="combobox"
            aria-expanded={hintsOpen && query.trim().length > 0}
            aria-controls="demo-email-client-hints"
            onFocus={() => setHintsOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setHintsOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && hints[0]) {
                event.preventDefault();
                selectClient(hints[0]);
              }
            }}
            icon={<IconUsers className="size-4" />}
            wrapperClassName="mt-1"
          />
          {hintsOpen && query.trim() ? (
            <ul
              id="demo-email-client-hints"
              role="listbox"
              className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-sm"
            >
              {hints.length === 0 ? (
                <li className="px-3 py-2 text-sm text-zinc-500">Nav atrastu klientu</li>
              ) : (
                hints.map((client) => (
                  <li key={client.id} role="option" aria-selected={client.id === selectedClientId}>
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

        {selectedClient ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
            <p className="text-emerald-800">Izvēlētais klients</p>
            <p className="font-medium text-emerald-950">{selectedClient.address}</p>
            {selectedClient.name ? <p className="text-emerald-800">{selectedClient.name}</p> : null}
            <p className="text-emerald-800">{selectedClient.clientNumber}</p>
            <p className="text-emerald-800">Skaitītāji: {meterCount}</p>
            {selectedClient.email ? <p className="text-emerald-800">{selectedClient.email}</p> : null}
          </div>
        ) : (
          <p className="text-sm text-zinc-500">
            Ievadiet klienta kodu, vārdu vai adresi un izvēlieties no hint saraksta.
          </p>
        )}

        <div>
          <label htmlFor="demo-email-to" className={labelClassName}>
            Saņēmēja e-pasts
          </label>
          <IconInput
            id="demo-email-to"
            type="email"
            autoComplete="off"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            placeholder="klients@example.com"
            icon={<IconMail className="size-4" />}
            wrapperClassName="mt-1"
          />
          <p className="mt-1 text-xs text-zinc-500">
            Izvēloties klientu, lauks aizpildās ar viņa e-pastu, ja pats neesat ierakstījis citu adresi.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <ActionButton
            type="button"
            variant="secondary"
            icon={<IconEye />}
            disabled={!selectedClient || isBusy}
            loading={pendingAction === "preview"}
            onClick={() => void openPreview()}
          >
            Apskatīt dizainu
          </ActionButton>
          <ActionButton
            type="submit"
            variant="primary"
            icon={<IconSend />}
            loading={pendingAction === "send"}
            disabled={!canSend || isBusy}
          >
            Nosūtīt demo
          </ActionButton>
        </div>
      </form>

      {preview ? <DemoEmailPreviewModal preview={preview} onClose={() => setPreview(null)} /> : null}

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
