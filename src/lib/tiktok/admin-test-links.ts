import {
  extractTikTokVideoId,
  isValidTikTokUrl,
} from "./tiktok-service.ts";

export const ADMIN_TIKTOK_TEST_LINK_EVENT_TYPE = "admin_tiktok_test_link";

const UUID_REGEX = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const NUMERIC_ID_REGEX = /^\d+$/;

export interface AdminTikTokTestLink {
  id: string;
  tiktokUrl: string;
  normalizedUrl: string;
  videoId: string;
  label: string;
  note: string | null;
  campaignId: string | null;
  campaignName: string | null;
  addedByName: string | null;
  createdAt: string;
}

/**
 * Normalizes a TikTok URL for reliable matching by stripping tracking query/hash
 * parameters and trailing slashes while preserving the host and video path.
 */
export function normalizeTikTokTestUrl(rawUrl: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    return `${parsed.protocol.toLowerCase()}//${host}${pathname}`;
  } catch {
    return trimmed.split(/[?#]/)[0].toLowerCase().replace(/\/+$/, "");
  }
}

function mapTrackingRowToTestLink(row: any): AdminTikTokTestLink | null {
  if (!row || typeof row !== "object" || !row.id) return null;
  const meta =
    row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const tiktokUrl =
    typeof meta.tiktok_url === "string" ? meta.tiktok_url.trim() : "";
  if (!tiktokUrl) return null;

  const normalizedUrl =
    typeof meta.normalized_url === "string" && meta.normalized_url.trim()
      ? meta.normalized_url.trim()
      : normalizeTikTokTestUrl(tiktokUrl);

  const videoId =
    typeof meta.video_id === "string" && meta.video_id.trim()
      ? meta.video_id.trim()
      : extractTikTokVideoId(tiktokUrl);

  const label =
    typeof meta.label === "string" && meta.label.trim()
      ? meta.label.trim()
      : `Video TikTok Test (${videoId})`;

  const note =
    typeof meta.note === "string" && meta.note.trim() ? meta.note.trim() : null;

  const campaignId =
    typeof row.campaign_id === "string" && UUID_REGEX.test(row.campaign_id)
      ? row.campaign_id
      : null;

  const campaignName =
    typeof meta.campaign_name === "string" && meta.campaign_name.trim()
      ? meta.campaign_name.trim()
      : null;

  const addedByName =
    typeof meta.added_by_admin_name === "string" &&
    meta.added_by_admin_name.trim()
      ? meta.added_by_admin_name.trim()
      : null;

  const createdAt =
    typeof row.timestamp === "string" && row.timestamp
      ? row.timestamp
      : new Date().toISOString();

  return {
    id: String(row.id),
    tiktokUrl,
    normalizedUrl,
    videoId,
    label,
    note,
    campaignId,
    campaignName,
    addedByName,
    createdAt,
  };
}

/**
 * Lists Admin-configured TikTok test links stored in tracking_events.
 */
export async function listAdminTikTokTestLinks(
  supabase: any,
  options?: { campaignId?: string | null },
): Promise<AdminTikTokTestLink[]> {
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("tracking_events")
    .select("id, campaign_id, timestamp, metadata")
    .eq("event_type", ADMIN_TIKTOK_TEST_LINK_EVENT_TYPE)
    .order("timestamp", { ascending: false })
    .limit(100);

  if (error || !Array.isArray(data)) {
    return [];
  }

  const mapped = data
    .map(mapTrackingRowToTestLink)
    .filter((item): item is AdminTikTokTestLink => item !== null);

  const filterCampaignId =
    typeof options?.campaignId === "string" && UUID_REGEX.test(options.campaignId)
      ? options.campaignId
      : null;

  if (!filterCampaignId) {
    return mapped;
  }

  return mapped.filter(
    (item) => !item.campaignId || item.campaignId === filterCampaignId,
  );
}

/**
 * Finds a matching Admin-configured TikTok test link by normalized URL or video ID.
 */
export async function findMatchingAdminTikTokTestLink(
  supabase: any,
  tiktokUrl: string,
  options?: { campaignId?: string | null; resolvedVideoId?: string | null },
): Promise<AdminTikTokTestLink | null> {
  if (!supabase || !tiktokUrl?.trim()) return null;

  const links = await listAdminTikTokTestLinks(supabase, {
    campaignId: options?.campaignId,
  });
  if (links.length === 0) return null;

  const normalizedTarget = normalizeTikTokTestUrl(tiktokUrl);
  const extractedVideoId = extractTikTokVideoId(tiktokUrl);
  const resolvedVideoId = options?.resolvedVideoId?.trim() || "";

  for (const item of links) {
    if (normalizedTarget && item.normalizedUrl === normalizedTarget) {
      return item;
    }
    if (
      resolvedVideoId &&
      NUMERIC_ID_REGEX.test(resolvedVideoId) &&
      item.videoId === resolvedVideoId
    ) {
      return item;
    }
    if (
      extractedVideoId &&
      NUMERIC_ID_REGEX.test(extractedVideoId) &&
      item.videoId === extractedVideoId
    ) {
      return item;
    }
  }

  return null;
}

/**
 * Saves an Admin-configured TikTok test link for Reseller/QA testing.
 */
export async function addAdminTikTokTestLink(
  supabase: any,
  input: {
    tiktokUrl: string;
    label?: string | null;
    note?: string | null;
    campaignId?: string | null;
    adminId?: string | null;
    adminName?: string | null;
  },
): Promise<{ success: boolean; data?: AdminTikTokTestLink; error?: string }> {
  const cleanUrl = (input.tiktokUrl || "").trim();
  if (!isValidTikTokUrl(cleanUrl)) {
    return {
      success: false,
      error:
        "Link TikTok không hợp lệ. Vui lòng nhập link dạng https://www.tiktok.com/@user/video/... hoặc https://vt.tiktok.com/...",
    };
  }

  const normalizedUrl = normalizeTikTokTestUrl(cleanUrl);
  const rawCampaignId =
    typeof input.campaignId === "string" ? input.campaignId.trim() : "";
  const validCampaignId =
    rawCampaignId && UUID_REGEX.test(rawCampaignId) ? rawCampaignId : null;

  if (rawCampaignId && !validCampaignId) {
    return {
      success: false,
      error: "Mã chiến dịch không hợp lệ.",
    };
  }

  let campaignName: string | null = null;
  if (validCampaignId) {
    const { data: campaignRow } = await supabase
      .from("campaigns")
      .select("id, name")
      .eq("id", validCampaignId)
      .maybeSingle();

    if (!campaignRow) {
      return {
        success: false,
        error: "Không tìm thấy chiến dịch được chọn.",
      };
    }
    campaignName = campaignRow.name || null;
  }

  const existingLinks = await listAdminTikTokTestLinks(supabase);
  const duplicate = existingLinks.find(
    (item) =>
      item.normalizedUrl === normalizedUrl &&
      (item.campaignId ?? null) === (validCampaignId ?? null),
  );
  if (duplicate) {
    return {
      success: false,
      error: "Link TikTok test này đã tồn tại trong danh sách.",
    };
  }

  const videoId = extractTikTokVideoId(cleanUrl);
  const label = input.label?.trim() || `Video TikTok Test (${videoId})`;
  const note = input.note?.trim() || null;

  const { data: inserted, error } = await supabase
    .from("tracking_events")
    .insert({
      event_type: ADMIN_TIKTOK_TEST_LINK_EVENT_TYPE,
      campaign_id: validCampaignId,
      metadata: {
        tiktok_url: cleanUrl,
        normalized_url: normalizedUrl,
        video_id: videoId,
        label,
        note,
        campaign_name: campaignName,
        added_by_admin_id: input.adminId || null,
        added_by_admin_name: input.adminName || "Super Admin",
      },
    })
    .select("id, campaign_id, timestamp, metadata")
    .single();

  if (error || !inserted) {
    return {
      success: false,
      error: `Không thể lưu link TikTok test: ${error?.message || "Lỗi database"}`,
    };
  }

  const mapped = mapTrackingRowToTestLink(inserted);
  if (!mapped) {
    return {
      success: false,
      error: "Dữ liệu trả về sau khi lưu không hợp lệ.",
    };
  }

  return { success: true, data: mapped };
}

/**
 * Deletes an Admin-configured TikTok test link from tracking_events.
 */
export async function deleteAdminTikTokTestLink(
  supabase: any,
  id: string,
): Promise<{ success: boolean; error?: string }> {
  const cleanId = (id || "").trim();
  if (!UUID_REGEX.test(cleanId)) {
    return { success: false, error: "ID link test không hợp lệ." };
  }

  const { error } = await supabase
    .from("tracking_events")
    .delete()
    .eq("id", cleanId)
    .eq("event_type", ADMIN_TIKTOK_TEST_LINK_EVENT_TYPE);

  if (error) {
    return {
      success: false,
      error: `Không thể xóa link TikTok test: ${error.message}`,
    };
  }

  return { success: true };
}
