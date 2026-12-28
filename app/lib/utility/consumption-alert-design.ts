import { formatMeterTypeLabel, formatMonthLabel, formatReading } from "@/app/lib/utility/helpers";
import type { UtilityClient, UtilityMeter } from "@/app/lib/utility/types";

export type AlertMeter = {
  meter: Pick<UtilityMeter, "id" | "type" | "typeCode" | "number">;
  previous: number;
  current: number;
  /** Negatīvs, ja rādījums ir mazāks par iepriekšējo. */
  consumption: number;
};

export type ConsumptionAlertEmailInput = {
  client: Pick<UtilityClient, "clientNumber" | "address">;
  month: string;
  meters: AlertMeter[];
};

export type ConsumptionAlertEmail = { subject: string; text: string; html: string };

const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const CAPTION =
  "font-size:12px;line-height:1.4;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#71717a;";

// Šos divus teikumus e-pastu lasītājs meklē klienta atbildē (CONSUMPTION_ALERT_PATTERN), lai mūsu
// pašu skaitļus neielasītu kā jaunu rādījumu. Pirms tiem vēstulē nedrīkst būt neviena skaitļa.
const RECEIVED = "Esam saņēmuši Jūsu rādījumus par periodu";
const REASON = {
  high: "Patēriņš ir neierasti liels, tāpēc lūdzam pārbaudīt, vai rādījums ir pareizs.",
  lower: "Rādījums ir mazāks par iepriekšējo, tāpēc lūdzam pārbaudīt, vai tas ir pareizs.",
  mixed:
    "Vienam skaitītājam patēriņš ir neierasti liels, citam rādījums ir mazāks par iepriekšējo, tāpēc lūdzam pārbaudīt, vai rādījumi ir pareizi.",
};

const IF_WRONG =
  "Ja rādījumā ir kļūda, atbildiet uz šo e-pastu un norādiet klienta numuru, skaitītāja numuru un pareizo rādījumu.";
const CLOSING = {
  high: ["Ja rādījums ir pareizs, nekas nav jādara."],
  lower: ["Ja skaitītājs ir nomainīts, lūdzam par to paziņot, atbildot uz šo e-pastu.", IF_WRONG],
  mixed: [
    "Ja lielais patēriņš ir pareizs, par to nekas nav jādara. Ja skaitītājs ir nomainīts, lūdzam par to paziņot, atbildot uz šo e-pastu.",
    IF_WRONG,
  ],
};

function alertKind(meters: AlertMeter[]): keyof typeof REASON {
  const lower = meters.filter((item) => item.consumption < 0).length;
  return lower === 0 ? "high" : lower === meters.length ? "lower" : "mixed";
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function meterHtml({ meter, previous, current, consumption }: AlertMeter): string {
  const cell = (label: string, value: string, color: string) => `
                    <td width="33%" valign="top" style="padding:12px 0 0;${FONT}">
                      <span style="font-size:12px;line-height:1.4;color:#71717a;">${label}</span><br />
                      <strong style="font-size:18px;line-height:1.5;color:${color};">${value}</strong>
                    </td>`;

  return `
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fafafa" style="margin:0 0 10px;background-color:#fafafa;border:1px solid #e4e4e7;border-left:3px solid #18181b;border-radius:10px;">
                  <tr><td style="padding:16px 18px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td colspan="3" style="${FONT}font-size:15px;line-height:1.5;color:#18181b;">
                          <strong>${escapeHtml(formatMeterTypeLabel(meter))}</strong><br />
                          <span style="font-size:13px;color:#71717a;">Skaitītājs ${escapeHtml(meter.number)}</span>
                        </td>
                      </tr>
                      <tr>${cell("Iepriekšējais", formatReading(previous), "#18181b")}${cell("Iesniegtais", formatReading(current), "#18181b")}${cell(consumption < 0 ? "Starpība" : "Patēriņš", `${formatReading(consumption)} m³`, consumption < 0 ? "#a16207" : "#b91c1c")}
                      </tr>
                    </table>
                  </td></tr>
                </table>`;
}

function emailHtml(input: ConsumptionAlertEmailInput, subject: string): string {
  const { client, month, meters } = input;
  const kind = alertKind(meters);
  return `<!DOCTYPE html>
<html lang="lv">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <meta name="x-apple-disable-message-reformatting" />
    <title>${escapeHtml(subject)}</title>
    <style>
      :root { color-scheme: light; }
      html, body { background-color: #f4f4f5; }
    </style>
  </head>
  <body bgcolor="#f4f4f5" style="margin:0;padding:0;background-color:#f4f4f5;color:#18181b;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f4f5" style="background-color:#f4f4f5;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <!--[if mso]>
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td>
          <![endif]-->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:600px;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:16px;">
            <tr>
              <td bgcolor="#18181b" style="height:4px;background-color:#18181b;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:28px 28px 8px;${FONT}">
                <h1 style="margin:0;font-size:24px;line-height:1.3;font-weight:600;letter-spacing:-0.02em;color:#18181b;">
                  Lūdzam pārbaudīt rādījumus
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px 0;${FONT}font-size:15px;line-height:1.65;color:#3f3f46;">
                <p style="margin:0 0 14px;">Labdien!</p>
                <p style="margin:0;">${RECEIVED} <strong style="color:#18181b;">${escapeHtml(formatMonthLabel(month))}</strong>. ${REASON[kind]}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:22px 28px 0;${FONT}font-size:15px;line-height:1.65;color:#18181b;">
                <p style="margin:0;"><span style="color:#71717a;">Klienta numurs:</span> <strong>${escapeHtml(client.clientNumber)}</strong></p>
                <p style="margin:0;"><span style="color:#71717a;">Adrese:</span> ${escapeHtml(client.address)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:22px 28px 0;">
                <p style="margin:0 0 8px;${FONT}${CAPTION}">Rādījumi</p>${meters.map(meterHtml).join("")}
              </td>
            </tr>
            <tr>
              <td style="padding:14px 28px 28px;${FONT}font-size:15px;line-height:1.65;color:#3f3f46;">
                ${CLOSING[kind]
                  .map((line, index) => `<p style="${index === 0 ? "margin:0;padding-top:20px;border-top:1px solid #e4e4e7;" : "margin:14px 0 0;"}">${line}</p>`)
                  .join("")}
              </td>
            </tr>
          </table>
          <!--[if mso]>
          </td></tr></table>
          <![endif]-->
        </td>
      </tr>
    </table>
  </body>
</html>
`;
}

export function renderConsumptionAlertEmail(input: ConsumptionAlertEmailInput): ConsumptionAlertEmail {
  const { client, month, meters } = input;
  const kind = alertKind(meters);
  const subject = `Lūdzam pārbaudīt rādījumus, klients ${client.clientNumber}`;
  return {
    subject,
    text: [
      "Labdien!",
      "",
      `${RECEIVED} ${formatMonthLabel(month)}. ${REASON[kind]}`,
      "",
      `Klienta numurs: ${client.clientNumber}`,
      `Adrese: ${client.address}`,
      "",
      ...meters.map(
        ({ meter, previous, current, consumption }) =>
          `${formatMeterTypeLabel(meter)}, skaitītājs ${meter.number}: iepriekšējais ${formatReading(previous)}, iesniegtais ${formatReading(current)}, ${consumption < 0 ? "starpība" : "patēriņš"} ${formatReading(consumption)} m³`,
      ),
      "",
      ...CLOSING[kind],
    ].join("\n"),
    html: emailHtml(input, subject),
  };
}
