import type { CampaignFeedItem } from "./campaign-feed.ts";
import { parseCampaignDetail, type CampaignDetail } from "./content-kit.ts";

const SEED_PREVIEW_CAMPAIGNS: Record<
  string,
  {
    id: string;
    product_id: string;
    name: string;
    target_location: string;
    target_audience: string;
    commission_rate: number;
    product_name: string;
    category: string;
    description: string;
  }
> = {
  "44444444-4444-4444-4444-444444444444": {
    id: "44444444-4444-4444-4444-444444444444",
    product_id: "33333333-3333-3333-3333-333333333333",
    name: "Chiến dịch Khám Phá Sun World Bà Nà Hills 2026",
    target_location: "Bà Nà Hills, Đà Nẵng",
    target_audience: "Gia đình có trẻ nhỏ, nhóm bạn trẻ, du khách tham quan",
    commission_rate: 8,
    product_name: "Vé Cáp Treo Sun World Bà Nà Hills & Cầu Vàng",
    category: "Vé tham quan",
    description:
      "Dữ liệu fixture mô phỏng cho chiến dịch Sun World Bà Nà Hills (không truy vấn DB thật).",
  },
  "44444444-4444-4444-4444-222222222222": {
    id: "44444444-4444-4444-4444-222222222222",
    product_id: "33333333-3333-3333-3333-222222222222",
    name: "Chiến dịch Khám Phá Đại Dương - Lặn Ngắm San Hô Cù Lao Chàm",
    target_location: "Đà Nẵng, Quảng Nam",
    target_audience: "Du khách yêu thích biển đảo và thể thao nước",
    commission_rate: 11.5,
    product_name: "Tour Cano Cao Tốc & Lặn Ngắm San Hô Cù Lao Chàm",
    category: "Biển đảo",
    description:
      "Dữ liệu fixture mô phỏng cho chiến dịch Cù Lao Chàm (không truy vấn DB thật).",
  },
  "44444444-4444-4444-4444-333333333333": {
    id: "44444444-4444-4444-4444-333333333333",
    product_id: "33333333-3333-3333-3333-111111111111",
    name: "Chiến dịch Mùa Lễ Hội Văn Hóa VinWonders Nam Hội An",
    target_location: "Quảng Nam, Hội An",
    target_audience: "Gia đình đa thế hệ, cặp đôi du lịch",
    commission_rate: 9,
    product_name: "Vé Vào Cổng VinWonders Nam Hội An & River Safari",
    category: "Giải trí",
    description:
      "Dữ liệu fixture mô phỏng cho chiến dịch VinWonders Nam Hội An (không truy vấn DB thật).",
  },
  "44444444-4444-4444-4444-111111111111": {
    id: "44444444-4444-4444-4444-111111111111",
    product_id: "33333333-3333-3333-3333-444444444444",
    name: "Chiến dịch Chill Cùng Sông Hàn - Xem Cầu Rồng Phun Lửa",
    target_location: "Đà Nẵng",
    target_audience: "Khách du lịch tự túc, cặp đôi, nhóm bạn",
    commission_rate: 14,
    product_name: "Vé Du Thuyền Sông Hàn Marina Ngắm Cầu Rồng",
    category: "Du thuyền",
    description:
      "Dữ liệu fixture mô phỏng cho chiến dịch Du Thuyền Sông Hàn (không truy vấn DB thật).",
  },
};

/**
 * Resolves a campaign fixture by ID for `/preview/reseller/campaigns/[id]`,
 * supporting both test fixtures and seed campaign IDs while returning null for
 * unknown IDs so `notFound()` continues to work as expected.
 */
export function resolvePreviewCampaignFixture(
  id: string,
  campaignFixtures: readonly CampaignFeedItem[],
  fixtureCampaignDetail: CampaignDetail,
): CampaignDetail | null {
  const feedMatch = campaignFixtures.find((c) => c.id === id);
  if (feedMatch) {
    return parseCampaignDetail({
      id: feedMatch.id,
      product_id: feedMatch.productId ?? fixtureCampaignDetail.product_id,
      name: feedMatch.name,
      target_location: feedMatch.location ?? "Việt Nam",
      target_audience: "Dữ liệu kiểm thử",
      commission_rate: feedMatch.commissionRate ?? 10,
      start_date: null,
      end_date: null,
      products: feedMatch.productId
        ? {
            id: feedMatch.productId,
            name: `Sản phẩm fixture ${feedMatch.name}`,
            category: feedMatch.category ?? "Trải nghiệm",
            description: `Mô tả kiểm thử cô lập cho ${feedMatch.name}. Không dùng như thông tin sản phẩm thật.`,
          }
        : null,
    });
  }

  if (id === fixtureCampaignDetail.id) {
    return fixtureCampaignDetail;
  }

  const seed = SEED_PREVIEW_CAMPAIGNS[id.trim().toLowerCase()];
  if (seed) {
    return parseCampaignDetail({
      id: seed.id,
      product_id: seed.product_id,
      name: seed.name,
      target_location: seed.target_location,
      target_audience: seed.target_audience,
      commission_rate: seed.commission_rate,
      start_date: null,
      end_date: null,
      products: {
        id: seed.product_id,
        name: seed.product_name,
        category: seed.category,
        description: seed.description,
      },
    });
  }

  return null;
}
