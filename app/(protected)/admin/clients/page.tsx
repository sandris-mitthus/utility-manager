import { AdminClientsTab } from "@/app/components/admin/admin-clients-tab";
import {
  ADMIN_CLIENT_PAGE_SIZE,
  type AdminClientListPage,
} from "@/app/lib/utility/client-list";
import { loadAdminClientListPage } from "@/app/lib/utility/repository";

export default async function AdminClientsPage() {
  let initialPage: AdminClientListPage | undefined;

  try {
    initialPage = await loadAdminClientListPage({
      offset: 0,
      limit: ADMIN_CLIENT_PAGE_SIZE,
    });
  } catch {
    initialPage = undefined;
  }

  return <AdminClientsTab initialPage={initialPage} />;
}
