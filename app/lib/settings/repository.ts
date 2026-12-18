import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/app/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/app/lib/supabase/env";
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
} from "@/app/lib/settings/types";

export const APP_SETTINGS_CACHE_TAG = "app-settings";

async function readAppSettings(): Promise<AppSettings> {
  if (!isSupabaseAdminConfigured()) {
    return DEFAULT_APP_SETTINGS;
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("app_settings")
    .select("app_name")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) {
    return DEFAULT_APP_SETTINGS;
  }

  return {
    appName: data.app_name?.trim() || DEFAULT_APP_SETTINGS.appName,
    loadedFromDb: true,
  };
}

export const getAppSettings = unstable_cache(readAppSettings, ["app-settings"], {
  revalidate: 60,
  tags: [APP_SETTINGS_CACHE_TAG],
});

export async function updateAppName(appName: string): Promise<string> {
  const name = appName.trim().slice(0, 80);
  if (!name) {
    throw new Error("Ievadiet sistēmas nosaukumu.");
  }

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("app_settings")
    .upsert({ id: 1, app_name: name }, { onConflict: "id" });

  if (error) {
    throw new Error(error.message);
  }

  return name;
}
