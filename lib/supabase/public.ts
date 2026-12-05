import { createClient } from "@supabase/supabase-js";

/**
 * Server-side client using the project's public key only.
 * Used by /api/mcp to call security-definer functions (mcp_authenticate)
 * without exposing any privileged key to the browser.
 */
function requireEnv(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(`Missing ${name} in server environment.`);
  }

  return value;
}

export const publicSupabase = createClient(
  requireEnv(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    "NEXT_PUBLIC_SUPABASE_URL",
  ),
  requireEnv(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  ),
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  },
);
