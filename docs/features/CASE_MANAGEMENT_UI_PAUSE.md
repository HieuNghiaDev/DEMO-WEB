# Tạm dừng giao diện 案件管理 cũ — 2026-12-01, local

Theo yêu cầu owner, entry BusinessQuest của route `/quests/*` hiển thị CaseManagementPaused thay vì mount CaseManagement. Bao gồm danh sách, URL hồ sơ trực tiếp và form cũ. Thông báo tiếng Nhật `案件管理は一時停止中です`; người có case.view có nút tới `/drive-workspace-v2`, người khác có nút về 社員ルーム. Sidebar giữ tên 業務クエスト để không đổi cấu trúc menu và thêm nhãn 一時停止.

Đây là tạm dừng giao diện, không phải thay đổi phân quyền hay khóa backend API. CaseManagement và các thành phần nghiệp vụ cũ vẫn giữ trong source; không xóa/chuyển dữ liệu, không gọi API hồ sơ từ màn hình thông báo. Muốn mở lại, entry BusinessQuest cần được đổi lại để mount CaseManagement với user từ AuthContext. Chưa push/deploy.

Sidebar tách workspace cuộn khỏi system/settings cố định phía dưới; vẫn giữ focus trap, Escape, breakpoint desktop và xác nhận logout. Thanh cuộn chỉ ở workspace, dùng thin scrollbar theo theme, không có mũi tên native lớn. Dock Chat/AI tạm ẩn khi drawer menu đang mở để không che nút tài khoản/logout; không thay state hoặc dữ liệu Chat/AI. Active menu dùng màu workflow solid hiện có.
