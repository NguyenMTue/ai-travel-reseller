const SUPABASE_AUTH_COOKIE_RE = /^sb-.+-auth-token(?:\.\d+)?(?:-user)?$/i;
const SUPABASE_PKCE_COOKIE_RE = /^sb-.+-code-verifier(?:\.\d+)?$/i;

const INVALID_REFRESH_TOKEN_CODES = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "invalid_refresh_token",
]);

const INVALID_REFRESH_TOKEN_MESSAGE_RE =
  /Invalid Refresh Token|Refresh Token Not Found/i;

/**
 * Matches Supabase session storage cookies (including chunked `.0`, `.1` and
 * split `-user` cookies) while excluding PKCE code-verifier cookies.
 */
export function isSupabaseAuthCookieName(name: string): boolean {
  return SUPABASE_AUTH_COOKIE_RE.test(name);
}

/**
 * Matches Supabase PKCE code-verifier cookies (fixed, per-flow, index, or chunked).
 */
export function isSupabasePkceCookieName(name: string): boolean {
  return SUPABASE_PKCE_COOKIE_RE.test(name);
}

/**
 * Returns true when at least one non-empty Supabase auth session cookie exists.
 */
export function hasSupabaseAuthCookie(
  cookies: ReadonlyArray<{ name: string; value?: string }>,
): boolean {
  return cookies.some(
    (cookie) => isSupabaseAuthCookieName(cookie.name) && Boolean(cookie.value),
  );
}

/**
 * Identifies Supabase Auth errors caused by missing, rotated, or already-used
 * refresh tokens.
 */
export function isInvalidRefreshTokenError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const record = error as { code?: unknown; message?: unknown };
  if (
    typeof record.code === "string" &&
    INVALID_REFRESH_TOKEN_CODES.has(record.code)
  ) {
    return true;
  }

  if (
    typeof record.message === "string" &&
    INVALID_REFRESH_TOKEN_MESSAGE_RE.test(record.message)
  ) {
    return true;
  }

  return false;
}

/**
 * Validates that runtime Supabase URL and public key are present and non-placeholder.
 */
export function hasRuntimeSupabaseConfig(url?: string, key?: string): boolean {
  return Boolean(
    url &&
      key &&
      !/your|placeholder|xxx|\.{3}|[<>]/i.test(`${url} ${key}`),
  );
}
