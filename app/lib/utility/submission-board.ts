import type { ReadingSource } from "@/app/lib/utility/reading-source";
import type { MeterType, UtilityClient, UtilityMeter, UtilitySubmission } from "@/app/lib/utility/types";

export const ADMIN_SUBMISSION_PAGE_SIZE = 40;
export const ADMIN_SUBMISSION_PAGE_SIZE_MAX = 100;

export type AdminSubmissionGroup = "submitted" | "pending";

export type AdminSubmissionBoardMeter = {
  id: string;
  number: string;
  type: MeterType;
  previousReading: number;
  baselineReading: number;
};

export type AdminSubmissionBoardRow = {
  client: {
    id: string;
    clientNumber: string;
    name: string;
    address: string;
  };
  submitted: boolean;
  partial: boolean;
  submission?: {
    submittedAt: string;
    readings: Record<string, number>;
    previousReadings?: Record<string, number>;
    sources?: Record<string, ReadingSource>;
  };
  meters: AdminSubmissionBoardMeter[];
};

export type AdminSubmissionBoardSummary = {
  clientCount: number;
  submittedClientCount: number;
  pendingClientCount: number;
  meterCount: number;
  submittedMeterCount: number;
};

export type AdminSubmissionGroupPage = {
  rows: AdminSubmissionBoardRow[];
  total: number;
  offset: number;
  limit: number;
};

export type AdminSubmissionBoard = {
  summary: AdminSubmissionBoardSummary;
  submittedRows: AdminSubmissionBoardRow[];
  pendingRows: AdminSubmissionBoardRow[];
};

export type AdminSubmissionBoardView = {
  summary: AdminSubmissionBoardSummary;
  submitted: AdminSubmissionGroupPage;
  pending: AdminSubmissionGroupPage;
};

export function buildAdminSubmissionBoard(
  clients: UtilityClient[],
  meters: UtilityMeter[],
  submissions: UtilitySubmission[],
  month: string,
): AdminSubmissionBoard {
  const submissionByClientId = new Map(
    submissions
      .filter((submission) => submission.month === month)
      .map((submission) => [submission.clientId, submission]),
  );
  const metersByClientId = new Map<string, UtilityMeter[]>();
  for (const meter of meters) {
    const current = metersByClientId.get(meter.clientId) ?? [];
    current.push(meter);
    metersByClientId.set(meter.clientId, current);
  }

  const submittedRows: AdminSubmissionBoardRow[] = [];
  const pendingRows: AdminSubmissionBoardRow[] = [];
  let meterCount = 0;
  let submittedMeterCount = 0;

  for (const client of clients) {
    const submission = submissionByClientId.get(client.id);
    const clientMeters = metersByClientId.get(client.id) ?? [];
    const clientSubmittedMeterCount = clientMeters.filter(
      (meter) => submission?.readings[meter.id] !== undefined,
    ).length;
    const fullySubmitted = clientMeters.length > 0 && clientSubmittedMeterCount === clientMeters.length;

    meterCount += clientMeters.length;
    submittedMeterCount += clientSubmittedMeterCount;

    const row: AdminSubmissionBoardRow = {
      client: {
        id: client.id,
        clientNumber: client.clientNumber,
        name: client.name,
        address: client.address,
      },
      submitted: fullySubmitted,
      partial: Boolean(submission) && !fullySubmitted,
      submission: submission
        ? {
            submittedAt: submission.submittedAt,
            readings: submission.readings,
            previousReadings: submission.previousReadings,
            sources: submission.sources,
          }
        : undefined,
      meters: clientMeters.map((meter) => ({
        id: meter.id,
        number: meter.number,
        type: meter.type,
        previousReading: meter.previousReading,
        baselineReading: meter.baselineReading,
      })),
    };

    if (fullySubmitted) {
      submittedRows.push(row);
    } else {
      pendingRows.push(row);
    }
  }

  return {
    summary: {
      clientCount: clients.length,
      submittedClientCount: submittedRows.length,
      pendingClientCount: pendingRows.length,
      meterCount,
      submittedMeterCount,
    },
    submittedRows,
    pendingRows,
  };
}

export function sliceAdminSubmissionGroup(
  rows: AdminSubmissionBoardRow[],
  offset: number,
  limit: number,
): AdminSubmissionGroupPage {
  const safeOffset = Math.max(0, offset);
  const safeLimit = Math.min(Math.max(1, limit), ADMIN_SUBMISSION_PAGE_SIZE_MAX);

  return {
    rows: rows.slice(safeOffset, safeOffset + safeLimit),
    total: rows.length,
    offset: safeOffset,
    limit: safeLimit,
  };
}
