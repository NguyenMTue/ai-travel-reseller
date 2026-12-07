# Báo Cáo Lỗi Tester V5 & Hướng Dẫn Sửa Lỗi Giao Cho BE2 (`ai-travel-reseller`)

- **Nguồn báo cáo:** `reports/TRAVELLINK_AI_TESTCASES_STANDARD_V5.xlsx` (chạy kiểm thử trên môi trường Render trước khi đẩy bản sửa local mới nhất)
- **Tổng quan Test Case trong V5:** **457 TC** tổng (`411 PASS` · **45 FAIL** · `1 SKIPPED` — `TC-04-058` *Out of Scope: Tạo Video AI*)
- **Phạm vi lỗi trong V5:** **6 nhóm lỗi** (`BUG-01` → `BUG-06`, tổng 45 TC FAIL)
- **Nhánh làm việc:** `deploy/render-production`

> **Lưu ý quan trọng cho BE2 trước khi bắt đầu:**
> Trước khi giao báo cáo V5 này cho BE2, nhiều lỗi ở đợt kiểm thử trước (RBAC chéo Merchant/Reseller, 404 các route `/preview/*`, prefetch 404 `/preview/admin/tiktok-test`, Voucher Checkout Storefront, Modal Backdrop "Link tiếp thị & QR", phần lớn Hydration `/admin/payouts` và Mobile Login/Input) **đã được sửa trước và đẩy lên nhánh `deploy/render-production`**.
> Vì vậy, **BE2 tuyệt đối KHÔNG viết lại hoặc ghi đè các phần đã hoàn thiện**, mà tập trung dứt điểm các lỗi **CHƯA SỬA** hoặc **CÒN SÓT / CẦN HARDEN**, đồng thời chạy kiểm thử xác nhận (verify) toàn bộ trên bản deploy mới nhất.

---

## Phần 1: Đối Chiếu Trạng Thái 6 Lỗi Trong Report V5

| Bug ID (V5) | Mức độ | Số TC FAIL | Trạng thái hiện tại trong Codebase | Nhiệm vụ của BE2 |
| :--- | :---: | :---: | :--- | :--- |
| **BUG-04** | **Medium** | **2** | **CHƯA SỬA** *(Mới trong V5)* | **Bắt buộc sửa code:** Sửa vỡ layout Mobile tiêu đề `"Sản phẩm nổi bật"` trên `/merchant` (+ bonus badge `GOLD`) |
| **BUG-05** | **Medium** | **1** | **CHƯA SỬA** *(Mới trong V5)* | **Bắt buộc sửa code + DB:** Sửa lỗi mã hóa UTF-8 tên Admin `"Qu?n tr? vin TravelLink (...)"` trên `/admin` |
| **BUG-01** | **High** | **30** | **ĐÃ SỬA 1 PHẦN** (`/admin/payouts` đã sửa; `/merchant/contents` còn sót) | **Bắt buộc hoàn thiện:** Sửa dứt điểm `/merchant/contents` và harden `format-vn.ts` dùng `formatToParts` |
| **BUG-03** | **Medium** | **8** | **ĐÃ SỬA PHẦN LỚN** (Auth layout, form, CSS mobile đã sửa) | **Harden & verify:** Bổ sung `viewport` meta, `overflow-x: clip` ở `html, body`, wrap `.auth-oauth-role-bar` và test lại luồng login -> redirect trên Mobile |
| **BUG-02** | **High** | **3** | **ĐÃ SỬA TRƯỚC** (UI + API validate + pricing + unit test đã có) | **Không code lại — Chỉ verify live:** Test 3 case voucher trên Storefront Checkout & đối soát `orders/confirm` |
| **BUG-06** | **Low** | **1** | **ĐÃ SỬA TRƯỚC** (`TrackingLinkDialog` + unit test đã có) | **Không code lại — Chỉ verify live:** Test click vùng nền tối (backdrop) để đóng modal `"Link tiếp thị & QR"` |

### Tổng hợp các phần đã được sửa trước (BE2 giữ nguyên, chỉ verify)

Để tránh trùng lặp công việc, dưới đây là danh sách các phần đã có sẵn trên `deploy/render-production`:
- **RBAC chéo Merchant / Reseller & Preview routes / Prefetch 404 (đã pass trong V5):** `src/lib/supabase/portal-rbac.ts`, `src/lib/supabase/middleware.ts`, `app/merchant/layout.tsx`, `app/reseller/layout.tsx`, `src/lib/preview-mode.ts`, `app/preview/**`, `app/preview/admin/tiktok-test/page.tsx`, `src/components/admin/admin-navbar.tsx`, `tests/group1-rbac-hydration-voucher.test.ts`, `tests/group2-preview-routes.test.ts`.
- **Hydration `/admin/payouts` (một phần của `BUG-01`):** `src/lib/format-vn.ts` và `src/components/admin/admin-payouts-management.tsx` (đã thay `toLocaleDateString` / `toLocaleTimeString` bằng `formatDateVN` / `formatTimeVN`).
- **Storefront Checkout Voucher (`BUG-02`):** `src/components/storefront/storefront-checkout-modal.tsx`, `app/api/storefront/voucher/validate/route.ts`, `src/lib/storefront/voucher.ts`, `src/lib/storefront/pricing.ts`, `src/lib/storefront/booking.ts`.
- **Mobile Auth overflow & Touch targets (`BUG-03` phần lớn):** `app/(auth)/layout.tsx`, `src/components/auth/auth-form.tsx`, `app/globals.css` (`.auth-shell`, `.auth-main`, `.auth-google-btn`, `.auth-social-secondary-btn`, `@media (max-width: 767px)`, `@media (max-width: 640px)`).
- **Modal Backdrop "Link tiếp thị & QR" (`BUG-06`):** `src/components/reseller/tracking-link.tsx`, `src/lib/reseller/tracking-dialog.ts`, `src/components/reseller/tracking-link.module.css` (`.dialog` đã có `padding: 0`), `tests/group3-mobile-ux-modal.test.ts`.

---

## Phần 2: Chi Tiết Lỗi & Hướng Giải Quyết Cho BE2

### Task 1 (`BUG-01` — High — 30 TC FAIL): Dứt điểm React Hydration `#418` trên `/merchant/contents` và `/admin/payouts`

- **Danh sách TC FAIL (30 TC):**
  - `/admin/payouts` (Desktop): `TC-03-011` → `TC-03-021` (11 TC)
  - `/admin/payouts` (iPhone `390x844`): `TC-07-031` → `TC-07-035` (5 TC)
  - `/admin/payouts` (Android `393x851`): `TC-07-096` → `TC-07-100` (5 TC)
  - `/merchant/contents` (Desktop): `TC-04-049` → `TC-04-057` (9 TC)
- **Hiện trạng & Nguyên nhân gốc rễ (Root Cause):**
  1. Server Render trên Render chạy múi giờ **UTC**, trong khi trình duyệt client của người dùng/tester chạy **UTC+7 (`Asia/Ho_Chi_Minh`)**, làm lệch chuỗi ngày/giờ giữa HTML SSR và DOM Client dẫn đến `Minified React error #418`.
  2. Trên `/admin/payouts`: File `src/components/admin/admin-payouts-management.tsx` **đã được sửa trước** sang dùng `formatDateVN` và `formatTimeVN` từ `src/lib/format-vn.ts` (báo cáo V5 chạy trên bản deploy cũ hơn trước khi push bản sửa này).
  3. **Điểm CHƯA SỬA còn sót trên `/merchant/contents`:** Tại `src/components/merchant/content-approval-list.tsx` dòng 616 vẫn gọi trực tiếp:
     ```tsx
     Tạo lúc: {new Date(item.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
     ```
     Ngoài ra, `Intl.DateTimeFormat("vi-VN", ...).format(date)` trong `src/lib/format-vn.ts` vẫn có thể khác nhau nhẹ về dấu phân cách (dấu `,` hoặc khoảng trắng giữa giờ và ngày) giữa ICU của Node.js (Linux server) và ICU của Chrome/Safari client.
- **File cần kiểm tra / sửa:**
  - `src/lib/format-vn.ts`
  - `src/components/merchant/content-approval-list.tsx` (dòng 616)
  - Rà soát thêm `app/admin/payouts/page.tsx`, `app/merchant/contents/page.tsx`, `src/components/admin/admin-payouts-management.tsx`
- **Hướng giải quyết chi tiết cho BE2:**
  1. **Harden `src/lib/format-vn.ts` bằng `formatToParts`:**
     - Cập nhật `formatDateVN`, `formatTimeVN`, `formatDateTimeVN` dùng `new Intl.DateTimeFormat("vi-VN", { timeZone: VN_TIMEZONE, ... }).formatToParts(date)` rồi lấy từng part (`day`, `month`, `year`, `hour`, `minute`, `second`) ghép chuỗi thủ công:
       - `formatDateVN`: `${day}/${month}/${year}`
       - `formatTimeVN`: `${hour}:${minute}` (hoặc `${hour}:${minute}:${second}` khi `options?.includeSeconds`)
       - `formatDateTimeVN`: `${hour}:${minute}:${second} ${day}/${month}/${year}`
     - Giữ nguyên chữ ký hàm và định dạng đầu ra chính xác như cũ để pass toàn bộ assertions trong `tests/group1-rbac-hydration-voucher.test.ts` (`"16/11/2026"`, `"01:30"`, `"01:30:00"`, `"01:30:00 16/11/2026"`).
  2. **Sửa `src/components/merchant/content-approval-list.tsx` (dòng 616):**
     - Import `formatDateTimeVN` từ `@/src/lib/format-vn`.
     - Thay `{new Date(item.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` bằng `{formatDateTimeVN(item.created_at)}`.
  3. **Rà soát toàn diện 2 route bị fail:**
     - Kiểm tra tất cả component render dưới `/admin/payouts` và `/merchant/contents` để bảo đảm không còn `toLocaleDateString`, `toLocaleTimeString`, `toLocaleString` trên `Date`, hoặc `Date.now()` / `Math.random()` chạy trực tiếp trong render JSX (chỉ cho phép gọi trong event handler như `onClick` hoặc `useEffect`).
- **Cách verify:**
  - Chạy `node --experimental-strip-types --test tests/group1-rbac-hydration-voucher.test.ts`.
  - Chạy `next build` & `next start` với biến môi trường `TZ=UTC`, mở trình duyệt (múi giờ UTC+7) truy cập `/admin/payouts` và `/merchant/contents`, kiểm tra Console sạch hoàn toàn không còn `Minified React error #418` hay hydration warning.

---

### Task 2 (`BUG-04` — Medium — 2 TC FAIL — CHƯA SỬA): Sửa vỡ bố cục Mobile tiêu đề `"Sản phẩm nổi bật"` trên `/merchant`

- **Danh sách TC FAIL (2 TC):**
  - `TC-07-043` (`iPhone 390x844`): `[iPhone 390x844] Kiểm tra bố cục khối tiêu đề "Sản phẩm nổi bật" & "10 sản phẩm thực tế từ hệ thống" trên Dashboard Merchant (/merchant)`
  - `TC-07-108` (`Android 393x851`): `[Android 393x851] Kiểm tra bố cục khối tiêu đề "Sản phẩm nổi bật" & "10 sản phẩm thực tế từ hệ thống" trên Dashboard Merchant (/merchant)`
- **Ảnh lỗi tham khảo:** `reports/screenshots/errors/fail-TC-07-109-android-393x851-merchant-visible-inputs-have-font-size-16px-.png`
- **Hiện trạng & Nguyên nhân gốc rễ:**
  - Tại `src/components/merchant/dashboard.tsx` dòng 210–235, `<div className="panel-heading">` chứa:
    - Bên trái: `<div>` bọc `<h2>Sản phẩm nổi bật</h2>` và `<p>10 sản phẩm thực tế từ hệ thống</p>`
    - Bên phải: `<div className="flex items-center gap-2">` chứa 2 nút `+ Thêm sản phẩm` và `Quản lý chi tiết ↗`
  - Trong `app/globals.css` dòng 1253–1258, `.panel-heading` đặt `display: flex; align-items: center; justify-content: space-between;`, nhưng tại `@media (max-width: 760px)` (dòng 2001–2003) chỉ đổi padding (`padding: 20px 16px 16px;`) mà **không đổi `flex-direction: column`**, trong khi cụm 2 nút không cho phép xuống hàng (`flex items-center gap-2`).
  - Hệ quả trên màn hình `390px`/`393px`: hai nút chiếm gần hết chiều ngang, ép `<div>` chữ bên trái còn vài pixel khiến chữ `"Sản phẩm nổi bật"` và `"10 sản phẩm thực tế từ hệ thống"` rớt từng chữ cái thành 1 cột dọc dài.
  - **Lỗi kèm theo quan sát được trên cùng ảnh lỗi (`fail-TC-07-109`):** Trong `src/components/merchant/merchant-points-widget.tsx` dòng 207–211, badge hạng `{data?.tier}` (`GOLD`) thiếu `whitespace-nowrap shrink-0`, nên bị ngắt thành `GOL` / `D` trên mobile.
- **File cần kiểm tra / sửa:**
  - `app/globals.css` (dòng 1253–1267 và dòng 2001–2003)
  - `src/components/merchant/dashboard.tsx` (dòng 209–235)
  - `src/components/merchant/merchant-points-widget.tsx` (dòng 205–212) — sửa kèm lỗi ngắt chữ `GOLD`
- **Hướng giải quyết chi tiết cho BE2:**
  1. Trong `app/globals.css` bên trong `@media (max-width: 760px)` (quanh dòng 2001):
     ```css
     .panel-heading {
       padding: 20px 16px 16px;
       flex-direction: column;
       align-items: flex-start;
       gap: 12px;
     }
     ```
     Kiểm tra các nơi khác có dùng `.panel-heading` (nếu có) để đảm bảo không ảnh hưởng layout.
  2. Trong `src/components/merchant/dashboard.tsx` (dòng 210–235):
     - Thêm `min-w-0` vào khối `<div>` chứa `<h2>` và `<p>`.
     - Đổi `<div className="flex items-center gap-2">` thành `<div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">` để 2 nút xếp gọn bên dưới tiêu đề trên mobile và tự xuống dòng nếu màn hình quá hẹp (`320px–360px`).
  3. *(Bonus)* Trong `src/components/merchant/merchant-points-widget.tsx` dòng 207–211:
     - Thêm `whitespace-nowrap shrink-0` vào `<span>` hiển thị `{data?.tier}` và đảm bảo container tiêu đề dùng `flex-wrap` hợp lý để badge `GOLD` luôn nằm trọn trên 1 dòng.
- **Cách verify:**
  - Mở `/merchant` (hoặc `/preview/merchant`) ở viewport `390x844` và `393x851`, chụp/kiểm tra tiêu đề `"Sản phẩm nổi bật"` và `"10 sản phẩm thực tế từ hệ thống"` hiển thị ngang đầy đủ, nằm gọn phía trên 2 nút `+ Thêm sản phẩm` và `Quản lý chi tiết ↗`; badge `GOLD` không bị tách dòng `GOL` / `D`.

---

### Task 3 (`BUG-05` — Medium — 1 TC FAIL — CHƯA SỬA): Sửa lỗi mã hóa UTF-8 tên Super Admin trên `/admin`

- **Danh sách TC FAIL (1 TC):**
  - `TC-03-048`: `Kiểm tra hiển thị tên tài khoản Super Admin trên góc phải thanh điều hướng /admin`
- **Ảnh lỗi tham khảo:** `reports/screenshots/errors/fail-TC-03-048-admin-header-encoding-mojibake.png`
- **Hiện trạng & Nguyên nhân gốc rễ:**
  - Trong `app/actions/auth.ts` dòng 550, chuỗi fallback khi seed tài khoản demo `admin@travellink.ai` trong code là UTF-8 chuẩn (`"Quản trị viên TravelLink (Super Admin)"`).
  - Tuy nhiên trên DB thực tế (bảng `public.admins.name` hoặc `auth.users.raw_user_meta_data.full_name` của tài khoản `admin@travellink.ai`), dữ liệu đã bị lưu hỏng mã hóa (mojibake / replacement char) thành `"Qu?n tr? vin TravelLink (Super Admin)"` (hiển thị trên UI là `Qu?n tr? vin TravelLink (...` kèm nhãn `SUPER_ADMIN`).
  - Tại `src/lib/admin/admin-access.ts` dòng 109 và dòng 134, server đọc trực tiếp `adminRecord.name` hoặc `user.user_metadata?.full_name` và truyền thẳng xuống `AdminNavbar` (`src/components/admin/admin-navbar.tsx` dòng 116) mà không có lớp kiểm tra/khử lỗi mã hóa.
  - Ngoài ra, tại `src/components/admin/admin-navbar.tsx` dòng 116 có `max-w-[170px] truncate` khiến chuỗi dài bị cắt thành `(...`.
- **File cần tạo / sửa:**
  - Tạo migration SQL mới trong `supabase/migrations/` (ví dụ `supabase/migrations/20261207100000_fix_admin_utf8_display_name.sql`)
  - `src/lib/admin/admin-access.ts` (dòng 109, 134)
  - `src/components/admin/admin-navbar.tsx` (dòng 115–120)
- **Hướng giải quyết chi tiết cho BE2:**
  1. **Sửa tận gốc dữ liệu trong Database (Migration SQL):**
     - Tạo migration cập nhật `public.admins` và `auth.users`:
       - Đặt lại `name = 'Quản trị viên TravelLink (Super Admin)'` cho bản ghi có `lower(email) = 'admin@travellink.ai'` (hoặc nơi `name LIKE '%?%' OR name LIKE '%' || chr(65533) || '%'`).
       - Cập nhật `auth.users.raw_user_meta_data` cho `lower(email) = 'admin@travellink.ai'` để sửa lại key `full_name` thành `'Quản trị viên TravelLink (Super Admin)'`.
     - Chạy/apply migration này lên Supabase production/staging (lưu ý file SQL phải lưu chuẩn UTF-8 không BOM hoặc SQL escape an toàn, không chạy qua terminal Windows bị dính codepage CP1252/CP437).
  2. **Thêm lớp phòng vệ ở Application (`src/lib/admin/admin-access.ts`):**
     - Thêm helper export `sanitizeAdminDisplayName(rawName: unknown, email?: string | null): string`:
       - Trim chuỗi đầu vào. Nếu rỗng, hoặc chứa ký tự replacement `\uFFFD` (``), hoặc có dấu `?` nằm giữa chữ cái / cụm lỗi quen thuộc (ví dụ `/\uFFFD|\p{L}\?\p{L}|\?\s/u`), coi là dữ liệu hỏng mã hóa và fallback về tên UTF-8 sạch (`"Quản trị viên TravelLink"` nếu là `admin@travellink.ai`, hoặc `"Quản trị viên"` / `"Super Admin"`).
     - Áp dụng `sanitizeAdminDisplayName(...)` cho cả hai nhánh trả về ở dòng 109 (`user.user_metadata?.full_name`) và dòng 134 (`adminRecord.name`).
  3. **Tinh chỉnh hiển thị Navbar (`src/components/admin/admin-navbar.tsx`):**
     - Kiểm tra `max-w-[170px]` ở dòng 116: cân nhắc mở rộng lên `max-w-[240px]` hoặc giữ tên hiển thị sạch gọn (`"Quản trị viên TravelLink"` hoặc hiển thị đầy đủ) để không bị cắt cụt `(...`.
- **Cách verify:**
  - Viết unit test cho `sanitizeAdminDisplayName` kiểm tra case mojibake `"Qu?n tr? vi\uFFFDn TravelLink (Super Admin)"` -> trả về chuỗi tiếng Việt có dấu hợp lệ, không chứa `?` hay `\uFFFD`.
  - Sau khi apply migration lên DB, đăng nhập `admin@travellink.ai` tại `/admin`, kiểm tra góc phải navbar hiển thị đúng tiếng Việt UTF-8 sạch, không còn `?` hay ký tự lỗi ``.

---

### Task 4 (`BUG-03` — Medium — 8 TC FAIL — ĐÃ SỬA PHẦN LỚN, CẦN HARDEN & VERIFY): Tràn ngang Mobile trên `/login`, `/register` & trạng thái sau khi Login

- **Danh sách TC FAIL (8 TC):**
  - `iPhone 390x844`: `TC-07-006`, `TC-07-008` (`/login`); `TC-07-011`, `TC-07-013` (`/register`)
  - `Android 393x851`: `TC-07-071`, `TC-07-073` (`/login`); `TC-07-076`, `TC-07-078` (`/register`)
- **Hiện trạng & Nguyên nhân:**
  - Phần lớn lỗi tràn ngang và nút OAuth thấp trên `/login`, `/register` **đã được sửa trước** trong `app/(auth)/layout.tsx` (`overflow-x-hidden`), `src/components/auth/auth-form.tsx`, và `app/globals.css` (`.auth-shell`, `.auth-main`, `.auth-card`, `@media (max-width: 760px)` và `@media (max-width: 640px)`).
  - **Tuy nhiên vẫn còn 3 điểm cần harden để xử lý triệt để hiện tượng tester mô tả** (*"tràn chiều ngang trên mobile, phải zoom nhỏ lại mới vừa và sau khi login chuyển trang vẫn giữ trạng thái bị tràn/zoom"*):
    1. Trong `app/layout.tsx` dòng 31: `export const viewport: Viewport = { themeColor: "#204e4c", viewportFit: "cover" };` — **chưa khai báo tường minh `width: "device-width", initialScale: 1`**. Nếu thiếu hoặc bị trình duyệt mobile giữ scale zoom sau chuyển trang SPA từ trang tràn trước đó, trang kế tiếp giữ nguyên trạng thái scale sai.
    2. Trong `app/globals.css` dòng 35–45: `html` và `body` chưa có `max-width: 100%; overflow-x: clip;` để khóa triệt để mọi trang con tránh đẩy rộng `document.documentElement.scrollWidth`. *(Quan trọng: dùng `overflow-x: clip`, KHÔNG dùng `overflow-x: hidden` trên `html, body` vì `hidden` sẽ làm mất `position: sticky` của `AdminNavbar` và các sticky header khác).*
    3. Trong `app/globals.css` dòng 756–772: `.auth-oauth-role-bar` chưa có `flex-wrap: wrap` và `.auth-oauth-role-label` có `white-space: nowrap`, dễ ép rộng trên màn hình hẹp nếu được render.
- **File cần kiểm tra / sửa:**
  - `app/layout.tsx` (dòng 31)
  - `app/globals.css` (dòng 35–45 và quanh dòng 756–778 / `@media (max-width: 640px)`)
- **Hướng giải quyết chi tiết cho BE2:**
  1. Trong `app/layout.tsx` dòng 31:
     ```ts
     export const viewport: Viewport = {
       width: "device-width",
       initialScale: 1,
       themeColor: "#204e4c",
       viewportFit: "cover",
     };
     ```
  2. Trong `app/globals.css`:
     - Trên `html, body` thêm `max-width: 100%; overflow-x: clip;`.
     - Tại `@media (max-width: 640px)` bổ sung `.auth-oauth-role-bar { flex-wrap: wrap; }` và `.auth-oauth-role-label { white-space: normal; }`.
- **Cách verify:**
  - Chạy `node --experimental-strip-types --test tests/group3-mobile-ux-modal.test.ts`.
  - Chạy Playwright / DevTools mobile emulation ở `390x844` và `393x851`:
    - Truy cập `/login` và `/register`: xác nhận `document.documentElement.scrollWidth <= window.innerWidth` và `<nav class="legal-links">` nằm gọn trong viewport.
    - Đăng nhập thực tế từ `/login` để điều hướng sang `/merchant`, `/reseller/campaigns`, `/admin`: xác nhận trang đích không bị giữ trạng thái tràn ngang hay scale lệch.

---

### Task 5 (`BUG-02` & `BUG-06` — 4 TC FAIL — ĐÃ SỬA TRƯỚC, CHỈ CẦN VERIFY LIVE)

BE2 **không cần viết lại** 2 lỗi dưới đây vì code và unit test đã có sẵn trên nhánh `deploy/render-production`, chỉ cần verify lại sau khi deploy bản mới lên Render:

1. **`BUG-02` — Storefront Checkout Mã Voucher (`High` — 3 TC: `TC-06-033`, `TC-06-034`, `TC-06-035`)**
   - **Đã sửa tại:** `src/components/storefront/storefront-checkout-modal.tsx`, `app/api/storefront/voucher/validate/route.ts`, `src/lib/storefront/voucher.ts`, `src/lib/storefront/pricing.ts`, `src/lib/storefront/booking.ts`.
   - **BE2 cần verify live:**
     - Case 1 (Valid): Mở modal đặt vé VietQR cho Guest, nhập `TRAVELLINK5` (-5%), `VIP10` (-10%) hoặc mã đối tác `CAMP-RESL` (-5%), bấm `"Áp dụng"` -> hiển thị thông báo thành công, trừ tiền giảm giá đúng, tổng tiền cập nhật ngay và gửi đúng `totalAmount` khi thanh toán.
     - Case 2 (Invalid): Nhập mã sai (`INVALID123`, `EXPIRED`) -> hiển thị thông báo lỗi đỏ (`role="alert"`), không trừ tiền.
     - Case 3 (Empty): Để trống bấm `"Áp dụng"` -> hiển thị thông báo yêu cầu nhập mã voucher, không crash.
     - *(Kiểm tra thêm nếu cần)*: Xác nhận `app/api/storefront/orders/confirm/route.ts` lưu đúng đơn hàng khi Guest áp voucher đối tác (có `refCode` + `totalAmount` đã giảm giá).

2. **`BUG-06` — Modal `"Link tiếp thị & QR"` đóng khi click Backdrop (`Low` — 1 TC: `TC-05-032`)**
   - **Đã sửa tại:** `src/components/reseller/tracking-link.tsx`, `src/lib/reseller/tracking-dialog.ts`, `src/components/reseller/tracking-link.module.css` (`.dialog` dùng `padding: 0` để `<dialog>` chỉ chiếm phần backdrop ngoài `.body`, phân biệt click trực tiếp backdrop vs kéo chuột từ trong `.body` ra ngoài).
   - **BE2 cần verify live:**
     - Mở `/reseller/campaigns/[id]` -> bấm `"Tạo link"` -> bấm ra vùng nền tối bên ngoài hộp thoại -> modal đóng bình thường; bấm/kéo chọn text bên trong hộp thoại không làm đóng nhầm.

---

## Phần 3: Prompt Giao Việc Cho AI Agent Của BE2

### Master Prompt (Copy kèm Task Prompt bên dưới)

```text
Bạn là Backend / Fullstack Engineer (BE2) phụ trách xử lý các lỗi còn lại trong báo cáo Tester V5 cho dự án Next.js + Supabase (`ai-travel-reseller`) theo tài liệu `docs/be2/BE2_TESTER_V5_BUGFIX_TASKS.md`.

Quy tắc bắt buộc:
1. Đọc kỹ `docs/be2/BE2_TESTER_V5_BUGFIX_TASKS.md` trước khi sửa bất kỳ file nào.
2. KHÔNG viết lại hoặc ghi đè các lỗi đã được sửa trước trên nhánh `deploy/render-production` (`BUG-02` Voucher Checkout, `BUG-06` Modal Backdrop, phần `/admin/payouts` của `BUG-01` trừ khi cần harden `src/lib/format-vn.ts`, và các file preview/RBAC đã pass).
3. Trước khi sửa từng file, đọc đoạn code liên quan, xác nhận nguyên nhân gốc rễ, giữ nguyên comment/docstring hiện có không liên quan.
4. Với sửa DB (`BUG-05`), tạo file migration SQL trong `supabase/migrations/` chuẩn UTF-8 và hướng dẫn/apply an toàn lên Supabase.
5. Sau khi sửa xong, bắt buộc chạy kiểm tra đầy đủ:
   - `npx tsc --noEmit`
   - `node --experimental-strip-types --test tests/group1-rbac-hydration-voucher.test.ts tests/group2-preview-routes.test.ts tests/group3-mobile-ux-modal.test.ts tests/supabase-refresh-token.test.ts`
   - `npm run lint` và `npm run build` (hoặc chạy test liên quan nếu có thay đổi thêm)
   - Kiểm tra trực tiếp trên browser / Playwright desktop & mobile (390x844, 393x851).
6. Báo cáo kết quả theo từng Bug ID (`BUG-01`, `BUG-03`, `BUG-04`, `BUG-05`, `BUG-02`, `BUG-06`), liệt kê file đã sửa, migration đã chạy và bằng chứng test pass.
```

### Task Prompt Cho BE2 (Pha 1: Sửa Code + Pha 2: Regression & Live Verify)

```text
Hãy áp dụng Master Prompt và thực hiện toàn bộ nhiệm vụ BE2 trong `docs/be2/BE2_TESTER_V5_BUGFIX_TASKS.md` theo 2 pha:

### Pha 1 — Sửa các lỗi chưa sửa / còn sót trong V5:
1. **BUG-01 (High — 30 TC, trọng tâm `/merchant/contents` & `format-vn.ts`):**
   - Cập nhật `src/lib/format-vn.ts` để `formatDateVN`, `formatTimeVN`, `formatDateTimeVN` dùng `Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", ... }).formatToParts(date)` ghép chuỗi cố định (`DD/MM/YYYY`, `HH:mm[:ss]`, `HH:mm:ss DD/MM/YYYY`) tránh lệch ICU giữa Node.js UTC và browser UTC+7.
   - Sửa `src/components/merchant/content-approval-list.tsx` dòng 616 sang dùng `formatDateTimeVN(item.created_at)` thay cho `toLocaleString`.
   - Rà soát nhanh `app/admin/payouts/**` và `app/merchant/contents/**` để chắc chắn không còn `toLocale*` ngày/giờ hoặc `Date.now()`/`Math.random()` chạy trong JSX render.
2. **BUG-04 (Medium — 2 TC, CHƯA SỬA):**
   - Trong `app/globals.css` ở `@media (max-width: 760px)`, sửa `.panel-heading` thành `flex-direction: column; align-items: flex-start; gap: 12px;`.
   - Trong `src/components/merchant/dashboard.tsx`, thêm `min-w-0` cho khối tiêu đề và `flex-wrap w-full sm:w-auto` cho cụm 2 nút (`+ Thêm sản phẩm`, `Quản lý chi tiết ↗`) để tiêu đề `"Sản phẩm nổi bật"` không bị ép rớt từng chữ cái trên mobile 390px/393px.
   - Sửa kèm lỗi rớt chữ badge `GOLD` trong `src/components/merchant/merchant-points-widget.tsx` (thêm `whitespace-nowrap shrink-0`).
3. **BUG-05 (Medium — 1 TC, CHƯA SỬA):**
   - Tạo migration SQL trong `supabase/migrations/` để sửa lại UTF-8 cho `public.admins.name` và `auth.users.raw_user_meta_data.full_name` của `admin@travellink.ai` thành `"Quản trị viên TravelLink (Super Admin)"` (và bất kỳ row admin nào có `?` hoặc `\uFFFD`).
   - Thêm helper `sanitizeAdminDisplayName` trong `src/lib/admin/admin-access.ts` để chặn/fallback nếu DB trả về chuỗi hỏng mã hóa, áp dụng cho cả dòng 109 và 134.
   - Kiểm tra độ rộng hiển thị tên trong `src/components/admin/admin-navbar.tsx` và viết unit test cho `sanitizeAdminDisplayName`.
4. **BUG-03 (Medium — 8 TC, Harden Mobile Auth & chuyển trang):**
   - Bổ sung `width: "device-width", initialScale: 1` vào `viewport` trong `app/layout.tsx`.
   - Thêm `max-width: 100%; overflow-x: clip;` cho `html, body` trong `app/globals.css` (dùng `clip` để không làm hỏng `sticky` navbar).
   - Bổ sung `flex-wrap: wrap` cho `.auth-oauth-role-bar` và `white-space: normal` cho `.auth-oauth-role-label` ở `@media (max-width: 640px)`.

### Pha 2 — Verify toàn bộ (bao gồm các lỗi đã sửa trước):
1. Chạy `npx tsc --noEmit`, unit tests (`group1`, `group2`, `group3`, `supabase-refresh-token`), và `npm run build`.
2. Kiểm tra trên browser / Playwright (desktop `1440x900` và mobile `390x844`, `393x851`) các flow:
   - `/admin/payouts` và `/merchant/contents`: 0 lỗi Console, 0 React Hydration `#418` (test với server `TZ=UTC`).
   - `/merchant`: khối `"Sản phẩm nổi bật"` + badge `GOLD` hiển thị gọn gàng trên mobile.
   - `/admin`: tên tài khoản `admin@travellink.ai` hiển thị đúng tiếng Việt UTF-8 sạch.
   - `/login` -> đăng nhập -> chuyển trang đích: `scrollWidth <= innerWidth` trước và sau khi login.
   - **BUG-02** (Storefront Checkout Voucher: valid `TRAVELLINK5` / `VIP10`, invalid, empty) và **BUG-06** (click backdrop đóng modal `"Link tiếp thị & QR"`): xác nhận chạy đúng trên bản live.
```
