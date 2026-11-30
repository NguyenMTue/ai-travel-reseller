# Kế hoạch Triển khai Production 0đ: TikWM Public API (Reseller) & Render Docker + Cloudflare Tunnel (Muse Video)

- **Ngày lập**: 30/11/2026
- **Nhánh làm việc**: `feat/final-merchant-video-oauth-audit`
- **Trạng thái**: ⏸️ **CHỜ XÁC NHẬN WORKFLOW** (Chưa sửa code — chỉ lập kế hoạch, điều kiện Pass và rà soát ảnh hưởng luồng)
- **Phạm vi**:
  1. **Hạng mục 1 (Nộp link TikTok Reseller thực tế — Phương án 1)**: Tích hợp **TikWM Public API** (0đ, không cần Cookie, không cần duyệt TikTok App) + Fallback `oEmbed` + Số liệu Click/Đơn/Hoa hồng **100% từ Database thật** (`affiliate_links`, `orders`).
  2. **Hạng mục 2 (Luồng tạo Video Muse + FFmpeg khi Deploy — Phương án 2)**: Deploy Next.js bằng **`Dockerfile`** (cài sẵn `ffmpeg` + font tiếng Việt) lên **Render.com (Web Service)** + kết nối **Cloudflare Quick Tunnel** (`cloudflared`) tới Docker `muse2api` trên máy cá nhân khi demo, tự động Circuit Breaker sang FFmpeg Ken Burns + Edge-TTS khi tắt máy, lưu video vĩnh viễn trên **Supabase Storage (`campaign-videos`)**.

---

## PHẦN A — DANH SÁCH CÔNG VIỆC PHẢI LÀM (WBS)

### Hạng mục 1: Nộp link TikTok Reseller hoạt động thực tế (TikWM Public API + DB thật)

| Mã Task | Công việc chi tiết | File dự kiến tác động |
| :--- | :--- | :--- |
| **T1.1** | **Tích hợp TikWM Public API vào `scrapeTikTokEngagement()`**:<br>- Gọi `GET https://www.tikwm.com/api/?url=<encoded_url>` (timeout 6s, kèm `User-Agent`).<br>- Bóc tách số liệu thật: `play_count` (views), `digg_count` (likes), `comment_count` (comments), `share_count` (shares), `title` (caption thật chứa `#TL_...`), `author.unique_id`, `cover` (thumbnail), `duration`, `id` (videoId thật kể cả từ link rút gọn `vt.tiktok.com`).<br>- Nếu TikWM lỗi mạng/rate-limit (HTTP 429/timeout) → tự động fallback sang **TikTok oEmbed** (lấy `title`, `author`, `thumbnail`, và trả số liệu `0` ở Production thay vì tự sinh số ngẫu nhiên; ở Dev vẫn giữ khả năng test).<br>- Gắn trường `metricsSource: "tikwm_live" \| "oembed_only" \| "dev_simulated"` vào `metadata` để minh bạch nguồn dữ liệu. | `src/lib/tiktok/tiktok-service.ts` |
| **T1.2** | **Bỏ công thức ước lượng giả cho Clicks / Orders / Commission trên Production**:<br>- Trong `registerResellerTikTokPost()` và `GET /api/reseller/tiktok-posts`, thay vì tự gán `Math.max(18, views * 0.012)` và `orders = clicks * 0.08`, chỉ đọc số liệu thật từ bảng `affiliate_links.clicks_count` và `orders` (`status IN ('confirmed', 'paid')`). Nếu chưa có click/đơn thật thì hiển thị đúng **`0`**. | `src/lib/tiktok/tiktok-service.ts`<br>`app/api/reseller/tiktok-posts/route.ts` |
| **T1.3** | **Khóa công cụ Demo Sandbox & API Giả lập theo cờ môi trường**:<br>- Trên UI `TikTokSubmissionForm`: chỉ hiển thị khối *"Chế độ Demo Dev Sandbox"* và thanh *"⚡ Giả lập Tương tác & Đặt Vé"* khi `NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR === "true"` (mặc định `false` trên Production).<br>- Trên API `PATCH /api/reseller/tiktok-posts`: trả về `403 Forbidden` khi `NODE_ENV === "production"` và `ENABLE_DEMO_SIMULATOR !== "true"`. | `src/components/reseller/tiktok-submission-form.tsx`<br>`app/api/reseller/tiktok-posts/route.ts` |
| **T1.4** | **Siết chặt xác thực `resellerId` khi Production**:<br>- Trong `POST` / `GET` `/api/reseller/tiktok-posts`, khi `NODE_ENV === "production"`, **bắt buộc** lấy `resellerId` từ phiên đăng nhập hợp lệ (`supabase.auth.getUser()`), trả `401 Unauthorized` nếu chưa đăng nhập (không dùng fallback `DEMO_RESELLER_ID`). | `app/api/reseller/tiktok-posts/route.ts` |
| **T1.5** | **Thêm cơ chế làm mới (Sync lại) số liệu TikTok thật**:<br>- Bổ sung nút **"Làm mới số liệu TikTok"** trên từng video đã nộp trong `TikTokSubmissionForm` (bỏ qua cache 15 phút khi user bấm chủ động, có cooldown 60 giây chống spam TikWM) và endpoint `POST /api/reseller/tiktok-posts/sync` (hỗ trợ gọi tay hoặc gọi từ Cron bằng `CRON_SECRET`). | `src/lib/tiktok/tiktok-service.ts`<br>`app/api/reseller/tiktok-posts/sync/route.ts`<br>`src/components/reseller/tiktok-submission-form.tsx` |
| **T1.6** | **Cập nhật & Bổ sung Unit Test cho TikWM + Production Guardrails**:<br>- Giữ 100% bài test hiện có trong `tests/be1-w6-tiktok-gamification.test.ts` pass.<br>- Thêm test mock response của TikWM API (success, link rút gọn `vt.tiktok.com`, fallback khi TikWM 429/lỗi mạng, chặn `PATCH` simulator trên Production, xác nhận `clicks/orders = 0` khi DB chưa có đơn). | `tests/be1-w6-tiktok-gamification.test.ts` (hoặc file test riêng `tests/tiktok-tikwm-production.test.ts`) |

---

### Hạng mục 2: Deploy luồng tạo Video Muse + FFmpeg (Render Docker + Cloudflare Tunnel)

| Mã Task | Công việc chi tiết | File dự kiến tác động |
| :--- | :--- | :--- |
| **T2.1** | **Tạo `Dockerfile` (Multi-stage Next.js + FFmpeg + Font tiếng Việt) & `.dockerignore`**:<br>- Base image `node:20-slim` (Debian, tránh lỗi glibc/ffmpeg-static của Alpine).<br>- Cài sẵn hệ thống: `ffmpeg`, `fonts-dejavu-core`, `fonts-noto-core`, `ca-certificates`.<br>- Thiết lập `ENV FFMPEG_PATH=/usr/bin/ffmpeg`, `NODE_ENV=production`, `PORT=3000`.<br>- Copy đầy đủ build artifacts (`.next/standalone` hoặc `.next` + `public` + `node_modules`) để chạy ổn định trên Render Web Service. | `Dockerfile`<br>`.dockerignore`<br>`next.config.ts` |
| **T2.2** | **Tạo `render.yaml` (Blueprint deploy 1-click lên Render.com)**:<br>- Khai báo dịch vụ kiểu `web` (`runtime: docker`), `healthCheckPath: /api/health`, danh sách biến môi trường mẫu (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `MUSE2API_BASE_URL`, `MUSE2API_KEY`, `GEMINI_API_KEY`, `NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR=false`). | `render.yaml` |
| **T2.3** | **Gia cố đường dẫn FFmpeg, Font tiếng Việt & Supabase Storage khi chạy trong Linux Container**:<br>- Kiểm tra `getResolvedFFmpegPath()` và `getSystemFontPath()` trong `src/lib/video-engine/ffmpeg-compositor.ts` để nhận diện chính xác `/usr/bin/ffmpeg` và font Linux (`/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf` hoặc Noto Sans) không bị lỗi ký tự ô vuông tiếng Việt.<br>- Đảm bảo khi chạy trên Cloud (container không lưu bền vững `public/videos/`), `video-generate-service.ts`, `auto-pipeline-worker.ts` và `video-upload-service.ts` luôn ưu tiên URL Public từ **Supabase Storage (`campaign-videos`)** và không crash nếu `public/videos/` chỉ đọc. | `src/lib/video-engine/ffmpeg-compositor.ts`<br>`src/lib/merchant/video-generate-service.ts`<br>`src/lib/video-engine/auto-pipeline-worker.ts` |
| **T2.4** | **Thêm trạng thái kết nối Muse2API Gateway vào `/api/health`**:<br>- Mở rộng `GET /api/health` trả thêm trạng thái `video_engine: { ffmpeg_available, muse2api_configured, muse2api_reachable, fallback_mode: "ffmpeg_ken_burns" }` (timeout 2s, không làm chậm health check của Render) để dễ kiểm tra ngay Tunnel đã thông hay chưa. | `app/api/health/route.ts` |
| **T2.5** | **Viết Runbook vận hành Deploy Render + Cloudflare Quick Tunnel + Supabase Storage**:<br>- Hướng dẫn từng bước: tạo bucket `campaign-videos` (Public) trên Supabase Cloud → Deploy Render từ GitHub → Bật Docker `muse2api` tại máy cá nhân → Chạy `cloudflared tunnel --url http://localhost:18610` → Cập nhật `MUSE2API_BASE_URL` trên Render → Kiểm tra `/api/health` → Test tạo video. | `docs/be1/render_muse_tunnel_runbook.md` (hoặc gộp trực tiếp vào cuối tài liệu triển khai) |

---

## PHẦN B — ĐIỀU KIỆN PASS (ACCEPTANCE CRITERIA) CHO TỪNG CÔNG VIỆC

### Hạng mục 1: TikWM Public API & Reseller Link Submission
- [ ] **PASS T1.1 (TikWM Live Metrics)**:
  - Nộp 1 link TikTok thật (cả dạng `https://www.tiktok.com/@user/video/...` và link rút gọn `https://vt.tiktok.com/...`) vào `POST /api/reseller/tiktok-posts`.
  - Kết quả trả về khớp số `views`, `likes`, `comments`, `shares`, `title` (caption), `authorUsername` thật từ TikTok (`metadata.metricsSource === "tikwm_live"`).
  - Khi giả lập TikWM lỗi (timeout/429), hệ thống không trả 500 mà tự fallback sang oEmbed an toàn (`metadata.metricsSource === "oembed_only"`).
- [ ] **PASS T1.2 (Zero Fake Conversion Metrics)**:
  - Với Reseller chưa có click trên `affiliate_links` và chưa có đơn trong `orders`, API trả về `clicksCount === 0`, `ordersCount === 0`, `commissionEarned === 0` (không tự nhân `views * 0.012`).
  - Khi có click thật qua `/r/[code]` và đơn thật (`status = 'paid'/'confirmed'`), API trả về đúng số lượng trong DB.
- [ ] **PASS T1.3 (Production Simulator Lock)**:
  - Khi `NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR` không bật (`false`/unset), UI `/reseller/campaigns/[id]` **không** hiển thị khối *"Chế độ Demo Dev Sandbox"* và **không** hiển thị nút *"🔥 +5.000 Views"* / *"🛒 +25 Click"*.
  - Gọi trực tiếp `PATCH /api/reseller/tiktok-posts` ở môi trường `NODE_ENV=production` trả về **HTTP 403**.
- [ ] **PASS T1.4 (Strict Auth on Production)**:
  - Gọi `POST /api/reseller/tiktok-posts` hoặc `GET /api/reseller/tiktok-posts` không có session cookie ở `NODE_ENV=production` trả về **HTTP 401** (không ghi nhầm vào `DEMO_RESELLER_ID`).
- [ ] **PASS T1.5 (Manual & Cron Metrics Refresh)**:
  - Bấm nút *"Làm mới số liệu TikTok"* gọi lại TikWM, cập nhật DB `reseller_tiktok_posts` và `last_synced_at`; bấm liên tiếp trong < 60 giây trả thông báo chờ cooldown.
  - Gọi `POST /api/reseller/tiktok-posts/sync` thiếu hoặc sai `CRON_SECRET` trả **HTTP 401**; đúng secret thì sync batch và trả summary `{ synced, failed, skipped }`.
- [ ] **PASS T1.6 (Typecheck & Tests)**:
  - `npx tsc --noEmit --incremental false` = **0 lỗi**.
  - Toàn bộ bộ test TikTok + bộ test hồi quy hiện có (`npm run test:be1:w6`, `npm run test:merchant-video-upload`) = **100% PASS**.

### Hạng mục 2: Render Docker + Cloudflare Quick Tunnel (Muse Video)
- [ ] **PASS T2.1 (Docker Build & Runtime)**:
  - `docker build -t ai-travel-reseller .` hoàn tất với exit code `0`.
  - Chạy container cục bộ (`docker run -p 3000:3000 --env-file .env.local ai-travel-reseller`), mở `http://localhost:3000/api/health` trả **HTTP 200** và `ffmpeg_available: true`.
- [ ] **PASS T2.2 (Render Blueprint)**:
  - File `render.yaml` hợp lệ cấu trúc Render Blueprint, khai báo đầy đủ biến môi trường cần thiết (không chứa secret hardcode).
- [ ] **PASS T2.3 (Linux FFmpeg & Supabase Storage Persistence)**:
  - Sinh video AI trong môi trường Linux Container (cả khi có Muse2API lẫn khi tắt Muse2API để kích hoạt Fallback FFmpeg Ken Burns + Edge-TTS):
    - Phụ đề tiếng Việt & Tour End-Card hiển thị đúng dấu tiếng Việt (không lỗi font/ô vuông).
    - File MP4 được upload thành công lên Supabase Storage bucket `campaign-videos` và phát được trực tiếp bằng URL Public `https://<project>.supabase.co/storage/v1/object/public/campaign-videos/...`.
- [ ] **PASS T2.4 (Muse Tunnel Health Check)**:
  - Khi bật `cloudflared tunnel --url http://localhost:18610` và gán `MUSE2API_BASE_URL`, `GET /api/health` báo `muse2api_reachable: true`.
  - Khi tắt Docker/Tunnel, `GET /api/health` vẫn trả HTTP 200 với `muse2api_reachable: false, fallback_mode: "ffmpeg_ken_burns"`, và tạo video tự chuyển sang FFmpeg Ken Burns không bị lỗi 500.
- [ ] **PASS T2.5 (Runbook & Verification)**:
  - Tài liệu Runbook rõ ràng, đầy đủ lệnh copy-paste để bất kỳ thành viên nào trong nhóm cũng tự mở Tunnel và deploy được trong < 10 phút.

---

## PHẦN C — RÀ SOÁT ẢNH HƯỞNG CÁC LUỒNG LIÊN QUAN (CROSS-FLOW IMPACT CHECK)

Trước khi sửa bất kỳ dòng code nào, đã rà soát toàn bộ 6 luồng có liên kết trực tiếp/gián tiếp:

| # | Luồng liên quan | File / Thành phần chính | Mức độ ảnh hưởng | Ghi chú kiểm tra sau khi hoàn thành |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Reseller Content Kit & Nộp link TikTok** | `src/components/reseller/content-kit.tsx`<br>`src/components/reseller/tiktok-submission-form.tsx` | **CAO** (Có thay đổi Workflow — xem Phần D) | Kiểm tra nộp link thật có `#TL_XXXXXX`, link thật không có `#TL_...` nhưng có từ khóa địa danh, và link sai chủ đề (vẫn bị chặn 422). |
| 2 | **Reseller Tracking Link (`/r/[code]`), Ví Hoa Hồng & Top Reseller** | `app/r/[code]/route.ts`<br>`app/api/reseller/wallet/route.ts`<br>`app/api/merchant/resellers/top/route.ts` | **TRUNG BÌNH** | Vì tắt simulator `PATCH` trên Production, số Click/Đơn/Hoa hồng chỉ tăng khi có click thật qua `/r/[code]` và thanh toán/confirm đơn thật trên Storefront hoặc AI Chat. Không còn dữ liệu ảo trộn vào Ví thật. |
| 3 | **Merchant Video Generation (Option 1 AI & Option 2 Own Video) & Auto-Pipeline** | `src/lib/merchant/video-generate-service.ts`<br>`src/lib/merchant/video-upload-service.ts`<br>`src/lib/video-engine/auto-pipeline-worker.ts` | **TRUNG BÌNH** | Đảm bảo trên Docker/Render, cả Option 1 (Muse/FFmpeg) và Option 2 (Merchant tự upload MP4) đều ưu tiên lưu & trả URL Supabase Storage `campaign-videos` thay vì chỉ dựa vào `public/videos/`. |
| 4 | **Merchant Content Approval & Gamification Points** | `app/merchant/contents/page.tsx`<br>`app/api/merchant/points/route.ts` | **THẤP** | Không thay đổi schema bảng `contents` hay RPC `award_merchant_video_points`; kiểm tra video URL từ Supabase Storage phát mượt trong thẻ `<video>`. |
| 5 | **Bộ Unit Test hiện có** | `tests/be1-w6-tiktok-gamification.test.ts`<br>`tests/merchant-video-generate-api.test.ts`<br>`tests/merchant-video-upload-and-oauth.test.ts` | **TRUNG BÌNH** | `be1-w6-tiktok-gamification.test.ts` đang test `buildDemoTikTokUrl` và `verifyTikTokVideoContent` với link demo — **phải giữ nguyên export các hàm này** để không làm vỡ test cũ. |
| 6 | **Môi trường Local Dev (`npm run dev`)** | `next.config.ts`, `.env.local` | **THẤP** | Khi chạy local (`NODE_ENV=development`), vẫn chạy `npm run dev` bình thường không bắt buộc chạy Docker; vẫn có thể bật cờ `NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR=true` nếu muốn demo giả lập. |

---

## PHẦN D — 🛑 CỔNG DỪNG & XÁC NHẬN THAY ĐỔI WORKFLOW (STOP-AND-CONFIRM GATE)

Trong quá trình rà soát, phát hiện **4 điểm thay đổi Workflow / hành vi hiện tại** so với bản code đang chạy trên nhánh `feat/final-merchant-video-oauth-audit`. **Theo đúng yêu cầu của bạn, hệ thống DỪNG TẠI ĐÂY và mô tả rõ từng thay đổi để bạn xác nhận trước khi thực hiện code:**

### Thay đổi #1: Ẩn hộp "Demo Dev Sandbox" & khóa nút "Giả lập Tương tác / Đặt vé" trên Production
- **Workflow cũ**: Trên trang `/reseller/campaigns/[id]`, hộp *"Chế độ Demo Dev Sandbox"* (2 nút điền link mẫu) và 2 nút *"🔥 +5.000 Views"* / *"🛒 +25 Click & +2 Đặt vé"* luôn hiển thị ở mọi môi trường; `PATCH /api/reseller/tiktok-posts` luôn mở công khai.
- **Workflow mới dự kiến**:
  - Khi deploy lên Render (`NODE_ENV=production`), mặc định **ẩn toàn bộ 2 khối giả lập này** và khóa `PATCH /api/reseller/tiktok-posts` (`403 Forbidden`).
  - Nếu hôm bảo vệ đồ án bạn vẫn muốn bật lại nút demo nhanh trên Render chỉ bằng 1 thao tác cấu hình, chỉ cần đổi biến môi trường `NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR=true` & `ENABLE_DEMO_SIMULATOR=true` trên Render Dashboard (không cần sửa code).
- **Vì sao cần đổi**: Tránh người dùng/giám khảo thấy nút "Giả lập +5.000 Views / +Hoa hồng Ví" trên bản Production thật (gây hiểu nhầm hệ thống toàn dữ liệu giả và tạo lỗ hổng tự cộng tiền vào Ví Reseller).

### Thay đổi #2: Số liệu Click, Đơn hàng & Hoa hồng của Video TikTok mới nộp sẽ bắt đầu từ `0` (nếu chưa có giao dịch thật)
- **Workflow cũ**: Ngay khi nộp link TikTok mới, nếu DB chưa có click/đơn nào, code tự nhân giả lập `clicks = views * 0.012` và `orders = clicks * 0.08` để hiển thị số đẹp.
- **Workflow mới dự kiến**:
  - Hiển thị **đúng số liệu thật** từ `affiliate_links.clicks_count` và `orders` (`confirmed`/`paid`). Nếu Reseller mới nộp video và chưa có ai click link `/r/[code]`, các ô này sẽ hiện **`0`**.
  - Khi Reseller (hoặc giám khảo) bấm thử vào link `/r/[code]` rồi đặt 1 đơn thử trên Storefront/AI Chat → quay lại trang sẽ thấy Click và Đơn tăng lên **thật 100%**.
- **Vì sao cần đổi**: Đảm bảo tính trung thực tuyệt đối giữa **chỉ số mạng xã hội (TikTok)** và **chỉ số thương mại (Database hệ thống)**, đúng tinh thần ghi nhận ở `docs/be1/tiktok-video-metrics-api-worker.md`.

### Thay đổi #3: Đối soát link TikTok thật qua TikWM (Điều kiện chấp nhận link)
- **Workflow cũ**: Cho phép nộp link giả dạng `https://www.tiktok.com/@danang_travel_reviewer/video/7398126543210...?tl_sig=TL_...` (video ID không hề tồn tại trên TikTok thật).
- **Workflow mới dự kiến**:
  - Khi nộp link trên Production, hệ thống gọi **TikWM API** để kiểm tra video thật trên TikTok.
  - Nếu là link TikTok **không tồn tại** (link bịa), TikWM sẽ báo không tìm thấy video → hệ thống **từ chối** (thay vì tự bịa ra số view từ hash `videoId` như trước).
  - Nếu là link TikTok **có thật** và caption có chứa `#TL_XXXXXX` hoặc từ khóa địa danh/du lịch của chiến dịch → chấp nhận và lưu đúng Views/Likes/Comments/Shares thật.
  - *(Lưu ý: Các link TikTok thật nhưng đăng video chủ đề game/lạc đề không có `#TL_...` và không có từ khóa du lịch vẫn bị từ chối 422 như cũ).*
- **Vì sao cần đổi**: Để tính năng nộp link hoạt động thực tế đúng nghĩa khi deploy, không thể để link video giả không tồn tại trên TikTok vẫn được duyệt và sinh ra hàng chục nghìn view ảo.

### Thay đổi #4: Chuyển cấu hình `next.config.ts` sang `output: "standalone"` (tùy chọn cho Docker) & lưu video bắt buộc qua Supabase Storage khi trên Render
- **Workflow cũ**: `next.config.ts` dùng build mặc định; video AI/upload lưu bản sao vào `public/videos/` rồi mới đẩy lên Supabase Storage.
- **Workflow mới dự kiến**:
  - Thêm `output: "standalone"` vào `next.config.ts` (hoặc giữ `next start` tiêu chuẩn trong Docker để không ảnh hưởng cách chạy `npm start` cục bộ — **đề xuất giữ `next start` hoặc bật `standalone` chỉ khi `DOCKER_BUILD=1`** để không làm thay đổi workflow chạy local).
  - Trên Render, `public/videos/` sẽ bị xóa mỗi lần Render redeploy/ngủ dậy, nên **bắt buộc** bucket `campaign-videos` trên Supabase Cloud phải tồn tại và ở chế độ **Public** để toàn bộ video (Option 1 AI & Option 2 Merchant upload) lưu và phát ổn định 100%.
- **Vì sao cần đổi**: Tránh tình trạng video vừa tạo xong phát được 15 phút, đến khi Render Free ngủ dậy thì mất sạch file MP4 và báo lỗi 404.

---

### Câu hỏi xác nhận trước khi bắt đầu code
Vui lòng xác nhận để mình tiến hành triển khai theo đúng kế hoạch trên:
1. Bạn **đồng ý** với cả **4 thay đổi Workflow ở Phần D** (đặc biệt là Thay đổi #1 ẩn nút giả lập bằng cờ env, Thay đổi #2 hiển thị đúng `0` click/đơn nếu chưa có giao dịch thật, Thay đổi #3 từ chối link TikTok giả không tồn tại trên Production)?
2. Với Thay đổi #4, bạn muốn mình cấu hình `Dockerfile` dùng **`output: "standalone"` chỉ khi `DOCKER_BUILD=1`** (giữ nguyên 100% cách chạy `npm run dev` / `npm start` ở local) đúng không?
3. Khi bạn xác nhận xong, mình sẽ thực hiện lần lượt **Hạng mục 1 (TikWM + DB thật)** → chạy toàn bộ test & check luồng → **Hạng mục 2 (Dockerfile + Render + FFmpeg Linux + Health check + Runbook)** → test tổng thể.
