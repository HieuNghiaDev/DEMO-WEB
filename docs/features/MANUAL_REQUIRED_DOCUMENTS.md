# Thêm tài liệu cần thiết ngoài danh mục mẫu

Tab 必要資料 có nút **+ 資料を追加** theo capability `operations.add_documents`. Form nhập mã, tên tài liệu bắt buộc và mô tả tùy chọn. Lưu thành công mở chi tiết tài liệu mới, hiển thị mã/mô tả/ngày giờ tạo/người tạo thật; file và task dùng luồng hiện có trong chi tiết, theo quyền tương ứng.

## Dữ liệu và quyền

- API mới: POST /api/case-files/{caseFile}/document-collection.
- Quyền: Sanctum/account active, case.view, CaseFilePolicy view và write scope. Luật sư/Admin có document.create được thêm; nhân viên/trợ lý phải được cấp riêng add_documents trong 担当者 của đúng hồ sơ. Quyền mới mặc định tắt và không suy ra từ tạo task/sửa tổng quan. Chọn/bỏ tài liệu mẫu và đổi necessity của tài liệu đã có vẫn chỉ dành cho luật sư.
- Nhận request_key UUID, document_code tối đa 64 ký tự, title tối đa 255, description tùy chọn tối đa 5000. Code trim/chuyển chữ hoa, ký tự `[A-Z0-9][A-Z0-9._-]*`, không trùng mã nhập tay hoặc mã mẫu của hồ sơ kể cả xóa mềm. Các trường cũ collection_source/necessity_reason/note vẫn được API chấp nhận. Trường lạ hoặc actor/timestamp/status/master/case ID tự khai trả 422.
- Chỉ thêm CaseDocument của hồ sơ hiện tại, document_type_id/rule/template để null, is_template_generated=false. Không tạo định nghĩa tài liệu, rule chung hoặc task tự động.
- necessity_status=required, collection_status=not_started, fulfillment_status=undetermined, review_status=unreviewed. Người tạo, người quyết định và thời gian được ghi từ phiên hợp lệ tại server.
- Trong cùng transaction: khóa hồ sơ, kiểm tra quyền lại, tạo tài liệu và audit document_collection.manual_created. Audit lỗi thì rollback. Cùng key/payload/người tạo/hồ sơ trả cùng ID (200); key trùng nhưng nội dung/người khác hoặc tài liệu đã xóa trả 409, không tạo lại.
- Migration `2026_11_27_140000_add_manual_document_metadata_and_case_grant.php`: thêm case_documents.document_code/description và case_operational_grants.add_documents (default false), unique mã nhập tay theo hồ sơ. Dùng lại created_at/created_by_employee_id. Không thêm dependency hoặc thay upload/duyệt/phân công/Drive.

## Tệp chính

Backend: ManualCaseDocumentController.php, routes/api.php, ManualCaseDocumentTest.php. Frontend: ManualDocumentDialog.tsx, RequiredDocumentsPanel.tsx, document-collection/api.ts, CaseWorkspacePage.tsx (truyền quyền thêm). Harness pagination được bổ sung stub dialog và kiểm tra capability/refresh.

## Xác minh

- ManualCaseDocumentTest + CaseOperationalDelegationTest + CaseDocumentCollectionApiTest: **126 tests / 1930 assertions**, đạt trong SQLite :memory:. Kiểm tra mã trùng, actor/time tin cậy, retry và rollback audit; grant mặc định tắt, cấp riêng bởi luật sư/Admin, chỉ đúng hồ sơ, thu hồi tức thời, chặn đổi necessity đơn lẻ/hàng loạt, phạm vi chỉ đọc và nhân viên ngừng hoạt động.
- requiredDocumentPagination + requiredWorkflowPresentation + caseManagement: **24 tests**, đạt; kiểm tra quyền hiển thị, mở tài liệu mới sau refresh và ủy quyền chỉ thêm tài liệu.
- npm run build: đạt; cảnh báo chunk >500 kB hiện có. PHP lint và route:list đạt.
- Browser: tab local Staff chưa có grant không có nút thêm. Fixture manual-document.html dùng API trong bộ nhớ để thử nhập mã/tên/mô tả và lưu đúng một lần, xem form sáng 390px/tối 1440px; đo 1440/1024/768/390px không tràn ngang. Không ghi tài liệu thử vào MySQL hoặc tải file lên Drive.
- Migration đã áp dụng riêng trên MySQL local employee_management/127.0.0.1:3306. Đối chiếu toàn bộ cột cũ: 916 tài liệu và 2 grant giữ nguyên; add_documents=false ở mọi grant cũ. Không chạy migration khác.
- Không push/deploy hoặc thay đổi Railway. Không thay tài liệu/quyết định thật trên local để thử tính năng này.
