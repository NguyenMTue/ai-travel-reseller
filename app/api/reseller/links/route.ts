import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/src/lib/supabase/admin";
import { createClient } from "@/src/lib/supabase/server";
import { getPublicOrigin } from "@/src/lib/public-origin";

const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get("limit") || "20", 10)));
    const offset = (page - 1) * limit;

    // 1. Xác định reseller_id từ session cookie (ưu tiên bảo mật)
    let sessionUserId: string | null = null;
    let authClient: ReturnType<typeof createClient> | null = null;
    try {
      const cookieStore = await cookies();
      const supabaseAuth = createClient(cookieStore);
      authClient = supabaseAuth;
      const {
        data: { user },
      } = await supabaseAuth.auth.getUser();
      if (user?.id) {
        sessionUserId = user.id;
      }
    } catch {
      // Tiếp tục nếu không có cookie
    }

    const requestedResellerId =
      searchParams.get("reseller_id")?.trim() ||
      request.headers.get("x-reseller-id")?.trim() ||
      "";

    let resellerId = "";

    if (sessionUserId) {
      if (requestedResellerId && requestedResellerId !== sessionUserId) {
        return NextResponse.json(
          { success: false, error: "Forbidden: You cannot view links for other resellers" },
          { status: 403 },
        );
      }
      resellerId = sessionUserId;
    } else if (
      process.env.NODE_ENV !== "production" &&
      requestedResellerId &&
      UUID_PATTERN.test(requestedResellerId)
    ) {
      // CHỈ cho phép query param / header khi chạy test nội bộ ngoài production
      resellerId = requestedResellerId;
    } else {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized: Reseller session required",
        },
        { status: 401 },
      );
    }

    const hasServiceRoleKey = Boolean(
      process.env.SUPABASE_SECRET_KEY?.trim() ||
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    );

    const dbClient = (hasServiceRoleKey || !authClient)
      ? createAdminClient()
      : authClient;

    // 2. Truy vấn danh sách link tiếp thị của Reseller kèm thông tin chiến dịch & sản phẩm
    const { data: links, count, error } = await dbClient
      .from("affiliate_links")
      .select(
        `
        id,
        unique_code,
        short_url,
        destination_url,
        clicks_count,
        is_active,
        created_at,
        updated_at,
        campaign:campaigns (
          id,
          name,
          commission_rate,
          status
        ),
        product:products (
          id,
          name,
          category,
          original_price,
          sale_price,
          payment_url
        )
      `,
        { count: "exact" },
      )
      .eq("reseller_id", resellerId)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error("[API Reseller Links] Lỗi truy vấn database:", error);
      return NextResponse.json(
        { success: false, error: "Database error while fetching affiliate links" },
        { status: 500 },
      );
    }

    const totalCount = count ?? 0;
    const publicOrigin = getPublicOrigin(request);
    const normalizedLinks = (links || []).map((link) => ({
      ...link,
      short_url: link.unique_code
        ? `${publicOrigin}/r/${link.unique_code}`
        : link.short_url,
    }));

    return NextResponse.json({
      success: true,
      data: normalizedLinks,
      pagination: {
        page,
        limit,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
    });
  } catch (error) {
    console.error("[API Reseller Links] Exception:", error);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
