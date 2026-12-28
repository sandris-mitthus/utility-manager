import { NextRequest } from "next/server";
import { requireAdminRead, requireAdminWrite } from "@/app/lib/auth/require-admin-mutation";
import { writeAdminAuditLog } from "@/app/lib/security/audit-log";
import { cronJobLink } from "@/app/lib/utility/cron-link";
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
import { loadAdminClients, loadAdminMeters, loadUtilityAdminState } from "@/app/lib/utility/repository";
import { deleteIdQuerySchema } from "@/app/lib/utility/schemas";

const EMAIL_IMPORT_BATCH_SIZE = 10;
export const runtime = "nodejs";

async function loadInboxResponseData() {
  const [messages, fetchState] = await Promise.all([
    listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT),
    loadEmailFetchState(),
  ]);

  return { messages, fetchState };
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    await reparseOutdatedEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);
    const [clients, meters, inbox] = await Promise.all([
      loadAdminClients(),
      loadAdminMeters(),
      loadInboxResponseData(),
    ]);
    await markAlreadySubmittedEmailInboxMessages(inbox.messages, clients, meters);
    await runEmailInboxImportPipeline(EMAIL_IMPORT_BATCH_SIZE);
    const { messages, fetchState } = await loadInboxResponseData();
    const cron = await cronJobLink("/api/cron/fetch-emails");

    return Response.json({
      success: true,
      data: {
        messages,
        fetchState,
        cronUrl: cron.url,
        cronAuthorization: cron.authorization,
      },
    });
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
      const messages = await listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);

      await writeAdminAuditLog({
        adminEmail: auth.admin.email,
        action: "reparse",
        entityType: "email_inbox",
        entityId: "inbox",
        details: { reparsedCount },
      });

      return Response.json({
        success: true,
        data: {
          reparsedCount,
          fetchState: await loadEmailFetchState(),
          messages,
        },
      });
    }

    if (action === "import") {
      const importSummary = await runEmailInboxImportPipeline(EMAIL_IMPORT_BATCH_SIZE);
      const messages = await listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);

      await writeAdminAuditLog({
        adminEmail: auth.admin.email,
        action: "import_batch",
        entityType: "email_inbox",
        entityId: "inbox",
        details: { importSummary, batchSize: EMAIL_IMPORT_BATCH_SIZE },
      });

      return Response.json({
        success: true,
        data: {
          importSummary,
          fetchState: await loadEmailFetchState(),
          messages,
        },
      });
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

      const state = await loadUtilityAdminState();
      const readiness = evaluateEmailImportReadiness(message, state.clients, state.meters, {
        allowSystemNotification: true,
      });

      if (!readiness.ready) {
        return Response.json(
          {
            success: false,
            message: emailImportSkipMessage(readiness.reason),
            data: {
              messages: await listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT),
              fetchState: await loadEmailFetchState(),
            },
          },
          { status: 400 },
        );
      }

      const result = await importEmailInboxMessageToSubmissions(
        message,
        state.clients,
        state.meters,
        { allowSystemNotification: true },
      );
      const messages = await listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);

      await writeAdminAuditLog({
        adminEmail: auth.admin.email,
        action: "import_one",
        entityType: "email_inbox",
        entityId: message.id,
        details: { result },
      });

      if (result !== "imported") {
        const latest = messages.find((item) => item.id === message.id) ?? message;
        return Response.json(
          {
            success: false,
            message: latest.submissionImportError || "Neizdevās pievienot rādījumus.",
            data: {
              messages,
              fetchState: await loadEmailFetchState(),
            },
          },
          { status: 400 },
        );
      }

      return Response.json({
        success: true,
        data: {
          messages,
          fetchState: await loadEmailFetchState(),
        },
      });
    }

    const result = await fetchContactInboxEmails();
    const messages = await listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT);

    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "fetch",
      entityType: "email_inbox",
      entityId: "inbox",
      details: result.summary,
    });

    return Response.json({
      success: true,
      data: {
        summary: result.summary,
        fetchState: await loadEmailFetchState(),
        messages,
      },
    });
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
    const [messages, fetchState] = await Promise.all([
      listCurrentMonthEmailInboxMessages(EMAIL_INBOX_LIST_LIMIT),
      loadEmailFetchState(),
    ]);

    await writeAdminAuditLog({
      adminEmail: auth.admin.email,
      action: "delete",
      entityType: "email_inbox",
      entityId: parsed.data.id,
    });

    return Response.json({
      success: true,
      data: {
        messages,
        fetchState,
      },
    });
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
