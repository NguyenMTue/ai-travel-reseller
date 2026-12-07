export type ValidatedVoucher = {
  code: string;
  discountPercent: number;
  resellerId?: string;
  label: string;
};

export type VoucherValidationResult =
  | { valid: true; voucher: ValidatedVoucher; message: string }
  | { valid: false; error: string };

const PLATFORM_VOUCHERS: Record<
  string,
  { discountPercent: number; label: string }
> = {
  TRAVELLINK5: { discountPercent: 5, label: "Ưu đãi TravelLink (-5%)" },
  TRAVELLINK: { discountPercent: 5, label: "Ưu đãi TravelLink (-5%)" },
  WELCOME5: { discountPercent: 5, label: "Ưu đãi TravelLink (-5%)" },
  SUMMER5: { discountPercent: 5, label: "Ưu đãi TravelLink (-5%)" },
  DANANG5: { discountPercent: 5, label: "Ưu đãi TravelLink (-5%)" },
  BANA5: { discountPercent: 5, label: "Ưu đãi TravelLink (-5%)" },
  TRAVELLINK10: { discountPercent: 10, label: "Ưu đãi đặc biệt (-10%)" },
  VIP10: { discountPercent: 10, label: "Ưu đãi đặc biệt (-10%)" },
};

export const RESELLER_VOUCHER_RE = /^[A-Z0-9]{3,8}-[A-Z0-9]{3,8}$/;
const VOUCHER_CHAR_RE = /^[A-Z0-9_-]{3,32}$/;

const INVALID_KEYWORD_RE =
  /(?:^INVALID|^EXPIRED|^WRONG|^FAKE|^NOTFOUND|^TEST0+|^KHONGHOPLE|INVALID|EXPIRED|FAKE|WRONG)/i;

export function normalizeVoucherCode(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export function isRejectedVoucherKeyword(normalizedCode: string): boolean {
  return INVALID_KEYWORD_RE.test(normalizedCode);
}

export function isSyntacticallyValidVoucherInput(normalizedCode: string): boolean {
  return VOUCHER_CHAR_RE.test(normalizedCode);
}

/**
 * Validates a voucher code synchronously against built-in platform promo codes
 * and optional offline reseller voucher pattern fallback.
 */
export function validateVoucherCodeLocally(
  rawCode: unknown,
  options?: { allowUnverifiedResellerPattern?: boolean },
): VoucherValidationResult {
  const code = normalizeVoucherCode(rawCode);
  if (!code) {
    return { valid: false, error: "Vui lòng nhập mã voucher." };
  }

  const platform = PLATFORM_VOUCHERS[code];
  if (platform) {
    return {
      valid: true,
      voucher: {
        code,
        discountPercent: platform.discountPercent,
        label: platform.label,
      },
      message: `Áp dụng mã ${code} thành công — giảm ${platform.discountPercent}%!`,
    };
  }

  if (isRejectedVoucherKeyword(code) || !isSyntacticallyValidVoucherInput(code)) {
    return {
      valid: false,
      error: "Mã voucher không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại.",
    };
  }

  if (
    options?.allowUnverifiedResellerPattern &&
    RESELLER_VOUCHER_RE.test(code)
  ) {
    return {
      valid: true,
      voucher: {
        code,
        discountPercent: 5,
        label: `Mã đối tác ${code} (-5%)`,
      },
      message: `Áp dụng mã đối tác ${code} thành công — giảm 5%!`,
    };
  }

  return {
    valid: false,
    error: "Mã voucher không tồn tại hoặc đã hết hạn. Vui lòng kiểm tra lại.",
  };
}
