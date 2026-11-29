# Bộ thu thập chung cho H / M / K / Z / T / KK

Ngày thực hiện: 2026-11-27. Phạm vi: local, không push/deploy hoặc thay đổi Railway.

## Kết quả

- Tạo hồ sơ thử **KK-001 QA LE THI MAI 20261127**, ID nội bộ 54, loại 解雇.
- Khởi tạo danh sách thu thập trên hồ sơ này qua giao diện hiện có. Đối chiếu MySQL: 78 mục, 78 document_type_id duy nhất; 78 未判定 và unreviewed, 必要 = 0, ứng viên còn thiếu = 0.
- Sáu loại H 法テラス, M 民事, K 刑事, Z 在留申請, T 通訳, KK 解雇 đều có 78 rule ứng viên. Hồ sơ mới vẫn dùng bước preview/xác nhận khởi tạo hiện tại, không tự đánh dấu cần thiết khi tạo hồ sơ.

## Cách gộp

Bộ 労災 có 55 đầu mục; 交通事故 có 48, gồm 44 mục ngoài nhóm chung và 4 mục chung. Hai bộ trùng 25 mã document_code, nên hợp có **55 + 48 − 25 = 78 mã**. Đối chiếu tên hiện tại không có hai mã khác nhau cùng một tên; không gộp mơ hồ bằng tên. Đây là đầu mục tài liệu, không phải 78 file đã upload.

Nguồn được chốt là case_type_document_rule_master_v1.json đang dùng cho bộ 労災/交通事故. Seeder mới dùng lại document_types, không tạo bản sao định nghĩa tài liệu. Mỗi mã chỉ có một rule v1 cho mỗi loại mới; purpose được hợp, bỏ liên kết trùng. Những gợi ý nguồn/đối tượng/kỳ khác nhau được giữ, loại chuỗi trùng; nguồn/đối tượng quá 255 ký tự sẽ dừng toàn bộ seed, không cắt mất dữ liệu. Điều kiện từ hai bộ cũ có nhãn xuất xứ và ghi rõ đây là danh sách tạm để luật sư đánh giá theo hồ sơ.

Mọi rule mới là conditional, nguồn shared-document-collection-v1. Generator hiện có luôn tạo necessity_status=undetermined; không tự chọn cần/không cần, không thay quyền luật sư hoặc tự sinh task. Ba dấu bảo toàn chứng cứ của nguồn được giữ; đây không phải quyết định necessity.

## Triển khai

- Thêm database/seeders/SharedCaseDocumentRuleSeeder.php, gọi sau master chính trong CleanV2MasterSeeder.
- Đăng ký thêm 468 rule, tổng hiện tại 571 = 103 rule R/KT + 6 × 78 rule chung. Không migration/schema mới trong thay đổi này.
- Seeder chỉ được chạy trên local sau guard APP_ENV/driver/host/port/database. Hash hồ sơ, checklist, liên kết purpose checklist, upload metadata và rule R/KT trước/sau seed giữ nguyên.
- Rerun giữ ID, không tạo trùng hoặc đổi checklist đã khởi tạo. Va chạm với rule do người vận hành quản lý sẽ rollback toàn bộ, không ghi đè. Không xóa/đổi mã tài liệu, không sửa checklist hoặc quyết định cũ.
- Lệnh cho môi trường đã chuẩn bị danh mục loại/mã và master gốc: `php artisan db:seed --class=SharedCaseDocumentRuleSeeder`. Không chạy seed tổng thể để áp dụng riêng tính năng này trên dữ liệu đang sử dụng.

## Kiểm thử

- SharedCaseDocumentRuleTest + CaseTypeDocumentRuleMasterSeederTest + CleanV2Test: **21 tests, 273 assertions**, đạt trên SQLite :memory:.
- Bao phủ: hợp đúng 78 mã ở cả sáu loại, nguồn R/KT/master không đổi, seed lặp không thay dữ liệu, preview không ghi, initialize lặp không sinh trùng, trạng thái chưa quyết định, Staff bị chặn cả đổi necessity từng mục/hàng loạt, va chạm custom rollback và giữ checklist cũ.
- PHP lint và diff whitespace: đạt. Không thay frontend nên không chạy lại frontend build trong thay đổi này.
- Trình duyệt thật ở localhost: tạo KK-001 và thấy 78 mục / 78 未判定 / 必要 0 trong 資料収集; kiểm tra DB đọc lại đúng 78 mã và không thiếu ứng viên.
- Chạy rộng thêm CaseDocumentInitializationApiTest: **38/43 tests đạt**, 5 lỗi cũ ở các test tạo case mong case_activities=0. CaseFileController hiện ghi audit case.created nên có 1 activity; lỗi xảy ra trước bước initialize. Không sửa kỳ vọng test cũ hoặc bỏ audit để làm xanh suite.
