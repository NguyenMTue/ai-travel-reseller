import { NextResponse } from "next/server";
import { validateTelegramCronSecret } from "@/src/lib/telegram/publisher";
import { processDueTelegramScheduledPosts } from "@/src/lib/telegram/scheduler-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractCronSecret(request: Request): string | null {
  const authHeader = request.headers.get("authorization") || "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : null;
  return request.headers.get("x-cron-secret")?.trim() || bearerToken || null;
}

function clampLimit(raw: unknown): number {
  const parsed =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number.parseInt(raw, 10)
        : 10;
  if (!Number.isFinite(parsed)) return 10;
  return Math.min(Math.max(Math.trunc(parsed), 1), 50);
}

async function handleCron(request: Request, limitInput: unknown) {
  const providedSecret = extractCronSecret(request);
  if (!validateTelegramCronSecret(providedSecret)) {
    return NextResponse.json(
      { success: false, error: "Unauthorized: Thiếu hoặc sai CRON_SECRET." },
      { status: 401 }
    );
  }

  try {
    const summary = await processDueTelegramScheduledPosts({
      limit: clampLimit(limitInput),
    });

    if (summary.error) {
      return NextResponse.json(
        { success: false, ...summary },
        { status: 503 }
      );
    }

    return NextResponse.json(
      { success: true, ...summary },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[TELEGRAM_CRON_AUTOPOST_ERROR]", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Lỗi xử lý hàng đợi đăng tự động Telegram.",
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return handleCron(request, searchParams.get("limit"));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const limit =
    body && typeof body === "object" && "limit" in body ? body.limit : undefined;
  return handleCron(request, limit);
}
