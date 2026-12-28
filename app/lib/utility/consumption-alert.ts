import type { AdminContactSettings } from "@/app/lib/utility/types";

/** 0 = robeža izslēgta. */
export type ConsumptionLimits = Pick<
  AdminContactSettings,
  "highConsumptionAlertM3" | "highConsumptionAlertBusinessM3"
>;

const BUSINESS_NAME_PATTERN =
  /(?<![\p{L}\p{N}])sia(?![\p{L}\p{N}])|sabiedr[iī]b\p{L}*\s+ar\s+ierobe[zž]otu\s+atbild[iī]b/iu;

/** Juridiska persona ir klients, kura nosaukumā ir "SIA" kā atsevišķs vārds vai tā pilnais nosaukums. */
export function isBusinessClientName(name: string | null | undefined): boolean {
  return BUSINESS_NAME_PATTERN.test((name ?? "").normalize("NFC"));
}

export function consumptionLimitForClient(
  name: string | null | undefined,
  limits: ConsumptionLimits,
): number {
  return isBusinessClientName(name)
    ? limits.highConsumptionAlertBusinessM3
    : limits.highConsumptionAlertM3;
}

/** Vienīgā pārbaude sarkanajam izcēlumam un e-pastam: vienāds ar robežu vai lielāks. */
export function isHighConsumption(consumption: number | null, limitM3: number): boolean {
  return limitM3 > 0 && consumption !== null && consumption >= limitM3;
}
