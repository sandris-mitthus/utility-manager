import { NextRequest } from "next/server";
import { requireAdminRead } from "@/app/lib/auth/require-admin-mutation";
import { getCurrentMonthKey } from "@/app/lib/utility/helpers";
import { loadAdminReadingsCsv, loadAdminReadingsXlsx } from "@/app/lib/utility/repository";

function parseMonth(value: string | null): string {
  const month = value?.trim() ?? "";
  if (/^\d{4}-\d{2}$/.test(month)) {
    return month;
  }
  return getCurrentMonthKey();
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  const month = parseMonth(request.nextUrl.searchParams.get("month"));

  try {
    if (request.nextUrl.searchParams.get("format") === "xlsx") {
      const xlsx = await loadAdminReadingsXlsx(month);
      return new Response(Buffer.from(xlsx), {
        headers: {
          "content-type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": `attachment; filename="radijumi-${month}.xlsx"`,
        },
      });
    }

    const csv = await loadAdminReadingsCsv(month);
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="radijumi-${month}.csv"`,
      },
    });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās sagatavot CSV.",
      },
      { status: 500 },
    );
  }
}
