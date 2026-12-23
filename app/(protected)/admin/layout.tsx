import { AdminPanel } from "@/app/components/admin/admin-panel";
import { AdminLoginGate } from "@/app/components/admin/admin-login-gate";
import { getAdminAccess } from "@/app/lib/auth/get-admin-access";
import { getAppSettings } from "@/app/lib/settings/repository";
import { publicLogoUrl } from "@/app/lib/settings/types";
import { isSupabaseConfigured } from "@/app/lib/supabase/env";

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
        {children}
      </AdminPanel>
    </main>
  );
}
