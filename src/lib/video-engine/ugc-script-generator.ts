/**
 * UGC + SOCIAL COMMERCE SCRIPT GENERATOR, TTS NORMALIZER & DYNAMIC SUBTITLES
 *
 * Tuân thủ 3 nguyên tắc cốt lõi của AI Content Factory:
 * 1. "Trông như người thật chia sẻ, nhưng thông tin chuẩn như nhân viên hãng" (UGC 2-3s/cảnh, 100% dữ liệu gốc Merchant).
 * 2. Đa dạng hóa theo Content Personas & Content Funnel (Discovery / Consideration / Conversion).
 * 3. Tối ưu cho chuyển đổi đơn hàng & kích hoạt AI Sales Agent qua Comment / DM Attribution.
 */

export type UgcPersonaId =
  | "local_guide"
  | "family_travel"
  | "couple_travel"
  | "budget_traveler"
  | "weekend_guide"
  | "foodie_checkin";

export type UgcFunnelStage = "DISCOVERY" | "CONSIDERATION" | "CONVERSION";

export interface UgcPersonaSpec {
  id: UgcPersonaId;
  label: string;
  pronounStyle: string;
  toneOfVoice: string;
  hookAngles: string[];
  focusAreas: string[];
}

export const UGC_PERSONA_CATALOG: Record<UgcPersonaId, UgcPersonaSpec> = {
  local_guide: {
    id: "local_guide",
    label: "Local Guide (Thổ địa bản xứ)",
    pronounStyle: "Mình - Bạn (xưng 'mình', gọi người xem là 'bạn' hoặc 'mọi người')",
    toneOfVoice: "Thật thà, rành đường đi nước bước, chia sẻ bí kíp thực tế chỉ dân địa phương mới biết.",
    hookAngles: [
      "Cảnh báo khung giờ đông khách / nắng gắt để tránh xếp hàng",
      "Bí mật góc ngắm cảnh / lối đi tắt tiết kiệm sức nhất",
    ],
    focusAreas: ["Thời điểm vàng trong ngày", "Mẹo di chuyển tối ưu", "Trải nghiệm văn hóa bản địa"],
  },
  family_travel: {
    id: "family_travel",
    label: "Family Travel (Gia đình đa thế hệ)",
    pronounStyle: "Nhà mình - Các gia đình / Bố mẹ",
    toneOfVoice: "Ấm áp, chu đáo, thực tế, quan tâm đến sức khỏe ông bà và niềm vui của trẻ nhỏ.",
    hookAngles: [
      "Đi cùng ông bà và bé nhỏ làm sao không phải leo bộ mệt?",
      "Kinh nghiệm chọn gói có sẵn thang máy / buffet để cả nhà nhàn tênh",
    ],
    focusAreas: ["Tiện ích thang máy / cáp treo êm ái", "Khu vui chơi & nhà hàng nghỉ chân", "Lịch trình thong thả"],
  },
  couple_travel: {
    id: "couple_travel",
    label: "Couple Travel (Cặp đôi & Check-in lãng mạn)",
    pronounStyle: "Tụi mình - Hai bạn / Các cặp đôi",
    toneOfVoice: "Cảm xúc, tinh tế, giàu hình ảnh, tập trung vào không gian riêng tư và góc chụp kỷ niệm.",
    hookAngles: [
      "Góc chụp ảnh đôi không dính đám đông ít ai để ý",
      "Khoảnh khắc ánh sáng / hoàng hôn đẹp nhất cho hai người",
    ],
    focusAreas: ["Tọa độ check-in lãng mạn", "Ánh sáng bình minh / hoàng hôn", "Không gian kiến trúc & ẩm thực"],
  },
  budget_traveler: {
    id: "budget_traveler",
    label: "Budget Traveler (Du lịch thông minh & Tối ưu chi phí)",
    pronounStyle: "Mình - Anh em / Các bạn mê xê dịch",
    toneOfVoice: "Thẳng thắn, rõ ràng từng khoản chi phí, chỉ ra giá trị thực nhận so với số tiền bỏ ra.",
    hookAngles: [
      "Bóc tách chi phí thật: đặt sao để không bị mua đắt tại quầy?",
      "Với mức giá này thì bao gồm những quyền lợi gì đã xác nhận?",
    ],
    focusAreas: ["Minh bạch giá bán & giá gốc", "Các hạng mục đã bao gồm trong vé", "Mã ưu đãi tiết kiệm thật"],
  },
  weekend_guide: {
    id: "weekend_guide",
    label: "Weekend Guide (Lịch trình đi trốn cuối tuần)",
    pronounStyle: "Mình - Bạn",
    toneOfVoice: "Năng động, gọn gàng, giúp người bận rộn lên lịch trình nhanh gọn không cần suy nghĩ nhiều.",
    hookAngles: [
      "Cuối tuần chỉ có vài tiếng thì đi đâu vừa đẹp vừa tiện?",
      "Lịch trình gọn lẹ quét QR vào thẳng cổng không mất thời gian chờ",
    ],
    focusAreas: ["Tiện lợi đặt vé điện tử QR", "Lộ trình tham quan gọn theo giờ", "Điểm nhấn phải thử ngay"],
  },
  foodie_checkin: {
    id: "foodie_checkin",
    label: "Foodie & Check-in (Ẩm thực & Trải nghiệm)",
    pronounStyle: "Mình - Mọi người / Hội mê ăn ngon",
    toneOfVoice: "Hào hứng, miêu tả chân thực hương vị món ăn và không khí lễ hội.",
    hookAngles: [
      "Điểm đến này không chỉ có cảnh đẹp mà khu ẩm thực mới là thứ gây thương nhớ!",
      "Review thật các món đặc sản trong gói vé có đáng thử không?",
    ],
    focusAreas: ["Thực đơn buffet / đặc sản bản địa", "Không gian nhà hàng", "Kết hợp ăn ngon và chụp ảnh đẹp"],
  },
};

/**
 * Danh sách từ ngữ nội bộ hệ thống BỊ CẤM TUYỆT ĐỐI trong lời thoại và phụ đề video
 */
export const BANNED_INTERNAL_JARGON = [
  "chiến dịch",
  "reseller",
  "hệ thống",
  "affiliate",
  "hoa hồng đại lý",
  "koc",
  "merchant",
  "storefront",
  "sub-agent",
  "pipeline",
] as const;

export interface DynamicSubtitleChunk {
  index: number;
  text: string;
  wordCount: number;
  startSec: number;
  endSec: number;
  safeZonePosition: "LOWER_MIDDLE_SAFE_ZONE" | "CENTER_SAFE_ZONE";
}

export interface VerifiedProductContextForScript {
  productId: string;
  productCode?: string;
  ctaKeyword?: string;
  productName: string;
  merchantName: string;
  location: string;
  salePrice: number;
  originalPrice?: number | null;
  hotline?: string | null;
  openingHours?: string | null;
  policies?: string[];
  inclusions?: string[];
  authenticTips?: string[];
  resellerCode?: string;
}

/**
 * Chuẩn hóa dấu tiếng Việt cho tên địa danh / sản phẩm du lịch bị lưu thiếu dấu (VD: "Ba Na Hills" -> "Bà Nà Hills")
 */
export function normalizeVietnameseProductDiacritics(rawText: string): string {
  if (!rawText) return "";
  return rawText
    .replace(/\bBa\s+Na\s+Hills\b/giu, "Bà Nà Hills")
    .replace(/\bBa\s+Na\b(?=\s+(?:Mountain|Cable|Resort|Sun\s*World))/giu, "Bà Nà")
    .replace(/\bCau\s+Vang\b/giu, "Cầu Vàng")
    .replace(/\bLang\s+Phap\b/giu, "Làng Pháp")
    .replace(/\bNgu\s+Hanh\s+Son\b/giu, "Ngũ Hành Sơn")
    .replace(/\bHuyen\s+Khong\b/giu, "Huyền Không")
    .replace(/\bCu\s+Lao\s+Cham\b/giu, "Cù Lao Chàm")
    .replace(/\bHoi\s+An\b/giu, "Hội An")
    .replace(/\bDa\s+Nang\b/giu, "Đà Nẵng")
    .replace(/\bSong\s+Han\b/giu, "Sông Hàn")
    .replace(/\bCau\s+Rong\b/giu, "Cầu Rồng")
    .replace(/\bSon\s+Tra\b/giu, "Sơn Trà")
    .replace(/\bLinh\s+Ung\b/giu, "Linh Ứng")
    .replace(/\bNon\s+Nuoc\b/giu, "Non Nước")
    .replace(/\bMy\s+Khe\b/giu, "Mỹ Khê")
    .replace(/\bPhu\s+Quoc\b/giu, "Phú Quốc")
    .replace(/\bHa\s+Long\b/giu, "Hạ Long")
    .replace(/\bPhong\s+Nha\s+Ke\s+Bang\b/giu, "Phong Nha - Kẻ Bàng")
    .replace(/[ \t]{2,}/g, " ");
}

/**
 * Đồng bộ Keyword Trigger (`campaign.cta_keyword`) duy nhất cho cả Audio TTS và End-Card.
 * Tránh tuyệt đối tình trạng lời thoại đọc "BANA" nhưng End-Card hiển thị "TOUR".
 */
export function resolveCampaignCtaKeyword(context: {
  ctaKeyword?: string | null;
  productCode?: string | null;
  campaignName?: string | null;
  productName?: string | null;
  location?: string | null;
}): string {
  const explicit = (context.ctaKeyword || context.productCode || "").trim().toUpperCase();
  if (explicit && explicit !== "TOUR" && explicit !== "[MÃ_SẢN_PHẨM]") {
    return explicit;
  }

  const combined = normalizeVietnameseProductDiacritics(
    `${context.campaignName || ""} ${context.productName || ""} ${context.location || ""}`
  ).toLowerCase();

  if (
    combined.includes("bà nà") ||
    combined.includes("bana") ||
    combined.includes("cầu vàng") ||
    combined.includes("làng pháp")
  ) {
    return "BANA";
  }
  if (
    combined.includes("ngũ hành sơn") ||
    combined.includes("huyền không") ||
    combined.includes("non nước")
  ) {
    return "NHS";
  }
  if (combined.includes("cù lao chàm")) {
    return "CLC";
  }
  if (combined.includes("hội an")) {
    return "HOIAN";
  }

  return explicit || "TOUR";
}

/**
 * Từ điển phát âm tiếng Việt (Pronunciation Dictionary) cho các từ tiếng Anh / viết tắt phổ biến
 * trước khi gửi qua Edge-TTS để giọng đọc tiếng Việt phát âm tự nhiên, mượt mà.
 */
export const TTS_PRONUNCIATION_DICTIONARY: ReadonlyArray<{
  pattern: RegExp;
  replacement: string;
}> = [
  { pattern: /\b(?:Bà\s+Nà|Ba\s+Na)\s+Hills\b/giu, replacement: "Bà Nà Hiu" },
  { pattern: /\bSun\s*World\b/giu, replacement: "Săn Guơ" },
  { pattern: /\bQR\s*Code\b/giu, replacement: "mã Quy Rờ" },
  { pattern: /\bQR\b/giu, replacement: "Quy Rờ" },
  { pattern: /\bvouchers?\b/giu, replacement: "vâu chờ" },
  { pattern: /\bcheck[\s-]*in\b/giu, replacement: "chếch in" },
  { pattern: /\bbuffet\b/giu, replacement: "búp phê" },
  { pattern: /\bcombo\b/giu, replacement: "com bo" },
  { pattern: /\breviews?\b/giu, replacement: "ri viu" },
  { pattern: /\bresorts?\b/giu, replacement: "ri sọt" },
  { pattern: /\bhotline\b/giu, replacement: "hót lai" },
  { pattern: /\bonline\b/giu, replacement: "on lai" },
  { pattern: /\bケーブル|cable\s*car\b/giu, replacement: "cáp treo" },
  { pattern: /\bFantasy\s+Park\b/giu, replacement: "Phan Ta Si Pác" },
  { pattern: /\bGolden\s+Bridge\b/giu, replacement: "Cầu Vàng" },
  { pattern: /\bComment\b/giu, replacement: "Bình luận" },
];

export function applyTtsPronunciationDictionary(rawText: string): string {
  if (!rawText) return "";
  let result = normalizeVietnameseProductDiacritics(rawText);
  for (const entry of TTS_PRONUNCIATION_DICTIONARY) {
    result = result.replace(entry.pattern, entry.replacement);
  }
  return result;
}

/**
 * Kiểm tra và ngắt các câu quá dài (> maxWordsPerSentence từ) thành các mệnh đề ngắn gọn
 * có dấu phẩy/dấu chấm hợp lý và hậu tố an toàn để bộ đọc TTS không bị hụt hơi hay cắt mất từ cuối câu.
 */
export function enforceTtsSentenceLengthBounds(
  text: string,
  maxWordsPerClause = 24
): string {
  if (!text || !text.trim()) return "";

  const sentences = text
    .split(/(?<=[.!?])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);

  const processedSentences = sentences.map((sentence) => {
    const clauses = sentence.split(/,\s*/u).filter(Boolean);
    const balancedClauses: string[] = [];

    for (const clause of clauses) {
      const words = clause.trim().split(/\s+/u).filter(Boolean);
      if (words.length <= maxWordsPerClause) {
        balancedClauses.push(words.join(" "));
      } else {
        // Tự động chèn nhịp nghỉ tự nhiên TRƯỚC các liên từ hoặc sau mỗi maxWordsPerClause từ (tránh ngắt sau số hoặc chữ "giờ")
        let chunk: string[] = [];
        for (let i = 0; i < words.length; i++) {
          const w = words[i];
          const prevW = i > 0 ? words[i - 1].toLowerCase() : "";
          const lowerW = w.toLowerCase();
          const isBreakBeforeConjunction =
            chunk.length >= 10 &&
            ["và", "hoặc", "nhưng", "để", "cùng", "kèm", "với", "rồi", "nên"].includes(lowerW);

          if (isBreakBeforeConjunction) {
            balancedClauses.push(chunk.join(" "));
            chunk = [w];
            continue;
          }

          chunk.push(w);
          const isMidNumberOrTime = /^\d+$/.test(w) || ["giờ", "phút", "ngày", "tháng"].includes(lowerW) || /^\d+$/.test(prevW);
          if (chunk.length >= maxWordsPerClause && !isMidNumberOrTime) {
            balancedClauses.push(chunk.join(" "));
            chunk = [];
          }
        }
        if (chunk.length > 0) {
          if (chunk.length <= 3 && balancedClauses.length > 0) {
            balancedClauses[balancedClauses.length - 1] += " " + chunk.join(" ");
          } else {
            balancedClauses.push(chunk.join(" "));
          }
        }
      }
    }

    let joined = balancedClauses.join(", ");
    if (!/[.!?]$/.test(joined)) {
      joined += ".";
    }
    return joined;
  });

  return processedSentences.join(" ");
}

/**
 * Chuẩn hóa chuỗi Persona từ UI/API về UgcPersonaId chuẩn
 */
export function resolveUgcPersona(rawPersona?: string | null): UgcPersonaSpec {
  const clean = (rawPersona || "").toLowerCase().trim();
  if (clean.includes("family") || clean.includes("gia đình")) {
    return UGC_PERSONA_CATALOG.family_travel;
  }
  if (clean.includes("couple") || clean.includes("cặp đôi")) {
    return UGC_PERSONA_CATALOG.couple_travel;
  }
  if (clean.includes("budget") || clean.includes("tiết kiệm")) {
    return UGC_PERSONA_CATALOG.budget_traveler;
  }
  if (clean.includes("weekend") || clean.includes("cuối tuần")) {
    return UGC_PERSONA_CATALOG.weekend_guide;
  }
  if (clean.includes("food") || clean.includes("ẩm thực")) {
    return UGC_PERSONA_CATALOG.foodie_checkin;
  }
  return UGC_PERSONA_CATALOG.local_guide;
}

/**
 * Sinh câu Call-To-Action (CTA) chuẩn Social Commerce kích hoạt AI Sales Agent qua Comment / DM
 * và gắn mã định danh sản phẩm + mã ưu đãi Reseller.
 * Đảm bảo keyword trigger (`campaign.cta_keyword`) đồng bộ 100% giữa Audio TTS và nút End-Card.
 */
export function buildSocialCommerceCta(params: {
  ctaKeyword?: string;
  productCode?: string;
  resellerCode?: string;
  campaignName?: string;
  productName?: string;
  location?: string;
  useTemplatePlaceholders?: boolean;
}): {
  ctaKeyword: string;
  spokenCta: string;
  onScreenCta: string;
  templateCta: string;
} {
  const templateCta =
    "Comment [MÃ_SẢN_PHẨM] hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng [MÃ_RESELLER] ngay nhé!";

  const resolvedKeyword = params.useTemplatePlaceholders
    ? "[MÃ_SẢN_PHẨM]"
    : resolveCampaignCtaKeyword({
        ctaKeyword: params.ctaKeyword,
        productCode: params.productCode,
        campaignName: params.campaignName,
        productName: params.productName,
        location: params.location,
      });

  const prodCode = (resolvedKeyword || "[MÃ_SẢN_PHẨM]").trim();
  const resCode = (params.resellerCode || "[MÃ_RESELLER]").trim();

  if (params.useTemplatePlaceholders) {
    return {
      ctaKeyword: "[MÃ_SẢN_PHẨM]",
      spokenCta: templateCta,
      onScreenCta: "COMMENT [MÃ_SẢN_PHẨM] NHẬN MÃ [MÃ_RESELLER]",
      templateCta,
    };
  }

  return {
    ctaKeyword: prodCode,
    spokenCta: `Comment ${prodCode} hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng ${resCode} ngay nhé!`,
    onScreenCta: `COMMENT ${prodCode} · NHẬN MÃ ${resCode}`,
    templateCta,
  };
}

/**
 * Loại bỏ các từ ngữ nội bộ ("chiến dịch", "reseller", "hệ thống"...) khỏi văn bản hiển thị hoặc lời thoại
 */
export function stripBannedInternalJargon(text: string): string {
  if (!text) return "";
  let cleaned = text;
  cleaned = cleaned
    .replace(/(?<![\p{L}\p{N}])trong chiến dịch này(?![\p{L}\p{N}])/giu, "đợt này")
    .replace(/(?<![\p{L}\p{N}])chiến dịch(?![\p{L}\p{N}])/giu, "hành trình")
    .replace(/(?<![\p{L}\p{N}])reseller(?![\p{L}\p{N}])/giu, "cộng sự du lịch")
    .replace(/(?<![\p{L}\p{N}])hệ thống(?![\p{L}\p{N}])/giu, "đơn vị cung cấp")
    .replace(/(?<![\p{L}\p{N}])affiliate(?![\p{L}\p{N}])/giu, "đối tác")
    .replace(/(?<![\p{L}\p{N}])merchant(?![\p{L}\p{N}])/giu, "nhà cung cấp");

  return cleaned.replace(/\s+/g, " ").trim();
}

/**
 * Tiền xử lý & Chuẩn hóa văn bản trước khi đưa vào TTS (Text-to-Speech):
 * 1. Loại bỏ từ ngữ nội bộ cấm ("chiến dịch", "reseller", "hệ thống").
 * 2. Áp dụng Từ điển phát âm tiếng Việt (Pronunciation Dictionary: "Ba Na Hills"/"Bà Nà Hills" -> "Bà Nà Hiu", "QR" -> "Quy Rờ", "voucher" -> "vâu chờ"...).
 * 3. Xóa từ lặp liên tiếp (VD: "đi đi", "vé vé").
 * 4. Chuẩn hóa chữ viết tắt tiền tệ, thời gian, ký hiệu (8h30 -> 8 giờ 30, 950.000đ -> 950.000 đồng) để TTS đọc chuẩn tiếng Việt.
 * 5. Kiểm tra độ dài câu & chèn dấu ngắt nghỉ hợp lý, kết thúc bằng dấu chấm để giọng AI không bao giờ bị cắt mất từ cuối câu.
 */
export function normalizeTextForTts(rawText: string): string {
  if (!rawText || !rawText.trim()) return "";

  let text = stripBannedInternalJargon(rawText);

  // 1. Áp dụng Từ điển phát âm tiếng Việt (Pronunciation Dictionary)
  text = applyTtsPronunciationDictionary(text);

  // 2. Chuyển tag [pause ...] hoặc [breath] thành dấu ngắt câu tự nhiên
  text = text
    .replace(/\[pause\s*[\d.]*s?\]/giu, ", ")
    .replace(/\[breath\]/giu, ", ")
    .replace(/\[[^\]]*\]/gu, " ");

  // 3. Chuẩn hóa giờ giấc (VD: 8h30 -> 8 giờ 30, 9h -> 9 giờ)
  text = text
    .replace(/\b(\d{1,2})h(\d{2})\b/giu, "$1 giờ $2")
    .replace(/\b(\d{1,2})h(?![\p{L}\p{N}])/giu, "$1 giờ");

  // 4. Chuẩn hóa tiền tệ & phần trăm (VD: 950.000đ / 950.000 ₫ / 950.000 VNĐ -> 950.000 đồng, 15% -> 15 phần trăm)
  text = text
    .replace(/(\d)\s*(?:đ|₫|vnd|vnđ)(?![\p{L}\p{N}])/giu, "$1 đồng")
    .replace(/(\d+)\s*%/gu, "$1 phần trăm");

  // 5. Loại bỏ emoji và ký tự đặc biệt gây vấp giọng đọc
  text = text
    .replace(
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F100}-\u{1F1FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu,
      " "
    )
    .replace(/[•·|⚡🔥✨👉👇⚠️📍🎟️]/gu, ", ");

  // 6. Xóa từ đơn tiếng Việt bị lặp liên tiếp (sử dụng Unicode lookbehind/lookahead vì \b không nhận diện chữ có dấu tiếng Việt)
  text = text.replace(/(?<![\p{L}\p{N}])(\p{L}+)\s+\1(?![\p{L}\p{N}])/giu, "$1");

  // 7. Dọn khoảng trắng và dấu câu thừa (không chèn khoảng trắng vào giữa số có dấu chấm phân cách hàng nghìn như 950.000)
  text = text
    .replace(/\s*,\s*,+/gu, ", ")
    .replace(/\s*\.\s*\.+/gu, ". ")
    .replace(/\s+([,.;!?])/gu, "$1")
    .replace(/([,.;!?])([^\s\d])/gu, "$1 $2")
    .replace(/\s+/gu, " ")
    .trim();

  // 8. Kiểm tra độ dài câu để ngắt các câu quá dài và đảm bảo luôn kết thúc bằng dấu chấm rõ ràng
  text = enforceTtsSentenceLengthBounds(text, 24);

  if (text && !/[.!?]$/.test(text)) {
    text += ".";
  }

  return text;
}

/**
 * Chia lời thoại thành chuỗi Dynamic Subtitles ngắn gọn (3–5 từ/nhịp)
 * hiển thị ở TikTok/Reels Safe Zone (tránh bị che bởi nút like/comment bên phải và caption bên dưới).
 */
export function buildDynamicSubtitleChunks(
  voiceoverText: string,
  totalDurationSec: number,
  startOffsetSec = 0,
  wordsPerChunk = 4
): DynamicSubtitleChunk[] {
  const clean = stripBannedInternalJargon(voiceoverText)
    .replace(/\[pause\s*[\d.]*s?\]/giu, " ")
    .replace(/\[breath\]/giu, " ")
    .replace(
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F600}-\u{1F64F}]/gu,
      ""
    )
    .replace(/\s+/gu, " ")
    .trim();

  if (!clean) return [];

  const allWords = clean.split(/\s+/).filter(Boolean);
  if (allWords.length === 0) return [];

  const clampedMaxWords = Math.min(5, Math.max(3, wordsPerChunk));
  const rawChunks: string[][] = [];
  let current: string[] = [];

  for (const word of allWords) {
    current.push(word);
    const endsWithPunctuation = /[,.;!?]$/.test(word);
    if (
      current.length >= clampedMaxWords ||
      (current.length >= 3 && endsWithPunctuation)
    ) {
      rawChunks.push(current);
      current = [];
    }
  }

  if (current.length > 0) {
    if (current.length < 3 && rawChunks.length > 0) {
      const last = rawChunks[rawChunks.length - 1];
      if (last.length + current.length <= 5) {
        last.push(...current);
      } else {
        rawChunks.push(current);
      }
    } else {
      rawChunks.push(current);
    }
  }

  const totalWords = rawChunks.reduce((sum, c) => sum + c.length, 0);
  let cursor = startOffsetSec;
  const result: DynamicSubtitleChunk[] = [];

  for (let i = 0; i < rawChunks.length; i++) {
    const chunkWords = rawChunks[i];
    const ratio = chunkWords.length / Math.max(1, totalWords);
    const chunkDur =
      i === rawChunks.length - 1
        ? Math.max(0.6, startOffsetSec + totalDurationSec - cursor)
        : Math.max(0.6, Number((totalDurationSec * ratio).toFixed(2)));
    const endSec = Number((cursor + chunkDur).toFixed(2));

    result.push({
      index: i + 1,
      text: chunkWords.join(" ").replace(/[,.;]+$/, ""),
      wordCount: chunkWords.length,
      startSec: Number(cursor.toFixed(2)),
      endSec,
      safeZonePosition: i === 0 ? "CENTER_SAFE_ZONE" : "LOWER_MIDDLE_SAFE_ZONE",
    });

    cursor = endSec;
  }

  return result;
}

/**
 * SYSTEM PROMPT CHUẨN CHO BƯỚC SCRIPT GENERATOR (UGC + SOCIAL COMMERCE)
 */
export const UGC_SCRIPT_GENERATOR_SYSTEM_PROMPT = `Bạn là UGC Script Director của module AI Content Factory thuộc nền tảng AI Travel Reseller Network Platform.
Nhiệm vụ của bạn là biên tập kịch bản video dọc 9:16 (TikTok / Facebook Reels / Instagram Reels) kết hợp phong cách UGC (User-Generated Content) đời thường với độ chính xác thương mại tuyệt đối (Social Commerce).

=== 0. BA NGUYÊN TẮC CỐT LÕI BẮT BUỘC TUÂN THỦ ===
1. "Trông như người thật chia sẻ, nhưng thông tin chuẩn như nhân viên hãng":
   - TUYỆT ĐỐI KHÔNG viết giọng đọc thông cáo báo chí hay TVC quảng cáo truyền thống.
   - Sử dụng nhịp cắt nhanh (2–3 giây/cảnh), câu văn ngắn gọn, tự nhiên như người vừa đi trải nghiệm thực tế về kể lại cho bạn bè.
   - Mọi con số về giá bán (sale_price), giá niêm yết (original_price), giờ mở cửa, điều kiện áp dụng, hotline và quyền lợi vé PHẢI khớp 100% với <VERIFIED_MERCHANT_DATA>. Nếu một trường dữ liệu là null/không có, tuyệt đối không tự suy diễn hay bịa ra.
2. Đa dạng hóa theo Persona & Phễu nội dung (Content Funnel):
   - Nhập vai đúng ngôi xưng hô (ngôi thứ nhất/thứ hai gần gũi) của Persona được chỉ định: Local Guide, Family Travel, Couple Travel, Budget Traveler, Weekend Guide, hoặc Foodie & Check-in.
   - Phân tầng rõ mục tiêu theo Funnel:
     * DISCOVERY: Tập trung vào mẹo thực tế, khung giờ vàng, góc ẩn ít người biết.
     * CONSIDERATION: Review chi tiết trải nghiệm thực tế, so sánh quyền lợi trong gói vé để giải đáp băn khoăn.
     * CONVERSION: Nêu rõ mức giá đã xác nhận, tiện ích vé QR vào cổng và thúc đẩy tương tác nhận mã ưu đãi.
3. Tối ưu cho chuyển đổi đơn hàng & AI Sales Agent:
   - Mục tiêu tối thượng của video là kích hoạt cuộc hội thoại mua hàng (Comment / DM) cho AI Sales Agent và tạo ra đơn hàng thực tế (Attributed GMV).

=== 1. QUY TẮC NGÔN NGỮ, HOOK 3 GIÂY & DYNAMIC SUBTITLES ===
- CẤM TỪ NGỮ NỘI BỘ: Tuyệt đối KHÔNG xuất hiện các từ "chiến dịch", "reseller", "hệ thống", "affiliate", "merchant", "pipeline" trong lời thoại (voiceover) hay phụ đề (subtitles).
- CẤU TRÚC HOOK 3 GIÂY ĐẦU: Cảnh đầu tiên (0–3s) phải đánh thẳng vào mẹo thực tế, cảnh báo hữu ích hoặc sự tò mò của khách du lịch (Ví dụ: "Đi Bà Nà Hills đừng đi sau 9 giờ sáng nếu không muốn xếp hàng cả tiếng...").
- DYNAMIC SUBTITLES (SAFE ZONE): Không dùng chữ chạy ngang (scrolling marquee). Phụ đề mỗi nhịp chỉ gồm 3–5 từ súc tích, đặt trong vùng an toàn (Safe Zone) của TikTok/Reels.
- ĐỒNG BỘ LUỒNG ATTRIBUTION & AI SALES AGENT (CTA):
  Không kêu gọi chung chung kiểu "bấm vào link bên dưới" dễ bị bóp tương tác trên tài khoản cá nhân. Bắt buộc sử dụng cấu trúc CTA kích thích bình luận/nhắn tin kèm mã định danh:
  "Comment [MÃ_SẢN_PHẨM] hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng [MÃ_RESELLER] ngay nhé!"

=== 2. ĐỊNH DẠNG ĐẦU RA (STRICT JSON) ===
Chỉ trả về duy nhất 1 JSON object hợp lệ (không bọc markdown, không giải thích ngoài JSON) theo đúng cấu trúc:
{
  "title": "Tiêu đề UGC hấp dẫn",
  "persona": "local_guide | family_travel | couple_travel | budget_traveler | weekend_guide | foodie_checkin",
  "funnelStage": "DISCOVERY | CONSIDERATION | CONVERSION",
  "targetDurationSec": 35,
  "hook3s": "Câu hook 3 giây đầu đánh vào mẹo thực tế / cảnh báo",
  "scenes": [
    {
      "sceneNumber": 1,
      "role": "HOOK | EXPERIENCE | PRICING_AND_QR | CTA",
      "durationSec": 3.0,
      "assetPreference": "REAL_MERCHANT_ASSET_FIRST",
      "voiceoverText": "Lời thoại tự nhiên đã chuẩn hóa để đưa vào TTS...",
      "dynamicSubtitles": ["Cụm 3-5 từ nhịp 1", "Cụm 3-5 từ nhịp 2"]
    }
  ],
  "cta": {
    "spokenText": "Comment [MÃ_SẢN_PHẨM] hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng [MÃ_RESELLER] ngay nhé!",
    "onScreenText": "COMMENT [MÃ_SẢN_PHẨM] · NHẬN MÃ [MÃ_RESELLER]",
    "productCode": "[MÃ_SẢN_PHẨM]",
    "resellerCode": "[MÃ_RESELLER]"
  },
  "endCardMetadata": {
    "productName": "Tên sản phẩm chính xác từ DB",
    "merchantName": "Tên đơn vị cung cấp chính xác từ DB",
    "salePrice": 950000,
    "originalPrice": 1150000,
    "discountPercent": 17,
    "hotline": "Số điện thoại từ merchants.phone hoặc null",
    "showDiscountBadge": true
  }
}`;

/**
 * Xây dựng cặp System + User Prompt hoàn chỉnh cho UGC Script Generator
 */
export function buildUgcScriptGeneratorPrompt(params: {
  persona?: string | null;
  funnelStage?: UgcFunnelStage;
  targetDurationSec?: number;
  product: VerifiedProductContextForScript;
}): { system: string; user: string } {
  const personaSpec = resolveUgcPersona(params.persona);
  const funnelStage = params.funnelStage || "CONVERSION";
  const targetDurationSec = params.targetDurationSec || 35;

  const hasValidDiscount =
    typeof params.product.originalPrice === "number" &&
    params.product.originalPrice > params.product.salePrice;

  const discountPercent = hasValidDiscount
    ? Math.round(
        ((params.product.originalPrice! - params.product.salePrice) /
          params.product.originalPrice!) *
          100
      )
    : null;

  const ctaSpec = buildSocialCommerceCta({
    productCode: params.product.productCode,
    resellerCode: params.product.resellerCode,
    useTemplatePlaceholders: !params.product.productCode && !params.product.resellerCode,
  });

  const user = `Hãy viết kịch bản video UGC 9:16 thời lượng ${targetDurationSec} giây theo đúng PERSONA và FUNNEL dưới đây.

<PERSONA_AND_FUNNEL>
persona_id: ${personaSpec.id}
persona_label: ${personaSpec.label}
pronoun_style: ${personaSpec.pronounStyle}
tone_of_voice: ${personaSpec.toneOfVoice}
funnel_stage: ${funnelStage}
hook_angles: ${personaSpec.hookAngles.join(" | ")}
focus_areas: ${personaSpec.focusAreas.join(" | ")}
</PERSONA_AND_FUNNEL>

<VERIFIED_MERCHANT_DATA>
product_id: ${params.product.productId}
product_code: ${params.product.productCode || "[MÃ_SẢN_PHẨM]"}
product_name: ${params.product.productName}
merchant_name: ${params.product.merchantName}
location: ${params.product.location}
sale_price_vnd: ${params.product.salePrice}
original_price_vnd: ${params.product.originalPrice ?? "NULL_NO_DISCOUNT"}
discount_percent: ${discountPercent !== null ? `${discountPercent}%` : "NULL_HIDE_BADGE"}
official_hotline: ${params.product.hotline ?? "NULL_HIDE_HOTLINE"}
opening_hours: ${params.product.openingHours ?? "NULL_DO_NOT_INVENT"}
inclusions: ${JSON.stringify(params.product.inclusions || [])}
policies: ${JSON.stringify(params.product.policies || [])}
authentic_tips: ${JSON.stringify(params.product.authenticTips || [])}
reseller_code: ${params.product.resellerCode || "[MÃ_RESELLER]"}
required_cta_spoken: ${ctaSpec.spokenCta}
</VERIFIED_MERCHANT_DATA>`;

  return {
    system: UGC_SCRIPT_GENERATOR_SYSTEM_PROMPT,
    user,
  };
}
