import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  ADMIN_TIKTOK_TEST_LINK_EVENT_TYPE,
  addAdminTikTokTestLink,
  deleteAdminTikTokTestLink,
  findMatchingAdminTikTokTestLink,
  listAdminTikTokTestLinks,
  normalizeTikTokTestUrl,
} from "../src/lib/tiktok/admin-test-links.ts";
import {
  generateContentFingerprintTag,
  verifyTikTokVideoContent,
} from "../src/lib/tiktok/tiktok-service.ts";

const CAMPAIGN_ID = "44444444-4444-4444-4444-555555555555";
const CONTENT_ID = "d4840e44-41e1-4b9a-9ae5-7c29b58e0a26";

function createMockSupabase() {
  const rows: any[] = [];
  let seq = 1;

  return {
    rows,
    from(table: string) {
      if (table === "campaigns") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () =>
                val === CAMPAIGN_ID
                  ? {
                      data: {
                        id: CAMPAIGN_ID,
                        name: "Chiến dịch Khám Phá Danh Thắng Ngũ Hành Sơn",
                      },
                      error: null,
                    }
                  : { data: null, error: null },
            }),
          }),
        };
      }

      if (table === "tracking_events") {
        return {
          select: () => ({
            eq: (col: string, val: string) => ({
              order: () => ({
                limit: async () => ({
                  data: rows.filter((r) => col === "event_type" && r.event_type === val),
                  error: null,
                }),
              }),
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const newRow = {
                  id: `aaaaaaaa-0000-4000-8000-00000000000${seq++}`,
                  campaign_id: payload.campaign_id ?? null,
                  event_type: payload.event_type ?? ADMIN_TIKTOK_TEST_LINK_EVENT_TYPE,
                  timestamp: new Date().toISOString(),
                  metadata: payload.metadata ?? {},
                };
                rows.unshift(newRow);
                return { data: newRow, error: null };
              },
            }),
          }),
          delete: () => ({
            eq: (col1: string, idVal: string) => ({
              eq: async (col2: string, typeVal: string) => {
                if (col1 === "id" && col2 === "event_type") {
                  const idx = rows.findIndex(
                    (r) => r.id === idVal && r.event_type === typeVal,
                  );
                  if (idx !== -1) rows.splice(idx, 1);
                }
                return { error: null };
              },
            }),
          }),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  };
}

test("normalizeTikTokTestUrl strips query strings, hashes, and trailing slashes", () => {
  assert.equal(
    normalizeTikTokTestUrl(
      "  https://www.TikTok.com/@User_Name/video/7400111222333444555/?is_from_webapp=1&sender_device=pc#section  ",
    ),
    "https://www.tiktok.com/@user_name/video/7400111222333444555",
  );
  assert.equal(
    normalizeTikTokTestUrl("https://vt.tiktok.com/ZS2x9qLmK/"),
    "https://vt.tiktok.com/zs2x9qlmk",
  );
});

test("Admin TikTok Test Links CRUD and matching by URL & resolved videoId", async () => {
  const db = createMockSupabase();

  const added = await addAdminTikTokTestLink(db, {
    tiktokUrl: "https://www.tiktok.com/@qa_tester/video/7411222333444555666?is_from_webapp=1",
    label: "Video QA Ngũ Hành Sơn",
    note: "Dùng test nhanh không cần đăng mới",
    campaignId: CAMPAIGN_ID,
    adminName: "Super Admin",
  });
  assert.equal(added.success, true);
  assert.equal(added.data?.videoId, "7411222333444555666");
  assert.equal(added.data?.campaignId, CAMPAIGN_ID);

  // Reject duplicate link in the same campaign scope
  const duplicate = await addAdminTikTokTestLink(db, {
    tiktokUrl: "https://www.tiktok.com/@qa_tester/video/7411222333444555666",
    campaignId: CAMPAIGN_ID,
  });
  assert.equal(duplicate.success, false);

  const listForCampaign = await listAdminTikTokTestLinks(db, { campaignId: CAMPAIGN_ID });
  assert.equal(listForCampaign.length, 1);

  const otherCampaign = "44444444-4444-4444-4444-444444444444";
  const listForOther = await listAdminTikTokTestLinks(db, { campaignId: otherCampaign });
  assert.equal(listForOther.length, 0);

  // Match by normalized URL (ignores tracking params)
  const matchedByUrl = await findMatchingAdminTikTokTestLink(
    db,
    "https://www.tiktok.com/@qa_tester/video/7411222333444555666?sender_device=mobile",
    { campaignId: CAMPAIGN_ID },
  );
  assert.ok(matchedByUrl);
  assert.equal(matchedByUrl.label, "Video QA Ngũ Hành Sơn");

  // Match by resolved numeric videoId when submitted via vt.tiktok.com short link
  const matchedByResolvedId = await findMatchingAdminTikTokTestLink(
    db,
    "https://vt.tiktok.com/ZS9ShortLink/",
    { campaignId: CAMPAIGN_ID, resolvedVideoId: "7411222333444555666" },
  );
  assert.ok(matchedByResolvedId);

  // Delete
  const deleted = await deleteAdminTikTokTestLink(db, added.data!.id);
  assert.equal(deleted.success, true);
  assert.equal((await listAdminTikTokTestLinks(db)).length, 0);
});

test("verifyTikTokVideoContent supports Admin test links (100%) and campaign-level fingerprint tags", () => {
  const adminVerified = verifyTikTokVideoContent({
    tiktokUrl: "https://www.tiktok.com/@random_gaming_clip/video/7100999888777666555?mismatch=1",
    scrapedTitle: "Play PUBG Highlight",
    contentId: CONTENT_ID,
    campaignId: CAMPAIGN_ID,
    isAdminTestLink: true,
    adminTestLinkLabel: "Link QA bất kỳ",
  });
  assert.equal(adminVerified.verified, true);
  assert.equal(adminVerified.matchScore, 100);
  assert.deepEqual(adminVerified.checks, {
    fingerprintMatched: true,
    semanticScriptMatched: true,
    durationAndFormatMatched: true,
    visualEndCardMatched: true,
  });

  const campaignTag = generateContentFingerprintTag(null, CAMPAIGN_ID);
  assert.equal(campaignTag, "#TL_444444");

  const matchedCampaignTag = verifyTikTokVideoContent({
    tiktokUrl: "https://www.tiktok.com/@gaming_user_daily/video/7499000111222333444",
    scrapedTitle: `Đi Ngũ Hành Sơn siêu đẹp ${campaignTag}`,
    contentId: CONTENT_ID,
    campaignId: CAMPAIGN_ID,
    additionalAcceptedTags: [campaignTag],
  });
  assert.equal(matchedCampaignTag.verified, true);
  assert.ok(matchedCampaignTag.matchScore >= 95);
  assert.equal(matchedCampaignTag.checks.fingerprintMatched, true);

  const matchedContentTag = verifyTikTokVideoContent({
    tiktokUrl: "https://www.tiktok.com/@travel_lover/video/7499000111222333445",
    scrapedTitle: "Kinh nghiệm Ngũ Hành Sơn #TL_D4840E",
    contentId: CONTENT_ID,
    campaignId: CAMPAIGN_ID,
    additionalAcceptedTags: [campaignTag],
  });
  assert.equal(matchedContentTag.verified, true);
  assert.equal(matchedContentTag.checks.fingerprintMatched, true);
});

test("Reseller TikTok form and Admin navbar contracts", () => {
  const formCode = readFileSync(
    resolve("src/components/reseller/tiktok-submission-form.tsx"),
    "utf-8",
  );
  assert.match(formCode, /UUID_PATTERN\.test/, "must validate UUID before using contentId for tag");
  assert.match(formCode, /\/api\/reseller\/tiktok-test-links/, "must fetch Admin test links");
  assert.match(formCode, /failedVerification\.checks\.fingerprintMatched/);
  assert.match(formCode, /handleCopyFingerprint/);

  const navbarCode = readFileSync(
    resolve("src/components/admin/admin-navbar.tsx"),
    "utf-8",
  );
  assert.match(navbarCode, /\/tiktok-test/, "Admin navbar must include Link TikTok Test route");
});
