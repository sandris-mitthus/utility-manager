import { ContractLookupPanel } from "@/app/components/contract-lookup-panel";
import { loadAdminReadingEdit } from "@/app/lib/auth/admin-reading-edit";
import { PublicDataProvider } from "@/app/components/public-data-provider";
import { PublicStatusNotice } from "@/app/components/public-status-notice";
import { getAppSettings } from "@/app/lib/settings/repository";
import { DEFAULT_LOGO_HEIGHT_PX, publicLogoUrl } from "@/app/lib/settings/types";
import {
  loadCachedPublicContactSettings,
  loadCachedPublicFaqItems,
} from "@/app/lib/utility/public-settings-cache";
import type { FaqRecord } from "@/app/lib/utility/types";
import { readableSupabaseError } from "@/app/lib/supabase/fetch";
import { isSupabaseAdminConfigured } from "@/app/lib/supabase/env";

export default async function HomePage() {
  if (!isSupabaseAdminConfigured()) {
    return (
      <PublicStatusNotice message="Sistēma nav konfigurēta. Pievienojiet Supabase vides mainīgos `.env.local` failā." />
    );
  }

  let settings: Awaited<ReturnType<typeof loadCachedPublicContactSettings>>;
  let faqs: FaqRecord[] | null = null;
  let logoUrl: string | null = null;
  let logoHeightPx = DEFAULT_LOGO_HEIGHT_PX;
  let adminEdit: Awaited<ReturnType<typeof loadAdminReadingEdit>> = null;

  try {
    const [loadedSettings, loadedFaqs, appSettings, loadedAdminEdit] = await Promise.all([
      loadCachedPublicContactSettings(),
      loadCachedPublicFaqItems().catch(() => null),
      getAppSettings(),
      loadAdminReadingEdit(),
    ]);
    settings = loadedSettings;
    faqs = loadedFaqs;
    logoUrl = appSettings.hasLogo ? publicLogoUrl(appSettings.logoVersion) : null;
    logoHeightPx = appSettings.logoHeightPx;
    adminEdit = loadedAdminEdit;
  } catch (error) {
    return (
      <PublicStatusNotice
        message={readableSupabaseError(error instanceof Error ? error.message : undefined)}
      />
    );
  }

  return (
    <PublicDataProvider initialSettings={{ settings }}>
      <main className="page">
        <ContractLookupPanel
          faqs={faqs}
          logoUrl={logoUrl}
          logoHeightPx={logoHeightPx}
          adminEdit={adminEdit}
        />
      </main>
    </PublicDataProvider>
  );
}
