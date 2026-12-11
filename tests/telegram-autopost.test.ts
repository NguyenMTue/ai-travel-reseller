import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  buildTelegramPostMessage,
  publishToTelegram,
  validatePublicMediaUrl,
  validateTelegramChannelId,
  validateTelegramCronSecret,
} from "../src/lib/telegram/publisher.ts";
import {
  processDueTelegramPostsForReseller,
  processDueTelegramScheduledPosts,
} from "../src/lib/telegram/scheduler-service.ts";

test("validateTelegramChannelId accepts empty/default, @username, and numeric chat IDs", () => {
  assert.deepEqual(validateTelegramChannelId(undefined), { valid: true, value: null });
  assert.deepEqual(validateTelegramChannelId(""), { valid: true, value: null });
  assert.deepEqual(validateTelegramChannelId("   "), { valid: true, value: null });
  assert.deepEqual(validateTelegramChannelId(" @travellink_vn "), {
    valid: true,
    value: "@travellink_vn",
  });
  assert.deepEqual(validateTelegramChannelId("-1001987654321"), {
    valid: true,
    value: "-1001987654321",
  });

  const badShort = validateTelegramChannelId("@abc");
  assert.equal(badShort.valid, false);
  const badUrl = validateTelegramChannelId("https://t.me/travellink");
  assert.equal(badUrl.valid, false);
  const badSpaces = validateTelegramChannelId("@travel link");
  assert.equal(badSpaces.valid, false);
});

test("validatePublicMediaUrl allows public HTTPS URLs and blocks private/local/mock hosts", () => {
  assert.equal(
    validatePublicMediaUrl("https://cdn.example.com/tours/banahills.mp4"),
    "https://cdn.example.com/tours/banahills.mp4"
  );
  assert.equal(validatePublicMediaUrl("http://cdn.example.com/photo.jpg"), null);
  assert.equal(validatePublicMediaUrl("https://localhost/video.mp4"), null);
  assert.equal(validatePublicMediaUrl("https://127.0.0.1/video.mp4"), null);
  assert.equal(validatePublicMediaUrl("https://10.0.0.5/video.mp4"), null);
  assert.equal(validatePublicMediaUrl("https://172.16.0.1/video.mp4"), null);
  assert.equal(validatePublicMediaUrl("https://192.168.1.20/video.mp4"), null);
  assert.equal(validatePublicMediaUrl("https://user:pass@cdn.example.com/a.jpg"), null);
  assert.equal(validatePublicMediaUrl("https://storage.travellink.vn/mock.mp4"), null);
});

test("buildTelegramPostMessage handles placeholder replacement, link preservation, and caption limits", () => {
  const shortUrl = "https://travellink.ai/r/abc123";

  const basic = buildTelegramPostMessage({
    caption: "Khám phá Bà Nà Hills",
    cta: "Đặt vé ngay tại [LINK_MUA_VE]",
    shortUrl,
  });
  assert.equal(basic.ok, true);
  if (basic.ok) {
    assert.equal(
      basic.text,
      "Khám phá Bà Nà Hills\n\nĐặt vé ngay tại https://travellink.ai/r/abc123"
    );
    assert.equal(basic.mediaCaption, basic.text);
  }

  const customWithoutPlaceholder = buildTelegramPostMessage({
    caption: "Ignored",
    cta: "Ignored",
    shortUrl,
    customCaption: "Ưu đãi tour Đà Nẵng cuối tuần!",
  });
  assert.equal(customWithoutPlaceholder.ok, true);
  if (customWithoutPlaceholder.ok) {
    assert.ok(customWithoutPlaceholder.text.includes(shortUrl));
  }

  const longBody = "A".repeat(1500);
  const longMsg = buildTelegramPostMessage({
    caption: longBody,
    cta: "Xem ngay [LINK_MUA_VE]",
    shortUrl,
  });
  assert.equal(longMsg.ok, true);
  if (longMsg.ok) {
    assert.ok(longMsg.text.length > 1500 && longMsg.text.length <= 4096);
    assert.ok(longMsg.mediaCaption.length <= 1024);
    assert.ok(longMsg.mediaCaption.includes(shortUrl));
  }

  const tooLong = buildTelegramPostMessage({
    caption: "B".repeat(4100),
    cta: "Link [LINK_MUA_VE]",
    shortUrl,
  });
  assert.equal(tooLong.ok, false);

  const empty = buildTelegramPostMessage({
    caption: "   ",
    cta: "",
    shortUrl,
  });
  assert.equal(empty.ok, false);
});

test("publishToTelegram cascades auto video -> photo -> text and handles explicit modes", async () => {
  const videoCalls: string[] = [];
  const resVideoOk = await publishToTelegram(
    {
      token: "123:TEST",
      channelId: "@test_channel",
      text: "Tour hay https://travellink.ai/r/abc",
      mediaCaption: "Tour hay https://travellink.ai/r/abc",
      mediaMode: "auto",
      videoUrl: "https://cdn.example.com/tour.mp4",
      photoUrl: "https://cdn.example.com/cover.jpg",
    },
    async (url) => {
      videoCalls.push(String(url));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 101 } }), {
        status: 200,
      });
    }
  );
  assert.equal(resVideoOk.ok, true);
  if (resVideoOk.ok) {
    assert.equal(resVideoOk.deliveryType, "video");
    assert.equal(resVideoOk.fallbackUsed, false);
    assert.equal(resVideoOk.telegramMessageId, 101);
    assert.deepEqual(resVideoOk.attemptedMethods, ["video"]);
  }
  assert.ok(videoCalls[0].endsWith("/sendVideo"));

  // Video fails -> Photo succeeds
  const photoFallbackCalls: string[] = [];
  const resPhotoFallback = await publishToTelegram(
    {
      token: "123:TEST",
      channelId: "@test_channel",
      text: "Tour hay https://travellink.ai/r/abc",
      mediaMode: "auto",
      videoUrl: "https://cdn.example.com/tour.mp4",
      photoUrl: "https://cdn.example.com/cover.jpg",
    },
    async (url) => {
      const target = String(url);
      photoFallbackCalls.push(target);
      if (target.endsWith("/sendVideo")) {
        return new Response(
          JSON.stringify({ ok: false, description: "Bad Request: failed to get HTTP URL content" }),
          { status: 400 }
        );
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 202 } }), {
        status: 200,
      });
    }
  );
  assert.equal(resPhotoFallback.ok, true);
  if (resPhotoFallback.ok) {
    assert.equal(resPhotoFallback.deliveryType, "photo");
    assert.equal(resPhotoFallback.fallbackUsed, true);
    assert.equal(resPhotoFallback.telegramMessageId, 202);
    assert.deepEqual(resPhotoFallback.attemptedMethods, ["video", "photo"]);
  }
  assert.equal(photoFallbackCalls.length, 2);

  // Video & Photo fail -> Text succeeds
  const textFallbackCalls: string[] = [];
  const resTextFallback = await publishToTelegram(
    {
      token: "123:TEST",
      channelId: "@test_channel",
      text: "Tour hay https://travellink.ai/r/abc",
      mediaMode: "auto",
      videoUrl: "https://cdn.example.com/tour.mp4",
      photoUrl: "https://cdn.example.com/cover.jpg",
    },
    async (url) => {
      const target = String(url);
      textFallbackCalls.push(target);
      if (target.endsWith("/sendMessage")) {
        return new Response(JSON.stringify({ ok: true, result: { message_id: 303 } }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ ok: false, description: "Bad Gateway" }), {
        status: 502,
      });
    }
  );
  assert.equal(resTextFallback.ok, true);
  if (resTextFallback.ok) {
    assert.equal(resTextFallback.deliveryType, "text");
    assert.equal(resTextFallback.fallbackUsed, true);
    assert.deepEqual(resTextFallback.attemptedMethods, ["video", "photo", "text"]);
  }
  assert.equal(textFallbackCalls.length, 3);

  // Explicit photo mode skips video even when videoUrl is provided
  const explicitPhotoCalls: string[] = [];
  const resExplicitPhoto = await publishToTelegram(
    {
      token: "123:TEST",
      channelId: "@test_channel",
      text: "Tour hay https://travellink.ai/r/abc",
      mediaMode: "photo",
      videoUrl: "https://cdn.example.com/tour.mp4",
      photoUrl: "https://cdn.example.com/cover.jpg",
    },
    async (url) => {
      explicitPhotoCalls.push(String(url));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 404 } }), {
        status: 200,
      });
    }
  );
  assert.equal(resExplicitPhoto.ok, true);
  assert.equal(explicitPhotoCalls.length, 1);
  assert.ok(explicitPhotoCalls[0].endsWith("/sendPhoto"));

  // Explicit text mode skips both video and photo
  const explicitTextCalls: string[] = [];
  const resExplicitText = await publishToTelegram(
    {
      token: "123:TEST",
      channelId: "@test_channel",
      text: "Tour hay https://travellink.ai/r/abc",
      mediaMode: "text",
      videoUrl: "https://cdn.example.com/tour.mp4",
      photoUrl: "https://cdn.example.com/cover.jpg",
    },
    async (url) => {
      explicitTextCalls.push(String(url));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 505 } }), {
        status: 200,
      });
    }
  );
  assert.equal(resExplicitText.ok, true);
  assert.equal(explicitTextCalls.length, 1);
  assert.ok(explicitTextCalls[0].endsWith("/sendMessage"));

  // All fail with 500 -> transient: true
  const resAllFail = await publishToTelegram(
    {
      token: "123:TEST",
      channelId: "@test_channel",
      text: "Tour hay https://travellink.ai/r/abc",
      mediaMode: "text",
    },
    async () =>
      new Response(JSON.stringify({ ok: false, description: "Internal error" }), {
        status: 500,
      })
  );
  assert.equal(resAllFail.ok, false);
  if (!resAllFail.ok) {
    assert.equal(resAllFail.transient, true);
    assert.equal(resAllFail.statusCode, 500);
  }
});

test("validateTelegramCronSecret checks exact match and missing secret", () => {
  const prevSecret = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    assert.equal(validateTelegramCronSecret("anything"), false);

    process.env.CRON_SECRET = "super-secret-cron-token";
    assert.equal(validateTelegramCronSecret("super-secret-cron-token"), true);
    assert.equal(validateTelegramCronSecret(" super-secret-cron-token "), true);
    assert.equal(validateTelegramCronSecret("wrong-token"), false);
    assert.equal(validateTelegramCronSecret(null), false);
  } finally {
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
  }
});

interface MockChain {
  eq(col: string, val: unknown): MockChain;
  not(): MockChain;
  order(): MockChain;
  limit(): Promise<{ data: Array<Record<string, unknown>>; error: null }>;
  maybeSingle(): Promise<{ data: Record<string, unknown> | null; error: null }>;
}

function createMockAdminClient(claimedRows: Array<Record<string, unknown>>) {
  const updates: Array<{ id: string; payload: Record<string, unknown> }> = [];

  const mock = {
    updates,
    async rpc(fnName: string) {
      assert.equal(fnName, "claim_due_telegram_posts");
      return { data: claimedRows, error: null };
    },
    from(table: string) {
      return {
        select() {
          const filters: Record<string, unknown> = {};
          const chain: MockChain = {
            eq(col: string, val: unknown) {
              filters[col] = val;
              return chain;
            },
            not() {
              return chain;
            },
            order() {
              return chain;
            },
            limit() {
              if (table === "media_references") {
                return Promise.resolve({
                  data: [{ thumbnail_url: "https://cdn.example.com/thumb.jpg" }],
                  error: null,
                });
              }
              return Promise.resolve({ data: [], error: null });
            },
            maybeSingle() {
              if (table === "contents") {
                return Promise.resolve({
                  data: {
                    id: filters.id,
                    campaign_id: filters.campaign_id,
                    reseller_id: null,
                    hook: "Hook demo",
                    caption: "Caption chuẩn du lịch",
                    cta: "Đặt ngay [LINK_MUA_VE]",
                    video_url: "https://cdn.example.com/tour-clip.mp4",
                  },
                  error: null,
                });
              }
              if (table === "campaigns") {
                return Promise.resolve({
                  data: {
                    id: filters.id,
                    name: "Tour Bà Nà",
                    product_id: "prod-1",
                    merchant_id: "merch-1",
                    status: "active",
                  },
                  error: null,
                });
              }
              if (table === "affiliate_links") {
                return Promise.resolve({
                  data: {
                    unique_code: "code123",
                    short_url: "https://travellink.ai/r/code123",
                  },
                  error: null,
                });
              }
              return Promise.resolve({ data: null, error: null });
            },
          };
          return chain;
        },
        update(payload: Record<string, unknown>) {
          return {
            eq(_col: string, id: string) {
              updates.push({ id, payload });
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  };

  return mock;
}

test("processDueTelegramScheduledPosts marks sent, requeues transient failures, and fails after max retries", async () => {
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;
  const prevChannel = process.env.TELEGRAM_CHANNEL_ID;
  try {
    process.env.TELEGRAM_BOT_TOKEN = "999:BOT_TOKEN";
    process.env.TELEGRAM_CHANNEL_ID = "@default_channel";

    const dueRows = [
      {
        id: "sched-sent",
        reseller_id: "res-1",
        campaign_id: "camp-1",
        product_id: "prod-1",
        content_id: "cont-1",
        target_channel_id: "@custom_channel",
        media_mode: "auto",
        media_url: null,
        custom_caption: null,
        retry_count: 0,
        max_retries: 3,
      },
      {
        id: "sched-requeue",
        reseller_id: "res-1",
        campaign_id: "camp-1",
        product_id: "prod-1",
        content_id: "cont-2",
        target_channel_id: null,
        media_mode: "text",
        media_url: null,
        custom_caption: null,
        retry_count: 0,
        max_retries: 3,
      },
      {
        id: "sched-fail",
        reseller_id: "res-1",
        campaign_id: "camp-1",
        product_id: "prod-1",
        content_id: "cont-3",
        target_channel_id: null,
        media_mode: "text",
        media_url: null,
        custom_caption: null,
        retry_count: 2,
        max_retries: 3,
      },
    ];

    const admin = createMockAdminClient(dueRows);

    const summary = await processDueTelegramScheduledPosts({
      adminClient: admin,
      limit: 10,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body || "{}"));
        if (body.chat_id === "@custom_channel") {
          return new Response(
            JSON.stringify({ ok: true, result: { message_id: 777 } }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({ ok: false, description: "Too Many Requests" }),
          { status: 429 }
        );
      },
    });

    assert.equal(summary.processed, 3);
    assert.equal(summary.sent, 1);
    assert.equal(summary.requeued, 1);
    assert.equal(summary.failed, 1);

    const sentUpdate = admin.updates.find((u) => u.id === "sched-sent");
    assert.equal(sentUpdate?.payload.status, "sent");
    assert.equal(sentUpdate?.payload.delivery_type, "video");
    assert.equal(sentUpdate?.payload.telegram_message_id, 777);
    assert.equal(sentUpdate?.payload.resolved_channel_id, "@custom_channel");

    const requeueUpdate = admin.updates.find((u) => u.id === "sched-requeue");
    assert.equal(requeueUpdate?.payload.status, "scheduled");
    assert.equal(requeueUpdate?.payload.retry_count, 1);
    assert.equal(typeof requeueUpdate?.payload.scheduled_at, "string");

    const failUpdate = admin.updates.find((u) => u.id === "sched-fail");
    assert.equal(failUpdate?.payload.status, "failed");
    assert.equal(failUpdate?.payload.retry_count, 3);
  } finally {
    if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevToken;
    if (prevChannel === undefined) delete process.env.TELEGRAM_CHANNEL_ID;
    else process.env.TELEGRAM_CHANNEL_ID = prevChannel;
  }
});

test("processDueTelegramPostsForReseller claims due rows optimistically and skips already-claimed rows", async () => {
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;
  const prevChannel = process.env.TELEGRAM_CHANNEL_ID;
  try {
    process.env.TELEGRAM_BOT_TOKEN = "999:BOT_TOKEN";
    process.env.TELEGRAM_CHANNEL_ID = "-1005898797688";

    const dueCandidates = [
      {
        id: "sched-due-1",
        reseller_id: "res-1",
        campaign_id: "camp-1",
        product_id: "prod-1",
        content_id: "cont-1",
        target_channel_id: null,
        media_mode: "text",
        media_url: null,
        custom_caption: null,
        retry_count: 0,
        max_retries: 3,
        status: "scheduled",
      },
      {
        id: "sched-claimed-by-other",
        reseller_id: "res-1",
        campaign_id: "camp-1",
        product_id: "prod-1",
        content_id: "cont-2",
        target_channel_id: null,
        media_mode: "text",
        media_url: null,
        custom_caption: null,
        retry_count: 0,
        max_retries: 3,
        status: "scheduled",
      },
    ];

    const finalUpdates: Array<{ id: string; payload: Record<string, unknown> }> = [];
    const seenResellerFilters: unknown[] = [];

    const mockClient = {
      from(table: string) {
        return {
          select() {
            const filters: Record<string, unknown> = {};
            const chain = {
              eq(col: string, val: unknown) {
                filters[col] = val;
                if (table === "telegram_scheduled_posts" && col === "reseller_id") {
                  seenResellerFilters.push(val);
                }
                return chain;
              },
              lte() {
                return chain;
              },
              not() {
                return chain;
              },
              order() {
                return chain;
              },
              limit() {
                if (table === "telegram_scheduled_posts") {
                  return Promise.resolve({ data: dueCandidates, error: null });
                }
                return Promise.resolve({ data: [], error: null });
              },
              maybeSingle() {
                if (table === "contents") {
                  return Promise.resolve({
                    data: {
                      id: filters.id,
                      campaign_id: filters.campaign_id,
                      reseller_id: null,
                      hook: "Hook reseller sweep",
                      caption: "Caption reseller sweep",
                      cta: "Đặt ngay [LINK_MUA_VE]",
                      video_url: null,
                    },
                    error: null,
                  });
                }
                if (table === "campaigns") {
                  return Promise.resolve({
                    data: {
                      id: filters.id,
                      name: "Tour Bà Nà",
                      product_id: "prod-1",
                      merchant_id: "merch-1",
                      status: "active",
                    },
                    error: null,
                  });
                }
                if (table === "affiliate_links") {
                  return Promise.resolve({
                    data: {
                      unique_code: "code123",
                      short_url: "https://travellink.ai/r/code123",
                    },
                    error: null,
                  });
                }
                return Promise.resolve({ data: null, error: null });
              },
            };
            return chain;
          },
          update(payload: Record<string, unknown>) {
            const filters: Record<string, unknown> = {};
            const updateChain = {
              eq(col: string, val: unknown) {
                filters[col] = val;
                return updateChain;
              },
              select() {
                return {
                  maybeSingle() {
                    const id = String(filters.id);
                    if (id === "sched-claimed-by-other") {
                      // Simulate another worker already claiming this row
                      return Promise.resolve({ data: null, error: null });
                    }
                    return Promise.resolve({
                      data: dueCandidates.find((r) => r.id === id) ?? null,
                      error: null,
                    });
                  },
                };
              },
              then(
                resolveFn: (val: { error: null }) => unknown
              ) {
                finalUpdates.push({ id: String(filters.id), payload });
                return Promise.resolve(resolveFn({ error: null }));
              },
            };
            return updateChain;
          },
        };
      },
    };

    const summary = await processDueTelegramPostsForReseller(
      mockClient,
      "res-1",
      {
        limit: 10,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ ok: true, result: { message_id: 888 } }),
            { status: 200 }
          ),
      }
    );

    assert.equal(summary.processed, 1);
    assert.equal(summary.sent, 1);
    assert.equal(summary.failed, 0);
    assert.equal(summary.requeued, 0);
    assert.ok(seenResellerFilters.includes("res-1"));
    assert.equal(finalUpdates.length, 1);
    assert.equal(finalUpdates[0].id, "sched-due-1");
    assert.equal(finalUpdates[0].payload.status, "sent");
    assert.equal(finalUpdates[0].payload.telegram_message_id, 888);
    assert.equal(finalUpdates[0].payload.resolved_channel_id, "-1005898797688");
  } finally {
    if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevToken;
    if (prevChannel === undefined) delete process.env.TELEGRAM_CHANNEL_ID;
    else process.env.TELEGRAM_CHANNEL_ID = prevChannel;
  }
});

test("SQL migration contains RLS initPlan optimization, partial due index, and SKIP LOCKED claim RPC", () => {
  const migrationSql = readFileSync(
    resolve(process.cwd(), "supabase/migrations/20261211090000_telegram_scheduled_posts.sql"),
    "utf8"
  );

  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.telegram_scheduled_posts/i);
  assert.match(migrationSql, /WHERE status = 'scheduled'/i);
  assert.match(migrationSql, /\(select auth\.uid\(\)\)/i);
  assert.match(migrationSql, /FOR UPDATE SKIP LOCKED/i);
  assert.match(migrationSql, /public\.claim_due_telegram_posts/i);
});
