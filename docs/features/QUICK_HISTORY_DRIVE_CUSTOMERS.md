# Quick History liên kết khách hàng Drive — local, 2026-12-01

Form 「履歴を追加」 tìm mã/tên folder khách trực tiếp dưới root demo v2. Chọn gợi ý lưu Drive folder ID và root server; tên hiển thị là snapshot do backend đọc từ Drive, không phải tên client tự khai. Hỗ trợ cursor và nút xem thêm để không bỏ khách ngoài trang đầu; tìm kiếm theo tên Drive giữ nguyên văn. Không crawl file hoặc tải nội dung tài liệu.

## Tối ưu tìm khách — 2026-12-01

Sau phản hồi chậm, picker chuyển từ hai lần đọc provider trong listing đầy đủ sang query tối giản chỉ folder trực tiếp tại root, 100 tên/ID mỗi trang. Cache server 60 giây theo root/generation/search/cursor, kiểm tra active User/Employee/case.view và feature trước cache. Không lưu lỗi provider; sau app tạo/đổi tên/trash/restore mục tại root, generation đổi để không dùng tên cũ. Khi lưu note vẫn đọc metadata Drive thật, không dùng cache để quyết định quyền hoặc liên kết.

Trang tải danh mục sau khi feed đã trả về để không chặn danh sách lịch sử ban đầu. Các trang catalog được đọc tuần tự một lần; hiển thị dữ liệu đã nhận ngay. Gõ tìm kiếm lọc tại máy (NFKC, không phân biệt hoa/thường), không tạo/hủy request Drive theo từng từ khóa. Dropdown render 20 kết quả/lượt và nút xem thêm mở thêm 20 kết quả đã tải. Danh mục giữ trong bộ nhớ của trang qua các lần đóng/mở form, phân tách theo user và bỏ khi rời trang/mất quyền. 「候補を更新」 làm mới có chủ động, giữ dữ liệu đã nhận khi đang tải hoặc lỗi. Không polling hoặc lưu danh mục trong localStorage.

Đo chỉ đọc trên root demo 8 khách bằng `php scripts/qa-drive-workspace.php benchmark-customers`: luồng listing cũ 1851,06 ms, catalog cold 1646,32 ms, catalog warm 122,68 ms. Đây là một lần đo local, không cam kết mọi kết nối Drive có cùng độ trễ. Lần đầu vẫn phụ thuộc Google; gõ và mở lại form dùng dữ liệu tại máy.

Kiểm tra bản tối ưu: 34 backend tests / 640 assertions gồm số request cache hit/miss, TTL, refresh, invalidation, quyền trước cache và kiểm tra folder sống lúc lưu; 3 frontend tests gồm phân trang/dedup, tìm cục bộ không gọi thêm provider, abort và cursor lặp. Lint và build đạt. Browser Staff local: 8 lựa chọn ban đầu, gõ nhanh `R → R-0 → r-048`, chọn bằng phím, mở lại có đủ 8 lựa chọn, manual refresh và 390px không tràn ngang. Không thêm ghi chú hoặc thay dữ liệu Drive trong lần kiểm tra tối ưu.

Danh sách gắn badge 「Drive顧客」; link 「顧客フォルダーを開く」 nằm trong phần 「対応内容」, chỉ hiện khi mở chi tiết lịch sử và dẫn tới đúng folder trong demo v2. Bản ghi liên kết DB trước đây được ghi rõ 「旧DBの顧客」; tên nhập tay vẫn 「手入力」. Giữ các bộ lọc/tác giả/ngày/phân trang/chi tiết/sao chép hiện có. Nội dung ghi chú lưu MySQL, không tạo hay sửa file Drive. Không tự ghép hai khách trùng tên hoặc tạo Client SQL/folder mới từ tên nhập tay.

Quyền dựa trên quyết định owner cho demo v2: active User/Employee, case.view, feature bật và root cố định. Khi tạo, backend chặn root, thư mục con, file, folder trash và ID ngoài root; không nhận root/author từ client. Khi đọc, Drive entries bị ẩn nếu mất case.view, feature tắt hoặc root cấu hình thay đổi; không coi entry Drive là ghi chú tự nhập công khai. Liên kết cũ SQL tiếp tục theo CaseAccessService. Retry cùng UUID không nhân đôi, vẫn kiểm tra quyền xem và actor/nội dung, không yêu cầu lại metadata Drive cho bản ghi đã lưu.

Migration mới chỉ thêm hai cột và index, đã chạy local bằng `scripts/migrate-quick-history-drive-local.php` có guard môi trường/host/database; hai lịch sử cũ không đổi. Không chạy production, không push/deploy.

Kiểm tra: 32 backend tests / 603 assertions (Drive workspace và QuickHistory); frontend transport test + 7 Drive tests; lint và build. Browser Staff local tìm H-001/R-048 từ Drive thật, tạo một ghi chú QA trên DB local, hiển thị nội dung và link mở đúng H-001. Kiểm tra 390px/dark và 1440px/light không tràn ngang. Ghi chú QA có marker riêng được archive private trước cleanup bằng helper chỉ khớp đúng nội dung/actor/root/folder của lần thử; không ghi hoặc xóa gì trên Drive.
