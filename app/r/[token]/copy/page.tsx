import { readFileSync } from "node:fs";
import path from "node:path";
import { ClientDirectReadingPanel } from "@/app/components/client-direct-reading-panel";
import { ClientReplyCopyPanel } from "@/app/components/client-reply-copy-panel";
import { PublicStatusNotice } from "@/app/components/public-status-notice";
import { getPublicSiteOrigin } from "@/app/lib/settings/repository";
import { readableSupabaseError } from "@/app/lib/supabase/fetch";
import { isSupabaseAdminConfigured } from "@/app/lib/supabase/env";
import { buildClientReplyTextFromTemplate } from "@/app/lib/utility/client-reading-email";
import { buildClientReadingUrl } from "@/app/lib/utility/client-reading-url";
import { lookupPublicClientByTokenInDb } from "@/app/lib/utility/repository";

type ClientReadingCopyPageProps = {
  params: Promise<{ token: string }>;
};

function loadEmailDesign(): string {
  return readFileSync(path.join(process.cwd(), "email-design.html"), "utf8");
}

export default async function ClientReadingCopyPage({ params }: ClientReadingCopyPageProps) {
  const { token } = await params;

  if (!isSupabaseAdminConfigured()) {
    return (
      <PublicStatusNotice message="Sistēma nav konfigurēta. Pievienojiet Supabase vides mainīgos `.env.local` failā." />
    );
  }

  let lookupError: string | null = null;
  let lookup: Awaited<ReturnType<typeof lookupPublicClientByTokenInDb>> = null;

  try {
    lookup = await lookupPublicClientByTokenInDb(token);
  } catch (error) {
    lookupError = readableSupabaseError(error instanceof Error ? error.message : undefined);
  }

  if (lookupError) {
    return <PublicStatusNotice message={lookupError} />;
  }

  if (!lookup) {
    return (
      <main className="page">
        <ClientDirectReadingPanel
          initialLookup={null}
          initialError="Saite nav derīga vai klients nav atrasts."
        />
      </main>
    );
  }

  const replyText = buildClientReplyTextFromTemplate(loadEmailDesign(), {
    client: lookup.client,
    meters: lookup.meters,
  });
  const readingUrl = buildClientReadingUrl(token, await getPublicSiteOrigin());

  return (
    <main className="page">
      <ClientReplyCopyPanel replyText={replyText} readingUrl={readingUrl} />
    </main>
  );
}
