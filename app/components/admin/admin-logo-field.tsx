"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAdminData } from "@/app/components/admin-data-provider";
import { ActionButton } from "@/app/components/ui/action-button";
import { FeedbackToast, type FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import { labelClassName } from "@/app/components/ui/form-styles";
import { IconInput } from "@/app/components/ui/icon-input";
import { IconSettings, IconTrash } from "@/app/components/ui/icons";
import { runPendingAction } from "@/app/lib/run-pending-action";
import { ADMIN_MUTATION_HEADER, adminMutationHeaders } from "@/app/lib/security/admin-api";
import {
  clampLogoHeightPx,
  MAX_LOGO_HEIGHT_PX,
  MIN_LOGO_HEIGHT_PX,
  publicLogoUrl,
} from "@/app/lib/settings/types";

type FeedbackState = {
  message: string;
  variant: FeedbackToastVariant;
};

export function AdminLogoField({ aside }: { aside?: ReactNode }) {
  const router = useRouter();
  const { state, csrfToken } = useAdminData();
  const [logoVersion, setLogoVersion] = useState(state.logoVersion);
  const [savedHeight, setSavedHeight] = useState(state.logoHeightPx);
  const [heightDraft, setHeightDraft] = useState(String(state.logoHeightPx));
  const [dragOver, setDragOver] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [pendingAction, setPendingAction] = useState<"logo" | "logo-remove" | "height" | null>(null);
  const isBusy = pendingAction !== null;
  const logoUrl = logoVersion ? publicLogoUrl(logoVersion) : null;
  const typedHeight = Number(heightDraft);
  const previewHeight =
    Number.isFinite(typedHeight) && typedHeight >= MIN_LOGO_HEIGHT_PX && typedHeight <= MAX_LOGO_HEIGHT_PX
      ? Math.round(typedHeight)
      : savedHeight;

  async function uploadLogo(file: File) {
    if (isBusy) {
      return;
    }

    await runPendingAction("logo", setPendingAction, async () => {
      const body = new FormData();
      body.set("logo", file);
      const response = await fetch("/api/admin/settings/logo", {
        method: "POST",
        headers: { [ADMIN_MUTATION_HEADER]: csrfToken },
        body,
      });
      const json = (await response.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        logoVersion?: string;
      } | null;
      if (!response.ok || !json?.success || !json.logoVersion) {
        setFeedback({ message: json?.message || "Neizdevās augšupielādēt logotipu.", variant: "error" });
        return;
      }

      setLogoVersion(json.logoVersion);
      router.refresh();
      setFeedback({ message: "Logotips saglabāts.", variant: "success" });
    });
  }

  async function saveHeight() {
    const next = clampLogoHeightPx(heightDraft);
    setHeightDraft(String(next));
    if (next === savedHeight || isBusy) {
      return;
    }

    await runPendingAction("height", setPendingAction, async () => {
      const response = await fetch("/api/admin/settings/logo", {
        method: "PATCH",
        headers: adminMutationHeaders(csrfToken),
        body: JSON.stringify({ heightPx: next }),
      });
      const json = (await response.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        logoHeightPx?: number;
      } | null;
      if (!response.ok || !json?.success) {
        setHeightDraft(String(savedHeight));
        setFeedback({ message: json?.message || "Neizdevās saglabāt augstumu.", variant: "error" });
        return;
      }

      const saved = clampLogoHeightPx(json.logoHeightPx ?? next);
      setSavedHeight(saved);
      setHeightDraft(String(saved));
      router.refresh();
      setFeedback({ message: "Logotipa augstums saglabāts.", variant: "success" });
    });
  }

  async function removeLogo() {
    await runPendingAction("logo-remove", setPendingAction, async () => {
      const response = await fetch("/api/admin/settings/logo", {
        method: "DELETE",
        headers: { [ADMIN_MUTATION_HEADER]: csrfToken },
      });
      const json = (await response.json().catch(() => null)) as { success?: boolean; message?: string } | null;
      if (!response.ok || !json?.success) {
        setFeedback({ message: json?.message || "Neizdevās noņemt logotipu.", variant: "error" });
        return;
      }

      setLogoVersion("");
      router.refresh();
      setFeedback({ message: "Logotips noņemts.", variant: "success" });
    });
  }

  const heightField = (
    <div>
      <label htmlFor="settings-logo-height" className={labelClassName}>
        Augstums sākumlapā
      </label>
      <IconInput
        id="settings-logo-height"
        type="number"
        min={MIN_LOGO_HEIGHT_PX}
        max={MAX_LOGO_HEIGHT_PX}
        step={1}
        inputMode="numeric"
        value={heightDraft}
        disabled={isBusy}
        onChange={(event) => setHeightDraft(event.target.value)}
        onBlur={() => void saveHeight()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        icon={<IconSettings className="size-4" />}
        suffix="px"
        wrapperClassName="mt-1"
      />
      <p className="mt-1 text-xs text-zinc-500">
        No {MIN_LOGO_HEIGHT_PX} līdz {MAX_LOGO_HEIGHT_PX} px. Augstums attiecas uz sākumlapu.
      </p>
    </div>
  );

  return (
    <div>
      <p className={labelClassName}>Logotips</p>
      <div className="mt-1 flex flex-wrap items-start gap-3">
        <label
          htmlFor="settings-logo"
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            const file = event.dataTransfer.files[0];
            if (file) {
              void uploadLogo(file);
            }
          }}
          className={`flex min-h-28 w-full max-w-md cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-4 text-center text-sm text-zinc-500 ${
            dragOver ? "border-zinc-900 bg-zinc-50" : "border-zinc-300 bg-white"
          }`}
        >
          {pendingAction === "logo" ? (
            <span>Augšupielādē…</span>
          ) : logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt=""
              className="w-auto max-w-full object-contain"
              style={{ height: previewHeight }}
            />
          ) : (
            <span>Ievelciet attēlu šeit vai izvēlieties failu</span>
          )}
          <span className="text-xs text-zinc-400">PNG, JPG, WEBP vai GIF, līdz 1 MB</span>
          <input
            id="settings-logo"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            disabled={isBusy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) {
                void uploadLogo(file);
              }
            }}
          />
        </label>
        {logoUrl ? (
          <ActionButton
            type="button"
            variant="danger"
            loading={pendingAction === "logo-remove"}
            disabled={isBusy}
            icon={<IconTrash />}
            onClick={() => void removeLogo()}
          >
            Noņemt
          </ActionButton>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-zinc-500">
        Rādās sākumlapā virs klienta numura formas, administrācijas joslā un kā pārlūka ikona.
      </p>
      {aside ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {heightField}
          {aside}
        </div>
      ) : (
        <div className="mt-3 max-w-xs">{heightField}</div>
      )}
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
