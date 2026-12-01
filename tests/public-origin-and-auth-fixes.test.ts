import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  getPublicOrigin,
  resolveStorefrontDestination,
  slugifyProductName,
} from "../src/lib/public-origin.ts";

test("getPublicOrigin prioritizes forwarded/host headers and avoids Docker 0.0.0.0", () => {
  const renderRequest = new Request("https://0.0.0.0:3000/r/rWLRpWM8", {
    headers: {
      host: "ai-travel-reseller.onrender.com",
      "x-forwarded-proto": "https",
    },
  });
  assert.equal(getPublicOrigin(renderRequest), "https://ai-travel-reseller.onrender.com");

  const proxyRequest = new Request("http://0.0.0.0:3000/api/tracking/generate", {
    headers: {
      "x-forwarded-host": "proxy.example.com, internal.local",
      "x-forwarded-proto": "https, http",
      host: "0.0.0.0:3000",
    },
  });
  assert.equal(getPublicOrigin(proxyRequest), "https://proxy.example.com");

  const localRequest = new Request("http://0.0.0.0:3000/r/abc", {
    headers: {
      host: "localhost:3000",
    },
  });
  assert.equal(getPublicOrigin(localRequest), "http://localhost:3000");
});

test("getPublicOrigin falls back to runtime env when headers are absent or bind-all", () => {
  const prevAppUrl = process.env["NEXT_PUBLIC_APP_URL"];
  try {
    process.env["NEXT_PUBLIC_APP_URL"] = "https://ai-travel-reseller.onrender.com/";
    const bindAllRequest = new Request("https://0.0.0.0:3000/r/test", {
      headers: {
        host: "0.0.0.0:3000",
      },
    });
    assert.equal(getPublicOrigin(bindAllRequest), "https://ai-travel-reseller.onrender.com");
  } finally {
    if (prevAppUrl === undefined) {
      delete process.env["NEXT_PUBLIC_APP_URL"];
    } else {
      process.env["NEXT_PUBLIC_APP_URL"] = prevAppUrl;
    }
  }
});

test("resolveStorefrontDestination rewrites mock checkout hosts, bare sunworld.vn, and stale storefront origins", () => {
  const origin = "https://ai-travel-reseller.onrender.com";
  const ref = "22222222-2222-2222-2222-111111111111";
  const campaign = "44444444-4444-4444-4444-555555555555";

  for (const mockHost of [
    "checkout.sunworld.vn",
    "checkout.culaochamtravel.vn",
    "checkout.vinwonders.com",
    "checkout.marinasonghan.com",
    "checkout.hoianmemoriesland.com",
  ]) {
    const rewritten = resolveStorefrontDestination(
      `https://${mockHost}/pay/nguhanhson-01?ref=${ref}&campaign=${campaign}`,
      origin,
    );
    assert.equal(
      rewritten,
      `${origin}/storefront/sunworld/nguhanhson-01?ref=${ref}&campaign=${campaign}`,
    );
  }

  const sunworldBare = resolveStorefrontDestination("https://sunworld.vn", origin, {
    resellerId: ref,
    campaignId: campaign,
  });
  assert.equal(
    sunworldBare,
    `${origin}/storefront/sunworld/nguhanhson-01?ref=${ref}&campaign=${campaign}`,
  );

  for (const staleOrigin of [
    "http://localhost:3000",
    "https://0.0.0.0:3000",
    "http://127.0.0.1:3196",
    "https://demo-tunnel.trycloudflare.com",
    "https://travellink.vn",
  ]) {
    const rewritten = resolveStorefrontDestination(
      `${staleOrigin}/storefront/sunworld/ba-na-hills?ref=${ref}`,
      origin,
    );
    assert.equal(rewritten, `${origin}/storefront/sunworld/ba-na-hills?ref=${ref}`);
  }

  assert.equal(slugifyProductName("Tour Đà Nẵng - Hội An 3N2Đ"), "tour-da-nang-hoi-an-3n2d");
});

test("Login OAuth role picker removal and route origin resolver contracts", () => {
  const authFormCode = readFileSync(resolve("src/components/auth/auth-form.tsx"), "utf-8");
  assert.doesNotMatch(authFormCode, /Vai trò OAuth/);
  assert.doesNotMatch(authFormCode, /auth-oauth-role-bar/);
  assert.match(authFormCode, /role:\s*register\s*\?\s*selectedRole\s*:\s*undefined/);

  for (const routeFile of [
    "app/r/[code]/route.ts",
    "app/t/[tenant]/[slug]/route.ts",
    "app/auth/callback/route.ts",
    "app/api/tracking/generate/route.ts",
    "app/api/reseller/links/route.ts",
  ]) {
    const content = readFileSync(resolve(routeFile), "utf-8");
    assert.match(content, /getPublicOrigin/, `${routeFile} must use getPublicOrigin`);
  }
});
