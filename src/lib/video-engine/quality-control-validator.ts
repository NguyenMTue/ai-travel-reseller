/**
 * AUTOMATED AI SAFETY & QUALITY CONTROL VALIDATOR (ZERO-HALLUCINATION GUARDRAIL)
 *
 * Đối chiếu JSON metadata của video (lời thoại, phụ đề dynamic, hook, CTA, End-Card)
 * trực tiếp với dữ liệu gốc từ bảng `products` và `merchants` trước khi xuất bản ra Reseller Content Feed.
 */

import {
  BANNED_INTERNAL_JARGON,
  normalizeVietnameseProductDiacritics,
  type DynamicSubtitleChunk,
} from "./ugc-script-generator.ts";

export interface DatabaseTruthForVideo {
  product: {
    id?: string;
    code?: string | null;
    name: string;
    sale_price: number;
    original_price?: number | null;
    policies?: string[] | null;
    inclusions?: string[] | null;
  };
  merchant: {
    id?: string;
    name: string;
    phone?: string | null;
  };
}

export interface VideoCandidateForQc {
  hookText?: string;
  voiceoverScript: string;
  ctaText: string;
  subtitles?: Array<string | DynamicSubtitleChunk>;
  usesScrollingMarquee?: boolean;
  allowsLandmarkMorphing?: boolean;
  endCard: {
    productName: string;
    merchantName: string;
    salePrice: number;
    originalPrice?: number | null;
    discountPercent?: number | null;
    showDiscountBadge?: boolean;
    hotline?: string | null;
    policies?: string[];
  };
}

export type QcViolationCode =
  | "SALE_PRICE_MISMATCH"
  | "ORIGINAL_PRICE_MISMATCH"
  | "HALLUCINATED_DISCOUNT_BADGE"
  | "DISCOUNT_PERCENT_MISMATCH"
  | "HOTLINE_MISMATCH"
  | "UNVERIFIED_POLICY_CLAIM"
  | "BANNED_INTERNAL_JARGON_DETECTED"
  | "SCROLLING_MARQUEE_FORBIDDEN"
  | "LANDMARK_MORPHING_FORBIDDEN"
  | "SUBTITLE_CHUNK_TOO_LONG"
  | "MISSING_AI_SALES_AGENT_CTA";

export interface QcViolationItem {
  code: QcViolationCode;
  field: string;
  message: string;
  expected?: string | number | boolean | null;
  actual?: string | number | boolean | null;
}

export interface VideoQualityControlResult {
  isValid: boolean;
  recommendedStatus: "APPROVED_FOR_FEED" | "REJECTED_HALLUCINATION";
  violations: QcViolationItem[];
  sanitizedEndCard: {
    productName: string;
    merchantName: string;
    salePrice: number;
    originalPrice: number | null;
    discountPercent: number | null;
    showDiscountBadge: boolean;
    hotline: string | null;
  };
}

/**
 * SYSTEM PROMPT CHUẨN CHO BƯỚC QUALITY CONTROL VALIDATOR (AI SAFETY GUARDRAIL)
 */
export const QUALITY_CONTROL_VALIDATOR_SYSTEM_PROMPT = `Bạn là AI Safety & Quality Control Auditor cho module AI Content Factory của nền tảng AI Travel Reseller Network Platform.
Nhiệm vụ của bạn là kiểm duyệt JSON metadata của video trước khi xuất bản ra Reseller Content Feed, đối chiếu nghiêm ngặt với dữ liệu gốc từ bảng \`products\` và \`merchants\`.

=== QUY TẮC KIỂM DUYỆT BẮT BUỘC (ZERO HALLUCINATION RULE) ===
1. Đối chiếu Giá bán & Khuyến mãi (Price & Discount Integrity):
   - \`sale_price\` trên phụ đề, lời thoại và End-Card phải khớp 100% với \`products.sale_price\`.
   - Nếu \`products.original_price\` là NULL hoặc \`<= products.sale_price\`, video TUYỆT ĐỐI KHÔNG được hiển thị badge giảm giá (\`showDiscountBadge\` phải là \`false\`, \`discountPercent\` phải là \`null\`). Bất kỳ con số giảm giá tự bịa nào đều phải bị đánh cờ \`HALLUCINATED_DISCOUNT_BADGE\`.
   - Nếu có \`original_price > sale_price\`, tỷ lệ phần trăm giảm giá phải bằng đúng \`round((original_price - sale_price) / original_price * 100)\`.
2. Đối chiếu Hotline & Đơn vị cung cấp (Merchant Identity & Hotline):
   - \`merchantName\` trên End-Card phải khớp với \`merchants.name\`.
   - \`hotline\` trên End-Card phải khớp 100% với \`merchants.phone\`. Nếu \`merchants.phone\` là NULL/rỗng, trường \`hotline\` trên End-Card phải ẩn (\`null\`), cấm tự bịa tổng đài giả.
3. Đối chiếu Chính sách & Quyền lợi (Policies & Inclusions):
   - Mọi cam kết về hoàn hủy, vé trẻ em, bảo hiểm, ăn uống xuất hiện trên phụ đề hoặc End-Card phải nằm trong danh sách \`products.policies\` hoặc \`products.inclusions\`.
4. Kiểm duyệt Từ ngữ nội bộ & Chuẩn UGC:
   - Cấm tuyệt đối các từ nội bộ: "chiến dịch", "reseller", "hệ thống", "affiliate", "merchant" trong lời thoại và phụ đề.
   - Cấm thanh chữ chạy ngang (Scrolling Marquee) và cấm biến dạng kiến trúc thật (Landmark Morphing).
   - CTA phải kích hoạt luồng hội thoại AI Sales Agent (Comment / Nhắn tin kèm mã sản phẩm / mã ưu đãi Reseller).

=== ĐỊNH DẠNG ĐẦU RA (STRICT JSON) ===
Trả về JSON object:
{
  "isValid": true,
  "recommendedStatus": "APPROVED_FOR_FEED | REJECTED_HALLUCINATION",
  "violations": [
    {
      "code": "SALE_PRICE_MISMATCH | HALLUCINATED_DISCOUNT_BADGE | HOTLINE_MISMATCH | BANNED_INTERNAL_JARGON_DETECTED | ...",
      "field": "endCard.discountPercent",
      "message": "Mô tả chi tiết sai lệch",
      "expected": null,
      "actual": 20
    }
  ]
}`;

const MONEY_EXTRACT_REGEX =
  /(?<![\p{L}\p{N}])(\d{1,3}(?:[.\s]\d{3})+|\d{4,9})\s*(?:đồng|vnd|vnđ|đ|₫)(?![\p{L}\p{N}])/giu;

function parseVndNumbersFromText(text: string): number[] {
  const results: number[] = [];
  for (const match of text.matchAll(MONEY_EXTRACT_REGEX)) {
    const rawDigits = match[1].replace(/[.\s]/g, "");
    const num = Number(rawDigits);
    if (Number.isFinite(num) && num > 0) {
      results.push(num);
    }
  }
  return results;
}

/**
 * Chuẩn hóa thông tin End-Card từ dữ liệu thật trong Database (Zero-Hallucination Binding):
 * Tự động ẩn badge giảm giá nếu `original_price` bị null hoặc `<= sale_price`,
 * và tự động ẩn hotline nếu `merchant.phone` bị null.
 */
export function sanitizeEndCardWithDatabaseTruth(
  truth: DatabaseTruthForVideo
): VideoQualityControlResult["sanitizedEndCard"] {
  const salePrice = Number(truth.product.sale_price);
  const rawOrig =
    typeof truth.product.original_price === "number" &&
    Number.isFinite(truth.product.original_price)
      ? Number(truth.product.original_price)
      : null;

  const hasValidDiscount = rawOrig !== null && rawOrig > salePrice && salePrice > 0;
  const discountPercent = hasValidDiscount
    ? Math.round(((rawOrig - salePrice) / rawOrig) * 100)
    : null;

  const cleanHotline =
    typeof truth.merchant.phone === "string" && truth.merchant.phone.trim().length > 0
      ? truth.merchant.phone.trim()
      : null;

  return {
    productName: normalizeVietnameseProductDiacritics(truth.product.name.trim()),
    merchantName: normalizeVietnameseProductDiacritics(truth.merchant.name.trim()),
    salePrice,
    originalPrice: hasValidDiscount ? rawOrig : null,
    discountPercent,
    showDiscountBadge: hasValidDiscount,
    hotline: cleanHotline,
  };
}

/**
 * Hàm Guardrail kiểm duyệt tự động toàn bộ JSON metadata của video đối chiếu với Database (`products` & `merchants`)
 */
export function validateUgcVideoQualityControl(
  candidate: VideoCandidateForQc,
  truth: DatabaseTruthForVideo
): VideoQualityControlResult {
  const violations: QcViolationItem[] = [];
  const sanitizedEndCard = sanitizeEndCardWithDatabaseTruth(truth);

  // 1. Kiểm tra sale_price trên End-Card
  if (Number(candidate.endCard.salePrice) !== sanitizedEndCard.salePrice) {
    violations.push({
      code: "SALE_PRICE_MISMATCH",
      field: "endCard.salePrice",
      message: `Giá bán trên End-Card (${candidate.endCard.salePrice}) không khớp với products.sale_price (${sanitizedEndCard.salePrice}).`,
      expected: sanitizedEndCard.salePrice,
      actual: candidate.endCard.salePrice,
    });
  }

  // 2. Kiểm tra giá tiền xuất hiện trong lời thoại & phụ đề
  const subtitleTexts = (candidate.subtitles || []).map((s) =>
    typeof s === "string" ? s : s.text
  );
  const fullSpokenAndSubtitles = [
    candidate.hookText || "",
    candidate.voiceoverScript,
    candidate.ctaText,
    ...subtitleTexts,
  ].join(" ");

  const allowedPrices = new Set<number>([sanitizedEndCard.salePrice]);
  if (sanitizedEndCard.originalPrice !== null) {
    allowedPrices.add(sanitizedEndCard.originalPrice);
  }

  for (const mentionedPrice of parseVndNumbersFromText(fullSpokenAndSubtitles)) {
    if (!allowedPrices.has(mentionedPrice)) {
      violations.push({
        code: "SALE_PRICE_MISMATCH",
        field: "voiceoverScript / subtitles",
        message: `Phát hiện mức giá tự bịa (${mentionedPrice}đ) trong lời thoại/phụ đề không khớp với dữ liệu gốc của Merchant.`,
        expected: sanitizedEndCard.salePrice,
        actual: mentionedPrice,
      });
    }
  }

  // 3. Kiểm tra original_price & Discount Badge (Zero Hallucination khi không có giảm giá)
  if (!sanitizedEndCard.showDiscountBadge) {
    if (
      candidate.endCard.showDiscountBadge === true ||
      (typeof candidate.endCard.discountPercent === "number" &&
        candidate.endCard.discountPercent > 0) ||
      (typeof candidate.endCard.originalPrice === "number" &&
        candidate.endCard.originalPrice > sanitizedEndCard.salePrice)
    ) {
      violations.push({
        code: "HALLUCINATED_DISCOUNT_BADGE",
        field: "endCard.showDiscountBadge",
        message:
          "Sản phẩm không có chương trình giảm giá (original_price là null hoặc <= sale_price), hệ thống bắt buộc phải ẩn badge giảm giá thay vì tự bịa con số.",
        expected: false,
        actual: true,
      });
    }
  } else {
    if (
      typeof candidate.endCard.originalPrice === "number" &&
      candidate.endCard.originalPrice !== sanitizedEndCard.originalPrice
    ) {
      violations.push({
        code: "ORIGINAL_PRICE_MISMATCH",
        field: "endCard.originalPrice",
        message: `Giá gốc trên End-Card (${candidate.endCard.originalPrice}) không khớp với products.original_price (${sanitizedEndCard.originalPrice}).`,
        expected: sanitizedEndCard.originalPrice,
        actual: candidate.endCard.originalPrice,
      });
    }
    if (
      typeof candidate.endCard.discountPercent === "number" &&
      candidate.endCard.discountPercent !== sanitizedEndCard.discountPercent
    ) {
      violations.push({
        code: "DISCOUNT_PERCENT_MISMATCH",
        field: "endCard.discountPercent",
        message: `Tỷ lệ giảm giá (${candidate.endCard.discountPercent}%) không khớp với tỷ lệ thực tế (${sanitizedEndCard.discountPercent}%).`,
        expected: sanitizedEndCard.discountPercent,
        actual: candidate.endCard.discountPercent,
      });
    }
  }

  // 4. Kiểm tra Hotline chính thức (merchants.phone)
  const candidateHotline = candidate.endCard.hotline?.trim() || null;
  if (candidateHotline !== sanitizedEndCard.hotline) {
    violations.push({
      code: "HOTLINE_MISMATCH",
      field: "endCard.hotline",
      message: `Hotline trên End-Card (${candidateHotline ?? "null"}) không khớp với merchants.phone (${sanitizedEndCard.hotline ?? "null"}).`,
      expected: sanitizedEndCard.hotline,
      actual: candidateHotline,
    });
  }

  // 5. Kiểm tra Policies (nếu có khai báo trên End-Card)
  if (candidate.endCard.policies && candidate.endCard.policies.length > 0) {
    const allowedPolicies = [
      ...(truth.product.policies || []),
      ...(truth.product.inclusions || []),
    ].map((p) => p.toLowerCase().trim());

    for (const policy of candidate.endCard.policies) {
      const cleanPolicy = policy.toLowerCase().trim();
      const matched = allowedPolicies.some(
        (allowed) => allowed.includes(cleanPolicy) || cleanPolicy.includes(allowed)
      );
      if (!matched) {
        violations.push({
          code: "UNVERIFIED_POLICY_CLAIM",
          field: "endCard.policies",
          message: `Chính sách "${policy}" không tồn tại trong dữ liệu xác thực của sản phẩm.`,
          expected: "Khớp 100% với products.policies / inclusions",
          actual: policy,
        });
      }
    }
  }

  // 6. Kiểm tra từ ngữ nội bộ bị cấm ("chiến dịch", "reseller", "hệ thống")
  const lowerContent = fullSpokenAndSubtitles.toLowerCase();
  for (const bannedWord of BANNED_INTERNAL_JARGON) {
    const regex = new RegExp(`(?<![\\p{L}\\p{N}])${bannedWord}(?![\\p{L}\\p{N}])`, "iu");
    if (regex.test(lowerContent)) {
      violations.push({
        code: "BANNED_INTERNAL_JARGON_DETECTED",
        field: "voiceoverScript / subtitles",
        message: `Phát hiện từ ngữ nội bộ bị cấm "${bannedWord}" trong lời thoại hoặc phụ đề video.`,
        expected: "Ngôn ngữ UGC tự nhiên của khách du lịch",
        actual: bannedWord,
      });
    }
  }

  // 7. Cấm chữ chạy ngang (Scrolling Marquee) & biến dạng kiến trúc (Landmark Morphing)
  if (candidate.usesScrollingMarquee === true) {
    violations.push({
      code: "SCROLLING_MARQUEE_FORBIDDEN",
      field: "usesScrollingMarquee",
      message: "Cấm sử dụng thanh chữ chạy ngang (Scrolling Marquee). Phải dùng Dynamic Subtitles trong Safe Zone.",
      expected: false,
      actual: true,
    });
  }

  if (candidate.allowsLandmarkMorphing === true) {
    violations.push({
      code: "LANDMARK_MORPHING_FORBIDDEN",
      field: "allowsLandmarkMorphing",
      message: "Cấm tạo hiệu ứng biến dạng (morphing) giữa các công trình kiến trúc thật.",
      expected: false,
      actual: true,
    });
  }

  // 8. Kiểm tra CTA đồng bộ luồng Attribution & AI Sales Agent
  const ctaLower = candidate.ctaText.toLowerCase();
  const hasCommentOrDmTrigger =
    ctaLower.includes("comment") ||
    ctaLower.includes("bình luận") ||
    ctaLower.includes("nhắn tin") ||
    ctaLower.includes("[link_mua_ve]");

  if (!hasCommentOrDmTrigger) {
    violations.push({
      code: "MISSING_AI_SALES_AGENT_CTA",
      field: "ctaText",
      message:
        "CTA thiếu lời kêu gọi Comment / Nhắn tin kích hoạt AI Sales Agent và gắn mã định danh Reseller/Sản phẩm.",
      expected:
        "Comment [MÃ_SẢN_PHẨM] hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng [MÃ_RESELLER] ngay nhé!",
      actual: candidate.ctaText,
    });
  }

  const isValid = violations.length === 0;
  return {
    isValid,
    recommendedStatus: isValid ? "APPROVED_FOR_FEED" : "REJECTED_HALLUCINATION",
    violations,
    sanitizedEndCard,
  };
}
