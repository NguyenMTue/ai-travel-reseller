import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

import { supabaseUrl, supabasePublicKey as supabaseKey } from "./config.ts";
import { canHandlePortalAuthFailure } from "../portal-access.ts";
import {
  hasRuntimeSupabaseConfig,
  hasSupabaseAuthCookie,
  isInvalidRefreshTokenError,
  isSupabaseAuthCookieName,
  isSupabasePkceCookieName,
} from "./auth-cookies.ts";
import {
  getPortalFromPath,
  resolveCrossPortalDecision,
  type PortalRole,
} from "./portal-rbac.ts";

// Các route yêu cầu đăng nhập (Merchant / Reseller / Admin Portal)
const PROTECTED_PREFIXES = ["/merchant", "/reseller", "/admin"];

function readRuntimeEnv(key: string): string | undefined {
  const envMap = process.env as Record<string, string | undefined>;
  return envMap[key]?.trim() || undefined;
}

/**
 * Copies cookie mutations (refreshed tokens or expired cookie deletions) from a
 * Supabase middleware response onto a redirect/rewrite response so the browser
 * never retains stale single-use refresh tokens.
 */
export function copyResponseCookies(
  from: NextResponse,
  to: NextResponse,
): NextResponse {
  for (const cookie of from.cookies.getAll()) {
    to.cookies.set(cookie);
  }
  return to;
}

/**
 * Refresh Supabase Auth session cho mỗi request (dùng trong proxy.ts – Next.js 16)
 * và chuyển hướng về /login nếu truy cập route được bảo vệ khi chưa đăng nhập.
 */
export const updateSession = async (request: NextRequest) => {
  let supabaseResponse = NextResponse.next({ request });
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  // Let /auth/callback exchange its PKCE code before session refresh touches cookies.
  if (pathname === "/auth/callback" && request.nextUrl.searchParams.has("code")) {
    return supabaseResponse;
  }

  const buildLoginRedirectUrl = () => {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return url;
  };

  const resolvedUrl = readRuntimeEnv("NEXT_PUBLIC_SUPABASE_URL") || supabaseUrl;
  const resolvedKey =
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") ||
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY") ||
    supabaseKey;
  const configured = hasRuntimeSupabaseConfig(resolvedUrl, resolvedKey);

  // Public UI remains reviewable without credentials; protected portals stay closed.
  if (!configured) {
    if (isProtected) {
      return NextResponse.redirect(buildLoginRedirectUrl());
    }
    return supabaseResponse;
  }

  const incomingAuthCookies = request.cookies
    .getAll()
    .filter((cookie) => isSupabaseAuthCookieName(cookie.name));
  const hasAuthCookie = hasSupabaseAuthCookie(incomingAuthCookies);

  if (!hasAuthCookie) {
    if (!isProtected) {
      return supabaseResponse;
    }
    if (pathname.startsWith("/admin") && process.env.NODE_ENV !== "production") {
      return supabaseResponse;
    }
    return NextResponse.redirect(buildLoginRedirectUrl());
  }

  const pendingCookies = new Map<
    string,
    { value: string; options?: CookieOptions }
  >();
  const rebuildResponse = () => {
    supabaseResponse = NextResponse.next({ request });
    for (const [name, { value, options }] of pendingCookies) {
      supabaseResponse.cookies.set(name, value, options);
    }
  };

  const supabase = createServerClient(resolvedUrl!, resolvedKey!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        let changed = false;
        for (const { name, value, options } of cookiesToSet) {
          const isClearing = !value || options?.maxAge === 0;
          if (isClearing && isSupabasePkceCookieName(name)) {
            continue;
          }
          changed = true;
          if (isClearing) {
            request.cookies.delete(name);
          } else {
            request.cookies.set(name, value);
          }
          pendingCookies.set(name, { value, options });
        }
        if (changed) {
          rebuildResponse();
        }
      },
    },
  });

  // KHÔNG chèn logic nào giữa createServerClient và getUser() – dễ gây mất session ngẫu nhiên.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser().catch(() => ({
    data: { user: null },
    error: { status: 0, code: undefined, message: undefined },
  }));

  if (authError && isInvalidRefreshTokenError(authError)) {
    for (const { name } of incomingAuthCookies) {
      request.cookies.delete(name);
      const existing = pendingCookies.get(name);
      const alreadyClearing =
        existing && (!existing.value || existing.options?.maxAge === 0);
      if (!alreadyClearing) {
        pendingCookies.set(name, {
          value: "",
          options: { path: "/", maxAge: 0 },
        });
      }
    }
    rebuildResponse();
  }

  // A transport/service failure is not proof that a session has expired.
  // Protected leaf loaders still fail closed and show the sanitized error.
  const authStatus =
    authError && "status" in authError && typeof authError.status === "number"
      ? authError.status
      : isInvalidRefreshTokenError(authError)
        ? 400
        : undefined;
  const requiresLogin =
    !authError || !canHandlePortalAuthFailure(pathname, authStatus);

  if (!user && isProtected && requiresLogin) {
    // Trong môi trường development: cho phép truy cập /admin trực tiếp (app/admin/layout.tsx có fallback Super Admin)
    if (pathname.startsWith("/admin") && process.env.NODE_ENV !== "production") {
      return supabaseResponse;
    }
    const redirectResponse = NextResponse.redirect(buildLoginRedirectUrl());
    return copyResponseCookies(supabaseResponse, redirectResponse);
  }

  const portalTarget = getPortalFromPath(pathname);
  if (
    user &&
    portalTarget &&
    !(portalTarget.portal === "admin" && process.env.NODE_ENV !== "production")
  ) {
    const appRole = String(user.app_metadata?.role ?? "").toLowerCase();
    const hasAdminAppRole = appRole === "admin" || appRole === "super_admin";

    const checkPortal = async (
      portal: PortalRole,
    ): Promise<{ ok: boolean; allowed: boolean }> => {
      try {
        if (portal === "admin") {
          const { data, error } = await supabase
            .from("admins")
            .select("id, status")
            .eq("id", user.id)
            .maybeSingle();
          if (!error) {
            return {
              ok: true,
              allowed:
                Boolean(data?.id === user.id && data.status !== "suspended") ||
                hasAdminAppRole,
            };
          }
          const code =
            typeof error === "object" && "code" in error
              ? String((error as { code?: unknown }).code ?? "")
              : "";
          if (code === "42501" || code === "42P01" || code === "PGRST205") {
            return { ok: true, allowed: hasAdminAppRole };
          }
          return { ok: false, allowed: false };
        }

        const table = portal === "merchant" ? "merchants" : "resellers";
        const { data, error } = await supabase
          .from(table)
          .select("id")
          .eq("id", user.id)
          .maybeSingle();
        if (error) {
          return { ok: false, allowed: false };
        }
        return { ok: true, allowed: Boolean(data?.id === user.id) };
      } catch {
        return { ok: false, allowed: false };
      }
    };

    const requestedMembership = await checkPortal(portalTarget.portal);
    if (requestedMembership.ok && !requestedMembership.allowed) {
      if (portalTarget.isApi) {
        const forbiddenResponse = NextResponse.json(
          {
            success: false,
            error:
              portalTarget.portal === "merchant"
                ? "Tài khoản không có quyền truy cập API Doanh nghiệp (Merchant)."
                : "Tài khoản không có quyền truy cập API Cộng tác viên (Reseller).",
            code: "FORBIDDEN",
          },
          { status: 403, headers: { "Cache-Control": "private, no-store" } },
        );
        return copyResponseCookies(supabaseResponse, forbiddenResponse);
      }

      const [merchantCheck, resellerCheck, adminCheck] = await Promise.all([
        portalTarget.portal === "merchant"
          ? Promise.resolve({ ok: true, allowed: false })
          : checkPortal("merchant"),
        portalTarget.portal === "reseller"
          ? Promise.resolve({ ok: true, allowed: false })
          : checkPortal("reseller"),
        portalTarget.portal === "admin"
          ? Promise.resolve({ ok: true, allowed: false })
          : checkPortal("admin"),
      ]);

      const decision = resolveCrossPortalDecision({
        requestedPortal: portalTarget.portal,
        isApi: false,
        hasMerchant: merchantCheck.allowed,
        hasReseller: resellerCheck.allowed,
        hasAdmin: adminCheck.allowed,
      });

      if (decision.action === "redirect") {
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = decision.destination;
        redirectUrl.search = "";
        return copyResponseCookies(
          supabaseResponse,
          NextResponse.redirect(redirectUrl),
        );
      }
    }
  }

  // Phải trả về supabaseResponse để cookie session mới được gửi về trình duyệt.
  return supabaseResponse;
};
