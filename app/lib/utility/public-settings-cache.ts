import { unstable_cache } from "next/cache";
import { loadPublicFaqItems } from "@/app/lib/utility/faq-repository";
import { loadPublicContactSettings } from "@/app/lib/utility/repository";

export const PUBLIC_CONTACT_SETTINGS_CACHE_TAG = "public-contact-settings";
export const PUBLIC_FAQ_CACHE_TAG = "public-faq";

/** Publiskie kontakti mainās reti. Minūti turam kešā, lai sākumlapa negaida Supabase katru reizi. */
export const loadCachedPublicContactSettings = unstable_cache(
  async () => loadPublicContactSettings(),
  [PUBLIC_CONTACT_SETTINGS_CACHE_TAG],
  { revalidate: 60, tags: [PUBLIC_CONTACT_SETTINGS_CACHE_TAG] },
);

export const loadCachedPublicFaqItems = unstable_cache(
  async () => loadPublicFaqItems(),
  [PUBLIC_FAQ_CACHE_TAG],
  { revalidate: 60, tags: [PUBLIC_FAQ_CACHE_TAG] },
);
