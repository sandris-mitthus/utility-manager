export const READING_SOURCES = ["web", "email", "whatsapp", "phone"] as const;

export type ReadingSource = (typeof READING_SOURCES)[number];

export const READING_SOURCE_LABELS: Record<ReadingSource, string> = {
  web: "web",
  email: "epasts",
  whatsapp: "WhatsApp",
  phone: "Telefons",
};

export function isReadingSource(value: unknown): value is ReadingSource {
  return typeof value === "string" && (READING_SOURCES as readonly string[]).includes(value);
}

export function parseReadingSources(raw: unknown): Record<string, ReadingSource> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const sources: Record<string, ReadingSource> = {};
  for (const [meterId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isReadingSource(value)) {
      sources[meterId] = value;
    }
  }
  return sources;
}

export function readingSourceLabel(source: ReadingSource | undefined): string {
  return source ? READING_SOURCE_LABELS[source] : "";
}

export function submissionSourceSummary(
  sources: Record<string, ReadingSource> | undefined,
  meterIds: string[],
): string {
  const labels = [
    ...new Set(
      meterIds
        .map((meterId) => readingSourceLabel(sources?.[meterId]))
        .filter(Boolean),
    ),
  ];
  return labels.join(", ");
}
