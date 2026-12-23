import { readFileSync } from "node:fs";
import path from "node:path";
import { formatMonthLabel } from "@/app/lib/utility/helpers";

export type ReadingsReportEmail = {
  subject: string;
  text: string;
  html: string;
  month: string;
  monthLabel: string;
  filename: string;
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function loadReportEmailDesign(): string {
  try {
    return readFileSync(path.join(process.cwd(), "email-report-design.html"), "utf8");
  } catch {
    throw new Error("Nav e-pasta dizaina faila email-report-design.html.");
  }
}

export function readingsReportFilename(month: string): string {
  return `radijumi-${month}.csv`;
}

export function renderReadingsReportEmail(month: string): ReadingsReportEmail {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error("Nederīgs mēnesis.");
  }

  const monthLabel = formatMonthLabel(month);
  const filename = readingsReportFilename(month);
  const subject = `Rādījumu atskaite — ${monthLabel}`;
  const text = [
    "Labdien!",
    "",
    `Pielikumā ir ${monthLabel} rādījumu CSV fails.`,
    `Fails: ${filename}`,
    "",
    "Šis e-pasts ir automātiski nosūtīts no rādījumu sistēmas.",
  ].join("\n");

  const html = loadReportEmailDesign()
    .replaceAll("{{SUBJECT}}", escapeHtml(subject))
    .replaceAll("{{MONTH_LABEL}}", escapeHtml(monthLabel))
    .replaceAll("{{FILENAME}}", escapeHtml(filename));

  if (html.includes("{{")) {
    throw new Error("email-report-design.html nav aizpildīts.");
  }

  return { subject, text, html, month, monthLabel, filename };
}
