import { createAdminClient } from "@/src/lib/supabase/admin";
import { getAdminPortalAccess } from "@/src/lib/admin/admin-access";
import { AdminAccessNotice } from "@/src/components/admin/admin-access-notice";
import { AdminTikTokTestLinksManager } from "@/src/components/admin/admin-tiktok-test-links";
import { listAdminTikTokTestLinks } from "@/src/lib/tiktok/admin-test-links";

export const dynamic = "force-dynamic";

export default async function AdminTikTokTestPage() {
  const access = await getAdminPortalAccess();

  if (access.status !== "allowed") {
    return <AdminAccessNotice access={access} />;
  }

  const supabase = createAdminClient();
  const [links, campaignsRes] = await Promise.all([
    listAdminTikTokTestLinks(supabase),
    supabase
      .from("campaigns")
      .select("id, name")
      .eq("status", "active")
      .order("name", { ascending: true }),
  ]);

  return (
    <AdminTikTokTestLinksManager
      initialLinks={links}
      campaigns={campaignsRes.data || []}
    />
  );
}
