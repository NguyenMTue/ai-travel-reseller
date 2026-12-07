import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ResellerShell } from "@/src/components/reseller/shell";
import { ResellerAccessNotice } from "@/src/components/reseller/access-notice";
import { getResellerAccess } from "@/src/lib/reseller/server";
import { createClient } from "@/src/lib/supabase/server";
import { loadPortalAccess } from "@/src/lib/portal-access";
import { createPortalAccessSource } from "@/src/lib/portal-access-source";

export const metadata = { title: "Không gian Cộng tác viên", robots: { index: false, follow: false } };
// Scoped to the Reseller layout: allow safe-area padding on edge-to-edge devices.
export const viewport = { viewportFit: "cover" };

export default async function ResellerLayout({ children }: { children: React.ReactNode }) {
  const access = await getResellerAccess();
  if (access.status === "forbidden") {
    const merchantAccess = await loadPortalAccess(
      createPortalAccessSource(createClient(await cookies())),
      "merchant",
    );
    if (merchantAccess.status === "allowed") {
      redirect("/merchant");
    }
  }

  return (
    <ResellerShell mobileNavigation={access.status === "allowed"}>
      {/* Leaf loaders verify access too and preserve the exact login destination. */}
      {access.status === "allowed" || access.status === "unauthenticated" ? children : <ResellerAccessNotice status={access.status} reason={access.status === "unavailable" ? access.reason : undefined} />}
    </ResellerShell>
  );
}
