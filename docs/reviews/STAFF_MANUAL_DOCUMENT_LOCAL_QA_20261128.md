# Kiểm tra quyền thêm tài liệu của Staff trên local

Ngày: 2026-11-28, Asia/Tokyo. Kết quả: **đạt**.

## Phạm vi

- Localhost:5173, API 127.0.0.1:8000, MySQL employee_management trên 127.0.0.1:3306.
- Staff LE HIEU NGHIA (User/Employee 1), luật sư User 10.
- Hồ sơ thử id 54, KK-001 QA LE THI MAI 20261127.
- Không thay code ứng dụng, mật khẩu/2FA, role toàn cục, task, file/Drive hoặc production.

## Thực hiện và bằng chứng

1. Khi bắt đầu, Staff đã có grant add_documents=true cùng ba quyền tạo task/duyệt task/sửa tổng quan. API GET/PUT task-delegations bằng luật sư xác nhận lưu được cùng cấu hình, không mở rộng các quyền khác.
2. Người dùng đăng nhập Staff trực tiếp trong trình duyệt. Qua giao diện thật, Staff thêm tài liệu QA-STAFF-20261128-01, tên 【QA】Staff権限テスト資料 20261128, mô tả giả lập. Lưu thành công, tự mở chi tiết, hiển thị người tạo LE HIEU NGHIA và thời gian 2026/11/28 21:09.
3. DB có đúng một tài liệu mới id 1163, created_by_employee_id=1, necessity_status=required; đúng một audit document_collection.manual_created. Không upload file và không tự tạo task.
4. Giao diện Staff: C-001 đã chọn và D-001 chưa chọn đều không có thao tác thay đổi necessity. Tab 資料収集 sau khi mở toàn bộ nhóm có 0 checkbox và không có thao tác chọn hàng loạt.
5. HTTP thật dưới danh tính Staff: PATCH chọn mục 1088, bỏ mục 1084 và hai PATCH bulk-necessity (chọn [1088,1089], bỏ [1084,1085]) đều **403**. Staff PUT task-delegations cũng **403**. Payload dùng đúng tên trường, có lý do cho not_required.
6. Giữ form thêm tài liệu thứ hai mở trong trình duyệt. Luật sư thu hồi duy nhất add_documents qua GET revision + PUT task-delegations; response **200**. Giữ nguyên ba cờ còn lại và các grant khác; kiểm tra cấu hình không đổi đồng thời trước khi lưu.
7. API workspace của Staff trả add_documents=false. POST tài liệu mới sau thu hồi trả **403**. Bấm lưu form cũ trong phiên Staff thật cũng hiện “この操作を行う権限がありません。管理者に確認してください。” và không tạo tài liệu.
8. Tải lại hồ sơ: Staff vẫn đăng nhập, nút 資料を追加 biến mất; tài liệu QA đã tạo vẫn xem được. Không có tài liệu nào với mã QA-STAFF-20261128-DENIED hoặc QA-STAFF-20261128-DENIED-API.

## Trạng thái cuối

- Grant Staff trong hồ sơ 54: create_tasks=true, review_tasks=true, edit_overview=true, **add_documents=false**.
- Đối chiếu snapshot mọi tài liệu mẫu của hồ sơ: title/type/necessity/reason/actor/time/updated_at giữ nguyên sau các phép thử bị chặn. Hồ sơ có 6 required, 74 undetermined.
- Tài liệu QA id 1163 được giữ để người dùng xem lại; tài liệu test T-001 do người dùng tạo trước đó không bị sửa.
- Kiểm thử API dùng token QA tạm thời cho đúng hai tài khoản hiện có, hạn 15 phút, không xuất token; đã xóa toàn bộ trong finally. Đây là kiểm tra quyền của request, không phải phép thử đăng nhập/2FA. Kiểm tra UI dùng phiên Staff do người dùng đăng nhập.
- Không chạy migration, push hoặc deploy. Không chạy lại unit/build vì không sửa code ứng dụng trong lượt QA này.
