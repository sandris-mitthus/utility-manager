"use client";

import { useState } from "react";
import { ActionButton } from "@/app/components/ui/action-button";
import { IconCopy } from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";

type CopyableTextBlockProps = {
  text: string;
  label?: string;
  actionLabel?: string;
};

export function CopyableTextBlock({
  text,
  label = "Ieteicamais e-pasta teksts",
  actionLabel,
}: CopyableTextBlockProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    let copiedText = false;
    try {
      await navigator.clipboard.writeText(text);
      copiedText = true;
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.readOnly = true;
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      copiedText = document.execCommand("copy");
      area.remove();
    }

    if (!copiedText) {
      setCopied(false);
      return;
    }

    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="mt-3 rounded-lg border border-zinc-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-3 py-2">
        <span className="text-xs font-medium text-zinc-600">{label}</span>
        {actionLabel ? (
          <ActionButton type="button" variant="secondary" icon={<IconCopy />} onClick={() => void handleCopy()}>
            {copied ? "Nokopēts" : actionLabel}
          </ActionButton>
        ) : (
          <TooltipIconButton
            tooltip={copied ? "Teksts nokopēts" : "Kopēt tekstu starpliktuvē"}
            icon={<IconCopy />}
            variant="secondary"
            onClick={() => void handleCopy()}
          />
        )}
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap px-3 py-3 font-mono text-xs leading-relaxed text-zinc-800">
        {text}
      </pre>
    </div>
  );
}
