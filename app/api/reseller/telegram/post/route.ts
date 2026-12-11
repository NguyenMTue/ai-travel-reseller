import { NextResponse } from "next/server";
import { z } from "zod";
import { getResellerAccess } from "@/src/lib/reseller/server";
import { databaseUuidSchema } from "@/src/lib/reseller/database-uuid";
import {
  buildTelegramPostMessage,
  publishToTelegram,
  validatePublicMediaUrl,
  validateTelegramChannelId,
} from "@/src/lib/telegram/publisher";
import {
  recordImmediateTelegramPost,
  resolveResellerTelegramContext,
} from "@/src/lib/telegram/scheduler-service";

export const runtime = "nodejs";

const requestSchema = z
  .object({
    contentId: databaseUuidSchema,
    campaignId: databaseUuidSchema,
    productId: databaseUuidSchema,
    targetChannelId: z.string().max(64).nullish(),
    mediaMode: z.enum(["auto", "video", "photo", "text"]).optional().default("auto"),
    mediaUrl: z.string().max(1000).nullish(),
    customCaption: z.string().max(4096).nullish(),
  })
  .strict();

const deliveryLabels: Record<"video" | "photo" | "text", string> = {
  video: "kèm video",
  photo: "kèm ảnh bìa",
  text: "dạng văn bản",
};

export async function POST(request: Request) {
  const access = await getResellerAccess();
  if (access.status === "unauthenticated") {
    return NextResponse.json(
      { error: "Vui lòng đăng nhập lại." },
      { status: 401 }
    );
  }
  if (access.status !== "allowed") {
    return NextResponse.json(
      { error: "Tài khoản Reseller chưa được phép đăng bài." },
      { status: 403 }
    );
  }

  let input: z.infer<typeof requestSchema>;
  try {
    input = requestSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Yêu cầu đăng bài không hợp lệ." },
      { status: 400 }
    );
  }

  const channelValidation = validateTelegramChannelId(input.targetChannelId);
  if (!channelValidation.valid) {
    return NextResponse.json(
      { error: channelValidation.error },
      { status: 400 }
    );
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const channelId =
    channelValidation.value || process.env.TELEGRAM_CHANNEL_ID?.trim() || "";
  if (!token || !channelId) {
    return NextResponse.json(
      { error: "Chức năng đăng Telegram chưa được cấu hình." },
      { status: 503 }
    );
  }

  const trimmedMediaUrl = input.mediaUrl?.trim() || "";
  const validExplicitMediaUrl = validatePublicMediaUrl(trimmedMediaUrl);
  if (trimmedMediaUrl && !validExplicitMediaUrl) {
    return NextResponse.json(
      { error: "URL ảnh bìa không hợp lệ. Chỉ hỗ trợ đường dẫn HTTPS công khai." },
      { status: 400 }
    );
  }

  const ctx = await resolveResellerTelegramContext(access.client, {
    resellerId: access.resellerId,
    contentId: input.contentId,
    campaignId: input.campaignId,
    productId: input.productId,
    explicitMediaUrl: validExplicitMediaUrl,
  });

  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error }, { status: ctx.statusCode });
  }

  const msg = buildTelegramPostMessage({
    caption: ctx.content.caption,
    cta: ctx.content.cta,
    shortUrl: ctx.shortUrl,
    customCaption: input.customCaption,
  });

  if (!msg.ok) {
    return NextResponse.json({ error: msg.error }, { status: 400 });
  }

  const result = await publishToTelegram({
    token,
    channelId,
    text: msg.text,
    mediaCaption: msg.mediaCaption,
    mediaMode: input.mediaMode,
    videoUrl: ctx.videoUrl,
    photoUrl: ctx.photoUrl,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.statusCode === 401 ? 503 : 502 }
    );
  }

  await recordImmediateTelegramPost(access.client, {
    resellerId: access.resellerId,
    campaignId: input.campaignId,
    productId: input.productId,
    contentId: input.contentId,
    targetChannelId: channelValidation.value,
    resolvedChannelId: result.channelId,
    mediaMode: input.mediaMode,
    mediaUrl: validExplicitMediaUrl,
    customCaption: input.customCaption?.trim() || null,
    deliveryType: result.deliveryType,
    telegramMessageId: result.telegramMessageId,
  });

  return NextResponse.json({
    message: `Đã đăng bài ${deliveryLabels[result.deliveryType]} lên kênh Telegram${result.fallbackUsed ? " (tự động chuyển định dạng dự phòng)" : ""}.`,
    deliveryType: result.deliveryType,
    telegramMessageId: result.telegramMessageId,
    channelId: result.channelId,
    fallbackUsed: result.fallbackUsed,
  });
}
