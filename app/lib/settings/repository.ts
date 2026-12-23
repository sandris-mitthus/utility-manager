import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/app/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/app/lib/supabase/env";
import {
  clampLogoHeightPx,
  DEFAULT_APP_SETTINGS,
  DEFAULT_PUBLIC_SITE_URL,
  normalizePublicSiteUrl,
  storedPublicSiteUrl,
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
    .select("app_name, logo_mime, logo_height_px, public_site_url, updated_at")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) {
    return DEFAULT_APP_SETTINGS;
  }

  const logoMime = typeof data.logo_mime === "string" ? data.logo_mime.trim() : "";

  return {
    appName: data.app_name?.trim() || DEFAULT_APP_SETTINGS.appName,
    loadedFromDb: true,
    hasLogo: logoMime.length > 0,
    logoVersion: typeof data.updated_at === "string" ? data.updated_at : "",
    logoHeightPx: clampLogoHeightPx(data.logo_height_px),
    publicSiteUrl: storedPublicSiteUrl(data.public_site_url),
  };
}

export const getAppSettings = unstable_cache(readAppSettings, ["app-settings-public-site"], {
  revalidate: 60,
  tags: [APP_SETTINGS_CACHE_TAG],
});

export async function getPublicSiteOrigin(): Promise<string> {
  const settings = await getAppSettings();
  return settings.publicSiteUrl || DEFAULT_PUBLIC_SITE_URL;
}

export async function updatePublicSiteUrl(value: string): Promise<string> {
  const publicSiteUrl = normalizePublicSiteUrl(value);
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("app_settings")
    .upsert({ id: 1, public_site_url: publicSiteUrl }, { onConflict: "id" });

  if (error) {
    throw new Error(error.message);
  }

  return publicSiteUrl;
}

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

export async function updateLogoHeight(heightPx: number): Promise<number> {
  const height = clampLogoHeightPx(heightPx);
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("app_settings")
    .upsert({ id: 1, logo_height_px: height }, { onConflict: "id" });

  if (error) {
    throw new Error(error.message);
  }

  return height;
}

const LOGO_MAX_BYTES = 1_048_576;

export function detectLogoMime(bytes: Buffer): string | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }

  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  if (bytes.length >= 6) {
    const gif = bytes.toString("ascii", 0, 6);
    if (gif === "GIF87a" || gif === "GIF89a") {
      return "image/gif";
    }
  }

  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

export async function saveAppLogo(bytes: Buffer): Promise<string> {
  if (bytes.length === 0) {
    throw new Error("Fails ir tukšs.");
  }

  if (bytes.length > LOGO_MAX_BYTES) {
    throw new Error("Logotips nedrīkst būt lielāks par 1 MB.");
  }

  const mime = detectLogoMime(bytes);
  if (!mime) {
    throw new Error("Atļauti ir PNG, JPG, WEBP un GIF attēli.");
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("app_settings")
    .upsert(
      { id: 1, logo_mime: mime, logo_data: bytes.toString("base64") },
      { onConflict: "id" },
    )
    .select("updated_at")
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return typeof data.updated_at === "string" ? data.updated_at : new Date().toISOString();
}

export async function clearAppLogo(): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("app_settings")
    .update({ logo_mime: "", logo_data: "" })
    .eq("id", 1);

  if (error) {
    throw new Error(error.message);
  }
}

export async function readAppLogo(): Promise<{ mime: string; bytes: Buffer } | null> {
  if (!isSupabaseAdminConfigured()) {
    return null;
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("app_settings")
    .select("logo_mime, logo_data")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const mime = typeof data.logo_mime === "string" ? data.logo_mime.trim() : "";
  const encoded = typeof data.logo_data === "string" ? data.logo_data : "";
  if (!mime || !encoded) {
    return null;
  }

  return { mime, bytes: Buffer.from(encoded, "base64") };
}
