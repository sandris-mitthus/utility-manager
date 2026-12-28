import type { ParsedEmailReading, ParsedMeterEmail } from "@/app/lib/utility/types";

/** Palielini, kad mainās parsēšanas loģika — vecie ieraksti tiks droši pārparsēti. */
export const EMAIL_PARSE_VERSION = 20;

/** Sistēmas paziņojumā atstarpe ir tūkstošu atdalītājs, jo skaitļus raksta formatReading. */
let notificationThousandsSpaces = false;

function isSubmissionNotificationSubject(subject: string): boolean {
  return /^Rādījumi iesniegti\b/i.test(subject.trim());
}

const QUOTE_START_PATTERNS = [
  /(?:^|\n)On\s[\s\S]{0,240}?wrote:\s*(?:\n|$)/i,
  /(?:^|\n)(?:svētdien|pirmdien|otrdien|trešdien|ceturtdien|piektdien|sestdien|svētd|pirmd|otrd|trešd|ceturtd|piektd|sestd)\.?[\s\S]{0,200}?rakstīja:\s*(?:\n|$)/i,
  /(?:^|\n)-{2,}\s*Original Message\s*-{2,}/i,
  /(?:^|\n|\s)-{2,}\s*Reply to message\s*-{2,}/i,
  /(?:^|\n)_{5,}\s*(?:\n|$)/,
  /(?:^|\n)From:\s.+\n(?:Sent|Date|To):/i,
  /(?:^|\n)No:\s.+\n(?:Nosūtīts|Datums|Kam):/i,
];

function findQuotedOriginalIndex(text: string): number {
  let earliest = -1;

  for (const pattern of QUOTE_START_PATTERNS) {
    const match = pattern.exec(text);
    if (!match || match.index === undefined) {
      continue;
    }

    const leading = match[0].match(/^\s*/)?.[0].length ?? 0;
    const index = match.index + leading;
    if (earliest === -1 || index < earliest) {
      earliest = index;
    }
  }

  return earliest;
}

/** Atbildei rāda tikai klienta tekstu, bez citētā oriģinālā e-pasta. */
export function stripQuotedEmailReply(raw: string): string {
  const text = (raw ?? "").replace(/\r/g, "");
  if (!text.trim()) {
    return "";
  }

  const quoteIndex = findQuotedOriginalIndex(text);
  const visible = quoteIndex >= 0 ? text.slice(0, quoteIndex) : text;

  return visible
    .split("\n")
    .filter((line) => !/^\s*>/.test(line))
    .join("\n")
    .trim();
}

function stripQuoteMarkers(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*>+\s?/, ""))
    .join("\n");
}

function removeExampleBlock(text: string): string {
  return text
    .replace(/(?:^|\n)\s*Piemērs\b[\s\S]*$/i, "\n")
    .replace(/\bPiemērs\b[\s\S]*$/i, " ");
}

function removePlaceholderTokens(text: string): string {
  return text.replace(/KLIENTA IEVADĪTAIS(?:\s+SKAITĪTĀJA)?\s+RĀDĪJUMS/gi, "");
}

function removeUrls(text: string): string {
  return text
    .replace(/<https?:\/\/[^>\s]+>/gi, " ")
    .replace(/https?:\/\/\S+/gi, " ");
}

function isCollectionReminderText(text: string): boolean {
  return (
    /ir laiks nodot skait[iī]t[aā]ju r[aā]d[iī]jumus/i.test(text) ||
    /l[uū]dzam nodot skait[iī]t[aā]ju r[aā]d[iī]jumus/i.test(text) ||
    /nokop[eē]jiet [sš][iī]s rindas/i.test(text)
  );
}

function prefixHasFilledReading(text: string): boolean {
  for (const rawLine of splitGluedReadingFields(text).split("\n")) {
    const line = rawLine.trim();
    const match = line.match(/^(.+?)\s*:\s*(.+)$/);
    if (!match) {
      continue;
    }

    const label = match[1].trim().toLowerCase();
    if (
      /^klienta\s*(?:nr\.?|numurs|kods|adrese)\b/.test(label) ||
      /^m[eē]nes/.test(label) ||
      /\bplkst\b/.test(label) ||
      /\b(?:am|pm)\b/.test(match[2].trim().toLowerCase())
    ) {
      continue;
    }

    if (parseNumericToken(match[2].trim()) !== null) {
      return true;
    }
  }

  return false;
}

function removeQuoteHeaderLines(text: string): string {
  return text
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !(
        /^On\s.+\swrote:\s*$/i.test(trimmed) ||
        /(?:rakstīja|rakstija):\s*$/i.test(trimmed) ||
        /^(?:From|Sent|Date|To|Subject|No|Nosūtīts|Datums|Kam):/i.test(trimmed)
      );
    })
    .join("\n");
}

/**
 * Vienas rindas atbilde ir parasts gadījums: HTML vēstule un daļa klientu
 * saliek visus laukus vienā rindā. Sadala pirms etiķetēm un skaitītāja numura.
 */
function splitGluedReadingFields(text: string): string {
  return text
    .replace(
      /\s+(?=(?:klienta\s+(?:numurs|adrese|nr\.?)|adrese\s*:|m[eē]nesis\b|aukst(?:ais|a)?\s*[uū]dens|karst(?:ais|a)?\s*[uū]dens|silt(?:ais|a)?\s*[uū]dens|kanaliz[aā]cij))/gi,
      "\n",
    )
    .replace(
      /\s+(?=(?:\d{5,}|\d+-\d{3,}|(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{6,})\s*:)/g,
      "\n",
    );
}

/** Parsēšanai noņem piemēru, vietturus un saites. Ja atbildē nav rādījuma, paliek citētās aizpildītās rindas. */
function prepareEmailBodyForParse(raw: string): string {
  const text = stripQuoteMarkers((raw ?? "").replace(/\r/g, ""));
  const quoteIndex = findQuotedOriginalIndex(text);
  const prefix = quoteIndex >= 0 ? text.slice(0, quoteIndex) : text;
  const quoted = quoteIndex >= 0 ? text.slice(quoteIndex) : "";
  const source =
    quoteIndex >= 0 && (prefixHasFilledReading(prefix) || isCollectionReminderText(quoted) || isCollectionReminderText(text))
      ? prefix
      : text;

  return splitGluedReadingFields(
    removeUrls(
      removeQuoteHeaderLines(removePlaceholderTokens(removeExampleBlock(source))),
    ),
  ).trim();
}

function stripCubicMeterUnits(text: string): string {
  return text.replace(/\s*m3\b/gi, "").replace(/\s*m³/gi, "");
}

function isHexAdjacentRange(text: string, index: number, length: number): boolean {
  const before = index > 0 ? text[index - 1] : "";
  const after = text[index + length] ?? "";
  return /[A-Fa-f]/.test(before) || /[A-Fa-f]/.test(after);
}

const CLIENT_NUMBER_PATTERNS = [
  /(\d{2,6})\s*\(\s*klienta\s*nr\.?\s*\)/gi,
  /klienta\s*(?:nr\.?|numurs|kods)\s*:?\s*(\d{2,8}[A-Za-z0-9-]*)/gi,
  /klienta\s*nr\.?\s+(\d{2,6})\b/gi,
  /\bkl\.?\s*nr\.?\s*\.?(\d{2,6})\b/gi,
  /\bklients?\s+(\d{2,6})\b/gi,
];

/** Skaitļi ar vadošajiem nullēm (00289,482), tūkstošiem (802,375) un atstarpi kā komatu (685 583). */
const READING_NUMBER_CORE =
  "\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d+)?|\\d+\\s+\\d+|\\d+(?:[.,]\\d+)?";
const READING_CAPTURE = `(${READING_NUMBER_CORE})`;
/** Diapazonā atstarpe nav tūkstošu atdalītājs, citādi `8966 0-0` norij `0-0`. */
const READING_RANGE_NUMBER_CORE = "\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?";
const READING_RANGE_NUMBER = `(?:${READING_RANGE_NUMBER_CORE})`;
const READING_RANGE_CAPTURE = `(${READING_RANGE_NUMBER_CORE})`;

const READING_LABEL_ALIASES: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /aukst(?:ais|a)?(?:\s*ud(?:ens)?)?/i, label: "Aukstais ūdens" },
  { pattern: /karst(?:ais|a)?(?:\s*ud(?:ens)?)?/i, label: "Karstais ūdens" },
  { pattern: /silt(?:ais|a)?/i, label: "Siltais ūdens" },
  { pattern: /kanalizacij/i, label: "Kanalizācija" },
  { pattern: /laistisanas|laistīšanas/i, label: "Laišanas ūdens" },
  { pattern: /ievadskaitit|ievadskaitīt/i, label: "Ievadskaitītājs" },
];

function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parseExactNumericToken(raw: string): number | null {
  const withoutUnit = raw
    .trim()
    .replace(/\s*m3\b/gi, "")
    .trim();
  if (!withoutUnit) {
    return null;
  }

  // Klienta e-pastā atstarpe ir decimālatdalītājs: 685 583 -> 685,583.
  // Sistēmas paziņojumā atstarpe ir tūkstošu atdalītājs: 42 769 -> 42769.
  const spacedDecimal = withoutUnit.match(/^(\d+)\s+(\d+)$/);
  const cleaned = /[.,]/.test(withoutUnit)
    ? withoutUnit.replace(/\s/g, "")
    : spacedDecimal && !notificationThousandsSpaces
      ? `${spacedDecimal[1]}.${spacedDecimal[2]}`
      : withoutUnit.replace(/\s/g, "");
  if (!cleaned) {
    return null;
  }

  const commaCount = (cleaned.match(/,/g) ?? []).length;
  const dotCount = (cleaned.match(/\./g) ?? []).length;

  let normalized = cleaned;
  if (commaCount > 0 && dotCount > 0) {
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (commaCount === 1 && dotCount === 0) {
    // Latviešu rādījumos komats ir decimālatdalītājs, arī pie 3 zīmēm: 1226,042.
    normalized = cleaned.replace(",", ".");
  } else if (commaCount > 1) {
    normalized = cleaned.replace(/,/g, "");
  }

  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function parseNumericToken(raw: string): number | null {
  const exact = parseExactNumericToken(raw);
  if (exact !== null) {
    return exact;
  }

  const leading = raw.trim().match(new RegExp(`^(${READING_NUMBER_CORE})\\s+\\S`));
  if (!leading?.[1]) {
    return null;
  }

  return parseExactNumericToken(leading[1]);
}

function canonicalReadingLabel(rawLabel: string): string {
  const normalized = normalizeForMatch(rawLabel);
  for (const alias of READING_LABEL_ALIASES) {
    if (alias.pattern.test(normalized)) {
      return alias.label;
    }
  }
  return rawLabel.replace(/\s+/g, " ").trim();
}

function readingKey(reading: ParsedEmailReading): string {
  return [
    reading.meterNumber ?? "",
    reading.label ?? "",
    reading.previousValue ?? "",
    reading.currentValue,
  ].join("|");
}

function dedupeReadings(readings: ParsedEmailReading[]): ParsedEmailReading[] {
  const seen = new Set<string>();
  const result: ParsedEmailReading[] = [];

  const sorted = [...readings].sort((left, right) => {
    const leftScore =
      (left.meterNumber ? 4 : 0) + (left.label ? 2 : 0) + (left.previousValue !== undefined ? 1 : 0);
    const rightScore =
      (right.meterNumber ? 4 : 0) + (right.label ? 2 : 0) + (right.previousValue !== undefined ? 1 : 0);
    return rightScore - leftScore;
  });

  for (const reading of sorted) {
    const key = readingKey(reading);
    if (seen.has(key)) {
      continue;
    }

    const hasWeakerDuplicate = result.some(
      (existing) =>
        existing.currentValue === reading.currentValue &&
        existing.previousValue !== undefined &&
        reading.previousValue === undefined &&
        !reading.label &&
        !reading.meterNumber,
    );
    if (hasWeakerDuplicate) {
      continue;
    }

    const weakerIndex = result.findIndex(
      (existing) =>
        existing.currentValue === reading.currentValue &&
        existing.previousValue === undefined &&
        reading.previousValue !== undefined &&
        !existing.label &&
        !existing.meterNumber,
    );
    if (weakerIndex >= 0) {
      seen.delete(readingKey(result[weakerIndex]!));
      result.splice(weakerIndex, 1);
    }

    const hasLabeledDuplicate = result.some(
      (existing) =>
        existing.currentValue === reading.currentValue &&
        (existing.label || existing.meterNumber) &&
        !reading.label &&
        !reading.meterNumber,
    );
    if (hasLabeledDuplicate) {
      continue;
    }

    seen.add(key);
    result.push(reading);
  }

  return result;
}

function extractClientNumber(text: string): string | undefined {
  const normalized = normalizeForMatch(text);

  for (const pattern of CLIENT_NUMBER_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(normalized);
    if (match?.[1]) {
      return match[1];
    }
  }

  return undefined;
}

function extractColonStructuredData(text: string): {
  clientNumber?: string;
  readings: ParsedEmailReading[];
} {
  const readings: ParsedEmailReading[] = [];
  let clientNumber: string | undefined;

  for (const rawLine of splitGluedReadingFields(text).split(/\n/)) {
    const line = rawLine.trim();
    if (!line.includes(":")) {
      continue;
    }

    const match = line.match(/^(.+?)\s*:\s*(.+)$/);
    if (!match) {
      continue;
    }

    const rawLabel = match[1].trim();
    const rawValue = match[2].trim();
    const normalizedLabel = normalizeForMatch(rawLabel);

    if (
      /^(?:on|from|sent|date|to|subject)\b/.test(normalizedLabel) ||
      /\b(?:am|pm)\b/.test(rawValue.toLowerCase()) ||
      /\bplkst\b/.test(normalizedLabel)
    ) {
      continue;
    }

    if (/^klienta\s*(?:nr\.?|numurs|kods)\b/.test(normalizedLabel)) {
      const code = rawValue.match(/(\d{2,8}[A-Za-z0-9-]*)/);
      if (code?.[1]) {
        clientNumber = code[1];
      }
      continue;
    }

    if (/^(?:klienta\s*)?adrese\b/.test(normalizedLabel)) {
      continue;
    }

    if (/^menes/.test(normalizedLabel)) {
      continue;
    }

    if (/^(?:talr|talrun|tel|phone|mob|mobile|fax|fakss|e-?pasts|email|www)\b/.test(normalizedLabel)) {
      continue;
    }

    const identity = rawLabel.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    const labelSource = identity?.[1]?.trim() || rawLabel;
    const meterNumberFromParens = identity?.[2]
      ?.split(/\s+-\s+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .at(-1);
    const meterNumber =
      meterNumberFromParens ||
      (/^[A-Za-z0-9-]{3,}$/.test(rawLabel) && /\d/.test(rawLabel) ? rawLabel : undefined);

    const rangeMatch = rawValue.match(
      new RegExp(`^${READING_RANGE_CAPTURE}\\s*[-–]\\s*${READING_RANGE_CAPTURE}$`),
    );
    if (rangeMatch) {
      const previousValue = parseNumericToken(rangeMatch[1]);
      const currentValue = parseNumericToken(rangeMatch[2]);
      if (currentValue !== null) {
        readings.push({
          label: canonicalReadingLabel(labelSource),
          meterNumber,
          previousValue: previousValue ?? undefined,
          currentValue,
        });
      }
      continue;
    }

    const value = parseNumericToken(rawValue);
    if (value === null) {
      continue;
    }

    readings.push({
      label: canonicalReadingLabel(labelSource),
      meterNumber,
      currentValue: value,
    });
  }

  return { clientNumber, readings };
}

function extractAddressHint(subject: string, body: string): string | undefined {
  const combined = `${subject}\n${body}`;
  const labeled = combined.match(/(?:^|\n)\s*(?:klienta\s*)?adrese\s*:\s*(.+)$/im);
  if (labeled?.[1]?.trim()) {
    return labeled[1].trim().replace(/\s+/g, " ");
  }

  const patterns = [
    /"([^"]{4,80})"/,
    /([A-Za-zĀ-ž][A-Za-zĀ-ž0-9\s.,\-/"']{3,60}(?:iela|ielas)\s*\d+[A-Za-z0-9\-/]*)/i,
    /([A-Za-zĀ-ž][A-Za-zĀ-ž0-9\-]{2,30}-\d+[A-Za-z0-9\-/]*,\s*[^,\n]{3,50})/,
    /([A-Za-zĀ-ž][A-Za-zĀ-ž0-9\s.,\-/"']{4,80}(?:pagasts|novads)[A-Za-zĀ-ž0-9\s.,\-/"']{0,40})/i,
    /([A-Za-zĀ-ž][A-Za-zĀ-ž0-9\s.,\-/"']{3,50}(?:iela|ielas)\s*\d+[^-\n]{0,30}),\s*([A-Za-zĀ-ž][A-Za-zĀ-ž\s-]{2,30})/i,
  ];

  for (const pattern of patterns) {
    const match = combined.match(pattern);
    if (match?.[1]) {
      const hint = match[2] ? `${match[1].trim()}, ${match[2].trim()}` : match[1].trim();
      return hint.replace(/\s+/g, " ");
    }
  }

  return undefined;
}

function extractMeterTableReadings(text: string): ParsedEmailReading[] {
  const readings: ParsedEmailReading[] = [];
  const tableNumber = String.raw`\d+(?:[.,]\d+)?`;
  const rowPattern = new RegExp(
    String.raw`(?:(maja\d+|virtuve|vanna|san\.?\s*bl\.?|saimniecibas[^\d]{0,30})\s+)?\b(8[A-Z]{2}\d{8,14})\b[^\d]{0,20}(${tableNumber})(?:\s+|\s*[-–]\s+)(${tableNumber})`,
    "gi",
  );
  text = stripCubicMeterUnits(text);

  let match: RegExpExecArray | null;
  while ((match = rowPattern.exec(text)) !== null) {
    const location = match[1]?.trim();
    const previousValue = parseNumericToken(match[3]);
    const currentValue = parseNumericToken(match[4]);
    if (currentValue === null) {
      continue;
    }

    readings.push({
      meterNumber: match[2].toUpperCase(),
      label: location ? canonicalReadingLabel(location) : undefined,
      previousValue: previousValue ?? undefined,
      currentValue,
    });
  }

  return readings;
}

function extractM3LocationReadings(text: string): ParsedEmailReading[] {
  const readings: ParsedEmailReading[] = [];
  const normalized = normalizeForMatch(text);
  const pattern =
    /(aukstais|karstais|siltais)\s+udens\s+(virtuve|vanna|san\.?\s*bl\.?)\s+(\d{1,5}(?:[.,]\d+)?)\s*m3/gi;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalized)) !== null) {
    const value = parseNumericToken(match[3]);
    if (value === null) {
      continue;
    }

    readings.push({
      label: `${canonicalReadingLabel(match[1])} ${match[2]}`,
      currentValue: value,
    });
  }

  return readings;
}

function extractSemicolonLabeledReadings(text: string): ParsedEmailReading[] {
  if (!text.includes(";")) {
    return [];
  }

  const readings: ParsedEmailReading[] = [];
  const segments = text.split(/[;]/);
  const numberPattern = new RegExp(
    `(aukst\\.?\\s*ud\\.?|karstais|siltais|kanalizacij\\w*)[^0-9]{0,20}[-–]?\\s*${READING_CAPTURE}`,
    "i",
  );

  for (const segment of segments) {
    const match = segment.match(numberPattern);
    if (!match) {
      continue;
    }

    const value = parseNumericToken(match[2]);
    if (value === null) {
      continue;
    }

    readings.push({
      label: canonicalReadingLabel(match[1]),
      currentValue: value,
    });
  }

  return readings;
}

function extractLabeledDashReadings(text: string): ParsedEmailReading[] {
  const readings: ParsedEmailReading[] = [];
  const normalized = normalizeForMatch(text);
  const pattern = new RegExp(
    `(aukstais|karstais|siltais|kanalizacij\\w*)[^0-9]{0,10}[-–]\\s*${READING_CAPTURE}`,
    "gi",
  );

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalized)) !== null) {
    const value = parseNumericToken(match[2]);
    if (value === null) {
      continue;
    }

    readings.push({
      label: canonicalReadingLabel(match[1]),
      currentValue: value,
    });
  }

  return readings;
}

function isYearMonthToken(raw: string, previousValue: number, currentValue: number): boolean {
  const compact = raw.replace(/\s/g, "");
  if (!/^\d{4}[-–]\d{1,2}$/.test(compact)) {
    return false;
  }

  return (
    previousValue >= 1990 &&
    previousValue <= 2100 &&
    currentValue >= 1 &&
    currentValue <= 12
  );
}

function isLikelyMeterRange(raw: string, previousValue: number, currentValue: number): boolean {
  if (isYearMonthToken(raw, previousValue, currentValue)) {
    return false;
  }

  if (/[.,]/.test(raw)) {
    return true;
  }

  if (!Number.isInteger(previousValue) || !Number.isInteger(currentValue)) {
    return true;
  }

  if (previousValue >= 10 && currentValue >= 10) {
    return true;
  }

  // Jauns vai tukšs skaitītājs var sākties ar 0: 0-0, 0-5.
  if ((previousValue === 0 || currentValue === 0) && currentValue >= previousValue) {
    return true;
  }

  return false;
}

function getLineAtMatchIndex(text: string, matchIndex: number, matchLength: number): string {
  const lineStart = text.lastIndexOf("\n", matchIndex - 1) + 1;
  const lineEnd = text.indexOf("\n", matchIndex + matchLength);
  return text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
}

function isClientEqualsSplitLine(line: string): boolean {
  if (/klienta\s*nr/i.test(line)) {
    return false;
  }

  return new RegExp(`^\\s*\\d{2,6}\\s*=\\s*${READING_RANGE_NUMBER}\\s*[-–]\\s*${READING_RANGE_NUMBER}\\s*$`).test(
    line.trim(),
  );
}

function extractClientEqualsSplitReadings(text: string): {
  clientNumber?: string;
  readings: ParsedEmailReading[];
} {
  const readings: ParsedEmailReading[] = [];
  let clientNumber: string | undefined;

  const pattern = new RegExp(
    `(?:^|\\n)\\s*(\\d{2,6})\\s*=\\s*${READING_RANGE_CAPTURE}\\s*[-–]\\s*${READING_RANGE_CAPTURE}`,
    "gi",
  );

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const line = getLineAtMatchIndex(text, match.index, match[0].length);
    if (!isClientEqualsSplitLine(line)) {
      continue;
    }

    const firstValue = parseNumericToken(match[2]);
    const secondValue = parseNumericToken(match[3]);
    if (firstValue === null || secondValue === null) {
      continue;
    }

    clientNumber = match[1];
    readings.push({ currentValue: firstValue });
    readings.push({ currentValue: secondValue });
  }

  return { clientNumber, readings };
}

function isInsideClientEqualsSplit(text: string, matchIndex: number, matchLength: number): boolean {
  return isClientEqualsSplitLine(getLineAtMatchIndex(text, matchIndex, matchLength));
}

function extractEqualsRangeReadings(text: string): ParsedEmailReading[] {
  const readings: ParsedEmailReading[] = [];
  const rangePattern = new RegExp(`=\\s*${READING_RANGE_CAPTURE}\\s*[-–]\\s*${READING_RANGE_CAPTURE}`, "g");

  let match: RegExpExecArray | null;
  while ((match = rangePattern.exec(text)) !== null) {
    if (isInsideClientEqualsSplit(text, match.index, match[0].length)) {
      continue;
    }

    if (isHexAdjacentRange(text, match.index, match[0].length)) {
      continue;
    }

    const previousValue = parseNumericToken(match[1]);
    const currentValue = parseNumericToken(match[2]);
    if (currentValue !== null && previousValue !== null) {
      const raw = match[0];
      if (isLikelyMeterRange(raw, previousValue, currentValue)) {
        readings.push({
          previousValue,
          currentValue,
        });
      }
    }
  }

  return readings;
}

function extractInlineRangeReadings(text: string): ParsedEmailReading[] {
  const readings: ParsedEmailReading[] = [];
  const pattern = new RegExp(`${READING_RANGE_CAPTURE}\\s*[-–]\\s*${READING_RANGE_CAPTURE}`, "g");

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (isInsideClientEqualsSplit(text, match.index, match[0].length)) {
      continue;
    }

    if (isHexAdjacentRange(text, match.index, match[0].length)) {
      continue;
    }

    const line = getLineAtMatchIndex(text, match.index, match[0].length);
    if (/mēnesis|menesis|adrese/i.test(line)) {
      continue;
    }

    const afterMatch = text.slice(match.index + match[0].length, match.index + match[0].length + 8);
    if (/^\s*:/.test(afterMatch) || /^[-–]\d{1,2}\b/.test(afterMatch)) {
      continue;
    }

    const previousValue = parseNumericToken(match[1]);
    const currentValue = parseNumericToken(match[2]);
    if (currentValue === null || previousValue === null) {
      continue;
    }

    if (!isLikelyMeterRange(match[0], previousValue, currentValue)) {
      continue;
    }

    readings.push({
      previousValue,
      currentValue,
    });
  }

  return readings;
}

function extractRadijumsReading(text: string): ParsedEmailReading[] {
  const match = text.match(new RegExp(`radijum\\w*\\s*[-:]\\s*${READING_CAPTURE}`, "i"));
  if (!match?.[1]) {
    return [];
  }

  const value = parseNumericToken(match[1]);
  return value === null ? [] : [{ currentValue: value }];
}

function extractAddressDashReading(text: string): ParsedEmailReading[] {
  const match = text.match(
    new RegExp(
      `([A-Za-zĀ-ž][A-Za-zĀ-ž0-9\\s.,\\-/"']{4,70})\\s*[-–]\\s*${READING_CAPTURE}\\s*$`,
    ),
  );
  if (!match?.[2] || match.index === undefined) {
    return [];
  }

  const line = getLineAtMatchIndex(text, match.index, match[0].length);
  if (/adrese/i.test(line) || /adrese/i.test(match[0])) {
    return [];
  }

  const value = parseNumericToken(match[2]);
  return value === null ? [] : [{ currentValue: value }];
}

function resolveConfidence(
  clientNumber: string | undefined,
  readings: ParsedEmailReading[],
): ParsedMeterEmail["confidence"] {
  if (clientNumber && readings.some((item) => item.meterNumber)) {
    return "high";
  }

  if (clientNumber && readings.length > 0) {
    return "medium";
  }

  if (readings.length > 0) {
    return "low";
  }

  return "low";
}

function resolveParseStatus(
  readings: ParsedEmailReading[],
  clientNumber: string | undefined,
  addressHint: string | undefined,
): "parsed" | "partial" | "failed" {
  if (readings.length === 0) {
    return "failed";
  }

  if (clientNumber || addressHint) {
    return "parsed";
  }

  return "partial";
}

export function parseMeterEmail(subject: string, body: string): ParsedMeterEmail {
  const previousThousandsMode = notificationThousandsSpaces;
  notificationThousandsSpaces = isSubmissionNotificationSubject(subject ?? "");

  try {
    return parseMeterEmailWithCurrentNumberMode(subject, body);
  } finally {
    notificationThousandsSpaces = previousThousandsMode;
  }
}

function parseMeterEmailWithCurrentNumberMode(subject: string, body: string): ParsedMeterEmail {
  const warnings: string[] = [];
  const subjectText = subject ?? "";
  const bodyText = prepareEmailBodyForParse(body ?? "");
  const combined = `${subjectText}\n${bodyText}`.replace(/\r/g, "");

  const colonData = extractColonStructuredData(combined);
  const splitData = extractClientEqualsSplitReadings(combined);
  const clientNumber =
    colonData.clientNumber ?? splitData.clientNumber ?? extractClientNumber(combined);
  const addressHint = extractAddressHint(subjectText, bodyText);

  if (!clientNumber && !addressHint) {
    warnings.push("Nav atrasts klienta numurs vai adrese.");
  }

  const readings = dedupeReadings([
    ...splitData.readings,
    ...colonData.readings,
    ...extractMeterTableReadings(combined),
    ...extractM3LocationReadings(combined),
    ...extractSemicolonLabeledReadings(combined),
    ...extractLabeledDashReadings(combined),
    ...extractEqualsRangeReadings(combined),
    ...extractRadijumsReading(combined),
    ...extractAddressDashReading(combined),
    ...extractInlineRangeReadings(combined),
  ]);

  if (readings.length === 0) {
    warnings.push("Nav atrasts neviens rādījums.");
  }

  if (subjectText.trim() && !bodyText.trim()) {
    warnings.push("Teksts tikai e-pasta tēmā — pārbaudiet tēmu manuāli.");
  }

  return {
    clientNumber,
    addressHint,
    readings,
    warnings,
    confidence: resolveConfidence(clientNumber, readings),
    parseVersion: EMAIL_PARSE_VERSION,
  };
}

export function getParseStatusFromParsed(parsed: ParsedMeterEmail): "parsed" | "partial" | "failed" {
  return resolveParseStatus(parsed.readings, parsed.clientNumber, parsed.addressHint);
}

export function parseNumericTokenForTests(raw: string): number | null {
  return parseNumericToken(raw);
}
