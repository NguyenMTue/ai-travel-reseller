const DISABLED_VALUES = new Set(["false", "0", "off", "no"]);

/**
 * Controls availability of `/preview/*` demo/testing routes.
 * Enabled by default (including staging/production demo environments) unless
 * explicitly disabled via `ENABLE_PREVIEW_ROUTES=false` or `NEXT_PUBLIC_ENABLE_PREVIEW=false`.
 */
export function isPreviewRoutesEnabled(
  env: Record<string, string | undefined> = process.env as Record<
    string,
    string | undefined
  >,
): boolean {
  const raw =
    env["ENABLE_PREVIEW_ROUTES"] ?? env["NEXT_PUBLIC_ENABLE_PREVIEW"];
  if (raw === undefined) return true;
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return true;
  return !DISABLED_VALUES.has(normalized);
}
