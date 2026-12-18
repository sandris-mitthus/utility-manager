import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import {
  deleteFaqItem,
  loadAdminFaqItems,
  moveFaqItem,
  saveFaqItem,
  setFaqHidden,
} from "@/app/lib/utility/faq-repository";
import { PUBLIC_FAQ_CACHE_TAG } from "@/app/lib/utility/public-settings-cache";
import { deleteIdQuerySchema, faqItemSchema, faqPatchSchema } from "@/app/lib/utility/schemas";

function refreshPublicFaq() {
  revalidateTag(PUBLIC_FAQ_CACHE_TAG, { expire: 0 });
  revalidatePath("/");
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const items = await loadAdminFaqItems();
    return Response.json({ success: true, data: items });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās ielādēt jautājumus.",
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
    const body = faqItemSchema.parse(await request.json());
    const saved = await saveFaqItem(body);
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: body.id ? "update" : "create",
      entityType: "faq_item",
      entityId: saved.id,
    });
    refreshPublicFaq();
    return Response.json({ success: true, data: saved.items });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās saglabāt jautājumu.",
      },
      { status: 400 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = faqPatchSchema.parse(await request.json());
    const items =
      "hidden" in body
        ? await setFaqHidden(body.id, body.hidden)
        : await moveFaqItem(body.id, body.direction);
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "update",
      entityType: "faq_item",
      entityId: body.id,
    });
    refreshPublicFaq();
    return Response.json({ success: true, data: items });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās atjaunināt jautājumu.",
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
    return Response.json({ success: false, message: "Trūkst derīga jautājuma id." }, { status: 400 });
  }

  try {
    const items = await deleteFaqItem(parsed.data.id);
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "delete",
      entityType: "faq_item",
      entityId: parsed.data.id,
    });
    refreshPublicFaq();
    return Response.json({ success: true, data: items });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās dzēst jautājumu.",
      },
      { status: 400 },
    );
  }
}
