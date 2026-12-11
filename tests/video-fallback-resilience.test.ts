import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

import {
  checkMuse2ApiHealth,
  generateMuseVideoClip,
  isMuseFatalOrGatewayError,
} from "../src/lib/ai/muse-video.ts";
import { getFFmpegThreads } from "../src/lib/video-engine/ffmpeg-compositor.ts";
import { createAsyncVideoGenerationJob } from "../src/lib/merchant/video-generate-async.ts";
import { videoGenerateRequestSchema } from "../src/lib/merchant/video-generate-schema.ts";

const ROOT = process.cwd();

function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<void> | void,
) {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return Promise.resolve(fn()).finally(() => {
    for (const [k, v] of prev.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

test("isMuseFatalOrGatewayError classifies auth, gateway HTTP, network, timeout, and non-JSON errors", () => {
  const fatalSamples = [
    new Error("[MUSE2API] Yêu cầu tạo video thất bại [HTTP 401]: unauthorized"),
    new Error("[MUSE2API] Thăm dò task_1 thất bại [HTTP 403]."),
    new Error("[MUSE2API] Thăm dò task_1 thất bại [HTTP 404]."),
    new Error("[MUSE2API] Yêu cầu tạo video thất bại [HTTP 500]: internal error"),
    new Error("[MUSE2API] Yêu cầu tạo video thất bại [HTTP 502]: Bad Gateway"),
    new Error("[MUSE2API] Cổng Muse2API không phản hồi ổn định [HTTP 503]."),
    new Error("[MUSE2API] Gateway [HTTP 504]"),
    new Error("connect ECONNREFUSED 127.0.0.1:18610"),
    new Error("fetch failed"),
    new Error("The operation timed out"),
    new Error("[MUSE2API] Phản hồi tạo tác vụ không phải JSON hợp lệ: <html>"),
  ];

  for (const err of fatalSamples) {
    assert.equal(isMuseFatalOrGatewayError(err), true, `Expected fatal for: ${err.message}`);
  }

  assert.equal(isMuseFatalOrGatewayError(new Error("Minor prompt formatting hint")), false);
});

test("checkMuse2ApiHealth returns ok:false when gateway returns HTML instead of JSON", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await withEnv(
      { MUSE2API_KEY: "test_key", MUSE2API_BASE_URL: "https://mock-muse.example.com" },
      async () => {
        globalThis.fetch = async () =>
          new Response("<html><body>502 Bad Gateway</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });

        const html200 = await checkMuse2ApiHealth();
        assert.equal(html200.ok, false);
        assert.match(html200.message || "", /không phải JSON/i);

        globalThis.fetch = async () =>
          new Response("<html>502 Bad Gateway</html>", { status: 502 });

        const html502 = await checkMuse2ApiHealth();
        assert.equal(html502.ok, false);
        assert.match(html502.message || "", /502/);
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("generateMuseVideoClip fails fast on HTML 502 create, HTTP 404 poll, and 3 consecutive 503 polls", async () => {
  const originalFetch = globalThis.fetch;
  const dummyImage = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

  try {
    await withEnv(
      {
        MUSE2API_KEY: "test_key",
        MUSE2API_BASE_URL: "https://mock-muse.example.com",
        MUSE2API_TIMEOUT_MS: "180000",
      },
      async () => {
        // 1. HTML 502 on POST /v1/videos
        globalThis.fetch = async () =>
          new Response("<html>502 Bad Gateway</html>", { status: 502 });

        await assert.rejects(
          () =>
            generateMuseVideoClip({
              prompt: "Shot 1",
              startImageBuffer: dummyImage,
              pollIntervalMs: 0,
            }),
          /HTTP 502/,
        );

        // 2. HTTP 404 during polling fails immediately on first poll
        let pollCalls404 = 0;
        globalThis.fetch = async (url) => {
          if (String(url).endsWith("/v1/videos")) {
            return new Response(JSON.stringify({ id: "task_404" }), { status: 200 });
          }
          pollCalls404++;
          return new Response("Not Found", { status: 404 });
        };

        await assert.rejects(
          () =>
            generateMuseVideoClip({
              prompt: "Shot 2",
              startImageBuffer: dummyImage,
              pollIntervalMs: 0,
            }),
          /HTTP 404/,
        );
        assert.equal(pollCalls404, 1);

        // 3. Three consecutive 503 poll errors fail fast instead of hanging 180s
        let pollCalls503 = 0;
        globalThis.fetch = async (url) => {
          if (String(url).endsWith("/v1/videos")) {
            return new Response(JSON.stringify({ id: "task_503" }), { status: 200 });
          }
          pollCalls503++;
          return new Response("Service Unavailable", { status: 503 });
        };

        await assert.rejects(
          () =>
            generateMuseVideoClip({
              prompt: "Shot 3",
              startImageBuffer: dummyImage,
              pollIntervalMs: 0,
            }),
          /không phản hồi ổn định.*503/,
        );
        assert.equal(pollCalls503, 3);
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("createAsyncVideoGenerationJob allows >= 4 assets for 35s videos (matching angle recycling) while still blocking < 4", async () => {
  const input = videoGenerateRequestSchema.parse({
    campaign_id: "22222222-2222-4222-8222-222222222222",
    product_id: "11111111-1111-4111-8111-111111111111",
    target_duration_sec: 35,
    authentic_tips: ["Đi sớm tránh đông"],
    allow_3d_spatial_effects: false,
  });

  const makeDb = (mediaCount: number) => ({
    from: (table: string) => {
      if (table === "campaigns") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: input.campaign_id,
                  merchant_id: "00000000-0000-4000-8000-000000000001",
                  product_id: input.product_id,
                  name: "Campaign",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: input.product_id, sale_price: 950_000 },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "media_references") {
        const rows = Array.from({ length: mediaCount }, (_, i) => ({
          id: `a000000${i}-0000-4000-8000-000000000000`,
        }));
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => ({ data: rows, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "contents") {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: { id: "99999999-9999-4999-8999-999999999999" },
                error: null,
              }),
            }),
          }),
          update: () => ({ eq: async () => ({ data: null, error: null }) }),
          delete: () => ({ eq: async () => ({ data: null, error: null }) }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  });

  const fourAssetsResult = await createAsyncVideoGenerationJob({
    db: makeDb(4),
    merchantId: "00000000-0000-4000-8000-000000000001",
    input,
  });
  assert.equal(fourAssetsResult.success, true);

  const threeAssetsResult = await createAsyncVideoGenerationJob({
    db: makeDb(3),
    merchantId: "00000000-0000-4000-8000-000000000001",
    input,
  });
  assert.equal(threeAssetsResult.success, false);
});

test("getFFmpegThreads defaults to 2 in production", async () => {
  await withEnv({ NODE_ENV: "production", FFMPEG_THREADS: undefined }, () => {
    assert.equal(getFFmpegThreads(), "2");
  });
});

test("Source contracts: modal uses async 202 polling + safeReadJson; service & worker pre-check Muse2API health", () => {
  const modalSource = readFileSync(
    resolve(ROOT, "src/components/merchant/video-generate-modal.tsx"),
    "utf8",
  );
  assert.match(modalSource, /async:\s*true/);
  assert.match(modalSource, /response\.status === 201/);
  assert.match(modalSource, /response\.status === 202/);
  assert.match(modalSource, /\/api\/merchant\/video\/generate\?job_id=/);
  assert.match(modalSource, /safeReadJson/);
  assert.doesNotMatch(modalSource, /\.json\(\)/);

  const serviceSource = readFileSync(
    resolve(ROOT, "src/lib/merchant/video-generate-service.ts"),
    "utf8",
  );
  assert.match(serviceSource, /checkMuse2ApiHealth\(\)/);
  assert.match(serviceSource, /isMuseFatalOrGatewayError/);
  assert.match(serviceSource, /process\.env\.NODE_ENV === "production"\s*\?\s*1\s*:\s*2/);

  const workerSource = readFileSync(
    resolve(ROOT, "src/lib/video-engine/auto-pipeline-worker.ts"),
    "utf8",
  );
  assert.match(workerSource, /checkMuse2ApiHealth\(\)/);
  assert.match(workerSource, /isMuseFatalOrGatewayError/);
});
