"use client";

import { useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  CalendarClock,
  CheckCircle2,
  Film,
  Layers3,
  Link2,
  LoaderCircle,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { playableVideoUrl } from "@/src/lib/video-delivery";
import {
  formatScheduleDateTime,
  getSchedulePresetDate,
  SCHEDULE_PRESETS,
  TelegramScheduleList,
  toLocalDatetimeInputValue,
  type TelegramCampaignOption,
  type TelegramMediaMode,
  type TelegramScheduleRecord,
  type TelegramScheduleStatus,
} from "./telegram-schedule-list";

const emptySubscribe = () => () => {};

const FILTER_TABS: Array<{ key: TelegramScheduleStatus | "all"; label: string }> = [
  { key: "all", label: "Tất cả" },
  { key: "scheduled", label: "Chờ đăng" },
  { key: "sent", label: "Đã đăng" },
  { key: "failed", label: "Thất bại" },
  { key: "cancelled", label: "Đã hủy" },
];

const PERSONA_LABELS: Record<string, string> = {
  "local-guide": "Local Guide",
  local_guide: "Local Guide",
  family: "Family",
  foodie: "Foodie",
  "budget-traveler": "Budget Traveler",
  budget_traveler: "Budget Traveler",
};

function formatPersonaLabel(persona: string | null): string {
  if (!persona) return "Content Kit";
  return PERSONA_LABELS[persona.toLowerCase()] ?? persona;
}

function truncateText(text: string | null | undefined, maxLen = 72): string {
  const clean = text?.trim() || "";
  if (!clean) return "Chưa có tiêu đề";
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function TelegramScheduleManager({
  initialItems = [],
  initialError = null,
  campaignOptions = [],
  defaultChannelConfigured = false,
  defaultChannelHint = null,
  botConfigured = false,
}: {
  initialItems?: TelegramScheduleRecord[];
  initialError?: string | null;
  campaignOptions?: TelegramCampaignOption[];
  defaultChannelConfigured?: boolean;
  defaultChannelHint?: string | null;
  botConfigured?: boolean;
}) {
  const composerHeadingId = useId();
  const campaignSelectId = useId();
  const contentSelectId = useId();
  const modeSelectId = useId();
  const channelInputId = useId();
  const mediaUrlInputId = useId();
  const scheduleInputId = useId();
  const customCaptionId = useId();

  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);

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

  // Composer state
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    campaignOptions[0]?.campaignId ?? ""
  );
  const [selectedContentId, setSelectedContentId] = useState<string>("");
  const [linkMap, setLinkMap] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const c of campaignOptions) {
      if (c.affiliateShortUrl) {
        initial[c.campaignId] = c.affiliateShortUrl;
      }
    }
    return initial;
  });
  const [generatingLink, setGeneratingLink] = useState(false);
  const [mediaMode, setMediaMode] = useState<TelegramMediaMode>("auto");
  const [targetChannelId, setTargetChannelId] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [customCaption, setCustomCaption] = useState("");
  const [scheduledInput, setScheduledInput] = useState("");
  const [submittingAction, setSubmittingAction] = useState<
    "idle" | "schedule" | "post_now"
  >("idle");
  const [composerFeedback, setComposerFeedback] = useState<{
    kind: "idle" | "success" | "error";
    text: string;
  }>({ kind: "idle", text: "" });

  const selectedCampaign =
    campaignOptions.find((c) => c.campaignId === selectedCampaignId) ??
    campaignOptions[0] ??
    null;

  const selectedContent =
    selectedCampaign?.contents.find((c) => c.id === selectedContentId) ??
    selectedCampaign?.contents[0] ??
    null;

  const activeShortUrl = selectedCampaign
    ? (linkMap[selectedCampaign.campaignId] ??
        selectedCampaign.affiliateShortUrl ??
        null)
    : null;

  const hasPlayableVideo = Boolean(playableVideoUrl(selectedContent?.videoUrl));
  const minDateInput = hydrated ? toLocalDatetimeInputValue(new Date()) : "";
  const effectiveScheduledInput =
    scheduledInput ||
    (hydrated ? toLocalDatetimeInputValue(getSchedulePresetDate("1h")) : "");

  const hasPendingSchedules = items.some(
    (item) => item.status === "scheduled" || item.status === "processing"
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(
        "/api/reseller/telegram/schedules?limit=100&processDue=1",
        {
          credentials: "same-origin",
          cache: "no-store",
        }
      );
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

  useEffect(() => {
    if (!hasPendingSchedules) return;
    let active = true;
    const poll = () => {
      fetch("/api/reseller/telegram/schedules?limit=100&processDue=1", {
        credentials: "same-origin",
        cache: "no-store",
      })
        .then(async (response) => {
          const body = await response.json().catch(() => null);
          if (active && response.ok && Array.isArray(body?.items)) {
            setItems(body.items as TelegramScheduleRecord[]);
          }
        })
        .catch(() => {
          // Keep polling resilient
        });
    };
    const intervalId = setInterval(poll, 15_000);
    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [hasPendingSchedules]);

  async function handleGenerateAffiliateLink() {
    if (!selectedCampaign || generatingLink) return;
    setGeneratingLink(true);
    setComposerFeedback({ kind: "idle", text: "" });
    try {
      const response = await fetch("/api/tracking-links/generate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaign_id: selectedCampaign.campaignId,
          product_id: selectedCampaign.productId,
        }),
      });
      const body = await response.json().catch(() => null);
      const data =
        body && typeof body === "object" && "data" in body
          ? (body.data as Record<string, unknown> | null)
          : null;
      const rawShortUrl =
        typeof data?.short_url === "string" ? data.short_url.trim() : "";
      const uniqueCode =
        typeof data?.unique_code === "string" ? data.unique_code.trim() : "";

      if (!response.ok || body?.status !== "success" || (!rawShortUrl && !uniqueCode)) {
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : "Không thể tạo link tiếp thị cho chiến dịch này."
        );
      }

      const resolvedUrl = rawShortUrl || `${window.location.origin}/r/${uniqueCode}`;
      setLinkMap((prev) => ({
        ...prev,
        [selectedCampaign.campaignId]: resolvedUrl,
      }));
      setComposerFeedback({
        kind: "success",
        text: `Đã tạo link tiếp thị: ${resolvedUrl}`,
      });
    } catch (error) {
      setComposerFeedback({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể tạo link tiếp thị cho chiến dịch này.",
      });
    } finally {
      setGeneratingLink(false);
    }
  }

  async function handleScheduleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (
      !selectedCampaign ||
      !selectedContent ||
      !activeShortUrl ||
      submittingAction !== "idle"
    ) {
      return;
    }

    if (!effectiveScheduledInput) {
      setComposerFeedback({
        kind: "error",
        text: "Vui lòng chọn thời gian đăng tự động.",
      });
      return;
    }

    const parsedDate = new Date(effectiveScheduledInput);
    if (Number.isNaN(parsedDate.getTime())) {
      setComposerFeedback({
        kind: "error",
        text: "Thời gian hẹn đăng không hợp lệ.",
      });
      return;
    }

    setSubmittingAction("schedule");
    setComposerFeedback({ kind: "idle", text: "" });
    try {
      const response = await fetch("/api/reseller/telegram/schedules", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentId: selectedContent.id,
          campaignId: selectedCampaign.campaignId,
          productId: selectedCampaign.productId,
          scheduledAt: parsedDate.toISOString(),
          targetChannelId: targetChannelId.trim() || null,
          mediaMode,
          mediaUrl: mediaUrl.trim() || null,
          customCaption: customCaption.trim() || null,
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
      const createdItem = body.item as TelegramScheduleRecord;
      const scheduledLabel = formatScheduleDateTime(createdItem.scheduledAt);
      const baseSuccessText = `Đã đặt lịch đăng tự động lúc ${scheduledLabel}.`;
      setItems((prev) => [createdItem, ...prev]);
      setComposerFeedback({
        kind: "success",
        text: body.warning
          ? `${baseSuccessText} (${body.warning})`
          : baseSuccessText,
      });
    } catch (error) {
      setComposerFeedback({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể đặt lịch đăng tự động Telegram.",
      });
    } finally {
      setSubmittingAction("idle");
    }
  }

  async function handlePostNowFromComposer() {
    if (
      !selectedCampaign ||
      !selectedContent ||
      !activeShortUrl ||
      submittingAction !== "idle"
    ) {
      return;
    }

    setSubmittingAction("post_now");
    setComposerFeedback({ kind: "idle", text: "" });
    try {
      const response = await fetch("/api/reseller/telegram/post", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentId: selectedContent.id,
          campaignId: selectedCampaign.campaignId,
          productId: selectedCampaign.productId,
          mediaMode,
          mediaUrl: mediaUrl.trim() || null,
          targetChannelId: targetChannelId.trim() || null,
          customCaption: customCaption.trim() || null,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : "Chưa thể đăng bài lên Telegram."
        );
      }
      setComposerFeedback({
        kind: "success",
        text:
          typeof body?.message === "string"
            ? body.message
            : "Đã đăng bài lên kênh Telegram.",
      });
      await loadAll();
    } catch (error) {
      setComposerFeedback({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Chưa thể đăng bài lên Telegram.",
      });
    } finally {
      setSubmittingAction("idle");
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
            Chọn chiến dịch & Content Kit ngay tại đây để đặt lịch hẹn giờ hoặc đăng ngay lên Telegram.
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
          <Button
            type="button"
            size="sm"
            onClick={() => {
              const section = document.getElementById("telegram-composer");
              section?.scrollIntoView({ behavior: "smooth", block: "start" });
              document.getElementById(campaignSelectId)?.focus();
            }}
          >
            <Plus size={15} aria-hidden="true" />
            Đặt lịch đăng mới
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

      <section
        id="telegram-composer"
        aria-labelledby={composerHeadingId}
        aria-label="Tạo lịch đăng Telegram mới"
        className="rounded-xl border border-border bg-white p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id={composerHeadingId}
              className="flex items-center gap-2 text-lg font-medium"
            >
              <CalendarClock size={19} aria-hidden="true" />
              Đặt lịch / Đăng bài Telegram mới
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Chọn chiến dịch và biến thể nội dung đã duyệt để hệ thống tự động gửi Video/Ảnh bìa + link hoa hồng.
            </p>
          </div>
          {!botConfigured && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
              Chưa cấu hình TELEGRAM_BOT_TOKEN (vẫn lưu lịch được)
            </span>
          )}
        </div>

        {campaignOptions.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-border bg-secondary/40 p-5 text-center">
            <p className="text-sm font-medium">
              Hiện chưa có chiến dịch active nào có Content Kit được duyệt.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Khi doanh nghiệp duyệt nội dung AI cho chiến dịch, danh sách sẽ hiển thị ngay tại đây để bạn chọn đặt lịch.
            </p>
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link href="/reseller/campaigns">
                <Layers3 size={15} aria-hidden="true" />
                Xem danh sách chiến dịch
              </Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleScheduleSubmit} className="mt-5 space-y-5">
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <label
                  htmlFor={campaignSelectId}
                  className="mb-1.5 block text-sm font-medium"
                >
                  1. Chọn chiến dịch ({campaignOptions.length})
                </label>
                <select
                  id={campaignSelectId}
                  className="w-full text-base md:text-sm"
                  value={selectedCampaign?.campaignId ?? ""}
                  disabled={submittingAction !== "idle"}
                  onChange={(e) => {
                    setSelectedCampaignId(e.target.value);
                    setSelectedContentId("");
                    setComposerFeedback({ kind: "idle", text: "" });
                  }}
                >
                  {campaignOptions.map((c) => {
                    const hasLink = Boolean(
                      linkMap[c.campaignId] ?? c.affiliateShortUrl
                    );
                    return (
                      <option key={c.campaignId} value={c.campaignId}>
                        {c.campaignName}
                        {c.targetLocation ? ` (${c.targetLocation})` : ""}
                        {hasLink ? " · Đã có link" : ""}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label
                  htmlFor={contentSelectId}
                  className="mb-1.5 block text-sm font-medium"
                >
                  2. Chọn nội dung Content Kit ({selectedCampaign?.contents.length ?? 0})
                </label>
                <select
                  id={contentSelectId}
                  className="w-full text-base md:text-sm"
                  value={selectedContent?.id ?? ""}
                  disabled={submittingAction !== "idle"}
                  onChange={(e) => {
                    setSelectedContentId(e.target.value);
                    setComposerFeedback({ kind: "idle", text: "" });
                  }}
                >
                  {(selectedCampaign?.contents ?? []).map((content, idx) => {
                    const hasVideo = Boolean(playableVideoUrl(content.videoUrl));
                    return (
                      <option key={content.id} value={content.id}>
                        #{idx + 1} [{formatPersonaLabel(content.persona)}]{" "}
                        {hasVideo ? "🎬 " : ""}
                        {truncateText(content.hook || content.caption, 56)}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {selectedContent && (
              <div className="rounded-xl border border-border bg-secondary/35 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                    <Sparkles size={14} aria-hidden="true" />
                    Xem trước nội dung sẽ đăng ({formatPersonaLabel(selectedContent.persona)})
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-0.5 text-xs text-muted-foreground">
                    <Film size={12} aria-hidden="true" />
                    {hasPlayableVideo
                      ? "Có Video sẵn sàng gửi"
                      : "Chưa có Video — dùng Ảnh bìa/Văn bản"}
                  </span>
                </div>
                {selectedContent.hook && (
                  <p className="text-sm font-medium text-foreground">
                    {selectedContent.hook}
                  </p>
                )}
                {selectedContent.caption && (
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                    {selectedContent.caption}
                  </p>
                )}
                {selectedContent.cta && (
                  <p className="text-xs font-medium text-foreground">
                    CTA:{" "}
                    {activeShortUrl
                      ? selectedContent.cta.replaceAll("[LINK_MUA_VE]", activeShortUrl)
                      : selectedContent.cta}
                  </p>
                )}
              </div>
            )}

            <div className="rounded-xl border border-border bg-background/50 p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-medium">
                    <Link2 size={15} aria-hidden="true" />
                    Link tiếp thị gắn hoa hồng
                  </p>
                  {activeShortUrl ? (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-emerald-700 [overflow-wrap:anywhere]">
                      <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
                      <code>{activeShortUrl}</code>
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-amber-700">
                      Chiến dịch này chưa có link tiếp thị. Bấm nút bên cạnh để tạo link ngay tại đây.
                    </p>
                  )}
                </div>
                {!activeShortUrl && selectedCampaign && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={generatingLink}
                    onClick={() => void handleGenerateAffiliateLink()}
                  >
                    {generatingLink ? (
                      <LoaderCircle className="animate-spin" size={14} aria-hidden="true" />
                    ) : (
                      <Link2 size={14} aria-hidden="true" />
                    )}
                    {generatingLink ? "Đang tạo link…" : "Tạo link tiếp thị ngay"}
                  </Button>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor={modeSelectId} className="mb-1.5 block text-sm font-medium">
                  Chế độ media
                </label>
                <select
                  id={modeSelectId}
                  className="w-full text-base md:text-sm"
                  value={mediaMode}
                  disabled={submittingAction !== "idle"}
                  onChange={(e) => setMediaMode(e.target.value as TelegramMediaMode)}
                >
                  <option value="auto">Tự động (Video → Ảnh bìa → Văn bản)</option>
                  <option value="video">Video (kèm caption)</option>
                  <option value="photo">Ảnh bìa (kèm caption)</option>
                  <option value="text">Chỉ văn bản</option>
                </select>
              </div>

              <div>
                <label htmlFor={channelInputId} className="mb-1.5 block text-sm font-medium">
                  Kênh Telegram đích (tùy chọn)
                </label>
                <Input
                  id={channelInputId}
                  type="text"
                  value={targetChannelId}
                  onChange={(e) => setTargetChannelId(e.target.value)}
                  placeholder={
                    defaultChannelConfigured
                      ? `Mặc định (${defaultChannelHint ?? "kênh nền tảng"})`
                      : "Nhập @ten_kenh hoặc -100..."
                  }
                  disabled={submittingAction !== "idle"}
                />
              </div>

              <div>
                <label htmlFor={mediaUrlInputId} className="mb-1.5 block text-sm font-medium">
                  Link ảnh bìa tùy chọn (HTTPS)
                </label>
                <Input
                  id={mediaUrlInputId}
                  type="url"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  placeholder="https://... (để trống để tự lấy ảnh thương hiệu)"
                  disabled={submittingAction !== "idle"}
                />
              </div>

              <div>
                <label htmlFor={scheduleInputId} className="mb-1.5 block text-sm font-medium">
                  Thời gian đăng tự động
                </label>
                <Input
                  id={scheduleInputId}
                  type="datetime-local"
                  value={effectiveScheduledInput}
                  min={minDateInput || undefined}
                  onChange={(e) => setScheduledInput(e.target.value)}
                  disabled={submittingAction !== "idle"}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {SCHEDULE_PRESETS.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      disabled={submittingAction !== "idle"}
                      onClick={() =>
                        setScheduledInput(
                          toLocalDatetimeInputValue(getSchedulePresetDate(preset.key))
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

            <div>
              <label htmlFor={customCaptionId} className="mb-1.5 block text-sm font-medium">
                Caption tùy chỉnh (tùy chọn)
              </label>
              <textarea
                id={customCaptionId}
                rows={2}
                value={customCaption}
                onChange={(e) => setCustomCaption(e.target.value)}
                placeholder="Để trống để dùng tự động Caption + CTA từ Content Kit đã chọn (hệ thống luôn giữ link tiếp thị)."
                disabled={submittingAction !== "idle"}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base md:text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                disabled={
                  !selectedCampaign ||
                  !selectedContent ||
                  !activeShortUrl ||
                  submittingAction !== "idle"
                }
              >
                {submittingAction === "schedule" ? (
                  <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />
                ) : (
                  <CalendarClock size={16} aria-hidden="true" />
                )}
                {submittingAction === "schedule"
                  ? "Đang lưu lịch…"
                  : "Đặt lịch đăng tự động"}
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={
                  !selectedCampaign ||
                  !selectedContent ||
                  !activeShortUrl ||
                  submittingAction !== "idle"
                }
                onClick={() => void handlePostNowFromComposer()}
              >
                {submittingAction === "post_now" ? (
                  <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />
                ) : (
                  <Send size={16} aria-hidden="true" />
                )}
                {submittingAction === "post_now"
                  ? "Đang gửi lên Telegram…"
                  : "Đăng ngay lên Telegram"}
              </Button>

              {!activeShortUrl && selectedCampaign && (
                <span className="text-xs text-muted-foreground">
                  Hãy bấm “Tạo link tiếp thị ngay” ở trên để mở khóa đặt lịch & đăng bài.
                </span>
              )}
            </div>

            {composerFeedback.text && (
              <p
                role={composerFeedback.kind === "error" ? "alert" : "status"}
                className={`rounded-lg border px-3 py-2 text-sm ${
                  composerFeedback.kind === "error"
                    ? "border-red-200 bg-red-50 text-red-700"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800"
                }`}
              >
                {composerFeedback.text}
              </p>
            )}
          </form>
        )}
      </section>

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
          emptyMessage="Chưa có lịch đăng nào ở trạng thái này. Hãy chọn chiến dịch và Content Kit ở khung phía trên để đặt lịch hoặc đăng ngay."
          onSendNow={(id) => void handlePatch(id, "send_now")}
          onCancel={(id) => void handlePatch(id, "cancel")}
          onDelete={(id) => void handleDelete(id)}
        />
      </section>
    </div>
  );
}
