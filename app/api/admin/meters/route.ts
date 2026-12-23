import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import {
  deleteIdQuerySchema,
  utilityMeterSchema,
} from "@/app/lib/utility/schemas";
import {
  ADMIN_METER_PAGE_SIZE,
  ADMIN_METER_PAGE_SIZE_MAX,
} from "@/app/lib/utility/meter-list";
import {
  deleteMeterById,
  loadAdminMeterListPage,
  loadAdminMeters,
  loadAdminMetersForClient,
  searchAdminMeters,
  upsertMeter,
} from "@/app/lib/utility/repository";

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

  try {
    const clientId = request.nextUrl.searchParams.get("clientId")?.trim() ?? "";
    const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
    const wantsPage =
      request.nextUrl.searchParams.has("limit") || request.nextUrl.searchParams.has("offset");

    if (clientId) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) {
        return Response.json({ success: false, message: "Nederīgs klienta id." }, { status: 400 });
      }
      const meters = await loadAdminMetersForClient(clientId);
      return Response.json({ success: true, data: meters });
    }

    if (wantsPage) {
      const offset = parseNonNegativeInt(request.nextUrl.searchParams.get("offset"), 0);
      const limit = parseNonNegativeInt(
        request.nextUrl.searchParams.get("limit"),
        ADMIN_METER_PAGE_SIZE,
      );

      if (
        offset === null ||
        limit === null ||
        offset > 100_000 ||
        limit < 1 ||
        limit > ADMIN_METER_PAGE_SIZE_MAX
      ) {
        return Response.json(
          { success: false, message: "Nederīgi skaitītāju saraksta parametri." },
          { status: 400 },
        );
      }

      const page = await loadAdminMeterListPage({
        query: request.nextUrl.searchParams.get("q") ?? "",
        offset,
        limit,
      });
      return Response.json({ success: true, data: page });
    }

    if (query) {
      const meters = await searchAdminMeters(query);
      return Response.json({ success: true, data: meters });
    }

    const meters = await loadAdminMeters();
    return Response.json({ success: true, data: meters });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās ielādēt skaitītājus.",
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

  try {
    const body = utilityMeterSchema.parse(await request.json());
    const saved = await upsertMeter(body);
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "upsert",
      entityType: "meter",
      entityId: saved.id,
    });
    return Response.json({ success: true, data: saved });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās saglabāt skaitītāju.",
      },
      { status: 400 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = deleteIdQuerySchema.safeParse({
    id: request.nextUrl.searchParams.get("id"),
  });

  if (!parsed.success) {
    return Response.json({ success: false, message: "Trūkst derīga skaitītāja id." }, { status: 400 });
  }

  try {
    await deleteMeterById(parsed.data.id);
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "delete",
      entityType: "meter",
      entityId: parsed.data.id,
    });
    return Response.json({ success: true, data: { id: parsed.data.id } });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās dzēst skaitītāju.",
      },
      { status: 500 },
    );
  }
}
