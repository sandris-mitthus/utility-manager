import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { cronJobLink } from "@/app/lib/utility/cron-link";
import { loadMatchContextForMessages } from "@/app/lib/utility/email-match-context";
import { fetchContactInboxEmails } from "@/app/lib/utility/fetch-contact-inbox";
import {
  deleteEmailInboxMessage,
  EMAIL_INBOX_LIST_LIMIT,
  getEmailInboxMessage,
  listCurrentMonthEmailInboxMessages,
  loadEmailFetchState,
  reparseAllEmailInboxMessages,
  reparseOutdatedEmailInboxMessages,
} from "@/app/lib/utility/email-inbox-repository";
import {
  emailImportSkipMessage,
  evaluateEmailImportReadiness,
  importEmailInboxMessageToSubmissions,
  markAlreadySubmittedEmailInboxMessages,
  runEmailInboxImportPipeline,
} from "@/app/lib/utility/import-email-inbox-submissions";
import { deleteIdQuerySchema } from "@/app/lib/utility/schemas";
import type { EmailInboxMessage } from "@/app/lib/utility/types";

const EMAIL_IMPORT_BATCH_SIZE = 10;
export const runtime = "nodejs";

async function loadInboxResponseData(extra: Record<string, unknown> = {}) {
  const [messages, fetchState] = await Promise.all([
    listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT),
    loadEmailFetchState(),
  ]);
  const match = await loadMatchContextForMessages(messages);

  return {
    messages,
    fetchState,
    clients: match.clients,
    meters: match.meters,
    ...extra,
  };
}

async function inboxJson(
  extra: Record<string, unknown> = {},
  init?: { status?: number; success?: boolean; message?: string },
) {
  const data = await loadInboxResponseData(extra);
  return Response.json(
    {
      success: init?.success ?? true,
      ...(init?.message ? { message: init.message } : {}),
      data,
    },
    init?.status ? { status: init.status } : undefined,
  );
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    await reparseOutdatedEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);
    await runEmailInboxImportPipeline(EMAIL_IMPORT_BATCH_SIZE);
    const cron = await cronJobLink("/api/cron/fetch-emails");
    const inbox = await loadInboxResponseData({
      cronUrl: cron.url,
      cronAuthorization: cron.authorization,
    });
    const marked = await markAlreadySubmittedEmailInboxMessages(
      inbox.messages as EmailInboxMessage[],
      inbox.clients,
      inbox.meters,
    );
    if (marked > 0) {
      inbox.messages = await listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);
    }

    return Response.json({ success: true, data: inbox });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās ielādēt e-pasta datus.",
      },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  const action = request.nextUrl.searchParams.get("action");

  try {
    if (action === "reparse") {
      const reparsedCount = await reparseAllEmailInboxMessages();

      await writeAdminAuditLog({
        adminEmail: auth.admin.email,
        action: "reparse",
        entityType: "email_inbox",
        entityId: "inbox",
        details: { reparsedCount },
      });

      return inboxJson({ reparsedCount });
    }

    if (action === "import") {
      const importSummary = await runEmailInboxImportPipeline(EMAIL_IMPORT_BATCH_SIZE);

      await writeAdminAuditLog({
        adminEmail: auth.admin.email,
        action: "import_batch",
        entityType: "email_inbox",
        entityId: "inbox",
        details: { importSummary, batchSize: EMAIL_IMPORT_BATCH_SIZE },
      });

      return inboxJson({ importSummary });
    }

    if (action === "import-one") {
      const parsedId = deleteIdQuerySchema.safeParse({
        id: request.nextUrl.searchParams.get("id"),
      });

      if (!parsedId.success) {
        return Response.json(
          { success: false, message: "Trūkst derīga e-pasta ieraksta id." },
          { status: 400 },
        );
      }

      const message = await getEmailInboxMessage(parsedId.data.id);
      if (!message) {
        return Response.json(
          { success: false, message: "E-pasta ieraksts nav atrasts." },
          { status: 404 },
        );
      }

      const match = await loadMatchContextForMessages([message]);
      const readiness = evaluateEmailImportReadiness(message, match.clients, match.meters, {
        allowSystemNotification: true,
      });

      if (!readiness.ready) {
        return inboxJson(
          {},
          {
            success: false,
            status: 400,
            message: emailImportSkipMessage(readiness.reason),
          },
        );
      }

      const result = await importEmailInboxMessageToSubmissions(
        message,
        match.clients,
        match.meters,
        { allowSystemNotification: true },
      );

      await writeAdminAuditLog({
        adminEmail: auth.admin.email,
        action: "import_one",
        entityType: "email_inbox",
        entityId: message.id,
        details: { result },
      });

      if (result !== "imported") {
        const messages = await listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);
        const latest = messages.find((item) => item.id === message.id) ?? message;
        return inboxJson(
          {},
          {
            success: false,
            status: 400,
            message: latest.submissionImportError || "Neizdevās pievienot rādījumus.",
          },
        );
      }

      return inboxJson();
    }

    const result = await fetchContactInboxEmails();

    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "fetch",
      entityType: "email_inbox",
      entityId: "inbox",
      details: result.summary,
    });

    return inboxJson({ summary: result.summary });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās ievākt e-pastus.",
      },
      { status: 500 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdminWrite(request);
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = deleteIdQuerySchema.safeParse({
    id: request.nextUrl.searchParams.get("id"),
  });

  if (!parsed.success) {
    return Response.json(
      { success: false, message: "Trūkst derīga e-pasta ieraksta id." },
      { status: 400 },
    );
  }

  try {
    await deleteEmailInboxMessage(parsed.data.id);

    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "delete",
      entityType: "email_inbox",
      entityId: parsed.data.id,
    });

    return inboxJson();
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās dzēst e-pasta ierakstu.",
      },
      { status: 500 },
    );
  }
}