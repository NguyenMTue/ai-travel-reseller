import { redirect } from "next/navigation";
import { ProductList } from "@/src/components/merchant/product-list";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";
export default function Preview() {
  if (!isPreviewRoutesEnabled()) redirect("/login?next=/merchant/products");
  return <><p className="notice mx-6 mt-5">BẢN XEM TRƯỚC · Dữ liệu mô phỏng, không ghi vào hệ thống thật.</p><ProductList preview initialProducts={[]} /></>;
}
