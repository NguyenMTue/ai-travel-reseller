"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  PlusCircle,
  Trash2,
  Video,
} from "lucide-react";
import type { AdminTikTokTestLink } from "@/src/lib/tiktok/admin-test-links";
import { formatDateTimeVN } from "@/src/lib/format-vn";

interface CampaignOption {
  id: string;
  name: string;
}

export function AdminTikTokTestLinksManager({
  initialLinks,
  campaigns,
  preview = false,
}: {
  initialLinks: AdminTikTokTestLink[];
  campaigns: CampaignOption[];
  preview?: boolean;
}) {
  const [links, setLinks] = useState<AdminTikTokTestLink[]>(initialLinks);
  const [tiktokUrl, setTiktokUrl] = useState("");
  const [label, setLabel] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!tiktokUrl.trim()) {
      setError("Vui lòng nhập đường dẫn video TikTok.");
      return;
    }

    if (preview) {
      const trimmedUrl = tiktokUrl.trim();
      const matchedCampaign = campaigns.find((c) => c.id === campaignId);
      const videoIdMatch = trimmedUrl.match(/\/video\/(\d+)/i);
      const localItem: AdminTikTokTestLink = {
        id: `preview-tt-${Date.now()}`,
        tiktokUrl: trimmedUrl,
        normalizedUrl: trimmedUrl.split(/[?#]/)[0].toLowerCase().replace(/\/+$/, ""),
        videoId: videoIdMatch?.[1] || "7440000000000000000",
        label: label.trim() || "Video TikTok Test (Preview)",
        note: note.trim() || null,
        campaignId: campaignId || null,
        campaignName: matchedCampaign?.name || null,
        addedByName: "Super Admin (Demo)",
        createdAt: new Date().toISOString(),
      };
      setLinks((prev) => [localItem, ...prev]);
      setTiktokUrl("");
      setLabel("");
      setNote("");
      setSuccess("Đã thêm link TikTok test mô phỏng (Preview Mode).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/tiktok-test-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tiktokUrl: tiktokUrl.trim(),
          label: label.trim() || undefined,
          note: note.trim() || undefined,
          campaignId: campaignId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setError(json.error || "Không thể thêm link TikTok test.");
        return;
      }

      setLinks((prev) => [json.data as AdminTikTokTestLink, ...prev]);
      setTiktokUrl("");
      setLabel("");
      setNote("");
      setSuccess(json.message || "Đã thêm link TikTok test thành công!");
    } catch {
      setError("Lỗi kết nối máy chủ khi lưu link TikTok test.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    setSuccess(null);
    if (preview) {
      setLinks((prev) => prev.filter((item) => item.id !== id));
      setSuccess("Đã xóa link TikTok test khỏi danh sách mô phỏng.");
      return;
    }
    setDeletingId(id);
    try {
      const res = await fetch(
        `/api/admin/tiktok-test-links?id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Không thể xóa link TikTok test.");
        return;
      }
      setLinks((prev) => prev.filter((item) => item.id !== id));
      setSuccess("Đã xóa link TikTok test khỏi danh sách.");
    } catch {
      setError("Lỗi kết nối máy chủ khi xóa link TikTok test.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCopy(url: string, id: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
          <Video className="w-4 h-4" />
          <span>Quản lý Link TikTok Test</span>
        </div>
        <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
          Link TikTok Test Cho Người Kiểm Thử
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground max-w-3xl">
          Thêm bất kỳ link video TikTok nào tại đây để Reseller hoặc QA/Tester chọn dùng ngay khi nộp link ở chiến dịch mà không cần tự quay hay đăng tải video mới lên TikTok. Các link trong danh sách này sẽ được hệ thống tự động đối soát khớp 100%.
        </p>
      </div>

      {/* Form thêm link */}
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-border bg-white p-5 sm:p-6 shadow-xs space-y-4"
      >
        <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
          <PlusCircle className="w-4 h-4 text-primary" />
          <span>Thêm Link TikTok Test Mới</span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label
              htmlFor="admin-tiktok-url"
              className="block text-xs font-medium text-foreground mb-1.5"
            >
              Link TikTok *
            </label>
            <input
              id="admin-tiktok-url"
              type="url"
              required
              value={tiktokUrl}
              onChange={(e) => setTiktokUrl(e.target.value)}
              placeholder="https://www.tiktok.com/@username/video/... hoặc https://vt.tiktok.com/..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-base md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <div>
            <label
              htmlFor="admin-tiktok-label"
              className="block text-xs font-medium text-foreground mb-1.5"
            >
              Nhãn hiển thị
            </label>
            <input
              id="admin-tiktok-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="VD: Video test Ngũ Hành Sơn"
              maxLength={120}
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-base md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <div>
            <label
              htmlFor="admin-tiktok-campaign"
              className="block text-xs font-medium text-foreground mb-1.5"
            >
              Chiến dịch áp dụng
            </label>
            <select
              id="admin-tiktok-campaign"
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-base md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">Tất cả chiến dịch (Toàn hệ thống)</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="admin-tiktok-note"
              className="block text-xs font-medium text-foreground mb-1.5"
            >
              Ghi chú cho người test
            </label>
            <input
              id="admin-tiktok-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Link dùng kiểm thử luồng đối soát & tính điểm cho QA/Reseller"
              maxLength={240}
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-base md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700 font-medium">
            {success}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <PlusCircle className="w-4 h-4" />
            )}
            <span>{submitting ? "Đang lưu…" : "Thêm Link TikTok Test"}</span>
          </button>
        </div>
      </form>

      {/* Danh sách link đã lưu */}
      <div className="rounded-2xl border border-border bg-white p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-foreground">
            Danh sách Link TikTok Test ({links.length})
          </h2>
        </div>

        {links.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
            Chưa có link TikTok test nào. Hãy thêm ít nhất 1 link bên trên để Reseller/Tester bấm chọn nhanh khi kiểm thử.
          </div>
        ) : (
          <div className="space-y-3">
            {links.map((item) => (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-background/60 p-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-foreground">
                      {item.label}
                    </span>
                    <span className="inline-flex items-center rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-primary border border-primary/20">
                      {item.campaignName || "Toàn hệ thống"}
                    </span>
                  </div>

                  <a
                    href={item.tiktokUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline break-all"
                  >
                    <span>{item.tiktokUrl}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>

                  {item.note && (
                    <p className="text-xs text-muted-foreground">{item.note}</p>
                  )}

                  <p className="text-[11px] text-muted-foreground">
                    Thêm bởi {item.addedByName || "Super Admin"} •{" "}
                    {formatDateTimeVN(item.createdAt)}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopy(item.tiktokUrl, item.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Đã copy</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy link</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    disabled={deletingId === item.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                  >
                    {deletingId === item.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Xóa</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
