import assert from "node:assert/strict";
import test from "node:test";

import {
  applyTtsPronunciationDictionary,
  buildDynamicSubtitleChunks,
  buildSocialCommerceCta,
  buildUgcScriptGeneratorPrompt,
  enforceTtsSentenceLengthBounds,
  normalizeTextForTts,
  normalizeVietnameseProductDiacritics,
  resolveCampaignCtaKeyword,
  resolveUgcPersona,
  stripBannedInternalJargon,
  UGC_SCRIPT_GENERATOR_SYSTEM_PROMPT,
} from "../src/lib/video-engine/ugc-script-generator.ts";
import {
  QUALITY_CONTROL_VALIDATOR_SYSTEM_PROMPT,
  sanitizeEndCardWithDatabaseTruth,
  validateUgcVideoQualityControl,
} from "../src/lib/video-engine/quality-control-validator.ts";
import { renderEndCardHtmlTemplate } from "../src/lib/video-engine/end-card-template.ts";
import { generateAutoReviewScript } from "../src/lib/video-engine/auto-pipeline-worker.ts";

test("UGC-01: System Prompt & Prompt Builder integrate 3 core principles, Persona, Funnel, and Social Commerce CTA", () => {
  assert.match(
    UGC_SCRIPT_GENERATOR_SYSTEM_PROMPT,
    /Trông như người thật chia sẻ, nhưng thông tin chuẩn như nhân viên hãng/
  );
  assert.match(UGC_SCRIPT_GENERATOR_SYSTEM_PROMPT, /DISCOVERY/);
  assert.match(UGC_SCRIPT_GENERATOR_SYSTEM_PROMPT, /CONSIDERATION/);
  assert.match(UGC_SCRIPT_GENERATOR_SYSTEM_PROMPT, /CONVERSION/);
  assert.match(
    UGC_SCRIPT_GENERATOR_SYSTEM_PROMPT,
    /Comment \[MÃ_SẢN_PHẨM\] hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng \[MÃ_RESELLER\] ngay nhé!/
  );

  const familyPrompt = buildUgcScriptGeneratorPrompt({
    persona: "Family Travel",
    funnelStage: "CONSIDERATION",
    targetDurationSec: 35,
    product: {
      productId: "33333333-3333-3333-3333-333333333333",
      productCode: "BANA",
      productName: "Vé Cáp Treo Sun World Ba Na Hills",
      merchantName: "Sun World Đà Nẵng",
      location: "Bà Nà Hills, Đà Nẵng",
      salePrice: 950000,
      originalPrice: null, // No discount
      hotline: null, // No phone
    },
  });

  assert.equal(resolveUgcPersona("Family Travel").id, "family_travel");
  assert.equal(resolveUgcPersona("Couple Travel").id, "couple_travel");
  assert.match(familyPrompt.user, /persona_id: family_travel/);
  assert.match(familyPrompt.user, /funnel_stage: CONSIDERATION/);
  assert.match(familyPrompt.user, /original_price_vnd: NULL_NO_DISCOUNT/);
  assert.match(familyPrompt.user, /discount_percent: NULL_HIDE_BADGE/);
  assert.match(familyPrompt.user, /official_hotline: NULL_HIDE_HOTLINE/);
});

test("UGC-02: TTS Normalizer removes internal jargon, duplicate words, expands units, and prevents final word swallowing", () => {
  const raw =
    "Trong chiến dịch này reseller giới thiệu hệ thống đi đi Bà Nà trước 8h30 sáng giá chỉ 950.000đ giảm 15% [pause 0.3s] cực đẹp";
  const normalized = normalizeTextForTts(raw);

  assert.equal(/\b(chiến dịch|reseller|hệ thống)\b/iu.test(normalized), false);
  assert.equal(/\bđi đi\b/iu.test(normalized), false);
  assert.match(normalized, /8 giờ 30/);
  assert.match(normalized, /950\.000 đồng/);
  assert.match(normalized, /15 phần trăm/);
  assert.ok(normalized.endsWith("."), "Must end with sentence punctuation so TTS does not swallow the final word");
});

test("UGC-03: Dynamic Subtitles split voiceover into 3-5 word chunks inside TikTok/Reels Safe Zone", () => {
  const voice =
    "Đi Bà Nà Hills đừng đi sau 9 giờ sáng nếu bạn không muốn xếp hàng cả tiếng dưới chân cáp treo!";
  const chunks = buildDynamicSubtitleChunks(voice, 12, 0, 4);

  assert.ok(chunks.length >= 4);
  for (const chunk of chunks) {
    assert.ok(
      chunk.wordCount >= 2 && chunk.wordCount <= 5,
      `Chunk "${chunk.text}" has ${chunk.wordCount} words (expected 2-5 words)`
    );
    assert.ok(
      chunk.safeZonePosition === "CENTER_SAFE_ZONE" ||
        chunk.safeZonePosition === "LOWER_MIDDLE_SAFE_ZONE"
    );
  }
});

test("UGC-04: Social Commerce CTA synchronizes Attribution & AI Sales Agent trigger", () => {
  const placeholderCta = buildSocialCommerceCta({ useTemplatePlaceholders: true });
  assert.equal(
    placeholderCta.spokenCta,
    "Comment [MÃ_SẢN_PHẨM] hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng [MÃ_RESELLER] ngay nhé!"
  );

  const boundCta = buildSocialCommerceCta({
    productCode: "BANA26",
    resellerCode: "TUEVIP",
  });
  assert.equal(
    boundCta.spokenCta,
    "Comment BANA26 hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng TUEVIP ngay nhé!"
  );
});

test("UGC-05: Quality Control Validator enforces Zero Hallucination Rule against products & merchants DB truth", () => {
  assert.match(QUALITY_CONTROL_VALIDATOR_SYSTEM_PROMPT, /ZERO HALLUCINATION RULE/);

  const dbTruthNoDiscount = {
    product: {
      name: "Vé Cáp Treo Sun World Ba Na Hills",
      sale_price: 950000,
      original_price: null, // Null in DB -> Must hide discount badge
      policies: ["Miễn phí đổi ngày trước 24 giờ"],
    },
    merchant: {
      name: "Tập đoàn Sun World",
      phone: "1900 1888",
    },
  };

  // Valid candidate matching DB truth 100%
  const validQc = validateUgcVideoQualityControl(
    {
      hookText: "Đi Bà Nà Hills đừng đi sau 9 giờ sáng!",
      voiceoverScript:
        "Đi Bà Nà Hills đừng đi sau 9 giờ sáng. Giá vé công bố 950.000 đồng. Comment BANA hoặc nhắn tin để nhận link đặt vé chính hãng và mã ưu đãi riêng VIP05 ngay nhé!",
      ctaText: "COMMENT BANA · NHẬN MÃ VIP05",
      subtitles: ["Đi Bà Nà Hills", "đừng đi sau 9h sáng"],
      usesScrollingMarquee: false,
      allowsLandmarkMorphing: false,
      endCard: {
        productName: "Vé Cáp Treo Sun World Ba Na Hills",
        merchantName: "Tập đoàn Sun World",
        salePrice: 950000,
        originalPrice: null,
        discountPercent: null,
        showDiscountBadge: false,
        hotline: "1900 1888",
        policies: ["Miễn phí đổi ngày trước 24 giờ"],
      },
    },
    dbTruthNoDiscount
  );

  assert.equal(validQc.isValid, true);
  assert.equal(validQc.recommendedStatus, "APPROVED_FOR_FEED");
  assert.equal(validQc.sanitizedEndCard.showDiscountBadge, false);

  // Invalid candidate with hallucinated discount badge, wrong price, wrong hotline, internal jargon, and marquee
  const invalidQc = validateUgcVideoQualityControl(
    {
      hookText: "Chiến dịch giảm giá cực sốc",
      voiceoverScript: "Reseller trên hệ thống báo giá chỉ 799.000 đồng.",
      ctaText: "Truy cập website",
      usesScrollingMarquee: true,
      allowsLandmarkMorphing: true,
      endCard: {
        productName: "Vé Cáp Treo Sun World Ba Na Hills",
        merchantName: "Tập đoàn Sun World",
        salePrice: 799000,
        originalPrice: 1250000,
        discountPercent: 36,
        showDiscountBadge: true,
        hotline: "1900 9999",
        policies: ["Bao khách sạn 5 sao miễn phí"],
      },
    },
    dbTruthNoDiscount
  );

  assert.equal(invalidQc.isValid, false);
  assert.equal(invalidQc.recommendedStatus, "REJECTED_HALLUCINATION");
  const codes = new Set(invalidQc.violations.map((v) => v.code));
  assert.ok(codes.has("SALE_PRICE_MISMATCH"));
  assert.ok(codes.has("HALLUCINATED_DISCOUNT_BADGE"));
  assert.ok(codes.has("HOTLINE_MISMATCH"));
  assert.ok(codes.has("UNVERIFIED_POLICY_CLAIM"));
  assert.ok(codes.has("BANNED_INTERNAL_JARGON_DETECTED"));
  assert.ok(codes.has("SCROLLING_MARQUEE_FORBIDDEN"));
  assert.ok(codes.has("LANDMARK_MORPHING_FORBIDDEN"));
  assert.ok(codes.has("MISSING_AI_SALES_AGENT_CTA"));
});

test("UGC-06: 9:16 HTML/CSS End-Card Template hides discount badge & hotline when null and prevents text overflow", () => {
  const htmlWithoutDiscountOrHotline = renderEndCardHtmlTemplate({
    productName: "Tour Khám Phá Danh Thắng Ngũ Hành Sơn & Động Huyền Không",
    merchantName: "Tập đoàn Sun World",
    location: "Ngũ Hành Sơn, Đà Nẵng",
    salePrice: 320000,
    originalPrice: null,
    hotline: null,
    productCode: "NHS",
    resellerCode: "VIP05",
  });

  assert.match(htmlWithoutDiscountOrHotline, /width:\s*1080px/);
  assert.match(htmlWithoutDiscountOrHotline, /height:\s*1920px/);
  assert.match(htmlWithoutDiscountOrHotline, /-webkit-line-clamp:\s*2/);
  assert.match(htmlWithoutDiscountOrHotline, /320\.000 ₫/);
  assert.equal(
    htmlWithoutDiscountOrHotline.includes('<div class="discount-badge">'),
    false,
    "Must hide discount badge DOM node when originalPrice is null"
  );
  assert.equal(
    htmlWithoutDiscountOrHotline.includes('<div class="hotline-bar">'),
    false,
    "Must hide hotline DOM node when hotline is null"
  );

  const htmlWithDiscountAndHotline = renderEndCardHtmlTemplate({
    productName: "Vé Cáp Treo Sun World Ba Na Hills",
    merchantName: "Tập đoàn Sun World",
    location: "Bà Nà Hills, Đà Nẵng",
    salePrice: 950000,
    originalPrice: 1150000,
    hotline: "1900 1888",
    productCode: "BANA",
    resellerCode: "VIP05",
  });

  assert.ok(htmlWithDiscountAndHotline.includes('<div class="discount-badge">Tiết kiệm 17%</div>'));
  assert.ok(htmlWithDiscountAndHotline.includes('<span class="hotline-number">1900 1888</span>'));
});

test("UGC-07: Auto-Pipeline script generator produces zero internal jargon and includes 3s Hook + AI Sales Agent CTA", async () => {
  const script = await generateAutoReviewScript({
    campaignId: "44444444-4444-4444-4444-444444444444",
    merchantId: "11111111-1111-1111-1111-111111111111",
    tourName: "Vé Cáp Treo Sun World Ba Na Hills",
    location: "Bà Nà Hills, Đà Nẵng",
    price: 950000,
    originalPrice: null,
    targetDurationSec: 42,
  });

  const combinedVoice = script.scenes.map((s) => s.voiceoverText).join(" ").toLowerCase();
  assert.equal(
    /\b(chiến dịch|reseller|hệ thống)\b/iu.test(combinedVoice),
    false,
    "Generated voiceover must not contain banned internal jargon"
  );
  assert.match(script.scenes[3].voiceoverText, /Comment|Bình luận|nhắn tin/i);
  assert.equal(stripBannedInternalJargon("chiến dịch reseller hệ thống"), "hành trình cộng sự du lịch đơn vị cung cấp");
});

test("UGC-08: Synchronizes campaign.cta_keyword across TTS Audio and End-Card button (never BANA in audio vs TOUR on card)", async () => {
  const resolvedBaNa = resolveCampaignCtaKeyword({
    productName: "Vé Cáp Treo Sun World Ba Na Hills",
    location: "Đà Nẵng",
  });
  assert.equal(resolvedBaNa, "BANA");

  const script = await generateAutoReviewScript({
    campaignId: "44444444-4444-4444-4444-444444444444",
    merchantId: "11111111-1111-1111-1111-111111111111",
    tourName: "Vé Cáp Treo Sun World Ba Na Hills",
    location: "Ba Na Hills, Da Nang",
    price: 950000,
    targetDurationSec: 35,
  });

  assert.equal(script.ctaKeyword, "BANA");
  assert.match(script.scenes[3].voiceoverText, /BANA/);
  assert.match(script.ctaText, /BANA/);

  // End-card rendered without explicit productCode automatically resolves the exact same BANA keyword
  const htmlEndCard = renderEndCardHtmlTemplate({
    productName: "Vé Cáp Treo Sun World Ba Na Hills",
    merchantName: "Tập đoàn Sun World",
    location: "Ba Na Hills, Da Nang",
    salePrice: 950000,
    ctaKeyword: script.ctaKeyword,
  });
  assert.ok(
    htmlEndCard.includes('COMMENT "BANA" HOẶC NHẮN TIN NGAY'),
    "End-Card CTA button must display BANA matching the audio script, not TOUR"
  );
  assert.equal(htmlEndCard.includes('COMMENT "TOUR"'), false);
});

test("UGC-09: End-Card preserves Vietnamese diacritics ('Bà Nà Hills') and enables word-wrap on highlights without ellipsis truncation", () => {
  assert.equal(
    normalizeVietnameseProductDiacritics("Vé Cáp Treo Sun World Ba Na Hills tại Da Nang"),
    "Vé Cáp Treo Sun World Bà Nà Hills tại Đà Nẵng"
  );

  const longHighlight =
    "Đi trước 8h30 sáng để trải nghiệm vắng khách, tận hưởng cảnh quan trọn vẹn nhất trên đỉnh Bà Nà Hills";
  const html = renderEndCardHtmlTemplate({
    productName: "Vé Cáp Treo Sun World Ba Na Hills",
    merchantName: "Tập đoàn Sun World",
    location: "Ba Na Hills, Da Nang",
    salePrice: 950000,
    highlights: [longHighlight],
  });

  // 1. Giữ nguyên dấu tiếng Việt chuẩn từ dữ liệu sản phẩm ("Bà Nà Hills" thay vì "Ba Na Hills")
  assert.ok(html.includes("Vé Cáp Treo Sun World Bà Nà Hills"));
  assert.ok(html.includes("Điểm đến: Bà Nà Hills, Đà Nẵng"));

  // 2. Mục Quyền lợi & Điểm nổi bật tự động xuống dòng (word-wrap: break-word), không bị cắt cụt chữ ("...vắng k...")
  assert.match(html, /\.highlight-item\s*\{[^}]*word-wrap:\s*break-word/);
  assert.ok(html.includes(longHighlight), "Full highlight text must be preserved without mid-word truncation");
});

test("UGC-10: TTS Pronunciation Dictionary phoneticizes English terms ('Bà Nà Hiu', 'Quy Rờ', 'vâu chờ') and enforces sentence length bounds", () => {
  const sample =
    "Đặt vé Ba Na Hills và Bà Nà Hills nhận mã QR hoặc QR Code kèm voucher giảm giá cực hời";
  const phonetic = applyTtsPronunciationDictionary(sample);

  assert.match(phonetic, /Bà Nà Hiu/);
  assert.equal(/Hills/i.test(phonetic), false);
  assert.match(phonetic, /Quy Rờ/);
  assert.match(phonetic, /vâu chờ/);

  const longUnbrokenSentence =
    "Mình đi chuyến cáp sớm lướt giữa biển mây lên thẳng Cầu Vàng lúc còn vắng tanh và dạo qua khu Làng Pháp cổ kính rồi ăn trưa buffet hơn trăm món Á Âu cực kỳ ngon miệng";
  const normalized = normalizeTextForTts(longUnbrokenSentence);
  const clauses = normalized.split(/[,.;!?]\s*/).filter(Boolean);
  assert.ok(
    clauses.length >= 2,
    "Long sentence must be segmented with natural pauses to prevent TTS from cutting off the final words"
  );
  assert.ok(normalized.endsWith("."));
  assert.match(normalized, /ngon miệng\.$/);
});
