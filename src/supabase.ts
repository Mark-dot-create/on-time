import { createClient } from "@supabase/supabase-js";
import { supabaseConfig } from "./supabaseConfig";

// Only loaded when accounts are available (see accounts.ts). Stays signed in
// on this device, and picks up the sign-in from a password-reset email link.
export const supabase = createClient(
  supabaseConfig.url,
  supabaseConfig.publishableKey,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);
