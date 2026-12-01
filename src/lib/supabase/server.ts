import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { supabaseUrl, supabasePublicKey as supabaseKey } from "./config";

function readRuntimeEnv(key: string): string | undefined {
  const envMap = process.env as Record<string, string | undefined>;
  return envMap[key]?.trim() || undefined;
}

export const createClient = (cookieStore: Awaited<ReturnType<typeof cookies>>) => {
  const resolvedUrl = readRuntimeEnv("NEXT_PUBLIC_SUPABASE_URL") || supabaseUrl;
  const resolvedKey =
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") ||
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY") ||
    supabaseKey;

  return createServerClient(
    resolvedUrl!,
    resolvedKey!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
          } catch {
            // The `setAll` method was called from a Server Component.
            // This can be ignored if you have middleware refreshing
            // user sessions.
          }
        },
      },
    },
  );
};