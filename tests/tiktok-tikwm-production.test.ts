import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  calculateEngagementScore,
  clearTikTokMetricsCache,
  getSyncCooldownRemainingSec,
  isProductionSimulatorBlocked,
  registerResellerTikTokPost,
  scrapeTikTokEngagement,
  shouldRequireStrictResellerAuth,
  syncResellerTikTokPostMetrics,
  validateCronSecret,
} from "../src/lib/tiktok/tiktok-service.ts";

const env = process.env as Record<string, string | undefined>;

test("T1.1: scrapeTikTokEngagement fetches real TikWM metrics for standard and vt.tiktok.com URLs", async (t) => {
  const originalFetch = globalThis.fetch;
  t.afterEach(() => {
    globalThis.fetch = originalFetch;
    clearTikTokMetricsCache();
  });

  // 1. Standard TikTok URL
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input);
    assert.ok(url.startsWith("https://www.tikwm.com/api/?url="));
    return new Response(
      JSON.stringify({
        code: 0,
        msg: "success",
        data: {
          id: "732819283719283",
          title: "Khám phá Cầu Vàng Bà Nà Hills Đà Nẵng #TL_A1B2C3",
          cover: "https://p16-sign-sg.tiktokcdn.com/cover.jpeg",
          duration: 32,
          play_count: 18400,
          digg_count: 1420,
          comment_count: 95,
          share_count: 48,
          author: {
            unique_id: "danang_traveler",
            nickname: "Danang Traveler",
          },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const standardMetrics = await scrapeTikTokEngagement(
    "https://www.tiktok.com/@danang_traveler/video/732819283719283"
  );
  assert.equal(standardMetrics.metricsSource, "tikwm_live");
  assert.equal(standardMetrics.videoExists, true);
  assert.equal(standardMetrics.views, 18400);
  assert.equal(standardMetrics.likes, 1420);
  assert.equal(standardMetrics.comments, 95);
  assert.equal(standardMetrics.shares, 48);
  assert.equal(standardMetrics.duration, 32);
  assert.equal(standardMetrics.authorUsername, "@danang_traveler");
  assert.equal(
    standardMetrics.title,
    "Khám phá Cầu Vàng Bà Nà Hills Đà Nẵng #TL_A1B2C3"
  );
  assert.equal(
    standardMetrics.engagementScore,
    calculateEngagementScore(18400, 1420, 95, 48)
  );

  // 2. Shortened vt.tiktok.com URL resolves real numeric video ID from TikWM
  clearTikTokMetricsCache();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        data: {
          id: "7499887766554433221",
          title: "Kinh nghiệm đi Ngũ Hành Sơn Đà Nẵng",
          cover: "https://p16-sign-sg.tiktokcdn.com/short-cover.jpeg",
          duration: 28,
          play_count: 9200,
          digg_count: 610,
          comment_count: 42,
          share_count: 19,
          author: { unique_id: "huyen_review_tour" },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  const shortMetrics = await scrapeTikTokEngagement(
    "https://vt.tiktok.com/ZS2x9qLmK/"
  );
  assert.equal(shortMetrics.metricsSource, "tikwm_live");
  assert.equal(shortMetrics.videoId, "7499887766554433221");
  assert.equal(shortMetrics.authorUsername, "@huyen_review_tour");
  assert.equal(shortMetrics.views, 9200);
});

test("T1.1: scrapeTikTokEngagement falls back safely to TikTok oEmbed when TikWM returns 429 or rate-limit", async (t) => {
  const originalFetch = globalThis.fetch;
  t.afterEach(() => {
    globalThis.fetch = originalFetch;
    clearTikTokMetricsCache();
  });

  // Case A: TikWM HTTP 429 -> oEmbed fallback
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://www.tikwm.com/api/")) {
      return new Response("Too Many Requests", { status: 429 });
    }
    if (url.startsWith("https://www.tiktok.com/oembed")) {
      return new Response(
        JSON.stringify({
          title: "Review Đà Nẵng Bà Nà Hills thực tế",
          author_name: "danang_oembed_user",
          thumbnail_url: "https://p16-sign-sg.tiktokcdn.com/oembed-thumb.jpg",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const fallback429 = await scrapeTikTokEngagement(
    "https://www.tiktok.com/@danang_oembed_user/video/7400111222333444"
  );
  assert.equal(fallback429.metricsSource, "oembed_only");
  assert.equal(fallback429.videoExists, true);
  assert.equal(fallback429.views, 0);
  assert.equal(fallback429.likes, 0);
  assert.equal(fallback429.comments, 0);
  assert.equal(fallback429.shares, 0);
  assert.equal(fallback429.engagementScore, 0);
  assert.equal(fallback429.title, "Review Đà Nẵng Bà Nà Hills thực tế");
  assert.equal(fallback429.authorUsername, "@danang_oembed_user");
  assert.equal(fallback429.tikwmError, "TikWM HTTP 429");

  // Case B: TikWM rate-limit JSON message -> oEmbed fallback
  clearTikTokMetricsCache();
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://www.tikwm.com/api/")) {
      return new Response(
        JSON.stringify({
          code: -1,
          msg: "Free Api Limit: 1 request/second.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.startsWith("https://www.tiktok.com/oembed")) {
      return new Response(
        JSON.stringify({
          title: "Du lịch Hội An Đà Nẵng",
          author_name: "hoian_creator",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const fallbackMsg = await scrapeTikTokEngagement(
    "https://www.tiktok.com/@hoian_creator/video/7400111222333555"
  );
  assert.equal(fallbackMsg.metricsSource, "oembed_only");
  assert.equal(fallbackMsg.views, 0);
  assert.equal(fallbackMsg.title, "Du lịch Hội An Đà Nẵng");
});

test("T1.1 & T1.2: Production rejects non-existent TikTok URLs and returns 0 clicks/orders when DB is empty", async (t) => {
  const originalFetch = globalThis.fetch;
  const origNodeEnv = env.NODE_ENV;
  const origEnableSim = env.ENABLE_DEMO_SIMULATOR;
  const origPubEnableSim = env.NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR;

  t.afterEach(() => {
    globalThis.fetch = originalFetch;
    env.NODE_ENV = origNodeEnv;
    env.ENABLE_DEMO_SIMULATOR = origEnableSim;
    env.NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR = origPubEnableSim;
    clearTikTokMetricsCache();
  });

  env.NODE_ENV = "production";
  delete env.ENABLE_DEMO_SIMULATOR;
  delete env.NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR;

  // 1. Non-existent TikTok video (TikWM code -1 + oEmbed 404) -> rejected on production
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://www.tikwm.com/api/")) {
      return new Response(
        JSON.stringify({ code: -1, msg: "Url parsing is failed" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("Not Found", { status: 404 });
  };

  const nonExistentMetrics = await scrapeTikTokEngagement(
    "https://www.tiktok.com/@danang_travel_reviewer/video/7398126543210000000?tl_sig=TL_444444"
  );
  assert.equal(nonExistentMetrics.videoExists, false);
  assert.equal(nonExistentMetrics.views, 0);

  const rejectedRes = await registerResellerTikTokPost({
    resellerId: "22222222-2222-2222-2222-111111111111",
    campaignId: "44444444-4444-4444-4444-444444444444",
    tiktokUrl:
      "https://www.tiktok.com/@danang_travel_reviewer/video/7398126543210000000?tl_sig=TL_444444",
  });
  assert.equal(rejectedRes.success, false);
  assert.match(rejectedRes.error || "", /Không tìm thấy video TikTok/);

  // 2. Real video with empty DB -> clicksCount, ordersCount, commissionEarned must all be 0
  clearTikTokMetricsCache();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        data: {
          id: "7455566677788899900",
          title: "Review Tour Bà Nà Hills Đà Nẵng #TL_444444",
          play_count: 15000,
          digg_count: 900,
          comment_count: 45,
          share_count: 20,
          author: { unique_id: "real_creator" },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  const okRes = await registerResellerTikTokPost({
    resellerId: "22222222-2222-2222-2222-111111111111",
    campaignId: "44444444-4444-4444-4444-444444444444",
    tiktokUrl: "https://www.tiktok.com/@real_creator/video/7455566677788899900",
  });
  assert.equal(okRes.success, true);
  assert.ok(okRes.post);
  assert.equal(okRes.post.viewsCount, 15000);
  assert.equal(okRes.post.clicksCount, 0);
  assert.equal(okRes.post.ordersCount, 0);
  assert.equal(okRes.post.commissionEarned, 0);
  assert.equal(okRes.post.metadata?.metricsSource, "tikwm_live");

  // 3. Ensure fake formulas (* 0.012, * 0.08, * 114000) are removed from service, route, and UI
  const serviceCode = readFileSync(
    resolve("src/lib/tiktok/tiktok-service.ts"),
    "utf-8"
  );
  const routeCode = readFileSync(
    resolve("app/api/reseller/tiktok-posts/route.ts"),
    "utf-8"
  );
  const uiCode = readFileSync(
    resolve("src/components/reseller/tiktok-submission-form.tsx"),
    "utf-8"
  );

  assert.doesNotMatch(serviceCode, /metrics\.views\s*\*\s*0\.012/);
  assert.doesNotMatch(routeCode, /views_count.*0\.01/);
  assert.doesNotMatch(uiCode, /viewsCount\s*\*\s*0\.01/);
  assert.doesNotMatch(uiCode, /clicksCount\s*\*\s*0\.08/);
});

test("T1.3, T1.4 & T1.5: Production guardrails, CRON_SECRET validation, and 60s manual sync cooldown", async (t) => {
  const originalFetch = globalThis.fetch;
  const origNodeEnv = env.NODE_ENV;
  const origEnableSim = env.ENABLE_DEMO_SIMULATOR;
  const origCronSecret = env.CRON_SECRET;

  t.afterEach(() => {
    globalThis.fetch = originalFetch;
    env.NODE_ENV = origNodeEnv;
    env.ENABLE_DEMO_SIMULATOR = origEnableSim;
    env.CRON_SECRET = origCronSecret;
    clearTikTokMetricsCache();
  });

  // Guardrails on production
  env.NODE_ENV = "production";
  delete env.ENABLE_DEMO_SIMULATOR;
  assert.equal(isProductionSimulatorBlocked(), true);
  assert.equal(shouldRequireStrictResellerAuth(), true);

  // Simulator override via ENABLE_DEMO_SIMULATOR=true
  env.ENABLE_DEMO_SIMULATOR = "true";
  assert.equal(isProductionSimulatorBlocked(), false);

  // CRON_SECRET validation
  delete env.CRON_SECRET;
  assert.equal(validateCronSecret("anything"), false);
  env.CRON_SECRET = "super-secret-cron-token";
  assert.equal(validateCronSecret(null), false);
  assert.equal(validateCronSecret("wrong-token"), false);
  assert.equal(validateCronSecret("super-secret-cron-token"), true);

  // Cooldown helper checks
  const twentySecondsAgo = new Date(Date.now() - 20_000).toISOString();
  const sixtyFiveSecondsAgo = new Date(Date.now() - 65_000).toISOString();
  assert.ok(getSyncCooldownRemainingSec("post-cd-1", twentySecondsAgo) > 0);
  assert.equal(getSyncCooldownRemainingSec("post-cd-1", sixtyFiveSecondsAgo), 0);

  // End-to-end manual sync + immediate cooldown check on in-memory registered post
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        data: {
          id: "7455566677788899911",
          title: "Review Đà Nẵng 2026 #TL_444444",
          play_count: 5000,
          digg_count: 300,
          comment_count: 20,
          share_count: 10,
          author: { unique_id: "sync_tester" },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  const reg = await registerResellerTikTokPost({
    resellerId: "22222222-2222-2222-2222-111111111111",
    campaignId: "44444444-4444-4444-4444-444444444444",
    tiktokUrl: "https://www.tiktok.com/@sync_tester/video/7455566677788899911",
  });
  assert.equal(reg.success, true);
  assert.ok(reg.post);

  // Update TikWM mock to simulate live growth on refresh
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        data: {
          id: "7455566677788899911",
          title: "Review Đà Nẵng 2026 #TL_444444",
          play_count: 8500,
          digg_count: 510,
          comment_count: 34,
          share_count: 18,
          author: { unique_id: "sync_tester" },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  const firstSync = await syncResellerTikTokPostMetrics({
    postId: reg.post.id,
    resellerId: "22222222-2222-2222-2222-111111111111",
  });
  assert.equal(firstSync.success, true);
  assert.equal(firstSync.statusCode, 200);
  assert.equal(firstSync.post?.viewsCount, 8500);

  // Immediate second manual sync within < 60s must hit cooldown (429)
  const secondSync = await syncResellerTikTokPostMetrics({
    postId: reg.post.id,
    resellerId: "22222222-2222-2222-2222-111111111111",
  });
  assert.equal(secondSync.success, false);
  assert.equal(secondSync.statusCode, 429);
  assert.ok((secondSync.retryAfterSec ?? 0) > 0);
});

test("T1.3, T1.4 & T1.5: API routes and UI form enforce guardrails and expose sync endpoint", () => {
  const postsRoutePath = resolve("app/api/reseller/tiktok-posts/route.ts");
  const syncRoutePath = resolve("app/api/reseller/tiktok-posts/sync/route.ts");
  const uiFormPath = resolve("src/components/reseller/tiktok-submission-form.tsx");

  assert.ok(existsSync(postsRoutePath));
  assert.ok(existsSync(syncRoutePath));
  assert.ok(existsSync(uiFormPath));

  const postsRouteCode = readFileSync(postsRoutePath, "utf-8");
  assert.match(postsRouteCode, /isProductionSimulatorBlocked/);
  assert.match(postsRouteCode, /status:\s*403/);
  assert.match(postsRouteCode, /shouldRequireStrictResellerAuth/);
  assert.match(postsRouteCode, /status:\s*401/);

  const syncRouteCode = readFileSync(syncRoutePath, "utf-8");
  assert.match(syncRouteCode, /validateCronSecret/);
  assert.match(syncRouteCode, /status:\s*401/);
  assert.match(syncRouteCode, /syncResellerTikTokPostMetrics/);
  assert.match(syncRouteCode, /syncAllTikTokPostsBatch/);

  const uiFormCode = readFileSync(uiFormPath, "utf-8");
  assert.match(uiFormCode, /NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR\s*===\s*["']true["']/);
  assert.match(uiFormCode, /Làm mới số liệu TikTok/);
  assert.match(uiFormCode, /\/api\/reseller\/tiktok-posts\/sync/);
});
