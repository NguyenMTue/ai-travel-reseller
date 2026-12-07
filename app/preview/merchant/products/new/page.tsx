import { redirect } from "next/navigation";
import { ProductCreateScreen } from "@/src/components/merchant/product-create";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";
export default function Preview() {
  if (!isPreviewRoutesEnabled()) redirect("/login?next=/merchant/products/new");
  return <><p className="notice mx-6 mt-5">BẢN XEM TRƯỚC · Dữ liệu mô phỏng, không ghi vào hệ thống thật.</p><ProductCreateScreen preview /></>;
}
