import { Suspense } from "react";
import { AdminDataProvider } from "@/app/components/admin-data-provider";
import { getAdminAccess } from "@/app/lib/auth/get-admin-access";
import type { AdminUser } from "@/app/lib/auth/admin-types";
import { createAdminCsrfToken } from "@/app/lib/security/admin-csrf";
import { loadUtilityAdminShellState } from "@/app/lib/utility/repository";

export default function AdminWorkspaceLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Suspense fallback={<AdminDataFallback />}>
      <AdminWorkspaceDataBoundary>{children}</AdminWorkspaceDataBoundary>
    </Suspense>
  );
}

async function AdminWorkspaceDataBoundary({
  children,
}: {
  children: React.ReactNode;
}) {
  const access = await getAdminAccess();
  if (access.status !== "authenticated") {
    return children;
  }

  return (
    <AdminDataBoundary admin={access.admin}>{children}</AdminDataBoundary>
  );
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
    <div className="rounded-xl border border-zinc-200 bg-white p-6 text-sm text-zinc-600 shadow-sm">
      Ielādējam datus…
    </div>
  );
}
