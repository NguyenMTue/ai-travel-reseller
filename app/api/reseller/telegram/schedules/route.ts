import { NextResponse } from "next/server";
import { z } from "zod";
import { getResellerAccess } from "@/src/lib/reseller/server";
import { databaseUuidSchema } from "@/src/lib/reseller/database-uuid";
import {
  cancelScheduledPost,
  createScheduledTelegramPost,
  deleteScheduledPost,
  listResellerScheduledPosts,
  processDueTelegramPostsForReseller,
  reschedulePost,
  sendScheduledPostNow,
  type TelegramScheduleStatus,
} from "@/src/lib/telegram/scheduler-service";
import { startTelegramAutoPostWorker } from "@/src/lib/telegram/background-worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate",
};

const createScheduleSchema = z
  .object({
    contentId: databaseUuidSchema,
    campaignId: databaseUuidSchema,
    productId: databaseUuidSchema,
    scheduledAt: z.string().min(1).max(64),
    targetChannelId: z.string().max(64).nullish(),
    mediaMode: z.enum(["auto", "video", "photo", "text"]).optional().default("auto"),
    mediaUrl: z.string().max(1000).nullish(),
    customCaption: z.string().max(4096).nullish(),
  })
  .strict();

const patchScheduleSchema = z
  .object({
    id: databaseUuidSchema,
    action: z.enum(["cancel", "reschedule", "send_now"]),
    scheduledAt: z.string().min(1).max(64).optional(),
    targetChannelId: z.string().max(64).nullish(),
    mediaMode: z.enum(["auto", "video", "photo", "text"]).optional(),
    mediaUrl: z.string().max(1000).nullish(),
    customCaption: z.string().max(4096).nullish(),
  })
  .strict();

function getDefaultTelegramMetadata() {
  const defaultChannel = process.env.TELEGRAM_CHANNEL_ID?.trim() || "";
  const botConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());

  let defaultChannelHint: string | null = null;
  if (defaultChannel) {
    if (defaultChannel.startsWith("@")) {
      defaultChannelHint = defaultChannel;
    } else if (defaultChannel.length > 7) {
      defaultChannelHint = `${defaultChannel.slice(0, 4)}••••${defaultChannel.slice(-4)}`;
    } else {
      defaultChannelHint = "Đã cấu hình";
    }
  }

  return {
    defaultChannelConfigured: Boolean(defaultChannel),
    defaultChannelHint,
    botConfigured,
  };
}

function authErrorResponse(status: "unauthenticated" | "forbidden" | "unavailable") {
  if (status === "unauthenticated") {
    return NextResponse.json(
      { error: "Vui lòng đăng nhập lại." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json(
    { error: "Tài khoản Reseller chưa được phép truy cập lịch Telegram." },
    { status: 403, headers: NO_STORE_HEADERS }
  );
}

export async function GET(request: Request) {
  const access = await getResellerAccess();
  if (access.status !== "allowed") {
    return authErrorResponse(access.status);
  }

  startTelegramAutoPostWorker();

  const { searchParams } = new URL(request.url);
  const rawCampaignId = searchParams.get("campaignId")?.trim();
  const rawStatus = searchParams.get("status")?.trim();
  const rawLimit = searchParams.get("limit")?.trim();

  if (rawCampaignId && !databaseUuidSchema.safeParse(rawCampaignId).success) {
    return NextResponse.json(
      { error: "campaignId không hợp lệ." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const validStatuses = new Set([
    "all",
    "scheduled",
    "processing",
    "sent",
    "failed",
    "cancelled",
  ]);
  if (rawStatus && !validStatuses.has(rawStatus)) {
    return NextResponse.json(
      { error: "Trạng thái lọc không hợp lệ." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsedLimit = rawLimit ? Number.parseInt(rawLimit, 10) : undefined;
  const processDueParam = searchParams.get("processDue")?.trim();
  const shouldProcessDue = processDueParam === "1" || processDueParam === "true";

  let processedDue = null;
  if (shouldProcessDue) {
    try {
      processedDue = await processDueTelegramPostsForReseller(
        access.client,
        access.resellerId,
        { limit: 10 }
      );
    } catch {
      processedDue = null;
    }
  }

  const meta = getDefaultTelegramMetadata();

  const result = await listResellerScheduledPosts(access.client, access.resellerId, {
    campaignId: rawCampaignId || undefined,
    status: (rawStatus as TelegramScheduleStatus | "all") || undefined,
    limit: Number.isFinite(parsedLimit) ? parsedLimit : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        missingTable: Boolean(result.missingTable),
        processedDue,
        ...meta,
      },
      { status: result.statusCode, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      items: result.items,
      processedDue,
      ...meta,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function POST(request: Request) {
  const access = await getResellerAccess();
  if (access.status !== "allowed") {
    return authErrorResponse(access.status);
  }

  startTelegramAutoPostWorker();

  let input: z.infer<typeof createScheduleSchema>;
  try {
    input = createScheduleSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu đặt lịch đăng Telegram không hợp lệ." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const result = await createScheduledTelegramPost(
    access.client,
    access.resellerId,
    input
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        missingTable: Boolean(result.missingTable),
      },
      { status: result.statusCode, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      item: result.item,
      message: "Đã đặt lịch đăng tự động lên Telegram.",
      warning: result.warning,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export async function PATCH(request: Request) {
  const access = await getResellerAccess();
  if (access.status !== "allowed") {
    return authErrorResponse(access.status);
  }

  let input: z.infer<typeof patchScheduleSchema>;
  try {
    input = patchScheduleSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Yêu cầu cập nhật lịch đăng không hợp lệ." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (input.action === "cancel") {
    const result = await cancelScheduledPost(
      access.client,
      access.resellerId,
      input.id
    );
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, missingTable: Boolean(result.missingTable) },
        { status: result.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { item: result.item, message: "Đã hủy lịch đăng tự động." },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (input.action === "send_now") {
    const result = await sendScheduledPostNow(
      access.client,
      access.resellerId,
      input.id
    );
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, missingTable: Boolean(result.missingTable) },
        { status: result.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        item: result.item,
        deliveryType: result.deliveryType,
        telegramMessageId: result.telegramMessageId,
        channelId: result.channelId,
        fallbackUsed: result.fallbackUsed,
        message: "Đã gửi bài đăng lên Telegram ngay lập tức.",
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const result = await reschedulePost(
    access.client,
    access.resellerId,
    input.id,
    {
      scheduledAt: input.scheduledAt,
      targetChannelId: input.targetChannelId,
      mediaMode: input.mediaMode,
      mediaUrl: input.mediaUrl,
      customCaption: input.customCaption,
    }
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, missingTable: Boolean(result.missingTable) },
      { status: result.statusCode, headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json(
    { item: result.item, message: "Đã cập nhật lịch đăng Telegram." },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function DELETE(request: Request) {
  const access = await getResellerAccess();
  if (access.status !== "allowed") {
    return authErrorResponse(access.status);
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() || "";
  if (!databaseUuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { error: "ID lịch đăng không hợp lệ." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const result = await deleteScheduledPost(access.client, access.resellerId, id);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, missingTable: Boolean(result.missingTable) },
      { status: result.statusCode, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { deletedId: result.deletedId, message: "Đã xóa lịch đăng Telegram." },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
