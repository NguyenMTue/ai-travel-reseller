"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import {
  Eye,
  EyeOff,
  ArrowRight,
  LoaderCircle,
  Building2,
  Users,
  ShieldCheck,
  Sparkles,
  AlertCircle,
} from "lucide-react";
import {
  login,
  signup,
  initiateOAuthSignIn,
  quickDemoRoleLogin,
  type SupportedOAuthProvider,
} from "@/app/actions/auth";

const URL_ERROR_MESSAGES: Record<string, string> = {
  "auth-callback-failed":
    "Xác thực OAuth chưa hoàn tất hoặc mã phiên đã hết hạn. Vui lòng thử lại hoặc sử dụng Đăng nhập nhanh 1-Click bên dưới.",
  "portal-access-unavailable":
    "Đã xác thực tài khoản nhưng chưa tìm thấy hoặc chưa thể khởi tạo hồ sơ phân hệ. Vui lòng chọn đúng vai trò bên dưới và thử lại.",
  "oauth-provider-disabled":
    "Đăng nhập mạng xã hội (Google / Facebook / TikTok) chưa được bật Client ID trên Supabase hiện tại. Bạn có thể dùng Đăng nhập nhanh 1-Click theo vai trò ngay bên dưới!",
  "oauth-access-denied":
    "Bạn đã hủy hoặc từ chối cấp quyền đăng nhập từ tài khoản mạng xã hội. Vui lòng thử lại hoặc đăng nhập bằng Email.",
};

function resolveDefaultRole(
  initialRole?: string,
  next?: string,
): "merchant" | "reseller" | "admin" {
  const normalized = (initialRole || "").trim().toLowerCase();
  if (normalized === "reseller") return "reseller";
  if (normalized === "admin") return "admin";
  if (normalized === "merchant") return "merchant";
  if (next?.startsWith("/admin")) return "admin";
  if (next?.startsWith("/reseller")) return "reseller";
  return "merchant";
}

function GoogleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.58-1.14 2.92-2.4 3.82v3.18h3.86c2.26-2.09 3.56-5.17 3.56-9.24z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3.18c-1.08.72-2.45 1.16-4.07 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.29C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.11c-.24-.72-.38-1.49-.38-2.11s.14-1.39.38-2.11V6.6H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.4l3.99-3.29z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.6l3.99 3.29c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#1877F2"
        d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"
      />
    </svg>
  );
}

function TikTokIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"
      />
    </svg>
  );
}

export function AuthForm({
  mode,
  configured,
  next,
  checkEmail,
  initialRole,
  initialError,
}: {
  mode: "login" | "register";
  configured: boolean;
  next: string;
  checkEmail?: boolean;
  initialRole?: string;
  initialError?: string;
}) {
  const register = mode === "register";
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [selectedRole, setSelectedRole] = useState<
    "merchant" | "reseller" | "admin"
  >(() => resolveDefaultRole(initialRole, next));
  const [oauthNotice, setOauthNotice] = useState<string>(() =>
    initialError === "oauth-provider-disabled"
      ? URL_ERROR_MESSAGES["oauth-provider-disabled"]
      : "",
  );
  const [showQuickFallback, setShowQuickFallback] = useState<boolean>(
    () =>
      !configured ||
      initialError === "oauth-provider-disabled" ||
      initialError === "auth-callback-failed" ||
      initialError === "portal-access-unavailable",
  );
  const [pending, startTransition] = useTransition();
  const [oauthPendingProvider, setOauthPendingProvider] =
    useState<SupportedOAuthProvider | null>(null);
  const [quickRolePending, setQuickRolePending] = useState<
    "merchant" | "reseller" | "admin" | null
  >(null);

  const urlErrorMessage =
    initialError && initialError !== "oauth-provider-disabled"
      ? URL_ERROR_MESSAGES[initialError] ||
        "Đã xảy ra lỗi trong quá trình xác thực. Vui lòng kiểm tra lại hoặc thử phương thức đăng nhập khác."
      : "";

  function submit(formData: FormData) {
    setError("");
    setOauthNotice("");
    if (
      register &&
      formData.get("password") !== formData.get("confirm_password")
    ) {
      setError("Mật khẩu xác nhận chưa khớp. Vui lòng kiểm tra lại.");
      return;
    }
    startTransition(async () => {
      const result = await (register ? signup(formData) : login(formData));
      if (result?.error) setError(result.error);
    });
  }

  async function handleOAuthClick(provider: SupportedOAuthProvider) {
    setError("");
    setOauthNotice("");
    setOauthPendingProvider(provider);

    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : undefined;
      const result = await initiateOAuthSignIn({
        provider,
        role: selectedRole,
        next,
        origin,
      });

      if (result.status === "redirect" && result.url) {
        window.location.assign(result.url);
        return;
      }

      setOauthPendingProvider(null);
      setShowQuickFallback(true);
      if (result.error) {
        setOauthNotice(result.error);
      }
    } catch {
      setOauthPendingProvider(null);
      setShowQuickFallback(true);
      setOauthNotice(
        "Không thể kết nối tới cổng OAuth lúc này. Bạn có thể dùng Đăng nhập nhanh 1-Click theo vai trò ngay bên dưới.",
      );
    }
  }

  function handleQuickDemoLogin(role: "merchant" | "reseller" | "admin") {
    setError("");
    setQuickRolePending(role);
    const fd = new FormData();
    fd.set("role", role);
    if (next) fd.set("next", next);

    startTransition(async () => {
      try {
        await quickDemoRoleLogin(fd);
      } finally {
        setQuickRolePending(null);
      }
    });
  }

  const isAnyBusy =
    pending || oauthPendingProvider !== null || quickRolePending !== null;

  return (
    <>
      <div className="auth-heading">
        <p className="eyebrow">
          {register ? "BẮT ĐẦU HÀNH TRÌNH" : "CHÀO MỪNG BẠN TRỞ LẠI"}
        </p>
        <h1>{register ? "Kết nối từ hôm nay." : "Đăng nhập"}</h1>
        <p>
          {register
            ? "Tạo tài khoản và mở ra những cơ hội mới."
            : "Tiếp tục hành trình của bạn cùng TravelLink AI."}
        </p>
      </div>
      {!configured && (
        <div className="notice" role="status">
          Giao diện đang ở bản xem trước. Đăng nhập và đăng ký sẽ khả dụng khi
          cấu hình Supabase hoàn tất.
        </div>
      )}
      {checkEmail && (
        <div className="notice success" role="status">
          Đăng ký đã được tiếp nhận. Vui lòng kiểm tra email để xác nhận tài
          khoản trước khi đăng nhập.
        </div>
      )}
      {urlErrorMessage && (
        <div
          className="notice auth-url-error"
          role="alert"
          style={{
            borderLeft: "4px solid var(--danger)",
            background: "#fef2f2",
            color: "#991b1b",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: "8px" }}>
            <AlertCircle size={16} style={{ marginTop: "2px", flexShrink: 0 }} />
            <span>{urlErrorMessage}</span>
          </div>
        </div>
      )}
      {next?.startsWith("/admin") && (
        <div
          className="notice"
          role="status"
          style={{
            borderLeftColor: "#2563eb",
            background: "#eff6ff",
            color: "#1d4ed8",
          }}
        >
          🛡️ Đang đăng nhập vào Phân hệ Quản trị Vận hành (Back-Office Super
          Admin)
        </div>
      )}
      <form action={submit} className="auth-form">
        <input type="hidden" name="next" value={next || ""} />
        {register && (
          <>
            <fieldset
              className="role-options"
              style={{ gridTemplateColumns: "repeat(3, 1fr)" }}
            >
              <legend>Bạn muốn tham gia với vai trò nào?</legend>
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: "4px",
                  padding: "10px 4px",
                }}
              >
                <input
                  type="radio"
                  name="role"
                  value="merchant"
                  checked={selectedRole === "merchant"}
                  onChange={() => setSelectedRole("merchant")}
                />
                <Building2 size={18} />
                <span>Doanh nghiệp</span>
              </label>
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: "4px",
                  padding: "10px 4px",
                }}
              >
                <input
                  type="radio"
                  name="role"
                  value="reseller"
                  checked={selectedRole === "reseller"}
                  onChange={() => setSelectedRole("reseller")}
                />
                <Users size={18} />
                <span>Cộng tác viên</span>
              </label>
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: "4px",
                  padding: "10px 4px",
                }}
              >
                <input
                  type="radio"
                  name="role"
                  value="admin"
                  checked={selectedRole === "admin"}
                  onChange={() => setSelectedRole("admin")}
                />
                <ShieldCheck size={18} />
                <span>Quản trị viên</span>
              </label>
            </fieldset>
            <label className="field" htmlFor="full_name">
              Họ và tên
              <input
                className="input"
                id="full_name"
                name="full_name"
                autoComplete="name"
                placeholder="Nguyễn Minh Anh"
                required
                maxLength={100}
              />
            </label>
          </>
        )}
        <label className="field" htmlFor="email">
          Email
          <input
            className="input"
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="ban@example.com"
            required
            maxLength={254}
          />
        </label>
        <div className="field">
          <label htmlFor="password">Mật khẩu</label>
          <div className="password-wrap">
            <input
              className="input"
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={register ? "new-password" : "current-password"}
              placeholder={
                register ? "Tối thiểu 8 ký tự" : "Nhập mật khẩu của bạn"
              }
              required
              minLength={register ? 8 : undefined}
              maxLength={128}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>
        </div>
        {register && (
          <label className="field" htmlFor="confirm_password">
            Xác nhận mật khẩu
            <input
              className="input"
              id="confirm_password"
              name="confirm_password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Nhập lại mật khẩu"
              required
              minLength={8}
              maxLength={128}
            />
          </label>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={isAnyBusy || !configured}
          className="button button-primary w-full"
        >
          {pending ? (
            <>
              <LoaderCircle className="spin" />
              Đang xử lý…
            </>
          ) : (
            <>
              {register ? "Tạo tài khoản" : "Đăng nhập"}
              <ArrowRight />
            </>
          )}
        </button>
      </form>

      {/* Multi-Provider Social OAuth Section */}
      <div className="auth-social-section">
        <div className="auth-divider" role="separator">
          <span>Hoặc tiếp tục với</span>
        </div>

        {!register && (
          <div className="auth-oauth-role-bar" aria-label="Vai trò khi đăng nhập mạng xã hội">
            <span className="auth-oauth-role-label">Vai trò OAuth:</span>
            <div className="auth-oauth-role-pills">
              <button
                type="button"
                className={`auth-role-pill ${selectedRole === "merchant" ? "active" : ""}`}
                onClick={() => setSelectedRole("merchant")}
              >
                <Building2 size={13} />
                Doanh nghiệp
              </button>
              <button
                type="button"
                className={`auth-role-pill ${selectedRole === "reseller" ? "active" : ""}`}
                onClick={() => setSelectedRole("reseller")}
              >
                <Users size={13} />
                Cộng tác viên
              </button>
              <button
                type="button"
                className={`auth-role-pill ${selectedRole === "admin" ? "active" : ""}`}
                onClick={() => setSelectedRole("admin")}
              >
                <ShieldCheck size={13} />
                Quản trị
              </button>
            </div>
          </div>
        )}

        <div className="auth-social-buttons">
          <button
            type="button"
            onClick={() => handleOAuthClick("google")}
            disabled={isAnyBusy}
            className="button button-outline auth-google-btn w-full"
          >
            {oauthPendingProvider === "google" ? (
              <>
                <LoaderCircle className="spin" />
                Đang kết nối Google OAuth…
              </>
            ) : (
              <>
                <GoogleIcon />
                <span>
                  {register ? "Đăng ký bằng Google" : "Đăng nhập bằng Google"}
                </span>
              </>
            )}
          </button>

          <div className="auth-social-grid">
            <button
              type="button"
              onClick={() => handleOAuthClick("facebook")}
              disabled={isAnyBusy}
              className="button button-outline auth-social-secondary-btn"
            >
              {oauthPendingProvider === "facebook" ? (
                <LoaderCircle className="spin" />
              ) : (
                <FacebookIcon />
              )}
              <span>Facebook</span>
            </button>
            <button
              type="button"
              onClick={() => handleOAuthClick("tiktok")}
              disabled={isAnyBusy}
              className="button button-outline auth-social-secondary-btn"
            >
              {oauthPendingProvider === "tiktok" ? (
                <LoaderCircle className="spin" />
              ) : (
                <TikTokIcon />
              )}
              <span>TikTok Creator</span>
            </button>
          </div>
        </div>

        {oauthNotice && (
          <div className="auth-oauth-fallback-notice" role="status">
            <p>{oauthNotice}</p>
          </div>
        )}

        <div className="auth-quick-demo-box">
          <button
            type="button"
            className="auth-quick-demo-toggle"
            onClick={() => setShowQuickFallback((prev) => !prev)}
            aria-expanded={showQuickFallback}
          >
            <Sparkles size={14} />
            <span>
              {showQuickFallback
                ? "Đăng nhập nhanh 1-Click theo vai trò (Không cần OAuth Client ID)"
                : "Chưa cấu hình Google OAuth? Mở Đăng nhập nhanh 1-Click ▾"}
            </span>
          </button>

          {showQuickFallback && (
            <div className="auth-quick-demo-grid">
              <button
                type="button"
                disabled={isAnyBusy}
                onClick={() => handleQuickDemoLogin("merchant")}
                className="auth-quick-role-btn"
              >
                {quickRolePending === "merchant" ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Building2 size={15} />
                )}
                <div>
                  <strong>Doanh nghiệp</strong>
                  <small>Merchant Portal</small>
                </div>
              </button>
              <button
                type="button"
                disabled={isAnyBusy}
                onClick={() => handleQuickDemoLogin("reseller")}
                className="auth-quick-role-btn"
              >
                {quickRolePending === "reseller" ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Users size={15} />
                )}
                <div>
                  <strong>Cộng tác viên</strong>
                  <small>Reseller Feed</small>
                </div>
              </button>
              <button
                type="button"
                disabled={isAnyBusy}
                onClick={() => handleQuickDemoLogin("admin")}
                className="auth-quick-role-btn"
              >
                {quickRolePending === "admin" ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <ShieldCheck size={15} />
                )}
                <div>
                  <strong>Quản trị viên</strong>
                  <small>Super Admin</small>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      <p className="auth-switch">
        {register ? "Bạn đã có tài khoản?" : "Chưa có tài khoản?"}{" "}
        <Link href={register ? "/login" : "/register"}>
          {register ? "Đăng nhập" : "Đăng ký ngay"}
        </Link>
      </p>
      <div className="auth-preview">
        <Link href="/preview/merchant" prefetch={false}>
          Xem thử Dashboard, không cần tài khoản ↗
        </Link>
      </div>
    </>
  );
}
