# Tên file theo mã hồ sơ — 2026-11-28

## Thay đổi

Nguyên nhân: CaseTaskWorkflowService ghép cứng CASE-{id} cho file nộp task; C001DocumentWorkflowService và DocumentPdfRenderer cũng dùng ID nội bộ trong tên file. Các luồng này chưa lấy reference_number đã cấp theo loại hồ sơ.

- CaseFile::filenameReference(): ưu tiên reference_number, làm sạch ký tự đường dẫn/control; fallback CASE-{id} khi trống/không dùng được. Không ghi lại mã hồ sơ.
- File nộp task mới: `{mã hồ sơ}_DOC-{id tài liệu}_v{version}_{tên gốc an toàn}`. Với hồ sơ 54 (KK-001), phiên bản mới của tài liệu 1162 dùng `KK-001_DOC-1162_v2_Invoice….pdf`.
- C-001 workbook/PDF mới và PDF chung download/Drive dùng cùng mã hồ sơ. Hai nơi gọi DocumentPdfRenderer::filename chuyển sang truyền CaseFile thay vì số ID.
- Tên provider xác nhận tiếp tục được lưu và hiển thị đúng theo submission/artifact. Giữ ID/link/thư mục Drive, khóa retry, version và chính sách quyền hiện có.
- Không đổi tên file hoặc metadata/version đã lưu, không backfill/migration hoặc gọi Drive thật. File CASE-54_DOC-1162_v1… trong ảnh giữ tên lịch sử; file/phiên bản tạo mới dùng KK-001.

## Tệp chính

CaseFile.php; CaseTaskWorkflowService.php; C001DocumentWorkflowService.php; DocumentPdfRenderer.php; GeneratedDocumentStorageService.php; CaseDocumentCreationController.php. Cập nhật API.md và ARCHITECTURE.md, bổ sung kiểm thử trong CaseTaskWorkflowTest, CaseDocumentCreationApiTest và CaseFilenameReferenceTest.

## Kiểm tra

- PHP lint đạt trên cả 6 tệp ứng dụng sửa; git diff --check đạt.
- **39 tests / 403 assertions đạt**, SQLite :memory:, HTTP/Drive được fake hoặc mock: đủ mã H/R/KT/M/K/Z/T/KK, mã CASE cũ, hồ sơ thiếu mã, mã chứa ký tự đường dẫn; request upload chuyển đúng tên sang Drive và response collection trả đúng tên. PDF download/Drive dùng mã R/KT, workbook/PDF C-001 dùng KK; retry không tạo thêm artifact, v1 không bị ghi đè khi có v2.
- Bộ rộng trước khi thêm test C-001 riêng: **74 tests, 8 failures + 1 error**. Chín test lỗi được chạy lại trên bản sao code đặt tên trước sửa bằng autoload override trong thư mục test tạm, không thay code đang chạy: tái hiện đúng **8 failures + 1 error**. Đây là lỗi baseline: bảy test còn kỳ vọng duyệt/phê duyệt pháp lý được mở trong khi gate đang fail-closed (403); một test còn kỳ vọng thông báo provider thô; một mock Log không chấp nhận warning của boundary thông báo an toàn. Không mở lại quyền/gỡ bảo mật hoặc sửa các nhánh đó trong bản vá đặt tên.
- Không thay frontend nên không chạy lại frontend build. Không push/deploy, sửa dữ liệu MySQL vận hành hoặc upload/rename Drive thật trong lượt này.
