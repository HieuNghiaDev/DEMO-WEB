# Demo quản lý hồ sơ v2 — local, 2026-11-30

Sidebar và route `/drive-workspace-v2` mở trình duyệt thư mục Google Drive độc lập. Drive là nguồn dữ liệu chính; app đọc từng thư mục trực tiếp, giữ nguyên ID, tên, mã và cấu trúc hiện có. Không chuyển cây Drive thành checklist, không tự chuẩn hóa R45 thành R-045, không gộp file trùng tên, không nhập vào bảng Client/CaseFile.

Giao diện hiển thị tiếng Nhật, tên menu/trang là `デモ：案件管理 v2`. Nút, biểu mẫu, trạng thái, lỗi validation và thông báo dùng tiếng Nhật; ngày giờ định dạng ja-JP, múi giờ Asia/Tokyo. Tên file/folder, mã, nội dung và ghi chú do người dùng nhập giữ nguyên ngôn ngữ gốc.

## Phạm vi và quyền

- Owner đã chọn một thư mục demo riêng qua cấu hình `GOOGLE_DRIVE_WORKSPACE_V2_ROOT_FOLDER_ID`; không nhận root từ trình duyệt và không fallback sang kho production.
- `GOOGLE_DRIVE_WORKSPACE_V2_ENABLED` mặc định false. Local đã bật với thư mục `test-hs` do owner cung cấp. Không thay OAuth hoặc cấu hình hosting.
- Theo quyết định của owner, mọi User/Employee đang hoạt động có `case.view` được xem và thao tác trên toàn bộ root demo, kể cả Staff. Đây là kho dùng chung theo quyền module, không lọc từng hồ sơ bằng 担当者. Không cấp quyền chọn tài liệu mẫu trong quy trình cũ.
- Mỗi request chứng minh containment qua metadata parent từ Drive, tối đa 40 cấp. Không theo shortcut, không cho phép thay parent hoặc sharing. Root không được đổi tên hoặc đưa vào thùng rác.
- Mục có dấu `themis_*` của quy trình cũ, hoặc external_file_id đã đăng ký trong submissions/generated artifacts/source files/approved exports, được chặn thay đổi trong demo. Đây không phải công cụ quản lý file chính thức của quy trình duyệt cũ.

## Hành vi đã triển khai

| Thao tác | Kết quả |
| --- | --- |
| Khách hàng | Tạo folder tại root từ tên, Katakana, loại vụ việc và địa chỉ; cấp mã theo loại; chưa tạo Client/CaseFile trong MySQL |
| Thư mục | Tạo folder con, giữ cấu trúc tự do theo từng khách |
| Upload | Tạo file mới, kể cả khi trùng tên; không ghi đè ngầm |
| Đổi tên / ghi chú | Cập nhật name/description của chính ID đã chọn |
| Thay file | Cùng định dạng, giữ ID/tên; pin revision nhị phân cũ trước khi ghi và giữ revision mới |
| Sửa nội dung | Editor TXT/CSV/JSON UTF-8; Word/Excel/PDF tải xuống rồi thay file, hoặc mở Drive để sửa |
| Xóa | Chuyển file hoặc cả folder vào Drive trash; kiểm tra tài liệu được bảo vệ trong folder trước khi chuyển; không xóa vĩnh viễn |
| Khôi phục | Bật Thùng rác trong thư mục cha, khôi phục mục về parent hiện có |
| Tải / mở Drive | Download qua backend có xác thực, hoặc liên kết Drive cố định; Google native mở trên Drive |
| Lịch sử | Nhật ký toàn kho hoặc từng file/folder, lọc loại thao tác, 10 mục/trang; tên mục, người thao tác, thời gian đến giây theo Nhật và trạng thái xác nhận |

Danh sách đọc metadata Drive theo cursor tối đa 100 mục/lượt và hiển thị 10 mục/trang trong giao diện; tìm tên trong thư mục hiện tại. Bấm 再読み込み để đọc mới. Từ 2026-12-01 đã bỏ tự đọc lại theo chu kỳ 30 giây và khi focus để không ngắt người đang xem. Sau một thao tác ghi thành công, app đọc lại danh sách. Không tải toàn bộ binary về server/browser khi chỉ duyệt danh sách. Không có webhook, background mirror hay đồng bộ offline. Thay đổi trực tiếp trên Drive xuất hiện khi người dùng đọc lại; lịch sử demo chỉ ghi thao tác qua app.

Upload PDF/Word/Excel/JPEG/PNG/WebP tối đa 20 MiB và dùng AllowedEvidenceFile hiện có. TXT/CSV/JSON tối đa 1 MiB, UTF-8, không NUL. Không nhúng HTML/SVG hoặc phát file upload inline. Download private/no-store/nosniff, streamed qua backend. Trình duyệt giữ Blob tạm cho file chủ động tải/sửa.

## Ghi dữ liệu và xử lý lỗi

Migration `2026_11_30_100000_create_drive_workspace_operations.php` đã chạy trên MySQL local. Bảng `drive_workspace_operations` lưu intent trước HTTP write, actor snapshot, request UUID/hash, target/root, marker, trạng thái pending/unknown/completed và metadata trước/kết quả; không lưu binary hay OAuth.

Mỗi biểu mẫu giữ một request_key và khóa nội dung sau lần gửi đầu. Backend khóa theo request và target; gửi lại cùng key/actor/hash trả kết quả cũ hoặc đối chiếu marker với Drive. Timeout không tự lặp write. Không xác định được kết quả trả 409 để kiểm tra Drive trước khi tạo thao tác mới. Không giữ DB transaction trong lúc gọi Drive.

### Xem lịch sử thao tác — 2026-12-01

Nút 「操作履歴」 trên đầu trang xem toàn root; menu 「… → 操作履歴」 của folder xem cả folder và tất cả file/thư mục con ở mọi cấp. Menu của file chỉ xem lịch sử file đó. Có lọc tám loại thao tác và phân trang 10 mục theo cursor ID, không cắt bỏ lịch sử sau 50 mục. Chỉ đọc khi mở/đổi trang/lọc/bấm 再読み込み; không polling. Nhật ký dùng lại bảng hiện có, không cần migration mới.

「変更内容」 hiển thị tên/description trước–sau, version và kích thước khi thay file, trạng thái khi trash/restore, tên và nơi lưu khi tạo/upload. Metadata cũ được giữ nguyên; không dựng lại lịch sử trước khi app có nhật ký và không hiển thị diff nội dung binary. Pending/unknown không hiển thị thay đổi như đã thành công. Mục tạo chưa xác minh hiển thị nơi lưu ở lịch sử chung vì chưa có ID con được xác nhận. Thời gian hiển thị Asia/Tokyo đến giây, người thực hiện dùng actor snapshot. Việc mở lịch sử không ghi lên Drive.

Sau yêu cầu mở rộng lịch sử hồ sơ, intent mới lưu thêm before.ancestor_ids và before.ancestor_path từ chain đã chứng minh containment, để giữ vị trí tại thời điểm thao tác dù sau đó Drive đổi tên/move/xóa mục con. Tạo chưa xác minh vẫn được liệt kê trong lịch sử folder cha nhờ ancestry trước ghi. Nhật ký cũ chưa có ancestry được đọc theo batch 200, ghép parent từ snapshot trước/kết quả; chỉ đọc metadata Drive để bổ sung parent còn thiếu, không crawl toàn kho hay tải binary, không sửa nhật ký cũ. Không suy đoán đường dẫn có nhiều parent mâu thuẫn hoặc đã mất và không còn bằng chứng; sự kiện trước khi app ghi nhật ký và thay đổi trực tiếp Drive không được dựng lại.

Kiểm tra local 2026-12-01: hồ sơ H-001 trong ảnh owner hiện đủ 6 thao tác đã lưu (tạo khách, tạo ba thư mục con, hai upload, gồm file trong thư mục con), bộ lọc upload trả hai mục. 21 backend tests / 405 assertions kiểm tra folder nhiều cấp, file bị xóa, snapshot cũ, ancestry sau move ngoài app, phân trang vượt 10, lọc/containment/quyền; 7 frontend tests và lint đạt.

Client gửi expected_version; backend đọc lại metadata trước khi thay đổi. Nếu provider trả ETag, write gửi If-Match. **Drive v3 trên kết nối thật hiện không trả ETag**, nên kiểm tra version là preflight, không phải bảo đảm cập nhật nguyên tử với người sửa trực tiếp trên Drive. Không nên sửa cùng file đồng thời ở app và Drive. Revision cũ được pin để bảo toàn nội dung, không tự xóa khi đạt giới hạn quota revision của Google; khi không pin được thì dừng trước thay nội dung. Đây vẫn là bản demo, chưa có trình khôi phục revision ngay trong app.

Không tự di chuyển hoặc đổi tên dữ liệu lịch sử; không đồng bộ xóa vĩnh viễn. Các hành động người dùng thực hiện trong demo ghi lên Drive thật bằng tài khoản Google backend đã kết nối.

## Tạo khách có phân loại — 2026-12-01

Form 顧客フォルダーを作成 nhận bốn trường bắt buộc: client_name (80 ký tự), client_name_kana (80), case_prefix và client_address (120). Hiragana/half-width kana được chuẩn hóa Katakana; ký tự điều khiển bị chặn. Loại lấy từ CaseType root active, tái dùng tám prefix H/R/KT/M/K/Z/T/KK của bản cũ. Client không quyết định mã hoặc folder name.

Quy tắc owner chốt 2026-12-02: `フリガナ（地域・案件種別）・顧客コード`, ví dụ `チャン チー クオン（大阪・労災）・R49`. Mã prefix+số, không gạch nối/đệm 0; preview RXXX, số thật cấp lúc tạo. client_region tùy chọn, tối đa 40 ký tự: bỏ trống thì suy ra khu vực từ đầu địa chỉ Nhật, không suy ra được phải nhập. Địa chỉ đầy đủ/tên gốc vẫn giữ trong description. Đã đổi sáu folder khách ở root demo theo yêu cầu owner, giữ ID/parent/description/counter và audit. Chi tiết và quy tắc rename tại [DRIVE_CUSTOMER_NAMING](DRIVE_CUSTOMER_NAMING.md).

Migration `2026_12_01_100000_add_drive_workspace_client_details.php` thêm client_reference/client_details vào journal và bảng counter riêng theo root/prefix. Chỉ đã chạy local. Trước mỗi tạo mới, đọc hết các trang folder con trực tiếp, cả trash, để lấy mã lớn nhất nhận diện được. Khóa hàng counter trong transaction ngắn, lưu reservation và intent cùng lúc; không giữ transaction trong HTTP write. Không dùng hoặc thay counter của CaseFile. Retry cùng UUID không cấp lại số; số đã reserve không tái sử dụng sau lỗi/QA/trash. Không tự rollback counter.

Đây vẫn là số do app cấp dựa trên preflight Drive, không khóa người đang tự tạo/đổi folder trực tiếp trên Google Drive cùng thời điểm. Cần tránh tự cấp cùng mã từ bên ngoài. Không tự gộp khách hoặc đổi mã lịch sử.

Bộ lọc 案件種別 chỉ ở root, gửi case_prefix tới API và lọc sau khi đọc từng trang Drive; nút 次へ tiếp tục giữ điều kiện và đọc cursor khi cần. Không kết luận hết kết quả nếu còn next_page_token, kể cả trang hiện tại không khớp mục nào. Folder mới phân loại bằng reference tag, nên đổi tên không mất loại. Folder cũ chỉ nhận diện từ mã rõ ràng trong tên; có nhiều prefix hoặc không có mã được đưa vào 未分類. Không ghi lại tag/đổi tên các folder cũ khi đọc. Các file rời root cũng nằm trong 未分類.

## Danh sách gọn và giữ vị trí xem — 2026-12-01

Mỗi dòng dùng nút 「…」 (DriveItemActions) chứa đầy đủ mở Drive, tải, đổi tên, mô tả, thay file, sửa văn bản, trash/restore theo capability cũ. Menu render portal để không bị bảng cắt, hỗ trợ Enter/Space, phím mũi tên, Home/End, Escape và đóng khi bấm ngoài. Không gọi write từ chính việc mở menu. Xóa vẫn phải qua form xác nhận.

Bản sửa tiếp theo cùng ngày: label 案件種別 dùng grid có cột select cố định 180px ở desktop; không bị rule width:100% của form kéo tràn sang kind-tabs. Mobile dùng cột select co giãn trong phần còn lại của label. DriveListPagination dùng IconButton dùng chung, mũi tên và tối đa 5 nút số ở giữa giống danh sách hồ sơ; giữ 10 mục/trang, aria-current, cursor và số mục đã tải. Footer bỏ dòng số-trang dạng chữ và giờ lặp lại (giờ vẫn ở header). Sidebar và thông báo tạm dừng /quests cũ được mô tả tại [CASE_MANAGEMENT_UI_PAUSE](CASE_MANAGEMENT_UI_PAUSE.md); Drive v2 vẫn dùng bình thường.

Dòng folder có thể bấm vào vùng biểu tượng, khoảng trống, kích thước hoặc thời gian để mở; không mở khi bấm thao tác, liên kết hoặc đang chọn chữ để sao chép. Nút tên vẫn dành cho bàn phím. Toolbar tách hàng tìm kiếm/tạo và hàng bộ lọc; nhãn 案件種別 giữ nguyên dòng, các nhóm xuống hàng có kiểm soát trên điện thoại.

listPagination chia 10 mục sau bộ lọc folder/file; dữ liệu đã tải giữ trong bộ nhớ để 前へ/次へ không xóa danh sách. Đổi folder/tìm kiếm/bộ lọc trở về trang đầu. Khi hết dữ liệu đã tải nhưng còn cursor, 次へ đọc thêm đến khi đủ trang kế hoặc hết Drive; guard token lặp, hủy request cũ khi đổi view và dedup theo ID. Hiển thị số đã tải, không giả định tổng số mục chưa đọc; dấu + cho biết còn trang provider. Lỗi đọc thêm giữ các dòng trước đó để xem tiếp. Không tự reload khi focus hoặc theo giờ; người dùng chủ động đọc lại sau khi thay đổi trực tiếp trên Drive.

Kiểm tra UI trên collection có sẵn 22 folder: 10/10/2 mục, nút cuối bị khóa, quay lại giữ trang. Đối chiếu trang 2 sau khoảng thời gian dài hơn chu kỳ cũ: danh sách và thời điểm lấy dữ liệu không đổi. Mở folder bằng ô kích thước; menu tách riêng không điều hướng nhầm, ArrowDown/Escape trả focus đúng; mở form đổi tên từ menu rồi đóng không lưu. Light/dark và 390/768/1024/1440px không tràn ngang. 6 frontend tests, lint module và build qua; cảnh báo bundle chung còn như trước. Không thay backend/schema/dữ liệu Drive trong lần chỉnh danh sách.

Kiểm tra đợt 2026-12-01: 17 backend tests / 280 assertions và 5 frontend tests qua; lint module và build qua (cảnh báo bundle chung vẫn còn). Drive thật tạo QA R-046 bằng service và R-047 qua form Staff, kiểm tra metadata, replay không trùng, lọc R/KT và chuẩn hóa Hiragana. Cả hai QA đã chuyển vào trash, giữ reservation; mã R tiếp theo tối thiểu R-048. R45 cũ giữ nguyên. Form quan sát 390/768/1024/1440px không tràn ngang, light/dark; không push/deploy hoặc migration production.

## Drawer chi tiết khách hàng (local 2026-12-02)

Nút `詳細` riêng tại mỗi dòng folder và bên cạnh đường dẫn folder đang mở hiển thị drawer bên phải, toàn màn hình trên điện thoại. Đọc metadata mới khi mở, hiển thị tên thật/kana/mã/loại/khu vực/địa chỉ/memo và thời gian tạo/cập nhật theo Nhật; trường thiếu là 未登録. Không lấy intent cũ làm thông tin hiện tại.

`編集` trong drawer cho phép sửa tên, kana, địa chỉ, khu vực; khóa mã và loại vụ việc. `update_client` ghi tên chuẩn cùng description trong một PATCH có ETag/version, giữ memo và file/ID/parent/sharing, không cấp số mới. Nhật ký lưu trước/sau; retry lỗi dùng cùng UUID và payload, khóa form sau lần gửi đầu. Save thành công ở lại drawer và cập nhật dòng danh sách tại chỗ, không reload toàn trang. Folder chưa phân loại chỉ xem thông tin có sẵn và có thể mở thao tác sửa description cũ nếu được phép. Không nới quyền case.view hoặc Drive capabilities.

Files chính: DriveCustomerDetails.tsx/driveCustomerDetails.css, DriveWorkspacePage.tsx, DriveWorkspaceClientFields.tsx, api.ts, operationHistory.ts; backend DriveWorkspaceController/Service/ClientFolders. Không thêm migration hay dependency.

Kiểm tra: 38 backend tests / 728 assertions (DriveWorkspaceApiTest + QuickHistoryTest, SQLite/Drive HTTP giả lập); 12 frontend tests; lint có mục tiêu và build. Browser dev fixture dùng chính component, 390/768/1024/1440px, light/dark, không tràn ngang; xem/sửa/lỗi mạng/retry cùng UUID (2 request, 1 write giả lập), Escape trả focus, quyền chỉ xem không có nút sửa. Trang thực tế trong trình duyệt kiểm tra yêu cầu đăng nhập; chưa kiểm tra lưu qua phiên người dùng/Drive thật cho chức năng mới. Không push/deploy hay đổi dữ liệu Drive thật khi kiểm tra.

## Kiểm tra local

- `DriveWorkspaceApiTest`: xác thực/quyền, root containment, phân trang/tên gốc, CRUD, revision pin, stale write, retry không nhân bản, trash/restore, upload và download. HTTP Drive giả lập, SQLite test cô lập.
- `tests/driveWorkspace.test.mjs`: API chung, request_key, URL allowlist, lỗi an toàn và biểu mẫu.
- Script local `backend/scripts/qa-drive-workspace.php`: cấu hình MySQL/root guard; tạo cây QA riêng, upload/tải đối chiếu byte, đổi tên/ghi chú/thay nội dung, stale version, trash/restore. Manifest trong private storage, không nguồn ứng dụng.
- Drive thật: các bước trên đã qua. Staff LE HIEU NGHIA sửa nội dung qua giao diện thành công; đối chiếu byte xác nhận bản hiện tại và hai bản cũ được pin, giữ nguyên ID. Chỉ thay đổi dữ liệu QA; folder khách R45 có sẵn chỉ được duyệt đọc.
- UI quan sát light/dark, 390/768/1024/1440px không tràn ngang; đã xem cây folder khách có sẵn và lịch sử đúng tác giả/thời gian. Trả viewport/theme về trạng thái trước kiểm tra.

Kiểm tra cuối: 35 backend tests / 299 assertions cho DriveWorkspaceApiTest và bốn nhóm GoogleDrive OAuth/provisioning/generated storage/approved copy; 4 frontend tests; ESLint ba file TypeScript mới và npm run build đều qua. Build còn cảnh báo bundle chung/PDF lớn hơn 500 kB. Đây là kiểm tra có mục tiêu, không tuyên bố toàn bộ test repository đã chạy.

Dọn QA đã hoàn tất: chỉ file/thư mục trong manifest được xác minh đúng cây QA mới chuyển vào thùng rác, không xóa vĩnh viễn. Giao diện root sau refresh còn đúng một folder khách R45 có sẵn. Không push, deploy hoặc áp dụng migration lên production.


## Hoàn thiện thùng rác và toolbar — local 2026-12-02

- Toolbar tách hàng tìm kiếm/thêm mới và hàng bộ lọc/thùng rác. Nút 顧客を追加 dùng primary chung của THEMIS; ở vùng hẹp, folder/upload chia hai cột và thêm khách rộng cả hàng. DriveWorkspaceToolbar.tsx tách khỏi page, giữ nguyên form, bộ lọc, phân trang và API.
- Mỗi dòng có nút trash trực tiếp (vẫn giữ menu cũ); màn hình thùng rác có nút 復元 trực tiếp. Xác nhận trước khi ghi. Save trả item được xác nhận về page; thông báo sau trash có 元に戻す và ゴミ箱を開く. Mở/đóng thùng rác xóa tìm kiếm/bộ lọc cũ để không che mục cần khôi phục; vẫn chỉ hiển thị trash ngay trong folder hiện tại, không phải toàn bộ Google Drive.
- Folder có nội dung được trash bằng một PATCH ở folder cha; không đổi parent/ID/binary của con. Backend duyệt mọi trang và cấp con trước ghi, chặn protected theo tag hoặc registry cũ, root, cấu trúc lặp hoặc quét không hoàn tất. Giới hạn 1.000 mục, 40 cấp, 50 lượt đọc và deadline kiểm tra 30 giây (một HTTP đang chạy vẫn theo timeout hiện có). Không ghi nếu không kiểm tra đủ. Restore vẫn dùng parent cũ; ancestor phải còn truy cập và không trash. Không có xóa vĩnh viễn hay dọn trash tự động.
- Không thêm schema, dependency hoặc quyền. Dùng lại expected_version, marker, request UUID/hash và lịch sử trash/restore. Timeout sau write được đối chiếu lại bằng cùng UUID, không lặp ghi. Giới hạn ETag thực tế của kết nối Drive đã ghi phía trên vẫn áp dụng; không bảo đảm snapshot nguyên tử khi người khác sửa cây trực tiếp trên Drive trong lúc kiểm tra.
- Files: DriveWorkspacePage.tsx, DriveWorkspaceToolbar.tsx, DriveWorkspaceDialog.tsx, driveWorkspace.css; DriveWorkspaceService.php; test API/frontend và fixture drive-trash-toolbar.
- Kiểm tra: 43 backend tests / 813 assertions (DriveWorkspaceApiTest + QuickHistoryTest, SQLite và Drive giả lập), 13 frontend tests, ESLint có mục tiêu và build. Browser fixture dùng nguyên workspace/dialog: trash, lỗi mạng sau ghi/thử lại, đổi bộ lọc rồi mở trash, restore, thêm khách/mở form rồi hủy; 390/768/1024/1440px, light/dark không tràn ngang. Chưa xóa thử dữ liệu Drive thật; không push/deploy/migration production.
