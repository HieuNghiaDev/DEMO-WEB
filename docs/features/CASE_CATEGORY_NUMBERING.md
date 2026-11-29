# Loại và mã hồ sơ mới — 2026-11-27

Form 新規案件 đã mở rộng từ hai loại thành tám loại:

| Prefix | Loại |
| --- | --- |
| H | 法テラス |
| R | 労災 |
| KT | 交通事故 |
| M | 民事 |
| K | 刑事 |
| Z | 在留申請 |
| T | 通訳 |
| KK | 解雇 — sa thải |

Mỗi loại có dãy số riêng từ 001. Ví dụ R-001 NGUYEN VAN A, R-002 TRAN THI B; KT bắt đầu từ KT-001. Số không reset theo năm; sau 999 tiếp tục 1000. Preview trước khi lưu dùng PREFIX-… vì số chỉ được quyết định trong transaction. Server lấy tên khách đã lưu, không tin số hoặc title preview gửi từ client.

Hồ sơ cũ giữ nguyên reference_number/title. Đổi loại hoặc tên hồ sơ trong luồng sửa không đổi số đã cấp. Hồ sơ bị xóa không làm số cũ được cấp lại. Loại/subtype custom không có prefix giữ contract cũ; subtype dưới R/KT kế thừa bộ đếm của loại gốc. Đây là phân loại đăng ký, không xác nhận quyền lợi pháp lý hay tự chọn bộ tài liệu cho vụ việc.

## Phạm vi thay đổi

- Backend: migration danh mục/bộ đếm, service CaseReferenceNumber, CaseFileController và CaseTypeController.
- Frontend: NewCaseDialog, helpers/types, một rule chữ mã trong CSS hiện có; fixture case-management cập nhật dữ liệu giả.
- Các danh mục cũ như 在留・入管 và 労働問題 giữ nguyên; Z 在留申請 và KK 解雇 là lựa chọn đăng ký mới, không chuyển dữ liệu hay rules cũ sang loại mới.
- Không thay đổi quyền, cơ chế xác thực, task, phê duyệt, checklist hoặc Google Drive. Không cài dependency.

Migration đã chạy riêng trên local 127.0.0.1:3306/employee_management sau kiểm tra APP_ENV, driver, host, port và database. Đối chiếu hash ID/title/reference/type của hồ sơ cũ và số lượng document rules trước/sau: không đổi. Không tạo hồ sơ thử trên DB local thật; không push/deploy hoặc thay đổi Railway.

## Xác minh

- PHPUnit CaseReferenceNumberTest + NewCaseClassificationTest: **17 tests, 324 assertions**, đạt, SQLite :memory:. Gồm tám loại, số riêng từng loại, Unicode/giới hạn title, khách có sẵn, subtype, số sau 999, mã soft-deleted/imported, sửa không cấp lại số, payload giả mạo, tài khoản thiếu quyền và rollback audit.
- Node caseManagement/caseClassification/caseReferenceNumber: **17 tests**, đạt.
- npm run build: đạt; Vite vẫn cảnh báo chunk lớn hơn 500 kB.
- PHP lint service/migration: đạt.
- Browser fixture transport trong bộ nhớ: đủ tám lựa chọn; thử KK, xác nhận và mở workspace thấy KK-001 + tên khách; form không tràn ngang tại 1440/1024/768/390px. Đã xem sáng desktop và tối mobile/tablet. Không gửi dữ liệu tới backend thật hoặc Drive.
- Chưa diễn tập race đa connection trên MySQL; writer dùng lockForUpdate trên bộ đếm trong transaction. Không coi SQLite là bằng chứng race trên InnoDB.

## Kết quả hồi quy ngoài phạm vi

Khi chạy thêm CaseCollectionFoundationTest: tổng **25/26 tests đạt**, một lỗi tại test_legacy_document_api_keeps_url_status_and_version_behavior, dòng 179: PATCH tài liệu thành not_required mong 200 nhưng trả 403. Test dùng level_5, trong khi CaseFilePolicy::decideDocumentNecessity hiện yêu cầu role lawyer + case.update + phạm vi thao tác. Test không đi qua controller tạo hồ sơ/cấp mã mới. Không sửa test hay nới policy trong thay đổi này; cần đồng bộ fixture với mô hình quyền hiện tại ở công việc riêng.
