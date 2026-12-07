import { redirect } from "next/navigation";
import { CampaignList } from "@/src/components/merchant/campaign-list";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";
export default function Preview() {
  if (!isPreviewRoutesEnabled()) redirect("/login?next=/merchant/campaigns");
  return <><p className="notice mx-6 mt-5">BẢN XEM TRƯỚC · Dữ liệu mô phỏng, không ghi vào hệ thống thật.</p><CampaignList preview initialCampaigns={[]} /></>;
}
