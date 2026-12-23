import { AdminMetersTab } from "@/app/components/admin/admin-meters-tab";
import {
  ADMIN_METER_PAGE_SIZE,
  type AdminMeterListPage,
} from "@/app/lib/utility/meter-list";
import { loadAdminMeterListPage } from "@/app/lib/utility/repository";

export default async function AdminMetersPage() {
  let initialPage: AdminMeterListPage | undefined;

  try {
    initialPage = await loadAdminMeterListPage({
      offset: 0,
      limit: ADMIN_METER_PAGE_SIZE,
    });
  } catch {
    initialPage = undefined;
  }

  return <AdminMetersTab initialPage={initialPage} />;
}
