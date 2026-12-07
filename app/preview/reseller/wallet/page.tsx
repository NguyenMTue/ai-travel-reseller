import { redirect } from "next/navigation";
import { ResellerShell } from "@/src/components/reseller/shell";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";
export const metadata = {title: "Mô phỏng Ví hoa hồng", robots: {index:false, follow:false}};
export const viewport = {viewportFit:"cover"};
export default async function WalletPreviewPage() {
  if (!isPreviewRoutesEnabled()) redirect("/login?next=/reseller/wallet");
  const { WalletPreview } = await import("./preview");
  return <ResellerShell preview><WalletPreview /></ResellerShell>;
}
