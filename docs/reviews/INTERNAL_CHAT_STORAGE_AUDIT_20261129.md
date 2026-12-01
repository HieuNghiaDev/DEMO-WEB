# Internal Chat — lưu trữ và khả năng tăng trưởng

> Đây là baseline trước tối ưu. Bản sửa local tiếp theo đã giới hạn DOM và thêm thumbnail: [INTERNAL_CHAT_PERFORMANCE](../features/INTERNAL_CHAT_PERFORMANCE.md). Các số liệu Railway dưới đây là phép đọc tại thời điểm audit, không phải kết quả deploy bản sửa.

Kiểm tra 2026-11-29, theo yêu cầu xem lại tin nhắn, ảnh và file. Đã đọc mã đang làm việc, thống kê MySQL/local disk, metadata volume Railway production và chạy test trên dữ liệu giả lập. Không gửi tin nhắn thật, mở nội dung ảnh/file, di chuyển/xóa dữ liệu hay thay cấu hình production.

## Nơi lưu thực tế

| Dữ liệu | Nơi lưu | Bằng chứng |
| --- | --- | --- |
| Nội dung tin và bản dịch | MySQL `chat_messages` | ChatMessage, InternalChatService |
| Tên/size/MIME/hash/path của tệp | JSON `chat_messages.attachments` | Metadata tối đa4 mục; API không công bố path/hash |
| Ảnh và file gốc | Disk Laravel `local`, `storage/app/private/internal-chat/<UUID>` | InternalChatService::storeMessage; không lưu binary/base64 vào MySQL |
| Đã đọc/đã nhận/ẩn/ghim | `chat_read_states`, `chat_message_views`, `chat_message_user_states`, `chat_message_actions` | Cursor/receipt và action endpoints hiện có |
| Cài đặt âm thanh/thông báo | localStorage, theo tài khoản | Không dùng localStorage để lưu lịch sử hoặc binary chat |

Đường dẫn local đã xác minh: `D:/project/procet_web/EmployeeManagement/backend/storage/app/private/internal-chat`.

Production đã xác minh bằng Railway CLI **chỉ đọc**: service Laravel-API có `laravel-api-volume`, trạng thái Ready, mount `/app/storage/app`; thư mục `/private/internal-chat` trong volume có2 tệp tổng1,827,904 bytes. Vì vậy đường dẫn container là `/app/storage/app/private/internal-chat`. Đây là kho private của backend; Google Drive đang phục vụ nghiệp vụ hồ sơ, không phải kho file của Internal Chat.

Tệp tải qua API có phiên xác thực và kiểm tra truy cập Chat/tin; thu hồi hoặc ẩn tin chặn tải tương ứng. Response download dùng stream, Content-Type đúng MIME, nosniff và private/no-store. Thu hồi/ẩn giữ file gốc để bảo toàn lịch sử, không thu hồi dung lượng disk. Gửi lại cùng client_message_id không nhân đôi tệp; lỗi ghi tin có dọn các tệp mới của lần gửi thất bại.

## Dung lượng hiện tại

**Local MySQL/disk, không phải số lượng tin production:**

- 48 tin, 1 phòng;6 read-state,12 sparse views,7 action và2 trạng thái ẩn.
- 2 tệp:1 ảnh +1 tài liệu; tổng **1,827,904 bytes ≈1.74MiB**. Metadata khớp tệp tồn tại; không có tham chiếu thiếu.
- Tệp lớn nhất1,788,229 bytes; ảnh lớn nhất1,573,352 pixels. Không đọc nội dung tin hay xuất hình ảnh trong quá trình thống kê.
- Tổng data_length+index_length của6 bảng chat local khoảng384KiB theo information_schema/InnoDB; đây là số block cấp phát, không phải dung lượng text chính xác hoặc benchmark production.

**Metadata production:** toàn volume upload dùng khoảng37.0/500MB, không chỉ riêng Chat. MySQL có volume riêng `/var/lib/mysql`, dùng khoảng240.4/500MB. Không thay kích thước/gói dịch vụ hoặc cấu hình backup trong lượt kiểm tra. Chưa xác minh lịch backup tự động của từng volume; backup SQL không chứa binary upload, nên cần bảo vệ cả database và volume app.

## Phần đã bảo vệ tốt

- Mở Chat lấy20 tin; endpoint giới hạn50/lượt. Lịch sử dùng cursor id, không tải toàn bộ lịch sử từ database cùng lúc.
- MySQL local có index `(chat_room_id,id)`. EXPLAIN truy vấn trang dùng `range` trên `chat_messages_chat_room_id_id_index`, không filesort trong phép kiểm tra này.
- Danh sách chỉ trả metadata attachment, không đọc/tải binary ảnh và file. File thường chỉ tải khi bấm; ảnh bắt đầu tải khi đến gần viewport.
- Polling không chồng request:10 giây khi mở,30 giây khi đóng,60 giây khi tab ẩn; backoff lỗi tối đa120 giây. Trạng thái nằm trong provider dùng chung.
- Mỗi tin tối đa2,000 ký tự,4 tệp,10MiB/tệp, tổng20MiB/lần theo validation ứng dụng;20 request gửi/thao tác/dịch mỗi phút theo tài khoản+IP. Không có quota dung lượng lũy kế tương ứng trong luồng upload đã kiểm tra.
- Dịch chỉ khi yêu cầu, kết quả được dùng lại; không tự dịch toàn bộ lịch sử khi mở Chat.

## Rủi ro tăng trưởng cần ưu tiên

1. **State/DOM chưa có cửa sổ giới hạn.** `mergeMessages` giữ mọi tin đã nạp trong phiên; `MessageList` dựng hàng cho toàn bộ mảng. Pagination giảm mỗi request nhưng không giới hạn tổng số tin đã tích lũy. Chức năng nhảy đến tin chưa đọc có thể tải nhiều trang liên tiếp. Receipt/action maps cũng tích lũy theo phiên.
2. **Xem trước đang dùng ảnh gốc.** ChatAttachment tải binary nguyên gốc thành Blob URL. Observer ngừng sau lần ảnh xuất hiện đầu tiên; URL chỉ được giải phóng khi effect cleanup/unmount, không khi ảnh ra khỏi màn hình. Lướt nhiều ảnh lớn trong một phiên dài có thể tăng RAM và traffic; chưa có derivative thumbnail riêng. Không nên sửa ảnh gốc hoặc đổi cách lưu tài liệu chỉ để tạo thumbnail.
3. **Volume500MB có giới hạn và dùng chung với avatar/tệp nghiệp vụ khác.** Giới hạn20MiB mỗi lần gửi không ngăn dung lượng tăng dài hạn. Thu hồi/ẩn không giải phóng disk. Hiện còn trống nhiều nhưng không phải cấu hình lưu trữ lớn lâu dài.
4. **Unread/receipt có chi phí tăng theo dữ liệu và thành viên.** Unread tổng hợp COUNT/MIN trên khoảng tin chưa đọc; receipt kiểm danh sách thành viên cho từng batch. Index giúp lọc nhưng không chứng minh chi phí cố định ở hàng triệu tin hoặc hàng nghìn thành viên.

## Thứ tự tối ưu đề xuất

1. Giữ toàn bộ lịch sử trên server, thêm cửa sổ render/virtualization và giới hạn cache trình duyệt. Thiết kế phải giữ vị trí cuộn, nhảy tin chưa đọc, quote, receipt, ghim và tải lại theo cursor; không cắt mảng tùy tiện làm mất khả năng điều hướng.
2. Sinh thumbnail private cho preview, giữ nguyên file gốc để tải/xem lớn. Có cache giới hạn và hủy request/Blob URL khi không còn dùng, duy trì quyền truy cập khi thu hồi hoặc đổi tài khoản.
3. Thêm báo cáo dung lượng/quota/cảnh báo trước ngưỡng đầy, thống kê tệp thiếu và mồ côi ở chế độ chỉ đọc. Lưu trữ/retention cần chính sách được chốt; không tự xóa lịch sử hiện tại. Khi khối lượng file tăng, cân nhắc object storage private hoặc mở rộng volume có backup; đó là thay đổi hạ tầng riêng, chưa thực hiện trong lượt audit.
4. Đo API/DB với dữ liệu đại diện và nhiều người dùng đồng thời trước khi thay cơ chế unread/receipt; không đổi luồng nghiệp vụ chỉ vì số tin tăng.

Railway xác định volume theo mount path để giữ dữ liệu và có cơ chế backup volume: [Using Volumes](https://docs.railway.com/volumes), [Backups](https://docs.railway.com/volumes/backups). Mount bền vững không thay thế kế hoạch dung lượng và kiểm chứng khôi phục.

## Kiểm thử

Bổ sung `test_large_history_stays_cursor_paged_without_loading_attachment_binaries` trong backend/tests/Feature/InternalChatApiTest.php. Seed **10,001 tin giả lập trên SQLite RAM**, với metadata file10MiB cho10,000 tin, không tạo binary trên disk và không đẩy vào hàng đợi thông báo/dịch hàng loạt. Kiểm bằng người nhận có10,001 tin chưa đọc:

- Trang mặc định20, trang cũ50, không giao nhau; delta đúng thứ tự; limit51 bị422.
- Unread count/first unread đúng; có thể mở lại tin đầu.
- Hai response trang kiểm tra đều dưới128KiB và không lộ đường dẫn/hash nội bộ. Đây là kiểm thử dữ liệu trả về, không phải cam kết latency production hay phép thử tải hàng nghìn phiên đồng thời.
- Không gọi HTTP/provider ngoài.

Kết quả cuối: **InternalChatApiTest + InternalChatMentionTest:38 tests /840 assertions đạt**. Frontend internalChat/internalChatImages/internalChatMentions/internalChatNotifications: **32/32 đạt**.

Không sửa runtime, UI, schema hay chính sách xóa trong lượt này; chỉ bổ sung regression test và ghi nhận audit. Không push/deploy, không thay dữ liệu Chat thật hoặc cấu hình Railway. Các mục tối ưu ở trên là công việc tiếp theo, không được coi là đã triển khai.

## Mã liên quan

- backend/app/Services/InternalChatService.php: messages, storeMessage, downloadAttachment, unreadSummaryForRoom.
- backend/app/Http/Requests/StoreChatMessageRequest.php: giới hạn upload.
- backend/config/filesystems.php: private disk root.
- frontend/src/features/internal-chat/InternalChatContext.tsx và internalChatState.ts: polling, cursor, state.
- frontend/src/features/internal-chat/MessageList.tsx: dựng toàn bộ hàng đã nạp.
- frontend/src/features/internal-chat/ChatAttachment.tsx: tải Blob ảnh gốc, observer và cleanup.
