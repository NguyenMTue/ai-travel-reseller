import { NextResponse } from "next/server";
import { createClient } from "@/src/lib/supabase/server";
import { cookies } from "next/headers";
import { resolveLoginDestination } from "@/src/lib/portal-access";
import { createPortalAccessSource } from "@/src/lib/portal-access-source";
import { ensureUserPortalProfile } from "@/app/actions/auth";
import { getPublicOrigin } from "@/src/lib/public-origin";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = getPublicOrigin(request);

  // Code dùng để xác thực email hoặc OAuth (PKCE)
  const code = searchParams.get("code");
  // Route redirect tới sau khi xác thực thành công
  const next = searchParams.get("next");
  // Vai trò được chọn khi đăng ký qua OAuth (chỉ cho phép merchant hoặc reseller)
  const rawRole = searchParams.get("role");
  const safeRole =
    rawRole === "merchant" || rawRole === "reseller" ? rawRole : null;
  // Lỗi trả về trực tiếp từ OAuth Provider / Supabase GoTrue
  const oauthError = searchParams.get("error");
  const oauthErrorDescription = searchParams.get("error_description") || "";

  const buildLoginErrorUrl = (errorKey: string) => {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("error", errorKey);
    if (next) loginUrl.searchParams.set("next", next);
    if (safeRole) loginUrl.searchParams.set("role", safeRole);
    return loginUrl.toString();
  };

  if (oauthError) {
    const isProviderDisabled =
      /unsupported provider|provider is not enabled/i.test(
        oauthErrorDescription,
      ) || oauthError === "unsupported_provider";
    const isAccessDenied = oauthError === "access_denied";

    return NextResponse.redirect(
      buildLoginErrorUrl(
        isProviderDisabled
          ? "oauth-provider-disabled"
          : isAccessDenied
            ? "oauth-access-denied"
            : "auth-callback-failed",
      ),
    );
  }

  if (code) {
    const supabase = createClient(await cookies());
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      // Tự động khởi tạo hồ sơ Doanh nghiệp / Cộng tác viên cho người dùng OAuth lần đầu
      const ensured = await ensureUserPortalProfile(supabase, {
        requestedRole: safeRole,
        requestedNext: next,
      });

      const effectiveNext =
        safeRole && ensured.role === "reseller"
          ? next?.startsWith("/reseller")
            ? next
            : "/reseller/campaigns"
          : safeRole && ensured.role === "merchant"
            ? next?.startsWith("/merchant")
              ? next
              : "/merchant"
            : next;

      const destination = await resolveLoginDestination(
        createPortalAccessSource(supabase),
        effectiveNext,
      );
      if (destination.status === "redirect") {
        return NextResponse.redirect(new URL(destination.path, origin));
      }
      return NextResponse.redirect(
        buildLoginErrorUrl("portal-access-unavailable"),
      );
    }
  }

  // Nếu có lỗi xác thực hoặc không có code, chuyển về trang đăng nhập kèm mã lỗi rõ ràng
  return NextResponse.redirect(buildLoginErrorUrl("auth-callback-failed"));
}
