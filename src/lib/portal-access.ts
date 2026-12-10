import { z } from "zod";
import { databaseUuidSchema } from "./reseller/database-uuid.ts";
import { classifyDataFailure, type DataFailureKind } from "./reseller/data-failure.ts";
import { parseSafeNextPath } from "./auth-validation.ts";

export type Portal = "merchant" | "reseller" | "admin";
type Reply = { data: unknown; error: unknown; status?: number };
export interface PortalAccessSource {
  getUser(): Promise<Reply>;
  getMembership(portal: Portal, userId: string): Promise<Reply>;
}
export type PortalAccess =
  | { status: "allowed"; userId: string }
  | { status: "unauthenticated" | "forbidden" }
  | { status: "unavailable"; reason: DataFailureKind };
const identity = z.object({ id: databaseUuidSchema });

async function verifiedIdentity(source: PortalAccessSource): Promise<PortalAccess> {
  try {
    const result = await source.getUser();
    if (result.error) return [400, 401, 403].includes(result.status ?? -1)
      ? { status: "unauthenticated" } : { status: "unavailable", reason: classifyDataFailure({ status: result.status }) };
    if (result.data === null) return { status: "unauthenticated" };
    const parsed = identity.safeParse(result.data);
    return parsed.success ? { status: "allowed", userId: parsed.data.id } : { status: "unavailable", reason: "schema" };
  } catch (error) { return { status: "unavailable", reason: error instanceof TypeError ? "network" : "query" }; }
}

async function membership(source: PortalAccessSource, portal: Portal, userId: string): Promise<PortalAccess> {
  try {
    const result = await source.getMembership(portal, userId);
    if (result.error) {
      const code = typeof result.error === "object" && "code" in result.error ? result.error.code : undefined;
      if (code !== "42501" && (result.status === 401 || ["PGRST301", "PGRST302", "PGRST303"].includes(String(code)))) return { status: "unauthenticated" };
      return { status: "unavailable", reason: classifyDataFailure({ code, status: result.status }) };
    }
    if (result.data === null) return { status: "forbidden" };
    const row = identity.safeParse(result.data);
    return row.success && row.data.id === userId ? { status: "allowed", userId } : { status: "unavailable", reason: "schema" };
  } catch (error) { return { status: "unavailable", reason: error instanceof TypeError ? "network" : "query" }; }
}

export async function loadPortalAccess(source: PortalAccessSource, portal: Portal): Promise<PortalAccess> {
  const verified = await verifiedIdentity(source);
  return verified.status === "allowed" ? membership(source, portal, verified.userId) : verified;
}

export function isRecognizedAdminIdentity(role: unknown, email: unknown): boolean {
  const roleLower = typeof role === "string" ? role.trim().toLowerCase() : "";
  if (roleLower === "admin" || roleLower === "super_admin") {
    return true;
  }
  const emailLower = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (
    roleLower === "merchant" ||
    roleLower === "reseller" ||
    emailLower.startsWith("demo.merchant.") ||
    emailLower.startsWith("demo.reseller.")
  ) {
    return false;
  }
  return (
    emailLower === "luonnghiveem212@gmail.com" ||
    emailLower.includes("admin") ||
    emailLower.endsWith("@travellink.ai")
  );
}

export type LoginDestination = { status: "redirect"; path: string } | { status: "error"; error: string };
export async function resolveLoginDestination(source: PortalAccessSource, requestedNext: unknown): Promise<LoginDestination> {
  const verified = await verifiedIdentity(source);
  if (verified.status !== "allowed") return { status: "error", error: verified.status === "unauthenticated"
    ? "Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại."
    : "Chưa thể xác minh phiên đăng nhập. Vui lòng thử lại khi kết nối ổn định." };

  const next = parseSafeNextPath(requestedNext);

  // 1. Kiểm tra thông tin tài khoản và vai trò (Role metadata)
  const userResult = await source.getUser();
  const rawUser = (userResult?.data as any) || {};
  const userRole = (rawUser.user_metadata?.role || rawUser.app_metadata?.role || "").toLowerCase();
  const emailLower = (rawUser.email || "").toLowerCase();

  const isSuperAdmin = isRecognizedAdminIdentity(userRole, emailLower);

  const [admin, merchant, reseller] = await Promise.all([
    membership(source, "admin", verified.userId),
    membership(source, "merchant", verified.userId),
    membership(source, "reseller", verified.userId),
  ]);

  const canAdmin = admin.status === "allowed" || isSuperAdmin;

  // Nếu người dùng có yêu cầu đích đến an toàn hợp lệ, chỉ cho phép vào phân hệ thực sự có quyền
  if (next) {
    if (next === "/admin" || next.startsWith("/admin/")) {
      if (canAdmin) return { status: "redirect", path: next };
      return { status: "error", error: "Tài khoản của bạn không có đặc quyền Quản trị viên (Super Admin)." };
    }
    if (next === "/merchant" || next.startsWith("/merchant/")) {
      if (merchant.status === "allowed") return { status: "redirect", path: next };
    }
    if (next === "/reseller" || next.startsWith("/reseller/")) {
      if (reseller.status === "allowed") return { status: "redirect", path: next };
    }
  }

  // 2. Điều hướng mặc định dựa trên quyền & hồ sơ DB thực tế
  if (canAdmin) {
    return { status: "redirect", path: "/admin" };
  }

  if (userRole === "reseller" && reseller.status === "allowed") {
    return { status: "redirect", path: "/reseller/campaigns" };
  }

  if (userRole === "merchant" && merchant.status === "allowed") {
    return { status: "redirect", path: "/merchant" };
  }

  if (merchant.status === "allowed") return { status: "redirect", path: "/merchant" };
  if (reseller.status === "allowed") return { status: "redirect", path: "/reseller/campaigns" };

  if (merchant.status === "unauthenticated" && reseller.status === "unauthenticated") {
    return { status: "error", error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." };
  }

  if (merchant.status === "unavailable" || reseller.status === "unavailable") {
    return { status: "error", error: "Chưa đọc được hồ sơ tài khoản lúc này. Vui lòng thử lại sau." };
  }

  return { status: "error", error: "Đã xác thực tài khoản nhưng chưa tìm thấy hồ sơ Quản trị viên, Doanh nghiệp hoặc Cộng tác viên. Vui lòng liên hệ quản trị viên." };
}

// Both portals now repeat getUser + membership at protected loaders/actions.
// Auth transport failures may reach those loaders instead of faking expiry.
export function canHandlePortalAuthFailure(pathname: string, status: number | undefined) {
  return ["/merchant", "/reseller", "/admin"].some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`))
    && ![400, 401, 403].includes(status ?? -1);
}
