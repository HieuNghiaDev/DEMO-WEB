# Phục hồi Admin đặt lại mật khẩu — local 2026-12-02

Nút không bị xóa khỏi OrganizationDesign: nó yêu cầu permission_names chứa employee.reset_password, tài khoản đích khác người đang đăng nhập và có user_id. Khi chuyển sang MainRoles, baseline admin thiếu đúng permission này; role admin trên DB local thực tế có 0 grant trước khắc phục.

MainRoles::baseline('admin') đã thêm employee.reset_password. Migration 2026_12_02_100000_restore_admin_password_reset_permission.php tạo permission nếu thiếu và thêm pivot cho đúng role admin; idempotent, không sync lại cả role, không tạo role admin nếu chưa có, không thay user_roles hoặc thông tin đăng nhập. Cài MainRoles mới tự có quyền; cài đặt hiện hữu phải chạy migration trước khi gọi lại installer. Rollback tự động bị chặn để tránh xóa quyền đã tồn tại trước hoặc gây thay đổi quyền ngoài dự kiến.

Đã chạy đúng một migration trên MySQL local sau kiểm tra APP_ENV local, MySQL tại localhost:3306, database employee_management, không DB URL/read-write override. Kết quả admin reset grant 0 → 1. Không reset mật khẩu tài khoản thật, không sửa MFA/phiên thật; chưa áp dụng Railway/production, push hay deploy.

Cách dùng: tải lại trang hoặc đăng nhập lại để /me trả quyền mới → 組織設計 → chọn nhân viên → アカウント管理 → 仮パスワードを生成. Xác nhận mật khẩu và OTP mới của Admin. Mật khẩu tạm chỉ trả một lần, có nút copy, hết hạn sau 15 phút; phiên người nhận bị thu hồi, đăng nhập tạm bị giới hạn đến khi đổi mật khẩu. Không gửi mật khẩu qua log/audit hoặc tự gửi cho người nhận.

Giữ nguyên giới hạn backend hiện có: không tự reset chính mình; người nhận phải active/đã kích hoạt; tài khoản Admin hoặc mang đặc quyền pháp lý bị chặn 403; đã đăng ký MFA bị chặn 409 và cần quy trình khôi phục riêng. Thay đổi này không tháo MFA hay mở rộng recovery cho nhóm được bảo vệ.

Test: MainRolesPhaseOneTest + HostingG2/PasswordResetSecurityTest: 26 tests / 754 assertions; EmployeePasswordResetApiTest: 1 test / 4 assertions. Gồm Admin thực sự đăng nhập 2FA, proof đúng user/employee và một lần, cấp mật khẩu tạm, thu hồi phiên cũ, bắt đổi mật khẩu, đăng nhập lại, migration lặp không trùng/không đổi vai trò khác. Frontend hostingG2 + mfaAuthentication: 40 tests qua. Các luồng đăng nhập và reset dùng SQLite cô lập với tài khoản giả; không thay mật khẩu thật, chưa kiểm tra giao diện bằng phiên Admin của người dùng. Không sửa frontend nên không có bản build giao diện mới cho bản vá này.
