import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { checkRateLimit, getRequestIp, rateLimitResponse } from "@/app/lib/security/rate-limit";
import { cronJobLink } from "@/app/lib/utility/cron-link";
import { textForwardSettingsSchema } from "@/app/lib/utility/schemas";
import {
  loadTextForwardStatus,
  runTextEmailForwarding,
  saveTextForwardSettings,
} from "@/app/lib/utility/text-email-forward";

export const runtime = "nodejs";
export const maxDuration = 60;

async function statusData() {
  const [status, cron] = await Promise.all([
    loadTextForwardStatus(),
    cronJobLink("/api/cron/forward-text-emails"),
  ]);
  return { ...status, cronAuthorization: cron.authorization };
}

function errorResponse(error: unknown, fallback: string, status: number) {
  return Response.json(
    { success: false, message: error instanceof Error ? error.message : fallback },
    { status },
  );
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    return Response.json({ success: true, data: await statusData() });
  } catch (error) {
    return errorResponse(error, "Neizdevās nolasīt pārsūtīšanas iestatījumus.", 500);
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = textForwardSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { success: false, message: "Pārbaudiet e-pasta adresi, limitu un intervālu." },
      { status: 400 },
    );
  }

  try {
    await saveTextForwardSettings(parsed.data);
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "text_forward_settings",
      entityType: "email_inbox",
      entityId: "inbox",
      details: parsed.data,
    });
    return Response.json({ success: true, data: await statusData() });
  } catch (error) {
    return errorResponse(error, "Neizdevās saglabāt pārsūtīšanas iestatījumus.", 400);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  if (!checkRateLimit(`text-forward:${auth.admin.email}:${getRequestIp(request)}`, 6, 10 * 60_000)) {
    return rateLimitResponse();
  }

  try {
    const result = await runTextEmailForwarding({ force: true, source: "admin" });
    if (result.sent > 0 || result.failed > 0) {
      await writeAdminAuditLog({
        adminEmail: auth.admin.email,
        action: "text_forward_batch",
        entityType: "email_inbox",
        entityId: "inbox",
        details: { sent: result.sent, failed: result.failed },
      });
    }

    return Response.json({
      success: true,
      message: result.message,
      data: { ...(await statusData()), outcome: result.outcome, failed: result.failed },
    });
  } catch (error) {
    return errorResponse(error, "Neizdevās pārsūtīt teksta e-pastus.", 400);
  }
}
