import { AuthForm } from "@/src/components/auth/auth-form";
import { hasSupabaseConfig } from "@/src/lib/supabase/config";
export const metadata = { title: "Đăng ký" };
export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const defaultNext =
    params.next ||
    (params.role === "reseller"
      ? "/reseller/campaigns"
      : params.role === "admin"
        ? "/admin"
        : "/merchant");
  return (
    <AuthForm
      mode="register"
      configured={hasSupabaseConfig}
      next={defaultNext}
      initialRole={params.role}
      initialError={params.error}
    />
  );
}
