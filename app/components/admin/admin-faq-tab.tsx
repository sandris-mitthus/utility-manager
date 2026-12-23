"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import { ActionButton } from "@/app/components/ui/action-button";
import { ConfirmCloseDialog } from "@/app/components/ui/confirm-close-dialog";
import { FeedbackToast, type FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import {
  cardClassName,
  inputClassName,
  labelClassName,
  modalFooterClassName,
} from "@/app/components/ui/form-styles";
import { IconInput } from "@/app/components/ui/icon-input";
import {
  IconChevronDown,
  IconEye,
  IconEyeSlash,
  IconMessage,
  IconPencil,
  IconPlus,
  IconSave,
  IconTrash,
  IconX,
} from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { useModalKeyboard } from "@/app/components/ui/use-modal-keyboard";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import { runPendingAction } from "@/app/lib/run-pending-action";
import type { FaqRecord } from "@/app/lib/utility/types";

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

type FaqDraft = {
  id: string;
  question: string;
  answer: string;
  hidden: boolean;
  showCopy: boolean;
};

function emptyDraft(): FaqDraft {
  return { id: "", question: "", answer: "", hidden: false, showCopy: false };
}

function draftFromItem(item: FaqRecord): FaqDraft {
  return {
    id: item.id,
    question: item.question,
    answer: item.answer,
    hidden: item.hidden,
    showCopy: item.showCopy,
  };
}

export function AdminFaqTab() {
  const { csrfToken } = useAdminData();
  const [items, setItems] = useState<FaqRecord[] | null>(null);
  const [draft, setDraft] = useState<FaqDraft | null>(null);
  const [itemToDelete, setItemToDelete] = useState<FaqRecord | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const isBusy = pendingAction !== null;

  async function readItems(response: Response) {
    const json = (await response.json()) as { success?: boolean; message?: string; data?: FaqRecord[] };
    if (!response.ok || !json.success || !json.data) {
      throw new Error(json.message || "Neizdevās ielādēt jautājumus.");
    }
    return json.data;
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/faq", {
          headers: adminMutationHeaders(csrfToken),
        });
        const next = await readItems(response);
        if (!cancelled) {
          setItems(next);
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Neizdevās ielādēt jautājumus.");
          setItems([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [csrfToken]);

  async function mutate(path: string, init: RequestInit, pendingKey: string, successMessage: string) {
    let ok = false;
    await runPendingAction(pendingKey, setPendingAction, async () => {
      const response = await fetch(path, {
        ...init,
        headers: adminMutationHeaders(csrfToken),
      });
      try {
        const next = await readItems(response);
        setItems(next);
        setFeedback({ message: successMessage, variant: "success" });
        ok = true;
      } catch (error) {
        setFeedback({
          message: error instanceof Error ? error.message : "Neizdevās saglabāt jautājumu.",
          variant: "error",
        });
      }
    });
    return ok;
  }

  return (
    <div className="space-y-6">
      <section className={cardClassName}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">Biežāk uzdotie jautājumi</h2>
            <p className="mt-1 max-w-2xl text-sm text-zinc-500">
              Šie jautājumi rādās sākumlapā. Paslēptos apmeklētāji neredz. Atbildē varat lietot{" "}
              <span className="font-medium text-zinc-700">{"{phone}"}</span>,{" "}
              <span className="font-medium text-zinc-700">{"{sms}"}</span>,{" "}
              <span className="font-medium text-zinc-700">{"{whatsapp}"}</span>,{" "}
              <span className="font-medium text-zinc-700">{"{email}"}</span> un{" "}
              <span className="font-medium text-zinc-700">{"{periods}"}</span>. Tie nomainās ar
              iestatījumos norādīto numuru, e-pastu vai rādījumu periodu.
            </p>
          </div>
          <ActionButton
            type="button"
            variant="primary"
            icon={<IconPlus />}
            disabled={isBusy || items === null}
            onClick={() => setDraft(emptyDraft())}
          >
            Pievienot
          </ActionButton>
        </div>

        {items === null ? (
          <p className="mt-6 text-sm text-zinc-500">Ielādējam jautājumus…</p>
        ) : loadError ? (
          <p className="mt-6 text-sm text-red-600">{loadError}</p>
        ) : items.length === 0 ? (
          <p className="mt-6 text-sm text-zinc-500">Vēl nav neviena jautājuma.</p>
        ) : (
          <ul className="mt-6 divide-y divide-zinc-100 rounded-lg border border-zinc-200">
            {items.map((item, index) => (
              <li key={item.id} className="flex items-start gap-3 px-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-medium ${item.hidden ? "text-zinc-400" : "text-zinc-900"}`}>
                    {item.question}
                  </p>
                  <p className="mt-1 line-clamp-2 text-sm text-zinc-500">{item.answer}</p>
                  <p className="mt-1 text-xs text-zinc-400">
                    {item.hidden ? "Paslēpts sākumlapā" : "Redzams sākumlapā"}
                    {item.showCopy ? " · ar kopējamo tekstu" : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <TooltipIconButton
                    tooltip="Uz augšu"
                    icon={<IconChevronDown className="size-4 rotate-180" />}
                    variant="none"
                    disabled={isBusy || index === 0}
                    onClick={() =>
                      void mutate(
                        "/api/admin/faq",
                        { method: "PATCH", body: JSON.stringify({ id: item.id, direction: "up" }) },
                        `move:${item.id}`,
                        "Secība saglabāta. Sākumlapa rāda šo sarakstu.",
                      )
                    }
                  />
                  <TooltipIconButton
                    tooltip="Uz leju"
                    icon={<IconChevronDown className="size-4" />}
                    variant="none"
                    disabled={isBusy || index === items.length - 1}
                    onClick={() =>
                      void mutate(
                        "/api/admin/faq",
                        { method: "PATCH", body: JSON.stringify({ id: item.id, direction: "down" }) },
                        `move:${item.id}`,
                        "Secība saglabāta. Sākumlapa rāda šo sarakstu.",
                      )
                    }
                  />
                  <TooltipIconButton
                    tooltip={item.hidden ? "Rādīt sākumlapā" : "Paslēpt sākumlapā"}
                    icon={item.hidden ? <IconEye className="size-4" /> : <IconEyeSlash className="size-4" />}
                    variant="none"
                    disabled={isBusy}
                    onClick={() =>
                      void mutate(
                        "/api/admin/faq",
                        {
                          method: "PATCH",
                          body: JSON.stringify({ id: item.id, hidden: !item.hidden }),
                        },
                        `hide:${item.id}`,
                        item.hidden
                          ? "Jautājums atkal rādās sākumlapā."
                          : "Jautājums paslēpts sākumlapā.",
                      )
                    }
                  />
                  <TooltipIconButton
                    tooltip="Labot"
                    icon={<IconPencil className="size-4" />}
                    variant="none"
                    disabled={isBusy}
                    onClick={() => setDraft(draftFromItem(item))}
                  />
                  <TooltipIconButton
                    tooltip="Dzēst"
                    icon={<IconTrash className="size-4" />}
                    variant="danger"
                    disabled={isBusy}
                    onClick={() => setItemToDelete(item)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {draft ? (
        <FaqFormModal
          draft={draft}
          busy={isBusy}
          onClose={() => setDraft(null)}
          onSave={async (next) => {
            const ok = await mutate(
              "/api/admin/faq",
              {
                method: "POST",
                body: JSON.stringify({
                  ...(next.id ? { id: next.id } : {}),
                  question: next.question,
                  answer: next.answer,
                  hidden: next.hidden,
                  showCopy: next.showCopy,
                }),
              },
              "save",
              "Jautājums saglabāts. Sākumlapa rāda šo sarakstu.",
            );
            if (ok) {
              setDraft(null);
            }
          }}
        />
      ) : null}

      {itemToDelete ? (
        <ConfirmCloseDialog
          title="Dzēst jautājumu?"
          message={`Vai tiešām vēlaties dzēst „${itemToDelete.question}”? Šo darbību nevar atsaukt.`}
          confirmLabel="Dzēst"
          confirmVariant="danger"
          onConfirm={() => {
            const id = itemToDelete.id;
            setItemToDelete(null);
            void mutate(
              `/api/admin/faq?id=${encodeURIComponent(id)}`,
              { method: "DELETE" },
              `delete:${id}`,
              "Jautājums dzēsts.",
            );
          }}
          onCancel={() => setItemToDelete(null)}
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

function FaqFormModal({
  draft,
  busy,
  onClose,
  onSave,
}: {
  draft: FaqDraft;
  busy: boolean;
  onClose: () => void;
  onSave: (draft: FaqDraft) => Promise<void>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [question, setQuestion] = useState(draft.question);
  const [answer, setAnswer] = useState(draft.answer);
  const [hidden, setHidden] = useState(draft.hidden);
  const [showCopy, setShowCopy] = useState(draft.showCopy);
  const [pendingAction, setPendingAction] = useState<"cancel" | "save" | null>(null);
  const isBusy = busy || pendingAction !== null;
  const isExisting = draft.id !== "";

  const dirty = useMemo(() => {
    return (
      question.trim() !== draft.question.trim() ||
      answer.trim() !== draft.answer.trim() ||
      hidden !== draft.hidden ||
      showCopy !== draft.showCopy
    );
  }, [answer, draft, hidden, question, showCopy]);

  const { confirmCloseOpen, confirmClose, dismissConfirmClose, requestBackdropClose } = useModalKeyboard({
    formRef,
    hasUnsavedChanges: dirty,
    onClose,
    blockKeyboard: pendingAction !== null,
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question.trim() || !answer.trim()) {
      return;
    }

    await runPendingAction("save", setPendingAction, () =>
      onSave({
        id: draft.id,
        question: question.trim(),
        answer: answer.trim(),
        hidden,
        showCopy,
      }),
    );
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
        aria-labelledby="faq-form-title"
        onClick={(event) => event.stopPropagation()}
      >
        <form ref={formRef} onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-start justify-between gap-3 px-6 pt-6">
            <div>
              <h3 id="faq-form-title" className="text-base font-semibold text-zinc-900">
                {isExisting ? "Labot jautājumu" : "Jauns jautājums"}
              </h3>
            </div>
            <TooltipIconButton
              tooltip="Aizvērt"
              tooltipPlacement="bottom"
              icon={<IconX className="size-4" />}
              variant="none"
              disabled={isBusy}
              onClick={() => void runPendingAction("cancel", setPendingAction, onClose)}
            />
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
            <div>
              <label htmlFor="faq-question" className={labelClassName}>
                Jautājums
              </label>
              <IconInput
                id="faq-question"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Kur atrodams klienta numurs?"
                maxLength={300}
                required
                icon={<IconMessage className="size-4" />}
                wrapperClassName="mt-1"
              />
            </div>
            <div>
              <label htmlFor="faq-answer" className={labelClassName}>
                Atbilde
              </label>
              <textarea
                id="faq-answer"
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                rows={6}
                maxLength={4000}
                required
                className={`${inputClassName} mt-1 min-h-32 resize-y`}
                placeholder="Zvaniet uz {phone}."
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-700">
              <input
                type="checkbox"
                checked={showCopy}
                onChange={(event) => setShowCopy(event.target.checked)}
                className="size-4"
              />
              Rādīt kopējamo rādījumu tekstu
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-700">
              <input
                type="checkbox"
                checked={hidden}
                onChange={(event) => setHidden(event.target.checked)}
                className="size-4"
              />
              Paslēpt sākumlapā
            </label>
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
              disabled={isBusy || !dirty || !question.trim() || !answer.trim()}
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
    </div>
  );
}
