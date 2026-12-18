import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest } from "next/server";
import { requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { APP_SETTINGS_CACHE_TAG, clearAppLogo, saveAppLogo, updateLogoHeight } from "@/app/lib/settings/repository";
import { clampLogoHeightPx } from "@/app/lib/settings/types";

export const runtime = "nodejs";

function refreshBrand() {
  revalidateTag(APP_SETTINGS_CACHE_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const form = await request.formData();
    const file = form.get("logo");
    if (!(file instanceof File)) {
      return Response.json({ success: false, message: "Pievienojiet attēla failu." }, { status: 400 });
    }

    const logoVersion = await saveAppLogo(Buffer.from(await file.arrayBuffer()));
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "update",
      entityType: "app_settings",
      entityId: "logo",
    });
    refreshBrand();
    return Response.json({ success: true, logoVersion });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās saglabāt logotipu.",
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
    const body = (await request.json()) as { heightPx?: unknown };
    const logoHeightPx = await updateLogoHeight(clampLogoHeightPx(body.heightPx));
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "update",
      entityType: "app_settings",
      entityId: "logo-height",
    });
    refreshBrand();
    return Response.json({ success: true, logoHeightPx });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās saglabāt logotipa augstumu.",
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

  try {
    await clearAppLogo();
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "delete",
      entityType: "app_settings",
      entityId: "logo",
    });
    refreshBrand();
    return Response.json({ success: true });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās noņemt logotipu.",
      },
      { status: 400 },
    );
  }
}
