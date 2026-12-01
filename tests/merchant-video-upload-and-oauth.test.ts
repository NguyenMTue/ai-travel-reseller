import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  confirmedContentPolicy,
  getConfirmedContentPolicy,
  getVideoSourceBadgeLabel,
  isMerchantUploadedVideo,
  parseContentVariants,
  type ContentContext,
} from "../src/lib/reseller/content-kit.ts";
import {
  ALLOWED_VIDEO_EXTENSIONS,
  MAX_UPLOAD_VIDEO_BYTES,
  generateGroundedMerchantVideoCopy,
  markMerchantUploadedVideoUrl,
  normalizeMerchantVideoPersona,
  uploadMerchantOwnVideoAndGenerateCopy,
} from "../src/lib/merchant/video-upload-service.ts";
import { getPersonaInfo, getContentStatusBadge } from "../src/lib/merchant/content-schema.ts";

const IDS = {
  merchant: "11111111-1111-4111-8111-111111111111",
  otherMerchant: "22222222-2222-4222-8222-222222222222",
  reseller: "33333333-3333-4333-8333-333333333333",
  campaign: "44444444-4444-4444-8444-444444444444",
  product: "55555555-5555-4555-8555-555555555555",
  content: "66666666-6666-4666-8666-666666666666",
  media: "77777777-7777-4777-8777-777777777777",
};

function createMockSupabase(options?: {
  campaignMerchantId?: string;
  productSalePrice?: number;
  productOriginalPrice?: number | null;
}) {
  const insertedContents: Record<string, unknown>[] = [];
  const insertedMedia: Record<string, unknown>[] = [];

  const client = {
    insertedContents,
    insertedMedia,
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: "mock.mp4" }, error: null }),
        getPublicUrl: (filename: string) => ({
          data: { publicUrl: `https://storage.travellink.vn/campaign-videos/${filename}` },
        }),
      }),
    },
    from: (table: string) => {
      if (table === "campaigns") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => {
                if (val !== IDS.campaign) return { data: null, error: null };
                return {
                  data: {
                    id: IDS.campaign,
                    merchant_id: options?.campaignMerchantId ?? IDS.merchant,
                    product_id: IDS.product,
                    name: "Chiến dịch Sun World Bà Nà Hills 2026",
                    target_location: "Đà Nẵng",
                  },
                  error: null,
                };
              },
            }),
          }),
        };
      }
      if (table === "products") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => {
                if (val !== IDS.product) return { data: null, error: null };
                return {
                  data: {
                    id: IDS.product,
                    merchant_id: IDS.merchant,
                    name: "Vé Cáp Treo Sun World Bà Nà Hills",
                    description: "Bao gồm cáp treo khứ hồi, Cầu Vàng, Làng Pháp và Fantasy Park.",
                    sale_price: options?.productSalePrice ?? 950000,
                    original_price:
                      options?.productOriginalPrice !== undefined
                        ? options.productOriginalPrice
                        : 1250000,
                  },
                  error: null,
                };
              },
            }),
          }),
        };
      }
      if (table === "merchants") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: IDS.merchant,
                  name: "Sun World Đà Nẵng",
                  phone: "1900 1888",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "media_references") {
        return {
          insert: (payload: Record<string, unknown>) => {
            insertedMedia.push(payload);
            return {
              select: () => ({
                maybeSingle: async () => ({
                  data: { id: IDS.media },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      if (table === "contents") {
        return {
          insert: (payload: Record<string, unknown>) => {
            insertedContents.push(payload);
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: IDS.content,
                    created_at: "2026-11-30T06:45:00.000Z",
                  },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      throw new Error(`Unexpected table query: ${table}`);
    },
  };

  return client;
}

test("F1-01: Reseller ContentKit confirmedContentPolicy maps all AI Video Generator & Merchant Upload personas", () => {
  const policy = getConfirmedContentPolicy();
  const context: ContentContext = {
    campaignId: IDS.campaign,
    resellerId: IDS.reseller,
  };

  const personasToVerify: Array<[string, string]> = [
    ["local_guide", "local-guide"],
    ["Local Guide", "local-guide"],
    ["local-guide", "local-guide"],
    ["general", "local-guide"],
    ["family", "family"],
    ["Family", "family"],
    ["Family Traveler", "family"],
    ["foodie", "foodie"],
    ["Foodie", "foodie"],
    ["Luxury Seeker", "foodie"],
    ["luxury_seeker", "foodie"],
    ["budget_traveler", "budget-traveler"],
    ["Budget Traveler", "budget-traveler"],
    ["Budget Backpacker", "budget-traveler"],
    ["budget_backpacker", "budget-traveler"],
  ];

  const rows = personasToVerify.map(([rawPersona], idx) => ({
    id: `66666666-6666-4666-8666-${String(idx + 1).padStart(12, "0")}`,
    campaign_id: IDS.campaign,
    reseller_id: null,
    persona: rawPersona,
    status: "approved",
    hook: `Hook for ${rawPersona}`,
    script: `Script for ${rawPersona}`,
    caption: `Caption for ${rawPersona}`,
    cta: `Đặt vé tại [LINK_MUA_VE]`,
    video_url: `/videos/sample-${idx}.mp4`,
  }));

  const excluded: string[] = [];
  const variants = parseContentVariants(rows, context, policy, (code) =>
    excluded.push(code),
  );

  assert.equal(excluded.length, 0, "None of the valid personas should be excluded");
  assert.equal(variants.length, personasToVerify.length);

  personasToVerify.forEach(([, expectedMapped], idx) => {
    assert.equal(variants[idx].persona, expectedMapped);
  });
});

test("F1-02: Video source badge distinguishes Merchant Own Video vs AI Generated 9:16 Video", () => {
  assert.equal(
    isMerchantUploadedVideo("/videos/merchant-upload-bana-123.mp4", "Script bình thường"),
    true,
  );
  assert.equal(
    isMerchantUploadedVideo("/videos/clip.mp4?source=merchant_upload", "Script bình thường"),
    true,
  );
  assert.equal(
    isMerchantUploadedVideo(
      "/videos/clip.mp4",
      "[Video gốc Doanh nghiệp · Kịch bản & Lời thoại AI gợi ý]",
    ),
    true,
  );
  assert.equal(
    getVideoSourceBadgeLabel("/videos/merchant-upload-bana-123.mp4", null),
    "Video gốc Doanh nghiệp · AI Caption",
  );

  assert.equal(
    isMerchantUploadedVideo("/videos/ve-cap-treo-sun-world-123.mp4", "Kịch bản AI 4 cảnh"),
    false,
  );
  assert.equal(
    getVideoSourceBadgeLabel("/videos/ve-cap-treo-sun-world-123.mp4", "Kịch bản AI 4 cảnh"),
    "Video AI Tổng hợp 9:16",
  );
});

test("F1-03: normalizeMerchantVideoPersona and generateGroundedMerchantVideoCopy produce zero-hallucination copy", () => {
  assert.equal(normalizeMerchantVideoPersona("Family Traveler"), "family");
  assert.equal(normalizeMerchantVideoPersona("Gia đình"), "family");
  assert.equal(normalizeMerchantVideoPersona("Luxury Seeker"), "foodie");
  assert.equal(normalizeMerchantVideoPersona("Ẩm thực"), "foodie");
  assert.equal(normalizeMerchantVideoPersona("Budget Backpacker"), "budget_traveler");
  assert.equal(normalizeMerchantVideoPersona("Local Guide"), "local_guide");

  const copy = generateGroundedMerchantVideoCopy({
    campaignName: "Chiến dịch Bà Nà Hills Mùa Hè",
    productName: "Vé Cáp Treo Sun World Bà Nà Hills",
    productDescription: "Bao gồm vé cáp treo khứ hồi và tham quan Cầu Vàng.",
    location: "Đà Nẵng",
    salePrice: 950000,
    originalPrice: 1250000,
    merchantName: "Sun World Đà Nẵng",
    merchantPhone: "1900 1888",
    persona: "family",
    authenticTips: [
      "Đi cáp treo trước 8h00 sáng để chụp ảnh Cầu Vàng không đông người",
      "Mang theo áo khoác mỏng cho bé vì đỉnh núi mát lạnh",
    ],
  });

  assert.equal(copy.persona, "family");
  assert.ok(copy.hook.includes("Vé Cáp Treo Sun World Bà Nà Hills"));
  assert.ok(copy.script.includes("[Video gốc Doanh nghiệp"));
  assert.ok(copy.script.includes("950.000đ"));
  assert.ok(copy.caption.includes("950.000đ"));
  assert.ok(copy.caption.includes("1.250.000đ"));
  assert.ok(copy.caption.includes("#DaNang"));
  assert.ok(copy.cta.includes("[LINK_MUA_VE]"), "CTA must contain [LINK_MUA_VE] placeholder");
});

test("F1-04: uploadMerchantOwnVideoAndGenerateCopy validates ownership, saves content, and supports auto-approve", async () => {
  const mockDb = createMockSupabase();

  // 1. Valid URL upload with autoApprove = true
  const resApproved = await uploadMerchantOwnVideoAndGenerateCopy(
    mockDb as any,
    IDS.merchant,
    {
      campaignId: IDS.campaign,
      productId: IDS.product,
      persona: "Budget Backpacker",
      authenticTips: ["Đặt vé QR trước để vào cổng thẳng không cần xếp hàng"],
      autoApprove: true,
      registerInLibrary: true,
      title: "Video thực tế Cầu Vàng buổi sớm",
      videoUrl: "/videos/ve-cap-treo-sun-world-ba-na-hills-1795695911154.mp4",
      durationSec: 32,
    },
  );

  assert.equal(resApproved.success, true);
  if (resApproved.success) {
    assert.equal(resApproved.data.status, "approved");
    assert.equal(resApproved.data.persona, "budget_traveler");
    assert.ok(resApproved.data.video_url.includes("source=merchant_upload"));
    assert.ok(resApproved.data.cta.includes("[LINK_MUA_VE]"));
    assert.equal(resApproved.data.media_reference_id, IDS.media);

    // Verify the inserted row is immediately accepted by Reseller ContentKit!
    const variants = parseContentVariants(
      [
        {
          id: resApproved.data.content_id,
          campaign_id: resApproved.data.campaign_id,
          reseller_id: null,
          persona: resApproved.data.persona,
          status: resApproved.data.status,
          hook: resApproved.data.hook,
          script: resApproved.data.script,
          caption: resApproved.data.caption,
          cta: resApproved.data.cta,
          video_url: resApproved.data.video_url,
        },
      ],
      { campaignId: IDS.campaign, resellerId: IDS.reseller },
      confirmedContentPolicy,
    );
    assert.equal(variants.length, 1);
    assert.equal(variants[0].persona, "budget-traveler");
    assert.equal(
      isMerchantUploadedVideo(variants[0].videoUrl, variants[0].script),
      true,
    );
  }

  // 2. Forbidden when merchant tries to upload to another merchant's campaign
  const forbiddenRes = await uploadMerchantOwnVideoAndGenerateCopy(
    mockDb as any,
    IDS.otherMerchant,
    {
      campaignId: IDS.campaign,
      videoUrl: "/videos/sample.mp4",
    },
  );
  assert.equal(forbiddenRes.success, false);
  if (!forbiddenRes.success) {
    assert.equal(forbiddenRes.errorType, "FORBIDDEN");
  }

  // 3. Rejects missing video file and URL
  const missingVideoRes = await uploadMerchantOwnVideoAndGenerateCopy(
    mockDb as any,
    IDS.merchant,
    {
      campaignId: IDS.campaign,
    },
  );
  assert.equal(missingVideoRes.success, false);
  if (!missingVideoRes.success) {
    assert.equal(missingVideoRes.errorType, "INVALID_INPUT");
  }
});

test("F1-05: /api/merchant/video/upload route contract and file size / extension guardrails", async () => {
  assert.deepEqual(ALLOWED_VIDEO_EXTENSIONS, [".mp4", ".mov", ".webm"]);
  assert.equal(MAX_UPLOAD_VIDEO_BYTES, 100 * 1024 * 1024);

  const routeCode = readFileSync(resolve("app/api/merchant/video/upload/route.ts"), "utf-8");
  assert.match(routeCode, /export async function GET/, "route.ts must export GET handler");
  assert.match(routeCode, /export async function POST/, "route.ts must export POST handler");
  assert.match(routeCode, /multipart\/form-data/, "route.ts must support multipart/form-data file upload");
  assert.match(routeCode, /uploadMerchantOwnVideoAndGenerateCopy/, "route.ts must invoke uploadMerchantOwnVideoAndGenerateCopy");

  // Also test buffer upload path in uploadMerchantOwnVideoAndGenerateCopy
  const mockDb = createMockSupabase();
  const sampleBuf = Buffer.from("FAKE_MP4_BINARY_CONTENT_FOR_UNIT_TEST");
  const uploadBufRes = await uploadMerchantOwnVideoAndGenerateCopy(
    mockDb as any,
    IDS.merchant,
    {
      campaignId: IDS.campaign,
      productId: IDS.product,
      persona: "local_guide",
      authenticTips: ["Đi sớm trước 8h sáng"],
      autoApprove: false,
      registerInLibrary: true,
      title: "Video quay thực tế tại Bà Nà",
      videoBuffer: sampleBuf,
      originalFilename: "bana-morning.mp4",
      mimeType: "video/mp4",
      durationSec: 25,
    },
  );
  assert.equal(uploadBufRes.success, true);
  if (uploadBufRes.success) {
    assert.equal(uploadBufRes.data.status, "ready");
    assert.match(uploadBufRes.data.video_url, /merchant-upload-.*\.mp4$/);
    assert.equal(
      isMerchantUploadedVideo(uploadBufRes.data.video_url, uploadBufRes.data.script),
      true,
    );
  }
});

test("F2 & F3: OAuth Auto-Provisioning, Multi-Provider UI & Preview Routes Integrity", () => {
  // Verify all key files exist and contain required contracts
  const requiredPaths = [
    "app/api/merchant/video/upload/route.ts",
    "src/lib/merchant/video-upload-service.ts",
    "src/components/merchant/video-generate-modal.tsx",
    "src/components/auth/auth-form.tsx",
    "app/actions/auth.ts",
    "app/auth/callback/route.ts",
    "app/preview/reseller/library/page.tsx",
    "app/preview/merchant/contents/page.tsx",
  ];

  for (const relPath of requiredPaths) {
    assert.ok(existsSync(resolve(relPath)), `${relPath} must exist`);
  }

  // Verify OAuth callback calls ensureUserPortalProfile
  const callbackCode = readFileSync(resolve("app/auth/callback/route.ts"), "utf-8");
  assert.match(callbackCode, /ensureUserPortalProfile/, "OAuth callback must auto-provision user profile");
  assert.match(callbackCode, /exchangeCodeForSession/, "OAuth callback must exchange code for session");

  // Verify AuthForm has Google OAuth & Quick Demo Role Login fallback
  const authFormCode = readFileSync(resolve("src/components/auth/auth-form.tsx"), "utf-8");
  assert.match(authFormCode, /Hoặc tiếp tục với/, "AuthForm must have social login divider");
  assert.match(authFormCode, /Đăng nhập bằng Google|Đăng ký bằng Google/, "AuthForm must have Google OAuth button");
  assert.match(authFormCode, /handleQuickDemoLogin/, "AuthForm must provide 1-Click role fallback");

  // Verify Merchant persona info handles extended personas cleanly
  assert.equal(getPersonaInfo("Family Traveler").label, "Gia đình (Family)");
  assert.equal(getPersonaInfo("Budget Backpacker").label, "Phượt thủ / Tiết kiệm");
  assert.equal(getPersonaInfo("Luxury Seeker").label, "Nghỉ dưỡng cao cấp (Luxury)");
  assert.equal(getContentStatusBadge("ready").tone, "pending");
  assert.equal(getContentStatusBadge("approved").tone, "approved");

  // Verify markMerchantUploadedVideoUrl appends marker cleanly
  assert.equal(
    markMerchantUploadedVideoUrl("/videos/demo.mp4"),
    "/videos/demo.mp4?source=merchant_upload",
  );
  assert.equal(
    markMerchantUploadedVideoUrl("/videos/merchant-upload-demo.mp4"),
    "/videos/merchant-upload-demo.mp4",
  );
});
