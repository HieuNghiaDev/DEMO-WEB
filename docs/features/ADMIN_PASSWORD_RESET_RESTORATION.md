# Phục hồi Admin đặt lại mật khẩu — local 2026-12-02

**Trạng thái mới nhất:** đã hỗ trợ reset giữ nguyên 2FA cho nhân viên thường có authenticator được xác nhận; không ép người chưa bật 2FA phải đăng ký. Các phần bên dưới ghi nhận từng bước điều tra; mục cuối thay thế giới hạn MFA của bản đầu.

Nút không bị xóa khỏi OrganizationDesign: nó yêu cầu permission_names chứa employee.reset_password, tài khoản đích khác người đang đăng nhập và có user_id. Khi chuyển sang MainRoles, baseline admin thiếu đúng permission này; role admin trên DB local thực tế có 0 grant trước khắc phục.

MainRoles::baseline('admin') đã thêm employee.reset_password. Migration 2026_12_02_100000_restore_admin_password_reset_permission.php tạo permission nếu thiếu và thêm pivot cho đúng role admin; idempotent, không sync lại cả role, không tạo role admin nếu chưa có, không thay user_roles hoặc thông tin đăng nhập. Cài MainRoles mới tự có quyền; cài đặt hiện hữu phải chạy migration trước khi gọi lại installer. Rollback tự động bị chặn để tránh xóa quyền đã tồn tại trước hoặc gây thay đổi quyền ngoài dự kiến.

Đã chạy đúng một migration trên MySQL local sau kiểm tra APP_ENV local, MySQL tại localhost:3306, database employee_management, không DB URL/read-write override. Kết quả admin reset grant 0 → 1. Không reset mật khẩu tài khoản thật, không sửa MFA/phiên thật; chưa áp dụng Railway/production, push hay deploy.

Cách dùng: tải lại trang hoặc đăng nhập lại để /me trả quyền mới → 組織設計 → chọn nhân viên → アカウント管理 → 仮パスワードを生成. Xác nhận mật khẩu và OTP mới của Admin. Mật khẩu tạm chỉ trả một lần, có nút copy, hết hạn sau 15 phút; phiên người nhận bị thu hồi, đăng nhập tạm bị giới hạn đến khi đổi mật khẩu. Không gửi mật khẩu qua log/audit hoặc tự gửi cho người nhận.

Giữ nguyên giới hạn backend hiện có: không tự reset chính mình; người nhận phải active/đã kích hoạt; tài khoản Admin hoặc mang đặc quyền pháp lý bị chặn 403; đã đăng ký MFA bị chặn 409 và cần quy trình khôi phục riêng. Thay đổi này không tháo MFA hay mở rộng recovery cho nhóm được bảo vệ.

Test: MainRolesPhaseOneTest + HostingG2/PasswordResetSecurityTest: 26 tests / 754 assertions; EmployeePasswordResetApiTest: 1 test / 4 assertions. Gồm Admin thực sự đăng nhập 2FA, proof đúng user/employee và một lần, cấp mật khẩu tạm, thu hồi phiên cũ, bắt đổi mật khẩu, đăng nhập lại, migration lặp không trùng/không đổi vai trò khác. Frontend hostingG2 + mfaAuthentication: 40 tests qua. Các luồng đăng nhập và reset dùng SQLite cô lập với tài khoản giả; không thay mật khẩu thật, chưa kiểm tra giao diện bằng phiên Admin của người dùng. Không sửa frontend nên không có bản build giao diện mới cho bản vá này.

## Sửa thông báo từ chối tài khoản MFA

Điều tra tiếp local 2026-12-02: timing log ghi PUT password-reset trả 4xx sau step-up. Đối chiếu proof theo scope_hash (không đọc/in password, OTP hoặc token) xác nhận target Staff đã có account_mfa, proof chưa dùng và chưa có password_reset_handover được phát hành từ lúc xác minh. Luồng dừng trước Hash::make, nên mật khẩu chưa thay đổi. Thông báo kết nối trước đó do frontend gom lỗi 409 vào thông báo chung.

EmployeePasswordReset trả JSON409 với code password_reset_mfa_recovery_required tại đúng chặn trước ghi. OrganizationDesign giữ lý do từ chối an toàn trong ref của thao tác đang mở, thông qua helper employeePasswordResetRejection; sau step-up hiển thị nguyên nhân MFA thay thông báo kết nối. Chỉ whitelist status/code, không nhận raw message của server; lỗi mạng, 500, 409 không có mã hoặc mã khác vẫn giữ cảnh báo uncertain/no automatic retry. Không bỏ giới hạn MFA, không cấp mật khẩu cho tài khoản thật, không có schema migration mới.

Files bổ sung: EmployeePasswordReset.php, OrganizationDesign.tsx, employeePasswordReset.ts và tests. Kiểm tra sau bản vá: 27 backend tests / 762 assertions (HostingG2 PasswordResetSecurityTest, MainRolesPhaseOneTest, EmployeePasswordResetApiTest); 41 frontend tests (hostingG2, mfaAuthentication), ESLint có mục tiêu và npm build qua. Build còn cảnh báo bundle lớn đã có. Chưa kiểm tra giao diện bằng phiên Admin thật; không push/deploy.


## Hoàn thiện reset cho cả nhân viên có/không có 2FA

Phân biệt OTP Admin dùng để duyệt hành động với OTP của nhân viên nhận mật khẩu. Không có account_mfa hoặc confirmed_at=null: reset thông thường, mật khẩu tạm → bắt đổi mật khẩu; không ép đăng ký 2FA. Có MFA đã xác nhận và khóa giải mã được: cấp mật khẩu tạm, giữ nguyên 2FA; người nhận đăng nhập tạm → đặt mật khẩu mới + OTP hiện có → quay lại đăng nhập bằng mật khẩu mới + OTP mới. Không có business token trước khi hoàn tất. Nếu authenticator bị mất hoặc trạng thái đã xác nhận bị hỏng, cần phục hồi riêng; không tự gỡ 2FA.

Đối chiếu lần thử local mới nhất của owner: tài khoản Trợ lý luật sư không có bản ghi MFA, đã có handover và proof được dùng lúc 18:24:49. Đây là lần cấp thành công, khác lần Staff trước đó bị chặn; không thể kết luận mọi tài khoản đã bật 2FA chỉ vì một lần thử có account_mfa. Không đọc lại/mở khóa mật khẩu tạm (chỉ có hash); không thực hiện reset lại tài khoản thật trong quá trình sửa.

Backend: EmployeePasswordReset, MfaAuthenticationService, MfaController, routes/api.php. Frontend: AuthFlow, AuthChallengePage, MfaPasswordResetForm, thông tin reset trong OrganizationDesign và thông báo lỗi an toàn. Endpoint/purpose/validation, transaction và phạm vi quyền được mô tả trong docs/API.md; không schema/env mới, không thay middleware chặn forced-change business token. Admin/protected legal target vẫn bị chặn.

Kiểm tra browser fixture dùng chính AuthFlow/form với transport chỉ trong bộ nhớ: OTP sai, xác nhận mật khẩu lệch không gửi request, trường mật khẩu/OTP xóa sau gửi, hoàn tất không tạo session, quay lại login; 390/768/1024/1440px, dark/light không tràn ngang. Backend kiểm tra bằng tài khoản giả/SQLite (bao gồm OTP thật theo TOTP), không reset mật khẩu thật. Chưa push/deploy; cập nhật frontend và backend cùng nhau khi phát hành.

Kiểm tra cuối: 83 backend tests / 2.267 assertions (MainRolesPhaseOneTest, HostingG2 PasswordResetSecurityTest, EmployeePasswordResetApiTest, B24 AdministrativeMfaTest, B24 FrontendMfaContractTest, AuthTokenTest); 44 frontend tests (hostingG2, mfaAuthentication); ESLint có mục tiêu và npm build đều qua. Build còn cảnh báo chunk lớn đã có.
