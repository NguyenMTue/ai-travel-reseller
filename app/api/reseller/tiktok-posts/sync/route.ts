import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/src/lib/supabase/server";
import {
  invalidateTikTokPostsCache,
  shouldRequireStrictResellerAuth,
  syncAllTikTokPostsBatch,
  syncResellerTikTokPostMetrics,
  validateCronSecret,
} from "@/src/lib/tiktok/tiktok-service";

export const runtime = "nodejs";

const UUID_REGEX = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DEMO_RESELLER_ID = "22222222-2222-2222-2222-111111111111";

async function resolveManualSyncResellerId(
  fallbackId?: string | null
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

  if (typeof fallbackId === "string" && UUID_REGEX.test(fallbackId.trim())) {
    return { resellerId: fallbackId.trim(), unauthorized: false };
  }

  return {
    resellerId: sessionUserId || DEMO_RESELLER_ID,
    unauthorized: false,
  };
}

/**
 * POST /api/reseller/tiktok-posts/sync
 * - Chế độ Cron / Batch: đồng bộ hàng loạt các bài đăng TikTok bằng `CRON_SECRET`
 * - Chế độ Thủ công: làm mới số liệu 1 bài đăng (`postId`) có cooldown 60s
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));

    const authHeader = request.headers.get("authorization") || "";
    const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : null;
    const providedCronSecret =
      request.headers.get("x-cron-secret")?.trim() ||
      bearerToken ||
      (typeof body.cronSecret === "string" ? body.cronSecret.trim() : null);

    const hasPostId =
      typeof body.postId === "string" && body.postId.trim().length > 0;
    const isCronIntent = Boolean(
      request.headers.get("x-cron-secret") ||
        request.headers.get("authorization") ||
        body.mode === "cron" ||
        !hasPostId
    );

    if (isCronIntent) {
      if (!validateCronSecret(providedCronSecret)) {
        return NextResponse.json(
          {
            success: false,
            error: "Unauthorized: Thiếu hoặc sai CRON_SECRET.",
          },
          { status: 401 }
        );
      }

      const batchResult = await syncAllTikTokPostsBatch({
        limit: typeof body.limit === "number" ? body.limit : 20,
        minAgeMs: typeof body.minAgeMs === "number" ? body.minAgeMs : 0,
        delayMs: typeof body.delayMs === "number" ? body.delayMs : 1100,
      });

      invalidateTikTokPostsCache();

      return NextResponse.json(
        {
          success: true,
          synced: batchResult.synced,
          failed: batchResult.failed,
          skipped: batchResult.skipped,
          total: batchResult.total,
        },
        { status: 200 }
      );
    }

    const auth = await resolveManualSyncResellerId(
      body.resellerId || body.reseller_id
    );
    if (auth.unauthorized) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Vui lòng đăng nhập tài khoản Reseller để làm mới số liệu TikTok.",
        },
        { status: 401 }
      );
    }

    const syncResult = await syncResellerTikTokPostMetrics({
      postId: body.postId.trim(),
      resellerId: auth.resellerId,
    });

    if (!syncResult.success) {
      return NextResponse.json(
        {
          success: false,
          error: syncResult.error,
          retryAfterSec: syncResult.retryAfterSec,
        },
        { status: syncResult.statusCode || 422 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        post: syncResult.post,
        metricsSource: syncResult.metricsSource,
        message: syncResult.message,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[TIKTOK_POST_SYNC_ERROR]", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Lỗi đồng bộ số liệu TikTok",
      },
      { status: 500 }
    );
  }
}
