"use client";

import React from "react";
import {
  sanitizeEndCardWithDatabaseTruth,
  type DatabaseTruthForVideo,
} from "@/src/lib/video-engine/quality-control-validator";
import {
  normalizeVietnameseProductDiacritics,
  resolveCampaignCtaKeyword,
} from "@/src/lib/video-engine/ugc-script-generator";

export interface VideoEndCard9x16Props {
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
  className?: string;
}

/**
 * Component React/HTML/CSS chuẩn tỷ lệ 9:16 cho màn hình End-Card cuối video UGC.
 * - Binding trực tiếp từ bảng `products` & `merchants` với Zero-Hallucination Guardrail.
 * - Tự động ẩn badge khuyến mãi nếu `originalPrice` là null hoặc `<= salePrice`.
 * - Tự động ẩn Hotline nếu `hotline` (`merchants.phone`) là null.
 * - Tự động xuống dòng ở mục Quyền lợi & Điểm nổi bật (không cắt cụt chữ ellipsis) và giữ chuẩn dấu tiếng Việt.
 */
export function VideoEndCard9x16({
  productName,
  merchantName,
  location,
  salePrice,
  originalPrice,
  hotline,
  highlights = [],
  ctaKeyword,
  productCode,
  resellerCode = "VIP05",
  backgroundImageUrl,
  className = "",
}: VideoEndCard9x16Props) {
  const truth: DatabaseTruthForVideo = {
    product: {
      name: productName,
      sale_price: salePrice,
      original_price: originalPrice ?? null,
      inclusions: highlights,
    },
    merchant: {
      name: merchantName,
      phone: hotline ?? null,
    },
  };

  const safe = sanitizeEndCardWithDatabaseTruth(truth);
  const validHighlights = highlights
    .map((h) => normalizeVietnameseProductDiacritics(h.trim()))
    .filter(Boolean)
    .slice(0, 3);
  const resolvedKeyword = resolveCampaignCtaKeyword({
    ctaKeyword,
    productCode,
    productName: safe.productName,
    location,
  });
  const cleanLocation = location
    ? normalizeVietnameseProductDiacritics(location)
    : null;

  return (
    <div
      data-testid="video-end-card-9x16"
      className={`relative aspect-[9/16] w-full max-w-[360px] overflow-hidden rounded-2xl bg-slate-950 text-slate-50 shadow-2xl select-none flex items-center justify-center pt-[10%] pb-[18%] px-5 ${className}`}
    >
      {/* Background Bokeh Blur */}
      <div
        className="absolute -inset-4 bg-cover bg-center blur-xl brightness-[0.42] scale-105"
        style={
          backgroundImageUrl
            ? { backgroundImage: `url(${backgroundImageUrl})` }
            : {
                backgroundImage:
                  "linear-gradient(160deg, #0f172a 0%, #1e293b 50%, #0f766e 100%)",
              }
        }
      />

      {/* Safe Zone Card Container */}
      <div className="relative z-10 w-full max-h-full overflow-hidden rounded-2xl border border-sky-400/40 bg-slate-900/90 p-5 shadow-xl backdrop-blur-md flex flex-col gap-3.5">
        {/* Merchant Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-700/60 pb-2.5">
          <span
            data-testid="endcard-merchant-name"
            className="truncate text-xs font-bold uppercase tracking-wider text-sky-400"
          >
            {safe.merchantName}
          </span>
          <span className="shrink-0 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
            ✓ Đối tác chính thức
          </span>
        </div>

        {/* Product Name & Location */}
        <div className="min-w-0">
          <h3
            data-testid="endcard-product-name"
            className="line-clamp-2 break-words text-base font-extrabold leading-snug text-white"
          >
            {safe.productName}
          </h3>
          {cleanLocation && (
            <p className="mt-0.5 truncate text-xs font-medium text-slate-300">
              Điểm đến: {cleanLocation}
            </p>
          )}
        </div>

        {/* Price & Conditional Discount Badge (Zero Hallucination) */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/60 bg-slate-800/90 p-3">
          <div className="min-w-0 flex flex-col">
            <span className="text-[10px] font-semibold uppercase text-slate-400">
              Giá bán công bố
            </span>
            <span
              data-testid="endcard-sale-price"
              className="truncate text-lg font-extrabold text-amber-400"
            >
              {safe.salePrice.toLocaleString("vi-VN")} ₫
            </span>
            {safe.showDiscountBadge && safe.originalPrice !== null && (
              <span
                data-testid="endcard-original-price"
                className="truncate text-[11px] font-semibold text-slate-400 line-through"
              >
                Giá niêm yết: {safe.originalPrice.toLocaleString("vi-VN")} ₫
              </span>
            )}
          </div>

          {safe.showDiscountBadge && safe.discountPercent !== null && (
            <span
              data-testid="endcard-discount-badge"
              className="shrink-0 rounded-lg bg-gradient-to-r from-red-500 to-orange-500 px-2.5 py-1.5 text-xs font-extrabold text-white shadow-sm"
            >
              Tiết kiệm {safe.discountPercent}%
            </span>
          )}
        </div>

        {/* Verified Highlights - Tự động xuống dòng word-wrap: break-word, bỏ cắt cụt chữ ellipsis */}
        {validHighlights.length > 0 && (
          <ul className="space-y-1.5 text-xs text-slate-200">
            {validHighlights.map((item, idx) => (
              <li
                key={idx}
                className="break-words whitespace-normal leading-relaxed"
                style={{ wordWrap: "break-word", overflowWrap: "break-word" }}
              >
                ✓ {item.replace(/^[•\-*✓\s]+/, "")}
              </li>
            ))}
          </ul>
        )}

        {/* Official Hotline (Only rendered when merchant.phone exists) */}
        {safe.hotline && (
          <div
            data-testid="endcard-hotline"
            className="flex items-center justify-between gap-2 truncate rounded-lg border border-slate-700 bg-slate-800/75 px-3 py-2 text-xs font-semibold text-slate-200"
          >
            <span>Hotline hỗ trợ:</span>
            <strong className="truncate text-sky-400">{safe.hotline}</strong>
          </div>
        )}

        {/* Single Unified Social Commerce CTA Banner */}
        <div
          data-testid="endcard-cta-banner"
          className="rounded-xl border border-emerald-400 bg-gradient-to-r from-emerald-600 to-teal-600 px-3 py-2.5 text-center"
        >
          <p className="truncate text-xs font-extrabold text-white">
            COMMENT &ldquo;{resolvedKeyword}&rdquo; HOẶC NHẮN TIN NGAY
          </p>
          <p className="mt-0.5 truncate text-[10px] font-semibold text-emerald-100">
            Nhận link đặt vé &amp; mã ưu đãi riêng {resellerCode}
          </p>
        </div>
      </div>
    </div>
  );
}
