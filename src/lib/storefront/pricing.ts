import type { StorefrontData, StorefrontPackage } from "./types.ts";
import { getReferralIdentity } from "./referral.ts";

// Display pricing only. Payment validation remains the responsibility of checkout/BE.
export function getStorefrontPrice(data: StorefrontData, selectedPackage?: StorefrontPackage) {
  const source = selectedPackage ?? data.product;
  const hasReferralDiscount = getReferralIdentity(data.tracking)?.hasVoucher === true;
  const discountAmount = hasReferralDiscount ? Math.round(source.salePrice * 0.05) : 0;
  return {
    originalPrice: source.originalPrice,
    salePrice: source.salePrice,
    finalPrice: Math.max(0, source.salePrice - discountAmount),
    hasReferralDiscount,
    packageName: selectedPackage?.name,
  };
}

export type StorefrontPrice = ReturnType<typeof getStorefrontPrice>;

export type AppliedVoucherDiscount = {
  code: string;
  discountPercent: number;
};

export function getBookingTotals(
  price: StorefrontPrice,
  adults: number,
  children: number,
  appliedVoucher?: AppliedVoucherDiscount | null,
) {
  const adultPrice = price.salePrice;
  // Preserve the existing child fare rule until BE supplies an authoritative quote.
  const childPrice = Math.round(adultPrice * 0.75);
  const subtotal = adults * adultPrice + children * childPrice;
  const referralPercent = price.hasReferralDiscount ? 5 : 0;
  const voucherPercent =
    appliedVoucher &&
    Number.isFinite(appliedVoucher.discountPercent) &&
    appliedVoucher.discountPercent > 0
      ? Math.min(50, appliedVoucher.discountPercent)
      : 0;
  const discountPercent = Math.max(referralPercent, voucherPercent);
  const discountAmount =
    discountPercent > 0 ? Math.round((subtotal * discountPercent) / 100) : 0;
  return {
    adultPrice,
    childPrice,
    subtotal,
    discountAmount,
    discountPercent,
    totalAmount: Math.max(0, subtotal - discountAmount),
  };
}
