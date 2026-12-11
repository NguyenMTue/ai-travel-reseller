import { timingSafeEqual } from "node:crypto";

export type TelegramMediaMode = "auto" | "video" | "photo" | "text";
export type TelegramDeliveryType = "video" | "photo" | "text";

export type TelegramPublishResult =
  | {
      ok: true;
      deliveryType: TelegramDeliveryType;
      telegramMessageId: number | null;
      channelId: string;
      fallbackUsed: boolean;
      attemptedMethods: TelegramDeliveryType[];
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
      transient: boolean;
      attemptedMethods: TelegramDeliveryType[];
    };

export type TelegramChannelValidationResult =
  | { valid: true; value: string | null }
  | { valid: false; value: null; error: string };

export type TelegramMessageBuildResult =
  | { ok: true; text: string; mediaCaption: string }
  | { ok: false; error: string };

const TELEGRAM_USERNAME_RE = /^@[a-zA-Z][a-zA-Z0-9_]{3,31}$/;
const TELEGRAM_NUMERIC_ID_RE = /^-?\d{5,20}$/;
const BLOCKED_MEDIA_HOSTS = new Set([
  "localhost",
  "0.0.0.0",
  "::1",
  "[::1]",
  "storage.travellink.vn",
]);

function isPrivateOrLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || BLOCKED_MEDIA_HOSTS.has(host)) return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / CGNAT checks
  const ipv4Parts = host.split(".");
  if (ipv4Parts.length === 4 && ipv4Parts.every((p) => /^\d{1,3}$/.test(p))) {
    const octets = ipv4Parts.map(Number);
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 loopback / link-local / unique-local checks
  if (
    host === "::1" ||
    host === "::" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd")
  ) {
    return true;
  }

  return false;
}

/**
 * Validates optional custom Telegram channel/chat target.
 * Empty/null/undefined resolves to `{ valid: true, value: null }` (uses default env channel).
 */
export function validateTelegramChannelId(
  raw?: string | null
): TelegramChannelValidationResult {
  const trimmed = raw?.trim() || "";
  if (!trimmed) {
    return { valid: true, value: null };
  }
  if (TELEGRAM_USERNAME_RE.test(trimmed) || TELEGRAM_NUMERIC_ID_RE.test(trimmed)) {
    return { valid: true, value: trimmed };
  }
  return {
    valid: false,
    value: null,
    error:
      "ID kênh Telegram không hợp lệ. Nhập @ten_kenh (4-32 ký tự) hoặc Chat ID dạng số (ví dụ -100...).",
  };
}

/**
 * Validates that a media URL is a safe public HTTPS URL suitable for Telegram Bot API fetch.
 */
export function validatePublicMediaUrl(raw?: string | null): string | null {
  const value = raw?.trim();
  if (!value || /[\\\s\u0000-\u0020]/.test(value)) {
    return null;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrLoopbackHostname(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Constant-time CRON_SECRET verification helper.
 */
export function validateTelegramCronSecret(
  providedSecret?: string | null
): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  const actual = providedSecret?.trim();
  if (!expected || !actual) return false;

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(actual, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Truncates Telegram media caption to <= 1024 characters while preserving the affiliate link.
 */
function buildMediaCaption(fullText: string, shortUrl: string): string {
  const MAX_MEDIA_CAPTION = 1024;
  if (fullText.length <= MAX_MEDIA_CAPTION) {
    return fullText;
  }

  const linkSuffix = `\n\n🔗 ${shortUrl}`;
  if (linkSuffix.length >= MAX_MEDIA_CAPTION) {
    return shortUrl.slice(0, MAX_MEDIA_CAPTION);
  }

  const maxBodyLen = MAX_MEDIA_CAPTION - linkSuffix.length - 1;
  const bodyWithoutSuffix = fullText
    .replaceAll(shortUrl, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const truncatedBody = bodyWithoutSuffix.slice(0, Math.max(0, maxBodyLen)).trimEnd();
  return `${truncatedBody}…${linkSuffix}`.slice(0, MAX_MEDIA_CAPTION);
}

/**
 * Builds full Telegram message text (<= 4096 chars) and media caption (<= 1024 chars),
 * guaranteeing the affiliate tracking link is always included.
 */
export function buildTelegramPostMessage(params: {
  caption?: string | null;
  cta?: string | null;
  shortUrl: string;
  customCaption?: string | null;
}): TelegramMessageBuildResult {
  const shortUrl = params.shortUrl.trim();
  if (!shortUrl) {
    return { ok: false, error: "Thiếu link tiếp thị hợp lệ để gắn vào bài đăng." };
  }

  const custom = params.customCaption?.trim() || "";
  let text = "";

  if (custom) {
    text = custom.replaceAll("[LINK_MUA_VE]", shortUrl);
  } else {
    const caption = params.caption?.trim() || "";
    const cta = params.cta?.trim() || "";
    text = [caption, cta.replaceAll("[LINK_MUA_VE]", shortUrl)]
      .filter(Boolean)
      .join("\n\n");
  }

  if (!text) {
    return {
      ok: false,
      error: "Bài đăng cần có caption/CTA và tối đa 4096 ký tự.",
    };
  }

  if (!text.includes(shortUrl)) {
    text = `${text}\n\n🔗 Đặt vé ngay: ${shortUrl}`;
  }

  if (text.length > 4096) {
    return {
      ok: false,
      error: "Bài đăng cần có caption/CTA và tối đa 4096 ký tự.",
    };
  }

  return {
    ok: true,
    text,
    mediaCaption: buildMediaCaption(text, shortUrl),
  };
}

interface TelegramEndpointResponse {
  ok: boolean;
  telegramMessageId: number | null;
  statusCode?: number;
  error: string;
  transient: boolean;
}

async function callTelegramEndpoint(
  token: string,
  endpoint: "sendVideo" | "sendPhoto" | "sendMessage",
  payload: Record<string, unknown>,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<TelegramEndpointResponse> {
  try {
    const response = await fetchImpl(
      `https://api.telegram.org/bot${token}/${endpoint}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      }
    );

    const json: unknown = await response.json().catch(() => null);
    if (
      response.ok &&
      json &&
      typeof json === "object" &&
      "ok" in json &&
      json.ok === true
    ) {
      let messageId: number | null = null;
      if (
        "result" in json &&
        json.result &&
        typeof json.result === "object" &&
        "message_id" in json.result &&
        typeof json.result.message_id === "number"
      ) {
        messageId = json.result.message_id;
      }
      return {
        ok: true,
        telegramMessageId: messageId,
        statusCode: response.status,
        error: "",
        transient: false,
      };
    }

    const description =
      json &&
      typeof json === "object" &&
      "description" in json &&
      typeof json.description === "string"
        ? json.description
        : `Telegram HTTP ${response.status}`;

    const transient = response.status >= 500 || response.status === 429;
    return {
      ok: false,
      telegramMessageId: null,
      statusCode: response.status,
      error: description,
      transient,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      telegramMessageId: null,
      error:
        err instanceof Error && err.message
          ? `Lỗi kết nối Telegram: ${err.message}`
          : "Không thể kết nối Telegram API.",
      transient: true,
    };
  }
}

/**
 * Publishes a post to Telegram using media-aware cascade:
 * Video (`sendVideo`) -> Photo (`sendPhoto`) -> Text (`sendMessage`).
 */
export async function publishToTelegram(
  params: {
    token: string;
    channelId: string;
    text: string;
    mediaCaption?: string;
    mediaMode?: TelegramMediaMode;
    videoUrl?: string | null;
    photoUrl?: string | null;
  },
  fetchImpl: typeof fetch = fetch
): Promise<TelegramPublishResult> {
  const token = params.token.trim();
  const channelId = params.channelId.trim();
  const text = params.text.trim();
  const mode: TelegramMediaMode = params.mediaMode ?? "auto";

  if (!token || !channelId) {
    return {
      ok: false,
      error: "Chức năng đăng Telegram chưa được cấu hình.",
      transient: false,
      attemptedMethods: [],
    };
  }

  if (!text || text.length > 4096) {
    return {
      ok: false,
      error: "Bài đăng cần có caption/CTA và tối đa 4096 ký tự.",
      transient: false,
      attemptedMethods: [],
    };
  }

  const rawMediaCaption = params.mediaCaption?.trim() || text;
  const mediaCaption =
    rawMediaCaption.length <= 1024
      ? rawMediaCaption
      : `${rawMediaCaption.slice(0, 1023).trimEnd()}…`;

  const validVideoUrl = validatePublicMediaUrl(params.videoUrl);
  const validPhotoUrl = validatePublicMediaUrl(params.photoUrl);

  const attemptedMethods: TelegramDeliveryType[] = [];
  let lastFailure: TelegramEndpointResponse | null = null;
  let sawTransient = false;

  // 1. Try Video when mode is video or auto + validVideoUrl
  if ((mode === "video" || mode === "auto") && validVideoUrl) {
    attemptedMethods.push("video");
    const videoRes = await callTelegramEndpoint(
      token,
      "sendVideo",
      {
        chat_id: channelId,
        video: validVideoUrl,
        caption: mediaCaption,
        supports_streaming: true,
      },
      20_000,
      fetchImpl
    );

    if (videoRes.ok) {
      return {
        ok: true,
        deliveryType: "video",
        telegramMessageId: videoRes.telegramMessageId,
        channelId,
        fallbackUsed: false,
        attemptedMethods,
      };
    }

    lastFailure = videoRes;
    sawTransient = sawTransient || videoRes.transient;
    if (videoRes.statusCode === 401) {
      return {
        ok: false,
        error: "Token Telegram Bot không hợp lệ hoặc đã bị thu hồi.",
        statusCode: 401,
        transient: false,
        attemptedMethods,
      };
    }
  }

  // 2. Try Photo when mode is photo or auto + validPhotoUrl
  if ((mode === "photo" || mode === "auto") && validPhotoUrl) {
    attemptedMethods.push("photo");
    const photoRes = await callTelegramEndpoint(
      token,
      "sendPhoto",
      {
        chat_id: channelId,
        photo: validPhotoUrl,
        caption: mediaCaption,
      },
      15_000,
      fetchImpl
    );

    if (photoRes.ok) {
      return {
        ok: true,
        deliveryType: "photo",
        telegramMessageId: photoRes.telegramMessageId,
        channelId,
        fallbackUsed: attemptedMethods.length > 1,
        attemptedMethods,
      };
    }

    lastFailure = photoRes;
    sawTransient = sawTransient || photoRes.transient;
    if (photoRes.statusCode === 401) {
      return {
        ok: false,
        error: "Token Telegram Bot không hợp lệ hoặc đã bị thu hồi.",
        statusCode: 401,
        transient: false,
        attemptedMethods,
      };
    }
  }

  // 3. Fallback or explicit text mode via sendMessage
  attemptedMethods.push("text");
  const textRes = await callTelegramEndpoint(
    token,
    "sendMessage",
    {
      chat_id: channelId,
      text,
      link_preview_options: { is_disabled: false },
    },
    12_000,
    fetchImpl
  );

  if (textRes.ok) {
    return {
      ok: true,
      deliveryType: "text",
      telegramMessageId: textRes.telegramMessageId,
      channelId,
      fallbackUsed: attemptedMethods.length > 1,
      attemptedMethods,
    };
  }

  lastFailure = textRes;
  sawTransient = sawTransient || textRes.transient;
  console.error("Telegram post rejected", {
    status: lastFailure.statusCode ?? null,
    attemptedMethods,
  });

  return {
    ok: false,
    error:
      lastFailure.statusCode === 401
        ? "Token Telegram Bot không hợp lệ hoặc đã bị thu hồi."
        : "Telegram chưa nhận bài đăng. Kiểm tra quyền của bot trên kênh rồi thử lại.",
    statusCode: lastFailure.statusCode,
    transient: sawTransient,
    attemptedMethods,
  };
}
