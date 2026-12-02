# Quy tắc chung cho tên thư mục khách Drive

Owner chốt ngày 2026-12-02 theo thư mục R45 trong ảnh:

`フリガナ（地域・案件種別）・顧客コード`

Ví dụ: `ブイ クオック トアン（大阪・労災）・R48`.

- Tên đầu là phiên âm Nhật; form mới chuẩn hóa Hiragana/half-width sang Katakana, gọn khoảng trắng. Tên Latin/kanji gốc vẫn giữ trong Drive description.
- Trong ngoặc dùng khu vực ngắn. Mặc định suy ra từ đầu địa chỉ Nhật: 大阪府→大阪, 東京都→東京, 北海道 giữ nguyên. Không nhận diện được thì nhập client_region, chẳng hạn ベトナム; không đoán khu vực.
- Loại lấy từ H/R/KT/M/K/Z/T/KK. Mã ở cuối, prefix+số, không gạch nối/đệm 0: H1, R48, KT1, KK1. Đây là đổi cách biểu diễn, không cấp lại số khách cũ.
- Địa chỉ đầy đủ, tên gốc, kana, khu vực, loại và mã vẫn lưu trong description khi tạo folder mới. ID folder là liên kết chính; tên không dùng làm khóa.

Backend chuẩn: DriveWorkspaceClientFolders (details/folderName/referenceLabel/assertCustomerFolderName). Frontend clientFields dùng cùng quy tắc để preview. Thay quy tắc phải cập nhật cả hai và test. client_region tùy chọn khi suy ra được từ địa chỉ; không thêm schema, region thuộc client_details JSON của intent mới.

Tạo mới dùng bộ đếm root/prefix hiện có. Reader vẫn nhận R45, R-045 và các mã/tag cũ để không cấp trùng; journal/reservation lịch sử không viết lại. Badge hiển thị R45/R48. Đổi tên thủ công folder khách đã phân loại trực tiếp dưới root phải theo mẫu và giữ mã/loại. Folder thường/tên file không bị ép thành tên khách.

Đã chuẩn hóa sáu folder khách trong root demo test-hs: H1, KK1, KT1, M1, R48, Z1. R45 mẫu giữ nguyên; folder QA không có metadata khách không được đoán thông tin để đổi tên. Chỉ thay name, giữ ID/parent/description/nội dung/quyền chia sẻ/counter. Thao tác qua DriveWorkspaceService để ghi audit và làm mới cache tên khách. Quick History giữ snapshot cũ, vẫn mở đúng folder theo ID; 14 bản ghi giữ nguyên.

Kế hoạch/tên gốc/version/UUID lưu private tại local disk: `qa/drive-customer-naming-20261202.json`. Helper `scripts/normalize-drive-customer-folder-names-local.php` chỉ chạy với local MySQL và đúng root demo, hỗ trợ plan/inspect/apply, dừng khi có thay đổi ngoài kế hoạch. Provider từng chưa xác nhận R48 dù đã đổi tên; đã đối chiếu UUID cũ, không tạo write mới cho R48. Sáu folder đã xác nhận, counter không đổi. Chưa push/deploy hoặc migration production.

Kiểm tra: 35 backend tests / 663 assertions, 11 frontend tests, lint và build đạt. Form cùng component được kiểm tra trong fixture không ghi dữ liệu ở 390/768/1024/1440px, light/dark, preview đổi theo địa chỉ/khu vực/loại. Seed 12 lịch sử chạy lại tạo 0 bản ghi trùng, vẫn đủ 14 lịch sử và 6 liên kết folder theo ID.
