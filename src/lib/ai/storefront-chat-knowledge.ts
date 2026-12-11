import { formatPrice } from "../storefront/format.ts";
import { getBookingTotals, getStorefrontPrice } from "../storefront/pricing.ts";
import type { StorefrontData } from "../storefront/types.ts";
import type { VerifiedSalesKnowledgeBase } from "./guardrails/sales-guardrails.ts";

export type StorefrontKnowledgeOptions = {
  selectedPackageId?: string | null;
  travelDate?: string | null;
  adultCount?: number | null;
  childCount?: number | null;
  ragChunks?: Array<{ content: string }>;
};

export function buildStorefrontChatKnowledge(
  data: StorefrontData,
  options?: StorefrontKnowledgeOptions,
): {
  kb: VerifiedSalesKnowledgeBase;
  context: string;
  selectedPackageName: string;
} {
  const selectedPackage =
    data.product.packages.find((pkg) => pkg.id === options?.selectedPackageId) ??
    data.product.packages[0];
  const selectedPackageName = selectedPackage?.name ?? data.product.name;
  const price = getStorefrontPrice(data, selectedPackage);

  const allowedPrices = new Set<number>();
  const addPrice = (value: number | null | undefined) => {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      allowedPrices.add(Math.round(value));
    }
  };

  addPrice(data.product.originalPrice);
  addPrice(data.product.salePrice);
  addPrice(price.originalPrice);
  addPrice(price.salePrice);
  addPrice(price.finalPrice);
  addPrice(Math.round(price.salePrice * 0.75));
  addPrice(Math.round(price.finalPrice * 0.75));
  addPrice(price.originalPrice - price.salePrice);
  addPrice(price.originalPrice - price.finalPrice);
  addPrice(price.salePrice - price.finalPrice);

  for (const pkg of data.product.packages) {
    const pkgPrice = getStorefrontPrice(data, pkg);
    addPrice(pkg.originalPrice);
    addPrice(pkg.salePrice);
    addPrice(pkgPrice.finalPrice);
    addPrice(Math.round(pkg.salePrice * 0.75));
    addPrice(Math.round(pkgPrice.finalPrice * 0.75));
    addPrice(pkg.originalPrice - pkg.salePrice);
    addPrice(pkg.originalPrice - pkgPrice.finalPrice);
  }

  const adults =
    typeof options?.adultCount === "number" && options.adultCount > 0
      ? options.adultCount
      : 1;
  const children =
    typeof options?.childCount === "number" && options.childCount >= 0
      ? options.childCount
      : 0;
  const totals = getBookingTotals(price, adults, children);
  addPrice(totals.adultPrice);
  addPrice(totals.childPrice);
  addPrice(totals.subtotal);
  addPrice(totals.discountAmount);
  addPrice(totals.totalAmount);

  const inclusions = Array.from(
    new Set(
      [
        ...(selectedPackage?.inclusions ?? []),
        ...(data.product.inclusions ?? []),
        ...(data.product.highlights ?? []),
      ]
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );

  const verifiedFacts: Array<{ id: string; text: string; category?: string }> = [];
  let factIdx = 1;
  const pushFact = (text: string, category: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    verifiedFacts.push({
      id: `fact_storefront_${factIdx++}`,
      text: trimmed,
      category,
    });
  };

  for (const pkg of data.product.packages) {
    const pkgPrice = getStorefrontPrice(data, pkg);
    const childFare = Math.round(pkgPrice.salePrice * 0.75);
    const discountPart = pkgPrice.hasReferralDiscount
      ? `, giá ưu đãi qua đối tác ${formatPrice(pkgPrice.finalPrice)} VNĐ`
      : "";
    pushFact(
      `Gói vé "${pkg.name}": ${pkg.description} Giá bán ${formatPrice(pkgPrice.salePrice)} VNĐ/người lớn${discountPart} (giá niêm yết ${formatPrice(pkg.originalPrice)} VNĐ; giá vé trẻ em 75% là ${formatPrice(childFare)} VNĐ). Quyền lợi gồm: ${pkg.inclusions.join("; ")}.`,
      "PACKAGE",
    );
  }

  for (const item of data.product.itinerary) {
    pushFact(
      `Lịch trình ${item.time} - ${item.title}: ${item.description}`,
      "ITINERARY",
    );
  }

  for (const tip of data.product.authenticTips) {
    pushFact(`Lưu ý thực tế (${tip.title}): ${tip.tip}`, "TIP");
  }

  pushFact(
    `Chính sách hoàn hủy & đổi lịch: ${data.product.policy.cancellation}`,
    "POLICY",
  );
  pushFact(`Hình thức vé: ${data.product.policy.ticketType}`, "POLICY");
  pushFact(`Hướng dẫn vào cổng: ${data.product.policy.entryInstructions}`, "POLICY");
  pushFact(
    `Thời gian hoạt động ${data.merchant.name}: ${data.merchant.operatingHours}. Địa chỉ: ${data.merchant.address}. Hotline hỗ trợ: ${data.merchant.hotline}, email hỗ trợ: ${data.merchant.supportEmail}.`,
    "MERCHANT",
  );
  pushFact(
    "Quy trình đặt vé & thanh toán: Khách bấm nút Đặt vé ngay trên trang này để chọn gói vé, ngày tham quan, số lượng người lớn/trẻ em, nhập họ tên, số điện thoại và email nhận vé (tùy chọn). Tiếp theo quét mã VietQR chính thức để thanh toán. Sau khi xác nhận, mã QR vé điện tử (E-Ticket) hiển thị ngay trên màn hình để lưu về máy, đồng thời hệ thống gửi bản sao vé điện tử về email nếu khách nhập địa chỉ email chuẩn.",
    "CHECKOUT",
  );

  for (const chunk of options?.ragChunks ?? []) {
    pushFact(chunk.content, "PRODUCT_RAG");
  }

  const childSummary = `Giá vé trẻ em khi đặt trên trang được tính bằng 75% giá vé người lớn theo từng gói vé (gói đang chọn: ${formatPrice(Math.round(price.salePrice * 0.75))} VNĐ/trẻ em). Quy định chiều cao vào cổng áp dụng theo quy chuẩn chính thức của ${data.merchant.name}.`;

  const effectiveSalePrice =
    price.finalPrice > 0 ? price.finalPrice : price.salePrice;

  const kb: VerifiedSalesKnowledgeBase = {
    product_id: data.product.id,
    product_name: data.product.name,
    original_price: price.originalPrice,
    sale_price: effectiveSalePrice,
    currency: "VND",
    allowed_prices: [...allowedPrices],
    location: data.product.location,
    operating_hours: data.merchant.operatingHours,
    inclusions,
    exclusions: data.product.exclusions,
    cancellation_policy: data.product.policy.cancellation,
    child_policy: {
      rules_summary: childSummary,
    },
    payment_rule:
      "Thanh toán trực tuyến qua mã VietQR chính thức ngay trên trang đặt vé này để được xuất vé điện tử QR Code.",
    verified_facts: verifiedFacts,
  };

  const contextSections = [
    `[THÔNG TIN VÉ KHÁCH HÀNG ĐANG XEM ĐỂ THANH TOÁN]`,
    `- Sản phẩm / Tour: ${data.product.name}`,
    `- Đơn vị cung cấp: ${data.merchant.name}`,
    `- Địa điểm: ${data.product.location}`,
    `- Giờ hoạt động: ${data.merchant.operatingHours}`,
    `- Gói vé khách đang chọn: ${selectedPackageName}`,
    `- Giá niêm yết gói đang chọn: ${formatPrice(price.originalPrice)} VNĐ`,
    `- Giá bán người lớn gói đang chọn: ${formatPrice(price.salePrice)} VNĐ`,
    price.hasReferralDiscount
      ? `- Giá ưu đãi qua đối tác (-5%): ${formatPrice(price.finalPrice)} VNĐ`
      : "",
    `- Giá vé trẻ em (75% giá người lớn): ${formatPrice(Math.round(price.salePrice * 0.75))} VNĐ`,
    options?.travelDate ? `- Ngày tham quan khách đang dự kiến: ${options.travelDate}` : "",
    options?.adultCount || options?.childCount
      ? `- Số khách tạm tính (${adults} người lớn, ${children} trẻ em): ${formatPrice(totals.totalAmount)} VNĐ`
      : "",
    "",
    `[CÁC GÓI VÉ HIỆN CÓ]`,
    ...data.product.packages.map((pkg) => {
      const pkgPrice = getStorefrontPrice(data, pkg);
      return `• ${pkg.name}: ${formatPrice(pkgPrice.salePrice)} VNĐ/người lớn${
        pkgPrice.hasReferralDiscount
          ? ` (qua đối tác còn ${formatPrice(pkgPrice.finalPrice)} VNĐ)`
          : ""
      } | Trẻ em: ${formatPrice(Math.round(pkgPrice.salePrice * 0.75))} VNĐ | Gồm: ${pkg.inclusions.join(", ")}`;
    }),
    "",
    `[QUYỀN LỢI BAO GỒM & KHÔNG BAO GỒM]`,
    ...inclusions.map((item) => `+ Bao gồm: ${item}`),
    ...(data.product.exclusions ?? []).map((item) => `- Không bao gồm: ${item}`),
    "",
    `[CHÍNH SÁCH & HƯỚNG DẪN NHẬN VÉ]`,
    `- Hoàn hủy / Đổi ngày: ${data.product.policy.cancellation}`,
    `- Hình thức vé: ${data.product.policy.ticketType}`,
    `- Vào cổng: ${data.product.policy.entryInstructions}`,
    `- Đặt vé & Thanh toán: Khách bấm "Đặt vé ngay" ngay trên trang này, nhập thông tin, chuyển khoản qua mã VietQR chính thức. Sau khi xác nhận, vé điện tử E-Ticket kèm mã QR hiện ngay trên màn hình để lưu và được gửi tự động về email chuẩn (nếu khách có nhập).`,
    `- Liên hệ hỗ trợ ${data.merchant.name}: Hotline ${data.merchant.hotline} • Email ${data.merchant.supportEmail} • Địa chỉ: ${data.merchant.address}`,
    "",
    `[LỊCH TRÌNH & MẸO THAM QUAN]`,
    ...data.product.itinerary.map(
      (item) => `• ${item.time} (${item.title}): ${item.description}`,
    ),
    ...data.product.authenticTips.map(
      (tip) => `• Mẹo (${tip.title}): ${tip.tip}`,
    ),
    options?.ragChunks && options.ragChunks.length > 0
      ? `\n[BỔ SUNG TỪ CƠ SỞ DỮ LIỆU]\n${options.ragChunks.map((c) => `- ${c.content}`).join("\n")}`
      : "",
  ];

  return {
    kb,
    context: contextSections.filter(Boolean).join("\n"),
    selectedPackageName,
  };
}
