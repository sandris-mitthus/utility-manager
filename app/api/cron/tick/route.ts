import { isAuthorizedCron } from "@/app/lib/utility/cron-auth";
import { runConsumptionAlertEmails } from "@/app/lib/utility/consumption-alert-email";
import { loadEmailFetchState } from "@/app/lib/utility/email-inbox-repository";
import { fetchContactInboxEmails } from "@/app/lib/utility/fetch-contact-inbox";
import { runEmailInboxImportPipeline } from "@/app/lib/utility/import-email-inbox-submissions";
import { runReadingReminders } from "@/app/lib/utility/reading-reminders";
import { runScheduledReadingsReport } from "@/app/lib/utility/readings-report";
import { runTextEmailForwarding } from "@/app/lib/utility/text-email-forward";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FETCH_EMAILS_INTERVAL_MS = 15 * 60_000;

async function runJob<T>(name: string, job: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await job();
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : `Neizdevās izpildīt ${name}.`,
    };
  }
}

async function shouldFetchEmails(): Promise<boolean> {
  const state = await loadEmailFetchState();
  if (!state.lastFetchAt) {
    return true;
  }

  const elapsed = Date.now() - Date.parse(state.lastFetchAt);
  return !Number.isFinite(elapsed) || elapsed >= FETCH_EMAILS_INTERVAL_MS;
}

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return Response.json({ success: false, message: "Neautorizēts." }, { status: 401 });
  }

  const reminders = await runJob("reading-reminders", () =>
    runReadingReminders({ force: false, source: "cron" }),
  );
  const report = await runJob("readings-report", () => runScheduledReadingsReport());
  const consumption = await runJob("consumption-alerts", () => runConsumptionAlertEmails());
  const forward = await runJob("forward-text-emails", () =>
    runTextEmailForwarding({ force: false, source: "cron" }),
  );

  let fetchEmails: unknown = { skipped: true, message: "Iesūtnes pārbaude vēl nav pienākusi." };
  if (await shouldFetchEmails()) {
    fetchEmails = await runJob("fetch-emails", async () => {
      const result = await fetchContactInboxEmails();
      const importSummary = await runEmailInboxImportPipeline(50);
      return { ...result, importSummary };
    });
  }

  return Response.json({
    success: true,
    data: {
      reminders,
      report,
      consumption,
      forward,
      fetchEmails,
    },
  });
}
