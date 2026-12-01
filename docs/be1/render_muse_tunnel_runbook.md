# Runbook Vận hành: Deploy Render Docker + Cloudflare Quick Tunnel (Muse AI) + TikWM Production

Hướng dẫn từng bước triển khai và vận hành hệ thống **TravelLink AI** trên **Render.com** (0đ) kết hợp **TikWM Public API** (Reseller nộp link TikTok thật), **Supabase Storage (`campaign-videos`)**, và **Cloudflare Quick Tunnel** nối tới Docker `muse2api` khi demo/bảo vệ đồ án.

---

## 1. Kiến trúc tổng quan

```mermaid
flowchart LR
    U["Người dùng / Reseller / Merchant"] --> R["Render Web Service (Next.js Docker + FFmpeg + Fonts VN)"]
    R -->|"Nộp & Sync link TikTok"| TW["TikWM Public API (Fallback: TikTok oEmbed)"]
    R -->|"Click /r/code, Orders & Ví"| SB["Supabase Cloud Postgres"]
    R -->|"Lưu & phát MP4 vĩnh viễn"| SBS["Supabase Storage (Bucket: campaign-videos)"]
    R -->|"Tạo cảnh AI 9:16 (khi bật Tunnel)"| CF["Cloudflare Quick Tunnel (trycloudflare.com)"]
    CF -->|"HTTP localhost:18610"| M["Docker muse2api (Máy cá nhân)"]
    R -.->|"Circuit Breaker (khi tắt Tunnel/401)"| FF["FFmpeg Ken Burns + Edge-TTS (0đ trên Render)"]
```

- **Chi phí vận hành**: **0đ** (Render Free Web Service Docker + Supabase Cloud Free + Cloudflare Quick Tunnel + TikWM Public API).
- **Tính bền vững video**: Mọi video AI (Option 1) và video Merchant tự upload (Option 2) đều ưu tiên đẩy lên **Supabase Storage (`campaign-videos`)**, không bị mất khi container Render ngủ dậy hoặc redeploy.
- **Tự động dự phòng (Circuit Breaker)**: Nếu tắt máy cá nhân hoặc chưa bật `cloudflared`, hệ thống không lỗi 500 mà tự chuyển sang dựng video 9:16 bằng **FFmpeg Ken Burns + Edge-TTS** ngay trong container Render (`ffmpeg_available: true`).

---

## 2. Bước 1 — Kiểm tra Bucket `campaign-videos` trên Supabase Cloud

1. Đăng nhập **Supabase Dashboard** → chọn project của bạn (`ykfosnwbgphlwpufnxrd`).
2. Vào mục **Storage** → kiểm tra bucket **`campaign-videos`**:
   - Nếu chưa có → bấm **New bucket**, đặt tên `campaign-videos`, **bật Public bucket = ON**.
   - Nếu đã có → vào **Edit bucket** đảm bảo **Public bucket = ON** để URL dạng `https://<project>.supabase.co/storage/v1/object/public/campaign-videos/...` phát trực tiếp trong `<video>` của Merchant & Reseller.
3. Kiểm tra nhanh qua HTTP `GET /api/health`: trường `checks.storage.status` phải trả về `"up"`.

---

## 3. Bước 2 — Deploy lên Render.com (Blueprint `render.yaml` hoặc Docker thủ công)

### Cách A: Deploy 1-click bằng Blueprint (`render.yaml`)
1. Push nhánh code lên GitHub.
2. Vào [Render Dashboard](https://dashboard.render.com/) → **New +** → **Blueprint** → chọn repository `ai-travel-reseller` và nhánh tương ứng.
3. Render tự đọc `render.yaml` (`runtime: docker`, `dockerfilePath: ./Dockerfile`, `healthCheckPath: /api/health`).

### Cách B: Tạo Web Service Docker thủ công
- **Environment / Runtime**: `Docker`
- **Dockerfile Path**: `./Dockerfile`
- **Health Check Path**: `/api/health`
- **Region**: `Singapore`

### Bảng Biến môi trường (Environment Variables trên Render)

| Biến môi trường | Giá trị mẫu / Nguồn lấy | Ghi chú |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | Bắt buộc giữ `production` |
| `PORT` | `3000` | Cổng mặc định khớp `Dockerfile` |
| `HOSTNAME` | `0.0.0.0` | Bắt buộc để Render bind network |
| `FFMPEG_PATH` | `/usr/bin/ffmpeg` | FFmpeg Debian cài sẵn trong container |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://ykfosnwbgphlwpufnxrd.supabase.co` | Lấy từ `.env.local` / Supabase Settings |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `<anon-key>` | Lấy từ Supabase API Settings |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `<publishable-key>` | Khớp giá trị Anon/Publishable Key |
| `SUPABASE_SERVICE_ROLE_KEY` | `<service-role-key>` | Bắt buộc để ghi Storage & DB server-side |
| `NEXT_PUBLIC_APP_URL` | `https://<ten-app>.onrender.com` | Cập nhật theo URL Render cấp |
| `GEMINI_API_KEY` | `<gemini-key>` | Dùng cho AI Agent / kịch bản |
| `GROQ_API_KEY` | `<groq-key>` | (Tùy chọn) Sinh kịch bản nhanh hơn |
| `MUSE2API_KEY` | `<api-key-cua-muse2api>` | Key cấu hình trên Docker `muse2api` |
| `MUSE2API_BASE_URL` | `https://<random>.trycloudflare.com` | **Cập nhật mỗi lần bật Quick Tunnel mới** |
| `MUSE2API_MODEL` | `muse-video` | Mặc định `muse-video` |
| `MUSE2API_TIMEOUT_MS` | `180000` | Timeout polling tạo video (3 phút) |
| `NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR` | `false` | `false` để ẩn hộp Demo Sandbox trên UI |
| `ENABLE_DEMO_SIMULATOR` | `false` | `false` để khóa `PATCH` giả lập (HTTP 403) |
| `CRON_SECRET` | `<chuoi-bi-mat-ngau-nhien>` | Tự sinh trong `render.yaml` cho API batch sync |

> [!TIP]
> **Mẹo khi cần Demo nhanh nút giả lập trên Render lúc bảo vệ đồ án**:
> Nếu muốn bật lại tạm thời hộp *"Demo Dev Sandbox"* và nút *"🔥 +5.000 Views / +25 Click"* ngay trên Render mà **không cần sửa code**, chỉ cần đổi cả 2 biến `NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR=true` và `ENABLE_DEMO_SIMULATOR=true` trên Render Dashboard rồi bấm **Manual Deploy → Clear build cache & deploy** (vì `NEXT_PUBLIC_*` được nhúng lúc build Docker).

---

## 4. Bước 3 — Khởi động Docker `muse2api` trên máy cá nhân

Bật Docker Desktop trên máy cá nhân và kiểm tra container `muse2api` đang lắng nghe ở cổng `18610`:

```bash
# Kiểm tra các container đang chạy
docker ps

# Nếu container muse2api đã tồn tại nhưng đang dừng, bật lại:
docker start muse2api

# Kiểm tra cổng localhost:18610 đã phản hồi chưa
curl -s http://localhost:18610/v1/models -H "Authorization: Bearer <MUSE2API_KEY>"
```

Kết quả mong đợi trả về danh sách model có `"muse-video"`.

---

## 5. Bước 4 — Cài đặt & Mở Cloudflare Quick Tunnel (`cloudflared`)

Không cần tên miền riêng hay thẻ tín dụng:

### Cài đặt `cloudflared` (chỉ làm 1 lần)
- **Windows (PowerShell)**:
  ```powershell
  winget install --id Cloudflare.cloudflared
  ```
- **macOS (Homebrew)**:
  ```bash
  brew install cloudflared
  ```
- **Ubuntu / Debian**:
  ```bash
  curl -L --output cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
  sudo dpkg -i cloudflared.deb
  ```

### Mở Tunnel trỏ vào cổng `18610`
Chạy lệnh sau và **giữ nguyên cửa sổ Terminal này mở trong suốt buổi demo**:

```bash
cloudflared tunnel --url http://localhost:18610
```

Terminal sẽ in ra đường dẫn công khai dạng:
```text
+--------------------------------------------------------------------------------------------+
|  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |
|  https://random-words-example.trycloudflare.com                                            |
+--------------------------------------------------------------------------------------------+
```

Copy chính xác URL `https://....trycloudflare.com` (không có dấu `/` ở cuối).

---

## 6. Bước 5 — Cập nhật `MUSE2API_BASE_URL` trên Render & Kiểm tra `/api/health`

1. Mở **Render Dashboard** → chọn service `ai-travel-reseller` → **Environment**.
2. Sửa `MUSE2API_BASE_URL` = `https://random-words-example.trycloudflare.com`.
3. Lưu thay đổi (**Save Changes**) — Render sẽ tự khởi động lại service nhanh mà không cần rebuild image nếu chỉ đổi biến runtime (`MUSE2API_BASE_URL`).
4. Kiểm tra Endpoint Health Check:

```bash
curl -s https://<ten-app>.onrender.com/api/health
```

Kết quả mong đợi:
```json
{
  "status": "healthy",
  "video_engine": {
    "ffmpeg_available": true,
    "ffmpeg_path": "/usr/bin/ffmpeg",
    "muse2api_configured": true,
    "muse2api_reachable": true,
    "fallback_mode": "ffmpeg_ken_burns"
  }
}
```

- Khi **Tunnel BẬT**: `muse2api_reachable: true`.
- Khi **Tunnel TẮT** (tắt máy cá nhân): `/api/health` vẫn trả **HTTP 200** với `muse2api_reachable: false, fallback_mode: "ffmpeg_ken_burns"`.

---

## 7. Bước 6 — Kịch bản kiểm tra vận hành End-to-End (< 10 phút)

### A. Kiểm tra Video AI & Fallback
1. Đăng nhập Merchant trên Render → vào chiến dịch → chọn **Tạo Video AI** (hoặc Auto-Pipeline).
2. **Khi Tunnel đang BẬT**: kiểm tra log Render gọi tới `trycloudflare.com/v1/videos`; video trả về có URL bắt đầu bằng `https://<project>.supabase.co/storage/v1/object/public/campaign-videos/...` và chữ phụ đề / Tour End-Card hiển thị chuẩn tiếng Việt (không lỗi ô vuông).
3. **Khi tắt `cloudflared` (hoặc dừng `muse2api`)**: tạo lại 1 video mới → hệ thống không trả lỗi 500 mà tự kích hoạt Circuit Breaker dựng bằng **FFmpeg Ken Burns + Edge-TTS** và upload lên `campaign-videos`.

### B. Kiểm tra TikWM Live & Conversion Thật (Reseller)
1. Đăng nhập tài khoản Reseller trên Render → vào `/reseller/campaigns/[id]`.
   - Xác nhận **không** có hộp *"Chế độ Demo Dev Sandbox"* và **không** có nút giả lập Views/Clicks.
2. Dán 1 link TikTok **công khai có thật** (dạng `https://www.tiktok.com/@.../video/...` hoặc `https://vt.tiktok.com/...`) có caption chứa `#TL_...` hoặc địa danh du lịch của chiến dịch → bấm **Xác nhận & Cào số liệu**.
   - Kiểm tra số `Lượt xem`, `Thả tim`, `Bình luận`, `Chia sẻ` khớp với video thật trên TikTok (`Nguồn: TikWM Live`).
   - Kiểm tra `Click vào Link Reseller` và `Số lượt đặt vé` hiển thị đúng **`0`** nếu chưa có giao dịch thật.
3. Bấm thử link affiliate `/r/[code]` của Reseller → đặt thử 1 đơn hàng thanh toán/confirm → quay lại trang chiến dịch và bấm **"Làm mới số liệu TikTok"** → Click và Đơn tăng đúng theo DB thật.
   - Bấm lại lần 2 ngay lập tức (< 60s) → hiển thị thông báo chờ cooldown.

### C. Gọi Batch Sync bằng Cron (tùy chọn)
Có thể dùng cron-job.org (0đ) gọi mỗi 30–60 phút tới:
```bash
curl -X POST https://<ten-app>.onrender.com/api/reseller/tiktok-posts/sync \
  -H "Content-Type: application/json" \
  -H "x-cron-secret: <CRON_SECRET>" \
  -d '{"limit":20,"minAgeMs":1800000}'
```

---

## 8. Xử lý sự cố thường gặp (Troubleshooting)

| Triệu chứng | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| `muse2api_reachable: false` trong `/api/health` | `cloudflared` bị tắt, đổi URL mới sau khi chạy lại, hoặc Docker `muse2api` chưa bật | Bật `docker start muse2api` → chạy lại `cloudflared tunnel --url http://localhost:18610` → dán URL mới vào `MUSE2API_BASE_URL` trên Render. |
| Muse AI báo lỗi `401` / `会话认证失败` | Cookie phiên đăng nhập tài khoản Muse AI trong container `muse2api` hết hạn | Cập nhật lại Cookie trong cấu hình `muse2api` rồi `docker restart muse2api`. Trong lúc chưa cập nhật, hệ thống tự fallback sang FFmpeg Ken Burns. |
| TikWM fallback sang `oEmbed` (`views: 0`) | TikWM Free Public API giới hạn tốc độ **1 request/giây** | Chờ 60s rồi bấm **"Làm mới số liệu TikTok"**; thông tin caption/author vẫn được lấy từ oEmbed và số liệu cũ (nếu có) không bị ghi đè về 0. |
| Video báo 404 sau khi Render ngủ dậy | Bucket `campaign-videos` chưa để Public hoặc thiếu `SUPABASE_SERVICE_ROLE_KEY` | Kiểm tra `checks.storage.status === "up"` ở `/api/health` và bật Public cho bucket `campaign-videos` trên Supabase. |
| Render Free phản hồi chậm ở request đầu tiên | Render Free sleep sau 15 phút không có traffic | Có thể ping `HEAD /api/health` trước khi demo 30 giây để container thức dậy. |
