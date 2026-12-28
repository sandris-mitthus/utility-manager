import {
  parseMeterEmail,
  parseNumericTokenForTests,
} from "../app/lib/utility/parse-meter-email.ts";
import {
  findClientForParsedEmail,
  parseReadingInput,
  resolveImpliedThousandthsReading,
  sanitizeReadingInput,
} from "../app/lib/utility/helpers.ts";
import { LIMBAZI_EMAIL_SAMPLES } from "../app/lib/utility/limbazi-email-samples.ts";

let failed = 0;

const numericCases = [
  ["1226,042", 1226.042],
  ["902,105", 902.105],
  ["00289,482", 289.482],
  ["0780,569", 780.569],
  ["802,375", 802.375],
  ["1.226,042", 1226.042],
  ["1,226.042", 1226.042],
  ["685 583", 685.583],
  ["432 557", 432.557],
  ["216 005", 216.005],
  ["685\u00a0583", 685.583],
  ["42\u00a0769", 42.769],
  ["1 226,042", 1226.042],
];

for (const [raw, expected] of numericCases) {
  const actual = parseNumericTokenForTests(raw);
  if (actual !== expected) {
    failed += 1;
    console.log(`FAIL: ${raw} -> ${actual}, expected ${expected}`);
  }
}

const notification = parseMeterEmail(
  "Rādījumi iesniegti — 1406 (2026-12)",
  "Klienta numurs: 1406\nAdrese: Jaunā 28a - 11\nMēnesis: 2026-12\n\n045005902: 1226,042\n7700726: 902,105",
);
const cold = notification.readings.find((item) => item.label === "045005902" || item.meterNumber === "045005902");
const hot = notification.readings.find((item) => item.label === "7700726" || item.meterNumber === "7700726");
if (cold?.currentValue !== 1226.042) {
  failed += 1;
  console.log(`FAIL: 045005902 -> ${cold?.currentValue}, expected 1226.042`);
}
if (hot?.currentValue !== 902.105) {
  failed += 1;
  console.log(`FAIL: 7700726 -> ${hot?.currentValue}, expected 902.105`);
}
if (cold?.meterNumber !== "045005902") {
  failed += 1;
  console.log(`FAIL: 045005902 meterNumber -> ${cold?.meterNumber}`);
}
if (notification.readings.some((item) => item.label === "Mēnesis")) {
  failed += 1;
  console.log("FAIL: month line should not be parsed as a reading");
}
if (notification.readings.length !== 2) {
  failed += 1;
  console.log(
    `FAIL: expected 2 notification readings, got ${notification.readings.length}: ${JSON.stringify(notification.readings)}`,
  );
}
const decimalNotification = parseMeterEmail(
  "Rādījumi iesniegti — 9243 (2026-12)",
  "Klienta numurs: 9243\nAdrese: Dārza iela 20, Aloja, Limbažu nov., LV-4064  -\nMēnesis: 2026-12\n\n8ZR10018193817: 31,45",
);
if (
  decimalNotification.readings.length !== 1 ||
  decimalNotification.readings[0]?.currentValue !== 31.45 ||
  decimalNotification.readings[0]?.previousValue !== undefined
) {
  failed += 1;
  console.log(
    `FAIL: decimal notification split 31,45: ${JSON.stringify(decimalNotification.readings)}`,
  );
}

if (notification.readings.some((item) => item.previousValue === 2026 && item.currentValue === 12)) {
  failed += 1;
  console.log("FAIL: YYYY-MM month key should not be parsed as a meter range");
}

const spacedDecimalEmail = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  [
    "Klienta numurs: 1550B",
    "Adrese: Jaunā 16 - 36",
    "Mēnesis: 2026-12",
    "",
    "99287117: 685\u00a0583",
    "097300841: 432\u00a0557",
    "1997503917: 841\u00a0837",
    "036518904: 216\u00a0005",
  ].join("\n"),
);
const spacedExpected = {
  "99287117": 685.583,
  "097300841": 432.557,
  "1997503917": 841.837,
  "036518904": 216.005,
};
for (const [meterNumber, expected] of Object.entries(spacedExpected)) {
  const reading = spacedDecimalEmail.readings.find(
    (item) => item.meterNumber === meterNumber || item.label === meterNumber,
  );
  if (reading?.currentValue !== expected) {
    failed += 1;
    console.log(`FAIL: ${meterNumber} -> ${reading?.currentValue}, expected ${expected}`);
  }
}
if (spacedDecimalEmail.clientNumber !== "1550B") {
  failed += 1;
  console.log(`FAIL: spaced decimal client -> ${spacedDecimalEmail.clientNumber}`);
}
if (spacedDecimalEmail.readings.length !== 4) {
  failed += 1;
  console.log(
    `FAIL: expected 4 spaced decimal readings, got ${spacedDecimalEmail.readings.length}: ${JSON.stringify(spacedDecimalEmail.readings)}`,
  );
}

const impliedCases = [
  [3450, 2.728, 3.45],
  [1153, 1152, 1153],
  [1087, 1087, 1087],
  [4124, 4120, 4124],
  [1042, 1041.5, 1042],
  [2493, 2491, 2493],
  [42769, 422.45, 42769],
  [8464, 79.28, 8464],
  [272753, 271.749, 272.753],
  [126584, 126.171, 126.584],
];
for (const [current, baseline, expected] of impliedCases) {
  const actual = resolveImpliedThousandthsReading(current, baseline);
  if (actual !== expected) {
    failed += 1;
    console.log(`FAIL: ${current} pret ${baseline} -> ${actual}, expected ${expected}`);
  }
}

const notificationThousands = parseMeterEmail(
  "Rādījumi iesniegti — 9567 (2026-12)",
  [
    "Klienta numurs: 9567",
    "Adrese: Birztalas, Puikule - 7",
    "Mēnesis: 2026-12",
    "",
    "8ZRI0015961953: 42\u00a0769",
  ].join("\n"),
);
const notificationThousandsReading = notificationThousands.readings.find(
  (item) => item.meterNumber === "8ZRI0015961953" || item.label === "8ZRI0015961953",
);
if (notificationThousandsReading?.currentValue !== 42769) {
  failed += 1;
  console.log(
    `FAIL: notification 42 769 -> ${notificationThousandsReading?.currentValue}, expected 42769`,
  );
}

const impliedEmail = parseMeterEmail(
  "Rādījumi iesniegti — 9609 (2026-12)",
  [
    "Klienta numurs: 9609",
    'Adrese: "Auseklīši", Puikule, Brīvzemnieku pag., Limbažu nov., LV-4063 -',
    "Mēnesis: 2026-12",
    "",
    "8ZRI9961622051: 3450",
  ].join("\n"),
);
const impliedReading = impliedEmail.readings.find(
  (item) => item.meterNumber === "8ZRI9961622051" || item.label === "8ZRI9961622051",
);
if (impliedReading?.currentValue !== 3450) {
  failed += 1;
  console.log(`FAIL: 9609 raw parse -> ${impliedReading?.currentValue}, expected 3450`);
}
if (resolveImpliedThousandthsReading(impliedReading?.currentValue ?? NaN, 2.728) !== 3.45) {
  failed += 1;
  console.log("FAIL: 9609 implied thousandths should be 3.45");
}

const reply = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  [
    "Labvakar, nevaru nodot raditajus.",
    "",
    "On Sun, 27 Dec 2026 at 22:15, Limbažu Siltums <",
    "skaititaji@skaititajilimbazusiltums.lv> wrote:",
    "",
    "> Klienta numurs: 1190A",
    "> Klienta adrese: Lauku 16 - 10",
    "> Aukstais ūdens (AU01 - 193460): KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS",
    "> Karstais ūdens (KU01 - 9ZRI0050094608): KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS",
    "",
    "> Piemērs",
    "> Aukstais ūdens (AU01 - 193460): 802,375",
    "> Karstais ūdens (KU01 - 9ZRI0050094608): 567,428",
  ].join("\n"),
);
if (reply.readings.length !== 0) {
  failed += 1;
  console.log(`FAIL: quoted reply example readings were parsed: ${JSON.stringify(reply.readings)}`);
}

const gmailLatvianQuote = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  [
    "Sveiki!",
    "Es jau visu informāciju nodevu.",
    "",
    "pirmd., 2026. g. 28. dec., plkst. 08:20 — lietotājs Limbažu Siltums (<",
    "skaititaji@example.lv>) rakstīja:",
    "",
    "> Klienta numurs: 8828",
    "> Aukstais ūdens (AU01 - 8ZRI014418527): KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS",
    "> Piemērs",
    "> Aukstais ūdens (AU01 - 8ZRI014418527): 802,375",
  ].join("\n"),
);
if (gmailLatvianQuote.readings.length !== 0) {
  failed += 1;
  console.log(
    `FAIL: gmail latvian quote timestamp parsed as reading: ${JSON.stringify(gmailLatvianQuote.readings)}`,
  );
}

const emptyReminderReply = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  [
    "----- Reply to message -----",
    "Subject: Lūdzam nodot skaitītāju rādījumus",
    "Labdien! Ir laiks nodot skaitītāju rādījumus. Lūdzam atbildēt uz šo e-pastu.",
    "Klienta numurs: 8424",
    "Klienta adrese: Testa 7",
    "Aukstais ūdens (AU01 - 8ZRI0017642766): 18.8",
    "Aukstais ūdens (AU0201 - 8ZRI0018179324):4.35",
    "Nokopējiet šīs rindas atbildē un pelēkā teksta vietā ierakstiet skaitītāja rādījumu.",
    "Piemērs",
    "Aukstais ūdens (AU01 - 8ZRI0017642766): 802,375",
  ].join("\n"),
);
// Mēs veidni sūtām bez skaitļiem, tāpēc tos citātā ir ierakstījis klients. Piemēru neņem.
if (emptyReminderReply.readings.map((item) => item.currentValue).join() !== "18.8,4.35") {
  failed += 1;
  console.log(
    `FAIL: readings filled in the quoted template: ${JSON.stringify(emptyReminderReply.readings)}`,
  );
}

const filledQuote = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  [
    "On Sun, 27 Dec 2026 at 22:15, Limbažu Siltums wrote:",
    "> Klienta numurs: 1190A",
    "> Klienta adrese: Lauku 16 - 10",
    "> Aukstais ūdens (AU01 - 193460): 190,5",
    "> Karstais ūdens (KU01 - 9ZRI0050094608): 50,2",
  ].join("\n"),
);
const filledCold = filledQuote.readings.find((item) => item.meterNumber === "193460");
const filledHot = filledQuote.readings.find((item) => item.meterNumber === "9ZRI0050094608");
if (filledCold?.currentValue !== 190.5 || filledHot?.currentValue !== 50.2) {
  failed += 1;
  console.log(`FAIL: filled quoted readings: ${JSON.stringify(filledQuote.readings)}`);
}
if (filledQuote.readings.some((item) => item.previousValue === 16 && item.currentValue === 10)) {
  failed += 1;
  console.log("FAIL: address 16 - 10 should not be a meter range");
}

const zeroColon = parseMeterEmail(
  "Rādījumi iesniegti — 1234 (2026-12)",
  "Klienta numurs: 1234\nAdrese: Testa 1\nMēnesis: 2026-12\n\n12345678: 0",
);
if (zeroColon.readings[0]?.currentValue !== 0 || zeroColon.readings.length !== 1) {
  failed += 1;
  console.log(`FAIL: colon reading 0 -> ${JSON.stringify(zeroColon.readings)}`);
}

const zeroTemplate = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  "Klienta numurs: 1234\nKlienta adrese: Testa 1\nAukstais ūdens (AU01 - 12345678): 0",
);
if (zeroTemplate.readings[0]?.currentValue !== 0 || zeroTemplate.clientNumber !== "1234") {
  failed += 1;
  console.log(`FAIL: template reading 0 -> ${JSON.stringify(zeroTemplate)}`);
}

const zeroOneLine = parseMeterEmail(
  "rādītāji",
  "Klienta numurs: 1234 Klienta adrese: Testa iela 1 - 2 Aukstais ūdens (AU01 - 12345678): 0",
);
if (
  zeroOneLine.clientNumber !== "1234" ||
  zeroOneLine.readings.length !== 1 ||
  zeroOneLine.readings[0]?.currentValue !== 0
) {
  failed += 1;
  console.log(`FAIL: one-line reading 0 -> ${JSON.stringify(zeroOneLine)}`);
}

const oneLineReply = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  "Klienta numurs: 1234 Klienta adrese: Testa iela 1 Aukstais ūdens (AU01 - 12345678): 193 ----- Reply to message ----- Subject: Lūdzam nodot skaitītāju rādījumus Klienta numurs: 1234 Aukstais ūdens (AU01 - 12345678): KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS Piemērs Aukstais ūdens (AU01 - 12345678): 802,375",
);
if (
  oneLineReply.clientNumber !== "1234" ||
  oneLineReply.readings.length !== 1 ||
  oneLineReply.readings[0]?.currentValue !== 193
) {
  failed += 1;
  console.log(`FAIL: one-line reply reading -> ${JSON.stringify(oneLineReply)}`);
}

const quotedZeroOnly = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  [
    "On Sun, 27 Dec 2026 at 22:15, Limbažu Siltums wrote:",
    "> Klienta numurs: 1234",
    "> Aukstais ūdens (AU01 - 12345678): 0",
  ].join("\n"),
);
if (quotedZeroOnly.readings[0]?.currentValue !== 0) {
  failed += 1;
  console.log(`FAIL: quoted reading 0 -> ${JSON.stringify(quotedZeroOnly.readings)}`);
}

const zeroRange = parseMeterEmail("", "1234=0-5");
if (
  zeroRange.clientNumber !== "1234" ||
  zeroRange.readings.length !== 2 ||
  zeroRange.readings[0]?.currentValue !== 0 ||
  zeroRange.readings[1]?.currentValue !== 5
) {
  failed += 1;
  console.log(`FAIL: split range with 0 -> ${JSON.stringify(zeroRange)}`);
}

const zeroInlineRange = parseMeterEmail("", "Skolas iela 6-3, Aloja kl.nr.8966 0-0");
if (
  zeroInlineRange.readings.length !== 1 ||
  zeroInlineRange.readings[0]?.previousValue !== 0 ||
  zeroInlineRange.readings[0]?.currentValue !== 0
) {
  failed += 1;
  console.log(`FAIL: inline range 0-0 -> ${JSON.stringify(zeroInlineRange.readings)}`);
}

const questionReply = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  "Vai man jāsūta rādījums? ----- Reply to message ----- Klienta numurs: 1234 Aukstais ūdens (AU01 - 12345678): KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS Piemērs Aukstais ūdens (AU01 - 12345678): 802,375",
);
if (questionReply.readings.length !== 0) {
  failed += 1;
  console.log(`FAIL: question reply parsed example readings: ${JSON.stringify(questionReply.readings)}`);
}

const outlookQuestionReply = parseMeterEmail(
  "RE: Lūdzam nodot skaitītāju rādījumus",
  [
    "Labdien!",
    "",
    "Vai tas ir obligāti?",
    "",
    "From: Limbažu Siltums <skaititaji@example.lv>",
    "Sent: Monday, December 28, 2026 12:58 AM",
    "To: Client <client@example.lv>",
    "Subject: Lūdzam nodot skaitītāju rādījumus",
    "",
    "Nodot rādījumus<https://example.lv/r/dd79bf52-e21e-46c2-bf85-7557b073066c>",
    "",
    "Klienta numurs: 1839",
    "Klienta adrese: Jaunā 2 - 38",
    "Karstais ūdens (KU01 - 1133223): KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS",
    "",
    "Piemērs",
    "Karstais ūdens (KU01 - 1133223): 802,375",
  ].join("\n"),
);
if (outlookQuestionReply.readings.length !== 0) {
  failed += 1;
  console.log(
    `FAIL: outlook question reply parsed readings: ${JSON.stringify(outlookQuestionReply.readings)}`,
  );
}

const uuidLinkOnly = parseMeterEmail(
  "",
  "Nodot rādījumus<https://example.lv/r/dd79bf52-e21e-46c2-bf85-7557b073066c>",
);
if (uuidLinkOnly.readings.length !== 0) {
  failed += 1;
  console.log(`FAIL: uuid link parsed as reading: ${JSON.stringify(uuidLinkOnly.readings)}`);
}

const phoneSignatureOnly = parseMeterEmail(
  "Automātiskā atbilde",
  "Esmu atvaļinājumā.\ntālr. 64 070 233",
);
if (phoneSignatureOnly.readings.length !== 0) {
  failed += 1;
  console.log(
    `FAIL: phone signature parsed as reading: ${JSON.stringify(phoneSignatureOnly.readings)}`,
  );
}

const trailingTemplateZero = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  "Klienta numurs: 1234 Klienta adrese: Testa iela 1 Aukstais ūdens (AU01 - 12345678): 0 Atbildiet uz šo e-pastu un nosūtiet rādījumus. Piemērs Aukstais ūdens (AU01 - 12345678): 802,375",
);
if (trailingTemplateZero.readings.length !== 1 || trailingTemplateZero.readings[0]?.currentValue !== 0) {
  failed += 1;
  console.log(`FAIL: trailing template reading 0 -> ${JSON.stringify(trailingTemplateZero.readings)}`);
}

const oneLinePostal = parseMeterEmail(
  "RE: Lūdzam nodot skaitītāju rādījumus",
  "Klienta numurs: 1234 Klienta adrese: Testa iela 1, Limbaži, Limbažu nov., LV-4001 - Aukstais ūdens (AU01 - 552526): 870 ------ Reply to message -------- Date: Mon, Dec 28, 2026, 05:02",
);
if (
  oneLinePostal.clientNumber !== "1234" ||
  oneLinePostal.readings.length !== 1 ||
  oneLinePostal.readings[0]?.currentValue !== 870 ||
  oneLinePostal.readings[0]?.meterNumber !== "552526"
) {
  failed += 1;
  console.log(`FAIL: one-line postal reply -> ${JSON.stringify(oneLinePostal)}`);
}

const oneLineNoColonSpace = parseMeterEmail(
  "RE: Lūdzam nodot skaitītāju rādījumus",
  "Klienta numurs: 1234 Klienta adrese: Testa iela 14-3, Limbaži - Aukstais ūdens (AU01 - 23970700):55.26 ------ Reply to message --------",
);
if (
  oneLineNoColonSpace.clientNumber !== "1234" ||
  oneLineNoColonSpace.readings.length !== 1 ||
  oneLineNoColonSpace.readings[0]?.currentValue !== 55.26
) {
  failed += 1;
  console.log(`FAIL: one-line reading without space after colon -> ${JSON.stringify(oneLineNoColonSpace)}`);
}

const cubicMeterUnit = parseMeterEmail(
  "Ūdens",
  "Klienta numurs: 5611L\nKlienta adrese: Testa nams -\nAukstais ūdens (AU01J - 8ZR10015961937): 222 m3",
);
if (
  cubicMeterUnit.clientNumber !== "5611L" ||
  cubicMeterUnit.readings.length !== 1 ||
  cubicMeterUnit.readings[0]?.currentValue !== 222 ||
  cubicMeterUnit.readings[0]?.meterNumber !== "8ZR10015961937"
) {
  failed += 1;
  console.log(`FAIL: cubic meter unit parsed as extra reading -> ${JSON.stringify(cubicMeterUnit)}`);
}

const textOnlyBillMe = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  "Sveiki!\nEs jau visu informāciju nodevu bill me .\n\npirmd., 2026. g. 28. dec., plkst. 08:20 — lietotājs rakstīja:\n\n> Lūdzam nodot skaitītāju rādījumus\n> Ir laiks nodot skaitītāju rādījumus.\n> Klienta numurs: 1234\n> Aukstais ūdens (AU01 - 8ZRI014418527): KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS\n> Piemērs\n> Aukstais ūdens (AU01 - 8ZRI014418527): 802,375\n",
);
if (textOnlyBillMe.readings.length !== 0) {
  failed += 1;
  console.log(`FAIL: text-only reply parsed quoted reminder -> ${JSON.stringify(textOnlyBillMe)}`);
}

const oneLineNotification = parseMeterEmail(
  "Rādījumi iesniegti — 1234 (2026-12)",
  "Klienta numurs: 1234 Adrese: Testa iela 4, Limbaži, Limbažu nov., LV-4001 - Mēnesis: 2026-12 8ZR10013415915: 530",
);
if (
  oneLineNotification.clientNumber !== "1234" ||
  oneLineNotification.readings.length !== 1 ||
  oneLineNotification.readings[0]?.currentValue !== 530 ||
  oneLineNotification.readings[0]?.meterNumber !== "8ZR10013415915"
) {
  failed += 1;
  console.log(`FAIL: one-line notification -> ${JSON.stringify(oneLineNotification)}`);
}

const oneLineMeterOnly = parseMeterEmail(
  "RE: Lūdzam nodot skaitītāju rādījumus",
  "Klienta numurs: 1234 552526: 870",
);
if (
  oneLineMeterOnly.clientNumber !== "1234" ||
  oneLineMeterOnly.readings.length !== 1 ||
  oneLineMeterOnly.readings[0]?.currentValue !== 870 ||
  oneLineMeterOnly.readings[0]?.meterNumber !== "552526"
) {
  failed += 1;
  console.log(`FAIL: one-line meter number reading -> ${JSON.stringify(oneLineMeterOnly)}`);
}

const threeOneLine = parseMeterEmail(
  "Re: Lūdzam nodot skaitītāju rādījumus",
  "Klienta numurs: 1234 Klienta adrese: Testa 22a - 59 Aukstais ūdens (AU01 - 067801292): 218,264 Aukstais ūdens (AU01 - 99575658): 552,752 Karstais ūdens (KU01 - 20151841663): 209,524 Ar cieņu ----- Reply to message ----- Piemērs Karstais ūdens (KU01 - 20151841663): 120,000",
);
if (
  threeOneLine.readings.length !== 3 ||
  threeOneLine.readings[2]?.currentValue !== 209.524
) {
  failed += 1;
  console.log(`FAIL: one-line three readings -> ${JSON.stringify(threeOneLine.readings)}`);
}

const outlookQuote = parseMeterEmail(
  "Re: FW: Skaitītāja rādījums",
  [
    "DUS NR.22",
    "",
    "On 12/28/2026 8:04 AM, NX Retail wrote:",
    "> Klienta numurs: 20304",
    "> Aukstais ūdens (AU01J - 17642779):9645",
    ">",
    "> Piemērs",
    "> Aukstais ūdens (AU01J - 17642779): 802,375",
  ].join("\n"),
);
if (
  outlookQuote.readings.length !== 1 ||
  outlookQuote.readings[0]?.currentValue !== 9645
) {
  failed += 1;
  console.log(`FAIL: outlook quote timestamp parsed as reading -> ${JSON.stringify(outlookQuote.readings)}`);
}

const meterHyphen = parseMeterEmail(
  "Rādījumi iesniegti — 7394 (2026-12)",
  "Klienta numurs: 7394\nAdrese: Dārza iela 14-17\nMēnesis: 2026-12\n\n20-193676: 48",
);
if (
  meterHyphen.readings.length !== 1 ||
  meterHyphen.readings[0]?.currentValue !== 48 ||
  meterHyphen.readings[0]?.meterNumber !== "20-193676"
) {
  failed += 1;
  console.log(`FAIL: hyphen meter number parsed as range -> ${JSON.stringify(meterHyphen.readings)}`);
}

const filledTemplate = [
  "Klienta numurs: 1234B",
  "Klienta adrese: Testa 28a - 16",
  "Aukstais ūdens (AU01 - 1171861): 750.579",
  "Karstais ūdens (KU01 - 01292079): 423.017",
].join("\n");
const signatures = [
  "*Vārds Uzvārds*\n\nM: 00371 20 000 000\nM: 0044 70 00 000 000\nE: vards@example.lv",
  "Mob.: 20000000",
  "Mob: +371 20 000 000",
  "Tālrunis: 20 000 000\nFakss: 64 000 000",
  "T. 2000 0000\nWhatsApp: 20000000",
  "Reģ. nr.: 40000000000\nKonts: LV00HABA0000000000000",
  "Ar cieņu\n20-000-000",
  "Darba laiks: 10-18\nIela 12-15, LV-4001",
  "Telefons 2000-3000",
  "PVN: 123\nBirojs: 45\nKab.: 12",
];
for (const signature of signatures) {
  for (const glue of ["\n\n", " "]) {
    const result = parseMeterEmail(
      "Re: Lūdzam nodot skaitītāju rādījumus",
      `${filledTemplate}${glue}${glue === " " ? signature.replace(/\n+/g, " ") : signature}`,
    );
    const values = result.readings.map((item) => `${item.meterNumber}=${item.currentValue}`).join(",");
    if (result.clientNumber !== "1234B" || values !== "1171861=750.579,01292079=423.017") {
      failed += 1;
      console.log(`FAIL: signature ${JSON.stringify(signature)} -> ${JSON.stringify(result.readings)}`);
    }
  }

  const textOnly = parseMeterEmail("Re: jautājums", `Labdien, piezvaniet man.\n\n${signature}`);
  if (!/Telefons|Darba laiks/.test(signature) && textOnly.readings.length !== 0) {
    failed += 1;
    console.log(`FAIL: text-only signature ${JSON.stringify(signature)} -> ${JSON.stringify(textOnly.readings)}`);
  }
}

const labelCases = [
  ["2673/1: 81,858", "2673/1", 81.858],
  ["03.113453: 368,681", "03.113453", 368.681],
  ["1997_396218: 461", "1997_396218", 461],
  ["ciel/2: 162", "ciel/2", 162],
  ["Aukstais ūdens (AU01-1171861): 750,5", "1171861", 750.5],
  ["Aukstais ūdens (AU01 – 1171861): 750,5", "1171861", 750.5],
  ["Aukstais ūdens (MA104369-05): 174,6", "MA104369-05", 174.6],
  ["Skaitītājs Nr. 1171861: 750,5", "1171861", 750.5],
  ["Aukstais ūdens: 125", undefined, 125],
  ["Siltais ūdens virtuvē: 125", undefined, 125],
];
for (const [line, meterNumber, value] of labelCases) {
  const { readings } = parseMeterEmail("", `Klienta numurs: 1234\n${line}`);
  if (readings.length !== 1 || readings[0].meterNumber !== meterNumber || readings[0].currentValue !== value) {
    failed += 1;
    console.log(`FAIL: label ${line} -> ${JSON.stringify(readings)}`);
  }
}

const PLACEHOLDER = "KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS";
function reminderReply(reply, rows, example = "802,375") {
  const block = (values) =>
    `Klienta numurs: 1234A Klienta adrese: Testa iela 6, Pilsēta, LV-4000 - ${rows
      .map(([name], index) => `${name}: ${values[index]}`)
      .join(" ")}`;
  return `${reply} ----- Reply to message ----- Subject: Lūdzam nodot skaitītāju rādījumus Date: pirmd., 2026. g. 28. dec. 06:18 From: Uzņēmums <info@example.lv> Labdien! Ir laiks nodot skaitītāju rādījumus. ${block(rows.map((row) => row[1]))} Nokopējiet šīs rindas atbildē. Piemērs ${block(rows.map(() => example))} Paldies!`;
}
const coldRow = "Aukstais ūdens (AU01 - 5000001)";
const hotRow = "Karstais ūdens (KU0201 - 8ZRI0000000002)";
const heatRow = "Apkure (APK02J - S_Testa-14)";
const reminderCases = [
  ["citātā ierakstīts", reminderReply("", [[coldRow, "78"]], "78"), "5000001=78"],
  ["aiz viettura", reminderReply("", [[coldRow, `${PLACEHOLDER} 00029`]]), "5000001=29"],
  ["pirms viettura", reminderReply("-- Paraksts", [[coldRow, `821,4${PLACEHOLDER}`], [hotRow, `374,949${PLACEHOLDER}`]]), "5000001=821.4,8ZRI0000000002=374.949"],
  ["tikai skaitlis ar mērvienību", reminderReply("KĻŪDA, šis ir īstais 00478 kub.", [[coldRow, PLACEHOLDER]]), "5000001=478"],
  ["tikai skaitlis sākumā", reminderReply("00003450 skrad paldies", [[coldRow, PLACEHOLDER]]), "5000001=3450"],
  ["skaitlis un klienta numurs", reminderReply("0213 numurs 1234A", [[coldRow, PLACEHOLDER]]), "5000001=213"],
  ["divi skaitītāji, viens skaitlis", reminderReply("478 kub.", [[coldRow, PLACEHOLDER], [hotRow, PLACEHOLDER]]), ""],
  ["atvaļinājums", reminderReply("Esmu atvaļinājumā līdz 12.07!", [[coldRow, PLACEHOLDER]]), ""],
  ["datums", reminderReply("12. janvārī būšu mājās", [[coldRow, PLACEHOLDER]]), ""],
  ["jautājums", reminderReply("478 vai man jāsūta?", [[coldRow, PLACEHOLDER]]), ""],
  ["bez rādījuma", reminderReply("Skaitītāju nolasāt jūs.", [[coldRow, PLACEHOLDER]]), ""],
  ["apkure vienā rindā", `Klienta numurs: 1234A Klienta adrese: Testa 1 - ${coldRow}: ${PLACEHOLDER} ${heatRow}: 250,00`, "S_Testa-14=250"],
];
for (const [name, body, expected] of reminderCases) {
  const result = parseMeterEmail("Re: Lūdzam nodot skaitītāju rādījumus", body);
  const actual = result.readings.map((item) => `${item.meterNumber}=${item.currentValue}`).join(",");
  if (actual !== expected || result.clientNumber !== "1234A") {
    failed += 1;
    console.log(`FAIL: ${name} -> ${result.clientNumber} ${actual}`);
  }
}

const plainTextWithNumbers = parseMeterEmail(
  "(no subject)",
  "Labdien! Rēķinus sūtīt uz vards@example.lv. Tel.nr +371 20 000 000. Aktuālie rādītāji Virtuve -245.73 Vanna- 637.55 Paldies!",
);
if (plainTextWithNumbers.readings.length !== 0) {
  failed += 1;
  console.log(`FAIL: plain text without client -> ${JSON.stringify(plainTextWithNumbers.readings)}`);
}

const namedMeterNotification = parseMeterEmail(
  "Rādījumi iesniegti — 1234 (2026-12)",
  "Klienta numurs: 1234\nAdrese: Testa 1\nMēnesis: 2026-12\n\nApk.Klostera 6: 73,7\nAPK: 234,5",
);
if (namedMeterNotification.readings.map((item) => item.meterNumber).join() !== "Apk.Klostera 6,APK") {
  failed += 1;
  console.log(`FAIL: named meters -> ${JSON.stringify(namedMeterNotification.readings)}`);
}

for (const sample of LIMBAZI_EMAIL_SAMPLES) {
  const result = parseMeterEmail(sample.subject, sample.body);
  console.log("---");
  console.log(sample.note);
  console.log(
    "client:",
    result.clientNumber ?? "(nav)",
    "| address:",
    result.addressHint ?? "(nav)",
    "| confidence:",
    result.confidence,
    "| v:",
    result.parseVersion,
  );
  console.log(
    "readings:",
    result.readings.length
      ? result.readings
          .map((item) => {
            const label = item.label ?? item.meterNumber ?? "?";
            const range =
              item.previousValue !== undefined
                ? `${item.previousValue}->${item.currentValue}`
                : String(item.currentValue);
            return `${label}:${range}`;
          })
          .join(", ")
      : "(nav)",
  );
  console.log("warnings:", result.warnings.join("; ") || "(none)");

  if (sample.note.includes("tikai tēmā") && !result.clientNumber) {
    failed += 1;
    console.log("FAIL: expected client from subject");
  }
  if (sample.note.includes("Semikoli") && result.readings.length < 2) {
    failed += 1;
    console.log("FAIL: expected 2 readings");
  }
  if (sample.note.includes("m3 ar vietu") && result.readings.length < 2) {
    failed += 1;
    console.log("FAIL: expected m3 readings");
  }
  if (sample.note.includes("divi skaitītāju") && result.readings.length !== 2) {
    failed += 1;
    console.log("FAIL: expected 2 split readings");
  }
  if (sample.note.includes("divi skaitītāju") && result.clientNumber !== "1234") {
    failed += 1;
    console.log("FAIL: expected client 1234");
  }
}

// Viss e-pasts vienā rindā: paraksta tālrunis nav rādījums, arī ja tekstā ir vārds "rādījumus".
const oneLineReminderQuote =
  " ----- Reply to message ----- Subject: Lūdzam nodot skaitītāju rādījumus Lūdzam nodot skaitītāju rādījumus Klienta numurs: 1234 Klienta adrese: Testa iela 1 - Aukstais ūdens (AU01 - 12345678): KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS Nokopējiet šīs rindas atbildē";
for (const contact of [
  "Mob.: 2 0 000 000 E-pasts: vards@example.lv",
  "Tel.: 20 000 000 E-pasts: vards@example.lv",
  "Tālr. 20000000, Mob.: 2 0 000 000",
  "Vārds Uzvārds: 2 0 000 000 vards@example.lv",
]) {
  const parsed = parseMeterEmail(
    "Re: Lūdzam nodot skaitītāju rādījumus",
    `Sveiki, Lūdzu atsūtiet rēķinu. Rādījumus sistēmā iesniedzu. Ar cieņu, ---------- Vārds ${contact}${oneLineReminderQuote}`,
  );
  if (parsed.readings.length !== 0) {
    failed += 1;
    console.log(`FAIL: signature phone read as reading (${contact}) -> ${JSON.stringify(parsed.readings)}`);
  }
}
const oneLineWithReading = parseMeterEmail(
  "",
  "Klienta numurs: 1234 Aukstais ūdens (AU01 - 12345678): 802,375 Ar cieņu, Vārds Mob.: 2 0 000 000 E-pasts: vards@example.lv",
);
if (oneLineWithReading.readings.length !== 1 || oneLineWithReading.readings[0].currentValue !== 802.375) {
  failed += 1;
  console.log(`FAIL: one-line reading before signature -> ${JSON.stringify(oneLineWithReading.readings)}`);
}

if (sanitizeReadingInput("272 753") !== "272,753" || sanitizeReadingInput("126\u00a0584") !== "126,584") {
  failed += 1;
  console.log(
    `FAIL: web spaced decimal sanitize -> ${sanitizeReadingInput("272 753")} / ${sanitizeReadingInput("126\u00a0584")}`,
  );
}
if (parseReadingInput("272 753") !== 272.753 || parseReadingInput("272,753") !== 272.753) {
  failed += 1;
  console.log(`FAIL: web spaced decimal parse -> ${parseReadingInput("272 753")}`);
}

const suffixClient = findClientForParsedEmail(
  [
    {
      id: "c1",
      clientNumber: "8424A",
      address: "Testa 7",
      name: "",
      email: "",
      phone: "",
      publicToken: "",
    },
  ],
  { clientNumber: "8424", addressHint: "Testa 7" },
);
if (suffixClient?.clientNumber !== "8424A") {
  failed += 1;
  console.log(`FAIL: client 8424 should match 8424A, got ${suffixClient?.clientNumber ?? "null"}`);
}

// Atbilde uz mūsu vēstuli par lielu patēriņu: citātā esošie rādījumi nav jauni rādījumi.
const alertSubject = "Re: Lūdzam pārbaudīt rādījumus, klients 12345";
const alertBody = [
  "Labdien!",
  "",
  "Esam saņēmuši Jūsu rādījumus par periodu 2026. gada decembris. Patēriņš ir neierasti",
  "liels, tāpēc lūdzam pārbaudīt, vai rādījums ir pareizs.",
  "",
  "Klienta numurs: 12345",
  "Adrese: Testa iela 1-2, Limbaži",
  "",
  "Aukstais ūdens, skaitītājs 11223344: iepriekš 100, tagad 4750, patēriņš 4650 m³",
].join("\n");
const alertHeader = "On Mon, Dec 28, 2026 at 10:00 AM Sistēma <info@example.com>\nwrote:";
const quotedAlert = alertBody
  .split("\n")
  .map((line) => `> ${line}`)
  .join("\n");
for (const [name, body, expected] of [
  ["confirmation", `Rādījums ir pareizs.\n\n${alertHeader}\n${quotedAlert}`, []],
  ["no quote header", `Viss pareizi, paldies.\n\n${alertBody}`, []],
  ["correction", `11223344: 475\n\n${alertHeader}\n${quotedAlert}`, [475]],
  ["labelled correction", `Aukstais ūdens: 475\n\n${alertHeader}\n${quotedAlert}`, [475]],
]) {
  const parsed = parseMeterEmail(alertSubject, body);
  const values = parsed.readings.map((reading) => reading.currentValue);
  if (parsed.clientNumber !== "12345" || JSON.stringify(values) !== JSON.stringify(expected)) {
    failed += 1;
    console.log(`FAIL: consumption alert reply (${name}) -> ${parsed.clientNumber} ${JSON.stringify(parsed.readings)}`);
  }
}

if (failed > 0) {
  process.exitCode = 1;
  console.log(`\n${failed} assertion(s) failed`);
}
