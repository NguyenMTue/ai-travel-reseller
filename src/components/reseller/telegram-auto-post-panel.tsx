"use client";

import { useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { CalendarClock, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { playableVideoUrl } from "@/src/lib/video-delivery";
import {
  TelegramScheduleList,
  type TelegramMediaMode,
  type TelegramScheduleRecord,
} from "./telegram-schedule-list";

const emptySubscribe = () => () => {};

function toLocalDatetimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPresetDate(preset: "15m" | "1h" | "tonight" | "tomorrow9am"): Date {
  const now = new Date();
  if (preset === "15m") return new Date(now.getTime() + 15 * 60 * 1000);
  if (preset === "1h") return new Date(now.getTime() + 60 * 60 * 1000);
  if (preset === "tonight") {
    const target = new Date(now);
    target.setHours(20, 0, 0, 0);
    if (target.getTime() <= now.getTime() + 5 * 60 * 1000) {
      target.setDate(target.getDate() + 1);
    }
    return target;
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow;
}

export function TelegramAutoPostPanel({
  contentId,
  campaignId,
  productId,
  videoUrl,
  hasAffiliateLink,
  preview = false,
}: {
  contentId: string;
  campaignId: string;
  productId: string | null;
  videoUrl?: string | null;
  hasAffiliateLink: boolean;
  preview?: boolean;
}) {
  const headingId = useId();
  const modeId = useId();
  const channelId = useId();
  const mediaUrlId = useId();
  const scheduleTimeId = useId();

  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const [mediaMode, setMediaMode] = useState<TelegramMediaMode>("auto");
  const [targetChannelId, setTargetChannelId] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [scheduledInput, setScheduledInput] = useState("");

  const [items, setItems] = useState<TelegramScheduleRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "idle" | "success" | "error";
    text: string;
  }>({ kind: "idle", text: "" });
  const [channelMeta, setChannelMeta] = useState<{
    defaultChannelConfigured: boolean;
    defaultChannelHint: string | null;
    botConfigured: boolean;
    missingTable?: boolean;
  } | null>(null);

  const hasPlayableVideo = Boolean(playableVideoUrl(videoUrl));
  const minDateInput = hydrated ? toLocalDatetimeInputValue(new Date()) : "";
  const effectiveScheduledInput =
    scheduledInput || (hydrated ? toLocalDatetimeInputValue(getPresetDate("1h")) : "");

  const applyScheduleResponse = useCallback((body: unknown, ok: boolean) => {
    if (body && typeof body === "object") {
      const record = body as Record<string, unknown>;
      setChannelMeta({
        defaultChannelConfigured: Boolean(record.defaultChannelConfigured),
        defaultChannelHint:
          typeof record.defaultChannelHint === "string"
            ? record.defaultChannelHint
            : null,
        botConfigured: Boolean(record.botConfigured),
        missingTable: Boolean(record.missingTable),
      });
      if (ok && Array.isArray(record.items)) {
        setItems(record.items as TelegramScheduleRecord[]);
      }
    }
  }, []);

  const loadSchedules = useCallback(async () => {
    if (preview) return;
    setLoading(true);
    try {
      const response = await fetch(
        `/api/reseller/telegram/schedules?campaignId=${encodeURIComponent(campaignId)}`,
        { credentials: "same-origin", cache: "no-store" }
      );
      const body: unknown = await response.json().catch(() => null);
      applyScheduleResponse(body, response.ok);
    } catch {
      // Keep UI usable even if manual refresh fails
    } finally {
      setLoading(false);
    }
  }, [applyScheduleResponse, campaignId, preview]);

  useEffect(() => {
    if (preview) return;
    let active = true;
    fetch(
      `/api/reseller/telegram/schedules?campaignId=${encodeURIComponent(campaignId)}`,
      { credentials: "same-origin", cache: "no-store" }
    )
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (active) {
          applyScheduleResponse(body, response.ok);
        }
      })
      .catch(() => {
        // Keep UI usable even if initial history load fails
      });
    return () => {
      active = false;
    };
  }, [applyScheduleResponse, campaignId, preview]);

  async function handleCreateSchedule(event: React.FormEvent) {
    event.preventDefault();
    if (preview || !productId || !hasAffiliateLink || submitting) return;

    if (!effectiveScheduledInput) {
      setFeedback({
        kind: "error",
        text: "Vui lòng chọn thời gian đăng tự động.",
      });
      return;
    }

    const parsedDate = new Date(effectiveScheduledInput);
    if (Number.isNaN(parsedDate.getTime())) {
      setFeedback({
        kind: "error",
        text: "Thời gian hẹn đăng không hợp lệ.",
      });
      return;
    }

    setSubmitting(true);
    setFeedback({ kind: "idle", text: "" });
    try {
      const response = await fetch("/api/reseller/telegram/schedules", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentId,
          campaignId,
          productId,
          scheduledAt: parsedDate.toISOString(),
          targetChannelId: targetChannelId.trim() || null,
          mediaMode,
          mediaUrl: mediaUrl.trim() || null,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.item) {
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : "Không thể đặt lịch đăng tự động Telegram."
        );
      }
      setFeedback({
        kind: "success",
        text: body.warning
          ? `${body.message} (${body.warning})`
          : body.message || "Đã đặt lịch đăng tự động lên Telegram.",
      });
      setItems((prev) => [body.item, ...prev]);
    } catch (error) {
      setFeedback({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể đặt lịch đăng tự động Telegram.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePatch(id: string, action: "send_now" | "cancel") {
    setBusyId(id);
    setFeedback({ kind: "idle", text: "" });
    try {
      const response = await fetch("/api/reseller/telegram/schedules", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : "Không thể cập nhật lịch đăng."
        );
      }
      if (body?.item) {
        setItems((prev) =>
          prev.map((item) => (item.id === id ? body.item : item))
        );
      } else {
        await loadSchedules();
      }
      setFeedback({
        kind: "success",
        text: body?.message || "Đã cập nhật lịch đăng Telegram.",
      });
    } catch (error) {
      await loadSchedules();
      setFeedback({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể cập nhật lịch đăng.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    setFeedback({ kind: "idle", text: "" });
    try {
      const response = await fetch(
        `/api/reseller/telegram/schedules?id=${encodeURIComponent(id)}`,
        { method: "DELETE", credentials: "same-origin" }
      );
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : "Không thể xóa lịch đăng."
        );
      }
      setItems((prev) => prev.filter((item) => item.id !== id));
      setFeedback({
        kind: "success",
        text: body?.message || "Đã xóa lịch đăng Telegram.",
      });
    } catch (error) {
      setFeedback({
        kind: "error",
        text:
          error instanceof Error ? error.message : "Không thể xóa lịch đăng.",
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      aria-label="Lên lịch đăng tự động Telegram"
      className="mt-5 rounded-xl border border-border bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id={headingId} className="flex items-center gap-2 font-medium">
            <CalendarClock size={18} aria-hidden="true" />
            Lên lịch đăng tự động lên Telegram
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Hẹn giờ hệ thống tự động đăng Content Kit kèm Video/Ảnh bìa và link tiếp thị lên kênh Telegram.
          </p>
        </div>
        {!preview && (
          <Button asChild variant="outline" size="sm">
            <Link href="/reseller/telegram">Quản lý tất cả lịch đăng</Link>
          </Button>
        )}
      </div>

      {channelMeta?.missingTable && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Bảng lịch đăng chưa được khởi tạo trên cơ sở dữ liệu (cần chạy migration `20261211090000_telegram_scheduled_posts.sql`).
        </p>
      )}

      <form onSubmit={handleCreateSchedule} className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={modeId} className="mb-1.5 block text-sm font-medium">
              Chế độ media
            </label>
            <select
              id={modeId}
              className="w-full text-base md:text-sm"
              value={mediaMode}
              onChange={(e) => setMediaMode(e.target.value as TelegramMediaMode)}
              disabled={preview || submitting}
            >
              <option value="auto">Tự động (Video → Ảnh bìa → Văn bản)</option>
              <option value="video">Video (kèm caption)</option>
              <option value="photo">Ảnh bìa (kèm caption)</option>
              <option value="text">Chỉ văn bản</option>
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              {hasPlayableVideo
                ? "Biến thể hiện tại đã có Video AI/Merchant sẵn sàng gửi."
                : "Biến thể chưa có video; chế độ Tự động sẽ ưu tiên ảnh bìa hoặc văn bản."}
            </p>
          </div>

          <div>
            <label htmlFor={channelId} className="mb-1.5 block text-sm font-medium">
              Kênh Telegram đích (tùy chọn)
            </label>
            <Input
              id={channelId}
              type="text"
              value={targetChannelId}
              onChange={(e) => setTargetChannelId(e.target.value)}
              placeholder="Mặc định kênh nền tảng (hoặc @kenh / -100...)"
              disabled={preview || submitting}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {channelMeta?.defaultChannelConfigured
                ? `Mặc định: ${channelMeta.defaultChannelHint ?? "Kênh nền tảng"}`
                : "Để trống nếu đã cấu hình TELEGRAM_CHANNEL_ID."}
            </p>
          </div>

          <div>
            <label htmlFor={mediaUrlId} className="mb-1.5 block text-sm font-medium">
              Link ảnh bìa tùy chọn (HTTPS)
            </label>
            <Input
              id={mediaUrlId}
              type="url"
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder="https://... (để trống để tự lấy ảnh thương hiệu)"
              disabled={preview || submitting}
            />
          </div>

          <div>
            <label htmlFor={scheduleTimeId} className="mb-1.5 block text-sm font-medium">
              Thời gian đăng tự động
            </label>
            <Input
              id={scheduleTimeId}
              type="datetime-local"
              value={effectiveScheduledInput}
              min={minDateInput || undefined}
              onChange={(e) => setScheduledInput(e.target.value)}
              disabled={preview || submitting}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                { key: "15m" as const, label: "+15 phút" },
                { key: "1h" as const, label: "+1 giờ" },
                { key: "tonight" as const, label: "20:00 hôm nay" },
                { key: "tomorrow9am" as const, label: "09:00 ngày mai" },
              ].map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={preview || submitting}
                  onClick={() =>
                    setScheduledInput(
                      toLocalDatetimeInputValue(getPresetDate(preset.key))
                    )
                  }
                  className="rounded-md border border-border bg-secondary/70 px-2 py-1 text-xs text-foreground hover:bg-secondary disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={preview || !productId || !hasAffiliateLink || submitting}
          >
            {submitting ? (
              <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />
            ) : (
              <CalendarClock size={16} aria-hidden="true" />
            )}
            {submitting ? "Đang lưu lịch…" : "Đặt lịch đăng tự động"}
          </Button>
          {!hasAffiliateLink && productId && !preview && (
            <span className="text-xs text-muted-foreground">
              Cần tạo link tiếp thị trước khi đặt lịch đăng tự động.
            </span>
          )}
        </div>

        {feedback.text && (
          <p
            role={feedback.kind === "error" ? "alert" : "status"}
            className={`text-sm ${feedback.kind === "error" ? "text-[var(--danger)]" : "text-primary"}`}
          >
            {feedback.text}
          </p>
        )}
      </form>

      {!preview && (
        <div className="mt-6 border-t border-border pt-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h4 className="text-sm font-medium">Lịch đăng của chiến dịch này</h4>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={loading}
              onClick={() => void loadSchedules()}
            >
              <RefreshCw
                size={14}
                className={loading ? "animate-spin" : ""}
                aria-hidden="true"
              />
              Làm mới
            </Button>
          </div>
          <TelegramScheduleList
            items={items}
            busyId={busyId}
            emptyMessage="Chưa có bài đăng tự động nào cho chiến dịch này."
            onSendNow={(id) => void handlePatch(id, "send_now")}
            onCancel={(id) => void handlePatch(id, "cancel")}
            onDelete={(id) => void handleDelete(id)}
          />
        </div>
      )}
    </section>
  );
}
