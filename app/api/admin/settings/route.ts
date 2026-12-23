import { NextRequest } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import {
  APP_SETTINGS_CACHE_TAG,
  getAppSettings,
  updateAppName,
  updatePublicSiteUrl,
} from "@/app/lib/settings/repository";
import { contactSettingsSchema } from "@/app/lib/utility/schemas";
import { loadAdminSettings, updateContactSettings } from "@/app/lib/utility/repository";
import { PUBLIC_CONTACT_SETTINGS_CACHE_TAG } from "@/app/lib/utility/public-settings-cache";
import { ZodError } from "zod";

function settingsErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message || fallback;
  }

  return error instanceof Error ? error.message : fallback;
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const settings = await loadAdminSettings();
    return Response.json({ success: true, data: settings });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: settingsErrorMessage(error, "Neizdevās ielādēt iestatījumus."),
      },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = contactSettingsSchema.parse(await request.json());
    const { appName, publicSiteUrl, ...contact } = body;
    const hasContactUpdate = Object.values(contact).some((item) => item !== undefined);
    const settings = hasContactUpdate ? await updateContactSettings(contact) : await loadAdminSettings();
    const currentAppSettings = appName === undefined || publicSiteUrl === undefined ? await getAppSettings() : null;
    const savedName = appName !== undefined ? await updateAppName(appName) : currentAppSettings?.appName ?? "";
    const savedPublicSiteUrl =
      publicSiteUrl !== undefined
        ? await updatePublicSiteUrl(publicSiteUrl)
        : currentAppSettings?.publicSiteUrl ?? "";
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "update",
      entityType: "contact_settings",
      entityId: "1",
    });
    revalidateTag(PUBLIC_CONTACT_SETTINGS_CACHE_TAG, { expire: 0 });
    revalidateTag(APP_SETTINGS_CACHE_TAG, { expire: 0 });
    revalidatePath("/", "layout");
    return Response.json({
      success: true,
      data: settings,
      appName: savedName,
      publicSiteUrl: savedPublicSiteUrl,
    });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: settingsErrorMessage(error, "Neizdevās saglabāt iestatījumus."),
      },
      { status: 400 },
    );
  }
}
