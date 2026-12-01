import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/src/lib/supabase/server";
import { createAdminClient } from "@/src/lib/supabase/admin";
import {
  getCachedTikTokPostsResponse,
  getInMemoryTikTokPosts,
  invalidateTikTokPostsCache,
  isProductionMode,
  isProductionSimulatorBlocked,
  isValidTikTokUrl,
  registerResellerTikTokPost,
  setCachedTikTokPostsResponse,
  shouldRequireStrictResellerAuth,
  simulateTikTokPostActivity,
  verifyTikTokVideoContent,
} from "@/src/lib/tiktok/tiktok-service";

export const runtime = "nodejs";

const UUID_REGEX = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DEMO_RESELLER_ID = "22222222-2222-2222-2222-111111111111"; // Travel Vlogger Danang

async function resolveAuthenticatedResellerId(
  fallbackBodyOrQueryId?: string | null
): Promise<
  | { resellerId: string; unauthorized: false }
  | { resellerId: null; unauthorized: true }
> {
  let sessionUserId: string | null = null;
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user?.id) {
      sessionUserId = user.id;
    }
  } catch {
    // ignore cookie errors; enforced below on Production
  }

  if (shouldRequireStrictResellerAuth()) {
    if (!sessionUserId) {
      return { resellerId: null, unauthorized: true };
    }
    return { resellerId: sessionUserId, unauthorized: false };
  }

  if (
    typeof fallbackBodyOrQueryId === "string" &&
    UUID_REGEX.test(fallbackBodyOrQueryId.trim())
  ) {
    return { resellerId: fallbackBodyOrQueryId.trim(), unauthorized: false };
  }

  return {
    resellerId: sessionUserId || DEMO_RESELLER_ID,
    unauthorized: false,
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));

    const auth = await resolveAuthenticatedResellerId(
      body.resellerId || body.reseller_id
    );
    if (auth.unauthorized) {
      return NextResponse.json(
        {
          success: false,
          error: "Vui lòng đăng nhập tài khoản Reseller để nộp link TikTok.",
        },
        { status: 401 }
      );
    }

    const rawUrl = body.tiktokUrl || body.tiktok_url || body.url;

    if (!rawUrl || typeof rawUrl !== "string" || !isValidTikTokUrl(rawUrl)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Vui lòng cung cấp link video TikTok hợp lệ (dạng https://www.tiktok.com/@user/video/... hoặc https://vt.tiktok.com/...)",
        },
        { status: 400 }
      );
    }

    const resellerId = auth.resellerId;

    const rawCampaignId = body.campaignId || body.campaign_id;
    const campaignId =
      typeof rawCampaignId === "string" && UUID_REGEX.test(rawCampaignId.trim())
        ? rawCampaignId.trim()
        : null;

    const rawContentId = body.contentId || body.content_id;
    const contentId =
      typeof rawContentId === "string" && UUID_REGEX.test(rawContentId.trim())
        ? rawContentId.trim()
        : null;

    const result = await registerResellerTikTokPost({
      resellerId,
      campaignId,
      contentId,
      tiktokUrl: rawUrl,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.error,
          verification: result.verification,
        },
        { status: 422 }
      );
    }

    invalidateTikTokPostsCache(resellerId);

    return NextResponse.json(
      {
        success: true,
        post: result.post,
        engagementScore: result.engagementScore,
        verification: result.verification,
        message: result.message,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("[TIKTOK_POST_CREATE_ERROR]", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Không thể phân tích link TikTok lúc này",
      },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/reseller/tiktok-posts
 * Giả lập tăng tương tác Viral hoặc Khách Click & Đặt Vé từ Video TikTok (Dev Mode Simulator)
 */
export async function PATCH(request: Request) {
  try {
    if (isProductionSimulatorBlocked()) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Chức năng giả lập tương tác đã bị khóa trên môi trường Production.",
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));

    const auth = await resolveAuthenticatedResellerId(
      body.resellerId || body.reseller_id
    );
    if (auth.unauthorized) {
      return NextResponse.json(
        {
          success: false,
          error: "Vui lòng đăng nhập tài khoản Reseller.",
        },
        { status: 401 }
      );
    }

    const postId = typeof body.postId === "string" ? body.postId.trim() : "";
    const action =
      body.action === "link_clicks_and_orders"
        ? "link_clicks_and_orders"
        : "viral_engagement";

    if (!postId) {
      return NextResponse.json(
        { success: false, error: "Thiếu mã bài đăng TikTok (postId) cần mô phỏng." },
        { status: 400 }
      );
    }

    const resellerId = auth.resellerId;

    const rawCampaignId = body.campaignId || body.campaign_id;
    const campaignId =
      typeof rawCampaignId === "string" && UUID_REGEX.test(rawCampaignId.trim())
        ? rawCampaignId.trim()
        : null;

    const simResult = await simulateTikTokPostActivity({
      postId,
      resellerId,
      campaignId,
      action,
      viewsDelta: typeof body.viewsDelta === "number" ? body.viewsDelta : undefined,
      likesDelta: typeof body.likesDelta === "number" ? body.likesDelta : undefined,
      commentsDelta: typeof body.commentsDelta === "number" ? body.commentsDelta : undefined,
      sharesDelta: typeof body.sharesDelta === "number" ? body.sharesDelta : undefined,
      clicksDelta: typeof body.clicksDelta === "number" ? body.clicksDelta : undefined,
      ordersDelta: typeof body.ordersDelta === "number" ? body.ordersDelta : undefined,
    });

    if (!simResult.success) {
      return NextResponse.json(
        { success: false, error: simResult.error || "Không thể mô phỏng tương tác" },
        { status: 422 }
      );
    }

    invalidateTikTokPostsCache(resellerId);

    return NextResponse.json(
      {
        success: true,
        post: simResult.post,
        message: simResult.message,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[TIKTOK_POST_SIMULATE_ERROR]", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Lỗi mô phỏng tương tác video TikTok",
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const queryResellerId = searchParams.get("reseller_id");
    const queryCampaignId = searchParams.get("campaign_id");

    const auth = await resolveAuthenticatedResellerId(queryResellerId);
    if (auth.unauthorized) {
      return NextResponse.json(
        {
          success: false,
          error: "Vui lòng đăng nhập tài khoản Reseller để xem thống kê TikTok.",
        },
        { status: 401 }
      );
    }

    const resellerId = auth.resellerId;
    const validCampaignId =
      queryCampaignId && UUID_REGEX.test(queryCampaignId.trim())
        ? queryCampaignId.trim()
        : null;

    const cacheKey = `${resellerId}:${validCampaignId || "all"}`;
    const cached = getCachedTikTokPostsResponse(cacheKey);
    if (cached) {
      return NextResponse.json(cached, {
        headers: { "X-Cache": "HIT", "Cache-Control": "private, no-store" },
      });
    }

    const adminClient = createAdminClient();

    // Lấy thống kê Clicks & Orders thực tế 100% từ DB cho Reseller này (T1.2)
    let dbClicksTotal = 0;
    let dbOrdersTotal = 0;
    let dbCommissionTotal = 0;
    const clicksByCampaign = new Map<string, number>();
    const ordersByCampaign = new Map<string, number>();
    const commissionByCampaign = new Map<string, number>();

    try {
      let linksQuery = adminClient
        .from("affiliate_links")
        .select("campaign_id, clicks_count")
        .eq("reseller_id", resellerId);
      if (validCampaignId) {
        linksQuery = linksQuery.eq("campaign_id", validCampaignId);
      }
      const { data: linkRows } = await linksQuery;
      for (const r of linkRows || []) {
        const count = Number(r.clicks_count) || 0;
        dbClicksTotal += count;
        if (r.campaign_id) {
          clicksByCampaign.set(
            r.campaign_id,
            (clicksByCampaign.get(r.campaign_id) || 0) + count
          );
        }
      }

      let ordersQuery = adminClient
        .from("orders")
        .select("id, campaign_id, reseller_commission")
        .eq("reseller_id", resellerId)
        .in("status", ["confirmed", "paid"]);
      if (validCampaignId) {
        ordersQuery = ordersQuery.eq("campaign_id", validCampaignId);
      }
      const { data: orderRows } = await ordersQuery;
      for (const r of orderRows || []) {
        const comm = Number(r.reseller_commission) || 0;
        dbOrdersTotal += 1;
        dbCommissionTotal += comm;
        if (r.campaign_id) {
          ordersByCampaign.set(
            r.campaign_id,
            (ordersByCampaign.get(r.campaign_id) || 0) + 1
          );
          commissionByCampaign.set(
            r.campaign_id,
            (commissionByCampaign.get(r.campaign_id) || 0) + comm
          );
        }
      }
    } catch {
      // keep zero totals
    }

    let query = adminClient
      .from("reseller_tiktok_posts")
      .select("*")
      .eq("reseller_id", resellerId)
      .order("created_at", { ascending: false });

    if (validCampaignId) {
      query = query.eq("campaign_id", validCampaignId);
    }

    const { data: rows, error } = await query;

    if (error) {
      console.warn("[TIKTOK_POST_GET_WARN] DB query failed:", error.message);
      const fallbackPosts = isProductionMode()
        ? []
        : getInMemoryTikTokPosts(resellerId, validCampaignId);

      return NextResponse.json({
        success: true,
        reseller_id: resellerId,
        posts: fallbackPosts,
        summary: {
          total_posts: fallbackPosts.length,
          total_views: fallbackPosts.reduce(
            (s, p: any) => s + Number(p.views_count ?? p.viewsCount ?? 0),
            0
          ),
          total_likes: fallbackPosts.reduce(
            (s, p: any) => s + Number(p.likes_count ?? p.likesCount ?? 0),
            0
          ),
          total_comments: fallbackPosts.reduce(
            (s, p: any) => s + Number(p.comments_count ?? p.commentsCount ?? 0),
            0
          ),
          total_shares: fallbackPosts.reduce(
            (s, p: any) => s + Number(p.shares_count ?? p.sharesCount ?? 0),
            0
          ),
          total_engagement_score: fallbackPosts.reduce(
            (s, p: any) => s + Number(p.engagement_score ?? p.engagementScore ?? 0),
            0
          ),
          total_clicks: dbClicksTotal,
          total_orders: dbOrdersTotal,
          total_commission_earned: dbCommissionTotal,
        },
      });
    }

    const posts = (rows || []).map((p: any) => {
      const meta = p.metadata && typeof p.metadata === "object" ? p.metadata : {};
      const clicksCount = validCampaignId
        ? dbClicksTotal
        : p.campaign_id
          ? clicksByCampaign.get(p.campaign_id) ?? 0
          : 0;
      const ordersCount = validCampaignId
        ? dbOrdersTotal
        : p.campaign_id
          ? ordersByCampaign.get(p.campaign_id) ?? 0
          : 0;
      const commissionEarned = validCampaignId
        ? dbCommissionTotal
        : p.campaign_id
          ? commissionByCampaign.get(p.campaign_id) ?? 0
          : 0;

      const verification =
        meta.verification ||
        verifyTikTokVideoContent({
          tiktokUrl: p.tiktok_url || "",
          scrapedTitle: p.title || undefined,
          contentId: p.content_id,
          campaignId: p.campaign_id,
        });

      return {
        ...p,
        clicks_count: clicksCount,
        orders_count: ordersCount,
        commission_earned: commissionEarned,
        verification,
      };
    });

    const totalViews = posts.reduce((sum, p) => sum + (Number(p.views_count) || 0), 0);
    const totalLikes = posts.reduce((sum, p) => sum + (Number(p.likes_count) || 0), 0);
    const totalComments = posts.reduce((sum, p) => sum + (Number(p.comments_count) || 0), 0);
    const totalShares = posts.reduce((sum, p) => sum + (Number(p.shares_count) || 0), 0);
    const totalEngagement = posts.reduce(
      (sum, p) => sum + (Number(p.engagement_score) || 0),
      0
    );

    const responsePayload = {
      success: true,
      reseller_id: resellerId,
      posts,
      summary: {
        total_posts: posts.length,
        total_views: totalViews,
        total_likes: totalLikes,
        total_comments: totalComments,
        total_shares: totalShares,
        total_engagement_score: Number(totalEngagement.toFixed(2)),
        total_clicks: dbClicksTotal,
        total_orders: dbOrdersTotal,
        total_commission_earned: dbCommissionTotal,
      },
    };

    setCachedTikTokPostsResponse(cacheKey, responsePayload);

    return NextResponse.json(responsePayload, {
      headers: { "X-Cache": "MISS", "Cache-Control": "private, no-store" },
    });
  } catch (error: any) {
    console.error("[TIKTOK_POSTS_GET_ERROR]", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Lỗi truy vấn danh sách bài đăng TikTok" },
      { status: 500 }
    );
  }
}
