import { Suspense } from "react";
import { AdminPanel } from "@/app/components/admin/admin-panel";
import { AdminLoginGate } from "@/app/components/admin/admin-login-gate";
import { AdminDataProvider } from "@/app/components/admin-data-provider";
import { getAdminAccess } from "@/app/lib/auth/get-admin-access";
import { getAppSettings } from "@/app/lib/settings/repository";
import { publicLogoUrl } from "@/app/lib/settings/types";
import type { AdminUser } from "@/app/lib/auth/admin-types";
import { createAdminCsrfToken } from "@/app/lib/security/admin-csrf";
import { isSupabaseConfigured } from "@/app/lib/supabase/env";
import { loadUtilityAdminState } from "@/app/lib/utility/repository";

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (!isSupabaseConfigured()) {
    return <AdminLoginGate supabaseMissing />;
  }

  const [access, appSettings] = await Promise.all([getAdminAccess(), getAppSettings()]);
  const logoUrl = appSettings.hasLogo ? publicLogoUrl(appSettings.logoVersion) : null;

  if (access.status === "unauthenticated") {
    return <AdminLoginGate appName={appSettings.appName} />;
  }

  if (access.status === "forbidden") {
    return <AdminLoginGate appName={appSettings.appName} forbiddenEmail={access.email} />;
  }

  return (
    <main className="page">
      <AdminPanel admin={access.admin} appName={appSettings.appName} logoUrl={logoUrl}>
        <Suspense fallback={<AdminDataFallback />}>
          <AdminDataBoundary admin={access.admin}>{children}</AdminDataBoundary>
        </Suspense>
      </AdminPanel>
    </main>
  );
}

async function AdminDataBoundary({
  admin,
  children,
}: {
  admin: AdminUser;
  children: React.ReactNode;
}) {
  const initialState = await loadUtilityAdminState();
  const csrfToken = createAdminCsrfToken(admin);

  return (
    <AdminDataProvider admin={admin} initialState={initialState} csrfToken={csrfToken}>
      {children}
    </AdminDataProvider>
  );
}

function AdminDataFallback() {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-6 text-sm text-zinc-600 shadow-sm">
      Ielādējam datus…
    </div>
  );
}
