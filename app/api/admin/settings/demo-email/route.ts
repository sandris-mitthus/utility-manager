import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { checkRateLimit, getRequestIp, rateLimitResponse } from "@/app/lib/security/rate-limit";
import { applyClientToEmailDesign } from "@/app/lib/utility/client-reading-email";
import { sendResendEmail } from "@/app/lib/utility/contact-email";
import { loadClientForReadingEmail } from "@/app/lib/utility/repository";
import { clientDemoEmailSchema } from "@/app/lib/utility/schemas";

export const runtime = "nodejs";

function loadEmailDesign(): string {
  return readFileSync(path.join(process.cwd(), "email-design.html"), "utf8");
}

async function renderClientEmail(clientId: string, origin: string) {
  const loaded = await loadClientForReadingEmail(clientId);
  if (!loaded) {
    return null;
  }

  return {
    clientNumber: loaded.client.clientNumber,
    email: applyClientToEmailDesign(loadEmailDesign(), {
      client: loaded.client,
      meters: loaded.meters,
      origin,
    }),
  };
}

function readingLinkOrigin(request: NextRequest, requested: string | undefined): string {
  const current = request.nextUrl.origin;
  if (!requested) {
    return current;
  }

  try {
    const url = new URL(requested);
    if (url.origin === current) {
      return url.origin;
    }

    const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (configured && new URL(configured).origin === url.origin) {
      return url.origin;
    }
  } catch {
    return current;
  }

  return current;
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  const clientId = request.nextUrl.searchParams.get("clientId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) {
    return Response.json({ success: false, message: "Izvēlieties klientu." }, { status: 400 });
  }

  try {
    const rendered = await renderClientEmail(clientId, request.nextUrl.origin);
    if (!rendered) {
      return Response.json({ success: false, message: "Klients nav atrasts." }, { status: 404 });
    }

    return Response.json({ success: true, ...rendered.email });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās sagatavot e-pasta dizainu.",
      },
      { status: 400 },
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  const ip = getRequestIp(request);
  if (!checkRateLimit(`demo-email:${auth.admin.email}:${ip}`, 10, 10 * 60_000)) {
    return rateLimitResponse();
  }

  const parsed = clientDemoEmailSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { success: false, message: "Norādiet klientu un derīgu saņēmēja e-pastu." },
      { status: 400 },
    );
  }

  try {
    const rendered = await renderClientEmail(
      parsed.data.clientId,
      readingLinkOrigin(request, parsed.data.origin),
    );
    if (!rendered) {
      return Response.json({ success: false, message: "Klients nav atrasts." }, { status: 404 });
    }

    await sendResendEmail({
      to: parsed.data.to,
      subject: rendered.email.subject,
      text: rendered.email.text,
      html: rendered.email.html,
    });

    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "client_demo_email_sent",
      entityType: "client",
      entityId: parsed.data.clientId,
      details: { to: parsed.data.to, clientNumber: rendered.clientNumber },
    });

    return Response.json({
      success: true,
      message: `Demo e-pasts nosūtīts uz ${parsed.data.to}.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Neizdevās nosūtīt demo e-pastu.";
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "client_demo_email_failed",
      entityType: "client",
      entityId: parsed.data.clientId,
      details: { to: parsed.data.to },
    });

    return Response.json({ success: false, message }, { status: 400 });
  }
}
