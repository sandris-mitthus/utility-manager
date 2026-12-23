import { AdminSubmissionsTab } from "@/app/components/admin/admin-submissions-tab";
import { getCurrentMonthKey } from "@/app/lib/utility/helpers";
import { loadAdminSubmissionBoardView } from "@/app/lib/utility/repository";
import {
  ADMIN_SUBMISSION_PAGE_SIZE,
  type AdminSubmissionBoardView,
} from "@/app/lib/utility/submission-board";

export default async function AdminSubmissionsPage() {
  const month = getCurrentMonthKey();
  let initialBoard: AdminSubmissionBoardView | undefined;

  try {
    initialBoard = await loadAdminSubmissionBoardView({
      month,
      offset: 0,
      limit: ADMIN_SUBMISSION_PAGE_SIZE,
    });
  } catch {
    initialBoard = undefined;
  }

  return <AdminSubmissionsTab initialMonth={month} initialBoard={initialBoard} />;
}
