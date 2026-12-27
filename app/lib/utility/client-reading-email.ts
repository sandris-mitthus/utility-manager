import { getPublicSiteOrigin } from "@/app/lib/settings/repository";
import { buildClientReadingCopyUrl, buildClientReadingUrl } from "@/app/lib/utility/client-reading-url";
import { groupMetersForReadingForm, METER_TYPE_LABELS } from "@/app/lib/utility/helpers";
import type { UtilityClient, UtilityMeter } from "@/app/lib/utility/types";

export const EMAIL_DESIGN_SUBJECT = "Lūdzam nodot skaitītāju rādījumus";

const DESIGN_REPLY_LINES = [
  "Klienta numurs: KLIENTA NUMURS",
  "Klienta adrese: ADRESE",
  "Aukstais ūdens: AUKSTA ŪDENS RĀDĪJUMI",
  "Karstais ūdens: KARSTA ŪDENS RĀDĪJUMI",
  "Kanalizācija: KANALIZĀCIJAS RĀDĪJUMS",
];

const READING_PLACEHOLDER = "KLIENTA IEVADĪTAIS SKAITĪTĀJA RĀDĪJUMS";
const ADDRESS_LABEL = "Klienta adrese";

export type ClientReadingEmailInput = {
  client: Pick<UtilityClient, "clientNumber" | "publicToken" | "address">;
  meters: UtilityMeter[];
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

function isClientAddressLine(label: string): boolean {
  return /^(?:klienta\s*)?adrese\b/i.test(withoutDiacritics(label).trim());
}

function isFilledReplyLine(label: string): boolean {
  return isClientCodeLine(label) || isClientAddressLine(label);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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
  clientAddress = "",
): string[] {
  const groups = groupMetersForReadingForm(meters, clientAddress);
  const lines = [`${clientLabel}: ${clientNumber}`];

  if (groups.length === 0) {
    const address = clientAddress.trim();
    if (address) {
      lines.push(`${ADDRESS_LABEL}: ${address}`);
    }
    return lines;
  }

  for (const group of groups) {
    if (group.address) {
      lines.push(`${ADDRESS_LABEL}: ${group.address}`);
    }
    for (const typeGroup of group.types) {
      for (const meter of typeGroup.meters) {
        lines.push(meterReplyLine(meter));
      }
    }
  }

  return lines;
}

/** Saglabā email-design.html klienta rindas nosaukumu un aizpilda skaitītājus no klienta datiem. */
export function personalizeDesignLines(
  lines: string[],
  clientNumber: string,
  meters: UtilityMeter[],
  clientAddress = "",
): string[] {
  const clientLine = lines.find((line) => isClientCodeLine((line.split(":")[0] ?? line).trim()));
  const clientLabel = clientLine ? (clientLine.split(":")[0] ?? "Klienta numurs").trim() : "Klienta numurs";
  return buildClientReplyLines(clientNumber, meters, clientLabel, clientAddress);
}

export function buildClientReplyText(
  template: string,
  clientNumber: string,
  meters: UtilityMeter[],
  clientAddress = "",
): string {
  const source = template.trim();
  const lines = (source || DESIGN_REPLY_LINES.join("\n"))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return personalizeDesignLines(lines, clientNumber, meters, clientAddress).join("\n");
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
      if (isFilledReplyLine(label)) {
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
    if (isFilledReplyLine(label)) {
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
        var control = document.getElementById("copy-readings");
        var label = document.getElementById("copy-readings-label");
        var text = ${JSON.stringify(replyText)};
        if (!control || !label) return;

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

        function openCopyPage() {
          var href = control.getAttribute("href");
          if (href && href !== "#") {
            window.open(href, control.getAttribute("target") || "_self");
          }
        }

        control.addEventListener("click", function (event) {
          event.stopPropagation();
          if (copyWithTextarea()) {
            event.preventDefault();
            markCopied();
            return;
          }
          if (navigator.clipboard && window.isSecureContext) {
            event.preventDefault();
            navigator.clipboard.writeText(text).then(markCopied).catch(openCopyPage);
            return;
          }
          if (control.tagName !== "A") {
            event.preventDefault();
          }
        });
      })();`;
}

function plainText(lines: string[], readingUrl: string): string {
  return [
    "Labdien!",
    "",
    "Ir laiks nodot skaitītāju rādījumus. Lūdzam atbildēt uz šo e-pastu un nosūtīt atbildi ar Jūsu aizpildītiem datiem. Pārbaudiet, vai norādītā adrese ir pareiza. Lielo burtu vietā ierakstiet rādījumus, kas šobrīd redzami uz skaitītājiem.",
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

export function buildClientReplyTextFromTemplate(
  templateHtml: string,
  input: ClientReadingEmailInput,
): string {
  return personalizeDesignLines(
    readDesignReplyLines(templateHtml),
    input.client.clientNumber.trim(),
    input.meters,
    input.client.address,
  ).join("\n");
}

/** Ievieto klienta datus saskaņotajā email-design.html, nemainot pārējo dizainu. */
export async function applyClientToEmailDesign(
  templateHtml: string,
  input: ClientReadingEmailInput,
): Promise<ClientReadingEmail> {
  const clientNumber = input.client.clientNumber.trim();
  const lines = personalizeDesignLines(
    readDesignReplyLines(templateHtml),
    clientNumber,
    input.meters,
    input.client.address,
  );
  const replyText = lines.join("\n");
  const siteOrigin = await getPublicSiteOrigin();
  const publicToken = input.client.publicToken.trim();
  const readingUrl = publicToken ? buildClientReadingUrl(publicToken, siteOrigin) : "";
  const copyUrl = publicToken ? buildClientReadingCopyUrl(publicToken, siteOrigin) : "";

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

  if (copyUrl) {
    if (!/<a id="copy-readings"[^>]*href="/.test(html)) {
      throw new Error("email-design.html nav kopēšanas saites.");
    }

    html = html.replace(
      /(<a id="copy-readings"[^>]*href=")[^"]*(")/,
      `$1${escapeHtml(copyUrl)}$2`,
    );
  }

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
