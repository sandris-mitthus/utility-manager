import { getPublicSiteOrigin } from "@/app/lib/settings/repository";
import { publicSitePath } from "@/app/lib/settings/types";

/** cron-job.org adrese. Atslēga paliek galvenē, nevis saitē. */
export async function cronJobLink(
  pathname: string,
): Promise<{ url: string; authorization: string }> {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const origin = await getPublicSiteOrigin();
  return {
    url: publicSitePath(origin, pathname),
    authorization: secret ? `Bearer ${secret}` : "",
  };
}
