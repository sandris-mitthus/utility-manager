import { getAdminAccess } from "@/app/lib/auth/get-admin-access";
import { createAdminCsrfToken } from "@/app/lib/security/admin-csrf";

export type AdminReadingEdit = {
  csrfToken: string;
};

export async function loadAdminReadingEdit(): Promise<AdminReadingEdit | null> {
  try {
    const access = await getAdminAccess();
    if (access.status !== "authenticated") {
      return null;
    }

    return { csrfToken: createAdminCsrfToken(access.admin) };
  } catch {
    return null;
  }
}
