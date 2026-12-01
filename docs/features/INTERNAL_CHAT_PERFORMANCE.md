# Internal Chat — tối ưu hiển thị và thumbnail trên local

Ngày thực hiện: 2026-11-29. Không push, deploy, chạy migration hay sửa dữ liệu production.

## Hành vi đã triển khai

- `MessageList` chỉ mount các row quanh vị trí xem, overscan 8 row mỗi phía và tối đa 80 row. Lịch sử không bị cắt/xóa; API cursor và metadata lịch sử đã nạp vẫn được giữ. Spacer/chiều cao đo thực tế duy trì thanh cuộn.
- `useChatMessageWindow` neo ID và vị trí pixel đang đọc khi prepend lịch sử, append tin mới, đổi kích thước và chiều cao nội dung. Nếu đang ở cuối thì tiếp tục bám cuối. Nhảy chưa đọc/ghim/trích dẫn có thể mount đúng đích ngoài cửa sổ bằng thao tác instant; tin ngoài lịch sử đã nạp vẫn dùng API single-message/preview cũ.
- Read observer cập nhật khi cửa sổ đổi; timer kiểm tra lại row còn mount và còn nằm trong viewport. Các row overscan hoặc bị cuộn qua không tự coi là đã xem.
- Preview ảnh dùng API thumbnail riêng qua Axios có xác thực. Chỉ mở lớn/download mới tải file gốc, giữ tên và bytes gốc. Thumbnail lỗi vẫn có nút mở/tải bản gốc. Blob ảnh gốc được giải phóng khi đóng viewer; thumbnail và request được hủy/giải phóng khi row unmount.
- `ChatAttachmentThumbnailService` tạo JPEG cạnh dài tối đa 512px, chất lượng 78, nền trắng cho PNG trong suốt; áp dụng orientation JPEG lên bản thu nhỏ và không sao chép EXIF. Tạo lần đầu theo nhu cầu, dùng private cache có khóa chống tạo trùng. Kiểm tra kích thước tối đa 16 triệu pixels và ngân sách bộ nhớ trước decode, cần PHP GD; không thêm package.
- Endpoint thumbnail kiểm tra lại room/eligibility, ẩn/thu hồi và file gốc tồn tại trước cả khi cache đã có. Cùng `private, no-store` và `nosniff` như download. Không thêm URL công khai hoặc dùng Drive.

## Lưu trữ và tương thích

Original: disk `local`, `storage/app/private/internal-chat/<UUID>`, không đổi. Thumbnail: `storage/app/private/internal-chat-thumbnails/v1/<cache-key>.jpg`, chỉ là cache dẫn xuất. Database/JSON attachments/API download hiện tại giữ nguyên, không cần migration. Ảnh cũ tự có thumbnail khi xem lần sau, không cần backfill toàn kho.

Đây là giới hạn DOM/ảnh giải mã, không phải giới hạn tổng metadata tin nhắn trong RAM hoặc chính sách lưu trữ server. Không thêm quota, xóa/retention tự động hay thay volume; backup vẫn cần database và file gốc. Chưa benchmark hàng trăm nghìn tin hoặc tải đồng thời production. Nếu tiếp tục cần giới hạn RAM metadata, cần cơ chế eviction/refetch riêng để giữ đúng unread, ghim và trích dẫn.

## Kiểm tra

- Backend: test SQLite memory với fake private disk; thumbnail lazy/cache/bounds, quyền ẩn/thu hồi, download gốc không đổi, từ chối non-image và kích thước bất thường, orientation JPEG; cùng các test chat/mention hiện có.
- Frontend: kiểm tra cửa sổ 10.000 tin nhiều chiều cao, metadata không bị cắt; tải thumbnail thay vì full image, original viewer/download, fallback, abort và Blob URL cleanup; read timer loại row đã unmount/ngoài viewport; test chat/mentions/notifications hiện có.
- Browser: fixture DEV/localhost `tests/fixtures/chat-performance.html`, dữ liệu 10.000 tin chỉ nằm trong RAM. Đã thấy khoảng 12–22 row mount; prepend/append khi đang đọc giữ ID/vị trí, bám cuối khi đang ở cuối, nhảy unread 3001, ghim 5000 và preview ID ngoài lịch sử hoạt động. Kiểm tra các viewport 1440/1024/768/390 và light/dark; phần chat không tràn ngang. Fixture có thêm nút đọc ảnh local hiện có qua session để kiểm tra thumbnail/viewer thật, không gửi tin hay ghi read-state từ fixture.
- Browser dùng phiên Staff local hiện có đã tải ảnh cũ: thumbnail 512×288, viewer mở bản gốc 1672×941, đóng viewer vẫn hiển thị thumbnail. Cache private local tạo 1 tệp JPEG 22.582 bytes; không đưa ảnh thật hay nội dung chat vào báo cáo. Thao tác reply/send trên provider giả lập hoạt động và giữ vị trí đang đọc.
- Kết quả tự động: **41 backend tests / 901 assertions** và **37 frontend tests** qua; ESLint của 6 file TS/TSX thay đổi qua. Build frontend qua; còn cảnh báo bundle lớn vốn có (main app/PDF viewer), chưa refactor module khác để xử lý cảnh báo này.

## Mã liên quan

- Frontend: `features/internal-chat/chatMessageWindow.ts`, `useChatMessageWindow.ts`, `MessageList.tsx`, `InternalChatPanel.tsx`, `ChatAttachment.tsx`, `api.ts`, `internalChat.css`.
- Backend: `InternalChatService::downloadAttachment`, `ChatAttachmentThumbnailService`, `InternalChatController::thumbnail`, route thumbnail trong `routes/api.php`.
- Test: `InternalChatApiTest.php`, `internalChatWindow.test.mjs`, `internalChatImages.test.mjs`, `internalChat.test.mjs` và fixture performance.

Tham khảo primitive GD: [PHP imagecopyresampled](https://www.php.net/manual/en/function.imagecopyresampled.php), [PHP getimagesize](https://www.php.net/manual/en/function.getimagesize.php). getimagesize chỉ dùng đọc kích thước trước decode; kiểm tra upload/MIME hiện có vẫn được giữ.
