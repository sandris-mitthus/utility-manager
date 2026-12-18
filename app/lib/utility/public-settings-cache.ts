import { unstable_cache } from "next/cache";
import { loadPublicContactSettings } from "@/app/lib/utility/repository";

export const PUBLIC_CONTACT_SETTINGS_CACHE_TAG = "public-contact-settings";

/** Publiskie kontakti mainās reti. Minūti turam kešā, lai sākumlapa negaida Supabase katru reizi. */
export const loadCachedPublicContactSettings = unstable_cache(
  async () => loadPublicContactSettings(),
  [PUBLIC_CONTACT_SETTINGS_CACHE_TAG],
  { revalidate: 60, tags: [PUBLIC_CONTACT_SETTINGS_CACHE_TAG] },
);
