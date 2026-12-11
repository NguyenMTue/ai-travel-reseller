"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  ArrowUp,
  Bot,
  LoaderCircle,
  MessageCircle,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { formatPrice } from "@/src/lib/storefront/format";
import type { StorefrontPrice } from "@/src/lib/storefront/pricing";
import type { StorefrontData, StorefrontPackage } from "@/src/lib/storefront/types";

type ChatMessageItem = {
  id: string;
  role: "user" | "assistant";
  content: string;
  readyToBook?: boolean;
};

type StorefrontChatBubbleProps = {
  data: StorefrontData;
  selectedPackage?: StorefrontPackage;
  price: StorefrontPrice;
  isBookingOpen: boolean;
  isOpen: boolean;
  onToggle: (open: boolean) => void;
  onOpenBooking: () => void;
};

const QUICK_QUESTIONS = [
  "Vé này bao gồm những gì?",
  "Giá vé người lớn & trẻ em bao nhiêu?",
  "Chính sách hủy vé & cách vào cổng?",
  "Thanh toán xong nhận vé ở đâu?",
] as const;

export function StorefrontChatBubble({
  data,
  selectedPackage,
  price,
  isBookingOpen,
  isOpen,
  onToggle,
  onOpenBooking,
}: StorefrontChatBubbleProps) {
  const titleId = useId();
  const inputId = useId();

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [lastFailedQuestion, setLastFailedQuestion] = useState("");

  const feedRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const msgSeqRef = useRef(0);

  const activeTicketName = selectedPackage?.name ?? data.product.name;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const feed = feedRef.current;
    if (feed) {
      feed.scrollTo({
        top: feed.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    }
  }, [isOpen, messages, pending]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, 50);
    return () => clearTimeout(timer);
  }, [isOpen]);

  async function sendQuestion(rawText: string) {
    const question = rawText.trim();
    if (!question || busyRef.current) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Bạn đang ngoại tuyến. Vui lòng kết nối mạng rồi gửi lại câu hỏi.");
      setLastFailedQuestion(question);
      return;
    }

    if (question.length > 2_000) {
      setError("Câu hỏi tối đa 2.000 ký tự.");
      return;
    }

    busyRef.current = true;
    setPending(true);
    setError("");
    setLastFailedQuestion("");
    setInput("");

    const history = messages.slice(-12).map(({ role, content }) => ({
      role,
      content,
    }));

    msgSeqRef.current += 1;
    const userMsgId = `u-${msgSeqRef.current}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: question },
    ]);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), 35_000);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: question,
          conversation_history: history,
          storefront_context: {
            merchant_slug: data.merchant.slug,
            product_slug: data.product.slug,
            selected_package_id: selectedPackage?.id ?? null,
            ref_code: data.tracking?.refCode ?? null,
            campaign_id: data.campaign?.id ?? null,
            product_id: data.product.id,
          },
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        reply?: unknown;
        ready_to_book?: unknown;
        error?: unknown;
      } | null;

      if (!response.ok || typeof body?.reply !== "string" || !body.reply.trim()) {
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : "Trợ lý AI đang bận. Vui lòng thử gửi lại câu hỏi.",
        );
      }

      msgSeqRef.current += 1;
      const botMsgId = `a-${msgSeqRef.current}`;
      setMessages((prev) => [
        ...prev,
        {
          id: botMsgId,
          role: "assistant",
          content: body.reply as string,
          readyToBook: Boolean(body.ready_to_book),
        },
      ]);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Hết thời gian phản hồi. Vui lòng thử gửi lại.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Không thể kết nối trợ lý AI lúc này.",
        );
      }
      setLastFailedQuestion(question);
    } finally {
      clearTimeout(timeoutId);
      busyRef.current = false;
      setPending(false);
    }
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    void sendQuestion(input);
  }

  function handleResetConversation() {
    abortRef.current?.abort();
    busyRef.current = false;
    setPending(false);
    setMessages([]);
    setError("");
    setLastFailedQuestion("");
  }

  const popoverBottomClass = isBookingOpen
    ? "bottom-4 sm:bottom-[5.5rem]"
    : "bottom-[calc(9.5rem+env(safe-area-inset-bottom))] md:bottom-[5.5rem]";

  const launcherBottomClass = isBookingOpen
    ? "hidden sm:inline-flex sm:bottom-6"
    : "inline-flex bottom-[calc(5.75rem+env(safe-area-inset-bottom))] md:bottom-6";

  return (
    <>
      {isOpen && (
        <section
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onToggle(false);
            }
          }}
          className={`fixed right-4 left-4 z-[60] flex max-h-[min(72dvh,520px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:left-auto sm:w-[390px] md:right-6 ${popoverBottomClass}`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-start justify-between gap-2 bg-[#204e4c] px-4 py-3 text-white">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-white/15">
                  <Bot aria-hidden="true" className="size-3.5" />
                </span>
                <h2 id={titleId} className="truncate text-sm font-bold">
                  Trợ lý AI tư vấn vé
                </h2>
              </div>
              <p className="mt-1 truncate text-xs text-emerald-100/95">
                {activeTicketName} · {formatPrice(price.finalPrice)} ₫
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  aria-label="Cuộc trò chuyện mới"
                  title="Cuộc trò chuyện mới"
                  onClick={handleResetConversation}
                  className="inline-flex size-8 items-center justify-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
                >
                  <RotateCcw aria-hidden="true" className="size-4" />
                </button>
              )}
              <button
                type="button"
                aria-label="Thu gọn trợ lý AI"
                onClick={() => onToggle(false)}
                className="inline-flex size-8 items-center justify-center rounded-lg text-white/90 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div
            ref={feedRef}
            className="flex-1 space-y-3 overflow-y-auto overscroll-contain bg-[#faf9f5] px-3.5 py-3 text-sm"
          >
            {/* Welcome Card */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-3 text-slate-700 shadow-2xs">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#204e4c]">
                <Sparkles aria-hidden="true" className="size-3.5" />
                Hỏi nhanh trước khi đặt vé
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Xin chào! Em hỗ trợ thông tin trực tiếp cho vé{" "}
                <strong className="text-slate-900">{activeTicketName}</strong> của{" "}
                <strong className="text-slate-900">{data.merchant.name}</strong>. Anh/chị muốn kiểm tra quyền lợi, giá trẻ em, chính sách hủy vé hay cách nhận vé?
              </p>
            </div>

            {messages.length === 0 && (
              <div className="flex flex-wrap gap-1.5" aria-label="Câu hỏi gợi ý">
                {QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={pending}
                    onClick={() => void sendQuestion(q)}
                    className="rounded-full border border-[#204e4c]/25 bg-white px-3 py-1.5 text-left text-xs font-medium text-[#204e4c] transition-colors hover:border-[#204e4c] hover:bg-emerald-50 disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed sm:text-[13px] ${
                    msg.role === "user"
                      ? "rounded-br-sm bg-[#204e4c] text-white"
                      : "rounded-bl-sm border border-slate-200 bg-white text-slate-800 shadow-2xs"
                  }`}
                >
                  {msg.content}
                </div>
                {msg.role === "assistant" && msg.readyToBook && !isBookingOpen && (
                  <button
                    type="button"
                    onClick={onOpenBooking}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-xl bg-[#bd6840] px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-[#a85934]"
                  >
                    Đặt vé ngay
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                  </button>
                )}
              </div>
            ))}

            {pending && (
              <div className="flex items-start">
                <div
                  role="status"
                  className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"
                >
                  <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin text-[#204e4c]" />
                  <span>Đang kiểm tra thông tin vé…</span>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
              >
                <p>{error}</p>
                {lastFailedQuestion && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void sendQuestion(lastFailedQuestion)}
                    className="mt-1 font-semibold underline hover:text-rose-950"
                  >
                    Thử gửi lại
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={handleFormSubmit}
            className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5"
          >
            <label htmlFor={inputId} className="sr-only">
              Đặt câu hỏi về vé sắp đặt
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              value={input}
              maxLength={2000}
              disabled={pending}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Hỏi về giá trẻ em, giờ mở cổng, hủy vé…"
              className="min-h-10 min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-[16px] text-slate-900 placeholder:text-slate-400 focus:border-[#204e4c] focus:bg-white focus:outline-none sm:text-sm"
            />
            <button
              type="submit"
              disabled={pending || !input.trim()}
              aria-label="Gửi câu hỏi"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#204e4c] text-white transition-colors hover:bg-[#193e3c] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ArrowUp aria-hidden="true" className="size-4" />
            </button>
          </form>
        </section>
      )}

      {/* Fixed Floating Launcher Bubble */}
      <button
        type="button"
        aria-label={isOpen ? "Đóng trợ lý AI" : "Hỏi AI về vé sắp đặt"}
        aria-expanded={isOpen}
        onClick={() => onToggle(!isOpen)}
        className={`fixed right-4 z-[60] min-h-12 items-center gap-2 rounded-full bg-[#204e4c] px-4 py-3 text-sm font-semibold text-white shadow-xl ring-2 ring-white transition-transform hover:scale-[1.02] hover:bg-[#193e3c] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#204e4c] md:right-6 ${launcherBottomClass}`}
      >
        <span className="relative inline-flex items-center justify-center">
          {isOpen ? (
            <X aria-hidden="true" className="size-5" />
          ) : (
            <MessageCircle aria-hidden="true" className="size-5" />
          )}
          {!isOpen && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-400 ring-2 ring-[#204e4c]"
            />
          )}
        </span>
        <span>{isOpen ? "Đóng chat" : "Hỏi AI về vé"}</span>
      </button>
    </>
  );
}
