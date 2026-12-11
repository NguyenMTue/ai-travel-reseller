import { createAdminClient } from "../supabase/admin.ts";
import {
  buildTelegramPostMessage,
  publishToTelegram,
  validatePublicMediaUrl,
  validateTelegramChannelId,
  type TelegramDeliveryType,
  type TelegramMediaMode,
} from "./publisher.ts";

export type TelegramScheduleStatus =
  | "scheduled"
  | "processing"
  | "sent"
  | "failed"
  | "cancelled";

export interface TelegramScheduledPostItem {
  id: string;
  resellerId: string;
  campaignId: string;
  campaignName: string | null;
  productId: string;
  contentId: string;
  contentHook: string | null;
  contentPersona: string | null;
  contentVideoUrl: string | null;
  targetChannelId: string | null;
  mediaMode: TelegramMediaMode;
  mediaUrl: string | null;
  customCaption: string | null;
  scheduledAt: string;
  status: TelegramScheduleStatus;
  deliveryType: TelegramDeliveryType | null;
  telegramMessageId: number | null;
  resolvedChannelId: string | null;
  retryCount: number;
  maxRetries: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CronProcessSummary {
  processed: number;
  sent: number;
  failed: number;
  requeued: number;
  items: Array<{
    id: string;
    status: "sent" | "failed" | "requeued";
    deliveryType?: TelegramDeliveryType | null;
    telegramMessageId?: number | null;
    channelId?: string | null;
    error?: string | null;
  }>;
  error?: string;
}

export type ResolvedTelegramContextResult =
  | {
      ok: true;
      content: {
        id: string;
        campaign_id: string;
        reseller_id: string | null;
        hook: string | null;
        caption: string | null;
        cta: string | null;
        video_url: string | null;
      };
      campaign: {
        id: string;
        name: string;
        product_id: string;
        merchant_id: string | null;
      };
      shortUrl: string;
      videoUrl: string | null;
      photoUrl: string | null;
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
    };

export type ServiceOutcome<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      statusCode: number;
      error: string;
      missingTable?: boolean;
    };

export type TelegramDbClient = object;
type DbRow = Record<string, unknown>;

interface DbErrorLike {
  code?: unknown;
  message?: unknown;
  details?: unknown;
}

interface DbQueryResult<T = DbRow> {
  data: T | null;
  error: DbErrorLike | null;
}

interface TableQueryBuilder extends PromiseLike<DbQueryResult<DbRow[]>> {
  select(columns: string): TableQueryBuilder;
  insert(values: DbRow | DbRow[]): TableQueryBuilder;
  update(values: DbRow): TableQueryBuilder;
  delete(): TableQueryBuilder;
  eq(col: string, val: unknown): TableQueryBuilder;
  in(col: string, vals: unknown[]): TableQueryBuilder;
  not(col: string, op: string, val: unknown): TableQueryBuilder;
  lte(col: string, val: unknown): TableQueryBuilder;
  order(col: string, opts: { ascending: boolean }): TableQueryBuilder;
  limit(count: number): TableQueryBuilder;
  maybeSingle(): Promise<DbQueryResult<DbRow>>;
  single(): Promise<DbQueryResult<DbRow>>;
}

function table(client: TelegramDbClient, name: string): TableQueryBuilder {
  return (client as { from: (t: string) => TableQueryBuilder }).from(name);
}

function getRpcCaller(
  client: TelegramDbClient
): ((fn: string, args?: DbRow) => Promise<DbQueryResult<DbRow[]>>) | null {
  const candidate = client as {
    rpc?: (fn: string, args?: DbRow) => Promise<DbQueryResult<DbRow[]>>;
  };
  return typeof candidate.rpc === "function" ? candidate.rpc.bind(candidate) : null;
}

function strOrNull(val: unknown): string | null {
  return typeof val === "string" ? val : null;
}

function strOrEmpty(val: unknown): string {
  return typeof val === "string" ? val : "";
}

const MISSING_SCHEDULE_TABLE_MESSAGE =
  "Bảng lịch đăng Telegram chưa được khởi tạo. Vui lòng chạy migration 20261211090000_telegram_scheduled_posts.sql.";

const SCHEDULE_SELECT_COLUMNS =
  "id, reseller_id, campaign_id, product_id, content_id, target_channel_id, media_mode, media_url, custom_caption, scheduled_at, status, delivery_type, telegram_message_id, resolved_channel_id, retry_count, max_retries, last_error, sent_at, created_at, updated_at, campaigns:campaign_id(name), contents:content_id(hook, persona, video_url)";

const MAX_SCHEDULE_HORIZON_MS = 90 * 24 * 60 * 60 * 1000;
const PAST_CLOCK_SKEW_MS = 120 * 1000;

export function isMissingScheduleTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof err.code === "string" ? err.code : "";
  if (code === "42P01" || code === "PGRST205") return true;
  const msg = `${typeof err.message === "string" ? err.message : ""} ${typeof err.details === "string" ? err.details : ""}`;
  return (
    msg.includes("telegram_scheduled_posts") &&
    (msg.includes("does not exist") ||
      msg.includes("Could not find the table") ||
      msg.includes("schema cache"))
  );
}

function pickJoinedSingle(value: unknown): DbRow | null {
  if (!value) return null;
  if (Array.isArray(value)) {
    return value[0] && typeof value[0] === "object"
      ? (value[0] as DbRow)
      : null;
  }
  return typeof value === "object" ? (value as DbRow) : null;
}

function mapScheduleRow(row: DbRow): TelegramScheduledPostItem {
  const campaignJoin = pickJoinedSingle(row.campaigns);
  const contentJoin = pickJoinedSingle(row.contents);
  return {
    id: String(row.id),
    resellerId: String(row.reseller_id),
    campaignId: String(row.campaign_id),
    campaignName: strOrNull(campaignJoin?.name),
    productId: String(row.product_id),
    contentId: String(row.content_id),
    contentHook: strOrNull(contentJoin?.hook),
    contentPersona: strOrNull(contentJoin?.persona),
    contentVideoUrl: strOrNull(contentJoin?.video_url),
    targetChannelId: strOrNull(row.target_channel_id),
    mediaMode: (strOrNull(row.media_mode) as TelegramMediaMode) || "auto",
    mediaUrl: strOrNull(row.media_url),
    customCaption: strOrNull(row.custom_caption),
    scheduledAt: String(row.scheduled_at),
    status: (strOrNull(row.status) as TelegramScheduleStatus) || "scheduled",
    deliveryType:
      (strOrNull(row.delivery_type) as TelegramDeliveryType | null) ?? null,
    telegramMessageId:
      typeof row.telegram_message_id === "number"
        ? row.telegram_message_id
        : null,
    resolvedChannelId: strOrNull(row.resolved_channel_id),
    retryCount: Number(row.retry_count) || 0,
    maxRetries: Number(row.max_retries) || 3,
    lastError: strOrNull(row.last_error),
    sentAt: strOrNull(row.sent_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function validateAndNormalizeScheduleDate(raw: string):
  | { ok: true; iso: string }
  | { ok: false; error: string } {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return { ok: false, error: "Vui lòng chọn thời gian đăng tự động." };
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) {
    return { ok: false, error: "Định dạng thời gian đăng không hợp lệ." };
  }
  const now = Date.now();
  if (timestamp < now - PAST_CLOCK_SKEW_MS) {
    return {
      ok: false,
      error: "Thời gian hẹn đăng không được nằm trong quá khứ.",
    };
  }
  if (timestamp > now + MAX_SCHEDULE_HORIZON_MS) {
    return {
      ok: false,
      error: "Chỉ có thể đặt lịch đăng tối đa 90 ngày tới.",
    };
  }
  return { ok: true, iso: new Date(timestamp).toISOString() };
}

/**
 * Verifies approved Content Kit item, active Campaign/Product ownership, active Affiliate Link,
 * and resolves safe public Video and Cover Photo URLs.
 */
export async function resolveResellerTelegramContext(
  client: TelegramDbClient,
  params: {
    resellerId: string;
    contentId: string;
    campaignId: string;
    productId: string;
    explicitMediaUrl?: string | null;
  }
): Promise<ResolvedTelegramContextResult> {
  const contentResult = await table(client, "contents")
    .select("id,campaign_id,reseller_id,status,hook,caption,cta,video_url")
    .eq("id", params.contentId)
    .eq("campaign_id", params.campaignId)
    .eq("status", "approved")
    .maybeSingle();

  if (contentResult.error) {
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể xác minh nội dung đã duyệt.",
    };
  }

  const content = contentResult.data;
  const contentResellerId = strOrNull(content?.reseller_id);
  if (
    !content ||
    (contentResellerId !== null && contentResellerId !== params.resellerId)
  ) {
    return {
      ok: false,
      statusCode: 404,
      error: "Không tìm thấy nội dung đã duyệt cho chiến dịch này.",
    };
  }

  const campaignResult = await table(client, "campaigns")
    .select("id,name,product_id,merchant_id,status")
    .eq("id", params.campaignId)
    .eq("status", "active")
    .maybeSingle();

  if (campaignResult.error) {
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể xác minh chiến dịch.",
    };
  }

  const campaign = campaignResult.data;
  if (!campaign || campaign.product_id !== params.productId) {
    return {
      ok: false,
      statusCode: 400,
      error: "Chiến dịch hoặc sản phẩm không hợp lệ.",
    };
  }

  const linkResult = await table(client, "affiliate_links")
    .select("unique_code,short_url")
    .eq("reseller_id", params.resellerId)
    .eq("campaign_id", params.campaignId)
    .eq("product_id", params.productId)
    .eq("is_active", true)
    .maybeSingle();

  if (linkResult.error) {
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể xác minh link tiếp thị.",
    };
  }

  const uniqueCode = strOrEmpty(linkResult.data?.unique_code).trim();
  if (!uniqueCode) {
    return {
      ok: false,
      statusCode: 400,
      error: "Hãy tạo link tiếp thị trước khi đăng.",
    };
  }

  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  let shortUrl = strOrEmpty(linkResult.data?.short_url).trim();
  if (!shortUrl || !/^https?:\/\//i.test(shortUrl)) {
    if (!appUrl) {
      return {
        ok: false,
        statusCode: 503,
        error: "Thiếu domain công khai để tạo link tiếp thị.",
      };
    }
    shortUrl = `${appUrl}/r/${uniqueCode}`;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(shortUrl);
  } catch {
    return {
      ok: false,
      statusCode: 503,
      error: "Link tiếp thị chưa hợp lệ.",
    };
  }

  if (
    !["http:", "https:"].includes(parsedUrl.protocol) ||
    parsedUrl.pathname !== `/r/${uniqueCode}` ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    return {
      ok: false,
      statusCode: 503,
      error: "Link tiếp thị chưa hợp lệ.",
    };
  }

  const rawVideoUrl = strOrNull(content.video_url);
  const videoUrl = validatePublicMediaUrl(rawVideoUrl);
  let photoUrl = validatePublicMediaUrl(params.explicitMediaUrl);
  const merchantId = strOrNull(campaign.merchant_id);

  if (!photoUrl && merchantId) {
    try {
      const mediaResult = await table(client, "media_references")
        .select("thumbnail_url")
        .eq("merchant_id", merchantId)
        .not("thumbnail_url", "is", null)
        .order("created_at", { ascending: false })
        .limit(5);

      if (!mediaResult.error && Array.isArray(mediaResult.data)) {
        for (const item of mediaResult.data) {
          const candidate = validatePublicMediaUrl(strOrNull(item?.thumbnail_url));
          if (candidate) {
            photoUrl = candidate;
            break;
          }
        }
      }

      if (!photoUrl) {
        const merchantResult = await table(client, "merchants")
          .select("logo_url,logo")
          .eq("id", merchantId)
          .maybeSingle();

        if (!merchantResult.error && merchantResult.data) {
          photoUrl =
            validatePublicMediaUrl(strOrNull(merchantResult.data.logo_url)) ||
            validatePublicMediaUrl(strOrNull(merchantResult.data.logo));
        }
      }
    } catch {
      // Auxiliary thumbnail lookup is best-effort
    }
  }

  return {
    ok: true,
    content: {
      id: strOrEmpty(content.id),
      campaign_id: strOrEmpty(content.campaign_id),
      reseller_id: contentResellerId,
      hook: strOrNull(content.hook),
      caption: strOrNull(content.caption),
      cta: strOrNull(content.cta),
      video_url: rawVideoUrl,
    },
    campaign: {
      id: strOrEmpty(campaign.id),
      name: strOrEmpty(campaign.name),
      product_id: strOrEmpty(campaign.product_id),
      merchant_id: merchantId,
    },
    shortUrl,
    videoUrl,
    photoUrl,
  };
}

export async function listResellerScheduledPosts(
  client: TelegramDbClient,
  resellerId: string,
  options?: {
    campaignId?: string;
    status?: TelegramScheduleStatus | "all";
    limit?: number;
  }
): Promise<ServiceOutcome<{ items: TelegramScheduledPostItem[] }>> {
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
  let query = table(client, "telegram_scheduled_posts")
    .select(SCHEDULE_SELECT_COLUMNS)
    .eq("reseller_id", resellerId)
    .order("scheduled_at", { ascending: false })
    .limit(limit);

  if (options?.campaignId) {
    query = query.eq("campaign_id", options.campaignId);
  }
  if (options?.status && options.status !== "all") {
    query = query.eq("status", options.status);
  }

  const result = await query;
  if (result.error) {
    if (isMissingScheduleTableError(result.error)) {
      return {
        ok: false,
        statusCode: 503,
        missingTable: true,
        error: MISSING_SCHEDULE_TABLE_MESSAGE,
      };
    }
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể tải danh sách lịch đăng Telegram.",
    };
  }

  const items = Array.isArray(result.data)
    ? result.data.map((row) => mapScheduleRow(row))
    : [];

  return { ok: true, items };
}

export async function createScheduledTelegramPost(
  client: TelegramDbClient,
  resellerId: string,
  input: {
    contentId: string;
    campaignId: string;
    productId: string;
    scheduledAt: string;
    targetChannelId?: string | null;
    mediaMode?: TelegramMediaMode;
    mediaUrl?: string | null;
    customCaption?: string | null;
  }
): Promise<
  ServiceOutcome<{ item: TelegramScheduledPostItem; warning?: string }>
> {
  const channelValidation = validateTelegramChannelId(input.targetChannelId);
  if (!channelValidation.valid) {
    return { ok: false, statusCode: 400, error: channelValidation.error };
  }

  const defaultChannel = process.env.TELEGRAM_CHANNEL_ID?.trim() || "";
  if (!channelValidation.value && !defaultChannel) {
    return {
      ok: false,
      statusCode: 400,
      error:
        "Chưa có kênh Telegram đích. Hãy nhập @ten_kenh / Chat ID hoặc cấu hình TELEGRAM_CHANNEL_ID.",
    };
  }

  const trimmedMediaUrl = input.mediaUrl?.trim() || "";
  const validExplicitMediaUrl = validatePublicMediaUrl(trimmedMediaUrl);
  if (trimmedMediaUrl && !validExplicitMediaUrl) {
    return {
      ok: false,
      statusCode: 400,
      error: "URL ảnh bìa không hợp lệ. Chỉ hỗ trợ đường dẫn HTTPS công khai.",
    };
  }

  const dateValidation = validateAndNormalizeScheduleDate(input.scheduledAt);
  if (!dateValidation.ok) {
    return { ok: false, statusCode: 400, error: dateValidation.error };
  }

  const ctx = await resolveResellerTelegramContext(client, {
    resellerId,
    contentId: input.contentId,
    campaignId: input.campaignId,
    productId: input.productId,
    explicitMediaUrl: validExplicitMediaUrl,
  });
  if (!ctx.ok) {
    return ctx;
  }

  const msg = buildTelegramPostMessage({
    caption: ctx.content.caption,
    cta: ctx.content.cta,
    shortUrl: ctx.shortUrl,
    customCaption: input.customCaption,
  });
  if (!msg.ok) {
    return { ok: false, statusCode: 400, error: msg.error };
  }

  const insertResult = await table(client, "telegram_scheduled_posts")
    .insert({
      reseller_id: resellerId,
      campaign_id: input.campaignId,
      product_id: input.productId,
      content_id: input.contentId,
      target_channel_id: channelValidation.value,
      media_mode: input.mediaMode ?? "auto",
      media_url: validExplicitMediaUrl,
      custom_caption: input.customCaption?.trim() || null,
      scheduled_at: dateValidation.iso,
      status: "scheduled",
    })
    .select(SCHEDULE_SELECT_COLUMNS)
    .single();

  if (insertResult.error || !insertResult.data) {
    if (isMissingScheduleTableError(insertResult.error)) {
      return {
        ok: false,
        statusCode: 503,
        missingTable: true,
        error: MISSING_SCHEDULE_TABLE_MESSAGE,
      };
    }
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể lưu lịch đăng Telegram. Vui lòng thử lại.",
    };
  }

  const warning = !process.env.TELEGRAM_BOT_TOKEN?.trim()
    ? "Đã lưu lịch đăng, lưu ý hệ thống chưa cấu hình TELEGRAM_BOT_TOKEN."
    : undefined;

  return {
    ok: true,
    item: mapScheduleRow(insertResult.data),
    warning,
  };
}

export async function sendScheduledPostNow(
  client: TelegramDbClient,
  resellerId: string,
  scheduleId: string,
  fetchImpl: typeof fetch = fetch
): Promise<
  ServiceOutcome<{
    item: TelegramScheduledPostItem;
    deliveryType: TelegramDeliveryType;
    telegramMessageId: number | null;
    channelId: string;
    fallbackUsed: boolean;
  }>
> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return {
      ok: false,
      statusCode: 503,
      error: "Chức năng đăng Telegram chưa được cấu hình.",
    };
  }

  const loadResult = await table(client, "telegram_scheduled_posts")
    .select(SCHEDULE_SELECT_COLUMNS)
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId)
    .maybeSingle();

  if (loadResult.error) {
    if (isMissingScheduleTableError(loadResult.error)) {
      return {
        ok: false,
        statusCode: 503,
        missingTable: true,
        error: MISSING_SCHEDULE_TABLE_MESSAGE,
      };
    }
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể tải thông tin lịch đăng Telegram.",
    };
  }

  const row = loadResult.data;
  if (!row) {
    return {
      ok: false,
      statusCode: 404,
      error: "Không tìm thấy lịch đăng Telegram.",
    };
  }

  if (row.status === "sent") {
    return {
      ok: false,
      statusCode: 409,
      error: "Bài đăng này đã được gửi thành công trước đó.",
    };
  }
  if (row.status === "processing") {
    return {
      ok: false,
      statusCode: 409,
      error: "Bài đăng đang được hệ thống xử lý.",
    };
  }

  const channelId =
    strOrEmpty(row.target_channel_id).trim() ||
    process.env.TELEGRAM_CHANNEL_ID?.trim() ||
    "";
  if (!channelId) {
    return {
      ok: false,
      statusCode: 400,
      error: "Thiếu kênh Telegram đích để gửi bài.",
    };
  }

  const lockResult = await table(client, "telegram_scheduled_posts")
    .update({ status: "processing" })
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId)
    .in("status", ["scheduled", "failed", "cancelled"])
    .select("id")
    .maybeSingle();

  if (lockResult.error || !lockResult.data) {
    return {
      ok: false,
      statusCode: 409,
      error: "Không thể khóa lịch đăng để gửi ngay. Vui lòng tải lại.",
    };
  }

  const retryCount = Number(row.retry_count) || 0;
  const ctx = await resolveResellerTelegramContext(client, {
    resellerId,
    contentId: strOrEmpty(row.content_id),
    campaignId: strOrEmpty(row.campaign_id),
    productId: strOrEmpty(row.product_id),
    explicitMediaUrl: strOrNull(row.media_url),
  });

  if (!ctx.ok) {
    await table(client, "telegram_scheduled_posts")
      .update({
        status: "failed",
        last_error: ctx.error,
        retry_count: retryCount + 1,
      })
      .eq("id", scheduleId)
      .eq("reseller_id", resellerId);
    return ctx;
  }

  const msg = buildTelegramPostMessage({
    caption: ctx.content.caption,
    cta: ctx.content.cta,
    shortUrl: ctx.shortUrl,
    customCaption: strOrNull(row.custom_caption),
  });

  if (!msg.ok) {
    await table(client, "telegram_scheduled_posts")
      .update({
        status: "failed",
        last_error: msg.error,
        retry_count: retryCount + 1,
      })
      .eq("id", scheduleId)
      .eq("reseller_id", resellerId);
    return { ok: false, statusCode: 400, error: msg.error };
  }

  const pub = await publishToTelegram(
    {
      token,
      channelId,
      text: msg.text,
      mediaCaption: msg.mediaCaption,
      mediaMode: (strOrNull(row.media_mode) as TelegramMediaMode) || "auto",
      videoUrl: ctx.videoUrl,
      photoUrl: ctx.photoUrl,
    },
    fetchImpl
  );

  if (!pub.ok) {
    await table(client, "telegram_scheduled_posts")
      .update({
        status: "failed",
        last_error: pub.error,
        retry_count: retryCount + 1,
      })
      .eq("id", scheduleId)
      .eq("reseller_id", resellerId);
    return {
      ok: false,
      statusCode: pub.statusCode ?? 502,
      error: pub.error,
    };
  }

  const sentAtIso = new Date().toISOString();
  const updatedResult = await table(client, "telegram_scheduled_posts")
    .update({
      status: "sent",
      delivery_type: pub.deliveryType,
      telegram_message_id: pub.telegramMessageId,
      resolved_channel_id: pub.channelId,
      sent_at: sentAtIso,
      last_error: null,
    })
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId)
    .select(SCHEDULE_SELECT_COLUMNS)
    .single();

  if (updatedResult.error || !updatedResult.data) {
    return {
      ok: true,
      item: mapScheduleRow({
        ...row,
        status: "sent",
        delivery_type: pub.deliveryType,
        telegram_message_id: pub.telegramMessageId,
        resolved_channel_id: pub.channelId,
        sent_at: sentAtIso,
        last_error: null,
      }),
      deliveryType: pub.deliveryType,
      telegramMessageId: pub.telegramMessageId,
      channelId: pub.channelId,
      fallbackUsed: pub.fallbackUsed,
    };
  }

  return {
    ok: true,
    item: mapScheduleRow(updatedResult.data),
    deliveryType: pub.deliveryType,
    telegramMessageId: pub.telegramMessageId,
    channelId: pub.channelId,
    fallbackUsed: pub.fallbackUsed,
  };
}

export async function cancelScheduledPost(
  client: TelegramDbClient,
  resellerId: string,
  scheduleId: string
): Promise<ServiceOutcome<{ item: TelegramScheduledPostItem }>> {
  const existing = await table(client, "telegram_scheduled_posts")
    .select("id,status")
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId)
    .maybeSingle();

  if (existing.error) {
    if (isMissingScheduleTableError(existing.error)) {
      return {
        ok: false,
        statusCode: 503,
        missingTable: true,
        error: MISSING_SCHEDULE_TABLE_MESSAGE,
      };
    }
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể cập nhật lịch đăng Telegram.",
    };
  }

  if (!existing.data) {
    return {
      ok: false,
      statusCode: 404,
      error: "Không tìm thấy lịch đăng Telegram.",
    };
  }

  if (existing.data.status !== "scheduled") {
    return {
      ok: false,
      statusCode: 409,
      error: "Chỉ có thể hủy lịch đang ở trạng thái chờ đăng.",
    };
  }

  const updated = await table(client, "telegram_scheduled_posts")
    .update({ status: "cancelled" })
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId)
    .select(SCHEDULE_SELECT_COLUMNS)
    .single();

  if (updated.error || !updated.data) {
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể hủy lịch đăng Telegram.",
    };
  }

  return { ok: true, item: mapScheduleRow(updated.data) };
}

export async function reschedulePost(
  client: TelegramDbClient,
  resellerId: string,
  scheduleId: string,
  patch: {
    scheduledAt?: string;
    targetChannelId?: string | null;
    mediaMode?: TelegramMediaMode;
    mediaUrl?: string | null;
    customCaption?: string | null;
  }
): Promise<ServiceOutcome<{ item: TelegramScheduledPostItem }>> {
  const existing = await table(client, "telegram_scheduled_posts")
    .select("*")
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId)
    .maybeSingle();

  if (existing.error) {
    if (isMissingScheduleTableError(existing.error)) {
      return {
        ok: false,
        statusCode: 503,
        missingTable: true,
        error: MISSING_SCHEDULE_TABLE_MESSAGE,
      };
    }
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể tải lịch đăng Telegram.",
    };
  }

  const row = existing.data;
  if (!row) {
    return {
      ok: false,
      statusCode: 404,
      error: "Không tìm thấy lịch đăng Telegram.",
    };
  }

  if (row.status === "sent" || row.status === "processing") {
    return {
      ok: false,
      statusCode: 409,
      error: "Không thể chỉnh sửa bài đang xử lý hoặc đã đăng.",
    };
  }

  const updates: DbRow = {
    status: "scheduled",
    last_error: null,
  };

  if (patch.scheduledAt !== undefined) {
    const dateValidation = validateAndNormalizeScheduleDate(patch.scheduledAt);
    if (!dateValidation.ok) {
      return { ok: false, statusCode: 400, error: dateValidation.error };
    }
    updates.scheduled_at = dateValidation.iso;
  }

  if (patch.targetChannelId !== undefined) {
    const channelValidation = validateTelegramChannelId(patch.targetChannelId);
    if (!channelValidation.valid) {
      return { ok: false, statusCode: 400, error: channelValidation.error };
    }
    const defaultChannel = process.env.TELEGRAM_CHANNEL_ID?.trim() || "";
    if (!channelValidation.value && !defaultChannel) {
      return {
        ok: false,
        statusCode: 400,
        error: "Thiếu kênh Telegram đích.",
      };
    }
    updates.target_channel_id = channelValidation.value;
  }

  if (patch.mediaMode !== undefined) {
    updates.media_mode = patch.mediaMode;
  }

  if (patch.mediaUrl !== undefined) {
    const trimmed = patch.mediaUrl?.trim() || "";
    const valid = validatePublicMediaUrl(trimmed);
    if (trimmed && !valid) {
      return {
        ok: false,
        statusCode: 400,
        error: "URL ảnh bìa không hợp lệ. Chỉ hỗ trợ đường dẫn HTTPS công khai.",
      };
    }
    updates.media_url = valid;
  }

  if (patch.customCaption !== undefined) {
    updates.custom_caption = patch.customCaption?.trim() || null;
  }

  const updated = await table(client, "telegram_scheduled_posts")
    .update(updates)
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId)
    .select(SCHEDULE_SELECT_COLUMNS)
    .single();

  if (updated.error || !updated.data) {
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể cập nhật lịch đăng Telegram.",
    };
  }

  return { ok: true, item: mapScheduleRow(updated.data) };
}

export async function deleteScheduledPost(
  client: TelegramDbClient,
  resellerId: string,
  scheduleId: string
): Promise<ServiceOutcome<{ deletedId: string }>> {
  const existing = await table(client, "telegram_scheduled_posts")
    .select("id,status")
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId)
    .maybeSingle();

  if (existing.error) {
    if (isMissingScheduleTableError(existing.error)) {
      return {
        ok: false,
        statusCode: 503,
        missingTable: true,
        error: MISSING_SCHEDULE_TABLE_MESSAGE,
      };
    }
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể xóa lịch đăng Telegram.",
    };
  }

  if (!existing.data) {
    return {
      ok: false,
      statusCode: 404,
      error: "Không tìm thấy lịch đăng Telegram.",
    };
  }

  if (existing.data.status === "processing") {
    return {
      ok: false,
      statusCode: 409,
      error: "Không thể xóa bài đang được gửi.",
    };
  }

  const del = await table(client, "telegram_scheduled_posts")
    .delete()
    .eq("id", scheduleId)
    .eq("reseller_id", resellerId);

  if (del.error) {
    return {
      ok: false,
      statusCode: 503,
      error: "Không thể xóa lịch đăng Telegram.",
    };
  }

  return { ok: true, deletedId: scheduleId };
}

/**
 * Best-effort audit record when a reseller triggers an immediate Telegram post.
 * Silently skips if the migration has not been applied yet.
 */
export async function recordImmediateTelegramPost(
  client: TelegramDbClient,
  data: {
    resellerId: string;
    campaignId: string;
    productId: string;
    contentId: string;
    targetChannelId: string | null;
    resolvedChannelId: string;
    mediaMode: TelegramMediaMode;
    mediaUrl: string | null;
    customCaption: string | null;
    deliveryType: TelegramDeliveryType;
    telegramMessageId: number | null;
  }
): Promise<void> {
  try {
    const now = new Date().toISOString();
    const res = await table(client, "telegram_scheduled_posts").insert({
      reseller_id: data.resellerId,
      campaign_id: data.campaignId,
      product_id: data.productId,
      content_id: data.contentId,
      target_channel_id: data.targetChannelId,
      resolved_channel_id: data.resolvedChannelId,
      media_mode: data.mediaMode,
      media_url: data.mediaUrl,
      custom_caption: data.customCaption,
      scheduled_at: now,
      sent_at: now,
      status: "sent",
      delivery_type: data.deliveryType,
      telegram_message_id: data.telegramMessageId,
    });
    if (res.error && !isMissingScheduleTableError(res.error)) {
      console.warn(
        "[TELEGRAM_HISTORY_RECORD_WARN]",
        res.error.message || res.error
      );
    }
  } catch {
    // Best-effort only
  }
}

async function claimDueRowsFallback(
  dbClient: TelegramDbClient,
  limit: number,
  resellerId?: string
): Promise<{ rows: DbRow[]; error?: string }> {
  const nowIso = new Date().toISOString();
  let selectQuery = table(dbClient, "telegram_scheduled_posts")
    .select("*")
    .eq("status", "scheduled")
    .lte("scheduled_at", nowIso);

  if (resellerId) {
    selectQuery = selectQuery.eq("reseller_id", resellerId);
  }

  const selectRes = await selectQuery
    .order("scheduled_at", { ascending: true })
    .limit(limit);

  if (selectRes.error) {
    if (isMissingScheduleTableError(selectRes.error)) {
      return { rows: [], error: MISSING_SCHEDULE_TABLE_MESSAGE };
    }
    return {
      rows: [],
      error:
        strOrNull(selectRes.error.message) || "Không thể đọc hàng đợi Telegram.",
    };
  }

  const candidates = Array.isArray(selectRes.data) ? selectRes.data : [];
  const claimed: DbRow[] = [];

  for (const row of candidates) {
    let claimQuery = table(dbClient, "telegram_scheduled_posts")
      .update({ status: "processing", updated_at: nowIso })
      .eq("id", row.id)
      .eq("status", "scheduled");

    if (resellerId) {
      claimQuery = claimQuery.eq("reseller_id", resellerId);
    }

    const claimRes = await claimQuery.select("*").maybeSingle();

    if (!claimRes.error && claimRes.data) {
      claimed.push(claimRes.data);
    }
  }

  return { rows: claimed };
}

type ClaimedExecutionResult = {
  id: string;
  status: "sent" | "failed" | "requeued";
  deliveryType?: TelegramDeliveryType | null;
  telegramMessageId?: number | null;
  channelId?: string | null;
  error?: string | null;
};

async function executeClaimedTelegramPost(
  dbClient: TelegramDbClient,
  row: DbRow,
  token: string,
  fetchImpl: typeof fetch
): Promise<ClaimedExecutionResult> {
  const rowId = String(row.id);
  const nextRetry = (Number(row.retry_count) || 0) + 1;
  const maxRetries = Number(row.max_retries) || 3;

  const channelId =
    strOrEmpty(row.target_channel_id).trim() ||
    process.env.TELEGRAM_CHANNEL_ID?.trim() ||
    "";

  if (!channelId) {
    const error = "Thiếu kênh Telegram đích.";
    await table(dbClient, "telegram_scheduled_posts")
      .update({ status: "failed", retry_count: nextRetry, last_error: error })
      .eq("id", rowId);
    return { id: rowId, status: "failed", error };
  }

  const ctx = await resolveResellerTelegramContext(dbClient, {
    resellerId: String(row.reseller_id),
    contentId: String(row.content_id),
    campaignId: String(row.campaign_id),
    productId: String(row.product_id),
    explicitMediaUrl: strOrNull(row.media_url),
  });

  if (!ctx.ok) {
    await table(dbClient, "telegram_scheduled_posts")
      .update({
        status: "failed",
        retry_count: nextRetry,
        last_error: ctx.error,
      })
      .eq("id", rowId);
    return { id: rowId, status: "failed", error: ctx.error };
  }

  const msg = buildTelegramPostMessage({
    caption: ctx.content.caption,
    cta: ctx.content.cta,
    shortUrl: ctx.shortUrl,
    customCaption: strOrNull(row.custom_caption),
  });

  if (!msg.ok) {
    await table(dbClient, "telegram_scheduled_posts")
      .update({
        status: "failed",
        retry_count: nextRetry,
        last_error: msg.error,
      })
      .eq("id", rowId);
    return { id: rowId, status: "failed", error: msg.error };
  }

  const pub = await publishToTelegram(
    {
      token,
      channelId,
      text: msg.text,
      mediaCaption: msg.mediaCaption,
      mediaMode: (strOrNull(row.media_mode) as TelegramMediaMode) || "auto",
      videoUrl: ctx.videoUrl,
      photoUrl: ctx.photoUrl,
    },
    fetchImpl
  );

  if (pub.ok) {
    await table(dbClient, "telegram_scheduled_posts")
      .update({
        status: "sent",
        delivery_type: pub.deliveryType,
        telegram_message_id: pub.telegramMessageId,
        resolved_channel_id: pub.channelId,
        sent_at: new Date().toISOString(),
        last_error: null,
      })
      .eq("id", rowId);
    return {
      id: rowId,
      status: "sent",
      deliveryType: pub.deliveryType,
      telegramMessageId: pub.telegramMessageId,
      channelId: pub.channelId,
    };
  }

  if (pub.transient && nextRetry < maxRetries) {
    const nextScheduledAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    await table(dbClient, "telegram_scheduled_posts")
      .update({
        status: "scheduled",
        retry_count: nextRetry,
        scheduled_at: nextScheduledAt,
        last_error: pub.error,
      })
      .eq("id", rowId);
    return { id: rowId, status: "requeued", error: pub.error };
  }

  await table(dbClient, "telegram_scheduled_posts")
    .update({
      status: "failed",
      retry_count: nextRetry,
      last_error: pub.error,
    })
    .eq("id", rowId);
  return { id: rowId, status: "failed", error: pub.error };
}

function summarizeExecutionResults(
  results: ClaimedExecutionResult[]
): CronProcessSummary {
  const summary: CronProcessSummary = {
    processed: results.length,
    sent: 0,
    failed: 0,
    requeued: 0,
    items: results,
  };
  for (const item of results) {
    if (item.status === "sent") summary.sent += 1;
    else if (item.status === "requeued") summary.requeued += 1;
    else summary.failed += 1;
  }
  return summary;
}

/**
 * Claims and processes due scheduled Telegram posts for a specific authenticated reseller
 * (safe against concurrent cron/background workers via optimistic lock on status='scheduled').
 */
export async function processDueTelegramPostsForReseller(
  client: TelegramDbClient,
  resellerId: string,
  options?: {
    limit?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<CronProcessSummary> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return {
      processed: 0,
      sent: 0,
      failed: 0,
      requeued: 0,
      items: [],
    };
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const clampedLimit = Math.min(Math.max(Math.trunc(options?.limit ?? 10), 1), 20);
  const claimed = await claimDueRowsFallback(client, clampedLimit, resellerId);
  if (claimed.error) {
    return {
      processed: 0,
      sent: 0,
      failed: 0,
      requeued: 0,
      items: [],
      error: claimed.error,
    };
  }

  const results: ClaimedExecutionResult[] = [];
  for (const row of claimed.rows) {
    results.push(await executeClaimedTelegramPost(client, row, token, fetchImpl));
  }

  return summarizeExecutionResults(results);
}

/**
 * Claims and processes due scheduled Telegram posts via Cron or background worker.
 */
export async function processDueTelegramScheduledPosts(options?: {
  adminClient?: TelegramDbClient;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<CronProcessSummary> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return {
      processed: 0,
      sent: 0,
      failed: 0,
      requeued: 0,
      items: [],
      error: "TELEGRAM_BOT_TOKEN chưa được cấu hình.",
    };
  }

  const admin: TelegramDbClient = options?.adminClient ?? createAdminClient();
  const fetchImpl = options?.fetchImpl ?? fetch;
  const clampedLimit = Math.min(Math.max(Math.trunc(options?.limit ?? 10), 1), 50);

  let claimedRows: DbRow[] = [];
  const callRpc = getRpcCaller(admin);

  if (callRpc) {
    const rpcRes = await callRpc("claim_due_telegram_posts", {
      p_limit: clampedLimit,
    });
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      claimedRows = rpcRes.data;
    } else if (isMissingScheduleTableError(rpcRes.error)) {
      return {
        processed: 0,
        sent: 0,
        failed: 0,
        requeued: 0,
        items: [],
        error: MISSING_SCHEDULE_TABLE_MESSAGE,
      };
    } else {
      const fallback = await claimDueRowsFallback(admin, clampedLimit);
      if (fallback.error) {
        return {
          processed: 0,
          sent: 0,
          failed: 0,
          requeued: 0,
          items: [],
          error: fallback.error,
        };
      }
      claimedRows = fallback.rows;
    }
  } else {
    const fallback = await claimDueRowsFallback(admin, clampedLimit);
    if (fallback.error) {
      return {
        processed: 0,
        sent: 0,
        failed: 0,
        requeued: 0,
        items: [],
        error: fallback.error,
      };
    }
    claimedRows = fallback.rows;
  }

  const results: ClaimedExecutionResult[] = [];
  for (const row of claimedRows) {
    results.push(await executeClaimedTelegramPost(admin, row, token, fetchImpl));
  }

  return summarizeExecutionResults(results);
}
