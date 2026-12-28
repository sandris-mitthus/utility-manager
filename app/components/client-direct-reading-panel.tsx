"use client";

import { MeterReadingForm } from "@/app/components/meter-reading-form";
import { ActionButton } from "@/app/components/ui/action-button";
import { cardClassName } from "@/app/components/ui/form-styles";
import { IconArrowLeft } from "@/app/components/ui/icons";
import type { AdminReadingEdit } from "@/app/lib/auth/admin-reading-edit";
import type { PublicLookupResult } from "@/app/lib/utility/types";

type ClientDirectReadingPanelProps = {
  initialLookup: PublicLookupResult | null;
  initialError: string | null;
  adminEdit?: AdminReadingEdit | null;
};

export function ClientDirectReadingPanel({
  initialLookup,
  initialError,
  adminEdit = null,
}: ClientDirectReadingPanelProps) {
  if (initialError || !initialLookup) {
    return (
      <div className={`${cardClassName} mx-auto w-full max-w-xl text-center`}>
        <h2 className="text-lg font-semibold text-zinc-900">Saite nav derīga</h2>
        <p className="mt-2 text-sm text-zinc-600">
          {initialError ?? "Neizdevās atvērt klienta rādījumu formu."}
        </p>
        <ActionButton
          type="button"
          variant="primary"
          onClick={() => {
            window.location.href = "/";
          }}
          icon={<IconArrowLeft />}
          className="mt-6"
        >
          Uz sākumu
        </ActionButton>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-xl">
      <MeterReadingForm
        client={initialLookup.client}
        meters={initialLookup.meters}
        submissionToken={initialLookup.submissionToken}
        submittedReadings={initialLookup.submittedReadings}
        submittedPreviousReadings={initialLookup.submittedPreviousReadings}
        adminEdit={adminEdit}
        onBack={() => {
          window.location.href = "/";
        }}
        onSubmissionComplete={() => {
          window.location.href = "/";
        }}
      />
    </div>
  );
}
