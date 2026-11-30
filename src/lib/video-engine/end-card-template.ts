/**
 * HTML/CSS 9:16 END-CARD TEMPLATE ENGINE (1080x1920)
 *
 * Chuẩn hóa màn hình kết thúc (End-Card) bằng HTML/CSS cố định thay vì để mô hình tạo ảnh/video tự vẽ chữ:
 * - Tỷ lệ chuẩn 9:16 (1080x1920px), tuân thủ TikTok/Reels Safe Zone.
 * - Binding trực tiếp từ database (`products` & `merchants`) qua bước Zero-Hallucination Sanitizer.
 * - Tự động ẩn Badge giảm giá nếu `original_price` bị null hoặc `<= sale_price`.
 * - Tự động ẩn dòng Hotline nếu `merchants.phone` bị null.
 * - Kiểm soát chặt chẽ `overflow: hidden`, `text-overflow: ellipsis`, `-webkit-line-clamp` và `text-wrap: balance`
 *   để không bao giờ bị tràn chữ, cắt cụt chữ hoặc lặp nút CTA.
 */

import {
  sanitizeEndCardWithDatabaseTruth,
  type DatabaseTruthForVideo,
} from "./quality-control-validator.ts";
import {
  normalizeVietnameseProductDiacritics,
  resolveCampaignCtaKeyword,
} from "./ugc-script-generator.ts";

export interface EndCardTemplateProps {
  productName: string;
  merchantName: string;
  location?: string | null;
  salePrice: number;
  originalPrice?: number | null;
  hotline?: string | null;
  highlights?: string[];
  ctaKeyword?: string | null;
  productCode?: string | null;
  resellerCode?: string | null;
  backgroundImageUrl?: string | null;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Sinh chuỗi HTML/CSS độc lập chuẩn 1080x1920 (9:16) để render thành PNG/Video overlay
 * (qua Playwright / Puppeteer / Satori) hoặc nhúng trực tiếp vào Web Preview.
 */
export function renderEndCardHtmlTemplate(props: EndCardTemplateProps): string {
  const truth: DatabaseTruthForVideo = {
    product: {
      name: props.productName,
      sale_price: props.salePrice,
      original_price: props.originalPrice ?? null,
      inclusions: props.highlights ?? [],
    },
    merchant: {
      name: props.merchantName,
      phone: props.hotline ?? null,
    },
  };

  const safe = sanitizeEndCardWithDatabaseTruth(truth);
  const formattedSalePrice = `${safe.salePrice.toLocaleString("vi-VN")} ₫`;
  const formattedOriginalPrice =
    safe.originalPrice !== null
      ? `${safe.originalPrice.toLocaleString("vi-VN")} ₫`
      : null;

  const validHighlights = (props.highlights || [])
    .map((h) => normalizeVietnameseProductDiacritics(h.trim()))
    .filter(Boolean)
    .slice(0, 3);

  const prodCode = resolveCampaignCtaKeyword({
    ctaKeyword: props.ctaKeyword,
    productCode: props.productCode,
    productName: props.productName,
    location: props.location,
  });
  const resCode = (props.resellerCode || "VIP05").trim().toUpperCase();
  const cleanLocation = props.location
    ? normalizeVietnameseProductDiacritics(props.location)
    : null;
  const bgStyle = props.backgroundImageUrl
    ? `background-image: url('${escapeHtml(props.backgroundImageUrl)}');`
    : "background: linear-gradient(160deg, #0f172a 0%, #1e293b 50%, #0f766e 100%);";

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body, html {
      width: 1080px;
      height: 1920px;
      overflow: hidden;
      font-family: 'Be Vietnam Pro', 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif;
      background: #090d16;
      color: #f8fafc;
    }
    .endcard-canvas {
      position: relative;
      width: 1080px;
      height: 1920px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      /* TikTok / Reels Safe Zone Padding: Top 180px, Bottom 340px, Left/Right 84px */
      padding: 180px 84px 340px 84px;
    }
    .endcard-bg {
      position: absolute;
      inset: -40px;
      ${bgStyle}
      background-size: cover;
      background-position: center;
      filter: blur(26px) brightness(0.42);
      transform: scale(1.08);
      z-index: 1;
    }
    .endcard-card {
      position: relative;
      z-index: 2;
      width: 100%;
      max-height: 1380px;
      overflow: hidden;
      background: rgba(15, 23, 42, 0.88);
      border: 3px solid rgba(56, 189, 248, 0.45);
      border-radius: 36px;
      padding: 48px 44px;
      box-shadow: 0 28px 60px rgba(0, 0, 0, 0.65);
      display: flex;
      flex-direction: column;
      gap: 28px;
      backdrop-filter: blur(18px);
    }
    .merchant-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      border-bottom: 2px solid rgba(148, 163, 184, 0.2);
      padding-bottom: 20px;
    }
    .merchant-name {
      font-size: 26px;
      font-weight: 700;
      color: #38bdf8;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 580px;
    }
    .verified-pill {
      flex-shrink: 0;
      background: rgba(16, 185, 129, 0.18);
      border: 1.5px solid rgba(52, 211, 153, 0.5);
      color: #6ee7b7;
      font-size: 20px;
      font-weight: 700;
      padding: 8px 18px;
      border-radius: 999px;
    }
    .product-title {
      font-size: 44px;
      font-weight: 800;
      line-height: 1.25;
      color: #ffffff;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      text-overflow: ellipsis;
      word-break: break-word;
      text-wrap: balance;
    }
    .location-line {
      font-size: 26px;
      font-weight: 500;
      color: #cbd5e1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .price-box {
      background: linear-gradient(135deg, rgba(30, 41, 59, 0.95), rgba(15, 23, 42, 0.95));
      border: 2.5px solid rgba(245, 158, 11, 0.65);
      border-radius: 24px;
      padding: 28px 32px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
    }
    .price-left {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .price-label {
      font-size: 22px;
      font-weight: 600;
      color: #94a3b8;
      text-transform: uppercase;
    }
    .sale-price {
      font-size: 52px;
      font-weight: 800;
      color: #fbbf24;
      line-height: 1.1;
      white-space: nowrap;
    }
    .original-price {
      font-size: 26px;
      color: #64748b;
      text-decoration: line-through;
      font-weight: 600;
    }
    .discount-badge {
      flex-shrink: 0;
      background: linear-gradient(135deg, #ef4444, #f97316);
      color: #ffffff;
      font-size: 28px;
      font-weight: 800;
      padding: 14px 24px;
      border-radius: 18px;
      box-shadow: 0 8px 20px rgba(239, 68, 68, 0.35);
      white-space: nowrap;
    }
    .highlights-list {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .highlight-item {
      font-size: 26px;
      line-height: 1.42;
      color: #e2e8f0;
      word-wrap: break-word;
      overflow-wrap: break-word;
      white-space: normal;
    }
    .hotline-bar {
      background: rgba(30, 41, 59, 0.75);
      border: 1.5px solid rgba(148, 163, 184, 0.25);
      border-radius: 18px;
      padding: 18px 24px;
      font-size: 26px;
      font-weight: 600;
      color: #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: space-between;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .hotline-number {
      color: #38bdf8;
      font-weight: 800;
    }
    /* Chỉ có DUY NHẤT 1 khối CTA đồng bộ AI Sales Agent */
    .cta-banner {
      background: linear-gradient(135deg, #059669 0%, #0d9488 100%);
      border: 2px solid #34d399;
      border-radius: 22px;
      padding: 24px 28px;
      text-align: center;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cta-primary {
      font-size: 30px;
      font-weight: 800;
      color: #ffffff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cta-secondary {
      font-size: 23px;
      font-weight: 600;
      color: #d1fae5;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  </style>
</head>
<body>
  <div class="endcard-canvas">
    <div class="endcard-bg"></div>
    <div class="endcard-card">
      <div class="merchant-header">
        <div class="merchant-name">${escapeHtml(safe.merchantName)}</div>
        <div class="verified-pill">✓ Đối tác chính thức</div>
      </div>

      <div>
        <h1 class="product-title">${escapeHtml(safe.productName)}</h1>
        ${
          cleanLocation
            ? `<p class="location-line">Điểm đến: ${escapeHtml(cleanLocation)}</p>`
            : ""
        }
      </div>

      <div class="price-box">
        <div class="price-left">
          <span class="price-label">Giá bán công bố</span>
          <span class="sale-price">${escapeHtml(formattedSalePrice)}</span>
          ${
            safe.showDiscountBadge && formattedOriginalPrice
              ? `<span class="original-price">Giá niêm yết: ${escapeHtml(formattedOriginalPrice)}</span>`
              : ""
          }
        </div>
        ${
          safe.showDiscountBadge && safe.discountPercent !== null
            ? `<div class="discount-badge">Tiết kiệm ${safe.discountPercent}%</div>`
            : ""
        }
      </div>

      ${
        validHighlights.length > 0
          ? `<ul class="highlights-list">
              ${validHighlights
                .map(
                  (item) =>
                    `<li class="highlight-item">✓ ${escapeHtml(item.replace(/^[•\-*✓\s]+/, ""))}</li>`
                )
                .join("\n")}
            </ul>`
          : ""
      }

      ${
        safe.hotline
          ? `<div class="hotline-bar">
              <span>Hotline hỗ trợ chính thức:</span>
              <span class="hotline-number">${escapeHtml(safe.hotline)}</span>
            </div>`
          : ""
      }

      <div class="cta-banner">
        <div class="cta-primary">COMMENT "${escapeHtml(prodCode)}" HOẶC NHẮN TIN NGAY</div>
        <div class="cta-secondary">Nhận link đặt vé &amp; mã ưu đãi riêng ${escapeHtml(resCode)} từ trợ lý AI</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}
