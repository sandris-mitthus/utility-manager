export const DEFAULT_LOGO_HEIGHT_PX = 83;
export const MIN_LOGO_HEIGHT_PX = 32;
export const MAX_LOGO_HEIGHT_PX = 400;

export type AppSettings = {
  appName: string;
  loadedFromDb: boolean;
  hasLogo: boolean;
  /** Changes when the logo or settings row is saved, so the image URL stays fresh. */
  logoVersion: string;
  /** Landing-page logo height in pixels. */
  logoHeightPx: number;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  appName: "Utility Manager",
  loadedFromDb: false,
  hasLogo: false,
  logoVersion: "",
  logoHeightPx: DEFAULT_LOGO_HEIGHT_PX,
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
