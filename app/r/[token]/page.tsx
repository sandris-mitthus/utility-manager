import { ClientDirectReadingPanel } from "@/app/components/client-direct-reading-panel";
import { PublicSiteHeader } from "@/app/components/public-site-header";
import { PublicDataProvider } from "@/app/components/public-data-provider";
import { PublicStatusNotice } from "@/app/components/public-status-notice";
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
      <>
        <PublicSiteHeader />
        <PublicStatusNotice message="Sistēma nav konfigurēta. Pievienojiet Supabase vides mainīgos `.env.local` failā." />
      </>
    );
  }

  const [settingsResult, lookupResult] = await Promise.allSettled([
    loadCachedPublicContactSettings(),
    lookupPublicClientByTokenInDb(token),
  ]);

  if (settingsResult.status === "rejected") {
    return (
      <>
        <PublicSiteHeader />
        <PublicStatusNotice
          message={readableSupabaseError(
            settingsResult.reason instanceof Error ? settingsResult.reason.message : undefined,
          )}
        />
      </>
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
    <>
      <PublicSiteHeader />
      <PublicDataProvider initialSettings={{ settings }}>
        <main className="page">
          <ClientDirectReadingPanel initialLookup={lookup} initialError={lookupError} />
        </main>
      </PublicDataProvider>
    </>
  );
}
