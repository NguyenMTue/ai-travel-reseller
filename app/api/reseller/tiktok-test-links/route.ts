import { NextResponse } from "next/server";
import { createAdminClient } from "@/src/lib/supabase/admin";
import { listAdminTikTokTestLinks } from "@/src/lib/tiktok/admin-test-links";

export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawCampaignId = (
      searchParams.get("campaignId") ||
      searchParams.get("campaign_id") ||
      ""
    ).trim();
    const campaignId =
      rawCampaignId && UUID_REGEX.test(rawCampaignId) ? rawCampaignId : null;

    const adminClient = createAdminClient();
    const links = await listAdminTikTokTestLinks(adminClient, { campaignId });

    return NextResponse.json(
      { success: true, data: links },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json(
      { success: true, data: [] },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
