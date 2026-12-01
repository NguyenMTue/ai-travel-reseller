import { createClient } from "@supabase/supabase-js";

function readRuntimeEnv(key: string): string | undefined {
  const envMap = process.env as Record<string, string | undefined>;
  return envMap[key]?.trim() || undefined;
}

export function createAdminClient() {
  const supabaseUrl = readRuntimeEnv("NEXT_PUBLIC_SUPABASE_URL");
  const supabaseSecretKey =
    readRuntimeEnv("SUPABASE_SECRET_KEY") ??
    readRuntimeEnv("SUPABASE_SERVICE_ROLE_KEY") ??
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY") ??
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

  if (!supabaseUrl) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is not configured");
  }

  if (!supabaseSecretKey) {
    throw new Error(
      "SUPABASE_SECRET_KEY, SUPABASE_SERVICE_ROLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY is not configured",
    );
  }

  return createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}
