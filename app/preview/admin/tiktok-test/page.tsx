import { redirect } from "next/navigation";
import { AdminTikTokTestLinksManager } from "@/src/components/admin/admin-tiktok-test-links";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";
import type { AdminTikTokTestLink } from "@/src/lib/tiktok/admin-test-links";

export const metadata = {
  title: "Xem trước Link TikTok Test | Admin Preview",
  robots: { index: false, follow: false },
};

const fixtureLinks: AdminTikTokTestLink[] = [
  {
    id: "preview-tiktok-test-01",
    tiktokUrl: "https://www.tiktok.com/@sunworld.danang/video/7440123456789012345",
    normalizedUrl: "https://www.tiktok.com/@sunworld.danang/video/7440123456789012345",
    videoId: "7440123456789012345",
    label: "Video Review Bà Nà Hills Cầu Vàng (Fixture)",
    note: "Link video mẫu dùng cho QA/Tester kiểm thử nộp bài TikTok",
    campaignId: "44444444-4444-4444-4444-444444444444",
    campaignName: "Chiến dịch Khám Phá Sun World Bà Nà Hills 2026",
    addedByName: "Super Admin (Demo)",
    createdAt: "2026-11-15T09:00:00+07:00",
  },
  {
    id: "preview-tiktok-test-02",
    tiktokUrl: "https://www.tiktok.com/@danang.foodie/video/7440987654321098765",
    normalizedUrl: "https://www.tiktok.com/@danang.foodie/video/7440987654321098765",
    videoId: "7440987654321098765",
    label: "Video Cù Lao Chàm Lặn Ngắm San Hô (Fixture)",
    note: "Link đối soát mẫu không ghi vào cơ sở dữ liệu thật",
    campaignId: "44444444-4444-4444-4444-222222222222",
    campaignName: "Chiến dịch Khám Phá Đại Dương - Lặn Ngắm San Hô Cù Lao Chàm",
    addedByName: "Super Admin (Demo)",
    createdAt: "2026-11-14T15:30:00+07:00",
  },
];

const fixtureCampaigns = [
  {
    id: "44444444-4444-4444-4444-444444444444",
    name: "Chiến dịch Khám Phá Sun World Bà Nà Hills 2026",
  },
  {
    id: "44444444-4444-4444-4444-222222222222",
    name: "Chiến dịch Khám Phá Đại Dương - Lặn Ngắm San Hô Cù Lao Chàm",
  },
  {
    id: "44444444-4444-4444-4444-333333333333",
    name: "Chiến dịch Mùa Lễ Hội Văn Hóa VinWonders Nam Hội An",
  },
];

export default function PreviewAdminTikTokTestPage() {
  if (!isPreviewRoutesEnabled()) {
    redirect("/login?next=/admin/tiktok-test");
  }

  return (
    <AdminTikTokTestLinksManager
      preview={true}
      initialLinks={fixtureLinks}
      campaigns={fixtureCampaigns}
    />
  );
}
