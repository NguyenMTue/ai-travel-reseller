# TravelLink AI — AI Travel Reseller Platform

Nền tảng **phân phối & bán hàng du lịch ứng dụng AI** dành cho thị trường **Đà Nẵng / Hội An**, kết nối **Merchant** (doanh nghiệp du lịch), **Reseller** (cộng tác viên mạng xã hội), **Customer** (khách du lịch) và **Admin** thông qua AI tạo nội dung/video, tracking link/QR, đồng bộ chỉ số TikTok và AI Sales Agent (RAG).

---

## Mục lục

1. [Tính năng chính theo vai trò](#1-tính-năng-chính-theo-vai-trò)
2. [Công nghệ sử dụng](#2-công-nghệ-sử-dụng)
3. [Kiến trúc hệ thống & Cấu trúc thư mục](#3-kiến-trúc-hệ-thống--cấu-trúc-thư-mục)
4. [Hướng dẫn cài đặt & Chạy cục bộ](#4-hướng-dẫn-cài-đặt--chạy-cục-bộ)
5. [Kiểm thử (Testing)](#5-kiểm-thử-testing)
6. [Triển khai Production (Render Docker)](#6-triển-khai-production-render-docker)
7. [Tài liệu tham khảo](#7-tài-liệu-tham-khảo)

---

## 1. Tính năng chính theo vai trò

| Vai trò / Phân hệ | Đường dẫn | Chức năng chính |
| :--- | :--- | :--- |
| **Merchant Portal** | `/merchant/*` | Quản lý sản phẩm, chiến dịch, duyệt nội dung AI, thư viện media; **tạo Video AI** (mặc định **FFmpeg Ken Burns + Edge-TTS** 0đ, tùy chọn **Muse2API Gateway**); upload video lên Supabase Storage (`campaign-videos`); bảng xếp hạng Top Reseller & điểm thưởng. |
| **Reseller Portal** | `/reseller/*` | Duyệt chiến dịch & Content Kit đã duyệt; sinh **tracking link** (`/r/[code]`) kèm mã QR; nộp link video TikTok để đồng bộ view/like/comment/share thật qua **TikWM Public API** (fallback TikTok oEmbed); ví hoa hồng & gửi yêu cầu rút tiền có cơ chế chống double-spend. |
| **Customer Experience** | `/storefront/[tenant]/[slug]`, `/chat` | **Multi-tenant Storefront** định tuyến theo subdomain qua `proxy.ts` (hỗ trợ cả `/t/[tenant]/[slug]`); đặt vé & thanh toán **VietQR** với webhook tự động xác nhận đơn; **AI Sales Agent** dùng RAG (`pgvector` + Gemini/LangChain) kèm guardrail chống bịa giá/chính sách. |
| **Admin Back-Office** | `/admin/*` | Dashboard tổng quan vận hành; duyệt/quản lý đối tác Merchant & Reseller; xử lý yêu cầu chi trả (payout); rà soát nhật ký cảnh báo gian lận (`fraud`); quản lý danh sách link TikTok mẫu phục vụ kiểm thử. |

---

## 2. Công nghệ sử dụng

| Lớp | Công nghệ & Thư viện | Phiên bản (`package.json`) |
| :--- | :--- | :--- |
| **Framework & UI** | Next.js (App Router + `proxy.ts`), React, TypeScript, Tailwind CSS v4, Radix Slot, Lucide Icons | `next 16.3.8`, `react 19.2.8`, `typescript ^5`, `tailwindcss ^4` |
| **Database, Auth & Storage** | Supabase (PostgreSQL + `pgvector`, Auth SSR, Storage bucket `campaign-videos`) | `@supabase/supabase-js ^2.117.2`, `@supabase/ssr ^0.12.7` |
| **AI & RAG** | Google Gemini API, LangChain, LangSmith | `@google/genai ^2.28.0`, `langchain ^1.5.15`, `@langchain/google-genai ^2.3.2` |
| **Video & Voiceover** | FFmpeg (`ffmpeg-static` local / `/usr/bin/ffmpeg` trên Docker), Edge TTS, tùy chọn Muse2API Gateway | `node-edge-tts ^1.2.12`, `ffmpeg-static ^5.3.0` |
| **Automation & Metrics** | n8n Workflows (`docker-compose.n8n.yml`), TikWM Public API / TikTok oEmbed, PostHog, QRCode | `posthog-js ^1.438.13`, `qrcode 1.5.4` |
| **Kiểm thử & Deploy** | Playwright E2E, Node Test Runner, Docker multi-stage build, Render Blueprint | `@playwright/test ^1.64.0`, `Dockerfile`, `render.yaml` |

> [!NOTE]
> Dự án sử dụng **Next.js 16** (`proxy.ts` thay cho `middleware.ts`). Khi chỉnh sửa các API App Router mới, xem thêm lưu ý trong [AGENTS.md](AGENTS.md) và tài liệu đi kèm ở `node_modules/next/dist/docs/`.

---

## 3. Kiến trúc hệ thống & Cấu trúc thư mục

### 3.1 Sơ đồ kiến trúc tổng quan

```mermaid
flowchart LR
    U["Merchant / Reseller / Customer / Admin"] -->|"HTTPS"| APP["Next.js 16 Docker on Render<br/>(App Router + FFmpeg + Edge-TTS)"]
    APP -->|"Auth / CRUD / RPC / Vector Search"| SB[("Supabase Cloud<br/>Postgres + pgvector + Storage")]
    APP -->|"RAG & Sinh kịch bản"| AI["Gemini API / LangChain"]
    APP -->|"Đồng bộ số liệu TikTok"| TW["TikWM Public API<br/>(Fallback: TikTok oEmbed)"]
    APP -.->|"Tùy chọn Video AI<br/>(khi bật Tunnel)"| MUSE["Muse2API Gateway"]
    APP -.->|"Webhook / Automation"| N8N["n8n Workflows"]
```

### 3.2 Cấu trúc thư mục chính

```text
ai-travel-reseller/
├── app/                        # Next.js App Router: pages, layouts, tracking (/r/[code], /t/[tenant]/[slug]) & Route Handlers (/api/*)
├── src/
│   ├── components/             # UI components theo vai trò (merchant, reseller, admin, chat, storefront, ui)
│   └── lib/                    # Business logic & tích hợp:
│       ├── admin/              # Dịch vụ & phân quyền Back-Office
│       ├── ai/                 # Sales Agent, RAG embeddings/retrieval, guardrails, Muse2API client
│       ├── automation/         # Xử lý Supabase Database Webhooks
│       ├── commerce/           # Checkout & VietQR
│       ├── merchant/           # Products, campaigns, content approval, media library, video generation/upload
│       ├── reseller/           # Feed, tracking links, content kit, attribution, wallet
│       ├── storefront/         # Booking, pricing, referral, multi-tenant data
│       ├── supabase/           # Client/Server/Admin/Middleware Supabase helpers & database.types.ts
│       ├── tiktok/             # TikWM live sync, verification & admin test links
│       ├── tracking/           # Rate limiter & UA parser chống click ảo
│       ├── video-engine/       # FFmpeg Ken Burns compositor, Edge-TTS, auto-pipeline, quality validator
│       └── webhooks/           # Xử lý webhook đơn hàng từ Merchant
├── supabase/
│   ├── config.toml             # Cấu hình Supabase local
│   ├── migrations/             # 40 file SQL migrations (schema, RLS, RPC, pgvector, storage, indexes)
│   └── seed.sql                # Dữ liệu mẫu khởi tạo
├── services/
│   ├── llm-service/            # Dịch vụ Python phụ trợ (RAG, Groq generator, n8n client, TikTok scheduler)
│   └── n8n/                    # Workflow JSON đồng bộ metrics TikTok
├── scripts/                    # Script tiện ích (verify production, benchmark wallet, seed media, audio/TTS)
├── tests/                      # Unit tests, integration tests, hallucination suite & Playwright E2E specs
├── docs/                       # Tài liệu vận hành, schema JSON, samples & n8n workflow exports
├── proxy.ts                    # Next.js 16 Proxy (multi-tenant subdomain routing + auth session refresh)
├── Dockerfile                  # Multi-stage Docker image (Next.js standalone + FFmpeg + Noto Vietnamese fonts)
├── render.yaml                 # Render Blueprint cấu hình Web Service Docker (Singapore)
└── vercel.json                 # Cấu hình security headers & cache nếu deploy Vercel
```

### 3.3 Nhóm Route Handlers (`/api/*`)

| Nhóm Endpoint | Chức năng |
| :--- | :--- |
| `GET / HEAD /api/health` | Kiểm tra kết nối Supabase DB, bucket `campaign-videos`, `FFmpeg` và trạng thái `Muse2API`. |
| `POST /api/chat` | Chatbot AI Sales Agent (RAG + guardrails) trả lời tư vấn & gợi ý link checkout. |
| `POST /api/embeddings/sync` | Chunking & đồng bộ vector embeddings sản phẩm vào `pgvector`. |
| `GET/POST/PATCH /api/merchant/*` | Quản lý sản phẩm, chiến dịch, duyệt content, media, điểm thưởng, Top Reseller và tạo/upload video (`/api/merchant/video/*`). |
| `GET/POST/PATCH /api/reseller/*` | Tracking links, analytics, Telegram share, đồng bộ bài TikTok (`/tiktok-posts`, `/tiktok-posts/sync`), ví & rút tiền (`/wallet`, `/wallet/payout`). |
| `GET/POST/PATCH /api/admin/*` | Overview hệ thống, duyệt đối tác, chi trả payout, xử lý cảnh báo gian lận và TikTok test links. |
| `GET/POST /api/storefront/orders/*` | Xác nhận & kiểm tra trạng thái đơn hàng từ trang storefront. |
| `POST /api/tracking/generate`, `/api/tracking-links/generate` | Sinh mã & đường dẫn tracking affiliate. |
| `GET/POST /api/webhooks/bank/vietqr`, `/api/webhooks/merchant/order` | Nhận webhook thanh toán VietQR và cập nhật đơn hàng từ Merchant để ghi nhận hoa hồng. |

---

## 4. Hướng dẫn cài đặt & Chạy cục bộ

### 4.1 Yêu cầu môi trường

- **Node.js** `>= 20.9` (khuyến nghị `20 LTS` hoặc `22 LTS` — khớp `node:20-slim` trong [Dockerfile](Dockerfile))
- **npm** (sử dụng `package-lock.json`)
- **Supabase CLI** (chạy qua `npx supabase ...`)
- **Docker** *(tùy chọn, chỉ cần nếu chạy Supabase local, n8n container hoặc Muse2API)*

### 4.2 Cài đặt & Cấu hình biến môi trường

```bash
git clone https://github.com/NguyenMTue/ai-travel-reseller.git
cd ai-travel-reseller
npm install
cp .env.example .env.local
```

> Trên Windows PowerShell có thể dùng `Copy-Item .env.example .env.local`.

Các nhóm biến trong [.env.example](.env.example):

| Nhóm biến | Mức độ | Mô tả |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Bắt buộc** | Thông tin kết nối Supabase Project (`ap-southeast-1`). |
| `SUPABASE_SERVICE_ROLE_KEY` | **Bắt buộc (Server)** | Quyền service role để xử lý Storage (`campaign-videos`), webhook và RPC phía server. Không gắn tiền tố `NEXT_PUBLIC_`. |
| `NEXT_PUBLIC_APP_URL` | **Khuyến nghị** | Origin công khai của app (`http://localhost:3000` ở local hoặc URL Render khi deploy). |
| `GEMINI_API_KEY`, `GEMINI_VIDEO_ANALYSIS_MODEL`, `GEMINI_VIDEO_GENERATION_MODEL` | **Cho tính năng AI** | Dùng cho AI Sales Agent, phân tích media và sinh nội dung/kịch bản. |
| `ENABLE_DEMO_SIMULATOR`, `NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR`, `CRON_SECRET` | **Production Guardrails** | Đặt `false` trên production để khóa chế độ giả lập TikTok; `CRON_SECRET` bảo vệ batch sync. |
| `FFMPEG_PATH`, `VIDEO_SOURCE_ALLOWED_HOSTS` | **Video Engine** | Đường dẫn binary FFmpeg (để trống ở local nếu dùng `ffmpeg-static`; Docker dùng `/usr/bin/ffmpeg`). |
| `MUSE2API_KEY`, `MUSE2API_BASE_URL`, `MUSE2API_MODEL`, `MUSE2API_TIMEOUT_MS` | **Tùy chọn** | Gateway tạo video AI qua Muse; nếu không cấu hình hoặc unreachable, hệ thống tự fallback sang FFmpeg Ken Burns + Edge-TTS. |
| `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `NEXT_PUBLIC_POSTHOG_HOST`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNEL_ID`, `EMBEDDINGS_GENERATION_SECRET` | **Tùy chọn** | Theo dõi analytics PostHog, thông báo Telegram và bảo vệ endpoint sync embeddings. |

### 4.3 Chạy ứng dụng & Database

```bash
# Chạy Next.js dev server tại http://localhost:3000
npm run dev
```

Làm việc với Supabase migrations (khi có thay đổi schema trong `supabase/migrations/`):

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase migration list
npx supabase db push
# Sinh lại TypeScript types (PowerShell nên xuất UTF-8):
npx supabase gen types typescript --linked | Out-File -Encoding utf8 src/lib/database.types.ts
```

Nếu muốn chạy **n8n local** cho automation workflows:

```bash
docker compose -f docker-compose.n8n.yml up -d
```

---

## 5. Kiểm thử (Testing)

Các lệnh kiểm thử chính được khai báo trong [package.json](package.json):

| Lệnh | Mục đích |
| :--- | :--- |
| `npx tsc --noEmit` | Kiểm tra kiểu dữ liệu TypeScript toàn dự án |
| `npm run lint` | Kiểm tra ESLint |
| `npm run build` | Build production Next.js |
| `npm run test:be2` | Test AI Content Factory, n8n workflow, RAG Sales Agent & production grounding |
| `npm run test:video-engine` | Test FFmpeg Ken Burns compositor & video pipeline |
| `npm run test:merchant-video` | Test API tạo video của Merchant |
| `npm run test:muse-video` | Test tích hợp Muse2API Gateway |
| `npm run test:tiktok:prod` | Test đồng bộ số liệu TikTok qua TikWM / oEmbed |
| `npm run test:final-sprint` | Chạy bộ test sprint tổng hợp (BE1 + BE2, đọc `.env.local`) |
| `npm run test:ui` | Chạy bộ E2E Playwright |
| `npm run verify:production` | Kiểm tra mức độ sẵn sàng cấu hình production (đọc `.env.local`) |

---

## 6. Triển khai Production (Render Docker)

Dự án đã cấu hình sẵn [Dockerfile](Dockerfile) và [render.yaml](render.yaml) để deploy lên **Render Web Service** (Region `singapore`, health check `/api/health`):

1. Đảm bảo Supabase Storage có bucket **`campaign-videos`** ở chế độ **Public** để phát trực tiếp video MP4 cho Merchant & Reseller.
2. Push code lên GitHub và tạo Web Service từ [render.yaml](render.yaml) (hoặc Docker thủ công trỏ `./Dockerfile`).
3. Điền các biến môi trường `sync: false` trên Render Dashboard (Supabase keys, `NEXT_PUBLIC_APP_URL`, `GEMINI_API_KEY`, v.v.).
4. Kiểm tra trạng thái dịch vụ sau khi deploy:
   ```bash
   curl -s https://<ten-app>.onrender.com/api/health
   ```
   Đảm bảo `checks.database.status` = `"up"`, `checks.storage.status` = `"up"`, và `video_engine.ffmpeg_available` = `true`.
5. Nếu cần demo tạm thời tạo video bằng Muse2API chạy trên máy cá nhân qua Cloudflare Quick Tunnel, xem hướng dẫn tại [docs/be1/render_muse_tunnel_runbook.md](docs/be1/render_muse_tunnel_runbook.md).

---

## 7. Tài liệu tham khảo

| Tài liệu | Nội dung |
| :--- | :--- |
| [.ai/role/RULE_BOOK.md](.ai/role/RULE_BOOK.md) | Quy ước đặt tên, cấu trúc, nguyên tắc bảo mật & chống hallucination |
| [.ai/role/system_architecture.md](.ai/role/system_architecture.md) | Chi tiết kiến trúc hệ thống, luồng dữ liệu & phân tách lớp |
| [.ai/role/DATA_SCHEMA.md](.ai/role/DATA_SCHEMA.md) | Thiết kế schema dữ liệu cốt lõi (kết hợp cùng `supabase/migrations/`) |
| [.ai/role/api_contracts.md](.ai/role/api_contracts.md) | Hợp đồng API chính giữa các phân hệ |
| [.ai/role/ai_prompts.md](.ai/role/ai_prompts.md) | Hệ thống prompt & quy tắc an toàn cho AI |
| [docs/be1/render_muse_tunnel_runbook.md](docs/be1/render_muse_tunnel_runbook.md) | Runbook vận hành Render Docker + TikWM + Cloudflare Quick Tunnel |
| [docs/be2/AI_PRODUCTION_ARCHITECTURE_AND_SAFETY.md](docs/be2/AI_PRODUCTION_ARCHITECTURE_AND_SAFETY.md) | Kiến trúc AI & kiểm soát an toàn dữ liệu trên production |
| [docs/be3/operations-and-analytics-handbook.md](docs/be3/operations-and-analytics-handbook.md) | Sổ tay vận hành n8n workflows & phân tích funnel PostHog |
| [docs/n8n/SETUP.md](docs/n8n/SETUP.md) | Hướng dẫn thiết lập n8n cho dự án |
| [services/llm-service/README.md](services/llm-service/README.md) | Hướng dẫn chạy dịch vụ Python LLM & Content Factory |
| [AGENTS.md](AGENTS.md) | Ghi chú breaking changes của Next.js 16 cho AI coding agents |
