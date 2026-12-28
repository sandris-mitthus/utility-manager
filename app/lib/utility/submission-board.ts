import {
  calculateConsumption,
  formatReading,
  METER_TYPE_LABELS,
  normalizeLookup,
} from "@/app/lib/utility/helpers";
import {
  consumptionLimitForClient,
  isHighConsumption,
  type ConsumptionLimits,
} from "@/app/lib/utility/consumption-alert";
import {
  readingSourceLabel,
  type ReadingSource,
} from "@/app/lib/utility/reading-source";
import type { MeterType, UtilityClient, UtilityMeter, UtilitySubmission } from "@/app/lib/utility/types";

export const ADMIN_SUBMISSION_PAGE_SIZE = 40;
export const ADMIN_SUBMISSION_PAGE_SIZE_MAX = 100;
export const ADMIN_SUBMISSION_SEARCH_DEBOUNCE_MS = 250;
export const ADMIN_SUBMISSION_SEARCH_MAX_LENGTH = 80;

export type AdminSubmissionGroup = "submitted" | "pending";
export type AdminSubmissionHighlightFilter = "all" | "high" | "lower";
export type AdminSubmissionPendingFilter = "all" | "missing" | "partial";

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
    publicToken: string;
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

export type AdminSubmissionHighlightCounts = {
  all: number;
  high: number;
  lower: number;
};

export type AdminSubmissionPendingCounts = {
  all: number;
  missing: number;
  partial: number;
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
  highlightCounts: AdminSubmissionHighlightCounts;
  pendingCounts: AdminSubmissionPendingCounts;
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
        publicToken: client.publicToken,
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

function compactLookup(value: string): string {
  return normalizeLookup(value).replace(/[\s-]/g, "");
}

function submissionRowSearchValues(row: AdminSubmissionBoardRow): string[] {
  const values = [
    row.client.clientNumber,
    row.client.name,
    row.client.address,
    row.submitted ? "iesniegts" : row.partial ? "daļēji iesniegts" : "nav iesniegts",
  ];

  for (const meter of row.meters) {
    values.push(meter.number, METER_TYPE_LABELS[meter.type], formatReading(meter.previousReading));
    const submitted = row.submission?.readings[meter.id];
    if (submitted !== undefined) {
      values.push(formatReading(submitted), String(submitted));
    }
    const previous = row.submission?.previousReadings?.[meter.id];
    if (previous !== undefined) {
      values.push(formatReading(previous), String(previous));
    }
    const source = readingSourceLabel(row.submission?.sources?.[meter.id]);
    if (source) {
      values.push(source);
    }
  }

  return values;
}

export function submissionRowMatchesQuery(row: AdminSubmissionBoardRow, query: string): boolean {
  const normalized = normalizeLookup(query);
  if (!normalized) {
    return true;
  }

  const compactQuery = compactLookup(query);
  return submissionRowSearchValues(row).some((value) => {
    const normalizedValue = normalizeLookup(value);
    return (
      normalizedValue.includes(normalized) ||
      (compactQuery.length > 0 && compactLookup(value).includes(compactQuery))
    );
  });
}

export function meterPreviousMonthReading(
  row: AdminSubmissionBoardRow,
  meter: AdminSubmissionBoardMeter,
): number | undefined {
  const storedPrevious = row.submission?.previousReadings?.[meter.id];
  if (storedPrevious !== undefined) {
    return storedPrevious;
  }

  if (row.submission) {
    return meter.baselineReading;
  }

  return meter.previousReading;
}

export function meterSubmissionConsumption(
  row: AdminSubmissionBoardRow,
  meter: AdminSubmissionBoardMeter,
): number | null {
  const submittedReading = row.submission?.readings[meter.id];
  const previousReading = meterPreviousMonthReading(row, meter);
  if (submittedReading === undefined || previousReading === undefined) {
    return null;
  }

  return calculateConsumption(previousReading, submittedReading);
}

export function meterReadingIsLower(
  row: AdminSubmissionBoardRow,
  meter: AdminSubmissionBoardMeter,
): boolean {
  const submittedReading = row.submission?.readings[meter.id];
  const previousReading = meterPreviousMonthReading(row, meter);
  return (
    submittedReading !== undefined &&
    previousReading !== undefined &&
    submittedReading < previousReading
  );
}

export function submissionRowHasHighConsumption(
  row: AdminSubmissionBoardRow,
  limits: ConsumptionLimits,
): boolean {
  const limitM3 = consumptionLimitForClient(row.client.name, limits);
  return row.meters.some((meter) =>
    isHighConsumption(meterSubmissionConsumption(row, meter), limitM3),
  );
}

export function submissionRowHasLowerReading(row: AdminSubmissionBoardRow): boolean {
  return row.meters.some((meter) => meterReadingIsLower(row, meter));
}

export function countAdminSubmissionHighlights(
  rows: AdminSubmissionBoardRow[],
  limits: ConsumptionLimits,
): AdminSubmissionHighlightCounts {
  let high = 0;
  let lower = 0;

  for (const row of rows) {
    if (submissionRowHasHighConsumption(row, limits)) {
      high += 1;
    }
    if (submissionRowHasLowerReading(row)) {
      lower += 1;
    }
  }

  return {
    all: rows.length,
    high,
    lower,
  };
}

export function submissionRowMatchesHighlight(
  row: AdminSubmissionBoardRow,
  highlight: AdminSubmissionHighlightFilter,
  limits: ConsumptionLimits,
): boolean {
  if (highlight === "high") {
    return submissionRowHasHighConsumption(row, limits);
  }

  if (highlight === "lower") {
    return submissionRowHasLowerReading(row);
  }

  return true;
}

export function submissionRowMatchesPendingFilter(
  row: AdminSubmissionBoardRow,
  pendingFilter: AdminSubmissionPendingFilter,
): boolean {
  if (pendingFilter === "partial") {
    return row.partial;
  }

  if (pendingFilter === "missing") {
    return !row.partial;
  }

  return true;
}

export function countAdminSubmissionPending(
  rows: AdminSubmissionBoardRow[],
): AdminSubmissionPendingCounts {
  let partial = 0;

  for (const row of rows) {
    if (row.partial) {
      partial += 1;
    }
  }

  return {
    all: rows.length,
    missing: rows.length - partial,
    partial,
  };
}

export function filterAdminSubmissionRows(
  rows: AdminSubmissionBoardRow[],
  query: string,
  highlight: AdminSubmissionHighlightFilter = "all",
  limits: ConsumptionLimits = { highConsumptionAlertM3: 0, highConsumptionAlertBusinessM3: 0 },
): AdminSubmissionBoardRow[] {
  const trimmed = query.trim();
  return rows.filter((row) => {
    if (trimmed && !submissionRowMatchesQuery(row, trimmed)) {
      return false;
    }

    return submissionRowMatchesHighlight(row, highlight, limits);
  });
}

export function filterAdminSubmissionPendingRows(
  rows: AdminSubmissionBoardRow[],
  query: string,
  pendingFilter: AdminSubmissionPendingFilter = "all",
): AdminSubmissionBoardRow[] {
  const trimmed = query.trim();
  return rows.filter((row) => {
    if (trimmed && !submissionRowMatchesQuery(row, trimmed)) {
      return false;
    }

    return submissionRowMatchesPendingFilter(row, pendingFilter);
  });
}
