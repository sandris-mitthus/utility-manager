import { ContractLookupPanel } from "@/app/components/contract-lookup-panel";
import { PublicSiteHeader } from "@/app/components/public-site-header";
import { PublicDataProvider } from "@/app/components/public-data-provider";
import { PublicStatusNotice } from "@/app/components/public-status-notice";
import { loadCachedPublicContactSettings } from "@/app/lib/utility/public-settings-cache";
import { readableSupabaseError } from "@/app/lib/supabase/fetch";
import { isSupabaseAdminConfigured } from "@/app/lib/supabase/env";

export default async function HomePage() {
  if (!isSupabaseAdminConfigured()) {
    return (
      <>
        <PublicSiteHeader />
        <PublicStatusNotice message="Sistēma nav konfigurēta. Pievienojiet Supabase vides mainīgos `.env.local` failā." />
      </>
    );
  }

  let settings: Awaited<ReturnType<typeof loadCachedPublicContactSettings>>;

  try {
    settings = await loadCachedPublicContactSettings();
  } catch (error) {
    return (
      <>
        <PublicSiteHeader />
        <PublicStatusNotice
          message={readableSupabaseError(error instanceof Error ? error.message : undefined)}
        />
      </>
    );
  }

  return (
    <>
      <PublicSiteHeader />
      <PublicDataProvider initialSettings={{ settings }}>
        <main className="page">
          <ContractLookupPanel />
        </main>
      </PublicDataProvider>
    </>
  );
}
