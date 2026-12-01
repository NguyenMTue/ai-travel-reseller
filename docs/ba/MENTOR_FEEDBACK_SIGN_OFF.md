## 4. Điều phối nghiệm thu tiêu chí Mentor với QA Lead

Cả năm tiêu chí chưa có kết luận trong hồ sơ này. Checkout mobile là trọng tâm sprint và cung cấp bằng chứng đầu cuối cho tiêu chí hoa hồng. Trạng thái bàn giao lấy theo bản nguồn và backlog sprint 16/11 (docs/SPRINT\_TASKS\_2026\_11\_16.md), cần cập nhật trước phiên nghiệm thu. Mọi phân công là đề xuất theo vai trò, chưa được người nhận xác nhận.

### 4.1 Tiêu chí và điều kiện ký

| Mã | Tiêu chí và điều kiện ký | Đầu mối (đề xuất) | Trạng thái bàn giao | Kết luận |
| --- | --- | --- | --- | --- |
| M-01 | **Video review tự động:** 40–50 giây, dọc 9:16, B-roll chuyển động, lồng tiếng AI tiếng Việt, rubric từ 8,5/10 | QA video + Backend Media | Báo cáo cũ: 5 mẫu, trung bình 9,74/10. Cần gắn bằng chứng với build nghiệm thu | Chưa kết luận |
| M-02 | **Hoa hồng Reseller:** UAT-04, 06, 07, 08 đạt; chênh lệch 0 ₫; đúng người hưởng; không trùng | QA Data + Backend Commerce | Có audit trước. Còn tỷ lệ mặc định, voucher và thanh toán sandbox qua luồng tích hợp | Chưa kết luận |
| M-03 | **Top Reseller và lọc ngân sách:** ngân sách tối đa 12% thì 12% hiện, 12,01% bị loại | QA FE + Merchant Backend | Có modal và API. Chưa có kết quả chạy cho build bàn giao | Chưa kết luận |
| M-04 | **Nộp link TikTok, tự phân tích:** link hợp lệ tạo bản ghi, hiện view, like, comment từ nguồn đo | QA API + TikTok Backend | Có test trong repo. Cần bằng chứng từ form đến bản ghi và số liệu | Chưa kết luận |
| M-05 | **Gamification Merchant:** snapshot đầu 0 điểm, tăng đúng công thức đã duyệt, xử lý lặp không tăng, widget khớp sổ | QA Data + Merchant Backend + PO | Chờ chốt nguồn điểm, biểu điểm và phạm vi quyền lợi | Chưa kết luận |

### 4.2 Kiểm tra, bằng chứng và phụ thuộc \[Đề xuất\]

| Mã | Phép kiểm | Bằng chứng tối thiểu | Phụ thuộc |
| --- | --- | --- | --- |
| M-01 | Đo thời lượng và tỷ lệ khung, xem và nghe từng video, chấm rubric. Mỗi mẫu đạt từ 8,5, vì điểm trung bình có thể che mẫu trượt | File video, thông số file, phiếu chấm, build/SHA | Chốt số mẫu và cách tính điểm đạt |
| M-02 | UAT-04, 06, 07, 08 và đối soát mục 1.6 | Gói bằng chứng mục 3.4, bảng đối soát | Q-01, Q-02, Q-09. Case biên: Q-03, Q-04, Q-05 |
| M-03 | Lọc 12% và 12,01%, thứ tự sắp xếp, danh sách rỗng | Dữ liệu đầu vào, phản hồi API, ảnh modal | Chốt tiêu chí xếp hạng và xử lý đồng hạng |
| M-04 | Link hợp lệ, link sai, gửi trùng, lỗi nguồn dữ liệu | Ảnh form, bản ghi, số liệu nguồn kèm giờ đo | Truy cập nguồn đo TikTok |
| M-05 | GM-01 đến GM-10, thêm kiểm phí nếu demo đổi thưởng | Snapshot, dòng sổ, số dư, ảnh widget sau tải lại | M-04, Q-06, Q-07; Q-08 nếu có hạng hoặc đổi thưởng |

Tham chiếu theo nguồn: docs/qa/ai-video-rubric-report-w6.md (M-01) · src/components/merchant/reseller-leaderboard-modal.tsx (M-03) · tests/be1-w6-tiktok-gamification.test.ts (M-04).

### 4.3 Thứ tự điều phối \[Đề xuất\]

Các bước dùng mốc tương đối vì bản nguồn không nêu lịch của từng bước. D là ngày họp nghiệm thu, do QA Lead chốt.

| Mốc | Việc cần làm | Đầu mối | Đầu ra |
| --- | --- | --- | --- |
| D−3 | Chốt Q-01, Q-02, Q-06. Xác nhận sandbox Q-09 | PO, Backend, QA Lead, tích hợp thanh toán | Nhật ký quyết định |
| D−2 | Đóng băng build/SHA, chuẩn bị dữ liệu TD và đầu mối nhận lỗi | QA Lead, Backend | Môi trường sẵn sàng |
| D−2 đến D−1 | Chạy checkout mobile và M-02 trước, rồi M-04 → M-05. M-01 và M-03 chạy song song | Các nhóm QA | Kết quả và bằng chứng |
| D−1 | Phân loại lỗi, sửa và chạy lại. Đổi build thì chạy lại các case bị ảnh hưởng | QA Lead, đầu mối lỗi | Danh sách lỗi còn mở |
| D | Rà bằng chứng từng tiêu chí và kết luận | QA Lead, PO, Mentor | Biên bản nghiệm thu |

Các quyết định không kịp D−3 làm tiêu chí phụ thuộc giữ trạng thái Blocked.

### 4.4 Mức lỗi và cách kết luận \[Đề xuất\]

| Mức | Ví dụ | Ảnh hưởng |
| --- | --- | --- |
| S1 | Sai tiền, sai người hưởng, ghi trùng, phát vé khi chưa trả tiền, lộ dữ liệu khách | Chặn ký |
| S2 | Luồng chính lỗi trên một thiết bị mục tiêu, widget lệch sổ | Chặn ký tiêu chí liên quan |
| S3 | Lỗi hiển thị không ảnh hưởng thao tác và số liệu | Có thể ký kèm ghi chú, hạn sửa và người chịu trách nhiệm |

- **Đạt:** mọi điều kiện ký đúng trên cùng build nghiệm thu, đủ bằng chứng.
- **Không đạt:** đã chạy được và có điều kiện sai.
- **Blocked:** chưa thể kết luận do thiếu quyết định, môi trường hoặc dữ liệu. Không tính là đạt.

Kết quả test cũ, test mô phỏng hoặc gateway demo chỉ là tham khảo, không thay cho bằng chứng trên build nghiệm thu.

### 4.5 Chốt phiên nghiệm thu \[Đề xuất, chờ Q-10\]

Bản nguồn dừng ở câu "Cách chốt phiên nghiệm thu. QA Lead xác nhận". Quy trình dưới đây là bản nháp để QA Lead bổ sung hoặc thay thế.

1. QA Lead xác nhận build/SHA, môi trường và danh sách người dự.
2. Rà lần lượt M-02, M-04, M-05, M-01, M-03: bằng chứng, lỗi mở, quyết định còn thiếu.
3. QA Lead đề nghị kết luận từng tiêu chí. PO xác nhận quy tắc nghiệp vụ. Mentor xác nhận theo yêu cầu của mình.
4. Mỗi mục chưa đạt có đầu mối, việc cần làm và ngày kiểm lại.
5. Lưu biên bản cùng đường dẫn gói bằng chứng.

| Trường biên bản | Nội dung |
| --- | --- |
| Ngày, build/SHA, môi trường |  |
| Người dự |  |
| Kết quả M-01 đến M-05 |  |
| Lỗi còn mở (mã, mức, đầu mối, hạn) |  |
| Ngoại lệ được duyệt (lý do, người duyệt) |  |
| QA Lead xác nhận |  |
| PO xác nhận |  |
| Mentor xác nhận |  |

### 4.6 Nhật ký quyết định

| Mã câu hỏi | Quyết định | Người quyết định | Ngày | Case cần chạy lại |
| --- | --- | --- | --- | --- |
| Q-01 |  |  |  | UAT-13, đối soát M-02 |
| Q-02 |  |  |  | UAT-04, UAT-06 |
| Q-03 |  |  |  | F-04 |
| Q-04 |  |  |  | UAT-08, đóng kỳ |
| Q-05 |  |  |  | UAT-12 |
| Q-06 |  |  |  | GM-01 đến GM-08 |
| Q-07 |  |  |  | GM-05 |
| Q-08 |  |  |  | GM-09, GM-10, kiểm phí |
| Q-09 |  |  |  | UAT-04, 05, 07 |
| Q-10 |  |  |  | Mục 4.5 |
