export const DEFAULT_LOGO_HEIGHT_PX = 83;
export const MIN_LOGO_HEIGHT_PX = 32;
export const MAX_LOGO_HEIGHT_PX = 400;
export const DEFAULT_PUBLIC_SITE_URL = "https://skaititajilimbazusiltums.lv";

export type AppSettings = {
  appName: string;
  loadedFromDb: boolean;
  hasLogo: boolean;
  /** Changes when the logo or settings row is saved, so the image URL stays fresh. */
  logoVersion: string;
  /** Landing-page logo height in pixels. */
  logoHeightPx: number;
  /** Public origin used by client links, emails, cron URLs and the voice-agent endpoint. */
  publicSiteUrl: string;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  appName: "Utility Manager",
  loadedFromDb: false,
  hasLogo: false,
  logoVersion: "",
  logoHeightPx: DEFAULT_LOGO_HEIGHT_PX,
  publicSiteUrl: DEFAULT_PUBLIC_SITE_URL,
};

export function clampLogoHeightPx(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_LOGO_HEIGHT_PX;
  }

  return Math.min(MAX_LOGO_HEIGHT_PX, Math.max(MIN_LOGO_HEIGHT_PX, Math.round(parsed)));
}

export function publicLogoUrl(logoVersion: string): string {
  return `/api/public/logo?v=${encodeURIComponent(logoVersion)}`;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** Accepts a host or URL and returns the origin used in public links. */
export function normalizePublicSiteUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("Ievadiet publisko domēnu.");
  }

  const withProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;

  let url: URL;
  try {
    url = new URL(withProtocol);
  } catch {
    throw new Error("Ievadiet derīgu publisko domēnu.");
  }

  if (url.username || url.password) {
    throw new Error("Publiskajā domēnā nedrīkst būt lietotājvārds vai parole.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Publiskajam domēnam jāsākas ar https://.");
  }

  if (url.protocol === "http:" && !isLocalHostname(url.hostname)) {
    throw new Error("Publiskajam domēnam jābūt https://.");
  }

  if (!url.hostname) {
    throw new Error("Ievadiet derīgu publisko domēnu.");
  }

  return url.origin;
}

export function publicSitePath(origin: string, pathname: string): string {
  const base = origin.replace(/\/$/, "");
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${base}${path}`;
}

export function storedPublicSiteUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    return DEFAULT_PUBLIC_SITE_URL;
  }

  try {
    return normalizePublicSiteUrl(value);
  } catch {
    return DEFAULT_PUBLIC_SITE_URL;
  }
}
