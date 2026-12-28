import { ClientDirectReadingPanel } from "@/app/components/client-direct-reading-panel";
import { PublicDataProvider } from "@/app/components/public-data-provider";
import { PublicStatusNotice } from "@/app/components/public-status-notice";
import { loadAdminReadingEdit } from "@/app/lib/auth/admin-reading-edit";
import { lookupPublicClientByTokenInDb } from "@/app/lib/utility/repository";
import { loadCachedPublicContactSettings } from "@/app/lib/utility/public-settings-cache";
import { readableSupabaseError } from "@/app/lib/supabase/fetch";
import { isSupabaseAdminConfigured } from "@/app/lib/supabase/env";

type ClientReadingPageProps = {
  params: Promise<{ token: string }>;
};

export default async function ClientReadingPage({ params }: ClientReadingPageProps) {
  const { token } = await params;

  if (!isSupabaseAdminConfigured()) {
    return (
      <PublicStatusNotice message="Sistēma nav konfigurēta. Pievienojiet Supabase vides mainīgos `.env.local` failā." />
    );
  }

  const [settingsResult, lookupResult, adminEdit] = await Promise.all([
    loadCachedPublicContactSettings().then(
      (value) => ({ status: "fulfilled" as const, value }),
      (reason: unknown) => ({ status: "rejected" as const, reason }),
    ),
    lookupPublicClientByTokenInDb(token).then(
      (value) => ({ status: "fulfilled" as const, value }),
      (reason: unknown) => ({ status: "rejected" as const, reason }),
    ),
    loadAdminReadingEdit(),
  ]);

  if (settingsResult.status === "rejected") {
    return (
      <PublicStatusNotice
        message={readableSupabaseError(
          settingsResult.reason instanceof Error ? settingsResult.reason.message : undefined,
        )}
      />
    );
  }

  const lookup = lookupResult.status === "fulfilled" ? lookupResult.value : null;
  const lookupError =
    lookupResult.status === "rejected"
      ? readableSupabaseError(
          lookupResult.reason instanceof Error ? lookupResult.reason.message : undefined,
        )
      : lookup
        ? null
        : "Saite nav derīga vai klients nav atrasts.";
  const settings = settingsResult.value;

  return (
    <PublicDataProvider initialSettings={{ settings }}>
      <main className="page">
        <ClientDirectReadingPanel
          initialLookup={lookup}
          initialError={lookupError}
          adminEdit={adminEdit}
        />
      </main>
    </PublicDataProvider>
  );
}
