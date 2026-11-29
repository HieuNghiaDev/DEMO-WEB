# Quản lý lịch sử nhanh

## Cách sử dụng

Mở mục **クイック履歴 / Quản lý lịch sử nhanh** trên sidebar, hoặc `/quick-history`. Bấm **+ 履歴を追加 / Thêm lịch sử**, chọn khách từ gợi ý hoặc nhập tên, chọn thời gian sự việc và nhập nội dung. Người thêm, mã nhân viên và thời gian thêm được server tự ghi.

Tên tự nhập chỉ tạo bản ghi lịch sử, không tự tạo khách hàng trong bảng clients. Bản ghi này dùng chung cho tài khoản đang hoạt động. Chọn khách đã có sẽ liên kết bản ghi với khách; gợi ý và lịch sử liên kết chỉ hiện trong phạm vi khách được phép xem. Không thay đổi quyền chọn tài liệu, tạo task hay duyệt hồ sơ.

Danh sách có tìm theo tên/nội dung, lọc người thêm và ngày sự việc, phân trang 20 dòng, nút tải lại. Không có sửa/xóa hoặc đồng bộ nền trong phiên bản đầu. Thời gian sự việc và thời gian thêm được hiển thị riêng.

## Triển khai

- Frontend: `EmployeeManagement/frontend/src/features/quick-history/`; tích hợp trong App.tsx và Sidebar.tsx.
- Backend: QuickHistoryController, QuickHistoryEntry và ba route `/api/quick-history`, `/api/quick-history/clients`.
- Migration: `2026_11_25_120000_create_quick_history_entries_table.php`.
- Không thêm dependency.

Migration đã chạy riêng trên MySQL local `127.0.0.1:3306/employee_management` sau kiểm tra APP_ENV và đích kết nối. Không chạy migration khác, không push/deploy hoặc thay đổi Railway cho tính năng này.

## Xác minh ngày 2026-11-25

- PHPUnit QuickHistoryTest: **7 tests, 112 assertions**, SQLite `:memory:`; kiểm tra actor/thời gian tin cậy, quyền khách hàng, tài khoản khách/không hoạt động, xác thực đầu vào, phân trang/bộ lọc, giữ ranh giới truy cập sau xóa khách, chống lưu trùng và gửi lại từ tài khoản khác.
- Chạy bằng PowerShell trong backend: `$env:SESSION_CONNECTION='sqlite'` rồi `php vendor/phpunit/phpunit/phpunit --filter QuickHistoryTest`. SESSION_CONNECTION đáp ứng guard của fixture B21 hiện có; không dùng MySQL thật trong test.
- PHP lint ba file backend mới và route:list: đạt.
- `npm run build`: đạt; Vite vẫn cảnh báo các chunk lớn hơn 500 kB.
- Browser kiểm tra component thật bằng fixture API trong bộ nhớ tại `tests/fixtures/quick-history.html`: chọn gợi ý, tên tự nhập, lưu và tìm kiếm. Đã kiểm tra 1440/1024/768/390px, sáng/tối; không thấy tràn ngang.
- Chưa thử form trong phiên đăng nhập thật của người dùng; tab trình duyệt kiểm tra chưa đăng nhập. Fixture không gọi API backend và không ghi dữ liệu thử vào MySQL local. Kiểm thử HTTP có xác thực thực hiện trong PHPUnit.
