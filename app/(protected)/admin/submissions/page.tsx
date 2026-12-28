import { AdminSubmissionsTab } from "@/app/components/admin/admin-submissions-tab";
import { getReadingMonthKey } from "@/app/lib/utility/reading-window";
import { loadAdminSubmissionBoardView } from "@/app/lib/utility/repository";
import {
  ADMIN_SUBMISSION_PAGE_SIZE,
  type AdminSubmissionBoardView,
} from "@/app/lib/utility/submission-board";

export default async function AdminSubmissionsPage() {
  const month = getReadingMonthKey();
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
