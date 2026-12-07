import { redirect } from "next/navigation";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";

export const metadata = { title: "Kiểm thử form Campaign", robots: { index: false, follow: false } };

export default async function MerchantCampaignPreviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!isPreviewRoutesEnabled()) redirect("/login?next=/merchant/campaigns/new");
  const [{ MerchantCampaignPreview }, { campaignPreviewStates }] = await Promise.all([
    import("./preview"), import("@/tests/fixtures/merchant-campaigns"),
  ]);
  const { state } = await searchParams;
  const scenario = campaignPreviewStates.find(value => value === state) || "success";
  return <MerchantCampaignPreview key={scenario} scenario={scenario} />;
}
