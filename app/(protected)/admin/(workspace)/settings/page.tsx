import { AdminEmailTab } from "@/app/components/admin/admin-email-tab";
import { AdminSettingsTab } from "@/app/components/admin/admin-settings-tab";

export default function AdminSettingsPage() {
  return (
    <div className="space-y-6">
      <AdminSettingsTab />
      <AdminEmailTab showInbox={false} />
    </div>
  );
}
