import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "../../../../../src/lib/supabase/server.ts";
import { UUID_PATTERN } from "../../../../../src/lib/merchant/video-generate-schema.ts";
import {
  ALLOWED_VIDEO_EXTENSIONS,
  MAX_UPLOAD_VIDEO_BYTES,
  uploadMerchantOwnVideoAndGenerateCopy,
  type MerchantVideoUploadInput,
} from "../../../../../src/lib/merchant/video-upload-service.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

async function resolveMerchantId(request: Request): Promise<{
  merchantId: string | null;
  supabase: ReturnType<typeof createClient>;
}> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user?.id) {
      const { data: merchant } = await supabase
        .from("merchants")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();

      if (merchant?.id) {
        return { merchantId: merchant.id, supabase };
      }
      return { merchantId: user.id, supabase };
    }
  } catch {
    // Ignore cookie session read errors
  }

  if (process.env.NODE_ENV !== "production") {
    const headerId = request.headers.get("x-merchant-id")?.trim();
    if (headerId && UUID_PATTERN.test(headerId)) {
      return { merchantId: headerId, supabase };
    }

    const { searchParams } = new URL(request.url);
    const queryId = searchParams.get("merchant_id")?.trim();
    if (queryId && UUID_PATTERN.test(queryId)) {
      return { merchantId: queryId, supabase };
    }
  }

  return { merchantId: null, supabase };
}

function parseTipsInput(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item || "").trim()).filter(Boolean);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item || "").trim()).filter(Boolean);
        }
      } catch {
        // Fallback to plain text
      }
    }
    return trimmed
      .split(/\r?\n|;/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * GET /api/merchant/video/upload
 * Trả về danh sách video có sẵn trong thư mục `public/videos/` và `media_references` của Merchant
 * để Merchant có thể chọn nhanh khi dùng Option 2.
 */
export async function GET(request: Request) {
  try {
    const { merchantId, supabase } = await resolveMerchantId(request);

    const localVideos: Array<{
      id: string;
      title: string;
      video_url: string;
      source: "public_videos" | "media_library";
    }> = [];

    try {
      const publicVideosDir = path.join(process.cwd(), "public", "videos");
      const entries = await fs.readdir(publicVideosDir);
      for (const name of entries) {
        const ext = path.extname(name).toLowerCase();
        if ((ALLOWED_VIDEO_EXTENSIONS as readonly string[]).includes(ext)) {
          localVideos.push({
            id: `local:${name}`,
            title: name.replace(/[-_]+/g, " "),
            video_url: `/videos/${name}`,
            source: "public_videos",
          });
        }
      }
    } catch {
      // Thư mục public/videos chưa có file
    }

    if (merchantId) {
      try {
        const { data: mediaRows } = await supabase
          .from("media_references")
          .select("id, title, video_url, platform")
          .eq("merchant_id", merchantId)
          .order("created_at", { ascending: false })
          .limit(30);

        for (const row of mediaRows || []) {
          const url = String(row.video_url || "").trim();
          const isVideo =
            url.endsWith(".mp4") ||
            url.endsWith(".mov") ||
            url.endsWith(".webm") ||
            url.includes(".mp4?") ||
            url.includes("/videos/");
          if (isVideo && !localVideos.some((v) => v.video_url === url)) {
            localVideos.push({
              id: row.id,
              title: row.title || "Video thư viện",
              video_url: url,
              source: "media_library",
            });
          }
        }
      } catch {
        // Ignore media_references query error
      }
    }

    return NextResponse.json({
      success: true,
      data: localVideos,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Không thể tải danh sách video có sẵn: " +
          (err instanceof Error ? err.message : "Unknown error"),
      },
      { status: 500 },
    );
  }
}

/**
 * POST /api/merchant/video/upload
 * Hỗ trợ cả `multipart/form-data` (kèm file video `.mp4`, `.mov`, `.webm` tối đa 100MB)
 * và `application/json` (kèm `video_url` trực tiếp hoặc chọn từ thư viện).
 * Tự động sinh Hook (3s đầu), Caption mạng xã hội (kèm hashtag), Script/Lời thoại gợi ý,
 * và Official CTA (kèm `[LINK_MUA_VE]`) và lưu vào bảng `contents`.
 */
export async function POST(request: Request) {
  try {
    const { merchantId, supabase } = await resolveMerchantId(request);

    if (!merchantId) {
      return NextResponse.json(
        {
          success: false,
          error: "Yêu cầu xác thực tài khoản Merchant hợp lệ để tải video lên.",
        },
        { status: 401 },
      );
    }

    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    let uploadInput: MerchantVideoUploadInput;

    if (contentType.includes("multipart/form-data")) {
      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        return NextResponse.json(
          {
            success: false,
            error: "Không thể đọc dữ liệu biểu mẫu multipart/form-data.",
          },
          { status: 400 },
        );
      }

      const campaignId = String(
        formData.get("campaign_id") || formData.get("campaignId") || "",
      ).trim();
      const productId = String(
        formData.get("product_id") || formData.get("productId") || "",
      ).trim();
      const persona = String(formData.get("persona") || "local_guide").trim();
      const title = String(formData.get("title") || "").trim();
      const videoUrl = String(
        formData.get("video_url") || formData.get("videoUrl") || "",
      ).trim();
      const autoApproveRaw = String(
        formData.get("auto_approve") ?? formData.get("autoApprove") ?? "true",
      )
        .trim()
        .toLowerCase();
      const autoApprove =
        autoApproveRaw === "true" || autoApproveRaw === "1" || autoApproveRaw === "on";
      const registerRaw = String(
        formData.get("register_in_library") ??
          formData.get("registerInLibrary") ??
          "true",
      )
        .trim()
        .toLowerCase();
      const registerInLibrary = registerRaw !== "false" && registerRaw !== "0";
      const durationRaw = Number(
        formData.get("duration_sec") || formData.get("durationSec") || 30,
      );

      const tipsRaw =
        formData.get("authentic_tips") ||
        formData.get("authenticTips") ||
        formData.get("authentic_tip") ||
        formData.get("authenticTip") ||
        "";
      const authenticTips = parseTipsInput(tipsRaw);

      const fileEntry = formData.get("file") || formData.get("video");
      let videoBuffer: Buffer | null = null;
      let originalFilename: string | null = null;
      let mimeType: string | null = null;

      if (fileEntry && typeof fileEntry === "object" && "arrayBuffer" in fileEntry) {
        const fileObj = fileEntry as File;
        if (fileObj.size > MAX_UPLOAD_VIDEO_BYTES) {
          return NextResponse.json(
            {
              success: false,
              error: "Dung lượng tệp video vượt quá giới hạn tối đa 100MB.",
            },
            { status: 400 },
          );
        }
        if (fileObj.size > 0) {
          const ext = path.extname(fileObj.name || ".mp4").toLowerCase();
          if (
            ext &&
            !(ALLOWED_VIDEO_EXTENSIONS as readonly string[]).includes(ext)
          ) {
            return NextResponse.json(
              {
                success: false,
                error: "Định dạng tệp không hợp lệ. Chỉ chấp nhận .mp4, .mov, hoặc .webm.",
              },
              { status: 400 },
            );
          }
          videoBuffer = Buffer.from(await fileObj.arrayBuffer());
          originalFilename = fileObj.name || "merchant-video.mp4";
          mimeType = fileObj.type || "video/mp4";
        }
      }

      uploadInput = {
        campaignId,
        productId: productId || null,
        persona,
        authenticTips,
        autoApprove,
        registerInLibrary,
        title: title || null,
        videoUrl: videoUrl || null,
        videoBuffer,
        originalFilename,
        mimeType,
        durationSec: Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 30,
      };
    } else {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json(
          {
            success: false,
            error: "Dữ liệu gửi lên không đúng định dạng JSON hoặc multipart/form-data.",
          },
          { status: 400 },
        );
      }

      const campaignId = String(body.campaign_id || body.campaignId || "").trim();
      const productId = String(body.product_id || body.productId || "").trim();
      const persona = String(body.persona || "local_guide").trim();
      const title = String(body.title || "").trim();
      const videoUrl = String(body.video_url || body.videoUrl || "").trim();
      const autoApprove =
        body.auto_approve !== undefined
          ? Boolean(body.auto_approve)
          : body.autoApprove !== undefined
          ? Boolean(body.autoApprove)
          : true;
      const registerInLibrary =
        body.register_in_library !== undefined
          ? Boolean(body.register_in_library)
          : body.registerInLibrary !== undefined
          ? Boolean(body.registerInLibrary)
          : true;
      const durationRaw = Number(body.duration_sec || body.durationSec || 30);
      const authenticTips = parseTipsInput(
        body.authentic_tips ?? body.authenticTips ?? body.authentic_tip ?? body.authenticTip,
      );

      uploadInput = {
        campaignId,
        productId: productId || null,
        persona,
        authenticTips,
        autoApprove,
        registerInLibrary,
        title: title || null,
        videoUrl: videoUrl || null,
        durationSec: Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 30,
      };
    }

    if (!uploadInput.campaignId || !UUID_PATTERN.test(uploadInput.campaignId)) {
      return NextResponse.json(
        {
          success: false,
          error: "Tham số campaign_id là bắt buộc và phải đúng định dạng UUID.",
        },
        { status: 400 },
      );
    }

    const result = await uploadMerchantOwnVideoAndGenerateCopy(
      supabase,
      merchantId,
      uploadInput,
    );

    if (!result.success) {
      const status =
        result.errorType === "NOT_FOUND"
          ? 404
          : result.errorType === "FORBIDDEN"
          ? 403
          : result.errorType === "INVALID_INPUT"
          ? 400
          : 500;
      return NextResponse.json(
        {
          success: false,
          error: result.error,
        },
        { status },
      );
    }

    return NextResponse.json(
      {
        success: true,
        message:
          result.data.status === "approved"
            ? "Đã tải video doanh nghiệp, tự động sinh bộ Hook/Caption/Script/CTA và phê duyệt cho Reseller!"
            : "Đã tải video doanh nghiệp và tự động sinh bộ Hook/Caption/Script/CTA thành công!",
        data: result.data,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("API /api/merchant/video/upload Internal Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Lỗi hệ thống trong quá trình tải video và sinh kịch bản AI: " + message,
      },
      { status: 500 },
    );
  }
}
