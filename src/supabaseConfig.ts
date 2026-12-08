/**
 * From Supabase: Project Settings → API Keys. Both are public by design (they
 * ship to every browser that opens the app); Mark's data is protected by the
 * row-level security rules in supabase/migrations. Never put the secret
 * (service_role) key here.
 */
export const supabaseConfig = {
  url: "https://kljpwgevysqmmzqfrery.supabase.co",
  publishableKey: "sb_publishable_vvxMFXtM2HxpbPisM0JBHA_zG7_6h9G",
};

/** False until the settings above are filled in; the app then works without accounts. */
export const accountsAvailable =
  supabaseConfig.url !== "" && supabaseConfig.publishableKey !== "";
