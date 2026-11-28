import { buildClientReadingUrl } from "@/app/lib/utility/client-reading-url";
import { METER_TYPE_LABELS, METER_TYPE_ORDER } from "@/app/lib/utility/helpers";
import type { UtilityClient, UtilityMeter } from "@/app/lib/utility/types";

export const EMAIL_DESIGN_SUBJECT = "Lūdzam nodot skaitītāju rādījumus";

const DESIGN_REPLY_LINES = [
  "Klienta numurs: KLIENTA NUMURS",
  "Aukstais ūdens: AUKSTA ŪDENS RĀDĪJUMI",
  "Karstais ūdens: KARSTA ŪDENS RĀDĪJUMI",
  "Kanalizācija: KANALIZĀCIJAS RĀDĪJUMS",
];

const READING_PLACEHOLDER = "KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS";

export type ClientReadingEmailInput = {
  client: Pick<UtilityClient, "clientNumber" | "publicToken">;
  meters: UtilityMeter[];
  origin: string;
};

export type ClientReadingEmail = {
  subject: string;
  text: string;
  html: string;
  replyText: string;
};

function withoutDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function isClientCodeLine(label: string): boolean {
  return /^klienta\s*(kods|numurs|nr\.?)\b/i.test(withoutDiacritics(label).trim());
}

const PUBLIC_READING_ORIGIN = "https://www.uupis.com";

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

/** Klienta saite ved uz publisko lapu. Lokālais admin priekšskatījums neliek localhost adresi vēstulē. */
function readingSiteOrigin(origin: string): string {
  const candidates = [process.env.NEXT_PUBLIC_SITE_URL?.trim() ?? "", origin, PUBLIC_READING_ORIGIN];
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }

    try {
      const url = new URL(candidate);
      if (!isLocalHost(url.hostname)) {
        return url.origin;
      }
    } catch {
      continue;
    }
  }

  return PUBLIC_READING_ORIGIN;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function orderedMeters(meters: UtilityMeter[]): UtilityMeter[] {
  return [...meters].sort((left, right) => {
    const typeCompare = METER_TYPE_ORDER.indexOf(left.type) - METER_TYPE_ORDER.indexOf(right.type);
    if (typeCompare !== 0) {
      return typeCompare;
    }

    return left.number.localeCompare(right.number, "lv", { numeric: true });
  });
}

/** Veids (tips - numurs): vieta, kur klients ieraksta rādījumu. */
export function meterReplyLine(meter: Pick<UtilityMeter, "type" | "typeCode" | "number">): string {
  const kind = METER_TYPE_LABELS[meter.type];
  const typeCode = meter.typeCode.trim();
  const number = meter.number.trim();
  const identity = typeCode ? `${typeCode} - ${number}` : number;
  return `${kind} (${identity}): ${READING_PLACEHOLDER}`;
}

export function buildClientReplyLines(
  clientNumber: string,
  meters: UtilityMeter[],
  clientLabel = "Klienta numurs",
): string[] {
  return [
    `${clientLabel}: ${clientNumber}`,
    ...orderedMeters(meters).map((meter) => meterReplyLine(meter)),
  ];
}

/** Saglabā email-design.html klienta rindas nosaukumu un aizpilda skaitītājus no klienta datiem. */
export function personalizeDesignLines(
  lines: string[],
  clientNumber: string,
  meters: UtilityMeter[],
): string[] {
  const clientLine = lines.find((line) => isClientCodeLine((line.split(":")[0] ?? line).trim()));
  const clientLabel = clientLine ? (clientLine.split(":")[0] ?? "Klienta numurs").trim() : "Klienta numurs";
  return buildClientReplyLines(clientNumber, meters, clientLabel);
}

export function buildClientReplyText(
  template: string,
  clientNumber: string,
  meters: UtilityMeter[],
): string {
  const source = template.trim();
  const lines = (source || DESIGN_REPLY_LINES.join("\n"))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return personalizeDesignLines(lines, clientNumber, meters).join("\n");
}

export function readDesignReplyLines(html: string): string[] {
  const match = html.match(/var text = \[([\s\S]*?)\]\.join\("\\n"\)/);
  if (!match) {
    return DESIGN_REPLY_LINES;
  }

  const lines = [...match[1].matchAll(/"((?:\\.|[^"\\])*)"/g)].map((item) =>
    item[1].replaceAll("\\n", "\n").replaceAll('\\"', '"'),
  );

  return lines.length > 0 ? lines : DESIGN_REPLY_LINES;
}

function readingsCellHtml(lines: string[]): string {
  return lines
    .map((line) => {
      const separator = line.indexOf(":");
      const label = separator === -1 ? line : line.slice(0, separator).trim();
      const value = separator === -1 ? "" : line.slice(separator + 1).trim();
      if (isClientCodeLine(label)) {
        return `${escapeHtml(label)}: ${escapeHtml(value)}`;
      }

      return `${escapeHtml(label)}: <span style="color:#a1a1aa;">${escapeHtml(value)}</span>`;
    })
    .join("<br />\n                      ");
}

function examplePlainLines(lines: string[]): string[] {
  const samples = ["802,375", "567,428", "120,000", "45,250"];
  let sampleIndex = 0;
  return lines.map((line) => {
    const separator = line.indexOf(":");
    const label = separator === -1 ? line : line.slice(0, separator).trim();
    if (isClientCodeLine(label)) {
      return line.trim();
    }

    const sample = samples[sampleIndex % samples.length] ?? "802,375";
    sampleIndex += 1;
    return `${label}: ${sample}`;
  });
}

function exampleCellHtml(lines: string[]): string {
  return examplePlainLines(lines)
    .map((line) => escapeHtml(line))
    .join("<br />\n                  ");
}

function copyScript(replyText: string): string {
  return `(function () {
        var button = document.getElementById("copy-readings");
        var label = document.getElementById("copy-readings-label");
        var text = ${JSON.stringify(replyText)};
        if (!button || !label) return;

        function markCopied() {
          label.textContent = "Nokopēts";
          window.setTimeout(function () {
            label.textContent = "Kopēt";
          }, 2000);
        }

        function copyWithTextarea() {
          var area = document.createElement("textarea");
          area.value = text;
          area.setAttribute("readonly", "");
          area.style.position = "fixed";
          area.style.top = "0";
          area.style.left = "0";
          document.body.appendChild(area);
          area.focus();
          area.select();
          var copied = false;
          try {
            copied = document.execCommand("copy");
          } catch (error) {
            copied = false;
          }
          area.remove();
          return copied;
        }

        button.addEventListener("click", function (event) {
          event.preventDefault();
          if (copyWithTextarea()) {
            markCopied();
            return;
          }
          if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(markCopied).catch(function () {});
          }
        });
      })();`;
}

function plainText(lines: string[], readingUrl: string): string {
  return [
    "Labdien!",
    "",
    "Ir laiks nodot skaitītāju rādījumus. Lūdzam atbildēt uz šo e-pastu un nosūtīt atbildi ar Jūsu aizpildītiem datiem. Lielo burtu vietā ierakstiet savu klienta numuru un rādījumus, kas šobrīd redzami uz skaitītājiem.",
    "",
    "Rādījumus var nodot arī sistēmas tīmekļa lapā. Nospiediet saiti, lai atvērtu savus skaitītājus un nodotu rādījumus.",
    ...(readingUrl ? [readingUrl] : []),
    "",
    "Atbildiet ar šo tekstu",
    lines.join("\n"),
    "",
    "Nokopējiet šīs rindas atbildē un pelēkā teksta vietā ierakstiet skaitītāja rādījumu.",
    "",
    "Piemērs",
    ...examplePlainLines(lines),
    "",
    "Paldies, ka nododat rādījumus laikā.",
    "",
    "Atbildiet uz šo e-pastu. Jaunu vēstuli sākt nav nepieciešams.",
  ].join("\n");
}

/** Ievieto klienta datus saskaņotajā email-design.html, nemainot pārējo dizainu. */
export function applyClientToEmailDesign(
  templateHtml: string,
  input: ClientReadingEmailInput,
): ClientReadingEmail {
  const clientNumber = input.client.clientNumber.trim();
  const lines = personalizeDesignLines(
    readDesignReplyLines(templateHtml),
    clientNumber,
    input.meters,
  );
  const replyText = lines.join("\n");
  const siteOrigin = readingSiteOrigin(input.origin);
  const readingUrl = input.client.publicToken.trim()
    ? buildClientReadingUrl(input.client.publicToken.trim(), siteOrigin)
    : "";
  const copyUrl = readingUrl ? `${readingUrl}#atbilde` : "#atbilde";

  const cellPattern = /(<td id="readings-template"[^>]*>)[\s\S]*?(<\/td>)/;
  if (!cellPattern.test(templateHtml)) {
    throw new Error("email-design.html nav rādījumu bloka.");
  }

  let html = templateHtml.replace(
    cellPattern,
    `$1\n                      ${readingsCellHtml(lines)}\n                    $2`,
  );

  html = html.replace(
    /(<p style="margin:0;font-family:Consolas[\s\S]*?>)[\s\S]*?(<\/p>)/,
    `$1\n                  ${exampleCellHtml(lines)}\n                $2`,
  );

  if (readingUrl) {
    html = html.replace(
      /(<a id="open-readings"[^>]*href=")[^"]*(")/,
      `$1${escapeHtml(readingUrl)}$2`,
    );
  }

  html = html.replace("cursor:pointer;", "cursor:pointer;text-decoration:none;");
  html = html.replace(
    `<button type="button" id="copy-readings"`,
    `<a id="copy-readings" href="${escapeHtml(copyUrl)}"`,
  );
  html = html.replace(
    /(id="copy-readings-label">Kopēt<\/span>\s*)<\/button>/,
    "$1</a>",
  );

  if (!/<script>[\s\S]*?<\/script>/.test(html)) {
    throw new Error("email-design.html nav kopēšanas teksta.");
  }

  html = html.replace(/<script>[\s\S]*?<\/script>/, `<script>\n      ${copyScript(replyText)}\n    </script>`);

  html = html.replace(
    "Nokopējiet šīs četras rindas atbildē un aizstājiet pelēko tekstu ar saviem datiem. Ja kāda skaitītāja nav, attiecīgo rindu varat izdzēst.",
    "Nokopējiet šīs rindas atbildē un pelēkā teksta vietā ierakstiet skaitītāja rādījumu.",
  );

  html = html.replace(
    /<title>[^<]*<\/title>/,
    `<title>${escapeHtml(EMAIL_DESIGN_SUBJECT)}</title>`,
  );

  return {
    subject: EMAIL_DESIGN_SUBJECT,
    text: plainText(lines, readingUrl),
    html,
    replyText,
  };
}
