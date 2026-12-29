import { isoToDisplayDate } from "@/app/lib/format-date";
import {
  consumptionLimitForClient,
  isHighConsumption,
  type ConsumptionLimits,
} from "@/app/lib/utility/consumption-alert";
import { calculateConsumption, roundReading } from "@/app/lib/utility/helpers";
import { readingSourceLabel } from "@/app/lib/utility/reading-source";
import type { UtilityClient, UtilityMeter, UtilitySubmission } from "@/app/lib/utility/types";

export const READINGS_CSV_HEADER = [
  "Klienta numurs",
  "Klients skaitītāju eksportā",
  "Adrese",
  "Skaitītāja tips",
  "Skaitītāja numurs",
  "Derīguma termiņš",
  "Iepriekšējā mēneša rādījums",
  "Pēdējais rādījums",
  "Patēriņš, m³",
  "E-pasts (CUVc 58. lauks)",
  "Tālrunis (CUVc 15. lauks)",
  "Papildu tālrunis (CUVc 16. lauks)",
  "CUVc 146. lauks — pārbaudīt",
  "Rādījuma reģistrācijas datums",
  "Rādījuma perioda beigu datums",
  "Rādījuma ieraksta Nr.",
  "Avots",
] as const;

export type ReadingsExportHighlight = "high" | "lower" | null;

export type ReadingsExportRow = {
  values: string[];
  highlight: ReadingsExportHighlight;
};

export type ReadingsExportInput = {
  clients: UtilityClient[];
  meters: UtilityMeter[];
  submissions: UtilitySubmission[];
  month: string;
  consumptionLimits?: ConsumptionLimits;
};

const INVALID_EXPORT_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export function sanitizeExportText(value: string): string {
  return value.replace(INVALID_EXPORT_CHARS, " ").replace(/ {2,}/g, " ").trim();
}

function csvField(value: string): string {
  if (/[;"\n\r]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

function csvDate(value: string): string {
  if (!value) {
    return "";
  }
  const display = isoToDisplayDate(value);
  return display === value && !/^\d{2}\.\d{2}\.\d{4}$/.test(display) ? "" : display;
}

function csvReading(value: number): string {
  const rounded = roundReading(value);
  if (!Number.isFinite(rounded)) {
    return "";
  }
  return rounded.toFixed(3).replace(/\.?0+$/, "");
}

function previousReadingForMeter(
  meter: UtilityMeter,
  submission: UtilitySubmission | undefined,
): number {
  return submission?.previousReadings?.[meter.id] ?? meter.baselineReading;
}

function readingHighlight(
  submitted: number,
  previous: number,
  limitM3: number,
): ReadingsExportHighlight {
  if (submitted < previous) {
    return "lower";
  }

  return isHighConsumption(calculateConsumption(previous, submitted), limitM3) ? "high" : null;
}

export function buildReadingsExportRows(input: ReadingsExportInput): ReadingsExportRow[] {
  const clientById = new Map(input.clients.map((client) => [client.id, client]));
  const submissionByClientId = new Map(
    input.submissions
      .filter((submission) => submission.month === input.month)
      .map((submission) => [submission.clientId, submission]),
  );

  return input.meters
    .flatMap((meter) => {
      const client = clientById.get(meter.clientId);
      if (!client) {
        return [];
      }

      const submission = submissionByClientId.get(client.id);
      const submitted = submission?.readings[meter.id];
      if (submitted === undefined) {
        return [];
      }

      const previous = previousReadingForMeter(meter, submission);
      return [
        {
          values: [
            client.clientNumber,
            client.name,
            meter.address || client.address,
            meter.typeCode,
            meter.number,
            csvDate(meter.validUntil || meter.verificationDate),
            csvReading(previous),
            csvReading(submitted),
            csvReading(submitted - previous),
            client.email,
            client.phone,
            client.phoneExtra,
            client.extraCode,
            csvDate(meter.readingRegisteredOn),
            csvDate(meter.readingPeriodEnd),
            meter.readingRecordNumber,
            readingSourceLabel(submission?.sources?.[meter.id]),
          ].map(sanitizeExportText),
          highlight: readingHighlight(
            submitted,
            previous,
            input.consumptionLimits
              ? consumptionLimitForClient(client.name, input.consumptionLimits)
              : 0,
          ),
        },
      ];
    })
    .sort((left, right) => {
      const code = left.values[0].localeCompare(right.values[0], "lv", { numeric: true });
      if (code !== 0) {
        return code;
      }
      const address = left.values[2].localeCompare(right.values[2], "lv");
      if (address !== 0) {
        return address;
      }
      const type = left.values[3].localeCompare(right.values[3], "lv");
      if (type !== 0) {
        return type;
      }
      return left.values[4].localeCompare(right.values[4], "lv", { numeric: true });
    });
}

export function buildReadingsCsv(input: ReadingsExportInput): string {
  const rows = buildReadingsExportRows(input);
  return [READINGS_CSV_HEADER.join(";"), ...rows.map((row) => row.values.map(csvField).join(";"))].join(
    "\r\n",
  );
}

export function downloadReadingsFile(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadReadingsCsv(filename: string, csv: string): void {
  downloadReadingsFile(filename, new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
}
