import { AppNav } from "@/app/components/app-nav";
import { getAppSettings } from "@/app/lib/settings/repository";

export async function PublicSiteHeader() {
  const { appName } = await getAppSettings();
  return <AppNav appName={appName} />;
}
