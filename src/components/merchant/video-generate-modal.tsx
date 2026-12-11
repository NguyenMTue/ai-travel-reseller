"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Sparkles,
  Upload,
  Video,
  X,
} from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { VideoPlayer } from "@/src/components/video-player";
import { playableVideoUrl } from "@/src/lib/video-delivery";
import { useDialogViewport } from "@/src/components/use-dialog-viewport";
import mobileStyles from "@/src/components/mobile-dialog.module.css";
import type { LibraryItem } from "@/src/lib/merchant/media-library";
import styles from "./video-generate-modal.module.css";

export interface CampaignOption {
  id: string;
  name: string;
  productId: string;
  productName: string;
  productSalePrice: number | null;
  targetLocation?: string | null;
  status?: string;
}

export type VideoCreationOption = "ai_engine" | "merchant_upload";

export interface GeneratedVideoData {
  content_id: string;
  campaign_id: string;
  product_id: string;
  video_url: string;
  status: string;
  persona?: string;
  aspect_ratio: string;
  duration_sec: number;
  hook: string;
  script: string;
  caption: string;
  cta: string;
  scenes_count?: number;
  created_at?: string;
  cost_breakdown?: {
    model_name: string;
    duration_seconds: number;
    input_tokens: number;
    output_tokens: number;
    cost_usd: number;
    cost_vnd: number;
    free_tier_components: {
      ffmpeg_compositor_cost: number;
      edge_tts_cost: number;
      total_free_savings_usd: number;
    };
    is_live_call: boolean;
    status_note?: string;
  };
}

export interface VideoGenerateModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedItem?: LibraryItem | null;
  selectedCampaign?: CampaignOption | null;
  initialCampaigns?: CampaignOption[];
  totalAssetsCount?: number;
  merchantId?: string;
  autoStart?: boolean;
  selectedItemIds?: string[];
  selectedItems?: LibraryItem[];
  initialCreationOption?: VideoCreationOption;
  onContentCreated?: (data: GeneratedVideoData) => void;
}

interface BlockedItem {
  field: string;
  reason: string;
  required_action: string;
}

interface ExistingVideoChoice {
  id: string;
  title: string;
  video_url: string;
  source: "public_videos" | "media_library";
}

const DEFAULT_PUBLIC_VIDEOS: ExistingVideoChoice[] = [
  {
    id: "local:ve-cap-treo-sun-world-ba-na-hills-1795748077872.mp4",
    title: "Video thực tế Sun World Bà Nà Hills 9:16 (Bản chuẩn)",
    video_url: "/videos/ve-cap-treo-sun-world-ba-na-hills-1795748077872.mp4",
    source: "public_videos",
  },
  {
    id: "local:ve-cap-treo-sun-world-ba-na-hills-1795746093632.mp4",
    title: "Video thực tế Cầu Vàng & Làng Pháp Bà Nà Hills",
    video_url: "/videos/ve-cap-treo-sun-world-ba-na-hills-1795746093632.mp4",
    source: "public_videos",
  },
  {
    id: "local:ve-cap-treo-sun-world-ba-na-hills-1795695911154.mp4",
    title: "Video thực tế Cáp treo & Toàn cảnh Bà Nà Hills",
    video_url: "/videos/ve-cap-treo-sun-world-ba-na-hills-1795695911154.mp4",
    source: "public_videos",
  },
];

type SafeJsonResult<T = Record<string, unknown>> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; rawText: string };

async function safeReadJson<T = Record<string, unknown>>(
  response: Response
): Promise<SafeJsonResult<T>> {
  let rawText = "";
  try {
    rawText = await response.text();
  } catch {
    return { ok: false, status: response.status, rawText: "" };
  }
  if (!rawText || !rawText.trim()) {
    return { ok: false, status: response.status, rawText: "" };
  }
  try {
    const data = JSON.parse(rawText) as T;
    if (!data || typeof data !== "object") {
      return { ok: false, status: response.status, rawText };
    }
    return { ok: true, status: response.status, data };
  } catch {
    return { ok: false, status: response.status, rawText };
  }
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function VideoGenerateModal(props: VideoGenerateModalProps) {
  return props.isOpen ? (
    <VideoGenerateSession
      key={`${props.selectedItem?.id ?? "new"}:${props.initialCreationOption ?? "ai_engine"}`}
      {...props}
    />
  ) : null;
}

function VideoGenerateSession({
  isOpen,
  onClose,
  selectedItem,
  selectedCampaign,
  initialCampaigns = [],
  totalAssetsCount,
  selectedItemIds = [],
  selectedItems = [],
  merchantId,
  initialCreationOption = "ai_engine",
  onContentCreated,
}: VideoGenerateModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useDialogViewport(dialogRef, isOpen);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const [creationOption, setCreationOption] = useState<VideoCreationOption>(
    initialCreationOption
  );

  const [campaigns, setCampaigns] = useState<CampaignOption[]>(initialCampaigns);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    selectedCampaign?.id || initialCampaigns[0]?.id || ""
  );
  const [loadingCampaigns, setLoadingCampaigns] = useState(
    initialCampaigns.length === 0
  );

  // Form parameters (Shared & Option 1)
  const [persona, setPersona] = useState("Local Guide");
  const [uploadPersona, setUploadPersona] = useState<
    "local_guide" | "family" | "foodie" | "budget_traveler"
  >("local_guide");
  const [durationSec, setDurationSec] = useState(35);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [allowSpatial, setAllowSpatial] = useState(true);
  const [authenticTip, setAuthenticTip] = useState(
    "Đi trước 8h30 sáng để trải nghiệm vắng khách, tận hưởng cảnh quan trọn vẹn nhất"
  );

  // Option 2 parameters (Merchant Uploads/Pushes Own Video)
  const [uploadSourceMode, setUploadSourceMode] = useState<"file" | "url_or_library">(
    "file"
  );
  const [selectedVideoFile, setSelectedVideoFile] = useState<File | null>(null);
  const [customVideoUrl, setCustomVideoUrl] = useState<string>("");
  const [existingVideos, setExistingVideos] = useState<ExistingVideoChoice[]>(
    DEFAULT_PUBLIC_VIDEOS
  );
  const [selectedExistingVideoUrl, setSelectedExistingVideoUrl] = useState<string>(
    DEFAULT_PUBLIC_VIDEOS[0]?.video_url || ""
  );
  const [videoTitle, setVideoTitle] = useState<string>("");
  const [autoApproveForReseller, setAutoApproveForReseller] = useState<boolean>(true);

  // Flow execution state
  const [mode, setMode] = useState<
    "config" | "generating" | "polling" | "ready" | "blocked" | "error"
  >("config");
  const [progress, setProgress] = useState(0);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [videoResult, setVideoResult] = useState<GeneratedVideoData | null>(null);
  const [actualRenderTimeSec, setActualRenderTimeSec] = useState<number | null>(null);
  const [blockedErrors, setBlockedErrors] = useState<BlockedItem[]>([]);
  const [errorMessage, setErrorMessage] = useState("");
  const [copied, setCopied] = useState(false);

  const renderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const cachedResultRef = useRef<GeneratedVideoData | null>(null);

  useEffect(() => {
    return () => {
      if (renderTimerRef.current) {
        clearTimeout(renderTimerRef.current);
      }
      pollAbortRef.current?.abort();
    };
  }, []);

  const activeCampaign =
    campaigns.find((c) => c.id === selectedCampaignId) ||
    selectedCampaign ||
    campaigns[0] ||
    null;

  // 1. Quản lý Dialog & Focus
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!isOpen) {
      if (dialog.open) dialog.close();
      return;
    }

    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const previousOverflow = document.body.style.overflow;
    const previousDocumentOverflow = document.documentElement.style.overflow;
    if (!dialog.open) dialog.showModal();
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousDocumentOverflow;
      if (dialog.open) dialog.close();
      restoreFocusRef.current?.focus();
    };
  }, [isOpen]);

  // 2. Tải danh sách chiến dịch của Merchant & danh sách video có sẵn khi mở modal
  useEffect(() => {
    if (!isOpen) return;

    let alive = true;
    const abort = new AbortController();

    const headers: Record<string, string> = {};
    if (merchantId) {
      headers["x-merchant-id"] = merchantId;
    }

    fetch("/api/merchant/campaigns", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      headers,
      signal: abort.signal,
    })
      .then(async (res) => {
        const parsed = await safeReadJson<{ success?: boolean; data?: CampaignOption[] }>(res);
        return parsed.ok ? parsed.data : null;
      })
      .then((res) => {
        if (!alive || !res) return;
        if (res.success && Array.isArray(res.data) && res.data.length > 0) {
          setCampaigns(res.data);
          const itemsToScan =
            selectedItems && selectedItems.length > 0
              ? selectedItems
              : selectedItem
              ? [selectedItem]
              : [];
          const isBaNaSelection = itemsToScan.some(
            (item) =>
              `${item.title || ""} ${(item.styleTags || []).join(" ")}`
                .toLowerCase()
                .includes("bà nà") ||
              `${item.title || ""} ${(item.styleTags || []).join(" ")}`
                .toLowerCase()
                .includes("cầu vàng") ||
              `${item.title || ""} ${(item.styleTags || []).join(" ")}`
                .toLowerCase()
                .includes("cáp treo") ||
              `${item.title || ""} ${(item.styleTags || []).join(" ")}`
                .toLowerCase()
                .includes("làng pháp") ||
              `${item.title || ""} ${(item.styleTags || []).join(" ")}`
                .toLowerCase()
                .includes("nhật thực")
          );

          const matchedCampaign = isBaNaSelection
            ? res.data.find((c: CampaignOption) =>
                (
                  c.name +
                  " " +
                  (c.targetLocation || "") +
                  " " +
                  c.productName
                )
                  .toLowerCase()
                  .includes("bà nà")
              )
            : null;

          const initialId =
            selectedCampaign?.id &&
            res.data.some((c: CampaignOption) => c.id === selectedCampaign.id)
              ? selectedCampaign.id
              : matchedCampaign
              ? matchedCampaign.id
              : res.data[0].id;
          setSelectedCampaignId(initialId);
        } else if (initialCampaigns.length > 0) {
          setCampaigns(initialCampaigns);
          setSelectedCampaignId(
            selectedCampaign?.id || initialCampaigns[0].id
          );
        } else {
          setCampaigns([]);
        }
      })
      .catch(() => {
        if (alive && initialCampaigns.length > 0) {
          setCampaigns(initialCampaigns);
          setSelectedCampaignId(
            selectedCampaign?.id || initialCampaigns[0].id
          );
        }
      })
      .finally(() => {
        if (alive) setLoadingCampaigns(false);
      });

    // Tải danh sách video có sẵn cho Option 2
    fetch("/api/merchant/video/upload", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      headers,
      signal: abort.signal,
    })
      .then(async (res) => {
        const parsed = await safeReadJson<{ success?: boolean; data?: ExistingVideoChoice[] }>(res);
        return parsed.ok ? parsed.data : null;
      })
      .then((res) => {
        if (!alive || !res) return;
        if (res.success && Array.isArray(res.data) && res.data.length > 0) {
          setExistingVideos(res.data);
          setSelectedExistingVideoUrl(res.data[0].video_url);
        }
      })
      .catch(() => {
        // Giữ danh sách DEFAULT_PUBLIC_VIDEOS
      });

    return () => {
      alive = false;
      abort.abort();
    };
  }, [isOpen]);

  // Reset form khi mở mới
  useEffect(() => {
    if (isOpen) {
      if (renderTimerRef.current) {
        clearTimeout(renderTimerRef.current);
        renderTimerRef.current = null;
      }
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      cachedResultRef.current = null;
      setCreationOption(initialCreationOption);
      setMode("config");
      setProgress(0);
      setCurrentStepIndex(0);
      setVideoResult(null);
      setBlockedErrors([]);
      setErrorMessage("");
      setCopied(false);
    }
  }, [isOpen, selectedItem, initialCreationOption]);

  function finishRenderSuccessfully(data: GeneratedVideoData, elapsedMs?: number) {
    if (renderTimerRef.current) {
      clearTimeout(renderTimerRef.current);
      renderTimerRef.current = null;
    }
    if (elapsedMs) {
      setActualRenderTimeSec(Math.max(1, Math.round(elapsedMs / 1000)));
    }
    setVideoResult(data);
    setProgress(100);
    setCurrentStepIndex(3);
    setMode("ready");
    onContentCreated?.(data);
  }

  function handleSkipWait() {
    if (renderTimerRef.current) {
      clearTimeout(renderTimerRef.current);
      renderTimerRef.current = null;
    }
    if (cachedResultRef.current) {
      finishRenderSuccessfully(cachedResultRef.current);
    }
  }

  // 3A. Option 1: Kích hoạt pipeline sinh video AI từ ảnh tư liệu
  async function handleStartGeneration() {
    if (!selectedCampaignId) {
      setErrorMessage("Vui lòng chọn chiến dịch mục tiêu.");
      setMode("error");
      return;
    }

    const campaign =
      campaigns.find((c) => c.id === selectedCampaignId) || activeCampaign;
    if (!campaign) {
      setErrorMessage("Không tìm thấy thông tin chiến dịch đã chọn.");
      setMode("error");
      return;
    }

    setMode("generating");
    setProgress(5);
    setElapsedSeconds(0);
    setErrorMessage("");
    cachedResultRef.current = null;

    const startTime = Date.now();

    function scheduleTick() {
      const nextDelay = 1000;

      const timer = setTimeout(() => {
        const elapsedMs = Date.now() - startTime;
        const elapsedSec = Math.floor(elapsedMs / 1000);
        setElapsedSeconds(elapsedSec);

        let targetPct = 5;
        if (elapsedSec < 10) {
          targetPct = 5 + Math.floor((elapsedSec / 10) * 15);
        } else if (elapsedSec < 40) {
          targetPct = 20 + Math.floor(((elapsedSec - 10) / 30) * 40);
        } else if (elapsedSec < 70) {
          targetPct = 60 + Math.floor(((elapsedSec - 40) / 30) * 28);
        } else {
          targetPct = Math.min(95, 88 + Math.floor(Math.min(elapsedSec - 70, 7)));
        }

        setProgress(targetPct);
        scheduleTick();
      }, nextDelay);

      renderTimerRef.current = timer;
    }

    scheduleTick();

    pollAbortRef.current?.abort();
    const pollAbort = new AbortController();
    pollAbortRef.current = pollAbort;

    function stopRenderTimer() {
      if (renderTimerRef.current) {
        clearTimeout(renderTimerRef.current);
        renderTimerRef.current = null;
      }
    }

    try {
      const payload = {
        async: true,
        campaign_id: campaign.id,
        product_id: campaign.productId,
        media_reference_ids:
          selectedItemIds && selectedItemIds.length > 0
            ? selectedItemIds
            : selectedItem
            ? [selectedItem.id]
            : [],
        target_platforms: ["TIKTOK", "INSTAGRAM_REELS"],
        persona,
        target_duration_sec: durationSec,
        authentic_tips: [
          authenticTip.trim() ||
            `Trải nghiệm thực tế chất lượng cao tại ${campaign.productName}`,
        ],
        allow_3d_spatial_effects: allowSpatial,
      };

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (merchantId) {
        headers["x-merchant-id"] = merchantId;
      }

      const response = await fetch("/api/merchant/video/generate", {
        method: "POST",
        headers,
        credentials: "same-origin",
        signal: pollAbort.signal,
        body: JSON.stringify(payload),
      });

      const parsed = await safeReadJson<{
        success?: boolean;
        data?: GeneratedVideoData;
        job_id?: string;
        content_id?: string;
        error?: string;
        missing_or_invalid_inputs?: BlockedItem[];
      }>(response);

      if (!parsed.ok) {
        stopRenderTimer();
        setMode("error");
        setErrorMessage(
          `Máy chủ phản hồi không hợp lệ (HTTP ${parsed.status}). Hệ thống có thể đang khởi động lại hoặc quá tải — vui lòng bấm Thử lại.`
        );
        return;
      }

      const json = parsed.data;

      if (response.status === 201 && json.success && json.data) {
        const elapsedMs = Date.now() - startTime;
        finishRenderSuccessfully(json.data, elapsedMs);
      } else if (response.status === 202 && json.success && (json.job_id || json.content_id)) {
        const jobId = String(json.job_id || json.content_id);
        setMode("polling");

        const pollHeaders: Record<string, string> = {};
        if (merchantId) {
          pollHeaders["x-merchant-id"] = merchantId;
        }

        const maxPollAttempts = 120;
        let consecutiveErrors = 0;

        for (let attempt = 0; attempt < maxPollAttempts; attempt++) {
          await sleepWithSignal(2500, pollAbort.signal);

          let pollRes: Response;
          try {
            pollRes = await fetch(
              `/api/merchant/video/generate?job_id=${encodeURIComponent(jobId)}`,
              {
                method: "GET",
                cache: "no-store",
                headers: pollHeaders,
                credentials: "same-origin",
                signal: pollAbort.signal,
              }
            );
          } catch (pollErr: unknown) {
            if (
              pollAbort.signal.aborted ||
              (pollErr instanceof Error && pollErr.name === "AbortError")
            ) {
              return;
            }
            consecutiveErrors++;
            if (consecutiveErrors >= 4) {
              stopRenderTimer();
              setMode("error");
              setErrorMessage(
                "Mất kết nối khi theo dõi tiến trình tạo video. Vui lòng bấm Thử lại."
              );
              return;
            }
            continue;
          }

          const pollParsed = await safeReadJson<{
            success?: boolean;
            job_id?: string;
            status?: string;
            video_url?: string | null;
            error?: string;
            data?: Record<string, unknown>;
            content?: Record<string, unknown>;
          }>(pollRes);

          if (!pollParsed.ok || !pollRes.ok) {
            consecutiveErrors++;
            if (consecutiveErrors >= 4) {
              stopRenderTimer();
              setMode("error");
              setErrorMessage(
                `Không thể kiểm tra tiến trình tạo video (HTTP ${pollRes.status}). Vui lòng bấm Thử lại.`
              );
              return;
            }
            continue;
          }

          consecutiveErrors = 0;
          const pollJson = pollParsed.data;

          if (pollJson.status === "completed") {
            const rawContent = (pollJson.data || pollJson.content || {}) as Record<string, unknown>;
            const normalized: GeneratedVideoData = {
              content_id: String(rawContent.content_id || rawContent.id || pollJson.job_id || jobId),
              campaign_id: String(rawContent.campaign_id || campaign.id),
              product_id: String(rawContent.product_id || campaign.productId),
              video_url: String(rawContent.video_url || pollJson.video_url || ""),
              status: String(rawContent.status || "ready"),
              persona: typeof rawContent.persona === "string" ? rawContent.persona : persona,
              aspect_ratio:
                typeof rawContent.aspect_ratio === "string" ? rawContent.aspect_ratio : "9:16",
              duration_sec:
                typeof rawContent.duration_sec === "number" && rawContent.duration_sec > 0
                  ? rawContent.duration_sec
                  : durationSec,
              hook: String(rawContent.hook || ""),
              script: String(rawContent.script || ""),
              caption: String(rawContent.caption || ""),
              cta: String(rawContent.cta || ""),
              scenes_count:
                typeof rawContent.scenes_count === "number" ? rawContent.scenes_count : undefined,
              created_at:
                typeof rawContent.created_at === "string" ? rawContent.created_at : undefined,
              cost_breakdown:
                rawContent.cost_breakdown && typeof rawContent.cost_breakdown === "object"
                  ? (rawContent.cost_breakdown as GeneratedVideoData["cost_breakdown"])
                  : undefined,
            };
            const elapsedMs = Date.now() - startTime;
            finishRenderSuccessfully(normalized, elapsedMs);
            return;
          }

          if (pollJson.status === "failed") {
            stopRenderTimer();
            setMode("error");
            setErrorMessage(
              pollJson.error || "Quá trình tổng hợp video thất bại. Vui lòng thử lại."
            );
            return;
          }
        }

        stopRenderTimer();
        setMode("error");
        setErrorMessage(
          "Quá thời gian chờ tổng hợp video trên máy chủ (5 phút). Vui lòng thử lại hoặc rút ngắn thời lượng video."
        );
      } else if (response.status === 422) {
        stopRenderTimer();
        setMode("blocked");
        setBlockedErrors(json.missing_or_invalid_inputs || []);
      } else {
        stopRenderTimer();
        setMode("error");
        setErrorMessage(
          json.error || "Không thể khởi tạo video. Vui lòng kiểm tra lại cấu hình."
        );
      }
    } catch (err: unknown) {
      if (pollAbort.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
        return;
      }
      stopRenderTimer();
      setMode("error");
      setErrorMessage(
        "Lỗi kết nối mạng: " +
          (err instanceof Error ? err.message : "Không xác định")
      );
    }
  }

  // 3B. Option 2: Tải lên / Đẩy Video có sẵn của Doanh nghiệp & AI tự động sinh Hook, Caption, Script, CTA
  async function handleStartMerchantVideoUpload() {
    const campaign =
      campaigns.find((c) => c.id === selectedCampaignId) || activeCampaign;
    if (!campaign) {
      setErrorMessage("Vui lòng chọn chiến dịch mục tiêu.");
      setMode("error");
      return;
    }

    const resolvedUrl =
      uploadSourceMode === "url_or_library"
        ? customVideoUrl.trim() || selectedExistingVideoUrl.trim()
        : "";

    if (uploadSourceMode === "file" && !selectedVideoFile) {
      setErrorMessage(
        "Vui lòng chọn tệp video (.mp4, .mov, .webm) từ máy tính hoặc chuyển sang tab 'Chọn Video có sẵn / Dán URL'."
      );
      setMode("error");
      return;
    }

    if (uploadSourceMode === "url_or_library" && !resolvedUrl) {
      setErrorMessage("Vui lòng nhập đường dẫn URL video hoặc chọn một video có sẵn.");
      setMode("error");
      return;
    }

    setMode("generating");
    setProgress(25);
    setElapsedSeconds(0);
    setErrorMessage("");

    const startTime = Date.now();

    try {
      const headers: Record<string, string> = {};
      if (merchantId) {
        headers["x-merchant-id"] = merchantId;
      }

      let response: Response;
      if (uploadSourceMode === "file" && selectedVideoFile) {
        const formData = new FormData();
        formData.append("file", selectedVideoFile);
        formData.append("campaign_id", campaign.id);
        if (campaign.productId) {
          formData.append("product_id", campaign.productId);
        }
        formData.append("persona", uploadPersona);
        formData.append(
          "authentic_tips",
          authenticTip.trim() ||
            `Đặt vé điện tử QR trước để trải nghiệm ${campaign.productName} thuận tiện nhất`
        );
        formData.append("auto_approve", autoApproveForReseller ? "true" : "false");
        if (videoTitle.trim()) {
          formData.append("title", videoTitle.trim());
        }

        setProgress(55);
        response = await fetch("/api/merchant/video/upload", {
          method: "POST",
          headers,
          credentials: "same-origin",
          body: formData,
        });
      } else {
        headers["Content-Type"] = "application/json";
        setProgress(55);
        response = await fetch("/api/merchant/video/upload", {
          method: "POST",
          headers,
          credentials: "same-origin",
          body: JSON.stringify({
            campaign_id: campaign.id,
            product_id: campaign.productId || null,
            video_url: resolvedUrl,
            persona: uploadPersona,
            authentic_tips: [
              authenticTip.trim() ||
                `Đặt vé điện tử QR trước để trải nghiệm ${campaign.productName} thuận tiện nhất`,
            ],
            auto_approve: autoApproveForReseller,
            title: videoTitle.trim() || undefined,
          }),
        });
      }

      const parsed = await safeReadJson<{
        success?: boolean;
        data?: GeneratedVideoData;
        error?: string;
      }>(response);

      if (!parsed.ok) {
        setMode("error");
        setErrorMessage(
          `Máy chủ phản hồi không hợp lệ (HTTP ${parsed.status}) khi tải video. Vui lòng thử lại.`
        );
        return;
      }

      const json = parsed.data;

      if ((response.status === 201 || response.ok) && json.success && json.data) {
        const elapsedMs = Date.now() - startTime;
        finishRenderSuccessfully(json.data, elapsedMs);
      } else {
        setMode("error");
        setErrorMessage(
          json.error ||
            "Không thể tải video và sinh kịch bản AI. Vui lòng kiểm tra lại thông tin."
        );
      }
    } catch (err: unknown) {
      setMode("error");
      setErrorMessage(
        "Lỗi kết nối mạng khi tải video: " +
          (err instanceof Error ? err.message : "Không xác định")
      );
    }
  }

  const isVideoResultPlayable = Boolean(
    videoResult &&
      (videoResult.status === "ready" || videoResult.status === "approved") &&
      playableVideoUrl(videoResult.video_url)
  );

  function handleCopyLink() {
    const rawUrl = isVideoResultPlayable
      ? playableVideoUrl(videoResult?.video_url)
      : null;
    if (rawUrl) {
      const copyUrl =
        typeof window !== "undefined" && rawUrl.startsWith("/")
          ? `${window.location.origin}${rawUrl}`
          : rawUrl;

      if (typeof navigator !== "undefined" && navigator.clipboard) {
        navigator.clipboard
          .writeText(copyUrl)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          })
          .catch(() => {
            setCopied(false);
          });
      } else {
        setCopied(false);
      }
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="video-generate-title"
      aria-describedby="video-generate-desc"
      aria-busy={mode === "generating" || mode === "polling"}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const dialog = event.currentTarget;
        const targets = [
          ...dialog.querySelectorAll<HTMLElement>(
            "button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),video[controls],[tabindex='0']"
          ),
        ].filter((element) => element.getClientRects().length > 0);
        const first = targets[0],
          last = targets[targets.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (mode !== "generating" && mode !== "polling") onClose();
      }}
      className={`${styles.dialog} ${mobileStyles.surface}`}
    >
      <div className={styles.container}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng cửa sổ tạo video"
          className={styles.closeButton}
          disabled={mode === "generating" || mode === "polling"}
        >
          <X size={20} aria-hidden="true" />
        </button>

        {/* Tiêu đề & Giới thiệu */}
        <div className={styles.header}>
          <p className="eyebrow">
            {creationOption === "merchant_upload"
              ? "MERCHANT VIDEO UPLOAD · AUTO AI CAPTION & SCRIPT"
              : "AI VIDEO GENERATOR · 9:16 UGC"}
          </p>
          <h2 id="video-generate-title">
            {mode === "ready" && isVideoResultPlayable
              ? creationOption === "merchant_upload"
                ? "Video Doanh nghiệp & Bộ Caption AI đã sẵn sàng!"
                : "Video AI của bạn đã sẵn sàng!"
              : mode === "ready"
              ? "Đã nhận kết quả xử lý · Chờ video hợp lệ"
              : mode === "generating" || mode === "polling"
              ? creationOption === "merchant_upload"
                ? "Đang tải video & sinh Hook, Caption, Kịch bản AI..."
                : "Đang tổng hợp video AI..."
              : creationOption === "merchant_upload"
              ? "Tải Video Doanh nghiệp & Sinh Caption AI"
              : activeCampaign
              ? `Tạo Video AI cho ${activeCampaign.name}`
              : "Tạo Video AI từ Chiến dịch"}
          </h2>
          <p id="video-generate-desc">
            {mode === "ready"
              ? videoResult?.status === "approved"
                ? "Video và bộ Hook, Caption, Lời thoại, CTA đã được phê duyệt tự động — Reseller có thể lấy link và đăng ngay!"
                : "Kịch bản và video 9:16 đã được biên tập tối ưu cho TikTok, Instagram Reels & YouTube Shorts."
              : mode === "generating" || mode === "polling"
              ? "Hệ thống AI đang biên tập nội dung chuẩn xác 100% theo dữ liệu chiến dịch và sản phẩm."
              : creationOption === "merchant_upload"
              ? "Tự tải lên video quay sẵn của doanh nghiệp (hoặc chọn video/URL) để AI tự động sinh Hook 3s, Caption kèm hashtag, Lời thoại và CTA cho Reseller."
              : "Hệ thống AI tự động tổng hợp toàn bộ hình ảnh/clip thật của chiến dịch thành video quảng bá 9:16 chuẩn UGC."}
          </p>
        </div>

        {/* ============================================================== */}
        {/* BỘ CHUYỂN ĐỔI 2 CHẾ ĐỘ (OPTION 1 vs OPTION 2)                   */}
        {/* ============================================================== */}
        {mode === "config" && (
          <div
            className={styles.optionSwitcher}
            role="tablist"
            aria-label="Chọn phương thức cung cấp video cho chiến dịch"
          >
            <button
              type="button"
              role="tab"
              aria-selected={creationOption === "ai_engine"}
              onClick={() => setCreationOption("ai_engine")}
              className={`${styles.optionTab} ${
                creationOption === "ai_engine" ? styles.optionTabActive : ""
              }`}
            >
              <span className={styles.optionTabTitle}>
                <Sparkles size={15} aria-hidden="true" />
                Option 1: Tạo Video AI từ Ảnh/Tư liệu
              </span>
              <span className={styles.optionTabDesc}>
                AI tự động dựng video 9:16, lồng tiếng & phụ đề từ kho ảnh thật của doanh nghiệp
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={creationOption === "merchant_upload"}
              onClick={() => setCreationOption("merchant_upload")}
              className={`${styles.optionTab} ${
                creationOption === "merchant_upload" ? styles.optionTabActive : ""
              }`}
            >
              <span className={styles.optionTabTitle}>
                <Upload size={15} aria-hidden="true" />
                Option 2: Tự tải Video của Doanh nghiệp
              </span>
              <span className={styles.optionTabDesc}>
                Đẩy video có sẵn (.mp4/.mov/URL) & AI tự sinh Hook, Caption, Kịch bản, CTA cho Reseller
              </span>
            </button>
          </div>
        )}

        {/* Thông tin chiến dịch & tư liệu đầu vào */}
        {activeCampaign && (
          <div className={styles.campaignSummaryCard}>
            <div className={styles.campaignSummaryHeader}>
              <div className="flex items-center gap-2">
                <span className={styles.campaignDot} />
                <span className="font-semibold text-sm text-foreground">
                  Chiến dịch: {activeCampaign.name}
                </span>
              </div>
            </div>
            <div className={styles.campaignSummaryDetails}>
              <span>
                🎟️ <strong>Sản phẩm:</strong> {activeCampaign.productName}
              </span>
              {activeCampaign.productSalePrice && (
                <span>
                  💰 <strong>Giá bán:</strong>{" "}
                  {Number(activeCampaign.productSalePrice).toLocaleString("vi-VN")}đ
                </span>
              )}
              {creationOption === "ai_engine" ? (
                <span>
                  📸 <strong>Tài nguyên đầu vào:</strong>{" "}
                  {totalAssetsCount || 16} ảnh/clip thật
                </span>
              ) : (
                <span>
                  🎬 <strong>Chế độ:</strong> Video gốc Doanh nghiệp + AI sinh Caption/Script
                </span>
              )}
            </div>
            {creationOption === "ai_engine" &&
            selectedItems &&
            selectedItems.length > 0 ? (
              <div className="mt-3 rounded-xl border border-purple-500/30 bg-purple-950/20 p-3 text-xs text-zinc-300 space-y-2">
                <div className="font-semibold text-purple-300 flex items-center justify-between">
                  <span>⭐ Chuỗi phân cảnh Chained AI (15s - 18s) liền mạch:</span>
                  <span className="text-[11px] text-emerald-400 font-normal">
                    {selectedItems.length} ảnh đã chọn (
                    {selectedItems.length >= 4
                      ? "3 cảnh Muse AI"
                      : selectedItems.length === 3
                      ? "2 cảnh Muse AI"
                      : "1 cảnh Muse AI"}
                    )
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                  <div className="bg-zinc-900/80 p-2 rounded-lg border border-purple-500/20 flex items-center gap-2">
                    <span className="text-emerald-400 font-semibold shrink-0">
                      🎬 Cảnh 1 (0s - 5.5s):
                    </span>
                    <span className="truncate text-zinc-200">
                      {selectedItems[0]?.title} ➔{" "}
                      {selectedItems[1]?.title || selectedItems[0]?.title}
                    </span>
                  </div>
                  {selectedItems.length >= 3 && (
                    <div className="bg-zinc-900/80 p-2 rounded-lg border border-purple-500/20 flex items-center gap-2">
                      <span className="text-purple-400 font-semibold shrink-0">
                        🎬 Cảnh 2 (5.5s - 11s):
                      </span>
                      <span className="truncate text-zinc-200">
                        {selectedItems[1]?.title} ➔ {selectedItems[2]?.title}
                      </span>
                    </div>
                  )}
                  {selectedItems.length >= 4 && (
                    <div className="bg-zinc-900/80 p-2 rounded-lg border border-purple-500/20 flex items-center gap-2">
                      <span className="text-blue-400 font-semibold shrink-0">
                        🎬 Cảnh 3 (11s - 16.5s):
                      </span>
                      <span className="truncate text-zinc-200">
                        {selectedItems[2]?.title} ➔ {selectedItems[3]?.title}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ) : creationOption === "ai_engine" && selectedItem ? (
              <div className={styles.focalAssetNotice}>
                ⭐ <em>Ưu tiên tư liệu mở màn:</em> {selectedItem.title}
              </div>
            ) : null}
          </div>
        )}

        {/* ============================================================== */}
        {/* TRẠNG THÁI 1: CẤU HÌNH & CHỌN CHIẾN DỊCH (CONFIG)              */}
        {/* ============================================================== */}
        {mode === "config" && (
          <div className={styles.formGrid}>
            {loadingCampaigns ? (
              <div className="py-6 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
                <Loader2 size={18} className="animate-spin text-primary" />
                Đang tải chiến dịch của bạn...
              </div>
            ) : campaigns.length === 0 ? (
              <div className="p-4 rounded-lg bg-secondary text-sm border border-border">
                <p className="font-semibold text-foreground">
                  Chưa tìm thấy chiến dịch nào
                </p>
                <p className="text-muted-foreground mt-1 text-xs">
                  Bạn cần có ít nhất 1 chiến dịch và sản phẩm du lịch để kích hoạt
                  tạo video hoặc tải video lên cho Reseller.
                </p>
                <div className="mt-3">
                  <a
                    href="/merchant/campaigns/new"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline"
                  >
                    Tạo chiến dịch mới ngay <ExternalLink size={14} />
                  </a>
                </div>
              </div>
            ) : (
              <>
                <div className={styles.field}>
                  <label htmlFor="select-campaign">
                    Chiến dịch & Sản phẩm mục tiêu
                  </label>
                  <select
                    id="select-campaign"
                    value={selectedCampaignId}
                    onChange={(e) => setSelectedCampaignId(e.target.value)}
                  >
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.productName}
                        {c.productSalePrice
                          ? ` - ${Number(c.productSalePrice).toLocaleString("vi-VN")}đ`
                          : ""}
                        )
                      </option>
                    ))}
                  </select>
                </div>

                {/* ====================================================== */}
                {/* CẤU HÌNH CHO OPTION 1: AI VIDEO ENGINE                 */}
                {/* ====================================================== */}
                {creationOption === "ai_engine" && (
                  <>
                    <div className={styles.fieldRow}>
                      <div className={styles.field}>
                        <label htmlFor="select-persona">
                          Persona người dẫn chuyện
                        </label>
                        <select
                          id="select-persona"
                          value={persona}
                          onChange={(e) => setPersona(e.target.value)}
                        >
                          <option value="Local Guide">Local Guide (Bản địa)</option>
                          <option value="Family Traveler">
                            Family Traveler (Gia đình)
                          </option>
                          <option value="Budget Backpacker">
                            Budget Backpacker (Khám phá)
                          </option>
                          <option value="Luxury Seeker">
                            Luxury Seeker (Nghỉ dưỡng)
                          </option>
                        </select>
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="select-duration">
                          Thời lượng & Chế độ Video AI
                        </label>
                        <select
                          id="select-duration"
                          value={durationSec}
                          onChange={(e) => setDurationSec(Number(e.target.value))}
                        >
                          <option value={30}>
                            30 giây (Review Chiến dịch, Điểm đến & Đặc sắc - 30s)
                          </option>
                          <option value={35}>
                            35 giây (Chuẩn Review Chiến dịch & Chốt Đặt vé - 35s)
                          </option>
                          <option value={40}>
                            40 giây (Review Sâu Điểm Đặc sắc, Giá vé & QR - 40s)
                          </option>
                          <option value={45}>
                            45 giây (Review Toàn diện Chiến dịch từ A-Z - 45s)
                          </option>
                          <option value={18}>
                            18 giây (Chuỗi phân cảnh kể chuyện 18s)
                          </option>
                          <option value={10}>
                            10 giây (Video AI ngắn nhịp nhanh / TikTok / Reels)
                          </option>
                        </select>
                      </div>
                    </div>

                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3 text-xs text-muted-foreground space-y-1">
                      <div className="font-semibold text-emerald-500 flex items-center justify-between">
                        <span>
                          🤖 Cơ chế Tự động Chọn ảnh & Sinh Video Ngầm (Auto-Pipeline):
                        </span>
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-400">
                          {selectedItems.length > 0
                            ? `Đang dùng ${selectedItems.length} ảnh đã chọn`
                            : "Tự động chọn ảnh khớp chiến dịch"}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed">
                        Khi bạn tạo chiến dịch mới, hệ thống đã{" "}
                        <strong>
                          tự động chạy ngầm chọn ảnh phù hợp và sinh video 30–45s
                        </strong>{" "}
                        mà không cần thao tác thủ công. Tại cửa sổ này, bạn có thể{" "}
                        <strong>test thủ công video 30–45s (hoặc 10s/18s)</strong> với
                        cấu trúc 4 chương thuyết phục:{" "}
                        <em>
                          Chiến dịch & Địa điểm ➔ Đặc sắc & Trải nghiệm ➔ Giá vé & Vé
                          QR ➔ Kêu gọi Đặt vé
                        </em>
                        .
                      </p>
                    </div>

                    <div className={styles.field}>
                      <label htmlFor="input-tips">
                        Mẹo du lịch thực tế (Authentic Tips)
                      </label>
                      <input
                        id="input-tips"
                        type="text"
                        maxLength={250}
                        value={authenticTip}
                        onChange={(e) => setAuthenticTip(e.target.value)}
                        placeholder="VD: Đi trước 8h30 sáng để vắng khách..."
                      />
                      <span className="text-xs text-muted-foreground">
                        Video chuẩn UGC bắt buộc có lưu ý thực tế để tạo sự tin tưởng
                        cho du khách.
                      </span>
                    </div>

                    <label className={styles.checkboxField}>
                      <input
                        type="checkbox"
                        checked={allowSpatial}
                        onChange={(e) => setAllowSpatial(e.target.checked)}
                      />
                      <span>
                        Kích hoạt hiệu ứng Drone Truck & Spatial AI 2.5D Parallax
                      </span>
                    </label>
                  </>
                )}

                {/* ====================================================== */}
                {/* CẤU HÌNH CHO OPTION 2: MERCHANT UPLOADS OWN VIDEO      */}
                {/* ====================================================== */}
                {creationOption === "merchant_upload" && (
                  <>
                    <div className={styles.uploadBox}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-xs font-semibold text-foreground">
                          Nguồn Video của Doanh nghiệp (Tỷ lệ khuyến nghị 9:16)
                        </strong>
                        <div className={styles.sourceSubTabs}>
                          <button
                            type="button"
                            onClick={() => setUploadSourceMode("file")}
                            className={`${styles.sourceSubTab} ${
                              uploadSourceMode === "file"
                                ? styles.sourceSubTabActive
                                : ""
                            }`}
                          >
                            <Upload
                              size={12}
                              className="inline mr-1"
                              aria-hidden="true"
                            />
                            Tải tệp Video từ máy (.mp4, .mov, .webm)
                          </button>
                          <button
                            type="button"
                            onClick={() => setUploadSourceMode("url_or_library")}
                            className={`${styles.sourceSubTab} ${
                              uploadSourceMode === "url_or_library"
                                ? styles.sourceSubTabActive
                                : ""
                            }`}
                          >
                            <Link2
                              size={12}
                              className="inline mr-1"
                              aria-hidden="true"
                            />
                            Chọn Video có sẵn / Dán URL
                          </button>
                        </div>
                      </div>

                      {uploadSourceMode === "file" ? (
                        <div className={styles.field}>
                          <label htmlFor="merchant-video-file">
                            Chọn tệp Video (.mp4, .mov, .webm - tối đa 100MB)
                          </label>
                          <input
                            id="merchant-video-file"
                            type="file"
                            accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                            onChange={(e) => {
                              const f = e.target.files?.[0] || null;
                              setSelectedVideoFile(f);
                              if (f && !videoTitle) {
                                setVideoTitle(
                                  f.name.replace(/\.(mp4|mov|webm)$/i, "")
                                );
                              }
                            }}
                          />
                          {selectedVideoFile ? (
                            <span className="text-xs font-medium text-emerald-600">
                              ✅ Đã chọn tệp: {selectedVideoFile.name} (
                              {(selectedVideoFile.size / 1024 / 1024).toFixed(2)} MB)
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Tệp video sẽ được lưu vào hệ thống và phân phối trực tiếp
                              tới kho Content Kit của Reseller.
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className={styles.field}>
                            <label htmlFor="select-existing-video">
                              Chọn nhanh từ kho Video có sẵn của Doanh nghiệp
                            </label>
                            <select
                              id="select-existing-video"
                              value={selectedExistingVideoUrl}
                              onChange={(e) => {
                                setSelectedExistingVideoUrl(e.target.value);
                                setCustomVideoUrl("");
                              }}
                            >
                              {existingVideos.map((v) => (
                                <option key={v.id} value={v.video_url}>
                                  {v.title} ({v.video_url})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className={styles.field}>
                            <label htmlFor="input-custom-video-url">
                              Hoặc dán đường dẫn URL Video trực tiếp (.mp4)
                            </label>
                            <input
                              id="input-custom-video-url"
                              type="text"
                              value={customVideoUrl}
                              onChange={(e) => setCustomVideoUrl(e.target.value)}
                              placeholder="VD: /videos/tour-ba-na.mp4 hoặc https://.../video.mp4"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className={styles.fieldRow}>
                      <div className={styles.field}>
                        <label htmlFor="select-upload-persona">
                          Phong cách Persona cho Caption & Kịch bản AI
                        </label>
                        <select
                          id="select-upload-persona"
                          value={uploadPersona}
                          onChange={(e) =>
                            setUploadPersona(
                              e.target.value as
                                | "local_guide"
                                | "family"
                                | "foodie"
                                | "budget_traveler"
                            )
                          }
                        >
                          <option value="local_guide">
                            🧭 Local Guide (Thổ địa chỉ dẫn thực tế)
                          </option>
                          <option value="family">
                            👨‍👩‍👧‍👦 Family (Gia đình đa thế hệ)
                          </option>
                          <option value="foodie">
                            🍜 Foodie & Check-in (Ẩm thực & Trải nghiệm)
                          </option>
                          <option value="budget_traveler">
                            🎒 Budget Traveler (Tối ưu chi phí & Săn deal)
                          </option>
                        </select>
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="input-video-title">
                          Tiêu đề ghi chú video (Tùy chọn)
                        </label>
                        <input
                          id="input-video-title"
                          type="text"
                          maxLength={120}
                          value={videoTitle}
                          onChange={(e) => setVideoTitle(e.target.value)}
                          placeholder={
                            activeCampaign
                              ? `Video thực tế ${activeCampaign.productName}`
                              : "VD: Video flycam Cầu Vàng sáng sớm"
                          }
                        />
                      </div>
                    </div>

                    <div className={styles.field}>
                      <label htmlFor="input-upload-tips">
                        Điểm nhấn / Mẹo thực tế muốn AI đưa vào Hook & Caption
                      </label>
                      <input
                        id="input-upload-tips"
                        type="text"
                        maxLength={250}
                        value={authenticTip}
                        onChange={(e) => setAuthenticTip(e.target.value)}
                        placeholder="VD: Đi trước 8h30 sáng để vắng khách, vé bao gồm cáp treo khứ hồi..."
                      />
                      <span className="text-xs text-muted-foreground">
                        AI sẽ bám sát 100% thông tin sản phẩm, giá vé thật và mẹo này để
                        sinh Hook 3s, Caption kèm hashtag, Lời thoại và CTA kèm{" "}
                        <code>[LINK_MUA_VE]</code>.
                      </span>
                    </div>

                    <label className={styles.checkboxField}>
                      <input
                        type="checkbox"
                        checked={autoApproveForReseller}
                        onChange={(e) => setAutoApproveForReseller(e.target.checked)}
                      />
                      <span>
                        <strong>Phê duyệt xuất bản ngay cho Reseller</strong> (Hiển thị
                        ngay trong Content Kit & Thư viện Video của Cộng tác viên)
                      </span>
                    </label>
                  </>
                )}
              </>
            )}

            <div className={styles.actions}>
              <Button variant="ghost" onClick={onClose}>
                Hủy bỏ
              </Button>
              {creationOption === "merchant_upload" ? (
                <Button
                  variant="default"
                  disabled={loadingCampaigns || campaigns.length === 0}
                  onClick={handleStartMerchantVideoUpload}
                >
                  <Upload size={16} aria-hidden="true" />
                  Tải Video & Sinh Bộ Caption AI
                </Button>
              ) : (
                <Button
                  variant="default"
                  disabled={loadingCampaigns || campaigns.length === 0}
                  onClick={handleStartGeneration}
                >
                  <Sparkles size={16} aria-hidden="true" />
                  Bắt đầu tạo video AI
                </Button>
              )}
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TRẠNG THÁI 2: TIẾN TRÌNH & POLLING (GENERATING / POLLING)      */}
        {/* ============================================================== */}
        {(mode === "generating" || mode === "polling") && (
          <div className={styles.progressContainer}>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {creationOption === "merchant_upload"
                  ? "Đang lưu video doanh nghiệp & biên tập bộ Hook, Caption, Kịch bản AI..."
                  : "Đang xử lý pipeline sinh video AI..."}
              </span>
              <strong className="text-primary font-bold text-sm">{progress}%</strong>
            </div>

            <div className={styles.progressBarTrack}>
              <div
                className={styles.progressBarFill}
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="rounded-xl border border-primary/20 bg-primary/5 p-6 text-center space-y-3 my-2">
              <div className="flex items-center justify-center gap-2 text-primary font-medium text-xs sm:text-sm">
                <Loader2
                  className="animate-spin text-primary"
                  size={18}
                  aria-hidden="true"
                />
                <span>
                  {creationOption === "merchant_upload"
                    ? "AI Content Factory đang sinh Hook 3s, Caption, Script & CTA chuẩn xác..."
                    : "Mô hình AI đang kết xuất video thực tế..."}
                </span>
              </div>

              <div className="text-4xl sm:text-5xl font-extrabold tracking-tight text-foreground font-mono">
                {Math.floor(elapsedSeconds / 60)
                  .toString()
                  .padStart(2, "0")}
                :{(elapsedSeconds % 60).toString().padStart(2, "0")}
              </div>

              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium">
                <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                Thời gian thực tế: {elapsedSeconds} giây
              </div>

              {creationOption === "ai_engine" && (
                <p className="text-xs text-muted-foreground max-w-md mx-auto pt-1 leading-relaxed">
                  Tác vụ sinh video đang được xử lý trực tiếp qua{" "}
                  <strong>MUSE2API Gateway</strong>. Thời gian hoàn thành thực tế
                  thường mất từ 50s – 80s. Vui lòng giữ kết nối.
                </p>
              )}
            </div>

            {creationOption === "ai_engine" && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-left pt-1">
                  <div className="rounded-lg border border-border/80 bg-secondary/50 p-2.5">
                    <span className="text-[10px] text-muted-foreground block uppercase font-medium">
                      Thời lượng chọn
                    </span>
                    <strong className="text-xs text-foreground font-semibold">
                      {durationSec} giây
                    </strong>
                  </div>
                  <div className="rounded-lg border border-border/80 bg-secondary/50 p-2.5">
                    <span className="text-[10px] text-muted-foreground block uppercase font-medium">
                      Tư liệu đầu vào
                    </span>
                    <strong className="text-xs text-foreground font-semibold">
                      {selectedItems.length > 0 ? selectedItems.length : 1} ảnh tham
                      chiếu
                    </strong>
                  </div>
                  <div className="col-span-2 sm:col-span-1 rounded-lg border border-border/80 bg-secondary/50 p-2.5">
                    <span className="text-[10px] text-muted-foreground block uppercase font-medium">
                      AI Engine
                    </span>
                    <strong className="text-xs text-emerald-400 font-semibold">
                      MUSE2API (Image-to-Video)
                    </strong>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-border/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>
                    ⚡ Hệ thống AI Cluster đang render khung hình và hòa âm đa kênh.
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleSkipWait}
                    className="text-xs h-8 text-primary hover:text-primary hover:bg-primary/10 border-primary/30"
                  >
                    ⚡ Xem ngay kết quả (Demo Mode)
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* TRẠNG THÁI 3: KẾT QUẢ THÀNH CÔNG (READY & PREVIEW)            */}
        {/* ============================================================== */}
        {isOpen && mode === "ready" && videoResult && (
          <div className={styles.previewSection}>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
              <span className="font-semibold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 size={15} />
                {creationOption === "merchant_upload"
                  ? "Video gốc Doanh nghiệp · Đã sinh tự động Hook, Caption, Lời thoại & CTA"
                  : "Video AI 9:16 · Đã tổng hợp xong"}
              </span>
              <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                {videoResult.status === "approved"
                  ? "Đã duyệt cho Reseller"
                  : "Sẵn sàng kiểm duyệt"}
              </span>
            </div>

            <div className={styles.previewGrid}>
              <VideoPlayer
                videoId={videoResult.content_id}
                videoUrl={videoResult.video_url}
                ready={
                  videoResult.status === "ready" ||
                  videoResult.status === "approved"
                }
                title={
                  activeCampaign?.name || `Video ${videoResult.content_id}`
                }
              />

              <div className={styles.previewDetails}>
                <div className={styles.detailBox}>
                  <strong>Hook mở đầu (3 giây đầu)</strong>
                  <p className="font-semibold text-primary">
                    {videoResult.hook || "Khám phá ngay điểm đến hấp dẫn!"}
                  </p>
                </div>

                <div className={styles.detailBox}>
                  <strong>Kịch bản / Lời thoại gợi ý (Voiceover Script)</strong>
                  <p className="text-xs leading-relaxed max-h-28 overflow-y-auto whitespace-pre-line">
                    {videoResult.script || "Kịch bản tự động đã sẵn sàng."}
                  </p>
                </div>

                <div className={styles.detailBox}>
                  <strong>Social Caption (Kèm Hashtag)</strong>
                  <p className="text-xs text-muted-foreground max-h-28 overflow-y-auto whitespace-pre-line">
                    {videoResult.caption || videoResult.cta}
                  </p>
                </div>

                <div className={styles.detailBox}>
                  <strong>Lời kêu gọi hành động (Official CTA kèm [LINK_MUA_VE])</strong>
                  <p className="text-xs font-medium text-foreground">
                    {videoResult.cta}
                  </p>
                </div>

                {videoResult.cost_breakdown && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between border-b border-emerald-500/20 pb-1.5">
                      <div className="flex items-center gap-1.5 font-semibold text-emerald-400">
                        <Sparkles size={14} className="text-emerald-400" />
                        <span>Báo cáo Chi phí Tạo Video AI</span>
                        {actualRenderTimeSec && (
                          <span className="text-[10px] font-normal text-emerald-300/90 ml-1.5 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                            (Thực tế {actualRenderTimeSec}s)
                          </span>
                        )}
                      </div>
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                        {videoResult.cost_breakdown.is_live_call
                          ? "Muse AI Gateway"
                          : "100% Ảnh thật · 0đ"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground pt-0.5">
                      <div>
                        <span>Cơ chế Video AI: </span>
                        <strong className="text-foreground">
                          {videoResult.cost_breakdown.model_name}
                        </strong>
                      </div>
                      <div>
                        <span>Thời lượng Video AI: </span>
                        <strong className="text-foreground">
                          {videoResult.cost_breakdown.duration_seconds}s (
                          {videoResult.cost_breakdown.output_tokens.toLocaleString("vi-VN")}{" "}
                          tokens)
                        </strong>
                      </div>
                    </div>

                    {videoResult.cost_breakdown.status_note && (
                      <div className="text-[10px] text-emerald-200/80 bg-emerald-950/40 p-1.5 rounded border border-emerald-500/20">
                        💡 {videoResult.cost_breakdown.status_note}
                      </div>
                    )}

                    <div className="flex items-center justify-between border-t border-dashed border-emerald-500/20 pt-1.5 text-emerald-300">
                      <div>
                        <div className="font-medium">Tổng chi phí phát sinh:</div>
                        <div className="text-[10px] text-muted-foreground">
                          (FFmpeg Ken Burns + Edge-TTS: 0đ Miễn phí)
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-emerald-400">
                          {videoResult.cost_breakdown.cost_vnd > 0
                            ? `~${videoResult.cost_breakdown.cost_vnd.toLocaleString("vi-VN")} đ`
                            : "0 đ (Miễn phí)"}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {videoResult.cost_breakdown.cost_usd > 0
                            ? `(${videoResult.cost_breakdown.cost_usd.toFixed(4)} USD)`
                            : "Tiết kiệm 100%"}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 text-xs text-muted-foreground pt-1">
                  <span>Tỷ lệ: 9:16</span>
                  <span>·</span>
                  <span>Thời lượng: {videoResult.duration_sec}s</span>
                  {videoResult.scenes_count && (
                    <>
                      <span>·</span>
                      <span>{videoResult.scenes_count} phân cảnh</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className={styles.actions}>
              <Button
                variant="outline"
                onClick={handleCopyLink}
                disabled={!isVideoResultPlayable}
              >
                <Copy size={16} aria-hidden="true" />
                {copied ? "Đã sao chép link!" : "Sao chép link video"}
              </Button>
              {(() => {
                const url = playableVideoUrl(videoResult.video_url);
                return url ? (
                  <Button variant="outline" asChild>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      download="campaign-video.mp4"
                    >
                      <ExternalLink size={16} aria-hidden="true" />
                      Mở / Tải video
                    </a>
                  </Button>
                ) : null;
              })()}
              <Button variant="default" onClick={onClose}>
                Hoàn tất
              </Button>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TRẠNG THÁI 4: BỊ CHẶN BỞI FAIL-FAST GATE (BLOCKED 422)         */}
        {/* ============================================================== */}
        {mode === "blocked" && (
          <div className={styles.blockedAlert} role="alert">
            <div className="flex items-start gap-2">
              <AlertCircle
                size={20}
                className="shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <strong>Cổng kiểm duyệt Fail-Fast Gate tạm dừng quá trình</strong>
                <p className="mt-1 text-xs">
                  Hệ thống bảo vệ từ chối tạo nội dung giả (AI hallucination) khi
                  chưa đủ tài nguyên thực tế từ Merchant. Bạn có thể bổ sung ảnh
                  hoặc chuyển sang <strong>Option 2: Tự tải Video của Doanh nghiệp</strong>.
                </p>
              </div>
            </div>

            <div className="mt-2 space-y-2">
              {blockedErrors.map((err, i) => (
                <div key={i} className={styles.violationItem}>
                  <strong className="text-xs text-foreground block">
                    {err.field}
                  </strong>
                  <p>{err.reason}</p>
                  <p className="font-semibold text-primary mt-1">
                    👉 Hướng giải quyết: {err.required_action}
                  </p>
                </div>
              ))}
            </div>

            <div className={styles.actions}>
              <Button
                variant="default"
                onClick={() => {
                  setCreationOption("merchant_upload");
                  setMode("config");
                }}
              >
                <Upload size={15} aria-hidden="true" />
                Chuyển sang Option 2 (Tự tải Video)
              </Button>
              <Button variant="outline" onClick={() => setMode("config")}>
                Quay lại cấu hình
              </Button>
              <Button variant="ghost" onClick={onClose}>
                Đóng
              </Button>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TRẠNG THÁI 5: LỖI HỆ THỐNG / MẠNG (ERROR 400 / 500)            */}
        {/* ============================================================== */}
        {mode === "error" && (
          <div className={styles.blockedAlert} role="alert">
            <div className="flex items-start gap-2">
              <AlertCircle
                size={20}
                className="shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <strong>Chưa thể hoàn tất xử lý video</strong>
                <p className="mt-1 text-xs">
                  {errorMessage || "Đã xảy ra lỗi không mong muốn."}
                </p>
              </div>
            </div>

            <div className={styles.actions}>
              <Button
                variant="default"
                onClick={
                  creationOption === "merchant_upload"
                    ? handleStartMerchantVideoUpload
                    : handleStartGeneration
                }
              >
                Thử lại
              </Button>
              <Button variant="outline" onClick={() => setMode("config")}>
                Chỉnh sửa thông số
              </Button>
              <Button variant="ghost" onClick={onClose}>
                Đóng
              </Button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
