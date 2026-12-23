const PUBLIC_CRON_ORIGIN = "https://skaititajilimbazusiltums.lv";

export function publicCronOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim() ?? "";
  if (!configured) {
    return PUBLIC_CRON_ORIGIN;
  }

  try {
    const parsed = new URL(configured);
    const host = parsed.hostname.toLowerCase();
    if (host !== "localhost" && host !== "127.0.0.1") {
      return parsed.origin;
    }
  } catch {
    return PUBLIC_CRON_ORIGIN;
  }

  return PUBLIC_CRON_ORIGIN;
}

/** cron-job.org adrese. Atslēga paliek galvenē, nevis saitē. */
export function cronJobLink(pathname: string): { url: string; authorization: string } {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return {
    url: `${publicCronOrigin()}${path}`,
    authorization: secret ? `Bearer ${secret}` : "",
  };
}
