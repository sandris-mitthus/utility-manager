import { runTextEmailForwarding } from "@/app/lib/utility/text-email-forward";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return false;
  }

  const authHeader = request.headers.get("authorization");
  return authHeader === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return Response.json({ success: false, message: "Neautorizēts." }, { status: 401 });
  }

  try {
    const result = await runTextEmailForwarding({ force: false, source: "cron" });
    return Response.json({ success: true, data: result });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās pārsūtīt teksta e-pastus.",
      },
      { status: 500 },
    );
  }
}
