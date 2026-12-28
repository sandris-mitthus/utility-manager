import { NextRequest } from "next/server";
import { requireAdminRead } from "@/app/lib/auth/require-admin-mutation";
import { getReadingMonthKey } from "@/app/lib/utility/reading-window";
import { loadAdminSubmissionBoardView } from "@/app/lib/utility/repository";
import {
  ADMIN_SUBMISSION_PAGE_SIZE,
  ADMIN_SUBMISSION_PAGE_SIZE_MAX,
  ADMIN_SUBMISSION_SEARCH_MAX_LENGTH,
  type AdminSubmissionGroup,
  type AdminSubmissionHighlightFilter,
  type AdminSubmissionPendingFilter,
} from "@/app/lib/utility/submission-board";

function parseHighlight(value: string | null): AdminSubmissionHighlightFilter | null {
  if (value === null || value === "" || value === "all") {
    return "all";
  }
  if (value === "high" || value === "lower") {
    return value;
  }
  return null;
}

function parsePendingFilter(value: string | null): AdminSubmissionPendingFilter | null {
  if (value === null || value === "" || value === "all") {
    return "all";
  }
  if (value === "missing" || value === "partial") {
    return value;
  }
  return null;
}

function parseGroup(value: string | null): AdminSubmissionGroup | null | undefined {
  if (value === null || value === "") {
    return undefined;
  }
  if (value === "submitted" || value === "pending") {
    return value;
  }
  return null;
}

function parseNonNegativeInt(value: string | null, fallback: number): number | null {
  if (value === null || value === "") {
    return fallback;
  }
  if (!/^\d+$/.test(value)) {
    return null;
  }
  return Number(value);
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  const group = parseGroup(request.nextUrl.searchParams.get("group"));
  const highlight = parseHighlight(request.nextUrl.searchParams.get("highlight"));
  const pendingFilter = parsePendingFilter(request.nextUrl.searchParams.get("pending"));
  const offset = parseNonNegativeInt(request.nextUrl.searchParams.get("offset"), 0);
  const limit = parseNonNegativeInt(
    request.nextUrl.searchParams.get("limit"),
    ADMIN_SUBMISSION_PAGE_SIZE,
  );

  if (
    group === null ||
    highlight === null ||
    pendingFilter === null ||
    offset === null ||
    limit === null ||
    offset > 100_000 ||
    limit < 1 ||
    limit > ADMIN_SUBMISSION_PAGE_SIZE_MAX
  ) {
    return Response.json(
      { success: false, message: "Nederīgi rādījumu saraksta parametri." },
      { status: 400 },
    );
  }

  const month = getReadingMonthKey();
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  if (query.length > ADMIN_SUBMISSION_SEARCH_MAX_LENGTH) {
    return Response.json(
      { success: false, message: "Nederīgi rādījumu saraksta parametri." },
      { status: 400 },
    );
  }

  try {
    const board = await loadAdminSubmissionBoardView({
      month,
      group: group ?? undefined,
      offset,
      limit,
      query,
      highlight,
      pendingFilter,
    });

    if (group) {
      const page = group === "submitted" ? board.submitted : board.pending;
      return Response.json({
        success: true,
        data: {
          group,
          summary: board.summary,
          highlightCounts: board.highlightCounts,
          pendingCounts: board.pendingCounts,
          ...page,
        },
      });
    }

    return Response.json({
      success: true,
      data: {
        summary: board.summary,
        highlightCounts: board.highlightCounts,
        pendingCounts: board.pendingCounts,
        submitted: board.submitted,
        pending: board.pending,
      },
    });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās ielādēt rādījumus.",
      },
      { status: 500 },
    );
  }
}
