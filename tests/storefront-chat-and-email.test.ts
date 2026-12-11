import assert from "node:assert/strict";
import test from "node:test";

import {
  buildTicketEmailContent,
  isValidEmailSyntax,
  sendTicketConfirmationEmail,
  validateDeliverableEmail,
} from "../src/lib/email/ticket-mailer.ts";
import { validateBooking } from "../src/lib/storefront/booking.ts";
import { buildStorefrontChatKnowledge } from "../src/lib/ai/storefront-chat-knowledge.ts";
import { validateSalesReplyAgainstKB } from "../src/lib/ai/guardrails/sales-guardrails.ts";
import type { StorefrontData } from "../src/lib/storefront/types.ts";

function makeStorefrontFixture(withReferral = true): StorefrontData {
  return {
    merchant: {
      id: "11111111-1111-1111-1111-111111111111",
      name: "Tập đoàn Sun World",
      slug: "sunworld",
      brandTitle: "Sun World Đà Nẵng",
      tagline: "Hệ sinh thái du lịch chính hãng",
      hotline: "1900 1888",
      supportEmail: "support@sunworld.vn",
      address: "Hòa Ninh, Hòa Vang, Đà Nẵng",
      operatingHours: "07:00 - 21:00 hàng ngày",
      bankName: "MBBank",
      bankAccount: "09051888999",
      bankAccountName: "SUN WORLD",
      verified: true,
    },
    product: {
      id: "33333333-3333-3333-3333-666666666666",
      slug: "nguhanhson-01",
      name: "Tour Khám Phá Danh Thắng Ngũ Hành Sơn & Động Huyền Không",
      subtitle: "Khám phá danh thắng tâm linh Đà Nẵng",
      category: "Tour Văn hóa",
      location: "Ngũ Hành Sơn, Đà Nẵng",
      originalPrice: 450_000,
      salePrice: 320_000,
      rating: 4.9,
      reviewCount: 2840,
      soldCount: 1420,
      remainingToday: 18,
      highlights: ["Chiêm bái Động Huyền Không", "Thang máy kính panoramic"],
      authenticTips: [
        {
          icon: "⛩️",
          title: "Khung giờ vàng",
          tip: "Đi khung 10:30 - 12:00 để ngắm ánh nắng Thiên Quang Đỉnh.",
        },
      ],
      itinerary: [
        {
          time: "08:00 - 09:30",
          title: "Thang máy kính & Chùa Linh Ứng",
          description: "Tham quan quần thể Thủy Sơn.",
        },
      ],
      inclusions: [
        "Vé điện tử chính hãng kích hoạt qua mã QR",
        "Bảo hiểm du lịch trọn gói",
      ],
      exclusions: ["Chi phí cá nhân ngoài chương trình"],
      policy: {
        cancellation: "Miễn phí đổi ngày trước 24 giờ.",
        ticketType: "Vé điện tử QR Code gửi qua màn hình và email.",
        entryInstructions: "Quét mã QR tại cổng soát vé tự động.",
      },
      packages: [
        {
          id: "pkg-standard",
          name: "Gói Tiêu chuẩn Ngũ Hành Sơn",
          description: "Vé tham quan và thang máy kính 2 chiều",
          originalPrice: 450_000,
          salePrice: 320_000,
          inclusions: ["Vé tham quan danh thắng", "Vé thang máy kính 2 chiều"],
        },
        {
          id: "pkg-vip",
          name: "Gói VIP Đón Tận Nơi",
          description: "Xe đưa đón riêng & bữa trưa đặc sản",
          originalPrice: 750_000,
          salePrice: 550_000,
          inclusions: ["Xe riêng đưa đón", "Bữa trưa đặc sản"],
        },
      ],
      galleryImages: [{ url: "https://example.com/nhs.jpg", title: "Ngũ Hành Sơn" }],
    },
    campaign: {
      id: "44444444-4444-4444-4444-555555555555",
      name: "Chiến dịch Ngũ Hành Sơn 2026",
      commissionRate: 15,
    },
    tracking: withReferral
      ? {
          refCode: "22222222-2222-2222-2222-111111111111",
          resellerName: "Đối tác Đà Nẵng",
          resellerVerified: true,
          discountEligible: true,
          discountPercent: 5,
        }
      : undefined,
  };
}

function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<void> | void,
) {
  const previous = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    previous.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return Promise.resolve(fn()).finally(() => {
    for (const [k, v] of previous.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

test("isValidEmailSyntax rejects malformed, CRLF, and short TLD emails", () => {
  assert.equal(isValidEmailSyntax("khachhang@gmail.com"), true);
  assert.equal(isValidEmailSyntax("user.name+tour@company.vn"), true);
  assert.equal(isValidEmailSyntax(""), false);
  assert.equal(isValidEmailSyntax("a@b.c"), false);
  assert.equal(isValidEmailSyntax("user..name@gmail.com"), false);
  assert.equal(isValidEmailSyntax(".user@gmail.com"), false);
  assert.equal(isValidEmailSyntax("user@gmail.com\r\nBcc:evil@x.com"), false);
  assert.equal(isValidEmailSyntax("user name@gmail.com"), false);
});

test("validateBooking enforces strict optional email syntax", () => {
  const errInvalid = validateBooking({
    packageId: "pkg-standard",
    packageName: "Tour",
    travelDate: "2099-01-10",
    adultCount: 1,
    childCount: 0,
    customerName: "Nguyễn Văn A",
    customerPhone: "0905123456",
    customerEmail: "a@b.c",
  });
  assert.ok(errInvalid?.includes("Email"));

  const okEmpty = validateBooking({
    packageId: "pkg-standard",
    packageName: "Tour",
    travelDate: "2099-01-10",
    adultCount: 1,
    childCount: 0,
    customerName: "Nguyễn Văn A",
    customerPhone: "0905123456",
    customerEmail: "",
  });
  assert.equal(okEmpty, undefined);
});

test("validateDeliverableEmail checks disposable domains, MX records, A-record fallback, and DNS timeouts", async () => {
  const blocked = await validateDeliverableEmail("guest@mailinator.com");
  assert.equal(blocked.valid, false);
  if (!blocked.valid) assert.equal(blocked.reason, "disposable_or_placeholder");

  const demoBlocked = await validateDeliverableEmail("test@example.com");
  assert.equal(demoBlocked.valid, false);
  if (!demoBlocked.valid) assert.equal(demoBlocked.reason, "disposable_or_placeholder");

  const validMx = await validateDeliverableEmail("Buyer@GMAIL.COM", {
    resolveMxFn: async () => [{ exchange: "gmail-smtp-in.l.google.com", priority: 5 }],
  });
  assert.deepEqual(validMx, {
    valid: true,
    normalizedEmail: "Buyer@gmail.com",
    mxVerified: true,
  });

  const nonExistent = await validateDeliverableEmail("user@nonexistent-domain-xyz.com", {
    resolveMxFn: async () => {
      const err = new Error("ENOTFOUND") as Error & { code?: string };
      err.code = "ENOTFOUND";
      throw err;
    },
    resolve4Fn: async () => {
      const err = new Error("ENOTFOUND") as Error & { code?: string };
      err.code = "ENOTFOUND";
      throw err;
    },
  });
  assert.equal(nonExistent.valid, false);
  if (!nonExistent.valid) assert.equal(nonExistent.reason, "invalid_domain");

  const transientFailOpen = await validateDeliverableEmail("user@valid-company.vn", {
    resolveMxFn: async () => {
      const err = new Error("ETIMEOUT") as Error & { code?: string };
      err.code = "ETIMEOUT";
      throw err;
    },
  });
  assert.deepEqual(transientFailOpen, {
    valid: true,
    normalizedEmail: "user@valid-company.vn",
    mxVerified: false,
  });
});

test("buildTicketEmailContent escapes HTML injection and includes ticket & QR CID", () => {
  const email = buildTicketEmailContent({
    orderId: "TL-261211-1234",
    ticketCode: "ET-888999",
    qrPayload: "TRAVEL_LINK_ETICKET:TL-261211-1234:ET-888999:320000",
    packageName: 'Tour <script>alert("xss")</script>',
    customerName: "Trần & Anh",
    customerPhone: "0905111222",
    customerEmail: "buyer@gmail.com",
    amount: 320_000,
    travelDate: "2026-12-12",
    adultCount: 1,
    childCount: 1,
    merchantName: "Tập đoàn Sun World",
  });

  assert.equal(email.subject.includes("ET-888999"), true);
  assert.equal(email.html.includes("<script>"), false);
  assert.equal(email.html.includes("&lt;script&gt;"), true);
  assert.equal(email.html.includes("cid:travellink-eticket-qr"), true);
  assert.equal(email.html.includes("320.000 ₫"), true);
  assert.equal(email.text.includes("ET-888999"), true);
});

test("sendTicketConfirmationEmail handles unconfigured providers, Resend, SMTP, and invalid emails safely", async () => {
  const basePayload = {
    orderId: "TL-261211-5678",
    ticketCode: "ET-654321",
    qrPayload: "TRAVEL_LINK_ETICKET:TL-261211-5678:ET-654321:550000",
    packageName: "Gói VIP Đón Tận Nơi",
    customerName: "Lê Minh",
    customerPhone: "0905333444",
    customerEmail: "leminh@gmail.com",
    amount: 550_000,
  };

  await withEnv(
    {
      GMAIL_WEBHOOK_URL: undefined,
      GMAIL_WEBHOOK_SECRET: undefined,
      RESEND_API_KEY: undefined,
      SMTP_USER: undefined,
      SMTP_PASS: undefined,
      SMTP_HOST: undefined,
      EMAIL_FROM: undefined,
    },
    async () => {
      const skipped = await sendTicketConfirmationEmail(basePayload, {
        verifyMx: false,
      });
      assert.equal(skipped.attempted, false);
      assert.equal(skipped.sent, false);
      assert.equal(skipped.skippedReason, "provider_not_configured");
    },
  );

  // Blocked placeholder domain must never invoke transport
  let fetchCalled = false;
  await withEnv({ RESEND_API_KEY: "re_test_key" }, async () => {
    const blocked = await sendTicketConfirmationEmail(
      { ...basePayload, customerEmail: "demo@example.com" },
      {
        fetchImpl: (async () => {
          fetchCalled = true;
          return new Response("{}", { status: 200 });
        }) as typeof fetch,
      },
    );
    assert.equal(blocked.attempted, false);
    assert.equal(blocked.sent, false);
    assert.equal(blocked.skippedReason, "disposable_or_placeholder");
    assert.equal(fetchCalled, false);
  });

  // Resend API success
  let capturedResendBody: Record<string, unknown> | null = null;
  await withEnv(
    {
      GMAIL_WEBHOOK_URL: undefined,
      GMAIL_WEBHOOK_SECRET: undefined,
      RESEND_API_KEY: "re_test_key",
      EMAIL_FROM: "TravelLink <tickets@travellink.vn>",
    },
    async () => {
      const sent = await sendTicketConfirmationEmail(basePayload, {
        verifyMx: false,
        fetchImpl: (async (_url, init) => {
          capturedResendBody = JSON.parse(String(init?.body || "{}"));
          return new Response(JSON.stringify({ id: "resend_msg_1" }), {
            status: 200,
          });
        }) as typeof fetch,
      });
      assert.equal(sent.attempted, true);
      assert.equal(sent.sent, true);
      assert.equal(sent.provider, "resend");
      assert.equal(sent.messageId, "resend_msg_1");
      assert.equal(capturedResendBody?.from, "TravelLink <tickets@travellink.vn>");
      const attachments = capturedResendBody?.attachments as Array<{
        content_id?: string;
        content?: string;
      }>;
      assert.equal(attachments?.[0]?.content_id, "travellink-eticket-qr");
      assert.ok((attachments?.[0]?.content || "").length > 20);
    },
  );

  // SMTP transport callback success
  let capturedQrSize = 0;
  await withEnv(
    {
      GMAIL_WEBHOOK_URL: undefined,
      GMAIL_WEBHOOK_SECRET: undefined,
      RESEND_API_KEY: undefined,
    },
    async () => {
    const sent = await sendTicketConfirmationEmail(basePayload, {
      verifyMx: false,
      smtpSendFn: async (mail) => {
        capturedQrSize = mail.qrBuffer?.byteLength ?? 0;
        return { messageId: "smtp_msg_1" };
      },
    });
    assert.equal(sent.attempted, true);
    assert.equal(sent.sent, true);
    assert.equal(sent.provider, "smtp");
    assert.equal(sent.messageId, "smtp_msg_1");
    assert.ok(capturedQrSize > 100);
  });

  // Google Apps Script success & priority over RESEND_API_KEY
  let capturedWebhookUrl = "";
  let capturedWebhookBody: Record<string, unknown> | null = null;
  await withEnv(
    {
      GMAIL_WEBHOOK_URL: "https://script.google.com/macros/s/test-deploy/exec",
      GMAIL_WEBHOOK_SECRET: "top_secret_123",
      RESEND_API_KEY: "re_test_key",
      EMAIL_FROM: '"TravelLink AI" <jjack97.3823@gmail.com>',
    },
    async () => {
      const sent = await sendTicketConfirmationEmail(basePayload, {
        verifyMx: false,
        fetchImpl: (async (url, init) => {
          capturedWebhookUrl = String(url);
          capturedWebhookBody = JSON.parse(String(init?.body || "{}"));
          return new Response(
            JSON.stringify({ ok: true, messageId: "gas_msg_1" }),
            { status: 200 },
          );
        }) as typeof fetch,
      });
      assert.equal(sent.attempted, true);
      assert.equal(sent.sent, true);
      assert.equal(sent.provider, "apps_script");
      assert.equal(sent.messageId, "gas_msg_1");
      assert.equal(
        capturedWebhookUrl,
        "https://script.google.com/macros/s/test-deploy/exec",
      );
      assert.equal(capturedWebhookBody?.secret, "top_secret_123");
      assert.equal(capturedWebhookBody?.to, "leminh@gmail.com");
      assert.equal(capturedWebhookBody?.senderName, "TravelLink AI");
      assert.equal(capturedWebhookBody?.qrContentId, "travellink-eticket-qr");
      assert.ok(String(capturedWebhookBody?.qrBase64 || "").length > 20);
    },
  );

  // Apps Script gracefully handles Google login HTML / error JSON / insecure URL
  await withEnv(
    {
      GMAIL_WEBHOOK_URL: "https://script.google.com/macros/s/test-deploy/exec",
      GMAIL_WEBHOOK_SECRET: "top_secret_123",
    },
    async () => {
      const htmlLogin = await sendTicketConfirmationEmail(basePayload, {
        verifyMx: false,
        fetchImpl: (async () =>
          new Response("<html>Sign in - Google Accounts</html>", {
            status: 200,
          })) as typeof fetch,
      });
      assert.equal(htmlLogin.attempted, true);
      assert.equal(htmlLogin.sent, false);
      assert.equal(htmlLogin.provider, "apps_script");
      assert.equal(htmlLogin.skippedReason, "send_failed");

      const rejected = await sendTicketConfirmationEmail(basePayload, {
        verifyMx: false,
        fetchImpl: (async () =>
          new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
            status: 200,
          })) as typeof fetch,
      });
      assert.equal(rejected.attempted, true);
      assert.equal(rejected.sent, false);
      assert.equal(rejected.skippedReason, "send_failed");
    },
  );

  await withEnv(
    { GMAIL_WEBHOOK_URL: "http://insecure.example.com/exec" },
    async () => {
      const insecure = await sendTicketConfirmationEmail(basePayload, {
        verifyMx: false,
      });
      assert.equal(insecure.attempted, true);
      assert.equal(insecure.sent, false);
      assert.equal(insecure.provider, "apps_script");
      assert.equal(insecure.skippedReason, "send_failed");
    },
  );
});

test("buildStorefrontChatKnowledge populates ticket prices, child fares, policies, and satisfies sales guardrails", () => {
  const data = makeStorefrontFixture(true);
  const { kb, context, selectedPackageName } = buildStorefrontChatKnowledge(data, {
    selectedPackageId: "pkg-vip",
    adultCount: 2,
    childCount: 1,
  });

  assert.equal(selectedPackageName, "Gói VIP Đón Tận Nơi");
  // Partner 5% discount applies to VIP salePrice 550.000 -> 522.500
  assert.equal(kb.sale_price, 522_500);
  assert.ok(kb.allowed_prices?.includes(320_000));
  assert.ok(kb.allowed_prices?.includes(550_000));
  assert.ok(kb.allowed_prices?.includes(Math.round(550_000 * 0.75)));
  assert.ok(kb.allowed_prices?.includes(Math.round(320_000 * 0.75)));
  assert.equal(kb.cancellation_policy, "Miễn phí đổi ngày trước 24 giờ.");
  assert.ok(context.includes("Gói VIP Đón Tận Nơi"));
  assert.ok(context.includes("VietQR"));
  assert.ok(context.includes("1900 1888"));

  const validation = validateSalesReplyAgainstKB(
    "Gói VIP Đón Tận Nơi có giá 550.000đ/người lớn (ưu đãi qua đối tác còn 522.500đ) và giá trẻ em 412.500đ, bao gồm xe riêng đưa đón và bữa trưa đặc sản ạ. Anh/chị được miễn phí đổi ngày trước 24 giờ.",
    "Giá gói VIP và chính sách đổi ngày thế nào?",
    kb,
  );
  assert.equal(validation.isValid, true, validation.reasons.join("; "));
});
