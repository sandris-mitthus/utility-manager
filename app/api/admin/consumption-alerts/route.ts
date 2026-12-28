import { NextRequest } from "next/server";
import { requireAdminRead } from "@/app/lib/auth/require-admin-mutation";
import {
  loadConsumptionAlertPreview,
  loadConsumptionAlertStatus,
} from "@/app/lib/utility/consumption-alert-email";
import { cronJobLink } from "@/app/lib/utility/cron-link";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const preview = request.nextUrl.searchParams.get("preview");
    if (preview === "high" || preview === "lower" || preview === "mixed") {
      return Response.json({ success: true, data: await loadConsumptionAlertPreview(preview) });
    }

    const [status, cron] = await Promise.all([
      loadConsumptionAlertStatus(),
      cronJobLink("/api/cron/consumption-alerts"),
    ]);
    return Response.json({
      success: true,
      data: { ...status, cronAuthorization: cron.authorization },
    });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās nolasīt patēriņa e-pastu statusu.",
      },
      { status: 500 },
    );
  }
}
