import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { MerchantShell } from "@/src/components/merchant/merchant-shell";
import { getMerchantPortalAccess, getMerchantProducts } from "@/src/lib/merchant/portal-server";
import { MerchantPortalAccessNotice } from "@/src/components/merchant/portal-access-notice";
import { createClient } from "@/src/lib/supabase/server";
import { loadPortalAccess } from "@/src/lib/portal-access";
import { createPortalAccessSource } from "@/src/lib/portal-access-source";

export default async function MerchantLayout({ children }: { children: React.ReactNode }) {
  const access = await getMerchantPortalAccess();
  if (access.status === "forbidden") {
    const resellerAccess = await loadPortalAccess(
      createPortalAccessSource(createClient(await cookies())),
      "reseller",
    );
    if (resellerAccess.status === "allowed") {
      redirect("/reseller/campaigns");
    }
  }
  const products = access.status === "allowed" ? await getMerchantProducts(access.userId) : undefined;
  // Leaves preserve their exact next path and repeat authorization, as do actions.
  return access.status === "allowed" ? <MerchantShell productCount={products?.length}>{children}</MerchantShell> : access.status === "unauthenticated" ? children : <MerchantPortalAccessNotice access={access} />;
}
