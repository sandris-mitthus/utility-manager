import assert from "node:assert/strict";
import { renderConsumptionAlertEmail } from "../app/lib/utility/consumption-alert-design.ts";
import { parseMeterEmail } from "../app/lib/utility/parse-meter-email.ts";
import {
  consumptionLimitForClient,
  isBusinessClientName,
  isHighConsumption,
} from "../app/lib/utility/consumption-alert.ts";

for (const name of [
  "SIA Tests",
  'Tests, SIA',
  '"Tests" sia',
  'SIA"Tests"',
  "Sabiedrība ar ierobežotu atbildību Tests",
  "SABIEDRIBA AR IEROBEZOTU ATBILDIBU Tests",
]) {
  assert.equal(isBusinessClientName(name), true, name);
}
for (const name of ["", null, "Anastasia Teste", "Siaņina Teste", "AS Tests", "Testa pašvaldība"]) {
  assert.equal(isBusinessClientName(name), false, String(name));
}

const limits = { highConsumptionAlertM3: 30, highConsumptionAlertBusinessM3: 500 };
assert.equal(consumptionLimitForClient("SIA Tests", limits), 500);
assert.equal(consumptionLimitForClient("Jānis Tests", limits), 30);

assert.equal(isHighConsumption(29.999, 30), false);
assert.equal(isHighConsumption(30, 30), true);
assert.equal(isHighConsumption(31, 30), true);
assert.equal(isHighConsumption(31, 0), false);
assert.equal(isHighConsumption(null, 30), false);
// Klienta atbildē citēta HTML vēstule nedrīkst dot jaunus rādījumus.
const meter = (number, previous, current) => ({
  meter: { id: number, type: "cold_water", typeCode: "", number },
  previous,
  current,
  consumption: current - previous,
});
const high = meter("11223344", 100, 4750);
const lower = meter("55667788", 100, 90);
for (const [meters, reason] of [
  [[high], "Patēriņš ir neierasti liels"],
  [[high, meter("99887766", 5, 500)], "Patēriņš ir neierasti liels"],
  [[lower], "Rādījums ir mazāks par iepriekšējo"],
  [[high, lower], "citam rādījums ir mazāks par iepriekšējo"],
  [[lower, high], "citam rādījums ir mazāks par iepriekšējo"],
]) {
  const email = renderConsumptionAlertEmail({
    client: { clientNumber: "12345", address: "Testa <iela> 1" },
    month: "2026-12",
    meters,
  });
  assert.ok(email.text.includes(reason) && email.html.includes(reason), reason);
  for (const body of [email.text, email.html]) {
    assert.equal(body.includes("nekas nav jādara"), meters.includes(high));
    assert.ok(!body.includes("Ja rādījumā ir kļūda"));
    assert.ok(!body.includes("skaitītājs ir nomainīts"));
    assert.ok(!body.includes("noplūdes"));
  }
  assert.ok(meters.every((item) => email.html.includes(item.meter.number)));
  assert.ok(email.html.includes("Testa &lt;iela&gt; 1") && !email.html.includes("<iela>"));
  const htmlAsText = email.html
    .replace(/<!--[\s\S]*?-->|<style>[\s\S]*?<\/style>|<title>[\s\S]*?<\/title>/g, "")
    .replace(/<br \/>|<\/(?:p|td|tr|h1)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ");
  for (const quoted of [email.text, htmlAsText]) {
    const confirmed = parseMeterEmail(`Re: ${email.subject}`, `Viss pareizi.\n\n${quoted}`);
    assert.deepEqual([confirmed.clientNumber, confirmed.readings], ["12345", []]);
    const corrected = parseMeterEmail(`Re: ${email.subject}`, `11223344: 475\n\n${quoted}`);
    assert.deepEqual(corrected.readings.map((reading) => reading.currentValue), [475]);
  }
}
console.log("OK: consumption alert");
