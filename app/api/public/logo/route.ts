import { readAppLogo } from "@/app/lib/settings/repository";

export const dynamic = "force-dynamic";

export async function GET() {
  const logo = await readAppLogo();
  if (!logo) {
    return new Response(null, { status: 404 });
  }

  return new Response(new Uint8Array(logo.bytes), {
    headers: {
      "Content-Type": logo.mime,
      "Cache-Control": "public, max-age=86400",
    },
  });
}
