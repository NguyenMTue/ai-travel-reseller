import { NextResponse } from "next/server";
import { createAdminClient } from "@/src/lib/supabase/admin";
import { getAdminPortalAccess } from "@/src/lib/admin/admin-access";
import {
  addAdminTikTokTestLink,
  deleteAdminTikTokTestLink,
  listAdminTikTokTestLinks,
} from "@/src/lib/tiktok/admin-test-links";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const isPreview = new URL(request.url).searchParams.get("preview") === "true";
    if (isPreview) {
      return NextResponse.json({
        success: true,
        preview: true,
        data: [],
        campaigns: [],
      });
    }

    const access = await getAdminPortalAccess();
    if (access.status !== "allowed") {
      return NextResponse.json(
        { success: false, error: "Yêu cầu quyền Super Admin." },
        { status: access.status === "unauthenticated" ? 401 : 403 },
      );
    }

    const supabase = createAdminClient();
    const [links, campaignsRes] = await Promise.all([
      listAdminTikTokTestLinks(supabase),
      supabase
        .from("campaigns")
        .select("id, name")
        .eq("status", "active")
        .order("name", { ascending: true }),
    ]);

    return NextResponse.json(
      {
        success: true,
        data: links,
        campaigns: campaignsRes.data || [],
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err: any) {
    console.error("GET /api/admin/tiktok-test-links error:", err);
    return NextResponse.json(
      { success: false, error: "Lỗi hệ thống: " + (err?.message || err) },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const access = await getAdminPortalAccess();
    if (access.status !== "allowed") {
      return NextResponse.json(
        { success: false, error: "Yêu cầu quyền Super Admin." },
        { status: access.status === "unauthenticated" ? 401 : 403 },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Dữ liệu yêu cầu không hợp lệ." },
        { status: 400 },
      );
    }

    const tiktokUrl =
      typeof body.tiktokUrl === "string"
        ? body.tiktokUrl
        : typeof body.tiktok_url === "string"
          ? body.tiktok_url
          : "";
    const label = typeof body.label === "string" ? body.label : null;
    const note = typeof body.note === "string" ? body.note : null;
    const campaignId =
      typeof body.campaignId === "string"
        ? body.campaignId
        : typeof body.campaign_id === "string"
          ? body.campaign_id
          : null;

    const supabase = createAdminClient();
    const result = await addAdminTikTokTestLink(supabase, {
      tiktokUrl,
      label,
      note,
      campaignId,
      adminId: access.admin.id,
      adminName: access.admin.name,
    });

    if (!result.success || !result.data) {
      return NextResponse.json(
        { success: false, error: result.error || "Không thể thêm link TikTok test." },
        { status: 400 },
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: result.data,
        message: "Đã thêm link TikTok test thành công!",
      },
      { status: 201 },
    );
  } catch (err: any) {
    console.error("POST /api/admin/tiktok-test-links error:", err);
    return NextResponse.json(
      { success: false, error: "Lỗi hệ thống: " + (err?.message || err) },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const access = await getAdminPortalAccess();
    if (access.status !== "allowed") {
      return NextResponse.json(
        { success: false, error: "Yêu cầu quyền Super Admin." },
        { status: access.status === "unauthenticated" ? 401 : 403 },
      );
    }

    const url = new URL(request.url);
    let id = url.searchParams.get("id") || "";
    if (!id) {
      const body = await request.json().catch(() => null);
      if (body && typeof body === "object" && typeof body.id === "string") {
        id = body.id;
      }
    }

    const supabase = createAdminClient();
    const result = await deleteAdminTikTokTestLink(supabase, id);

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || "Không thể xóa link TikTok test." },
        { status: 400 },
      );
    }

    return NextResponse.json({
      success: true,
      message: "Đã xóa link TikTok test.",
    });
  } catch (err: any) {
    console.error("DELETE /api/admin/tiktok-test-links error:", err);
    return NextResponse.json(
      { success: false, error: "Lỗi hệ thống: " + (err?.message || err) },
      { status: 500 },
    );
  }
}
