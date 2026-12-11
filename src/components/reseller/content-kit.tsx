"use client";

import { useId, useRef, useState } from "react";
import { Copy, Check, Download, Film, LoaderCircle, Send, Sparkles } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { VideoPlayer } from "@/src/components/video-player";
import { playableVideoUrl, videoFilename } from "@/src/lib/video-delivery";
import { VideoPostingTipsModal } from "@/src/components/merchant/video-posting-tips-modal";
import {
  TikTokSubmissionForm,
  computeClientFingerprintTag,
} from "./tiktok-submission-form";
import { FeedNotice } from "./feed-states";
import {
  getVideoSourceBadgeLabel,
  isMerchantUploadedVideo,
  personas,
  type Persona,
  type ContentVariant,
} from "@/src/lib/reseller/content-kit";
import { dataFailureDescriptions, type DataFailureKind } from "@/src/lib/reseller/data-failure";
import { FeedRetry } from "./campaign-feed";
import { useTrackingScope } from "./tracking-scope";
import { prepareCtaWithLink, trackingScopeKey, trackingUrlAudience } from "@/src/lib/reseller/tracking-cta";
import { TelegramAutoPostPanel } from "./telegram-auto-post-panel";

function CopyField({ label, value }: { label: string; value: string | null }) {
  const id = useId();
  const [state, setState] = useState<"idle" | "pending" | "success" | "error">("idle");
  const manual = useRef<HTMLTextAreaElement>(null);
  const writing = useRef(false);
  const hasText = Boolean(value?.trim());
  async function copy() {
    if (!hasText || value === null || writing.current) return;
    writing.current = true;
    setState("pending");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setState("success");
    } catch { setState("error"); }
    finally { writing.current = false; }
  }
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-border bg-white p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 id={id} className="text-base font-medium">{label}</h3>
        <Button type="button" size="sm" variant="outline" onClick={copy} disabled={!hasText || state === "pending"}>
          {state === "pending" ? <LoaderCircle className="animate-spin" aria-hidden /> : state === "success" ? <Check aria-hidden /> : <Copy aria-hidden />}
          Copy {label}
        </Button>
      </div>
      <div data-testid={`content-${label.toLowerCase()}`} className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
        {hasText ? value : `Chưa có ${label}.`}
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="mt-3 text-xs text-primary">
        {state === "pending" ? `Đang sao chép ${label}…` : state === "success" ? `Đã sao chép ${label}.` : ""}
      </div>
      {state === "error" && (
        <div className="mt-3">
          <p role="alert" className="text-sm text-[var(--danger)]">Không thể sao chép {label}. Bạn có thể sao chép thủ công bên dưới.</p>
          <label htmlFor={`${id}-manual`} className="mb-2 mt-3 block text-xs">Sao chép thủ công {label}</label>
          <textarea id={`${id}-manual`} ref={manual} value={value ?? ""} readOnly rows={5}
            className="w-full min-w-0 rounded-lg border border-border bg-background p-3 text-base md:text-sm"
            aria-describedby={`${id}-help`} onFocus={(event) => event.currentTarget.select()} />
          <div id={`${id}-help`} className="my-3 text-xs text-muted-foreground">Chọn nội dung rồi nhấn Ctrl+C hoặc dùng lệnh Sao chép của thiết bị.</div>
          <Button type="button" size="sm" variant="secondary" onClick={() => { manual.current?.focus(); manual.current?.select(); }}>Chọn nội dung {label}</Button>
        </div>
      )}
    </section>
  );
}

function CopyCtaWithLink({ cta }: { cta: string | null }) {
  const { scope, link } = useTrackingScope();
  const prepared = prepareCtaWithLink(cta, link, scope);
  if (prepared.status !== "ready") return <section className="rounded-xl border border-border bg-secondary p-4 sm:p-5" aria-label="CTA kèm link">
    <h3 className="mb-3 font-medium">CTA kèm link</h3><p className="mb-4 text-sm">{prepared.message}</p>
    <Button type="button" size="sm" variant="outline" disabled>Copy CTA kèm link</Button>
  </section>;
  return <div>
    {link && trackingUrlAudience(link.shortUrl) === "local" && <p role="note" className="mb-3 text-sm">Link localhost/mạng nội bộ chỉ dùng kiểm thử local, chưa dùng để chia sẻ công khai.</p>}
    <CopyField key={`${scope ? trackingScopeKey(scope) : ""}:${prepared.value}`} label="CTA kèm link" value={prepared.value} />
    <p className="mt-2 text-xs text-muted-foreground">Chỉ thay [LINK_MUA_VE] trong bản sao. CTA gốc được giữ nguyên.</p>
  </div>;
}

function PostingTipsAction() {
  const [isOpen, setIsOpen] = useState(false);
  return <>
    <Button type="button" variant="outline" className="mt-3 min-h-11" onClick={() => setIsOpen(true)}>
      Mẹo đăng video hiệu quả
    </Button>
    <VideoPostingTipsModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
  </>;
}

export function ContentKit({ variants, contentStatus, contentReason, campaignId, campaignName, productId, preview = false }: {
  variants: ContentVariant[]; contentStatus: "blocked" | "ready" | "error"; contentReason?: DataFailureKind;
  campaignId: string; campaignName?: string; productId: string | null; preview?: boolean;
}) {
  const initialPersona: Persona = (variants.find((v) => v.persona === "local-guide")?.persona
    ?? variants[0]?.persona
    ?? "local-guide");
  const [persona, setPersona] = useState<Persona>(initialPersona);
  const [variantId, setVariantId] = useState("");
  const selectId = useId();
  const available = contentStatus === "ready" ? variants.filter((variant) => variant.persona === persona) : [];
  const selected = available.find((variant) => variant.id === variantId) ?? available[0];
  const { link } = useTrackingScope();
  const [telegramState, setTelegramState] = useState<"idle" | "pending" | "success" | "error">("idle");
  const [telegramMessage, setTelegramMessage] = useState("");
  const posting = useRef(false);

  const personaCountMap = new Map<Persona, number>();
  for (const v of variants) {
    personaCountMap.set(v.persona, (personaCountMap.get(v.persona) || 0) + 1);
  }

  async function postToTelegram() {
    if (!selected || !link || !productId || posting.current) return;
    posting.current = true;
    setTelegramState("pending");
    setTelegramMessage("");
    try {
      const response = await fetch("/api/reseller/telegram/post", {
        method: "POST", credentials: "same-origin", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentId: selected.id,
          campaignId,
          productId,
          mediaMode: "auto",
        }),
      });
      const body: unknown = await response.json();
      if (!response.ok || !body || typeof body !== "object" || !("message" in body) || typeof body.message !== "string") {
        throw new Error(body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error : "Chưa thể đăng bài lên Telegram.");
      }
      setTelegramState("success");
      setTelegramMessage(body.message);
    } catch (error) {
      setTelegramState("error");
      setTelegramMessage(error instanceof Error ? error.message : "Chưa xác định được kết quả gửi. Vui lòng kiểm tra kênh Telegram trước khi thử lại.");
    } finally { posting.current = false; }
  }
  return (
    <section aria-labelledby="content-kit-heading" className="mt-8 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="content-kit-heading" className="text-2xl [font-family:var(--font-display)]">Content Kit</h2>
        {variants.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800 border border-emerald-200">
            ✨ {variants.length} nội dung đã duyệt
          </span>
        )}
      </div>

      <div role="group" aria-label="Chọn persona" className="my-5 flex flex-wrap gap-2">
        {personas.map((option) => {
          const count = personaCountMap.get(option.id) || 0;
          return (
            <Button
              key={option.id}
              type="button"
              aria-pressed={persona === option.id}
              variant={persona === option.id ? "default" : "outline"}
              onClick={() => {
                setPersona(option.id);
                setVariantId("");
              }}
              className="gap-1.5"
            >
              <span>{option.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[11px] font-bold ${
                  persona === option.id
                    ? "bg-white/20 text-white"
                    : count > 0
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {count}
              </span>
            </Button>
          );
        })}
      </div>
      {contentStatus === "blocked" ? (
        <FeedNotice title="Nội dung đang chờ xác nhận quyền hiển thị"
          description="Chưa xác nhận status duyệt, giá trị persona và quyền xem nội dung chung/riêng. Content Kit và Copy sẽ khả dụng khi BE1/BE3 chốt contract; chưa đọc hoặc công bố contents." />
      ) : contentStatus === "error" ? (
        <FeedNotice title="Chưa thể tải Content Kit" description={dataFailureDescriptions[contentReason ?? "query"]}><FeedRetry /></FeedNotice>
      ) : variants.length === 0 ? (
        <FeedNotice title="Chưa có nội dung đủ điều kiện"
          description="Chưa có nội dung đã công bố phù hợp với chiến dịch và quyền truy cập của bạn trong bốn persona này." />
      ) : !selected ? (
        <div className="rounded-xl border border-border bg-white p-6 text-center">
          <p className="text-sm font-medium mb-3">Nhóm đối tượng (Persona) này chưa có nội dung được duyệt.</p>
          {variants.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={() => {
                const firstWithContent = variants[0]?.persona;
                if (firstWithContent) {
                  setPersona(firstWithContent);
                  setVariantId("");
                }
              }}
            >
              Xem nhóm có sẵn ({personas.find((p) => p.id === variants[0]?.persona)?.label})
            </Button>
          )}
        </div>
      ) : (
        <>
          {(["hook", "script", "caption", "cta"] as const).some((field) => selected[field]?.includes("[LINK_MUA_VE]")) && (
            <p role="note" className="mb-4 rounded-lg border border-border bg-secondary p-3 text-sm">
              Nội dung còn [LINK_MUA_VE]. Bạn cần bổ sung link tiếp thị trước khi đăng.
            </p>
          )}
          <div className="mb-5 max-w-sm">
            <label htmlFor={selectId} className="mb-2 block text-sm">Biến thể</label>
            <select id={selectId} className="w-full text-base md:text-sm" value={selected.id} onChange={(event) => setVariantId(event.target.value)}>
              {available.map((variant, index) => <option key={variant.id} value={variant.id}>Biến thể {index + 1}</option>)}
            </select>
          </div>
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <div>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-white px-3.5 py-2.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                    isMerchantUploadedVideo(selected.videoUrl, selected.script)
                      ? "bg-sky-100 text-sky-800 border border-sky-200"
                      : "bg-purple-100 text-purple-800 border border-purple-200"
                  }`}
                >
                  {isMerchantUploadedVideo(selected.videoUrl, selected.script) ? (
                    <Film size={13} aria-hidden="true" />
                  ) : (
                    <Sparkles size={13} aria-hidden="true" />
                  )}
                  {getVideoSourceBadgeLabel(selected.videoUrl, selected.script)}
                </span>
                {playableVideoUrl(selected.videoUrl) ? (
                  <Button asChild size="sm" variant="outline">
                    <a
                      href={playableVideoUrl(selected.videoUrl)!}
                      download={videoFilename(
                        campaignName || `video-${campaignId}`,
                        selected.id
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Download size={14} aria-hidden="true" />
                      Tải video xuống
                    </a>
                  </Button>
                ) : null}
              </div>
              <VideoPlayer videoId={selected.id} videoUrl={selected.videoUrl} title={campaignName || `Video chiến dịch ${campaignId}`} />
              <PostingTipsAction key={`${campaignId}:${selected.id}`} />
            </div>
            {(["hook", "script", "caption", "cta"] as const).map((field) => {
              let fieldValue = selected[field];
              if (field === "caption" && fieldValue?.trim()) {
                const tag = computeClientFingerprintTag(selected.id, campaignId);
                if (!/#tl_[a-z0-9]+/i.test(fieldValue)) {
                  fieldValue = `${fieldValue.trim()} ${tag}`;
                }
              }
              return (
                <CopyField
                  key={`${selected.id}-${field}`}
                  label={field === "cta" ? "CTA" : field.charAt(0).toUpperCase() + field.slice(1)}
                  value={fieldValue}
                />
              );
            })}
            <CopyCtaWithLink key={selected.id} cta={selected.cta} />
          </div>
          <section className="mt-5 rounded-xl border border-border bg-white p-4 sm:p-5" aria-label="Đăng lên Telegram">
            <h3 className="font-medium">Đăng lên kênh Telegram của nền tảng</h3>
            <p className="mt-2 text-sm text-muted-foreground">Bài đăng tự động đính kèm video/ảnh bìa (nếu có), caption, CTA và link tiếp thị của bạn.</p>
            {!productId && <p role="note" className="mt-3 text-sm">Chiến dịch chưa liên kết sản phẩm hợp lệ.</p>}
            {!link && productId && <p role="note" className="mt-3 text-sm">Tạo link tiếp thị trước khi đăng để ghi nhận hoa hồng.</p>}
            {preview && <p role="note" className="mt-3 text-sm">Bản xem trước không gửi bài thật.</p>}
            <Button type="button" className="mt-4" onClick={postToTelegram}
              disabled={preview || !productId || !link || telegramState === "pending" || telegramState === "success"}>
              {telegramState === "pending" ? <LoaderCircle className="animate-spin" aria-hidden /> : <Send aria-hidden />}
              {telegramState === "pending" ? "Đang đăng…" : telegramState === "success" ? "Đã đăng" : "Đăng lên Telegram"}
            </Button>
            {telegramMessage && <p role={telegramState === "error" ? "alert" : "status"} className="mt-3 text-sm">{telegramMessage}</p>}
          </section>
          <TelegramAutoPostPanel
            contentId={selected.id}
            campaignId={campaignId}
            productId={productId}
            videoUrl={selected.videoUrl}
            hasAffiliateLink={Boolean(link)}
            preview={preview}
          />
        </>
      )}
      <TikTokSubmissionForm
        campaignId={campaignId}
        contentId={selected?.id ?? variants[0]?.id}
        contentHook={selected?.hook ?? variants[0]?.hook}
        campaignName={campaignName}
        className="mt-5"
      />
    </section>
  );
}
