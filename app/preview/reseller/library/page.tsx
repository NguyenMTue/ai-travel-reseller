import { redirect } from "next/navigation";
import { ResellerShell } from "@/src/components/reseller/shell";
import { ResellerLibraryView, type ResellerMediaItem } from "@/src/components/reseller/library-view";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";

export const metadata = {
  title: "Xem trước Thư viện Media & Video | Cộng tác viên",
  robots: { index: false, follow: false },
};

export const viewport = { viewportFit: "cover" };

const previewMediaItems: ResellerMediaItem[] = [
  {
    id: "preview-lib-001",
    campaignId: "11111111-1111-4111-8111-111111111111",
    campaignName: "Bà Nà Hills Siêu Khuyến Mãi 2026",
    location: "Đà Nẵng",
    commissionRate: 12,
    productName: "Vé Cáp Treo Sun World Bà Nà Hills",
    category: "Vé tham quan",
    persona: "local_guide",
    hook: "Đừng đi Cầu Vàng lúc 10h sáng nếu bạn không muốn chen chúc!",
    script:
      "Bí quyết ngắm trọn bình minh trên Cầu Vàng là bắt chuyến cáp treo sớm nhất lúc 7h30 sáng. Ánh sáng vàng rực rỡ và hầu như không có bóng người, tha hồ chụp hình triệu like.",
    caption:
      "🌅 Góc chia sẻ từ người Đà Nẵng: Muốn có ảnh check-in Cầu Vàng không dính người thì hãy lên trước 8h sáng nhé. Đặt vé trước qua link để không phải xếp hàng ở quầy vé chân núi! #BaNaHills #DaNang #TravelLinkAI",
    cta: "👉 Nhấp link [LINK_MUA_VE] để nhận mã ưu đãi vé cáp treo chính hãng!",
    videoUrl: "/campaign-videos/banahills-remediated.mp4",
    status: "approved",
    createdAt: "2026-11-15T09:00:00+07:00",
  },
  {
    id: "preview-lib-002",
    campaignId: "11111111-1111-4111-8111-111111111111",
    campaignName: "Hội An Foodie & Thả Hoa Đăng Sông Hoài",
    location: "Hội An",
    commissionRate: 15,
    productName: "Tour Ẩm Thực Phố Cổ Hội An & Thuyền Hoa Đăng",
    category: "Ẩm thực",
    persona: "foodie",
    hook: "Top 5 món ăn phải thử khi dạo thuyền trên sông Hoài Hội An!",
    script:
      "Cao lầu Bà Bé, bánh mì Phượng, nước Mót thảo mộc, chè bắp Cẩm Nam và bánh xèo giòn rụm. Hương vị xứ Quảng đậm đà mà giá lại cực kỳ bình dân.",
    caption:
      "🍜 Hành trình ẩm thực Hội An về đêm lung linh ánh đèn hoa đăng. Thưởng thức combo ăn sập phố cổ kết hợp tour thuyền thả hoa đăng truyền thống. #HoiAn #Foodie #TravelLinkAI",
    cta: "🎟️ Đặt chỗ tour ẩm thực Hội An tại [LINK_MUA_VE]",
    videoUrl: "/campaign-videos/banahills-remediated.mp4",
    status: "approved",
    createdAt: "2026-11-15T08:00:00+07:00",
  },
];

export default async function PreviewResellerLibraryPage() {
  if (!isPreviewRoutesEnabled()) redirect("/login?next=/reseller/library");

  return (
    <ResellerShell preview>
      <aside
        aria-label="Thông tin fixture"
        className="mb-6 rounded-xl border border-border bg-secondary p-4 text-sm"
      >
        BẢN KIỂM THỬ · Thư viện Media & Video dùng dữ liệu mẫu cô lập để kiểm thử giao diện Cộng tác viên.
      </aside>
      <ResellerLibraryView
        items={previewMediaItems}
        resellerId="22222222-2222-2222-2222-111111111111"
        preview
      />
    </ResellerShell>
  );
}
