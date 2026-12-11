"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { CalendarClock, Layers3, RefreshCw, Send } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import {
  TelegramScheduleList,
  type TelegramScheduleRecord,
  type TelegramScheduleStatus,
} from "./telegram-schedule-list";

const FILTER_TABS: Array<{ key: TelegramScheduleStatus | "all"; label: string }> = [
  { key: "all", label: "Tất cả" },
  { key: "scheduled", label: "Chờ đăng" },
  { key: "sent", label: "Đã đăng" },
  { key: "failed", label: "Thất bại" },
  { key: "cancelled", label: "Đã hủy" },
];

export function TelegramScheduleManager({
  initialItems = [],
  initialError = null,
}: {
  initialItems?: TelegramScheduleRecord[];
  initialError?: string | null;
}) {
  const [items, setItems] = useState<TelegramScheduleRecord[]>(initialItems);
  const [filter, setFilter] = useState<TelegramScheduleStatus | "all">("all");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "idle" | "success" | "error";
    text: string;
  }>(
    initialError
      ? { kind: "error", text: initialError }
      : { kind: "idle", text: "" }
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/reseller/telegram/schedules?limit=100", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : "Không thể tải danh sách lịch đăng Telegram."
        );
      }
      if (Array.isArray(body?.items)) {
        setItems(body.items);
      }
    } catch (error) {
      setFeedback({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể tải danh sách lịch đăng Telegram.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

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
        await loadAll();
      }
      setFeedback({
        kind: "success",
        text: body?.message || "Đã cập nhật lịch đăng Telegram.",
      });
    } catch (error) {
      await loadAll();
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

  const filteredItems =
    filter === "all" ? items : items.filter((item) => item.status === filter);

  const scheduledCount = items.filter((i) => i.status === "scheduled").length;
  const sentCount = items.filter((i) => i.status === "sent").length;
  const failedCount = items.filter((i) => i.status === "failed").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-3xl [font-family:var(--font-display)] sm:text-4xl">
            <Send size={26} aria-hidden="true" />
            Lịch đăng tự động Telegram
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Theo dõi hàng đợi hẹn giờ, gửi ngay hoặc quản lý lịch sử các bài Content Kit đã đăng lên Telegram.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void loadAll()}
          >
            <RefreshCw
              size={15}
              className={loading ? "animate-spin" : ""}
              aria-hidden="true"
            />
            Làm mới
          </Button>
          <Button asChild size="sm">
            <Link href="/reseller/campaigns">
              <Layers3 size={15} aria-hidden="true" />
              Chọn chiến dịch để đặt lịch
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-white p-4">
          <p className="text-xs text-muted-foreground">Đang chờ đăng</p>
          <p className="mt-1 text-2xl font-semibold">{scheduledCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-white p-4">
          <p className="text-xs text-muted-foreground">Đã đăng thành công</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-700">{sentCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-white p-4">
          <p className="text-xs text-muted-foreground">Gặp lỗi cần kiểm tra</p>
          <p className="mt-1 text-2xl font-semibold text-red-700">{failedCount}</p>
        </div>
      </div>

      <section className="rounded-xl border border-border bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Lọc trạng thái lịch đăng" className="flex flex-wrap gap-2">
            {FILTER_TABS.map((tab) => (
              <Button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={filter === tab.key}
                size="sm"
                variant={filter === tab.key ? "default" : "outline"}
                onClick={() => setFilter(tab.key)}
              >
                {tab.label}
              </Button>
            ))}
          </div>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarClock size={14} aria-hidden="true" />
            Hiển thị {filteredItems.length} / {items.length} bài
          </span>
        </div>

        {feedback.text && (
          <p
            role={feedback.kind === "error" ? "alert" : "status"}
            className={`mb-4 rounded-lg border px-3 py-2 text-sm ${
              feedback.kind === "error"
                ? "border-red-200 bg-red-50 text-red-700"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            {feedback.text}
          </p>
        )}

        <TelegramScheduleList
          items={filteredItems}
          busyId={busyId}
          showCampaignMeta
          emptyMessage="Chưa có lịch đăng nào ở trạng thái này. Mở chi tiết một chiến dịch để đặt lịch đăng tự động."
          onSendNow={(id) => void handlePatch(id, "send_now")}
          onCancel={(id) => void handlePatch(id, "cancel")}
          onDelete={(id) => void handleDelete(id)}
        />
      </section>
    </div>
  );
}
