## 3. Kịch bản UAT luồng mua vé qua link Reseller

Phần thanh toán chỉ được ký khi UAT-04, 05 và 07 có bằng chứng từ sandbox thật và dữ liệu lưu thực tế. Checkout hiện mặc định dùng gateway demo. Gateway này có thể trả vé mô phỏng dù API không ghi được đơn. Trên build như vậy, QA chỉ ghi nhận demo giao diện và đặt tiêu chí thanh toán sandbox là **Blocked** (Q-09).

### 3.1 Môi trường và dữ liệu chuẩn bị

- Môi trường staging và sandbox thanh toán. Thiết bị: desktop, Android Chrome, iOS Safari.
- Mỗi case dùng một mã đặt chỗ riêng, trừ case gửi lặp.
- **\[Đề xuất\]** Mỗi case bắt đầu bằng phiên trình duyệt sạch (xoá cookie và bộ nhớ trang). Click A còn trong 30 ngày có thể khiến đơn "mua trực tiếp" vẫn được tính cho A.
- **\[Đề xuất\]** Lấy số dư A và B ngay trước và sau mỗi case, rồi so phần chênh. Không giao dịch song song trên hai ví này.

| Mã dữ liệu | Nội dung |
| --- | --- |
| TD-01 | Merchant M và Campaign tỷ lệ 15% |
| TD-02 | Tour có đơn mẫu tổng 1.800.000 ₫ |
| TD-03 | Link đang hoạt động của Reseller A |
| TD-04 | Link đã tắt, và một chuỗi link không tồn tại |
| TD-05 | Voucher hợp lệ của Reseller B |
| TD-06 **\[Đề xuất\]** | Voucher sai và voucher hết hạn |
| TD-07 | Số dư đầu của A và B theo từng nhóm trạng thái |

**\[Đề xuất\] Điều kiện bắt đầu:** đã ghi build/SHA, dữ liệu TD sẵn sàng, QA đọc được dữ liệu đơn, sổ và ví. **Điều kiện kết thúc:** mọi case có kết quả và bằng chứng, không còn lỗi sai tiền, sai người hưởng hoặc ghi trùng.

### 3.2 Kịch bản chính

Thao tác và kết quả cốt lõi theo nguồn. Các bước được viết chi tiết hơn để QA thực hiện.

#### UAT-01 · Mở link hợp lệ (HH-02)

1. Dùng trình duyệt khách, chưa đăng nhập, mở /r/\[code\] của A.
2. Ghi lại mã phản hồi và địa chỉ chuyển hướng trong tab Network hoặc công cụ tương đương.
3. Tra dữ liệu tracking theo thời điểm mở link.

**Mong đợi:** HTTP 302 tới đúng storefront, tour và Reseller A. Có click hợp lệ trong dữ liệu tracking.

#### UAT-02 · Link sai, link tắt, mua trực tiếp (HH-01, HH-02)

1. Mở link không tồn tại, sau đó mở link đã tắt.
2. Mở phiên sạch mới, vào thẳng storefront và mua tour.
3. So số dư A và B trước và sau.

**Mong đợi:** hai link lỗi đưa tới trang thông báo phù hợp. Đơn mua trực tiếp là organic. Số dư hai ví giữ nguyên.

#### UAT-03 · Kiểm tra biểu mẫu

1. Từ link A, chọn gói, ngày và số lượng.
2. Lần lượt để trống từng trường bắt buộc, rồi nhập số điện thoại sai.
3. Sửa dữ liệu và sang bước VietQR.

**Mong đợi:** lỗi hiện tại đúng trường. Dữ liệu hợp lệ được sang VietQR. Tên gói và tổng tiền khớp trang chọn vé.

#### UAT-04 · Mua thành công qua link A (HH-03, HH-04)

1. Từ link A, tạo đơn 1.800.000 ₫ không dùng voucher. Ghi booking\_reference.
2. Trước khi thanh toán, kiểm tra đơn, vé và ví.
3. Trên sandbox, xác nhận giao dịch đúng số tiền và đúng mã đơn.
4. Kiểm tra E-Ticket, đơn, dòng sổ và ví A.

**Trước xác nhận:** đơn chờ, chưa phát vé, số khả dụng giữ nguyên. **Sau xác nhận:** E-Ticket khớp mã đơn. Có đúng một dòng hoa hồng cho A: tỷ lệ 15%, gộp 270.000 ₫, phí sàn 54.000 ₫, ròng 216.000 ₫. Số khả dụng của A tăng đúng 216.000 ₫, B không đổi.

#### UAT-05 · Thanh toán thiếu tiền hoặc sai mã (HH-05)

1. Tạo đơn mới, trên sandbox gửi giao dịch thiếu tiền.
2. Tạo đơn mới khác, gửi giao dịch đúng tiền nhưng sai mã đơn.

**Mong đợi:** đơn mục tiêu vẫn chờ, chưa phát vé, số khả dụng giữ nguyên.

#### UAT-06 · Voucher B trên link A (HH-01)

1. Đi qua link A, áp voucher hợp lệ của B, thanh toán sandbox.
2. Mở phiên mới qua link A, áp voucher sai. Làm tương tự với voucher hết hạn và tiếp tục mua.

**Mong đợi:** voucher hợp lệ tạo đúng một dòng cho B, A nhận 0. Voucher lỗi được báo rõ và đơn vẫn thuộc A. Số tiền hoa hồng kỳ vọng của B chỉ tính được sau khi chốt Q-02 và biết tỷ lệ áp dụng. QA phải ghi trước số này, không lấy theo số hệ thống trả về.

#### UAT-07 · Chống ghi trùng (HH-06)

1. Bấm nút xác nhận hai lần liên tiếp.
2. Tải lại trang kết quả.
3. Dùng chức năng sandbox gửi lại cùng sự kiện thanh toán.
4. Đếm đơn, dòng hoa hồng và vé theo merchant\_id + booking\_reference.

**Mong đợi:** một đơn, một khoản hoa hồng, cùng kết quả vé. Số dư chỉ tăng một lần.

#### UAT-08 · Đồng bộ trạng thái (HH-05)

1. Chuẩn bị đơn chờ, đã xác nhận, đã chi trả và đã hủy trên UAT.
2. Với mỗi đơn, so trạng thái ở đơn, sổ và ví.

**Mong đợi:** ba nơi nhất quán. Đơn chờ hoặc hủy đóng góp 0 ₫ vào số khả dụng. Khoản đã chi nằm ở nhóm đã chi trả.

#### UAT-09 · Trải nghiệm di động

1. Chạy lại luồng mua trên Android Chrome và iOS Safari.
2. Mở bàn phím khi điền biểu mẫu, gây một lỗi nhập, cuộn qua VietQR và E-Ticket.

**Mong đợi:** thao tác được trường nhập, thông báo lỗi và nút chính. Tổng tiền, mã đơn và vé khớp dữ liệu đối chiếu.

### 3.3 Case bổ sung \[Đề xuất\]

| Mã | Tình huống | Kết quả mong đợi |
| --- | --- | --- |
| UAT-10 | Click ngay trong và ngay ngoài mốc 30 ngày | Trong hạn được phân bổ, ngoài hạn thì không |
| UAT-11 | Truy cập bị bộ lọc bot nhận diện, sau đó mua | Click không được dùng để phân bổ |
| UAT-12 | Mở link A, sau đó link của Reseller khác, rồi mua | Theo quy tắc chốt ở Q-05. Blocked khi chưa chốt |
| UAT-13 | Đơn dùng tỷ lệ mặc định qua cả đường RPC và API | Cùng tỷ lệ và cùng số tiền. Blocked khi chưa chốt Q-01 |
| UAT-14 | Trên môi trường thử, gây lỗi sau khi ghi đơn, trước khi ghi hoa hồng | Không mất dấu: transaction hoàn tác, hoặc đối soát phát hiện SL-05 |

### 3.4 Bằng chứng và ghi kết quả

Mỗi lần chạy lưu: build/SHA, thiết bị, mã đặt chỗ, ảnh từng bước, mã giao dịch sandbox, và ảnh hoặc bản trích dữ liệu đơn, sổ, ví. Phải che thông tin khách.

- **Pass:** mọi kết quả mong đợi đạt và đủ bằng chứng.
- **Fail:** có ít nhất một kết quả sai.
- **Blocked:** thiếu môi trường, dữ liệu hoặc quyết định để kết luận.

| Case | Kết quả | Build/SHA · thiết bị | Mã đặt chỗ · mã giao dịch | Link bằng chứng | Lỗi / ghi chú |
| --- | --- | --- | --- | --- | --- |
| UAT-01 | Chưa chạy |  |  |  |  |
| UAT-02 | Chưa chạy |  |  |  |  |
| UAT-03 | Chưa chạy |  |  |  |  |
| UAT-04 | Chưa chạy |  |  |  |  |
| UAT-05 | Chưa chạy |  |  |  |  |
| UAT-06 | Chưa chạy |  |  |  |  |
| UAT-07 | Chưa chạy |  |  |  |  |
| UAT-08 | Chưa chạy |  |  |  |  |
| UAT-09 | Chưa chạy |  |  |  |  |

Tham chiếu: src/lib/storefront/checkout.ts · tests/storefront-referral-checkout.spec.ts
