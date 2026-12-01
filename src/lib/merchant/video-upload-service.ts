import fs from "node:fs/promises";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../database.types.ts";
import {
  normalizeVietnameseProductDiacritics,
  resolveCampaignCtaKeyword,
  stripBannedInternalJargon,
} from "../video-engine/ugc-script-generator.ts";

export type ResellerContentPersonaKey =
  | "local_guide"
  | "family"
  | "foodie"
  | "budget_traveler";

export const ALLOWED_VIDEO_EXTENSIONS = [".mp4", ".mov", ".webm"] as const;
export const MAX_UPLOAD_VIDEO_BYTES = 100 * 1024 * 1024; // 100MB

export interface MerchantVideoUploadInput {
  campaignId: string;
  productId?: string | null;
  persona?: string | null;
  authenticTips?: string[];
  autoApprove?: boolean;
  registerInLibrary?: boolean;
  title?: string | null;
  videoUrl?: string | null;
  videoBuffer?: Buffer | null;
  originalFilename?: string | null;
  mimeType?: string | null;
  durationSec?: number | null;
}

export interface GeneratedUploadCopy {
  persona: ResellerContentPersonaKey;
  hook: string;
  script: string;
  caption: string;
  cta: string;
}

export interface MerchantUploadedVideoRecord {
  content_id: string;
  campaign_id: string;
  product_id: string;
  video_url: string;
  status: "ready" | "approved";
  persona: ResellerContentPersonaKey;
  aspect_ratio: "9:16";
  duration_sec: number;
  hook: string;
  script: string;
  caption: string;
  cta: string;
  media_reference_id?: string | null;
  created_at: string;
}

export type MerchantVideoUploadResult =
  | {
      success: true;
      data: MerchantUploadedVideoRecord;
    }
  | {
      success: false;
      errorType: "NOT_FOUND" | "FORBIDDEN" | "INVALID_INPUT" | "SERVER_ERROR";
      error: string;
    };

/**
 * Chuẩn hóa mọi chuỗi Persona từ UI / Form về đúng 1 trong 4 khóa persona hợp lệ của Reseller:
 * `local_guide` | `family` | `foodie` | `budget_traveler`
 */
export function normalizeMerchantVideoPersona(
  rawPersona?: string | null,
): ResellerContentPersonaKey {
  const clean = (rawPersona || "").toLowerCase().trim();
  if (clean.includes("family") || clean.includes("gia đình")) {
    return "family";
  }
  if (
    clean.includes("food") ||
    clean.includes("ẩm thực") ||
    clean.includes("luxury") ||
    clean.includes("nghỉ dưỡng")
  ) {
    return "foodie";
  }
  if (
    clean.includes("budget") ||
    clean.includes("tiết kiệm") ||
    clean.includes("backpack") ||
    clean.includes("khám phá") ||
    clean.includes("phượt")
  ) {
    return "budget_traveler";
  }
  return "local_guide";
}

function toHashtag(raw: string): string {
  const normalized = normalizeVietnameseProductDiacritics(raw)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]/g, "");
  return normalized ? `#${normalized}` : "";
}

function slugifyFilename(raw: string): string {
  return (
    raw
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "d")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "campaign-video"
  );
}

/**
 * Sinh bộ nội dung Grounded, Zero-Hallucination (Hook 3s, Caption mạng xã hội kèm hashtag,
 * Script / Lời thoại gợi ý, và Official CTA kèm `[LINK_MUA_VE]`) dựa hoàn toàn trên dữ liệu thật
 * của Campaign, Product, Location, Persona và Authentic Tips.
 */
export function generateGroundedMerchantVideoCopy(params: {
  campaignName: string;
  productName: string;
  productDescription?: string | null;
  location: string;
  salePrice: number | null;
  originalPrice?: number | null;
  merchantName: string;
  merchantPhone?: string | null;
  persona?: string | null;
  authenticTips?: string[];
}): GeneratedUploadCopy {
  const persona = normalizeMerchantVideoPersona(params.persona);
  const productName = normalizeVietnameseProductDiacritics(
    params.productName?.trim() || params.campaignName?.trim() || "Trải nghiệm du lịch",
  );
  const location = normalizeVietnameseProductDiacritics(
    params.location?.trim() || "Việt Nam",
  );
  const merchantName = params.merchantName?.trim() || "Đơn vị cung cấp chính thức";

  const validSalePrice =
    typeof params.salePrice === "number" && Number.isFinite(params.salePrice) && params.salePrice > 0
      ? Math.round(params.salePrice)
      : null;

  const validOriginalPrice =
    validSalePrice !== null &&
    typeof params.originalPrice === "number" &&
    Number.isFinite(params.originalPrice) &&
    params.originalPrice > validSalePrice
      ? Math.round(params.originalPrice)
      : null;

  const discountPct =
    validSalePrice !== null && validOriginalPrice !== null
      ? Math.round(((validOriginalPrice - validSalePrice) / validOriginalPrice) * 100)
      : null;

  const formattedSalePrice =
    validSalePrice !== null ? `${validSalePrice.toLocaleString("vi-VN")}đ` : null;
  const formattedOriginalPrice =
    validOriginalPrice !== null ? `${validOriginalPrice.toLocaleString("vi-VN")}đ` : null;

  const tips = (params.authenticTips || [])
    .map((t) => stripBannedInternalJargon(String(t || "").trim()))
    .filter(Boolean);

  const primaryTip =
    tips[0] ||
    `Đặt vé điện tử QR trước để vào cổng ${productName} nhanh chóng, không cần xếp hàng chờ đợi`;

  const ctaKeyword = resolveCampaignCtaKeyword({
    campaignName: params.campaignName,
    productName,
    location,
  });

  // 1. Hook (3 giây đầu tiên) theo Persona
  let rawHook = "";
  if (persona === "family") {
    rawHook = `👨‍👩‍👧‍👦 Đưa cả gia đình đi ${productName} (${location}) làm sao vừa nhàn tênh vừa trọn vẹn? Lưu ngay kinh nghiệm thực tế này!`;
  } else if (persona === "foodie") {
    rawHook = `✨ Trải nghiệm thực tế ${productName} tại ${location}: Những góc check-in & thưởng thức đặc sắc không thể bỏ lỡ!`;
  } else if (persona === "budget_traveler") {
    rawHook = formattedSalePrice
      ? `🎒 Bóc tách chi phí thật đi ${productName} (${location}) chỉ ${formattedSalePrice}${discountPct ? ` (tiết kiệm ${discountPct}%)` : ""} – đặt sao cho hời nhất?`
      : `🎒 Bí kíp đi ${productName} (${location}) tối ưu chi phí và thời gian nhất cho hội mê xê dịch!`;
  } else {
    rawHook = `⚠️ Lưu ý thực tế trước khi đi ${productName} (${location}): ${primaryTip}!`;
  }
  const hook = stripBannedInternalJargon(rawHook);

  // 2. Script / Lời thoại gợi ý (4 phân cảnh rõ ràng + đánh dấu Video gốc Doanh nghiệp)
  const priceNarration =
    formattedSalePrice && formattedOriginalPrice
      ? `Mức vé ưu đãi chính hãng hiện chỉ ${formattedSalePrice}, tiết kiệm ${discountPct}% so với giá niêm yết ${formattedOriginalPrice}, nhận mã QR quét thẳng qua cổng.`
      : formattedSalePrice
      ? `Mức vé chính hãng hiện chỉ ${formattedSalePrice}, nhận ngay vé điện tử QR tiện lợi không lo xếp hàng mua vé giấy.`
      : `Đặt trước vé điện tử chính hãng từ ${merchantName} để nhận mã QR vào cổng nhanh gọn.`;

  const extraTipNarration =
    tips.length > 1
      ? ` Đặc biệt lưu ý thêm: ${tips.slice(1).join("; ")}.`
      : "";

  const personaOpeningVoice =
    persona === "family"
      ? `Nhà mình vừa có chuyến đi ${productName} tại ${location} cực kỳ ưng ý cho cả ông bà và các bé.`
      : persona === "foodie"
      ? `Hôm nay cùng mình trải nghiệm không gian và dịch vụ thực tế tại ${productName}, ${location} nhé!`
      : persona === "budget_traveler"
      ? `Anh em mê xê dịch đang lên lịch đi ${productName} ở ${location} thì xem ngay video thực tế này để tối ưu ngân sách nhé.`
      : `Mình chia sẻ nhanh kinh nghiệm thực tế tại ${productName}, ${location} để mọi người đi chơi trọn vẹn nhất.`;

  const scriptLines = [
    `[Video gốc Doanh nghiệp · Kịch bản & Lời thoại AI gợi ý]`,
    `Cảnh 1 (0s - 3s) [Hook]:`,
    `  Lời thoại: ${stripBannedInternalJargon(personaOpeningVoice)}`,
    `  Chữ hiển thị: ${hook}`,
    ``,
    `Cảnh 2 (3s - 15s) [Trải nghiệm & Mẹo thực tế]:`,
    `  Lời thoại: ${stripBannedInternalJargon(`Kinh nghiệm quan trọng nhất là: ${primaryTip}.${extraTipNarration}`)}`,
    `  Chữ hiển thị: 📍 Mẹo thực tế: ${primaryTip}`,
    ``,
    `Cảnh 3 (15s - 24s) [Thông tin vé & Quyền lợi xác thực]:`,
    `  Lời thoại: ${stripBannedInternalJargon(priceNarration)}`,
    `  Chữ hiển thị: ${formattedSalePrice ? `🎟️ Vé chính hãng: ${formattedSalePrice}` : `🎟️ Vé chính hãng từ ${merchantName}`}`,
    ``,
    `Cảnh 4 (24s - 30s) [Kêu gọi hành động - CTA]:`,
    `  Lời thoại: Bình luận từ khóa ${ctaKeyword} hoặc nhấn vào đường dẫn mua vé chính thức để nhận ưu đãi ngay hôm nay nhé!`,
    `  Chữ hiển thị: 👇 ĐẶT VÉ CHÍNH HÃNG · COMMENT "${ctaKeyword}"`,
  ];
  const script = scriptLines.join("\n");

  // 3. Caption mạng xã hội kèm Hashtag
  const hashtags = Array.from(
    new Set(
      [
        toHashtag(location),
        toHashtag(productName),
        "#DuLichVietNam",
        "#ReviewDuLich",
        "#KinhNghiemDuLich",
        "#TravelLink",
      ].filter(Boolean),
    ),
  ).join(" ");

  const captionBullets: string[] = [
    `📍 Điểm đến: ${productName} (${location})`,
    `💡 Mẹo thực tế: ${primaryTip}`,
  ];
  if (tips.length > 1) {
    for (const t of tips.slice(1, 3)) {
      captionBullets.push(`✅ Lưu ý: ${t}`);
    }
  }
  if (params.productDescription?.trim()) {
    captionBullets.push(
      `🌟 Điểm nổi bật: ${stripBannedInternalJargon(params.productDescription.trim())}`,
    );
  }
  if (formattedSalePrice) {
    captionBullets.push(
      formattedOriginalPrice
        ? `💰 Giá vé chính hãng: ${formattedSalePrice} (Giá gốc: ${formattedOriginalPrice} - Giảm ${discountPct}%)`
        : `💰 Giá vé chính hãng: ${formattedSalePrice}`,
    );
  }
  if (params.merchantPhone?.trim()) {
    captionBullets.push(`📞 Hotline hỗ trợ (${merchantName}): ${params.merchantPhone.trim()}`);
  }

  const caption = [
    hook,
    "",
    ...captionBullets,
    "",
    `👉 Đặt vé điện tử QR chính hãng hoặc bình luận "${ctaKeyword}" để được tư vấn lịch trình chi tiết!`,
    "",
    hashtags,
  ].join("\n");

  // 4. Official CTA (Bắt buộc có [LINK_MUA_VE] để Reseller gắn link affiliate)
  const cta = formattedSalePrice
    ? `Đặt ngay ${productName} chính hãng (${formattedSalePrice}) tại: [LINK_MUA_VE] hoặc Comment "${ctaKeyword}" nhận ưu đãi!`
    : `Đặt ngay ${productName} chính hãng từ ${merchantName} tại: [LINK_MUA_VE] hoặc Comment "${ctaKeyword}" nhận ưu đãi!`;

  return {
    persona,
    hook,
    script,
    caption,
    cta,
  };
}

/**
 * Chuẩn hóa URL video của Doanh nghiệp để luôn mang dấu hiệu nhận diện `merchant-upload` / `source=merchant_upload`
 * giúp Reseller Portal hiển thị rõ huy hiệu "Video gốc Doanh nghiệp · AI Caption".
 */
export function markMerchantUploadedVideoUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (
    trimmed.toLowerCase().includes("merchant-upload") ||
    trimmed.toLowerCase().includes("source=merchant")
  ) {
    return trimmed;
  }
  const separator = trimmed.includes("?") ? "&" : "?";
  return `${trimmed}${separator}source=merchant_upload`;
}

/**
 * Service xử lý Option 2: Doanh nghiệp tự tải lên Video có sẵn (hoặc chọn/dán URL video)
 * và AI tự động sinh Hook (3s), Caption mạng xã hội, Script/Lời thoại, và CTA kèm `[LINK_MUA_VE]`.
 */
export async function uploadMerchantOwnVideoAndGenerateCopy(
  client: SupabaseClient<Database>,
  merchantId: string,
  input: MerchantVideoUploadInput,
): Promise<MerchantVideoUploadResult> {
  const campaignId = input.campaignId?.trim();
  if (!campaignId) {
    return {
      success: false,
      errorType: "INVALID_INPUT",
      error: "Thiếu mã chiến dịch (campaign_id).",
    };
  }

  const hasVideoBuffer = Boolean(input.videoBuffer && input.videoBuffer.length > 0);
  const hasVideoUrl = Boolean(input.videoUrl && input.videoUrl.trim().length > 0);

  if (!hasVideoBuffer && !hasVideoUrl) {
    return {
      success: false,
      errorType: "INVALID_INPUT",
      error: "Vui lòng tải lên tệp video (.mp4, .mov, .webm) hoặc cung cấp đường dẫn URL video hợp lệ.",
    };
  }

  if (hasVideoBuffer && input.videoBuffer!.length > MAX_UPLOAD_VIDEO_BYTES) {
    return {
      success: false,
      errorType: "INVALID_INPUT",
      error: "Dung lượng tệp video vượt quá giới hạn tối đa 100MB.",
    };
  }

  // 1. Kiểm tra Campaign thuộc sở hữu của Merchant
  const { data: campaign, error: campaignError } = await client
    .from("campaigns")
    .select("id, merchant_id, product_id, name, target_location")
    .eq("id", campaignId)
    .maybeSingle();

  if (campaignError || !campaign) {
    return {
      success: false,
      errorType: "NOT_FOUND",
      error: "Không tìm thấy chiến dịch tương ứng.",
    };
  }

  if (campaign.merchant_id && campaign.merchant_id !== merchantId) {
    return {
      success: false,
      errorType: "FORBIDDEN",
      error: "Bạn không có quyền tải video cho chiến dịch của doanh nghiệp khác.",
    };
  }

  const effectiveProductId = input.productId?.trim() || campaign.product_id;
  if (!effectiveProductId) {
    return {
      success: false,
      errorType: "INVALID_INPUT",
      error: "Chiến dịch chưa liên kết với sản phẩm du lịch hợp lệ.",
    };
  }

  // 2. Truy vấn thông tin Product và Merchant để grounding 100% không bịa đặt
  const { data: product, error: productError } = await client
    .from("products")
    .select("id, merchant_id, name, description, sale_price, original_price")
    .eq("id", effectiveProductId)
    .maybeSingle();

  if (productError || !product) {
    return {
      success: false,
      errorType: "NOT_FOUND",
      error: "Không tìm thấy sản phẩm du lịch của chiến dịch.",
    };
  }

  const { data: merchant } = await client
    .from("merchants")
    .select("id, name, phone")
    .eq("id", merchantId)
    .maybeSingle();

  const merchantName = merchant?.name || "Doanh nghiệp du lịch";
  const merchantPhone = merchant?.phone ? String(merchant.phone).trim() : null;

  // 3. Lưu file video vào `public/videos/` và Supabase Storage (nếu người dùng upload file),
  // hoặc chuẩn hóa URL video nếu người dùng dán link / chọn video có sẵn.
  let finalVideoUrl = "";

  if (hasVideoBuffer && input.videoBuffer) {
    const rawExt = path.extname(input.originalFilename || ".mp4").toLowerCase();
    const ext = (ALLOWED_VIDEO_EXTENSIONS as readonly string[]).includes(rawExt)
      ? rawExt
      : ".mp4";
    const slug = slugifyFilename(input.title || product.name || campaign.name);
    const timestamp = Date.now();
    const filename = `merchant-upload-${slug}-${timestamp}${ext}`;

    // T2.3: Ưu tiên lưu và trả URL Public từ Supabase Storage (`campaign-videos`) cho môi trường Cloud/Docker
    try {
      if (client.storage && typeof client.storage.from === "function") {
        const contentType =
          input.mimeType ||
          (ext === ".webm"
            ? "video/webm"
            : ext === ".mov"
            ? "video/quicktime"
            : "video/mp4");
        const { error: uploadError } = await client.storage
          .from("campaign-videos")
          .upload(filename, input.videoBuffer, {
            contentType,
            upsert: true,
          });

        if (!uploadError) {
          const { data: publicUrlData } = client.storage
            .from("campaign-videos")
            .getPublicUrl(filename);
          if (publicUrlData?.publicUrl) {
            finalVideoUrl = publicUrlData.publicUrl;
          }
        }
      }
    } catch {
      // Fallback sang bản sao cục bộ bên dưới nếu Supabase Storage chưa bật
    }

    // Lưu bản sao cục bộ khi ở môi trường Dev hoặc khi upload Storage thất bại (an toàn nếu filesystem chỉ đọc)
    if (process.env.NODE_ENV !== "production" || !finalVideoUrl) {
      let localVideoUrl = "";
      try {
        const publicVideosDir = path.join(process.cwd(), "public", "videos");
        await fs.mkdir(publicVideosDir, { recursive: true });
        const localFilePath = path.join(publicVideosDir, filename);
        await fs.writeFile(localFilePath, input.videoBuffer);
        localVideoUrl = `/videos/${filename}`;
      } catch (fsErr: unknown) {
        console.warn(
          "[Video Upload Service] Không thể ghi file vào public/videos/:",
          fsErr instanceof Error ? fsErr.message : fsErr,
        );
      }

      if (!finalVideoUrl && localVideoUrl) {
        finalVideoUrl = localVideoUrl;
      }
    }

    if (!finalVideoUrl) {
      finalVideoUrl = `/videos/${filename}`;
    }
  } else if (hasVideoUrl && input.videoUrl) {
    const candidate = input.videoUrl.trim();
    if (
      !(candidate.startsWith("/") && !candidate.startsWith("//")) &&
      !/^https?:\/\//i.test(candidate)
    ) {
      return {
        success: false,
        errorType: "INVALID_INPUT",
        error: "Đường dẫn URL video phải bắt đầu bằng /videos/... hoặc http(s)://.",
      };
    }
    finalVideoUrl = markMerchantUploadedVideoUrl(candidate);
  }

  // 4. Đăng ký video vào `media_references` (platform: `upload`) nếu được yêu cầu (mặc định true)
  let mediaReferenceId: string | null = null;
  if (input.registerInLibrary !== false) {
    try {
      const mediaTitle =
        input.title?.trim() ||
        `Video gốc Doanh nghiệp - ${product.name || campaign.name}`;
      const { data: insertedMedia } = await client
        .from("media_references")
        .insert({
          merchant_id: merchantId,
          title: mediaTitle,
          video_url: finalVideoUrl,
          platform: "upload",
          style_tags: ["merchant-upload", "video-goc", "9:16"],
          duration: input.durationSec && input.durationSec > 0 ? Math.round(input.durationSec) : 30,
          analysis_metadata: {
            source: "merchant_own_video",
            campaign_id: campaignId,
            product_id: effectiveProductId,
          },
        })
        .select("id")
        .maybeSingle();

      if (insertedMedia?.id) {
        mediaReferenceId = insertedMedia.id;
      }
    } catch {
      // Không chặn luồng chính nếu bảng media_references không ghi được trong môi trường mock
    }
  }

  // 5. Tự động sinh bộ Hook (3s), Caption, Script/Lời thoại, và Official CTA (kèm [LINK_MUA_VE])
  const generatedCopy = generateGroundedMerchantVideoCopy({
    campaignName: campaign.name,
    productName: product.name,
    productDescription: product.description,
    location: campaign.target_location || "Đà Nẵng",
    salePrice: product.sale_price != null ? Number(product.sale_price) : null,
    originalPrice: product.original_price != null ? Number(product.original_price) : null,
    merchantName,
    merchantPhone,
    persona: input.persona,
    authenticTips: input.authenticTips,
  });

  const targetStatus: "approved" | "ready" = input.autoApprove ? "approved" : "ready";
  const durationSec =
    input.durationSec && input.durationSec > 0 ? Math.round(input.durationSec) : 30;

  // 6. Lưu bản ghi vào bảng `contents` với persona chuẩn Reseller và status (`approved` hoặc `ready`)
  const contentPayload = {
    campaign_id: campaignId,
    product_id: effectiveProductId,
    persona: generatedCopy.persona,
    hook: generatedCopy.hook,
    script: generatedCopy.script,
    caption: generatedCopy.caption,
    cta: generatedCopy.cta,
    video_url: finalVideoUrl,
    status: targetStatus,
    tracking_url: `https://travellink.vn/r/c_${campaignId.slice(0, 8)}`,
  };

  const { data: insertedContent, error: insertError } = await client
    .from("contents")
    .insert(contentPayload)
    .select("id, created_at")
    .single();

  if (insertError || !insertedContent) {
    return {
      success: false,
      errorType: "SERVER_ERROR",
      error:
        "Không thể lưu bản ghi nội dung video vào cơ sở dữ liệu: " +
        (insertError?.message || "Unknown DB error"),
    };
  }

  return {
    success: true,
    data: {
      content_id: insertedContent.id,
      campaign_id: campaignId,
      product_id: effectiveProductId,
      video_url: finalVideoUrl,
      status: targetStatus,
      persona: generatedCopy.persona,
      aspect_ratio: "9:16",
      duration_sec: durationSec,
      hook: generatedCopy.hook,
      script: generatedCopy.script,
      caption: generatedCopy.caption,
      cta: generatedCopy.cta,
      media_reference_id: mediaReferenceId,
      created_at: insertedContent.created_at || new Date().toISOString(),
    },
  };
}
