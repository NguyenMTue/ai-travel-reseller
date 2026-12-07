import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { isPreviewRoutesEnabled } from "../src/lib/preview-mode.ts";
import { resolvePreviewCampaignFixture } from "../src/lib/reseller/preview-campaign-fixture.ts";
import { parseCampaignDetail } from "../src/lib/reseller/content-kit.ts";
import type { CampaignFeedItem } from "../src/lib/reseller/campaign-feed.ts";

function collectPreviewFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectPreviewFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

test("BUG-04: isPreviewRoutesEnabled allows preview in production by default unless explicitly disabled", () => {
  assert.equal(isPreviewRoutesEnabled({ NODE_ENV: "production" }), true);
  assert.equal(isPreviewRoutesEnabled({ NODE_ENV: "development" }), true);
  assert.equal(
    isPreviewRoutesEnabled({ NODE_ENV: "production", ENABLE_PREVIEW_ROUTES: "true" }),
    true,
  );
  assert.equal(
    isPreviewRoutesEnabled({ NODE_ENV: "production", ENABLE_PREVIEW_ROUTES: "false" }),
    false,
  );
  assert.equal(
    isPreviewRoutesEnabled({ NODE_ENV: "production", ENABLE_PREVIEW_ROUTES: "0" }),
    false,
  );
  assert.equal(
    isPreviewRoutesEnabled({ NODE_ENV: "production", NEXT_PUBLIC_ENABLE_PREVIEW: "false" }),
    false,
  );
  assert.equal(
    isPreviewRoutesEnabled({
      NODE_ENV: "production",
      ENABLE_PREVIEW_ROUTES: "true",
      NEXT_PUBLIC_ENABLE_PREVIEW: "false",
    }),
    true,
  );
});

test("BUG-05: resolvePreviewCampaignFixture resolves fixture + seed 4444... IDs and rejects unknown IDs", () => {
  const feedFixtures: CampaignFeedItem[] = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      productId: "a1111111-1111-4111-8111-111111111111",
      name: "Hội An Foodie",
      location: "Hội An",
      category: "Ẩm thực",
      commissionRate: 8,
      approvedContentCount: null,
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      productId: null,
      name: "Chiến dịch chưa cập nhật",
      location: null,
      category: null,
      commissionRate: null,
      approvedContentCount: null,
    },
  ];

  const defaultDetail = parseCampaignDetail({
    id: "11111111-1111-4111-8111-111111111111",
    product_id: "a1111111-1111-4111-8111-111111111111",
    name: "Hội An Foodie",
    target_location: "Hội An",
    target_audience: "Dữ liệu kiểm thử",
    commission_rate: 8,
    start_date: null,
    end_date: null,
    products: {
      id: "a1111111-1111-4111-8111-111111111111",
      name: "Sản phẩm fixture Hội An",
      category: "Ẩm thực",
      description: "Mô tả kiểm thử cô lập.",
    },
  });

  const directMatch = resolvePreviewCampaignFixture(
    "11111111-1111-4111-8111-111111111111",
    feedFixtures,
    defaultDetail,
  );
  assert.ok(directMatch);
  assert.equal(directMatch.id, "11111111-1111-4111-8111-111111111111");

  const seedBana = resolvePreviewCampaignFixture(
    "44444444-4444-4444-4444-444444444444",
    feedFixtures,
    defaultDetail,
  );
  assert.ok(seedBana);
  assert.equal(seedBana.id, "44444444-4444-4444-4444-444444444444");
  assert.equal(seedBana.product_id, "33333333-3333-3333-3333-333333333333");
  assert.match(seedBana.name, /Bà Nà Hills/);

  const seedSongHan = resolvePreviewCampaignFixture(
    "44444444-4444-4444-4444-111111111111",
    feedFixtures,
    defaultDetail,
  );
  assert.ok(seedSongHan);
  assert.equal(seedSongHan.id, "44444444-4444-4444-4444-111111111111");

  const unknown = resolvePreviewCampaignFixture(
    "77777777-7777-4777-8777-777777777777",
    feedFixtures,
    defaultDetail,
  );
  assert.equal(unknown, null);
});

test("BUG-04, BUG-05, BUG-06: preview routes have no NODE_ENV!==development guards and /preview/admin/tiktok-test exists", () => {
  const previewFiles = collectPreviewFiles(resolve("app/preview"));
  assert.ok(previewFiles.length > 0);

  for (const file of previewFiles) {
    const code = readFileSync(file, "utf8");
    assert.doesNotMatch(
      code,
      /NODE_ENV\s*!==\s*["']development["']/,
      `${file} must use isPreviewRoutesEnabled() instead of hardcoded NODE_ENV !== "development"`,
    );
  }

  const tiktokPreviewPath = resolve("app/preview/admin/tiktok-test/page.tsx");
  assert.equal(existsSync(tiktokPreviewPath), true);
  const tiktokPreviewCode = readFileSync(tiktokPreviewPath, "utf8");
  assert.match(tiktokPreviewCode, /AdminTikTokTestLinksManager/);
  assert.match(tiktokPreviewCode, /preview=\{true\}/);
  assert.doesNotMatch(tiktokPreviewCode, /new Date\(|Date\.now\(/);

  const navbarCode = readFileSync(
    resolve("src/components/admin/admin-navbar.tsx"),
    "utf8",
  );
  assert.match(navbarCode, /preview \? "\/preview\/merchant" : "\/merchant"/);
  assert.match(navbarCode, /preview \? "\/preview\/reseller" : "\/reseller"/);
});
