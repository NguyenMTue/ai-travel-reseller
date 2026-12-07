# Báo Cáo Lỗi & Kế Hoạch Sửa Lỗi Theo Nhóm (TravelLink AI)

- **Nguồn dữ liệu:** `TRAVELLINK_AI_TESTCASES_STANDARD.xlsx`
- **Repository:** `nguyenmtue/ai-travel-reseller`
- **Tổng quan Test Case:** 524 TC tổng | **118 TC FAIL** | Chia thành **9 nhóm lỗi** (`BUG-01` → `BUG-09`)

---

## Phần 1: Tổng hợp 9 nhóm lỗi

| Bug ID | Mức độ | Số TC FAIL | Nhóm xử lý | Tóm tắt lỗi |
| :--- | :---: | :---: | :---: | :--- |
| **BUG-01** | **Critical** | 6 | Nhóm 1 | Phân quyền chéo (RBAC) giữa Merchant và Reseller chưa bị chặn triệt để |
| **BUG-02** | **High** | 37 | Nhóm 1 | Lỗi React Hydration `#418` do lệch múi giờ SSR (UTC) và Client (UTC+7) |
| **BUG-03** | **High** | 3 | Nhóm 1 | Modal Checkout Storefront thiếu ô nhập & áp dụng Mã Voucher cho Guest |
| **BUG-04** | **High** | 19 | Nhóm 2 | Các route `/preview/*` bị chặn 404 hoặc redirect `/login` trên môi trường production/Render |
| **BUG-05** | **High** | 7 | Nhóm 2 | `/preview/chat` và `/preview/reseller/campaigns/[id]` bị 404 trên production / thiếu fallback fixture |
| **BUG-06** | **Medium** | 7 | Nhóm 2 | `AdminNavbar` prefetch link `/preview/admin/tiktok-test` gây lỗi 404 hàng loạt |
| **BUG-07** | **Medium** | 20 | Nhóm 3 | Trang `/login` và `/register` trên mobile (390px) bị tràn ngang, `<nav>` tràn lề, nút OAuth thấp |
| **BUG-08** | **Medium** | 18 | Nhóm 3 | Input/Select trên mobile có `font-size < 16px` gây auto-zoom trên iOS; nút phụ quá thấp |
| **BUG-09** | **Low** | 1 | Nhóm 3 | Modal "Link tiếp thị & QR" không đóng khi click ra vùng backdrop |

---

## Phần 2: Chi tiết kỹ thuật từng lỗi

### Nhóm 1 — Bảo mật, Hydration & Nghiệp vụ cốt lõi (46 TC FAIL)

#### 1. `BUG-01` — Lỗ hổng phân quyền chéo Merchant / Reseller (Critical — 6 TC FAIL)
- **Hiện trạng:** `src/lib/supabase/middleware.ts` chỉ kiểm tra session đăng nhập cho `PROTECTED_PREFIXES` mà chưa chặn theo role. Các layout `app/merchant/layout.tsx` và `app/reseller/layout.tsx` kiểm tra quyền qua bảng DB (`merchants` / `resellers`), dẫn đến nếu tài khoản test có record ở cả 2 bảng hoặc thiếu guard ở middleware thì không bị chặn chéo.
- **File liên quan:**
  - `src/lib/supabase/middleware.ts`
  - `src/app/merchant/layout.tsx`
  - `src/app/reseller/layout.tsx`
- **Yêu cầu sửa:**
  - Rà soát dữ liệu seed/tài khoản test (`merchant@example.com`, `reseller@example.com`).
  - Bổ sung role guard rõ ràng trong middleware và/hoặc layout để tài khoản `merchant` không truy cập được `/reseller/*` và ngược lại (redirect về dashboard đúng role hoặc trang 403).

#### 2. `BUG-02` — Lỗi React Hydration `#418` (High — 37 TC FAIL)
- **Hiện trạng:** Server SSR trên Render chạy múi giờ **UTC**, trong khi trình duyệt client chạy **UTC+7** (`Asia/Ho_Chi_Minh`), khiến chuỗi ngày/giờ hoặc format tiền tệ giữa HTML server và client bị lệch, gây React Hydration error `#418`.
- **File liên quan:** Các helper format ngày/giờ/tiền tệ (`src/lib/*`, `toLocaleDateString`, `toLocaleTimeString`, `Intl.DateTimeFormat`, `new Date()` render trực tiếp trong JSX).
- **Yêu cầu sửa:**
  - Cố định `timeZone: "Asia/Ho_Chi_Minh"` và locale (`"vi-VN"`) ở tất cả helper format ngày giờ.
  - Với các thành phần phụ thuộc thời gian thực của client, bọc trong `useEffect` (client-only) hoặc dùng `suppressHydrationWarning` có kiểm soát.

#### 3. `BUG-03` — Thiếu ô nhập Mã Voucher tại Storefront Checkout (High — 3 TC FAIL)
- **Hiện trạng:** `src/components/storefront/storefront-checkout-modal.tsx` có logic xử lý `discount` nhưng chưa hiển thị ô input + nút áp dụng Mã Voucher cho khách (Guest) trên modal thanh toán.
- **File liên quan:**
  - `src/components/storefront/storefront-checkout-modal.tsx`
  - Các API validate voucher liên quan (nếu có).
- **Yêu cầu sửa:**
  - Thêm ô nhập mã voucher, nút "Áp dụng", trạng thái loading/lỗi/thành công.
  - Gọi API validate voucher và cập nhật lại `discount` + tổng tiền thanh toán ngay trên modal.

---

### Nhóm 2 — Route `/preview/*` & Lỗi Prefetch 404 (33 TC FAIL)

#### 4. `BUG-04` — Các route `/preview/*` bị 404 hoặc redirect `/login` (High — 19 TC FAIL)
- **Hiện trạng:** Nhiều trang `/preview/*` (ví dụ `app/preview/merchant/products/page.tsx`) đang chặn bằng `if (process.env.NODE_ENV !== "development") notFound();` hoặc bị middleware redirect về `/login`.
- **File liên quan:**
  - Các file trong `src/app/preview/**`
  - `src/lib/supabase/middleware.ts` / `src/middleware.ts`
- **Yêu cầu sửa:**
  - Thay guard cứng `NODE_ENV !== "development"` bằng biến môi trường riêng (ví dụ `ENABLE_PREVIEW_ROUTES=true`) hoặc mở theo cấu hình môi trường test/staging.
  - Đảm bảo whitelist `/preview/*` trong middleware để không bị ép redirect sang `/login`.

#### 5. `BUG-05` — Lỗi `/preview/chat` và `/preview/reseller/campaigns/[id]` (High — 7 TC FAIL)
- **Hiện trạng:** `app/preview/chat/page.tsx` và `app/preview/reseller/campaigns/[id]/page.tsx` bị guard `NODE_ENV !== "development"` gây 404 trên production; ngoài ra cần kiểm tra lại redirect ở `/preview/chat` và fallback cho fixture ID `4444...`.
- **File liên quan:**
  - `src/app/preview/chat/page.tsx`
  - `src/app/preview/reseller/campaigns/[id]/page.tsx`
- **Yêu cầu sửa:**
  - Đồng bộ cơ chế bật preview giống `BUG-04`.
  - Xử lý fallback fixture hợp lệ cho `campaigns/[id]` để không bị 404/crash khi truyền ID test.

#### 6. `BUG-06` — `AdminNavbar` prefetch `/preview/admin/tiktok-test` gây 404 (Medium — 7 TC FAIL)
- **Hiện trạng:** `src/components/admin/admin-navbar.tsx` tạo link `${root}/tiktok-test` (`/preview/admin/tiktok-test` khi `preview=true`), nhưng thư mục `app/preview/admin/` không có `tiktok-test/page.tsx`, khiến Next.js tự động prefetch và bắn lỗi 404 trong console/network.
- **File liên quan:**
  - `src/components/admin/admin-navbar.tsx`
  - `src/app/preview/admin/`
- **Yêu cầu sửa:**
  - Ẩn mục `Link TikTok Test` khi `preview === true`, hoặc đặt `prefetch={false}`, hoặc tạo trang `src/app/preview/admin/tiktok-test/page.tsx` tương ứng.

---

### Nhóm 3 — Mobile Responsive & UX (39 TC FAIL)

#### 7. `BUG-07` — Trang `/login` & `/register` tràn ngang trên Mobile 390px (Medium — 20 TC FAIL)
- **Hiện trạng:** Trên màn hình mobile 390px, trang `/login` và `/register` bị tràn ngang (`scrollWidth 448 > 390`), `<nav>` tràn lề, nút OAuth quá thấp (~26px).
- **File liên quan:**
  - `src/app/(auth)/login/**`, `src/app/(auth)/register/**`, layout auth và navbar liên quan.
- **Yêu cầu sửa:**
  - Thêm `overflow-x-hidden` ở container/layout, kiểm tra lại các phần tử có width cố định hoặc padding gây tràn.
  - Rà lại responsive của `<nav>` ở breakpoint `< 640px`.
  - Nâng chiều cao nút OAuth lên tối thiểu `min-h-[40px]` (hoặc `min-h-[44px]` chuẩn touch target).

#### 8. `BUG-08` — Font-size Input/Select < 16px trên Mobile & nút phụ thấp (Medium — 18 TC FAIL)
- **Hiện trạng:** Nhiều `input` và `select` dùng `text-xs` / `text-sm` (`10px–14px`) trên mobile khiến iOS Safari tự động zoom khi focus; một số nút phụ có chiều cao chỉ `23px–30px`.
- **File liên quan:** Các component UI dùng chung (`src/components/ui/input.tsx`, `select.tsx`, `textarea.tsx`, `button.tsx`) và các form chính.
- **Yêu cầu sửa:**
  - Chuẩn hóa input/select/textarea thành `text-base md:text-sm` (16px trên mobile, 14px trên desktop).
  - Đảm bảo các nút phụ có chiều cao tối thiểu `min-h-[36px]`.

#### 9. `BUG-09` — Modal "Link tiếp thị & QR" không đóng khi click backdrop (Low — 1 TC FAIL)
- **Hiện trạng:** Khi mở modal "Link tiếp thị & QR", click vào vùng nền mờ (backdrop) bên ngoài không đóng modal.
- **File liên quan:** Component modal "Link tiếp thị & QR" (tìm theo chuỗi `"Link tiếp thị"` hoặc `"QR"` trong `src/components/`).
- **Yêu cầu sửa:**
  - Gắn `onClick={onClose}` vào lớp overlay nền và `onClick={(e) => e.stopPropagation()}` vào khung nội dung modal (hoặc chuyển sang dùng Dialog chuẩn của Radix/shadcn có hỗ trợ đóng khi click ngoài).

---

## Phần 3: Prompt giao cho AI Agent kiểm tra & sửa theo từng nhóm

> **Cách dùng:** Copy **Master Prompt** kèm theo từng **Prompt Nhóm** (làm xong và verify từng nhóm rồi mới sang nhóm tiếp theo).

### Master Prompt (Quy tắc chung cho Agent)
```text
Bạn là Senior Fullstack Engineer phụ trách sửa lỗi cho dự án Next.js + Supabase (`ai-travel-reseller`) dựa trên file `BUG_REPORT_AND_FIX_PROMPTS.md`.

Quy tắc làm việc bắt buộc:
1. Chỉ xử lý đúng nhóm lỗi được giao trong lượt này, không sửa lan man sang nhóm khác.
2. Trước khi sửa code, hãy đọc các file liên quan, xác nhận nguyên nhân gốc rễ (root cause) và tóm tắt kế hoạch sửa ngắn gọn.
3. Sửa code gọn gàng, đúng convention của repo, không phá vỡ chức năng hiện có.
4. Sau khi sửa xong, chạy kiểm tra typecheck/lint/build (`npm run lint`, `npx tsc --noEmit`, hoặc `npm run build` nếu phù hợp) và báo cáo lại:
   - Danh sách file đã sửa
   - Cách xử lý cho từng Bug ID
   - Cách test lại để xác nhận đã pass.
```

---

### Prompt Nhóm 1: Sửa `BUG-01`, `BUG-02`, `BUG-03` (Ưu tiên cao nhất)
```text
Hãy áp dụng Master Prompt và xử lý **Nhóm 1** trong `BUG_REPORT_AND_FIX_PROMPTS.md` gồm:
- **BUG-01 (Critical):** Kiểm tra `src/lib/supabase/middleware.ts`, `src/app/merchant/layout.tsx`, `src/app/reseller/layout.tsx` và dữ liệu seed/role. Chặn triệt để việc tài khoản Merchant truy cập `/reseller/*` và Reseller truy cập `/merchant/*`.
- **BUG-02 (High):** Tìm toàn bộ chỗ format ngày/giờ/tiền tệ có nguy cơ gây React Hydration `#418` khi SSR chạy UTC còn Client chạy UTC+7. Cố định `timeZone: "Asia/Ho_Chi_Minh"` và locale `"vi-VN"`, hoặc xử lý client-only an toàn.
- **BUG-03 (High):** Kiểm tra `src/components/storefront/storefront-checkout-modal.tsx` và API voucher hiện có. Bổ sung ô nhập Mã Voucher + nút Áp dụng cho Guest, validate mã, hiển thị thông báo hợp lệ/lỗi và cập nhật lại `discount` + tổng tiền thanh toán.

Hãy kiểm tra code thực tế trước, đề xuất ngắn gọn rồi tiến hành sửa và verify.
```

---

### Prompt Nhóm 2: Sửa `BUG-04`, `BUG-05`, `BUG-06` (Preview Routes & Prefetch 404)
```text
Hãy áp dụng Master Prompt và xử lý **Nhóm 2** trong `BUG_REPORT_AND_FIX_PROMPTS.md` gồm:
- **BUG-04 (High):** Rà soát tất cả route trong `src/app/preview/**` và middleware. Thay guard `process.env.NODE_ENV !== "development"` bằng cơ chế cấu hình linh hoạt (ví dụ cho phép bật qua biến env `NEXT_PUBLIC_ENABLE_PREVIEW=true` hoặc `ENABLE_PREVIEW_ROUTES=true` với fallback phù hợp), đồng thời whitelist `/preview/*` trong middleware để không bị redirect sang `/login`.
- **BUG-05 (High):** Kiểm tra riêng `src/app/preview/chat/page.tsx` và `src/app/preview/reseller/campaigns/[id]/page.tsx`. Đồng bộ cơ chế mở preview, kiểm tra redirect ở `/preview/chat` và thêm fallback fixture hợp lệ cho `campaigns/[id]`.
- **BUG-06 (Medium):** Kiểm tra `src/components/admin/admin-navbar.tsx`. Xử lý triệt để lỗi Next.js prefetch 404 vào `/preview/admin/tiktok-test` (ẩn link khi `preview === true` hoặc tạo trang preview tương ứng + tắt prefetch nếu cần).

Hãy kiểm tra code thực tế trước, sửa sạch và xác nhận không còn lỗi 404/redirect sai trên nhóm `/preview/*`.
```

---

### Prompt Nhóm 3: Sửa `BUG-07`, `BUG-08`, `BUG-09` (Mobile Responsive & Modal UX)
```text
Hãy áp dụng Master Prompt và xử lý **Nhóm 3** trong `BUG_REPORT_AND_FIX_PROMPTS.md` gồm:
- **BUG-07 (Medium):** Kiểm tra trang `/login`, `/register`, layout auth và `<nav>` ở viewport mobile 390px. Sửa triệt để lỗi tràn ngang (`scrollWidth > 390`), chỉnh `<nav>` không tràn lề và nâng chiều cao nút OAuth lên tối thiểu `min-h-[40px]`.
- **BUG-08 (Medium):** Kiểm tra các component `input`, `select`, `textarea` dùng chung và các form chính. Đổi font-size trên mobile thành `text-base md:text-sm` để tránh iOS tự động zoom khi focus; nâng chiều cao các nút phụ lên tối thiểu `min-h-[36px]`.
- **BUG-09 (Low):** Tìm component modal "Link tiếp thị & QR" và bổ sung cơ chế đóng modal khi click vào vùng backdrop (`onClick={onClose}` trên overlay, `e.stopPropagation()` trên nội dung modal).

Hãy kiểm tra code thực tế, sửa và verify không ảnh hưởng layout desktop.
```