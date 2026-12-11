"use client";

import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  Image as ImageIcon,
  LoaderCircle,
  Send,
  Trash2,
  XCircle,
} from "lucide-react";
import { Button } from "@/src/components/ui/button";

export type TelegramMediaMode = "auto" | "video" | "photo" | "text";
export type TelegramDeliveryType = "video" | "photo" | "text";
export type TelegramScheduleStatus =
  | "scheduled"
  | "processing"
  | "sent"
  | "failed"
  | "cancelled";

export interface TelegramScheduleRecord {
  id: string;
  campaignId: string;
  campaignName: string | null;
  productId: string;
  contentId: string;
  contentHook: string | null;
  contentPersona: string | null;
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
}

const STATUS_META: Record<
  TelegramScheduleStatus,
  { label: string; badgeClass: string }
> = {
  scheduled: {
    label: "Chờ đăng",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  processing: {
    label: "Đang gửi",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-800",
  },
  sent: {
    label: "Đã đăng",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  failed: {
    label: "Thất bại",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
  },
  cancelled: {
    label: "Đã hủy",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

export const MEDIA_MODE_LABELS: Record<TelegramMediaMode, string> = {
  auto: "Tự động (Video → Ảnh → Văn bản)",
  video: "Video",
  photo: "Ảnh bìa",
  text: "Chỉ văn bản",
};

const DELIVERY_LABELS: Record<TelegramDeliveryType, string> = {
  video: "Đã gửi Video",
  photo: "Đã gửi Ảnh bìa",
  text: "Đã gửi Văn bản",
};

export function formatScheduleDateTime(iso: string | null | undefined): string {
  if (!iso) return "Chưa rõ";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(parsed);
}

function DeliveryIcon({ type }: { type: TelegramDeliveryType | TelegramMediaMode }) {
  if (type === "video") return <Film size={13} aria-hidden="true" />;
  if (type === "photo") return <ImageIcon size={13} aria-hidden="true" />;
  return <FileText size={13} aria-hidden="true" />;
}

export function TelegramScheduleList({
  items,
  busyId,
  showCampaignMeta = false,
  emptyMessage = "Chưa có lịch đăng tự động nào.",
  onSendNow,
  onCancel,
  onDelete,
}: {
  items: TelegramScheduleRecord[];
  busyId: string | null;
  showCampaignMeta?: boolean;
  emptyMessage?: string;
  onSendNow: (id: string) => void;
  onCancel: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border bg-secondary/40 px-4 py-5 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </p>
    );
  }

  return (
    <ul className="space-y-3" aria-label="Danh sách lịch đăng Telegram">
      {items.map((item) => {
        const statusMeta = STATUS_META[item.status] ?? STATUS_META.scheduled;
        const isBusy = busyId === item.id;
        const channelLabel =
          item.resolvedChannelId ||
          item.targetChannelId ||
          "Kênh nền tảng mặc định";
        const canSendNow =
          item.status === "scheduled" ||
          item.status === "failed" ||
          item.status === "cancelled";
        const canCancel = item.status === "scheduled";
        const canDelete = item.status !== "processing";

        return (
          <li
            key={item.id}
            className="rounded-lg border border-border bg-background/40 p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
                  >
                    {item.status === "sent" ? (
                      <CheckCircle2 size={12} aria-hidden="true" />
                    ) : item.status === "failed" ? (
                      <AlertCircle size={12} aria-hidden="true" />
                    ) : item.status === "cancelled" ? (
                      <XCircle size={12} aria-hidden="true" />
                    ) : (
                      <Clock size={12} aria-hidden="true" />
                    )}
                    {statusMeta.label}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-white px-2.5 py-0.5 text-xs text-muted-foreground">
                    <DeliveryIcon type={item.deliveryType ?? item.mediaMode} />
                    {item.deliveryType
                      ? DELIVERY_LABELS[item.deliveryType]
                      : MEDIA_MODE_LABELS[item.mediaMode]}
                  </span>

                  {item.telegramMessageId !== null && (
                    <span className="text-xs text-muted-foreground">
                      Msg #{item.telegramMessageId}
                    </span>
                  )}
                </div>

                {showCampaignMeta && (
                  <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                    {item.campaignName || `Chiến dịch #${item.campaignId.slice(0, 8)}`}
                    {item.contentHook ? ` · ${item.contentHook}` : ""}
                  </p>
                )}

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Hẹn đăng: {formatScheduleDateTime(item.scheduledAt)}</span>
                  {item.sentAt && (
                    <span>Đã gửi lúc: {formatScheduleDateTime(item.sentAt)}</span>
                  )}
                  <span>Kênh: {channelLabel}</span>
                </div>

                {item.lastError && (
                  <p
                    role="alert"
                    className="mt-1 text-xs text-[var(--danger)] [overflow-wrap:anywhere]"
                  >
                    Lỗi: {item.lastError}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canSendNow && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => onSendNow(item.id)}
                  >
                    {isBusy ? (
                      <LoaderCircle className="animate-spin" size={14} aria-hidden="true" />
                    ) : (
                      <Send size={14} aria-hidden="true" />
                    )}
                    Đăng ngay
                  </Button>
                )}
                {canCancel && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => onCancel(item.id)}
                  >
                    <XCircle size={14} aria-hidden="true" />
                    Hủy lịch
                  </Button>
                )}
                {canDelete && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isBusy}
                    aria-label="Xóa lịch đăng"
                    onClick={() => onDelete(item.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    Xóa
                  </Button>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
