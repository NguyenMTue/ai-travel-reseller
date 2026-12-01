import { AuthForm } from "@/src/components/auth/auth-form";
import { hasSupabaseConfig } from "@/src/lib/supabase/config";
export const metadata = { title: "Đăng ký" };
export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const initialRole = params.role === "reseller" ? "reseller" : "merchant";
  return (
    <AuthForm
      mode="register"
      configured={hasSupabaseConfig}
      next={params.next ?? ""}
      initialRole={initialRole}
      initialError={params.error}
    />
  );
}
