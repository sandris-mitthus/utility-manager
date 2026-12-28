import { enrichParsedEmailWithClientMeters } from "../app/lib/utility/match-parsed-email-readings.ts";
import { parseMeterEmail } from "../app/lib/utility/parse-meter-email.ts";
import { isTextEmail } from "../app/lib/utility/text-email.ts";

const client = { id: "c1", clientNumber: "1234", address: "Testa 1", meterIds: [] };
const meters = [
  { id: "m1", number: "12345678", type: "cold_water", clientId: "c1", location: "Virtuve", previousReading: 800, baselineReading: 800 },
];

function check(name, body, expected, options = {}) {
  const parsed = options.parsed ?? parseMeterEmail("Re: Lūdzam nodot skaitītāju rādījumus", body);
  const matched = enrichParsedEmailWithClientMeters(
    parsed,
    "client" in options ? options.client : client,
    meters,
  ).matchedReadings;
  const actual = isTextEmail({ submissionImportedAt: options.importedAt ?? null, bodyText: body }, matched);
  if (actual !== expected) {
    process.exitCode = 1;
    console.log(`FAIL: ${name} -> isTextEmail ${actual}`);
  }
}

check("rādījums ar skaitītāja numuru", "Klienta numurs: 1234\nAukstais ūdens (AU01 - 12345678): 802,375", false);
check("rādījums ar veidu", "Klienta numurs: 1234\nAukstais ūdens: 802,375", false);
check("jau ielikts", "Klienta numurs: 1234\nPaldies!", false, { importedAt: "2026-01-01T00:00:00Z" });
check("tukšs", " ", false);
check("tikai teksts", "Labdien! Lūdzu atsūtiet rēķinu.", true, { client: null });
check("teksts ar klienta numuru", "Klienta numurs: 1234\nLūdzu atsūtiet rēķinu.", true);
check("paraksts vienā rindā", "Rādījumus iesniedzu. Klienta numurs: 1234 Ar cieņu, Vārds Mob.: 2 0 000 000 E-pasts: vards@example.lv", true);
check("skaitlis, klients nav atrasts", "Klienta numurs: 9999\nAukstais ūdens: 802", true, { client: null });
// Arī ja parsētājs kādreiz kļūdaini atrod skaitli, bez skaitītāja tas paliek teksts.
check("kļūdaini atrasts skaitlis", "Klienta numurs: 1234 Mob.: 2 6", true, {
  parsed: { clientNumber: "1234", readings: [{ label: "Mob.", currentValue: 2.6, meterNumber: "99999999" }], warnings: [], confidence: "medium" },
});

if (!process.exitCode) {
  console.log("OK");
}
