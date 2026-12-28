import { NextRequest } from "next/server";
import { requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { adminReadingCorrectionSchema } from "@/app/lib/utility/schemas";
import { correctAdminReadingsInDb } from "@/app/lib/utility/repository";

export async function POST(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = adminReadingCorrectionSchema.parse(await request.json());
    if (Object.keys(body.readings).length === 0) {
      return Response.json(
        { success: false, message: "Ievadiet rādījumu vismaz vienam skaitītājam." },
        { status: 400 },
      );
    }

    const result = await correctAdminReadingsInDb(body.clientId, body.readings);
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "admin_readings_corrected",
      entityType: "readings_submission",
      entityId: `${body.clientId}:${result.month}`,
      details: {
        clientId: body.clientId,
        month: result.month,
        meterCount: result.changedMeterIds.length,
      },
    });

    return Response.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Neizdevās saglabāt rādījumus.";
    const status = message === "Klients nav atrasts." ? 404 : 400;
    return Response.json({ success: false, message }, { status });
  }
}
