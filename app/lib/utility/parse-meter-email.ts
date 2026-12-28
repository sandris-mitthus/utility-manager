import type { ParsedEmailReading, ParsedMeterEmail } from "@/app/lib/utility/types";

/** Palielini, kad mainās parsēšanas loģika — vecie ieraksti tiks droši pārparsēti. */
export const EMAIL_PARSE_VERSION = 24;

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

/** Mūsu vēstule par lielu patēriņu vai mazāku rādījumu (consumption-alert-design.ts). Tajā jau ir rādījumi, ko klients nav iesniedzis no jauna. */
const CONSUMPTION_ALERT_PATTERN =
  /Esam\s+saņēmuši\s+Jūsu\s+rādījumus\s+par\s+periodu[\s\S]{0,250}?tāpēc\s+lūdzam\s+pārbaudīt/i;

function prefixHasFilledReading(text: string): boolean {
  return extractColonStructuredData(text).readings.length > 0;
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
    .replace(/\s+(?=(?:apkur|siltumen|laist|ievadskait)[\p{L}]*(?:\s+[uū]dens)?\s*\()/giu, "\n")
    .replace(
      /\s+(?=(?:\d{5,}|\d+-\d{3,}|(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{6,})\s*:)/g,
      "\n",
    );
}

/** Parsēšanai noņem piemēru, vietturus un saites. Ja atbildē nav rādījuma, paliek citētās aizpildītās rindas. */
function prepareEmailBodyForParse(raw: string): string {
  const unquoted = stripQuoteMarkers((raw ?? "").replace(/\r/g, "")).normalize("NFC");
  const alertIndex = unquoted.search(CONSUMPTION_ALERT_PATTERN);
  const alertQuoteIndex = alertIndex >= 0 ? findQuotedOriginalIndex(unquoted) : -1;
  const text =
    alertIndex >= 0
      ? unquoted.slice(0, alertQuoteIndex >= 0 ? Math.min(alertQuoteIndex, alertIndex) : alertIndex)
      : unquoted;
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

/** Skaitītāja rādījums nav garāks par 7 cipariem; garāki skaitļi ir tālruņi, konti un kodi. */
const MAX_READING_VALUE = 10_000_000;

const READING_LABEL_PATTERN =
  /\b(?:aukst|karst|silt(?:ais|a|umener\w*)?\b|kanaliz|laist|ievad|apkur|udens|virtuv|vann|san\.?\s*(?:bl|mezg)|darz|skaitit|radij)/;

function looksLikePhoneNumber(raw: string): boolean {
  const value = raw.trim();
  if (/^\(?\+/.test(value) || /^00[1-9]\d{1,2}[ \u00a0-]\d/.test(value)) {
    return true;
  }

  // Aiz tālruņa tajā pašā rindā var būt e-pasta adrese, tāpēc komatu meklē tikai pie paša skaitļa.
  const groups = value.match(/^\d+(?:[ \u00a0-]\d+){2,}/)?.[0];
  return Boolean(
    groups &&
      !/^[.,]\d/.test(value.slice(groups.length)) &&
      groups.replace(/\D/g, "").length >= 8,
  );
}

/** Kontakta lauks pirms kola, arī tad, ja viss e-pasts ir vienā rindā: "... Ar cieņu, Vārds Mob.". */
const CONTACT_LABEL_PATTERN =
  /(?:^|[\s,;|/-])(?:mob|mobil\w*|tel|telef\w*|talr|talrun\w*|phone|mobile|fax|faks\w*|e-?pasts?|e-?mail|konts|konta\s+(?:nr|numurs)|reg\.?\s*nr|personas\s+kods)\.?$/;

/** Teksts aiz sveiciena ir paraksts. Vārds "rādījumus" pirms tā nav skaitītāja nosaukums. */
function labelAfterSignature(label: string): string {
  return label.split(/\bar cie[nņ]u\b|\b(?:best|kind) regards\b|-{5,}/i).at(-1)!.trim();
}

/** Skaitītāja numurs kā vienīgais vārds pirms kola: 045005902, 20-193676, 2673/1, 03.113453. */
function isBareMeterNumber(label: string): boolean {
  return label.length >= 3 && /\d/.test(label) && /^[\p{L}\d./_-]+$/u.test(label);
}

/** (AU01 - 1171861), (AU01-1171861) un (1171861) ir viens un tas pats skaitītājs. */
function meterNumberFromIdentity(identity: string): string | undefined {
  const withoutCode = identity.trim().replace(/^[A-Z]{1,3}\d{2,4}[A-Z]?\s*[-–—]\s*(?=\S)/i, "");
  return withoutCode.split(/\s+[-–—]\s+/).at(-1)?.trim() || undefined;
}

/**
 * Rindu "etiķete: skaitlis" uzskata par rādījumu tikai tad, ja etiķete ir ūdens veids,
 * skaitītāja numurs vai skaitītājs iekavās. Paraksta rindas (M:, Mob.:, Konts:) neder.
 */
function resolveReadingLabel(rawLabel: string): { label: string; meterNumber?: string } | null {
  const identity = rawLabel.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const labelSource = identity?.[1]?.trim() || rawLabel;
  const normalized = normalizeForMatch(labelSource);
  if (CONTACT_LABEL_PATTERN.test(normalized)) {
    return null;
  }

  const knownLabel = READING_LABEL_PATTERN.test(normalizeForMatch(labelAfterSignature(labelSource)));
  const label = canonicalReadingLabel(labelSource);

  if (identity?.[2]) {
    const meterNumber = meterNumberFromIdentity(identity[2]);
    if (meterNumber && /\d/.test(meterNumber)) {
      return { label, meterNumber };
    }
    return knownLabel || notificationThousandsSpaces ? { label, meterNumber } : null;
  }

  if (isBareMeterNumber(rawLabel)) {
    return { label, meterNumber: rawLabel };
  }

  // "Skaitītāja numurs: 1171861" nosauc skaitītāju, nevis rādījumu.
  if (/skaitit\w*\s*(?:nr\.?|numur\w*)$/.test(normalized)) {
    return null;
  }

  const numbered = rawLabel.match(/(?:nr\.?|numurs)\s*([\p{L}\d./_-]*\d[\p{L}\d./_-]*)$/iu);
  if (knownLabel && numbered?.[1] && isBareMeterNumber(numbered[1])) {
    return { label, meterNumber: numbered[1] };
  }

  // Sistēmas paziņojumā pirms kola vienmēr ir skaitītājs, arī "Apk.Klostera 6".
  if (notificationThousandsSpaces) {
    return { label, meterNumber: rawLabel };
  }

  return knownLabel ? { label } : null;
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

    const resolved = resolveReadingLabel(rawLabel);
    if (!resolved || looksLikePhoneNumber(rawValue)) {
      continue;
    }

    const rangeMatch = rawValue.match(
      new RegExp(`^${READING_RANGE_CAPTURE}\\s*[-–]\\s*${READING_RANGE_CAPTURE}$`),
    );
    if (rangeMatch) {
      const previousValue = parseNumericToken(rangeMatch[1]);
      const currentValue = parseNumericToken(rangeMatch[2]);
      if (currentValue !== null) {
        readings.push({
          ...resolved,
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
      ...resolved,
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
    `\\b(aukstais|karstais|siltais|kanalizacij\\w*|virtuve|vanna|apkure)[^0-9]{0,10}[-–]\\s*${READING_CAPTURE}`,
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

/** Tālruņi, datumi un darba laiki brīvā tekstā izskatās pēc diapazona "no-līdz". */
function removeContactDetails(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/\S+@\S+\.\S+|darba\s+laik|^\s*(?:t[aā]lr|tel|mob|m|t|fax|fakss)\s*[.:]/i.test(line))
    .join("\n")
    .replace(/(?:\+|\b00)[1-9]\d{1,2}[ \u00a0-][\d \u00a0-]{6,}\d/g, " ")
    .replace(/\b[26]\d[ \u00a0-]\d{3}[ \u00a0-]\d{3}\b/g, " ")
    .replace(/\b\d{4}[ \u00a0-]\d{2}[ \u00a0-]\d{2}\b/g, " ")
    .replace(/\b\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}\b/g, " ");
}

type QuotedTemplate = {
  clientNumber: string;
  rows: Array<{ label: string; meterNumber: string; currentValue: number | null }>;
};

/**
 * Atgādinājuma veidne citātā. Mēs to vienmēr sūtām ar vietturiem, tāpēc skaitlis
 * pie skaitītāja nozīmē, ka klients rādījumu ierakstījis tieši citātā.
 */
function extractQuotedTemplate(body: string): QuotedTemplate | null {
  const text = stripQuoteMarkers((body ?? "").replace(/\r/g, ""));
  const quoteIndex = findQuotedOriginalIndex(text);
  const quoted = quoteIndex >= 0 ? text.slice(quoteIndex) : "";
  if (!isCollectionReminderText(quoted)) {
    return null;
  }

  const flat = removeUrls(quoted)
    .replace(/\s+/g, " ")
    .replace(/KLIENTA IEVADĪTAIS(?: SKAITĪTĀJA)? RĀDĪJUMS/gi, " ");
  const start = flat.search(/Klienta numurs\s*:/i);
  if (start < 0) {
    return null;
  }

  const template = flat.slice(start).split(/Nokop[eē]jiet\b|Piem[eē]rs\b/i)[0]!;
  const clientNumber = template.match(/^Klienta numurs\s*:\s*(\d[\dA-Za-z-]*)/i)?.[1];
  if (!clientNumber) {
    return null;
  }

  const rows: QuotedTemplate["rows"] = [];
  const rowPattern = new RegExp(
    `(\\p{L}[\\p{L} ]{2,40})\\(([^()]{3,60})\\)\\s*:\\s*${READING_CAPTURE}?`,
    "gu",
  );
  for (const match of template.matchAll(rowPattern)) {
    const meterNumber = meterNumberFromIdentity(match[2]!);
    if (meterNumber) {
      rows.push({
        label: canonicalReadingLabel(match[1]!),
        meterNumber,
        currentValue: match[3] ? parseNumericToken(match[3]) : null,
      });
    }
  }

  return { clientNumber, rows };
}

function filledTemplateReadings(template: QuotedTemplate | null): ParsedEmailReading[] {
  return (template?.rows ?? []).flatMap(({ currentValue, ...meter }) =>
    currentValue === null ? [] : [{ ...meter, currentValue }],
  );
}

/** Rādījumi, ko klients ierakstījis citētajā veidnē. Skatā citāts ir paslēpts, tāpēc tos rāda atsevišķi. */
export function getQuotedTemplateReadings(body: string): ParsedEmailReading[] {
  return filledTemplateReadings(extractQuotedTemplate(body));
}

/** Atbilde ir tikai skaitlis ("00475 kub."), un veidnē ir viens skaitītājs. Citādi neminam. */
function extractBareReplyReading(reply: string, template: QuotedTemplate): ParsedEmailReading | null {
  const [meter] = template.rows;
  const text = removeContactDetails(reply)
    .split(/\s+/)
    .filter((word) => {
      const code = word.replace(/[.,;:]+$/, "").toUpperCase();
      return code !== template.clientNumber.toUpperCase() && code !== meter?.meterNumber.toUpperCase();
    })
    .join(" ")
    .trim();
  if (template.rows.length !== 1 || !meter || text.length > 200 || text.includes("?")) {
    return null;
  }

  const numbers = [...text.matchAll(new RegExp(READING_NUMBER_CORE, "g"))];
  const [only] = numbers;
  if (numbers.length !== 1 || !only) {
    return null;
  }

  const before = normalizeForMatch(text.slice(0, only.index));
  const after = normalizeForMatch(text.slice(only.index + only[0].length));
  const isDateOrOrdinal =
    /^\.?\s*(?:janv|febr|mart|apr|mai|jun|jul|aug|sept|okt|nov|dec|gad|dien|stund|min|iela|eur|€|%)/.test(after) ||
    (/^\d{1,2}$/.test(only[0]) && /^\.\s*[a-z]/.test(after));
  const hasUnit = /^\s*(?:kub|m3|m³|skr)/.test(after);
  const isNamed = /(?:radij\w*|udens|skaititaj\w*)\s*(?:ir|:|-|=)?$/.test(before);
  if (isDateOrOrdinal || !(before === "" || hasUnit || isNamed)) {
    return null;
  }

  const currentValue = parseNumericToken(only[0]);
  return currentValue === null
    ? null
    : { label: meter.label, meterNumber: meter.meterNumber, currentValue };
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
  const template = extractQuotedTemplate(body);
  const clientNumber =
    colonData.clientNumber ??
    splitData.clientNumber ??
    extractClientNumber(combined) ??
    template?.clientNumber;
  const addressHint = extractAddressHint(subjectText, bodyText);

  if (!clientNumber && !addressHint) {
    warnings.push("Nav atrasts klienta numurs vai adrese.");
  }

  const identified = [
    ...colonData.readings,
    ...extractMeterTableReadings(combined),
    ...extractM3LocationReadings(combined),
    ...extractSemicolonLabeledReadings(combined),
    ...extractLabeledDashReadings(combined),
  ];

  // Skaitļus bez etiķetes min tikai tad, ja e-pastā nav neviena skaidri nosaukta rādījuma.
  const freeText = identified.length > 0 ? "" : removeContactDetails(combined);
  const anonymous = freeText
    ? [
        ...splitData.readings,
        ...extractEqualsRangeReadings(freeText),
        ...extractRadijumsReading(freeText),
        ...extractAddressDashReading(freeText),
        ...extractInlineRangeReadings(freeText),
      ]
    : [];

  const fromReply = [...identified, ...anonymous];
  if (fromReply.length === 0 && template && template.clientNumber === clientNumber) {
    fromReply.push(...filledTemplateReadings(template));

    const bareReading = fromReply.length === 0 ? extractBareReplyReading(bodyText, template) : null;
    if (bareReading) {
      fromReply.push(bareReading);
    }
  }

  const foundReadings = dedupeReadings(fromReply).filter(
    (reading) => reading.currentValue < MAX_READING_VALUE,
  );
  // Bez klienta, adreses un skaitītāja numura tas ir parasts teksts, kas jāapskata cilvēkam.
  const isPlainText =
    !clientNumber && !addressHint && !foundReadings.some((reading) => reading.meterNumber);
  const readings = isPlainText ? [] : foundReadings;

  if (readings.length === 0) {
    warnings.push("Nav atrasts neviens rādījums.");
  }

  if (subjectText.trim() && !bodyText.trim() && readings.length === 0) {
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
