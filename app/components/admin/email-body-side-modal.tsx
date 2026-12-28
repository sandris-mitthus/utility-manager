"use client";

import { useEffect } from "react";
import { IconX } from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { formatDateTimeDisplay } from "@/app/lib/format-date";
import { formatReading } from "@/app/lib/utility/helpers";
import {
  getQuotedTemplateReadings,
  stripQuotedEmailReply,
} from "@/app/lib/utility/parse-meter-email";
import type { EmailInboxMessage } from "@/app/lib/utility/types";

type EmailBodySideModalProps = {
  message: EmailInboxMessage;
  onClose: () => void;
};

export function EmailBodySideModal({ message, onClose }: EmailBodySideModalProps) {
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

  const receivedLabel = message.receivedAt
    ? formatDateTimeDisplay(message.receivedAt)
    : formatDateTimeDisplay(message.fetchedAt);
  const bodyText =
    stripQuotedEmailReply(message.bodyText) ||
    message.subject.trim() ||
    "E-pasta teksts nav pieejams.";
  const quotedReadings = getQuotedTemplateReadings(message.bodyText);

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
        aria-labelledby="email-body-side-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-100 px-6 py-5">
          <div className="min-w-0">
            <h3
              id="email-body-side-modal-title"
              className="break-words text-base font-semibold text-zinc-900"
            >
              {message.subject || "(bez tēmas)"}
            </h3>
            <p className="mt-1 break-all text-sm text-zinc-500">
              {message.fromAddress || "Nezināms sūtītājs"}
            </p>
            <p className="mt-1 text-xs text-zinc-500">{receivedLabel}</p>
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
          <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-6 text-zinc-700">
            {bodyText}
          </pre>
          {quotedReadings.length > 0 ? (
            <div className="mt-5 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3">
              <p className="text-xs text-zinc-500">Klients ierakstīja citētajā veidnē</p>
              <ul className="mt-2 space-y-1 text-sm text-zinc-700">
                {quotedReadings.map((reading) => (
                  <li key={reading.meterNumber}>
                    {reading.label} ({reading.meterNumber}):{" "}
                    <strong>{formatReading(reading.currentValue)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
