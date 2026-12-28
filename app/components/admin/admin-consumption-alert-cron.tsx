"use client";

import { useEffect, useState } from "react";
import { useAdminData } from "@/app/components/admin-data-provider";
import type { FeedbackToastVariant } from "@/app/components/ui/feedback-toast";
import { labelClassName } from "@/app/components/ui/form-styles";
import { IconInput, PasswordInput } from "@/app/components/ui/icon-input";
import { IconCopy, IconLink, IconSpinner } from "@/app/components/ui/icons";
import { TooltipIconButton } from "@/app/components/ui/tooltip-button";
import { formatDateTimeDisplay } from "@/app/lib/format-date";
import { adminMutationHeaders } from "@/app/lib/security/admin-api";
import { publicSitePath } from "@/app/lib/settings/types";

type AlertStatus = {
  lastRunAt: string | null;
  lastError: string;
  sentCount: number;
  pendingCount: number;
  stoppedCount: number;
  cronAuthorization: string;
};

type AlertPreview = { subject: string; html: string; isSample: boolean };
type PreviewKind = "high" | "lower" | "mixed";

const PREVIEW_KINDS: Array<{ kind: PreviewKind; label: string }> = [
  { kind: "high", label: "Liels patēriņš" },
  { kind: "lower", label: "Mazāks rādījums" },
  { kind: "mixed", label: "Abi" },
];

function AlertEmailPreview({ refreshKey }: { refreshKey: string }) {
  const { csrfToken } = useAdminData();
  const [kind, setKind] = useState<PreviewKind>("high");
  const [preview, setPreview] = useState<AlertPreview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let ignore = false;

    void (async () => {
      try {
        const response = await fetch(`/api/admin/consumption-alerts?preview=${kind}`, {
          headers: adminMutationHeaders(csrfToken),
        });
        const json = (await response.json()) as {
          success?: boolean;
          message?: string;
          data?: AlertPreview;
        };
        if (!response.ok || !json.success || !json.data) {
          throw new Error(json.message);
        }

        if (!ignore) {
          setPreview(json.data);
          setError("");
        }
      } catch (loadError) {
        if (!ignore) {
          setError(
            (loadError instanceof Error && loadError.message) ||
              "Neizdevās atvērt e-pasta dizainu.",
          );
        }
      }
    })();

    return () => {
      ignore = true;
    };
  }, [csrfToken, kind, refreshKey]);

  return (
    <div className="space-y-2 border-t border-zinc-200 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-zinc-900">E-pasta dizains</h4>
        <div className="flex gap-1 rounded-lg border border-zinc-200 bg-white p-1">
          {PREVIEW_KINDS.map((item) => (
            <button
              key={item.kind}
              type="button"
              aria-pressed={kind === item.kind}
              onClick={() => {
                if (kind !== item.kind) {
                  setPreview(null);
                  setError("");
                  setKind(item.kind);
                }
              }}
              className={`rounded-md px-3 py-1 text-sm font-medium transition-colors ${
                kind === item.kind ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : preview ? (
        <>
          <p className="text-xs text-zinc-500">
            {preview.isSample
              ? "Piemērs ar izdomātiem datiem, jo pēdējā mēnesī šāda līguma nav bijis."
              : kind === "mixed"
                ? "Piemērs ar pēdējo līgumu, kuram ir gan liels patēriņš, gan mazāks rādījums. Abi ir vienā vēstulē. Šis skats e-pastu nesūta."
                : kind === "lower"
                  ? "Piemērs ar pēdējo līgumu, kuram rādījums ir mazāks par iepriekšējo. Šis skats e-pastu nesūta."
                  : "Piemērs ar pēdējo līgumu, kura patēriņš sasniedz saglabāto robežu. Šis skats e-pastu nesūta."}
          </p>
          <p className="text-xs text-zinc-500">
            Ja vienam līgumam ir abi gadījumi, klients saņem vienu vēstuli ar visiem šī līguma skaitītājiem.
          </p>
          <p className="text-sm text-zinc-600">Temats: {preview.subject}</p>
          <iframe
            title="Patēriņa e-pasta priekšskatījums"
            sandbox=""
            srcDoc={preview.html}
            className="h-[720px] w-full rounded-lg border border-zinc-200 bg-zinc-100"
          />
        </>
      ) : (
        <IconSpinner className="size-4 animate-spin" />
      )}
    </div>
  );
}

/** Viens cron uzdevums visiem patēriņa e-pastu slēdžiem. */
export function AdminConsumptionAlertCron({
  unsaved,
  batchSize,
  intervalMinutes,
  refreshKey,
  onFeedback,
}: {
  unsaved: boolean;
  batchSize: number;
  intervalMinutes: number;
  /** Mainās pēc saglabāšanas, lai skaitļus nolasītu no jauna. */
  refreshKey: string;
  onFeedback: (feedback: { message: string; variant: FeedbackToastVariant }) => void;
}) {
  const { state, csrfToken } = useAdminData();
  const [status, setStatus] = useState<AlertStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const cronUrl = publicSitePath(state.publicSiteUrl, "/api/cron/consumption-alerts");

  useEffect(() => {
    let ignore = false;

    void (async () => {
      try {
        const response = await fetch("/api/admin/consumption-alerts", {
          headers: adminMutationHeaders(csrfToken),
        });
        const json = (await response.json()) as {
          success?: boolean;
          message?: string;
          data?: AlertStatus;
        };
        if (!response.ok || !json.success || !json.data) {
          throw new Error(json.message);
        }

        if (!ignore) {
          setStatus(json.data);
          setLoadError("");
        }
      } catch (error) {
        if (!ignore) {
          setLoadError(
            (error instanceof Error && error.message) ||
              "Neizdevās nolasīt patēriņa e-pastu statusu.",
          );
        }
      }
    })();

    return () => {
      ignore = true;
    };
  }, [csrfToken, refreshKey]);

  async function copyText(value: string, message: string) {
    try {
      await navigator.clipboard.writeText(value);
      onFeedback({ message, variant: "success" });
    } catch {
      onFeedback({ message: "Neizdevās nokopēt.", variant: "error" });
    }
  }

  return (
    <div className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
      <div>
        <h3 className="text-sm font-semibold text-zinc-900">Patēriņa e-pastu cron uzdevums</h3>
        <p className="mt-1 text-xs text-zinc-500">
          Viens uzdevums apstrādā visus trīs slēdžus, un par vienu līgumu aiziet viena vēstule. E-pasts aiziet uz
          klienta kartītē norādīto adresi. Liela patēriņa e-pasts iet par aktuālā mēneša
          rādījumiem, kas sasniedz robežu. Mazāka rādījuma e-pasts iet tikai par rādījumiem,
          kas iesniegti pēc slēdža ieslēgšanas. Klienti bez e-pasta tiek izlaisti.
        </p>
        {unsaved ? (
          <p className="mt-2 text-xs font-medium text-amber-700">
            Izmaiņas stāsies spēkā pēc pogas «Saglabāt» nospiešanas.
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <label htmlFor="consumption-cron-url" className={labelClassName}>
            cron-job.org adrese
          </label>
          <div className="mt-1 flex items-center gap-2">
            <IconInput
              id="consumption-cron-url"
              readOnly
              value={cronUrl}
              icon={<IconLink className="size-4" />}
              wrapperClassName="min-w-0 flex-1"
            />
            <TooltipIconButton
              tooltip="Kopēt adresi"
              icon={<IconCopy />}
              onClick={() => void copyText(cronUrl, "Adrese nokopēta.")}
            />
          </div>
        </div>
        {status?.cronAuthorization ? (
          <div>
            <label htmlFor="consumption-cron-auth" className={labelClassName}>
              Kopēt uz cron-job.org galveni Authorization
            </label>
            <div className="mt-1 flex items-center gap-2">
              <PasswordInput
                id="consumption-cron-auth"
                readOnly
                autoComplete="off"
                value={status.cronAuthorization}
                wrapperClassName="min-w-0 flex-1"
              />
              <TooltipIconButton
                tooltip="Kopēt galveni"
                icon={<IconCopy />}
                onClick={() => void copyText(status.cronAuthorization, "Galvene nokopēta.")}
              />
            </div>
          </div>
        ) : status ? (
          <p className="self-center text-sm text-zinc-600">
            Serverī nav iestatīts CRON_SECRET, tāpēc cron-job.org šo adresi izsaukt nevar.
          </p>
        ) : null}
      </div>
      <p className="text-xs text-zinc-500">
        cron-job.org izveido uzdevumu ar šo adresi un galveni Authorization. Metode: GET. Grafiks:
        katru minūti. Ātrāk par {intervalMinutes} minūtēm jauna porcija netiek sūtīta. Vienā reizē
        tiek nosūtīti līdz {batchSize} e-pastiem.
      </p>

      {loadError ? (
        <p className="text-sm text-red-600">{loadError}</p>
      ) : (
        <div className="space-y-1 text-sm text-zinc-600">
          {status ? (
            <>
              <p>
                Šomēnes nosūtīti: {status.sentCount}. Vēl rindā: {status.pendingCount}. Apturēti pēc
                trim neveiksmīgiem mēģinājumiem: {status.stoppedCount}.
              </p>
              <p>
                Pēdējā izpilde:{" "}
                {status.lastRunAt ? formatDateTimeDisplay(status.lastRunAt) : "vēl nav bijusi"}.
              </p>
              {status.lastError ? <p className="text-red-600">{status.lastError}</p> : null}
            </>
          ) : (
            <IconSpinner className="size-4 animate-spin" />
          )}
        </div>
      )}

      <AlertEmailPreview refreshKey={refreshKey} />
    </div>
  );
}
