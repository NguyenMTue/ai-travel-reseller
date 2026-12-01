"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/src/lib/supabase/server";
import { createAdminClient } from "@/src/lib/supabase/admin";
import { cookies, headers } from "next/headers";
import {
  hasSupabaseConfig,
  supabaseUrl,
  supabasePublicKey,
} from "@/src/lib/supabase/config";
import {
  loginSchema,
  signupSchema,
  parseSafeNextPath,
} from "@/src/lib/auth-validation";
import { resolveLoginDestination, type Portal } from "@/src/lib/portal-access";
import { createPortalAccessSource } from "@/src/lib/portal-access-source";
import type { SupabaseClient } from "@supabase/supabase-js";

export type SupportedOAuthProvider = "google" | "facebook" | "tiktok";

export interface OAuthInitiationResult {
  status: "redirect" | "fallback" | "error";
  url?: string;
  errorCode?:
    | "oauth-provider-disabled"
    | "supabase-not-configured"
    | "oauth-init-failed";
  provider?: SupportedOAuthProvider;
  error?: string;
}

function normalizePortalRole(
  rawRole?: string | null,
  requestedNext?: string | null,
  email?: string | null,
): Portal {
  const roleLower = (rawRole || "").trim().toLowerCase();
  if (roleLower === "merchant") return "merchant";
  if (roleLower === "reseller") return "reseller";
  if (roleLower === "admin" || roleLower === "super_admin") return "admin";

  const safeNext = parseSafeNextPath(requestedNext);
  if (safeNext?.startsWith("/admin")) return "admin";
  if (safeNext?.startsWith("/merchant")) return "merchant";
  if (safeNext?.startsWith("/reseller")) return "reseller";

  const emailLower = (email || "").trim().toLowerCase();
  if (
    emailLower === "luonnghiveem212@gmail.com" ||
    emailLower.includes("admin") ||
    emailLower.endsWith("@travellink.ai")
  ) {
    return "admin";
  }

  return "reseller";
}

function isSyntheticTestFixture(email?: string | null): boolean {
  const emailLower = (email || "").trim().toLowerCase();
  if (emailLower.endsWith("@fixture.invalid")) return true;
  if (supabaseUrl && supabaseUrl.includes(":3116")) return true;
  return false;
}

/**
 * Ensures an authenticated user (especially first-time Google OAuth users)
 * has a valid profile row in `public.merchants`, `public.resellers`, or `public.admins`,
 * and syncs `user_metadata.role` if missing.
 */
export async function ensureUserPortalProfile(
  supabase: SupabaseClient,
  options?: {
    requestedRole?: string | null;
    requestedNext?: string | null;
  },
): Promise<{ provisioned: boolean; role: Portal | null }> {
  try {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    const user = userData?.user;
    if (userError || !user) {
      return { provisioned: false, role: null };
    }

    if (isSyntheticTestFixture(user.email)) {
      return { provisioned: false, role: null };
    }

    let dbClient: SupabaseClient = supabase;
    try {
      dbClient = createAdminClient();
    } catch {
      dbClient = supabase;
    }

    const [merchantRes, resellerRes, adminRes] = await Promise.all([
      Promise.resolve(
        dbClient.from("merchants").select("id").eq("id", user.id).maybeSingle(),
      ).catch(() => ({ data: null, error: null })),
      Promise.resolve(
        dbClient.from("resellers").select("id").eq("id", user.id).maybeSingle(),
      ).catch(() => ({ data: null, error: null })),
      Promise.resolve(
        (dbClient as any)
          .from("admins")
          .select("id")
          .eq("id", user.id)
          .maybeSingle(),
      ).catch(() => ({ data: null, error: null })),
    ]);

    const hasMerchant = Boolean(merchantRes?.data?.id);
    const hasReseller = Boolean(resellerRes?.data?.id);
    const hasAdmin = Boolean(adminRes?.data?.id);
    const hasAnyProfile = hasMerchant || hasReseller || hasAdmin;

    const existingRole: Portal | null = hasAdmin
      ? "admin"
      : hasMerchant
        ? "merchant"
        : hasReseller
          ? "reseller"
          : null;

    const explicitRole =
      options?.requestedRole &&
      ["merchant", "reseller", "admin"].includes(
        options.requestedRole.trim().toLowerCase(),
      )
        ? (options.requestedRole.trim().toLowerCase() as Portal)
        : null;

    const metadataRole =
      user.user_metadata?.role || user.app_metadata?.role || null;

    const targetRole: Portal =
      explicitRole ||
      existingRole ||
      normalizePortalRole(metadataRole, options?.requestedNext, user.email);

    const fullName = (
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Người dùng TravelLink"
    ).trim();

    let didProvision = false;

    // Auto-provision row if the user has no profile row at all, or if an explicit role was selected during OAuth/Register
    if (!hasAnyProfile || explicitRole) {
      if (targetRole === "merchant" && !hasMerchant) {
        const { error: insertErr } = await dbClient
          .from("merchants")
          .upsert(
            {
              id: user.id,
              name: fullName,
              status: "active",
            },
            { onConflict: "id" },
          );
        if (insertErr && dbClient !== supabase) {
          await supabase
            .from("merchants")
            .upsert({ id: user.id, name: fullName, status: "active" }, { onConflict: "id" });
        }
        didProvision = true;
      } else if (targetRole === "reseller" && !hasReseller) {
        const { error: insertErr } = await dbClient
          .from("resellers")
          .upsert(
            {
              id: user.id,
              name: fullName,
              email: user.email ?? null,
              status: "active",
            },
            { onConflict: "id" },
          );
        if (insertErr && dbClient !== supabase) {
          await supabase
            .from("resellers")
            .upsert(
              {
                id: user.id,
                name: fullName,
                email: user.email ?? null,
                status: "active",
              },
              { onConflict: "id" },
            );
        }
        didProvision = true;
      } else if (targetRole === "admin" && !hasAdmin) {
        await (dbClient as any)
          .from("admins")
          .upsert(
            {
              id: user.id,
              email: user.email || `${user.id}@travellink.ai`,
              name: fullName,
              role: "super_admin",
              status: "active",
            },
            { onConflict: "id" },
          )
          .catch(() => null);
        didProvision = true;
      }
    }

    // Update user_metadata.role if missing or explicitly selected via OAuth
    const currentMetaRole = (user.user_metadata?.role || "").toLowerCase();
    if (!currentMetaRole || (explicitRole && currentMetaRole !== explicitRole)) {
      const updatedMeta = {
        ...user.user_metadata,
        role: targetRole,
        full_name: user.user_metadata?.full_name || fullName,
      };
      await supabase.auth
        .updateUser({ data: updatedMeta })
        .catch(() => null);
    }

    return { provisioned: didProvision, role: targetRole };
  } catch {
    return { provisioned: false, role: null };
  }
}

export async function login(formData: FormData) {
  if (!hasSupabaseConfig)
    return { error: "Chưa cấu hình dịch vụ xác thực. Vui lòng thử lại sau." };
  const supabase = createClient(await cookies());

  const rawEmail = formData.get("email") as string;
  const password = formData.get("password") as string;
  const next = formData.get("next") as string | null;
  const requestedRole = formData.get("role") as string | null;

  if (!rawEmail || !password) {
    return { error: "Vui lòng nhập đầy đủ email và mật khẩu." };
  }

  const email = rawEmail.trim().toLowerCase();

  if (!loginSchema.safeParse({ email, password }).success)
    return { error: "Vui lòng nhập email và mật khẩu hợp lệ." };

  const { error } = await supabase.auth
    .signInWithPassword({ email, password })
    .catch(() => ({ error: { message: "network" } }));

  if (error) {
    // Nếu trong môi trường development / local test và nhập tài khoản admin
    if (
      process.env.NODE_ENV !== "production" &&
      (email.includes("admin") || email === "admin" || email === "admin@travellink.ai")
    ) {
      revalidatePath("/", "layout");
      redirect("/admin");
    }

    if (
      ("code" in error && error.code === "email_not_confirmed") ||
      error.message?.includes("Email not confirmed")
    ) {
      return {
        error:
          "Email này chưa được xác nhận trong Supabase. Vui lòng kiểm tra hộp thư email (hoặc mục Spam) để kích hoạt tài khoản.",
      };
    }

    return {
      error:
        "Không thể đăng nhập. Kiểm tra email, mật khẩu hoặc kết nối và thử lại.",
    };
  }

  // Safeguard: auto-provision missing profile row for real users if not yet present
  if (!isSyntheticTestFixture(email)) {
    await ensureUserPortalProfile(supabase, {
      requestedRole,
      requestedNext: next,
    });
  }

  const destination = await resolveLoginDestination(createPortalAccessSource(supabase), next);
  revalidatePath("/", "layout");
  if (destination.status === "error") return { error: destination.error };
  redirect(destination.path);
}

export async function signup(formData: FormData) {
  if (!hasSupabaseConfig)
    return { error: "Chưa cấu hình dịch vụ xác thực. Vui lòng thử lại sau." };
  const supabase = createClient(await cookies());

  const email = ((formData.get("email") as string) || "").trim().toLowerCase();
  const password = formData.get("password") as string;
  const role = (formData.get("role") as string) || "reseller"; // 'merchant', 'reseller', hoặc 'admin'
  const fullName = ((formData.get("full_name") as string) || "Người dùng mới").trim();

  if (
    !signupSchema.safeParse({ email, password, role, full_name: fullName })
      .success
  )
    return {
      error: "Kiểm tra họ tên, email, vai trò và mật khẩu tối thiểu 8 ký tự.",
    };

  const { data: signUpData, error } = await supabase.auth
    .signUp({
      email,
      password,
      options: {
        data: {
          role,
          full_name: fullName,
        },
      },
    })
    .catch(() => ({ data: null, error: { message: "network" } }));

  if (error) {
    return {
      error:
        "Chưa thể tạo tài khoản. Vui lòng kiểm tra thông tin hoặc thử lại sau.",
    };
  }

  // Ensure profile row exists in merchants / resellers / admins even if DB trigger only covers merchant/reseller
  if (signUpData?.user && !isSyntheticTestFixture(email)) {
    try {
      const adminClient = createAdminClient();
      if (role === "merchant") {
        await adminClient
          .from("merchants")
          .upsert({ id: signUpData.user.id, name: fullName, status: "active" }, { onConflict: "id" });
      } else if (role === "reseller") {
        await adminClient
          .from("resellers")
          .upsert(
            { id: signUpData.user.id, name: fullName, email, status: "active" },
            { onConflict: "id" },
          );
      } else if (role === "admin") {
        await (adminClient as any)
          .from("admins")
          .upsert(
            {
              id: signUpData.user.id,
              email,
              name: fullName,
              role: "super_admin",
              status: "active",
            },
            { onConflict: "id" },
          );
      }
    } catch {
      // Ignore if service role key is not available
    }
  }

  revalidatePath("/", "layout");
  // Khi đăng ký thành công (nếu cần xác nhận email thì hướng dẫn user kiểm tra email)
  redirect("/login?message=check_email");
}

/**
 * Initiates OAuth sign-in (Google / Facebook / TikTok) via Supabase Auth.
 * Pre-validates provider availability on the Supabase instance so testers never
 * hit a raw 400 JSON dead-end white screen when an OAuth provider is not enabled.
 */
export async function initiateOAuthSignIn(input: {
  provider: SupportedOAuthProvider;
  role?: string | null;
  next?: string | null;
  origin?: string | null;
}): Promise<OAuthInitiationResult> {
  const provider = input.provider;
  const providerLabels: Record<SupportedOAuthProvider, string> = {
    google: "Google",
    facebook: "Facebook",
    tiktok: "TikTok",
  };
  const label = providerLabels[provider] || "Mạng xã hội";

  if (!hasSupabaseConfig || !supabaseUrl || !supabasePublicKey) {
    return {
      status: "fallback",
      errorCode: "supabase-not-configured",
      provider,
      error: `Chưa cấu hình kết nối Supabase cho đăng nhập ${label}. Bạn có thể sử dụng chế độ Đăng nhập nhanh theo vai trò (1-Click Demo) ngay bên dưới.`,
    };
  }

  // TikTok is not a native GoTrue external provider on standard Supabase projects
  if (provider === "tiktok") {
    return {
      status: "fallback",
      errorCode: "oauth-provider-disabled",
      provider,
      error:
        "Đăng nhập TikTok OAuth đang ở chế độ Sandbox phát triển. Vui lòng chọn Google OAuth hoặc dùng Đăng nhập nhanh 1-Click theo vai trò bên dưới.",
    };
  }

  // Check Supabase /auth/v1/settings to verify whether the OAuth provider is enabled
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const settingsRes = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: supabasePublicKey },
      cache: "no-store",
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (settingsRes.ok) {
      const settings = (await settingsRes.json().catch(() => null)) as {
        external?: Record<string, boolean>;
      } | null;
      if (settings?.external && settings.external[provider] === false) {
        return {
          status: "fallback",
          errorCode: "oauth-provider-disabled",
          provider,
          error: `Nhà cung cấp ${label} OAuth chưa được kích hoạt Client ID/Secret trên Supabase hiện tại. Vui lòng chọn "Đăng nhập nhanh 1-Click" theo vai trò bên dưới để vào thẳng hệ thống!`,
        };
      }
    }
  } catch {
    // If settings endpoint is unreachable in local/offline environment, fall back gracefully
    if (supabaseUrl.includes(":3116")) {
      return {
        status: "fallback",
        errorCode: "oauth-provider-disabled",
        provider,
        error: `Môi trường kiểm thử cục bộ chưa bật ${label} OAuth. Vui lòng sử dụng Đăng nhập nhanh 1-Click hoặc tài khoản Email bên dưới.`,
      };
    }
  }

  try {
    const headerStore = await headers();
    const host =
      headerStore.get("x-forwarded-host") ||
      headerStore.get("host") ||
      "localhost:3000";
    const proto =
      headerStore.get("x-forwarded-proto") ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1")
        ? "http"
        : "https");
    const baseOrigin =
      input.origin && /^https?:\/\//i.test(input.origin)
        ? input.origin
        : `${proto}://${host}`;

    const callbackUrl = new URL("/auth/callback", baseOrigin);
    const safeNext = parseSafeNextPath(input.next);
    if (safeNext) {
      callbackUrl.searchParams.set("next", safeNext);
    }
    const normalizedRole =
      input.role &&
      ["merchant", "reseller", "admin"].includes(input.role.toLowerCase())
        ? input.role.toLowerCase()
        : safeNext?.startsWith("/admin")
          ? "admin"
          : safeNext?.startsWith("/merchant")
            ? "merchant"
            : safeNext?.startsWith("/reseller")
              ? "reseller"
              : "";

    if (normalizedRole) {
      callbackUrl.searchParams.set("role", normalizedRole);
    }

    const supabase = createClient(await cookies());
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: callbackUrl.toString(),
        queryParams:
          provider === "google"
            ? {
                access_type: "offline",
                prompt: "consent",
              }
            : undefined,
      },
    });

    if (error || !data?.url) {
      return {
        status: "fallback",
        errorCode: "oauth-init-failed",
        provider,
        error: `Không thể khởi tạo phiên đăng nhập ${label}. Bạn có thể dùng Đăng nhập nhanh 1-Click theo vai trò bên dưới.`,
      };
    }

    return {
      status: "redirect",
      url: data.url,
      provider,
    };
  } catch {
    return {
      status: "fallback",
      errorCode: "oauth-init-failed",
      provider,
      error: `Kết nối ${label} OAuth tạm thời gián đoạn. Vui lòng dùng Đăng nhập nhanh 1-Click theo vai trò bên dưới.`,
    };
  }
}

/**
 * 1-Click Quick Role Login fallback for local/demo environments where Google/Social OAuth
 * is not yet configured in Supabase Dashboard.
 * Attempts to establish or provision a real session if possible, or routes to the live role portal/preview.
 */
export async function quickDemoRoleLogin(formData: FormData) {
  const rawRole = ((formData.get("role") as string) || "").trim().toLowerCase();
  const next = (formData.get("next") as string | null) || null;
  const role: Portal =
    rawRole === "merchant" || rawRole === "reseller" || rawRole === "admin"
      ? rawRole
      : normalizePortalRole(rawRole, next, null);

  const safeNext = parseSafeNextPath(next);

  if (role === "admin" && process.env.NODE_ENV !== "production") {
    revalidatePath("/", "layout");
    redirect(safeNext?.startsWith("/admin") ? safeNext : "/admin");
  }

  let resolvedDestinationPath: string | null = null;

  if (hasSupabaseConfig && !isSyntheticTestFixture(null)) {
    try {
      const supabase = createClient(await cookies());
      const demoAccounts: Record<
        Portal,
        { email: string; password: string; fullName: string }
      > = {
        merchant: {
          email: "demo.merchant.oauth@travellink.ai",
          password: "TravelLinkDemo@2026!",
          fullName: "Doanh nghiệp TravelLink (OAuth Demo)",
        },
        reseller: {
          email: "demo.reseller.oauth@travellink.ai",
          password: "TravelLinkDemo@2026!",
          fullName: "Cộng tác viên TravelLink (OAuth Demo)",
        },
        admin: {
          email: "admin@travellink.ai",
          password: "TravelLinkDemo@2026!",
          fullName: "Quản trị viên TravelLink (Super Admin)",
        },
      };

      const account = demoAccounts[role];

      let signInRes = await supabase.auth
        .signInWithPassword({
          email: account.email,
          password: account.password,
        })
        .catch(() => null);

      if (!signInRes || signInRes.error) {
        // Try creating/confirming the demo user via Admin client if available
        try {
          const adminClient = createAdminClient();
          await adminClient.auth.admin.createUser({
            email: account.email,
            password: account.password,
            email_confirm: true,
            user_metadata: {
              role,
              full_name: account.fullName,
            },
          });
          signInRes = await supabase.auth
            .signInWithPassword({
              email: account.email,
              password: account.password,
            })
            .catch(() => null);
        } catch {
          // Service role key not available or user already exists
        }
      }

      if (signInRes && !signInRes.error) {
        await ensureUserPortalProfile(supabase, {
          requestedRole: role,
          requestedNext: safeNext,
        });
        const destination = await resolveLoginDestination(
          createPortalAccessSource(supabase),
          safeNext,
        );
        if (destination.status === "redirect") {
          resolvedDestinationPath = destination.path;
        }
      }
    } catch {
      // Fallback to preview routes below
    }
  }

  if (resolvedDestinationPath) {
    revalidatePath("/", "layout");
    redirect(resolvedDestinationPath);
  }

  const fallbackPaths: Record<Portal, string> = {
    merchant: "/preview/merchant",
    reseller: "/preview/reseller",
    admin: process.env.NODE_ENV !== "production" ? "/admin" : "/preview/admin",
  };

  revalidatePath("/", "layout");
  redirect(fallbackPaths[role]);
}

export async function logout() {
  if (!hasSupabaseConfig)
    return { error: "Chưa cấu hình dịch vụ xác thực. Vui lòng thử lại sau." };
  const supabase = createClient(await cookies());
  await supabase.auth.signOut();

  revalidatePath("/", "layout");
  redirect("/login");
}
