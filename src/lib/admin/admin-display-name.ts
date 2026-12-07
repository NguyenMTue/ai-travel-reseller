export const DEFAULT_ADMIN_DISPLAY_NAME = "Quản trị viên TravelLink (Super Admin)";

/**
 * Chuẩn hóa tên hiển thị Admin, chặn các chuỗi bị hỏng mã hóa UTF-8 (chứa `?` hoặc `\uFFFD`).
 */
export function sanitizeAdminDisplayName(
  rawName: unknown,
  fallback = DEFAULT_ADMIN_DISPLAY_NAME,
): string {
  if (typeof rawName !== "string") {
    return fallback;
  }
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.includes("\uFFFD") || trimmed.includes("?")) {
    return fallback;
  }
  return trimmed;
}
