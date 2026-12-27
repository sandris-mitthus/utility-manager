"use client";

import { useState } from "react";
import { ActionButton } from "@/app/components/ui/action-button";
import { FeedbackToast, type FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import { cardClassName } from "@/app/components/ui/form-styles";
import { IconCopy, IconGauge } from "@/app/components/ui/icons";

type ClientReplyCopyPanelProps = {
  replyText: string;
  readingUrl: string;
};

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true;
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  }
}

export function ClientReplyCopyPanel({ replyText, readingUrl }: ClientReplyCopyPanelProps) {
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  async function handleCopy() {
    const ok = await copyText(replyText);
    if (!ok) {
      setCopied(false);
      setFeedback({
        message: "Neizdevās nokopēt. Atlasiet tekstu un nokopējiet to manuāli.",
        variant: "error",
      });
      return;
    }

    setCopied(true);
    setFeedback({
      message: "Teksts nokopēts. Atgriezieties e-pastā un ielīmējiet to atbildē.",
      variant: "success",
    });
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <div className={`${cardClassName} mx-auto w-full max-w-xl`}>
        <h1 className="text-lg font-semibold text-zinc-900">Atbildes teksts e-pastam</h1>
        <p className="mt-2 text-sm text-zinc-600">
          Nokopējiet šīs rindas, atgriezieties e-pastā un ielīmējiet tās atbildē. Pelēkā teksta vietā
          ierakstiet skaitītāja rādījumu.
        </p>
        <pre className="mt-4 overflow-x-auto whitespace-pre-wrap rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 font-mono text-sm leading-relaxed text-zinc-900">
          {replyText}
        </pre>
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <ActionButton
            type="button"
            variant="secondary"
            icon={<IconGauge />}
            onClick={() => {
              window.location.href = readingUrl;
            }}
          >
            Nodot rādījumus
          </ActionButton>
          <ActionButton
            type="button"
            variant="primary"
            icon={<IconCopy />}
            onClick={() => void handleCopy()}
          >
            {copied ? "Nokopēts" : "Kopēt"}
          </ActionButton>
        </div>
      </div>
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
