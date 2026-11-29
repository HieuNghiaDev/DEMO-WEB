# Bộ tài liệu từ vụ tương tự — bản đầu local, 2026-11-28

## Cách sử dụng

Mở hồ sơ → **必要資料 → 類似案件の資料セット**, bằng luật sư có quyền ghi hồ sơ.

1. **比較条件**: chọn trường hợp cụ thể, tối đa 8 đặc điểm, giai đoạn xử lý.
2. Ở hồ sơ đã hoàn tất (`closed`), **資料セットを保存**: đặt tên chung, chọn 1–100 mục đang required và xác nhận tên/mô tả không chứa thông tin cá nhân, có thể tái sử dụng. Không chọn được mục nhập tay thiếu mã.
3. Trong hồ sơ mới, lưu điều kiện tương ứng. Hệ thống tự hiện tối đa 3 bộ tham khảo phù hợp, kèm lý do giống và điểm cần xác minh.
4. **確認して選択** mở Drawer preview. Ban đầu không chọn sẵn; luật sư chọn từng mục hoặc chọn tất cả mục hợp lệ rồi bấm **選択した資料を適用**. Không tự áp dụng khi tạo hồ sơ hoặc xem gợi ý.
5. **Geminiで共通点を補足** là tùy chọn, chỉ gọi khi bấm. Nhận xét không thay đổi danh sách, thứ tự hoặc quyết định chọn tài liệu.

Thư viện bắt đầu trống sau migration: cần luật sư lưu mẫu đầu tiên, không tự lấy hồ sơ QA/hồ sơ cũ làm nguồn. Bản đầu chưa có tìm kiếm ngữ nghĩa trong mô tả/file, chưa có UI sửa/xóa bộ đã lưu. Các mẫu là snapshot bất biến.

## Matching

- Cùng root của cây case_types là điều kiện bắt buộc. Không suy nhóm từ tên người, mã hồ sơ hay số lượng mục mẫu.
- Cùng trường hợp cụ thể (ngoại trừ other), hoặc có ít nhất hai đặc điểm chung mới tạo gợi ý. Cùng loại vụ đơn thuần chưa đủ.
- Xếp hạng nội bộ: trường hợp 50, mỗi đặc điểm chung 10 (tối đa 30), cùng giai đoạn 10, cùng loại cụ thể 10. UI chỉ hiện mức chung điểm nhiều/một phần, không coi điểm là xác suất đúng.
- Trường hợp có sẵn cho H/R/KT/M/K/Z/T/KK và lựa chọn khác. Không cần embedding hoặc thư viện mới.
- Chỉ xét nguồn người dùng hiện tại được đọc, chưa xóa mềm, đang closed và không đổi loại so với snapshot. Kiểm quyền trước khi trả tên/count/gợi ý; preview và apply kiểm lại. Nguồn mở lại hoặc bị mất quyền không còn được dùng.

## Quyền và dữ liệu

- Tất cả endpoint yêu cầu phiên hoạt động, case.view, role lawyer tường minh và nhân viên hoạt động. Lưu điều kiện/lưu mẫu/preview/apply kiểm thêm CaseFilePolicy::decideDocumentNecessity (case.update + write scope).
- Staff, trợ lý, Admin thuần bị chặn kể cả có mọi cờ ủy quyền theo hồ sơ, bao gồm add_documents. Giao diện chỉ render tính năng khi canDecideNecessity=true.
- Mẫu chỉ chứa document_type_id/mã/tên/mô tả. Với master, lấy tên/mô tả từ định nghĩa chung; với mục nhập tay, luật sư xác nhận nội dung chung. Không copy file, URL, ghi chú, nguồn lấy riêng, thông tin khách, assignee, deadline, task hoặc kết quả xử lý/duyệt.
- Mục đã required: hiển thị đã có. Mục not_required, soft-deleted, master vô hiệu, trùng mã khác tên hoặc nhiều ứng viên mơ hồ: bị chặn. Không phục hồi hoặc ghi đè quyết định không cần.
- Mục undetermined chỉ đổi necessity và người/thời gian quyết định; các thuộc tính xử lý giữ nguyên. Mục chưa có được thêm với trạng thái mới chưa xử lý, actor/time hiện tại; không tự tạo task/file.
- Revision preview gắn hồ sơ và danh sách hiện tại. Apply khóa nguồn/đích theo ID tăng dần, kiểm lại quyền và revision. Stale trả 409 và bắt xem lại.
- UUID request_key + hash/actor chống ghi trùng khi retry; đổi nội dung với cùng key trả 409. Ghi tài liệu và audit trong cùng transaction; audit lỗi rollback toàn bộ.
- DB audit lưu nguồn/pattern/request để truy vết. JSON workspace/lịch sử đích không lộ pointer hoặc tên bộ mẫu từ nguồn riêng tư; lịch sử áp dụng công khai chỉ mô tả số mục và người thao tác.

## Gemini

Tái dùng GeminiClient hiện có, không thêm provider hoặc thay chat/dịch. Chỉ gửi mã trường hợp, mã đặc điểm, mã giai đoạn và số tài liệu của tối đa 3 ứng viên; không gửi tên/mã/ID hồ sơ, tên bộ mẫu, khách hàng, mô tả tự do, danh sách tài liệu, file hoặc Drive URL. Các giá trị được whitelist lại tại boundary.

Nhận JSON notes cho số thứ tự ứng viên hợp lệ, giới hạn độ dài và render text; không thực thi tool. Cache 1 giờ theo tài khoản/hồ sơ/ứng viên/điều kiện; named limiter riêng 6 lần/phút/tài khoản. 429/timeout/sai JSON trả available=false, thông báo an toàn, không làm gián đoạn matching và áp dụng thủ công.

## Schema và API

Migration `2026_11_28_150000_create_case_document_patterns.php` thêm nullable JSON case_files.document_match_profile và bảng case_document_patterns: source_case_id, case_type_id, created_by_employee_id, name, profile/items JSON, request_key/hash, timestamps. Unique source_case_id/request_key; FK RESTRICT giữ provenance. Không backfill/cấp quyền; down yêu cầu kế hoạch bảo toàn dữ liệu.

Base `/api/case-files/{caseFile}/document-patterns`:

| Method / path | Contract |
| --- | --- |
| GET / | profile/revisions, options, can_save, eligible_documents, suggestions |
| PUT /profile | `{profile:{scenario,tags,stage}, revision}` |
| POST / | `{name, document_ids, confirmed_generic:true, revision, request_key}`; 201 mới, 200 retry |
| GET /{pattern}/preview | pattern/revision/items với state selectable, already_required hoặc blocked, kèm reason |
| POST /{pattern}/apply | `{selected_keys, revision, request_key}`; 200, changed_count/replayed |
| POST /explain | body rỗng; `{available, notes:[{pattern_id,text}], message?}` |

Trường ngoài contract bị 422. Chưa đăng nhập 401, sai role/quyền ghi 403, không được xem nguồn/đích 404, stale/retry khác nội dung 409, schema thiếu 503. Response no-store/private. Không có API đọc mẫu toàn cục, sửa hoặc xóa mẫu trong bản đầu.

Backend: CaseDocumentPatternController/Service/Matcher, model CaseDocumentPattern, cast CaseFile, serializer CaseActivity, named limiter AppServiceProvider và routes/api.php. Frontend: features/document-patterns được gắn trong RequiredDocumentsPanel; tái dùng Button/InspectorShell và theme tokens.

## Xác minh local

- Đã chạy riêng migration trên employee_management, 127.0.0.1:3306. Đối chiếu mọi cột cũ: 24 case_files, 966 case_documents giữ nguyên. Profile vẫn null và thư viện trống; không thay Railway.
- MySQL smoke qua HTTP kernel thật trong transaction rollback: luật sư User10 lưu điều kiện/mẫu, nhận gợi ý, preview, áp dụng riêng một mục và retry; Staff User1 GET/apply nhận 403. Mục không chọn và quyết định not_required giữ nguyên. Sau rollback, mọi row count khôi phục, không có QA case/pattern/audit/token tồn dư. Không gọi provider ngoài.
- SQLite tests kiểm role/grants, quyền nguồn và mất quyền sau preview, read-only scope, đổi nhóm, soft-delete, stale, chọn một phần, code clash, retry, rollback audit, không copy task/file và không lộ nguồn qua lịch sử đích. Gemini được mock và qua adapter HTTP fake 200/429; không kiểm quota/dịch vụ Gemini thật.
- Fixture document-patterns.html dùng component thật, transport RAM: lưu một bộ sau chọn/xác nhận, áp dụng một mục, khóa mục đã có/không cần, conflict không ghi và bắt xem lại, lưu profile, nhận xét Gemini giả lập. Đã xem sáng 390px/tối 1440px, đo 390/768/1024/1440px không tràn ngang. Không để fixture thành route production.
- Lượt cuối CaseDocumentPatternTest + ManualCaseDocumentTest + CaseOperationalDelegationTest + CaseHistoryTest: **49 tests / 1077 assertions đạt** trên SQLite RAM.
- Frontend node tests đạt 29; build đạt, còn cảnh báo chunk >500kB hiện có. PHP lint/diff check đạt. Không push/deploy.

## Diễn tập qua giao diện thật và giữ dữ liệu QA — 2026-11-29

Thao tác bằng phiên luật sư có sẵn trên localhost, qua form và API bình thường; không dùng fixture frontend RAM hoặc sửa trực tiếp trạng thái/quyền trong DB. Hai khách hàng/hồ sơ mới được gắn rõ QA và giữ lại để người dùng kiểm tra:

| Vai trò | Hồ sơ local | Trạng thái cuối |
| --- | --- | --- |
| Nguồn | [KK-002 — QA PATTERN SOURCE 20261129](http://localhost:5173/quests/57) | closed, mẫu đã lưu |
| Tương tự | [KK-003 — QA PATTERN TARGET 20261129](http://localhost:5173/quests/58) | intake, đã áp dụng 3 định nghĩa tài liệu |

Điều kiện so khớp: `scenario=dismissal`, `tags=[fixed_term,notice_received]`, `stage=collection`. Hồ sơ nguồn được chuyển sang 完了 qua form sẵn có `/quests/57/edit` → 詳細設定 → 案件状態, sau đó lưu bộ **QA 解雇・有期契約・通知書あり 20261129** (pattern ID2).

Ba mục mẫu chung, không chứa thông tin khách hàng:

| Mã | Tên | ID nguồn → đích |
| --- | --- | --- |
| QA-KK-NOTICE | 解雇通知書（QA共通） | 1218 → 1221 |
| QA-KK-CONTRACT | 雇用契約書（QA共通） | 1219 → 1222 |
| QA-KK-PAYSLIP | 給与明細（QA共通） | 1220 → 1223 |

Kết quả đã quan sát:

1. Hồ sơ mới chưa đặt điều kiện: chưa có gợi ý và 0 mục required. Cùng loại 解雇 nhưng chọn 雇止め, không có đặc điểm chung: không nhận bộ mẫu.
2. Đổi sang cùng tình huống và hai đặc điểm: tự hiện bộ 3 tài liệu, nguồn KK-002, mức 共通点が多い và lý do so khớp. Chưa tự thêm mục nào.
3. Drawer preview ban đầu chọn 0 mục, nút áp dụng bị khóa. Chọn riêng QA-KK-NOTICE và áp dụng: chỉ có một mục được thêm.
4. Mở preview lại: NOTICE hiển thị 追加済み và bị khóa; hai mục còn lại vẫn 未追加. Chọn tất cả mục hợp lệ chỉ chọn thêm hai mục đó. Áp dụng xong có đúng 3 mục, không trùng.
5. Tải lại toàn trang: 3 mục và bộ gợi ý vẫn còn; preview khóa cả 3 mục đã có và nút áp dụng không cho gửi lặp.
6. Bấm nút Gemini bổ sung một lần: giao diện nhận được nhận xét tham khảo. Không gửi tên khách hàng, nội dung hồ sơ hay file; không có lời gọi Gemini tự động khi tạo hồ sơ/xem gợi ý/áp dụng.
7. Đối chiếu MySQL local chỉ đọc: nguồn có đúng một mẫu 3 items; đích có đúng 3 mã, không mã trùng. Audit đích có hai sự kiện document_pattern.applied (1 mục rồi 2 mục), actor luật sư User10. Không phát sinh task, received file, assignee hoặc deadline; các mục mới vẫn not_started/undetermined/unreviewed, không được tự đánh dấu đã thu thập/duyệt.

Chạy lại **CaseDocumentPatternTest: 16 tests / 399 assertions đạt** trên SQLite RAM, gồm chặn Staff/trợ lý/Admin thuần, nguồn không được phép đọc, thay đổi revision và retry. Không cần sửa mã ứng dụng trong lần diễn tập này. Việc tạo hồ sơ qua giao diện có tạo các thư mục Drive QA rỗng theo cơ chế provisioning hiện có; không tải lên hay sao chép tài liệu khách hàng. Giữ lại hai hồ sơ/mẫu local đúng yêu cầu, không thay dữ liệu production, không push/deploy.

## Kiểm tra Staff trên KK-003 — 2026-11-29

Kiểm tra bằng **phiên Staff LE HIEU NGHIA có sẵn, User1, role_names=[staff]** trên trình duyệt local. Không đăng nhập giả, tạo token mới, thay MFA hay cấp quyền thật để chạy thử.

- Staff mở được KK-003 (ID58), thấy đủ 3 tài liệu luật sư đã áp dụng. Khu vực 類似案件の資料セット và các nút lưu/xem trước/áp dụng đều không xuất hiện.
- Dùng fixture dev-only `frontend/tests/fixtures/document-pattern-staff.html` qua chính tab đang đăng nhập và API client bình thường. Fixture kiểm tra localhost/dev mode, User1 có staff và không có lawyer, đúng hai hồ sơ QA, phiên không đổi, rồi dừng ngay nếu có phản hồi khác403. Không đọc/in/sao chép thông tin xác thực.

| Kiểm tra HTTP thật | Kết quả |
| --- | --- |
| GET KK-003/document-patterns | 403 |
| POST KK-003/document-patterns, payload lưu mẫu có đủ trường/revision | 403 |
| POST KK-002/document-patterns, nguồn closed và payload hợp lệ | 403 |
| PUT KK-003/document-patterns/profile | 403 |
| GET KK-003/document-patterns/2/preview | 403 |
| POST KK-003/document-patterns/2/apply | 403 |
| POST KK-003/document-patterns/explain | 403, bị chặn trước khi gọi Gemini |

Đối chiếu SHA-256 toàn bộ hàng dữ liệu, theo thứ tự khóa, trước/sau trên MySQL localhost: **cả 7 bảng giữ nguyên** — case_files (26), case_documents (972), case_document_patterns (1), case_activities (271), case_operational_grants (2), case_tasks (15), received_documents (5). KK-003 vẫn có đúng 3 tài liệu required; không tạo mẫu, không đổi hồ sơ/điều kiện/tài liệu/lịch sử/quyền. Trình duyệt được đưa lại về 必要資料 của KK-003 bằng Staff.

Regression test được tăng cường: dùng payload lưu mẫu hợp lệ từ nguồn closed với request_key mới; chụp và so sánh hồ sơ/định nghĩa tài liệu/mẫu/lịch sử trước/sau; chặn mọi HTTP ra ngoài. Chạy các trường hợp staff, legal_assistant và admin thuần trên SQLite RAM khi có đủ cả bốn cờ ủy quyền thông thường theo hồ sơ vẫn bị từ chối và không gọi provider.

Kết quả: **CaseDocumentPatternTest + CaseOperationalDelegationTest: 25 tests / 674 assertions đạt**; frontend documentPatterns.test.mjs **5/5 đạt**, gồm gate hiển thị theo quyền luật sư. Không phát hiện cần vá runtime trong lượt này; chỉ thêm fixture kiểm thử, tăng cường regression test và ghi kết quả. Không sửa vai trò/quyền chạy thật, migration, push hay deploy.
