import { NextResponse } from "next/server";
import { createAdminClient } from "@/src/lib/supabase/admin";
import { getAdminPortalAccess } from "@/src/lib/admin/admin-access";
import { getAdminSystemOverview } from "@/src/lib/admin/admin-service";
import { fixtureAdminOverview } from "@/src/lib/admin/admin-fixtures";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const isPreview = new URL(request.url).searchParams.get("preview") === "true";
    if (isPreview) {
      return NextResponse.json({
        success: true,
        preview: true,
        data: fixtureAdminOverview,
      });
    }

    const access = await getAdminPortalAccess();

    if (access.status !== "allowed") {
      if (process.env.NODE_ENV !== "production") {
        return NextResponse.json({
          success: true,
          preview: true,
          data: fixtureAdminOverview,
        });
      }

      return NextResponse.json(
        { success: false, error: "Yêu cầu quyền Super Admin." },
        { status: access.status === "unauthenticated" ? 401 : 403 },
      );
    }

    const supabase = createAdminClient();

    const overview = await getAdminSystemOverview(supabase);

    return NextResponse.json(
      { success: true, data: overview },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err: any) {
    console.error("GET /api/admin/overview catch:", err);
    return NextResponse.json(
      { success: false, error: "Lỗi hệ thống: " + (err?.message || err) },
      { status: 500 },
    );
  }
}
