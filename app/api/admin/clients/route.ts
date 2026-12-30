import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { utilityClientSchema, deleteIdQuerySchema } from "@/app/lib/utility/schemas";
import {
  ADMIN_CLIENT_PAGE_SIZE,
  ADMIN_CLIENT_PAGE_SIZE_MAX,
} from "@/app/lib/utility/client-list";
import {
  deleteClientById,
  loadAdminClientListPage,
  loadAdminClients,
  loadAdminMetersForClientIds,
  loadClientsByEmail,
  upsertClient,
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

  const email = request.nextUrl.searchParams.get("email")?.trim() ?? "";
  const wantsPage =
    request.nextUrl.searchParams.has("limit") ||
    request.nextUrl.searchParams.has("offset") ||
    request.nextUrl.searchParams.has("q");

  try {
    if (email) {
      const clients = await loadClientsByEmail(email);
      const meters = await loadAdminMetersForClientIds(clients.map((client) => client.id));
      const meterIdsByClientId = new Map<string, string[]>();
      for (const meter of meters) {
        const current = meterIdsByClientId.get(meter.clientId) ?? [];
        current.push(meter.id);
        meterIdsByClientId.set(meter.clientId, current);
      }
      return Response.json({
        success: true,
        data: clients.map((client) => ({
          ...client,
          meterIds: meterIdsByClientId.get(client.id) ?? [],
        })),
      });
    }

    if (!wantsPage) {
      const clients = await loadAdminClients();
      return Response.json({ success: true, data: clients });
    }

    const offset = parseNonNegativeInt(request.nextUrl.searchParams.get("offset"), 0);
    const limit = parseNonNegativeInt(
      request.nextUrl.searchParams.get("limit"),
      ADMIN_CLIENT_PAGE_SIZE,
    );

    if (
      offset === null ||
      limit === null ||
      offset > 100_000 ||
      limit < 1 ||
      limit > ADMIN_CLIENT_PAGE_SIZE_MAX
    ) {
      return Response.json(
        { success: false, message: "Nederīgi klientu saraksta parametri." },
        { status: 400 },
      );
    }

    const page = await loadAdminClientListPage({
      query: request.nextUrl.searchParams.get("q") ?? "",
      offset,
      limit,
    });
    return Response.json({ success: true, data: page });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās ielādēt klientus.",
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
    const body = utilityClientSchema.parse(await request.json());
    const saved = await upsertClient({
      ...body,
      publicToken: body.publicToken ?? "",
    });
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "upsert",
      entityType: "client",
      entityId: saved.id,
    });
    return Response.json({ success: true, data: saved });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās saglabāt klientu.",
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
    return Response.json({ success: false, message: "Trūkst derīga klienta id." }, { status: 400 });
  }

  try {
    await deleteClientById(parsed.data.id);
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "delete",
      entityType: "client",
      entityId: parsed.data.id,
    });
    return Response.json({ success: true, data: { id: parsed.data.id } });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās dzēst klientu.",
      },
      { status: 500 },
    );
  }
}
