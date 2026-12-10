import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import * as nodeModule from "node:module";

import {
  getDefaultPortalPath,
  getPortalFromPath,
  resolveCrossPortalDecision,
} from "../src/lib/supabase/portal-rbac.ts";
import {
  formatDateTimeVN,
  formatDateVN,
  formatIsoDateVN,
  formatTimeVN,
} from "../src/lib/format-vn.ts";
import {
  createBookingDraft,
  localDate,
  validateBooking,
} from "../src/lib/storefront/booking.ts";
import {
  getBookingTotals,
  getStorefrontPrice,
} from "../src/lib/storefront/pricing.ts";
import {
  normalizeVoucherCode,
  validateVoucherCodeLocally,
} from "../src/lib/storefront/voucher.ts";
import type { StorefrontData } from "../src/lib/storefront/types.ts";

type RegisterHooksFn = (hooks: {
  resolve?: (
    specifier: string,
    context: unknown,
    nextResolve: (specifier: string, context?: unknown) => unknown,
  ) => unknown;
}) => void;

const registerHooks = (
  nodeModule as unknown as { registerHooks?: RegisterHooksFn }
).registerHooks;

if (typeof registerHooks === "function") {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "next/server") {
        return nextResolve("next/server.js", context);
      }
      return nextResolve(specifier, context);
    },
  });
}

const { NextRequest } = await import("next/server.js");
const { updateSession } = await import("../src/lib/supabase/middleware.ts");

function encodeSessionCookieValue(session: Record<string, unknown>): string {
  return `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
}

function buildActiveSession(userId: string, email: string) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      aud: "authenticated",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url");
  const accessToken = `${header}.${payload}.mock-sig`;
  return {
    access_token: accessToken,
    refresh_token: "active-refresh-token",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: userId,
      aud: "authenticated",
      role: "authenticated",
      email,
      app_metadata: {},
      user_metadata: {},
    },
  };
}

async function startMockSupabaseServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
) {
  const server = createServer((req, res) => handler(req, res));
  await new Promise<void>((resolveListen) => {
    server.listen(0, "127.0.0.1", () => resolveListen());
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    },
  };
}

function withSupabaseEnv(baseUrl: string) {
  const envMap = process.env as Record<string, string | undefined>;
  const prevUrl = envMap["NEXT_PUBLIC_SUPABASE_URL"];
  const prevPub = envMap["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
  const prevAnon = envMap["NEXT_PUBLIC_SUPABASE_ANON_KEY"];

  envMap["NEXT_PUBLIC_SUPABASE_URL"] = baseUrl;
  envMap["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] = "test-public-key";
  envMap["NEXT_PUBLIC_SUPABASE_ANON_KEY"] = "test-public-key";

  return () => {
    if (prevUrl === undefined) delete envMap["NEXT_PUBLIC_SUPABASE_URL"];
    else envMap["NEXT_PUBLIC_SUPABASE_URL"] = prevUrl;
    if (prevPub === undefined) delete envMap["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
    else envMap["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] = prevPub;
    if (prevAnon === undefined) delete envMap["NEXT_PUBLIC_SUPABASE_ANON_KEY"];
    else envMap["NEXT_PUBLIC_SUPABASE_ANON_KEY"] = prevAnon;
  };
}

test("BUG-01: portal RBAC path mapping and cross-role decision matrix", () => {
  assert.deepEqual(getPortalFromPath("/merchant"), { portal: "merchant", isApi: false });
  assert.deepEqual(getPortalFromPath("/merchant/campaigns/new"), { portal: "merchant", isApi: false });
  assert.deepEqual(getPortalFromPath("/reseller/campaigns"), { portal: "reseller", isApi: false });
  assert.deepEqual(getPortalFromPath("/admin/payouts"), { portal: "admin", isApi: false });
  assert.deepEqual(getPortalFromPath("/api/merchant/campaigns"), { portal: "merchant", isApi: true });
  assert.deepEqual(getPortalFromPath("/api/reseller/wallet"), { portal: "reseller", isApi: true });
  assert.equal(getPortalFromPath("/api/reseller/tiktok-test-links"), null);
  assert.equal(getPortalFromPath("/preview/merchant"), null);
  assert.equal(getPortalFromPath("/preview/reseller"), null);
  assert.equal(getPortalFromPath("/login"), null);

  assert.equal(getDefaultPortalPath("merchant"), "/merchant");
  assert.equal(getDefaultPortalPath("reseller"), "/reseller/campaigns");
  assert.equal(getDefaultPortalPath("admin"), "/admin");

  assert.deepEqual(
    resolveCrossPortalDecision({
      requestedPortal: "reseller",
      isApi: false,
      hasMerchant: true,
      hasReseller: false,
      hasAdmin: false,
    }),
    { action: "redirect", destination: "/merchant" },
  );

  assert.deepEqual(
    resolveCrossPortalDecision({
      requestedPortal: "merchant",
      isApi: false,
      hasMerchant: false,
      hasReseller: true,
      hasAdmin: false,
    }),
    { action: "redirect", destination: "/reseller/campaigns" },
  );

  assert.deepEqual(
    resolveCrossPortalDecision({
      requestedPortal: "admin",
      isApi: false,
      hasMerchant: true,
      hasReseller: false,
      hasAdmin: false,
    }),
    { action: "redirect", destination: "/merchant" },
  );

  assert.deepEqual(
    resolveCrossPortalDecision({
      requestedPortal: "merchant",
      isApi: true,
      hasMerchant: false,
      hasReseller: true,
      hasAdmin: false,
    }),
    { action: "forbidden" },
  );

  assert.deepEqual(
    resolveCrossPortalDecision({
      requestedPortal: "merchant",
      isApi: false,
      hasMerchant: true,
      hasReseller: true,
      hasAdmin: false,
    }),
    { action: "allow" },
  );

  assert.deepEqual(
    resolveCrossPortalDecision({
      requestedPortal: "merchant",
      isApi: false,
      hasMerchant: false,
      hasReseller: false,
      hasAdmin: false,
    }),
    { action: "allow" },
  );
});

test("BUG-01: updateSession blocks cross-role page & API access and fails safe on outage", async (t) => {
  const merchantId = "11111111-1111-1111-1111-111111111111";
  const resellerId = "22222222-2222-2222-2222-111111111111";
  const orphanId = "99999999-9999-9999-9999-999999999999";

  let activeUser = { id: merchantId, email: "merchant@example.com" };
  let dbOutage = false;

  const mockServer = await startMockSupabaseServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (url.pathname === "/auth/v1/user") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: activeUser.id,
          aud: "authenticated",
          role: "authenticated",
          email: activeUser.email,
          app_metadata: {},
          user_metadata: {},
        }),
      );
      return;
    }

    if (url.pathname.startsWith("/rest/v1/")) {
      if (dbOutage) {
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ code: "08006", message: "Service unavailable" }));
        return;
      }

      const table = url.pathname.split("/").pop();
      const idParam = url.searchParams.get("id");
      res.writeHead(200, { "Content-Type": "application/json" });
      if (table === "merchants" && idParam === `eq.${merchantId}`) {
        res.end(JSON.stringify([{ id: merchantId }]));
        return;
      }
      if (table === "resellers" && idParam === `eq.${resellerId}`) {
        res.end(JSON.stringify([{ id: resellerId }]));
        return;
      }
      res.end(JSON.stringify([]));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  const restoreEnv = withSupabaseEnv(mockServer.baseUrl);
  t.after(async () => {
    restoreEnv();
    await mockServer.close();
  });

  const makeAuthRequest = (path: string, user: { id: string; email: string }) => {
    const cookie = encodeSessionCookieValue(buildActiveSession(user.id, user.email));
    return new NextRequest(`http://127.0.0.1:3000${path}`, {
      headers: { cookie: `sb-127-auth-token=${cookie}` },
    });
  };

  await t.test("Merchant visiting /reseller/campaigns redirects 307 to /merchant", async () => {
    dbOutage = false;
    activeUser = { id: merchantId, email: "merchant@example.com" };
    const response = await updateSession(makeAuthRequest("/reseller/campaigns", activeUser));
    assert.equal(response.status, 307);
    assert.equal(new URL(response.headers.get("location")!).pathname, "/merchant");
  });

  await t.test("Reseller visiting /merchant redirects 307 to /reseller/campaigns", async () => {
    dbOutage = false;
    activeUser = { id: resellerId, email: "reseller@example.com" };
    const response = await updateSession(makeAuthRequest("/merchant", activeUser));
    assert.equal(response.status, 307);
    assert.equal(new URL(response.headers.get("location")!).pathname, "/reseller/campaigns");
  });

  await t.test("Reseller calling /api/merchant/campaigns receives 403 JSON", async () => {
    dbOutage = false;
    activeUser = { id: resellerId, email: "reseller@example.com" };
    const response = await updateSession(makeAuthRequest("/api/merchant/campaigns", activeUser));
    assert.equal(response.status, 403);
    const body = (await response.json()) as { success: boolean; code: string };
    assert.equal(body.success, false);
    assert.equal(body.code, "FORBIDDEN");
  });

  await t.test("Merchant calling /api/reseller/wallet receives 403 JSON", async () => {
    dbOutage = false;
    activeUser = { id: merchantId, email: "merchant@example.com" };
    const response = await updateSession(makeAuthRequest("/api/reseller/wallet", activeUser));
    assert.equal(response.status, 403);
    const body = (await response.json()) as { success: boolean; code: string };
    assert.equal(body.success, false);
    assert.equal(body.code, "FORBIDDEN");
  });

  await t.test("Authenticated user with no profile falls through to layout without looping", async () => {
    dbOutage = false;
    activeUser = { id: orphanId, email: "none@example.com" };
    const response = await updateSession(makeAuthRequest("/merchant", activeUser));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("location"), null);
  });

  await t.test("DB 503 outage does not redirect, delegating cleanly to leaf loader", async () => {
    dbOutage = true;
    activeUser = { id: resellerId, email: "reseller@example.com" };
    const response = await updateSession(makeAuthRequest("/merchant", activeUser));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("location"), null);
  });
});

test("BUG-02: formatters pin Asia/Ho_Chi_Minh across UTC midnight boundaries", () => {
  const utcBoundary = "2026-11-15T18:30:00.000Z"; // 01:30:00 on 16/11/2026 in UTC+7

  assert.equal(formatDateVN(utcBoundary), "16/11/2026");
  assert.equal(formatDateVN("2026-11-15"), "15/11/2026");
  assert.equal(formatDateVN(null, "Không thời hạn"), "Không thời hạn");

  assert.equal(formatTimeVN(utcBoundary), "01:30");
  assert.equal(formatTimeVN(utcBoundary, { includeSeconds: true }), "01:30:00");
  assert.equal(formatDateTimeVN(utcBoundary), "01:30:00 16/11/2026");
  assert.equal(formatTimeVN("2026-12-10T06:24:55.123456", { includeSeconds: true }), "13:24:55");
  assert.equal(formatDateTimeVN("2026-12-10 06:24:55"), "13:24:55 10/12/2026");
  assert.equal(formatIsoDateVN(new Date(utcBoundary)), "2026-11-16");
  assert.equal(localDate(new Date(utcBoundary)), "2026-11-16");

  const validDate = localDate(new Date(Date.now() + 86400000));
  assert.equal(
    validateBooking({
      packageId: "std",
      packageName: "Tour",
      travelDate: validDate,
      adultCount: 1,
      childCount: 0,
      customerName: "Nguyen Van A",
      customerPhone: "0905123456",
      customerEmail: "",
    }),
    undefined,
  );
  assert.ok(
    validateBooking({
      packageId: "std",
      packageName: "Tour",
      travelDate: "2026-02-31",
      adultCount: 1,
      childCount: 0,
      customerName: "Nguyen Van A",
      customerPhone: "0905123456",
      customerEmail: "",
    }),
  );
});

test("BUG-03: voucher validation, discount totals, and checkout modal wiring", () => {
  assert.equal(normalizeVoucherCode("  travel link5 "), "TRAVELLINK5");

  const promo5 = validateVoucherCodeLocally("travellink5");
  assert.equal(promo5.valid, true);
  if (promo5.valid) {
    assert.equal(promo5.voucher.code, "TRAVELLINK5");
    assert.equal(promo5.voucher.discountPercent, 5);
  }

  const promo10 = validateVoucherCodeLocally("vip10");
  assert.equal(promo10.valid, true);
  if (promo10.valid) {
    assert.equal(promo10.voucher.discountPercent, 10);
  }

  assert.equal(validateVoucherCodeLocally("").valid, false);
  assert.equal(validateVoucherCodeLocally("INVALID123").valid, false);
  assert.equal(validateVoucherCodeLocally("EXPIRED").valid, false);

  const resellerPatternDenied = validateVoucherCodeLocally("BANA-2222");
  assert.equal(resellerPatternDenied.valid, false);
  const resellerPatternAllowed = validateVoucherCodeLocally("BANA-2222", {
    allowUnverifiedResellerPattern: true,
  });
  assert.equal(resellerPatternAllowed.valid, true);
  if (resellerPatternAllowed.valid) {
    assert.equal(resellerPatternAllowed.voucher.discountPercent, 5);
  }

  const makeStorefrontData = (
    tracking?: StorefrontData["tracking"],
  ): StorefrontData => ({
    merchant: {
      id: "11111111-1111-1111-1111-111111111111",
      name: "Sun World",
      slug: "sunworld",
      brandTitle: "Sun World",
      tagline: "Travel",
      hotline: "0905123456",
      supportEmail: "support@sunworld.vn",
      address: "Da Nang",
      operatingHours: "08:00 - 17:00",
      bankName: "MBBank",
      bankAccount: "0905188899",
      bankAccountName: "SUN WORLD",
      verified: true,
    },
    product: {
      id: "33333333-3333-3333-3333-333333333333",
      slug: "ba-na-hills",
      name: "Bà Nà Hills",
      subtitle: "Vé cáp treo",
      category: "Vé tham quan",
      location: "Đà Nẵng",
      originalPrice: 1200000,
      salePrice: 1000000,
      rating: 5,
      reviewCount: 10,
      soldCount: 100,
      remainingToday: 20,
      highlights: [],
      authenticTips: [],
      itinerary: [],
      inclusions: [],
      exclusions: [],
      policy: {
        cancellation: "Không hoàn hủy",
        ticketType: "E-Ticket",
        entryInstructions: "Quét QR",
      },
      packages: [],
      galleryImages: [],
    },
    tracking,
  });

  const basePrice = getStorefrontPrice(makeStorefrontData());
  assert.equal(getBookingTotals(basePrice, 1, 0).totalAmount, 1000000);
  assert.equal(
    getBookingTotals(basePrice, 1, 0, { code: "TRAVELLINK5", discountPercent: 5 }).totalAmount,
    950000,
  );
  assert.equal(
    getBookingTotals(basePrice, 1, 0, { code: "VIP10", discountPercent: 10 }).totalAmount,
    900000,
  );

  // Ensure referral 5% + voucher 5% does not double-stack to 10%
  const referralPrice = getStorefrontPrice(
    makeStorefrontData({
      refCode: "22222222-2222-2222-2222-111111111111",
      resellerName: "Travel Vlogger",
      discountEligible: true,
      discountPercent: 5,
    }),
  );
  const nonStacked = getBookingTotals(referralPrice, 1, 0, {
    code: "TRAVELLINK5",
    discountPercent: 5,
  });
  assert.equal(nonStacked.discountPercent, 5);
  assert.equal(nonStacked.totalAmount, 950000);

  const draft = createBookingDraft(
    {
      packageId: "std",
      packageName: "Bà Nà Hills",
      travelDate: localDate(new Date(Date.now() + 86400000)),
      adultCount: 1,
      childCount: 0,
      customerName: "Nguyen Van A",
      customerPhone: "0905123456",
      customerEmail: "",
      voucherCode: "VIP10",
    },
    basePrice,
    "REQ-123",
    { code: "VIP10", discountPercent: 10 },
  );
  assert.equal(draft.totalAmount, 900000);
  assert.equal(draft.voucherCode, "VIP10");

  const modalSource = readFileSync(
    resolve("src/components/storefront/storefront-checkout-modal.tsx"),
    "utf8",
  );
  assert.match(modalSource, /storefront-voucher-input/);
  assert.match(modalSource, /storefront-apply-voucher-btn/);
  assert.match(modalSource, /\/api\/storefront\/voucher\/validate/);
});
