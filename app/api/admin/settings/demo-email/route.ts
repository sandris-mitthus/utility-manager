import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { checkRateLimit, getRequestIp, rateLimitResponse } from "@/app/lib/security/rate-limit";
import { applyClientToEmailDesign } from "@/app/lib/utility/client-reading-email";
import { ResendRequestError, sendResendEmail } from "@/app/lib/utility/contact-email";
import { normalizeEmail } from "@/app/lib/utility/helpers";
import { READING_REMINDER_SEND_GAP_MS } from "@/app/lib/utility/reading-reminder-settings";
import { loadClientForReadingEmail, loadClientsByEmail } from "@/app/lib/utility/repository";
import { clientDemoEmailBatchSchema, clientDemoEmailSchema } from "@/app/lib/utility/schemas";

export const runtime = "nodejs";
export const maxDuration = 60;

const SEND_TIME_BUDGET_MS = 25_000;

function loadEmailDesign(): string {
  return readFileSync(path.join(process.cwd(), "email-design.html"), "utf8");
}

async function renderClientEmail(clientId: string) {
  const loaded = await loadClientForReadingEmail(clientId);
  if (!loaded) {
    return null;
  }

  return {
    clientNumber: loaded.client.clientNumber,
    email: await applyClientToEmailDesign(loadEmailDesign(), {
      client: loaded.client,
      meters: loaded.meters,
    }),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shouldPauseBatch(error: unknown): boolean {
  if (error instanceof ResendRequestError) {
    return error.status === 429 || error.status >= 500;
  }

  return error instanceof Error && error.message.includes("Resend nav ieslēgts");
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
    const rendered = await renderClientEmail(clientId);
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

async function sendOneDemoEmail(input: {
  adminEmail: string;
  clientId: string;
  to: string;
}): Promise<{ clientNumber: string }> {
  const rendered = await renderClientEmail(input.clientId);
  if (!rendered) {
    throw new Error("Klients nav atrasts.");
  }

  await sendResendEmail({
    to: input.to,
    subject: rendered.email.subject,
    text: rendered.email.text,
    html: rendered.email.html,
  });

  await writeAdminAuditLog({
    adminEmail: input.adminEmail,
    action: "client_demo_email_sent",
    entityType: "client",
    entityId: input.clientId,
    details: { to: input.to, clientNumber: rendered.clientNumber },
  });

  return { clientNumber: rendered.clientNumber };
}

type DemoEmailBatchGroup = {
  email: string;
  clientIds?: string[];
};

type DemoEmailBatchResult = {
  success: boolean;
  status: number;
  message: string;
  sent: number;
  failed: number;
  paused: boolean;
};

async function resolveDemoEmailTargets(group: DemoEmailBatchGroup): Promise<
  | { ok: true; to: string; targets: Awaited<ReturnType<typeof loadClientsByEmail>> }
  | { ok: false; status: number; message: string }
> {
  const matched = await loadClientsByEmail(group.email);
  if (matched.length === 0) {
    return { ok: false, status: 404, message: "Šim e-pastam nav piesaistītu līgumu." };
  }

  const requestedIds = group.clientIds ? new Set(group.clientIds) : null;
  const targets = requestedIds ? matched.filter((client) => requestedIds.has(client.id)) : matched;
  if (targets.length === 0 || (requestedIds && targets.length !== requestedIds.size)) {
    return { ok: false, status: 400, message: "Izvēlētie līgumi nav piesaistīti šim e-pastam." };
  }

  return { ok: true, to: group.email.trim(), targets };
}

async function sendDemoEmailsForAddress(input: {
  adminEmail: string;
  email: string;
  clientIds?: string[];
  startedAt?: number;
  pauseBeforeFirst?: boolean;
}): Promise<DemoEmailBatchResult> {
  const resolved = await resolveDemoEmailTargets(input);
  if (!resolved.ok) {
    return {
      success: false,
      status: resolved.status,
      message: resolved.message,
      sent: 0,
      failed: 0,
      paused: false,
    };
  }

  const { to, targets } = resolved;
  const startedAt = input.startedAt ?? Date.now();
  let sent = 0;
  let failed = 0;
  let pausedMessage = "";
  let firstFailure = "";
  const sentNumbers: string[] = [];

  for (const [index, client] of targets.entries()) {
    if (index > 0 || input.pauseBeforeFirst) {
      await sleep(READING_REMINDER_SEND_GAP_MS);
    }

    if (Date.now() - startedAt > SEND_TIME_BUDGET_MS) {
      pausedMessage = "Sūtīšana apstājās, lai pieprasījums nepārsniegtu laiku.";
      break;
    }

    try {
      const result = await sendOneDemoEmail({
        adminEmail: input.adminEmail,
        clientId: client.id,
        to,
      });
      sent += 1;
      sentNumbers.push(result.clientNumber);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Neizdevās nosūtīt demo e-pastu.";
      if (shouldPauseBatch(error)) {
        pausedMessage = message;
        break;
      }

      failed += 1;
      if (!firstFailure) {
        firstFailure = message;
      }

      await writeAdminAuditLog({
        adminEmail: input.adminEmail,
        action: "client_demo_email_failed",
        entityType: "client",
        entityId: client.id,
        details: { to, email: normalizeEmail(input.email) },
      });
    }
  }

  await writeAdminAuditLog({
    adminEmail: input.adminEmail,
    action: "client_demo_email_batch",
    entityType: "client",
    entityId: targets[0]?.id ?? null,
    details: {
      to,
      requested: targets.length,
      sent,
      failed,
      clientNumbers: sentNumbers,
    },
  });

  if (sent === 0) {
    return {
      success: false,
      status: 400,
      message: pausedMessage || firstFailure || "Neizdevās nosūtīt demo e-pastus.",
      sent,
      failed,
      paused: Boolean(pausedMessage),
    };
  }

  const message = pausedMessage
    ? `${pausedMessage} Nosūtīti: ${sent}. Neizdevās: ${failed}.`
    : failed > 0
      ? `Nosūtīti: ${sent}. Neizdevās: ${failed}.`
      : sent === 1
        ? `Demo e-pasts nosūtīts uz ${to}.`
        : `Nosūtīti ${sent} demo e-pasti uz ${to}.`;

  return {
    success: true,
    status: 200,
    message,
    sent,
    failed,
    paused: Boolean(pausedMessage),
  };
}

async function sendDemoEmailBatches(input: {
  adminEmail: string;
  groups: DemoEmailBatchGroup[];
}): Promise<Response> {
  let totalTargets = 0;

  for (const group of input.groups) {
    const resolved = await resolveDemoEmailTargets(group);
    if (!resolved.ok) {
      return Response.json({ success: false, message: resolved.message }, { status: resolved.status });
    }
    totalTargets += resolved.targets.length;
  }

  if (totalTargets > 30) {
    return Response.json(
      { success: false, message: "Vienā reizē var nosūtīt līdz 30 demo e-pastiem." },
      { status: 400 },
    );
  }

  const startedAt = Date.now();
  let sent = 0;
  let failed = 0;
  let pausedMessage = "";
  let firstFailure = "";
  let pauseBeforeFirst = false;
  const recipients = new Set<string>();

  for (const group of input.groups) {
    const result = await sendDemoEmailsForAddress({
      adminEmail: input.adminEmail,
      email: group.email,
      clientIds: group.clientIds,
      startedAt,
      pauseBeforeFirst,
    });
    sent += result.sent;
    failed += result.failed;
    pauseBeforeFirst = true;
    recipients.add(group.email.trim());

    if (!result.success && result.sent === 0 && !firstFailure) {
      firstFailure = result.message;
    }
    if (result.paused) {
      pausedMessage = result.message;
      break;
    }
    if (!result.success && result.failed === 0 && result.sent === 0) {
      firstFailure = result.message;
      break;
    }
  }

  if (sent === 0) {
    return Response.json(
      {
        success: false,
        message: pausedMessage || firstFailure || "Neizdevās nosūtīt demo e-pastus.",
        sent,
        failed,
      },
      { status: 400 },
    );
  }

  const recipientLabel =
    recipients.size === 1 ? [...recipients][0] : `${recipients.size} adresēm`;
  const message = pausedMessage
    ? `${pausedMessage} Nosūtīti: ${sent}. Neizdevās: ${failed}.`
    : failed > 0
      ? `Nosūtīti: ${sent}. Neizdevās: ${failed}.`
      : sent === 1
        ? `Demo e-pasts nosūtīts uz ${recipientLabel}.`
        : `Nosūtīti ${sent} demo e-pasti uz ${recipientLabel}.`;

  return Response.json({
    success: true,
    message,
    sent,
    failed,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  const ip = getRequestIp(request);
  const body = await request.json().catch(() => null);
  const batch = clientDemoEmailBatchSchema.safeParse(body);
  const single = clientDemoEmailSchema.safeParse(body);

  if (!single.success && batch.success) {
    if (!checkRateLimit(`demo-email-batch:${auth.admin.email}:${ip}`, 5, 10 * 60_000)) {
      return rateLimitResponse();
    }

    try {
      const groups =
        "batches" in batch.data
          ? batch.data.batches
          : [{ email: batch.data.email, clientIds: batch.data.clientIds }];
      return await sendDemoEmailBatches({
        adminEmail: auth.admin.email,
        groups,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Neizdevās nosūtīt demo e-pastus.";
      return Response.json({ success: false, message }, { status: 400 });
    }
  }

  if (!checkRateLimit(`demo-email:${auth.admin.email}:${ip}`, 10, 10 * 60_000)) {
    return rateLimitResponse();
  }

  if (!single.success) {
    return Response.json(
      { success: false, message: "Norādiet klientu vai e-pastu un derīgu saņēmēja adresi." },
      { status: 400 },
    );
  }

  try {
    await sendOneDemoEmail({
      adminEmail: auth.admin.email,
      clientId: single.data.clientId,
      to: single.data.to,
    });

    return Response.json({
      success: true,
      message: `Demo e-pasts nosūtīts uz ${single.data.to}.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Neizdevās nosūtīt demo e-pastu.";
    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "client_demo_email_failed",
      entityType: "client",
      entityId: single.data.clientId,
      details: { to: single.data.to },
    });

    const status = message === "Klients nav atrasts." ? 404 : 400;
    return Response.json({ success: false, message }, { status });
  }
}
