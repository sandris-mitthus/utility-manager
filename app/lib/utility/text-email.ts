import type { MatchedEmailReading } from "@/app/lib/utility/match-parsed-email-readings";
import type { EmailInboxMessage } from "@/app/lib/utility/types";

export const TEXT_FORWARD_DEFAULT_BATCH_SIZE = 10;
export const TEXT_FORWARD_DEFAULT_INTERVAL_MINUTES = 15;
export const TEXT_FORWARD_MAX_BATCH_SIZE = 30;
export const TEXT_FORWARD_MAX_INTERVAL_MINUTES = 24 * 60;
export const TEXT_FORWARD_MAX_ATTEMPTS = 3;

/**
 * Vienīgais noteikums, kas šķir tekstu no rādījumiem: ja nevienu skaitli no e-pasta
 * nevar piesaistīt klienta skaitītājam, tas ir teksts, lai kas tajā būtu rakstīts.
 */
export function isTextEmail(
  message: Pick<EmailInboxMessage, "submissionImportedAt" | "bodyText">,
  matchedReadings: Array<Pick<MatchedEmailReading, "meterId">>,
): boolean {
  return (
    !message.submissionImportedAt &&
    Boolean(message.bodyText.trim()) &&
    !matchedReadings.some((match) => match.meterId)
  );
}
