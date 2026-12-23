import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { checkRateLimit, getRequestIp, rateLimitResponse } from "@/app/lib/security/rate-limit";
import { getCurrentMonthKey } from "@/app/lib/utility/helpers";
import {
  loadReadingsReportStatus,
  readingsReportCronLink,
  sendReadingsReportNow,
} from "@/app/lib/utility/readings-report";
import { renderReadingsReportEmail } from "@/app/lib/utility/readings-report-email";
import { getReadingMonthKey } from "@/app/lib/utility/reading-window";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 60;

const sendSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    if (request.nextUrl.searchParams.get("preview") === "1") {
      const monthParam = request.nextUrl.searchParams.get("month")?.trim() ?? "";
      if (monthParam && !/^\d{4}-\d{2}$/.test(monthParam)) {
        return Response.json({ success: false, message: "Nederīgs mēnesis." }, { status: 400 });
      }

      const month = monthParam || getReadingMonthKey();
      const email = renderReadingsReportEmail(month);
      return Response.json({
        success: true,
        data: email,
      });
    }

    const [status, cron] = await Promise.all([loadReadingsReportStatus(), readingsReportCronLink()]);
    return Response.json({
      success: true,
      data: {
        ...status,
        cronUrl: cron.url,
        cronAuthorization: cron.authorization,
      },
    });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās nolasīt atskaites iestatījumus.",
      },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  const ip = getRequestIp(request);
  if (!checkRateLimit(`readings-report:${auth.admin.email}:${ip}`, 6, 10 * 60_000)) {
    return rateLimitResponse();
  }

  try {
    const body = sendSchema.parse(await request.json().catch(() => ({})));
    const month = body.month ?? getCurrentMonthKey();
    const result = await sendReadingsReportNow(month);

    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "readings_report_send",
      entityType: "readings_report",
      entityId: month,
      details: { month, lastSentAt: result.lastSentAt },
    });

    return Response.json({ success: true, message: result.message, data: result });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās nosūtīt atskaiti.",
      },
      { status: 400 },
    );
  }
}
