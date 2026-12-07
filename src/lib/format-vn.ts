export const VN_TIMEZONE = "Asia/Ho_Chi_Minh";

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseValidDate(
  input: string | number | Date | null | undefined,
): Date | null {
  if (input === null || input === undefined) {
    return null;
  }
  if (typeof input === "string" && input.trim().length === 0) {
    return null;
  }
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Formats a date deterministically in `Asia/Ho_Chi_Minh` (`vi-VN`, `DD/MM/YYYY`).
 * Date-only `YYYY-MM-DD` strings preserve calendar components without shifting across UTC boundaries.
 */
export function formatDateVN(
  input: string | number | Date | null | undefined,
  fallback = "—",
): string {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return fallback;
    if (DATE_ONLY_RE.test(trimmed)) {
      return `${trimmed.slice(8, 10)}/${trimmed.slice(5, 7)}/${trimmed.slice(0, 4)}`;
    }
  }

  const date = parseValidDate(input);
  if (!date) {
    return typeof input === "string" && input.trim() ? input.trim() : fallback;
  }

  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

/**
 * Formats a time deterministically in `Asia/Ho_Chi_Minh` (`vi-VN`, 24-hour clock).
 */
export function formatTimeVN(
  input: string | number | Date | null | undefined,
  options?: { includeSeconds?: boolean },
  fallback = "",
): string {
  const date = parseValidDate(input);
  if (!date) {
    return fallback;
  }

  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    ...(options?.includeSeconds ? { second: "2-digit" } : {}),
    hour12: false,
  }).format(date);
}

/**
 * Formats a full date-time deterministically in `Asia/Ho_Chi_Minh` (`vi-VN`).
 */
export function formatDateTimeVN(
  input: string | number | Date | null | undefined,
  fallback = "—",
): string {
  const date = parseValidDate(input);
  if (!date) {
    return typeof input === "string" && input.trim() ? input.trim() : fallback;
  }

  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  }).format(date);
}

/**
 * Returns `YYYY-MM-DD` in `Asia/Ho_Chi_Minh` regardless of server/browser OS timezone.
 */
export function formatIsoDateVN(date: Date = new Date()): string {
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat("en-CA", {
    timeZone: VN_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
