import type { SupabaseClient } from "@supabase/supabase-js";
import { isRecognizedAdminIdentity, type PortalAccessSource } from "./portal-access.ts";

export function createPortalAccessSource(client: SupabaseClient): PortalAccessSource {
  return {
    async getUser() {
      const { data, error } = await client.auth.getUser();
      return { data: data.user, error, status: error?.status };
    },
    async getMembership(portal, userId) {
      if (portal === "admin") {
        try {
          const { data: adminRow, error: adminErr } = await (client as any)
            .from("admins")
            .select("id, status")
            .eq("id", userId)
            .maybeSingle();

          if (!adminErr && adminRow && adminRow.status !== "suspended") {
            return { data: { id: userId }, error: null };
          }
        } catch {
          // Bỏ qua lỗi truy vấn bảng admins
        }

        try {
          const { data: userData } = await client.auth.getUser();
          const user = userData?.user;
          const role = user?.user_metadata?.role || user?.app_metadata?.role;
          if (isRecognizedAdminIdentity(role, user?.email)) {
            return { data: { id: userId }, error: null };
          }
        } catch {
          // Bỏ qua
        }

        return { data: null, error: null };
      }

      const table = portal === "merchant" ? "merchants" : "resellers";
      return client.from(table).select("id").eq("id", userId).maybeSingle();
    },
  };
}
