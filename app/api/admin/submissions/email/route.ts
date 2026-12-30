import { NextRequest } from "next/server";
import { requireAdminRead } from "@/app/lib/auth/require-admin-mutation";
import { listImportedEmailInboxMessagesForClientMonth } from "@/app/lib/utility/email-inbox-repository";
import { getReadingMonthKey } from "@/app/lib/utility/reading-window";

const CLIENT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const auth = await requireAdminRead(request);
  if (!auth.ok) {
    return auth.response;
  }

  const clientId = request.nextUrl.searchParams.get("clientId")?.trim() ?? "";
  if (!CLIENT_ID_PATTERN.test(clientId)) {
    return Response.json(
      { success: false, message: "Nederīgs klienta identifikators." },
      { status: 400 },
    );
  }

  try {
    const emails = await listImportedEmailInboxMessagesForClientMonth(
      clientId,
      getReadingMonthKey(),
    );
    const originalEmails = emails.filter(
      (email) => !/^Rādījumi iesniegti\b/i.test(email.subject.trim()),
    );
    const visibleEmails = originalEmails.length > 0 ? originalEmails : emails;

    return Response.json({
      success: true,
      data: {
        emails: visibleEmails.map((email) => ({
          id: email.id,
          subject: email.subject,
          fromAddress: email.fromAddress,
          receivedAt: email.receivedAt,
          fetchedAt: email.fetchedAt,
          bodyText: email.bodyText,
        })),
      },
    });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Neizdevās ielādēt e-pastu.",
      },
      { status: 500 },
    );
  }
}
