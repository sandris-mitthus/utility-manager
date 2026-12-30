import { Suspense } from "react";
import { AdminDataProvider } from "@/app/components/admin-data-provider";
import { IconSpinner } from "@/app/components/ui/icons";
import { getAdminAccess } from "@/app/lib/auth/get-admin-access";
import type { AdminUser } from "@/app/lib/auth/admin-types";
import { createAdminCsrfToken } from "@/app/lib/security/admin-csrf";
import { loadUtilityAdminShellState } from "@/app/lib/utility/repository";

export default function AdminInboxLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Suspense fallback={<AdminDataFallback />}>
      <AdminInboxDataBoundary>{children}</AdminInboxDataBoundary>
    </Suspense>
  );
}

async function AdminInboxDataBoundary({
  children,
}: {
  children: React.ReactNode;
}) {
  const access = await getAdminAccess();
  if (access.status !== "authenticated") {
    return children;
  }

  return <AdminDataBoundary admin={access.admin}>{children}</AdminDataBoundary>;
}

async function AdminDataBoundary({
  admin,
  children,
}: {
  admin: AdminUser;
  children: React.ReactNode;
}) {
  const initialState = await loadUtilityAdminShellState();
  const csrfToken = createAdminCsrfToken(admin);

  return (
    <AdminDataProvider admin={admin} initialState={initialState} csrfToken={csrfToken}>
      {children}
    </AdminDataProvider>
  );
}

function AdminDataFallback() {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white p-6 text-sm text-zinc-600 shadow-sm">
      <IconSpinner className="size-4 shrink-0 animate-spin" />
      Ielādējam datus…
    </div>
  );
}
