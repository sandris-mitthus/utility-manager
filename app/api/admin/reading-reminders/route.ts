import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { checkRateLimit, getRequestIp, rateLimitResponse } from "@/app/lib/security/rate-limit";
import {
  loadReadingReminderStatus,
  readingReminderCronLink,
  runReadingReminders,
} from "@/app/lib/utility/reading-reminders";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const status = await loadReadingReminderStatus();
    const cron = await readingReminderCronLink();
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
        message: error instanceof Error ? error.message : "Neizdevās nolasīt atgādinājumu rindu.",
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
  if (!checkRateLimit(`reading-reminders:${auth.admin.email}:${ip}`, 6, 10 * 60_000)) {
    return rateLimitResponse();
  }

  try {
    const result = await runReadingReminders({ force: true, source: "admin" });
    if (result.sent > 0 || result.failed > 0) {
      await writeAdminAuditLog({
        adminEmail: auth.admin.email,
        action: "reading_reminder_batch",
        entityType: "reading_reminder",
        entityId: "1",
        details: { sent: result.sent, failed: result.failed },
      });
    }

    return Response.json({ success: true, message: result.message, data: result });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās nosūtīt atgādinājumu porciju.",
      },
      { status: 400 },
    );
  }
}
