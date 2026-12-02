# Tài liệu REST API

## Thư mục bản đã duyệt — local 2026-11-28

GET `/api/case-files/{caseFile}/approved-documents` trả trạng thái folder/count/can_sync, read-only theo case.view + case scope. POST `/approved-documents/sync` dưới cùng prefix hồ sơ nhận body rỗng, cần write scope + review_tasks, throttle 6/min, trả202 queued; không duyệt hay chọn tài liệu. Chi tiết hành vi, worker và giới hạn: [APPROVED_DOCUMENT_FOLDER](features/APPROVED_DOCUMENT_FOLDER.md).

## Bộ tài liệu từ vụ tương tự — 2026-11-28

`/api/case-files/{caseFile}/document-patterns` hỗ trợ GET danh sách/điều kiện, PUT `profile`, POST lưu mẫu, GET `{pattern}/preview`, POST `{pattern}/apply`, POST `explain` (Gemini tùy chọn). Chỉ luật sư; các thao tác chọn/ghi còn yêu cầu decideDocumentNecessity. Bộ mẫu chỉ từ nguồn closed được phép xem. Preview read-only, apply từng mục đã chọn có revision và request_key, giữ quyết định not_required và dữ liệu xử lý cũ. Staff/Admin thuần không được quyền qua delegation. Chi tiết payload, matching và kiểm thử: [CASE_DOCUMENT_PATTERNS](features/CASE_DOCUMENT_PATTERNS.md).

## Đổi email của chính tài khoản

- `GET /api/me/email-change` trả `available`, `requires_mfa`, `delivery=email|local_log`.
- `POST /api/me/email-change` nhận `email`, `current_password` và `otp` từ ứng dụng xác thực nếu tài khoản yêu cầu MFA. Server dùng action step-up riêng `account.email` gắn với hash email mới. Trả `challenge_id`, `expires_in=600` (300 khi MFA bắt buộc), `resend_after=60`, không trả mã xác nhận. Proof MFA được tiêu thụ trong transaction xác nhận cuối.
- `POST /api/me/email-change/confirm` nhận `challenge_id` và `code` dạng chuỗi 6 số. Chỉ cập nhật sau khi kiểm tra mã, danh tính, phiên gửi yêu cầu, hạn dùng, email còn khả dụng và guard Admin hiện tại. Thành công trả `reauthentication_required=true`, thu hồi mọi phiên cũ và chuyển về đăng nhập.
- Mỗi lần gửi lại thu hồi mã trước. Tối đa 5 lần nhập sai mỗi yêu cầu, 1 yêu cầu gửi/phút, 5 yêu cầu gửi/giờ. Audit bắt buộc và cập nhật email nằm trong cùng transaction. Mật khẩu, quyền và MFA secret không đổi.
- Nếu Employee.work_email vẫn khớp email đăng nhập cũ thì cập nhật đồng bộ. Email công việc khác với email đăng nhập được giữ riêng.
- Ở môi trường local với mailer `log`, email xác nhận ghi vào `storage/logs/email-verification.log` riêng. Đây là dữ liệu xác thực tạm thời, không đưa vào báo cáo hay Git. Cấu hình log/array không bật luồng gửi mail trên production.
- Để gửi tới hộp thư thật qua SMTP, cấu hình `MAIL_MAILER=smtp`, `MAIL_SCHEME`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` và `MAIL_FROM_ADDRESS` theo dịch vụ đã chọn. `MAIL_TIMEOUT` giới hạn thời gian chờ cho mỗi thao tác socket SMTP, mặc định 10 giây. Chỉ đặt thông tin xác thực trong cấu hình của môi trường chạy.

## Trung tâm thông báo / 通知

- `GET /api/notifications/center` trả `unread_count` của người đang đăng nhập, sau khi áp dụng quyền hiện tại trên đối tượng đích.
- Thêm `details=1` để lấy tối đa 20 thông báo gần nhất, `next_before_id` và 5 task đang hoạt động được giao cho mình. `before_id` tải trang thông báo cũ hơn; `tasks_page` tải tối đa 20 task mỗi trang. Task quá hạn và trong 24 giờ được xếp trước các task mới hoặc đang xử lý. Đọc API không tạo thông báo hạn trùng.
- `PATCH /api/notifications/{id}/read` và `PATCH /api/notifications/read-all` chỉ áp dụng cho thông báo của người dùng còn quyền xem. Mở bảng không đánh dấu đã đọc. Chat dùng trạng thái unread hiện tại: có tin chưa đọc thì chuông cộng một mục, và Chat cập nhật đã đọc qua luồng hiện có.
- `GET /api/my/tasks/{task}` lấy chi tiết task nhân viên của chính người dùng có `task.view_own`. `GET /api/approvals?focus_id={id}` ưu tiên bản ghi đích trong hàng đợi đã lọc quyền; không thay đổi quyền xem hoặc quyết định.

## 通訳管理 Phase 1 — 2026-11-01, chưa apply schema/grants nguồn

Prefix `/api/case-files/{caseFile}/interpretation-requests`. Sanctum + account.active + case.view,
case parent scope và explicit interpretation.view luôn bắt buộc; mutation cần write scope. Không Level/Admin
override. Parent case không thấy hoặc nested request sai case trả404. Không có endpoint hard-delete.

| Method/path dưới prefix | Chức năng | Quyền bổ sung |
|---|---|---|
| GET / | Page20 + statistics toàn case + capabilities | view |
| GET /options | Danh bạ/nhân viên tối thiểu | create hoặc assign; chỉ assign thấy danh bạ |
| POST /interpreters | Đăng ký profile external/employee | assign; employee cần employee.view |
| POST /conflicts | Boolean trùng lịch, không có metadata case khác | assign |
| POST / | Tạo yêu cầu idempotent | create; có interpreter_id cần assign |
| GET /{id} | Chi tiết whitelist + capabilities | view |
| PATCH /{id} | Sửa schedule/nội dung | update |
| PATCH /{id}/assignment | Phân công/thay người | assign |
| POST /{id}/status | Chuyển trạng thái hoặc hủy | transition hoặc cancel tương ứng |
| GET /{id}/history | Page30 lịch sử của đúng request/case | view |

Create: language(max80), work_type=consultation/meeting/court/phone/other, mode=in_person/online/phone,
content(max3000), starts_at/ends_at ISO8601 có timezone, location(max255)/notes(max2000) nullable,
request_key UUID, interpreter_id nullable. End > start, tối đa24h. Store UTC; UI nhập/hiển thị JST.
Case/client/actor/status/finance không lấy từ payload. Cùng case+actor+key và normalized payload trả cùng ID;
key khác payload409, không thêm audit. PATCH toàn bộ fields lịch/nội dung + revision, không nhận interpreter_id.

Assignment: {revision,interpreter_id:null|id}. Status: {revision,status,cancellation_reason?}.
pending→arranging→confirmed→completed; cancel từ trạng thái chưa terminal cần lý do max500.
Confirmed cần profile active; completed/cancelled terminal. Stale revision/overlap409; invalid422.
Lịch giao nhau dùng [start,end), khóa Interpreter giữa các case; cancel/completed không giữ reservation.

Profile: {kind:external,display_name,registration_key:UUID} hoặc {kind:employee,employee_id,registration_key}.
Tên ngoài max120; profile nội bộ unique Employee và không copy PII. Retry cùng profile key không tạo trùng.
Employee soft-deleted chỉ giữ tên business trong lịch sử; không assign mới. Create-only không đọc global directory.

Costs/work records/invoice chưa có Phase1 API/schema. interpretation.view_costs tách riêng, không làm xuất hiện
field phí chưa triển khai; projection whitelist không lộ future cost/HR fields. 401/403/404/409/422/503 là
error thật; frontend không tạo success khi mutation thất bại. Schema chưa cài trả503 sau kiểm quyền.

## HOSTING-G3 — Exact-proof local C001 final approval (2026-10-29)

Local installed capability only:
`POST /api/case-files/{caseFile}/document-collection/{caseDocument}/creation/c001/final-decisions`.
Body accepts only `{generated_document_id, request_key, proof_id}`. First use authenticated B24
`POST /api/mfa/step-up` with action `legal.c001.final_approve`, scope `{generated_document_id,request_key}` and
password/fresh six-digit OTP. Server resolves actor, case/document/version, provenance/self status and all hashes;
response contains legal_proof_id/context_hash/TTL300. No client authority/snapshot/self claims accepted.
Writer reauthorizes within transaction, consumes exact proof once, commits immutable receipt/audit/history/state.
Success returns existing creation state + minimal legal_decision{id,version,decision,decided_at}; identical retry
returns same receipt, conflicting key/version409. Denials produce403/404/409/422 without partial commit.
Provider failure fixed-safe503. Named final-approve limit5/min independent of step-up limiter.

Creation GET permissions additionally carries `c001_final_approval` only for explicit legal subjects: exact
generated_document_id/version, can_request and safe eligibility reason. No Level/Admin fallback. Legacy
can_approve remains false/pending; generic approve/reject is not an alternative to this endpoint.
User10 grant causes next local login to require real B24 enrollment/MFA; no synthetic enrollment occurs on source.
Other environments/targets/non-loopback requests have no local installation capability. No staging deployment.

Document received-file/task submission uploads now accept only PDF,DOC/DOCX,XLS/XLSX,JPEG/JPG,PNG,WebP≤20MB.
Validate original extension against actual finfo MIME; OpenXML container identity checked without extraction.
Unsupported ZIP/HEIC/email/media and mismatches422 with Japanese field error. Private random names/nested
download permissions retained. This is type validation, not malware scanning or full document parser sandboxing.

## HOSTING-G2 — Protected password reset (local source, 2026-10-29)

`PUT /api/employees/{employee}/password-reset` now requires explicit protected
`employee.reset_password` plus an active MFA-verified session and fresh B24 step-up for action
`employee.reset_password`, exact scope `{user_id, employee_id}`. Level/employee.update is insufficient.
Successful response retains `message`/`temporary_password` and adds `expires_at`; `Cache-Control: no-store, private`.
Temporary credential has128bits randomness,15-minute validity, forced password change and session revocation.
It is returned only by the authorized mutation; no readback. A proof is single-use; uncertain handovers are not
automatically retried. Dedicated rate limit5/min. Reset/audit/handover/proof consumption commit atomically.
Protected Admin/legal targets403; confirmed but unusable MFA targets409; ordinary confirmed-MFA targets use the password-only recovery flow below;
activation-pending targets422. Missing prerequisites fail closed. No real account/grant/schema changed.
Existing legacy forced-change accounts without a managed handover retain their prior login contract.

Khắc phục local 2026-12-02: baseline của vai trò `admin` bổ sung quyền explicit `employee.reset_password` bị thiếu khi chuyển sang năm vai trò. Migration `2026_12_02_100000_restore_admin_password_reset_permission.php` thêm đúng permission/pivot cho role admin hiện có, không cấp cho vai trò khác, không đổi user assignment/password/MFA. Contract reset/step-up, TTL, forced change và chặn Admin/legal/MFA target nêu trên giữ nguyên. Sau triển khai migration, frontend cần tải lại `/me` để nhận permission_names mới; vị trí thao tác: 組織設計 → nhân viên → アカウント管理 → 仮パスワードを生成. Migration đã chạy local, chưa production. Xem [ghi chú khắc phục](features/ADMIN_PASSWORD_RESET_RESTORATION.md).

MFA target bị từ chối trước thay mật khẩu/proof trả thêm mã cố định `password_reset_mfa_recovery_required` trong JSON HTTP409 với no-store/private. OrganizationDesign chỉ nhận đúng cặp status409 + mã này để giải thích cần khôi phục riêng và mật khẩu chưa đổi; không hiển thị raw server message. Các lỗi mạng/timeout/409 khác vẫn dùng cảnh báo kết quả chưa xác định, không tự gửi lại. Không mở quyền reset MFA target.

Typed generated-document provider failures return fixed-safe503 with `code=document_provider_unavailable`
and random `request_id`; raw provider exception content is no longer returned. Existing authorization,
validation and404 behavior remain. See `security/HOSTING_G2_REMEDIATION_REPORT.md`.

## C001.4 — Same API fence, simplified internal authority (2026-10-29)

No route/request/response contract changed. The existing legal step-up action still binds
server-derived exact Case/Document/Generated/version, artifact/snapshot/template hashes and
one-use TOTP context. A server-selected SmallOfficeC001AuthorityPolicy uses explicit
`document.approve_legal` without enterprise verification/issuer/delegation records; context
`approval_policy=SMALL_OFFICE_EXPLICIT_LEGAL_PERMISSION_WITH_TOTP` and `authority_permission`
replace those references for this policy only. Historical evidence is not rewritten.
The public final approve/reject gate and default Pending binding are unchanged. Internal
positive commit remains RAM/marked-disposable test-only; real UI/HTTP finalization is not enabled.
Manual internal review requires no C001 TOTP. See security/C001_4_SMALL_OFFICE_SIMPLIFICATION.md.

## C001.3C — Issuer contract supersession, no operational routes (2026-10-28)

Internal C001 authority now resolves a case-bound owner-approved issuer admission, not an
issuer LawyerVerification. Issuer permission `document.delegate_legal` never implies
`document.approve_legal` or `employee.verify_lawyer`. Admission/delegation writers require
an authenticated matching actor and mandatory same-transaction audit; no public management
endpoint was added. Default Pending policy and legal approve/reject HTTP fence remain closed.
The existing legal step-up request shape is unchanged. Server proof/receipt commitments now
bind issuer_user_id/employee_id, issuer_admission_id/revision/evidence digest in place of
issuer_verification_id/revision. Client authority/evidence/self claims are still not inputs.
This affects newly prepared decisions only; historical immutable evidence is retained.
See security/C001_3C_MANAGER_ISSUER_MODEL.md for isolated tests and unresolved operational identities.

## C001.3B — Owner supersession: verified-lawyer self approval + TOTP (2026-10-28)

C001 final-approve eligibility now permits a verified lawyer's own contributed version.
ALL C001 final decisions still require the existing six-digit B24 TOTP step-up action
`legal.c001.final_approve`, proof TTL300s, one use and exact server-derived context.
`POST /api/mfa/step-up` keeps `{password, otp, action, scope:{generated_document_id,request_key}}`;
client self_approval/hash/verified claims are not scope inputs. Server commitments include
self_approval, step_up_required, step_up_method, decision_mode and the C001 policy identifier.
Receipt/audit/history preserve those fields; proof/challenge IDs are references, never OTP/secret.
The proof-bound writer remains internal and synthetic-only; no public final-decision route or
real approval UI was enabled. Default Pending/LegalFinalizationGate and legal reject stay closed.
Ordinary manual file review does not acquire this C001 step-up. See
security/C001_3B_LAWYER_SELF_APPROVAL_POLICY.md for scope, tests and unresolved one-lawyer issuer policy.

## C001.2 — Local infrastructure, real finalization still pending (2026-10-28)

Existing `POST /api/mfa/step-up` recognizes `action=legal.c001.final_approve` with
scope `{generated_document_id, request_key}`. Server resolves all authority, exact
version/provenance/snapshot/template/artifact commitments; client hashes/verified flags
are not scope inputs. Successful synthetic issuance returns legal_proof_id/context_hash,
one-use proof TTL300 seconds. No public final-decision/receipt route was added.
Default C001 admission remains Pending/empty; real final approve/reject remain denied.
Internal proof-bound writer positive execution requires PHPUnit/CLI and SQLite RAM, or the explicit C001.3A marked-disposable MariaDB validation capability. No HTTP finalization route is enabled.
Existing Admin actions, MFA202/session contracts, draft/preview/manual review stay intact.
See security/C001_2_LEGAL_AUTHORITY_INFRASTRUCTURE.md; C001.1 describes historical gaps.

## A04.1 — Approved initial launch PII policy (2026-10-28)

`NO_CROSS_EMPLOYEE_PRIVATE_PII_READ`: approved private readers=[], cross-employee scope=[],
replacement grants=[]. Không mở HR admission hoặc private-profile API; /me và existing
employee.view WORK/profile fields giữ nguyên. Các private directory fields phone,
date_of_birth, nationality_code vẫn null cho launch identities không có explicit grant.
Không cấp catalog/permission cho IDs8/9/10/14 hoặc bất kỳ role nào. Non-self DENY theo
EmployeePolicy; không compatibility bridge. A04 đã đóng theo chính sách launch này;
mục pending bên dưới ghi trạng thái lịch sử trước owner decision. Xem A04.1 closure.

## A04 — Employee private projection (local, 2026-10-27, HR mapping pending)

`GET /organization` giữ shape/WORK fields, nhưng không còn employee.update/legacy-marker
bridge. phone/date_of_birth/nationality_code chỉ có giá trị khi explicit employee.view_private,
active actor và EmployeePolicy subject scope hợp lệ; còn lại null. Default subject=self,
fresh persisted User↔Employee binding; không đồng nghĩa HR đọc toàn directory.
Không có operational HR mapping/admission được duyệt, không cấp quyền/catalog row thật.
/me và nested Employee summaries vẫn không tự expose private fields. Employment mutation
chỉ trả work fields, không ghi hoặc echo private payload. Xem field matrix/report A04.

## A03 — Explicit permission authority (local, 2026-10-27)

Request/response fields không đổi. Backend `hasPermission`, RequirePermission và
serialized permission_names chỉ dùng valid known catalog names + explicit role pivots.
Thiếu hoặc revoke pivot =>DENY request tiếp theo, kể cả Level5/legacy users.role=admin,
canonical Admin và model đã eager-load roles. `hasRole` chỉ kiểm tra explicit membership;
legacy display column không phải thẩm quyền. Approval notification recipients cũng cần
explicit approval.approve, cùng scope cũ. Không thêm direct-user pivot, grants, role
conversion hoặc management API; không thay A04 private-field projection/legal gate.

## A02.4 — Explicit new-case classification (local source, 2026-10-27)

`POST /api/case-files` yêu cầu `classification: "normal" | "confidential"`.
Thiếu/null/giá trị khác trả422 trước mọi thao tác ghi. `normal` được server ghi
`is_confidential=false` trong transaction cùng client/employments và business audit
`event=case.created, classification=normal`; Drive provisioning vẫn diễn ra sau transaction.
Không tạo membership hoặc cấp quyền. Không trả raw classification flag mới trong response.

`confidential` hiện trả409 với `code=confidential_case_admission_pending`, message
`機密案件のアクセスメンバー設定は現在準備中です。` trước client/case/audit/provider.
Chưa có admission issuer/delegation vận hành được duyệt; không dùng RAM-only grant writer.
Create/update không nhận raw `is_confidential`; update không cho đổi `classification`.
Frontend 新規案件 bắt buộc chọn, khởi tạo rỗng; không tự chọn NORMAL. Những client POST cũ
phải gửi classification rõ ràng. Không migration/backfill hoặc thay19 existing cases ở A02.4.
Mục A02.3 bên dưới mô tả blocker tại thời điểm trước thay đổi này.

## A02.3 — Local activation 2026-10-27

Local MySQL đã có classification/membership schema;19 existing cases NORMAL vẫn giữ
functional permission contracts. Confidential read/write cần explicit membership như A02;
case.manage_access catalog không tự cấp content hoặc functional permissions. Không thêm
HTTP management route, bật lawyer authority hoặc mở legal finalization.

New/unclassified case NULL bị scope ẩn, direct case/workspace404 và legacy document403.
Create-case workflow hiện chưa cấp classification: đây là launch blocker cần tác vụ được
duyệt riêng; không sửa API create/default NORMAL trong A02.3. Không thay request/response
fields/status contracts của các existing NORMAL APIs. Xem báo cáo A02.3 cho verification limits.

## A02.2 — Membership expiry và management contract

Case content scope cho phép permanent membership với expires_at=NULL; temporary vẫn cần expiry>now,
unrevoked + active exact identity và functional permissions độc lập. Không có HTTP membership CRUD
mới. case.manage_access chỉ đăng ký catalog, không imply case.view/document.view/PII/legal approval,
không tự grant Admin/Level. Endpoint assignee cũ không được dùng làm non-content management API.

Metadata-only API đang DESIGN ONLY; guarded RAM `managementSnapshot` đã kiểm tra exact delegation
và projection case_id/classification/management_approval_ref/memberships (IDs/access/expiry/revoke/
revision), không full Case/Client/Document/Task/Drive. Không mở API hoặc cấp management delegation
thật. Owner đã duyệt19 existing cases NORMAL, chưa apply; future new-case classification và manager
admission cần contract riêng. Xem `security/A02_2_ACCESS_MANAGEMENT_POLICY.md`.

## A02 — Shared parent content scope (2026-10-26, source local)

Case list được scope SQL trước serialization/count; direct/nested Case APIs dùng
CaseFilePolicy + functional permissions, write cần content write scope. Actor thiếu
case.view trả403; hidden/unknown parent trả404, riêng legacy CaseDocument giữ403
theo contract A01. Child/parent mismatch vẫn404. Không thêm case membership HTTP CRUD.

Khi classification schema có: false giữ normal workspace behavior; true yêu cầu
explicit unrevoked/unexpired identity-bound confidential membership; null deny.
Khi schema CHƯA có (MySQL local hiện tại), legacy compatibility vẫn giữ, không phải
membership activation. Proposed schema không được chạy thật trong nhiệm vụ này.

Client list/detail không lộ exclusively inaccessible case clients; mixed Client
`case_files` chỉ chứa visible cases. Mixed Client có hidden case context nhận
`drive: {status: 'restricted', url: null}` thay vì shared folder URL. Client/Employment
mutation không được cascade/ghi qua case nằm ngoài write scope. Shared-client
identity/employment policy và opaque legacy notices vẫn là follow-up.

Task/AI scopes và resolvable persisted notifications recheck Case access, kể cả sau
revoke. UI workspace clears stale data on401/403/404; no fake client-side membership
filter. Existing legal finalization fail-closed và legacy RBAC/PII không đổi.

## A01 — Legacy document parent authorization (2026-10-26, local source)

`GET/POST /case-files/{caseFile}/documents` và
`PATCH/DELETE /case-files/{caseFile}/documents/{document}` giữ nguyên các functional
permissions `document.view/create/update/delete`, đồng thời phải được
`CaseFilePolicy::view` cho phép trước khi query collection, validate hoặc ghi.
Không có parent access =>403; authorized parent nhưng document thuộc case khác
=>404. Status/confirm và file URL fields trong POST/PATCH đi qua cùng boundary.
Không thêm GET show, PUT, file/status action riêng, tự cấp case.view hoặc kích hoạt
membership runtime. Existing rehearsal middleware tiếp tục kiểm tra write scope
khi được explicit bind trong RAM; default legacy authority/legal gate không đổi.

## Post B3.3 — Legal finalization presentation capabilities (local)

- `GET /approvals`: each visible request adds `allowed_actions.can_approve`,
  `can_reject` and `legal_approval_pending`. Decisions require the existing
  functional permission, write scope and a non-legal target; generated references
  and legal actions remain blocked. Missing capability must not enable UI actions.
- Creation response `permissions.legal_approval_pending` explains the existing
  fail-closed gate. Collection `capabilities.legal_approval_pending` identifies
  generated legal context; it does not disable an independently permitted manual
  file review. Task `allowed_actions.legal_approval_pending` is optional, emitted
  only for pending generated-linked decisions. Ordinary task responses are unchanged.
- UI displays `法的承認は現在ご利用いただけません。`, preserves read/draft/preview
  and permitted internal review, and handles stale 403/409 without optimistic success.
  These fields are presentation metadata, never authorization proof. Mutation
  routes still recheck current backend authorization; the gate has no ALLOW path.
  No schema, legal policy activation, real account mapping or deployment occurred.

## B3.3 — Default local legal finalization bị chặn theo owner approval

C001 final approve/reject, generic generated-document approve và generated-linked
task approve/reject không còn được cấp chỉ từ case.view/task.review/Level/Admin.
Default source trả403 khi thiếu explicit document.approve_legal; kể cả có explicit
permission vẫn409 `legal_authority_policy_pending`, không suy verified từ tên role.
Generated FK dưới manual_upload và received alias không là ordinary review bypass.
Queue transitions có typed generated references/legal action cũng theo gate; ordinary
generic approvals không finalize tài liệu, legacy execute vẫn410.
Manual review, draft/preview và đọc historical approved snapshots không bị mở rộng
hay reset. `can_approve` legal flags=false; không frontend redesign/API field rename.
Chỉ source local, chưa deploy. Xem SECURITY_B33_C001_APPROVAL_FIX_REPORT.md.

## B3.2 isolated rehearsal — Không mở legal API

Không thêm endpoint hoặc production authority switch. Khi PHPUnit RAM explicit bind
`RehearsalDocumentAuthority`, existing file-review/task-submission review cần exact
internal assignment + explicit permission + B3.1 scope; capability flags cũng bị giới hạn.
Generated legal approval giữ 409; generic approval transitions bị chặn pending typed
workflow policy, không thể dùng queue làm đường tắt. Default responses không đổi.
Verification admission, legal step-up và successful final legal approval chưa được mở.
Xem `security/B3_2_DOCUMENT_AUTHORITY_CONTRACT.md`.

## B3.1 rehearsal-only case access — default API không cutover

Không thêm public membership/grant/delegation endpoints. Chỉ PHPUnit CLI SQLite RAM
có explicit service binding mới áp dụng case membership; schema/header/query không
bật mode. Existing endpoint permissions vẫn bắt buộc, bổ sung valid per-case read,
write và confidential-read scope. Inaccessible/mismatched nested case IDs trả 404;
member read-only ghi bị 403. List/count/filter scoped trước khi trả response.

Case task/legacy linked task, document/history/PDF routes theo parent gate. Approval
references và persisted notifications recheck membership sau revoke; opaque records
chưa chứng minh provenance bị giữ lại trong rehearsal. UI capability booleans phản
ánh write scope nhưng không phải backend authorization proof. External Drive links
đã sao chép không được thu hồi bởi prototype này.

Rehearsal trả 409 policy-pending cho POST case creation, standalone/shared client APIs,
visa workbook và AI chat; generated-document approval/reject cũng pending independent
legal authority. Manual file upload/review/download vẫn dùng workflow cũ khi đủ scope.
Default production/local runtime không binding vẫn giữ contract B2.7 và các RED cũ.
Xem SECURITY_PHASE3_B3_1_REPORT.md trước bất kỳ rollout nào.

## B2.7 local — Permission ceiling và private-directory target boundary

Không đổi endpoint/schema/status. `User.permission_names` và `hasPermission` chỉ
giữ legacy implicit ceiling cố định 32 quyền cũ; quyền catalog mới cần explicit
pivot, không tự phát sinh từ Level 5/legacy role. Canonical Admin có legacy-column
conflict không hưởng ceiling này. Explicit grants/revokes đọc fresh, không cache
quyền qua request. `/organization` giữ response contract và bridge legacy đang
BLOCKED mapping, nhưng kiểm tra `EmployeePolicy::viewPrivateSubject` cho từng row
trước khi serialize phone/date_of_birth/nationality_code. Single-profile private
policy dùng cùng subject boundary. Không dùng actor-wide directory eligibility
làm permission đọc PII của mọi target. Chưa đóng 5 default-mode RED, xem báo cáo B2.7.

## Frontend MFA integration local — 2026-10-21

React xử lý password HTTP202 như pre-auth challenge, không lưu business bearer hoặc
render workspace trước khi `/mfa/login` hoàn tất HTTP200. Manual Authenticator setup,
one-time codes, lost-device enrollment, step-up và POST-only activation UI đã có local.
Xem `frontend/AUTHENTICATION.md` và `../SECURITY_PHASE3_FRONTEND_MFA_REPORT.md`.

Additive response metadata: login200, completed MFA login200 và GET /me có
`authentication: {requires_mfa: boolean}` từ backend verifier. Chỉ là UX hint để chọn
step-up; không permission/proof. HTTP202 không user/token. Auth202 và MFA success
responses có Cache-Control no-store/private. Không đổi URL/status/request fields,
role authorization hoặc business user projection. Frontend mới cần backend contract
đồng bộ; không bật canonical resolver hoặc triển khai production bởi gói này.

Backend giữ step-up proof server-side; frontend không gửi proof token/header. One-use
mutation sử dụng cùng bearer và exact action/scope. Invitation issuance/delivery và
offline total-loss recovery vẫn BLOCKED. SEC-09 và năm default-mode RED chưa được sửa.

## B2.6 local — Manifest/rehearsal, không endpoint cutover

Không thêm API hoặc đổi response contract. V1 reconciliation tool ở
`backend/tests/Support/B26/EntitlementManifest.php` chỉ dùng synthetic PHPUnit RAM.
Canonical rehearsal nay yêu cầu cả explicit employee.view_private và evidence/scope
trong `RehearsalHrApprovals`; default production bridge vẫn nguyên trạng. Không
route/env/client selector, account inventory hoặc apply trên DB thật. Xem
`SECURITY_PHASE3_B2_6_REPORT.md` và `security/B2_6_ENTITLEMENT_MANIFEST.md`.

Làm rõ behavior history hiện hữu: POST case tạo một server-owned `case.created`
audit trong transaction, không tự tạo checklist/document. Explicit V2 initialize
ghi event riêng `document_collection_initialized`. Đây là behavior đã có trong
`frontend/CASE_HISTORY.md`, không phải thay đổi API bởi B2.6. Năm count assertions
legacy còn xung đột contract và được giữ nguyên để chờ sign-off.

## B2.5 — Không có public authority switch

Không route, request/query/header flag hoặc environment variable để chọn canonical
authority. `CanonicalRbacResolver` chỉ explicit bind trong PHPUnit CLI SQLite RAM
với identity fingerprints giả; missing/stale mapping deny. Backend mặc định vẫn giữ
legacy authority hiện hữu, hai legacy-authority và ba legacy-PII acceptance RED còn
nguyên. Không diễn giải canonical rehearsal PASS là production fix. API contracts
và frontend không đổi. Catalog-only seeding có RELEASE IMPACT cho provisioning/deploy,
không tự cấp runtime grants; xem `SECURITY_PHASE3_B2_5_REPORT.md`.

## B2.4 local — Admin MFA contract (2026-10-20)

Backend-only; chưa có React MFA/step-up screens. Không deploy contract này lên
client hiện tại mà chưa triển khai xử lý HTTP 202. Ordinary employee login giữ
response HTTP 200 hiện hữu. Canonical Admin, identity bootstrap đã reserve hoặc
account đã có MFA nhận HTTP 202 từ `POST /api/login` sau password hợp lệ:
`{mfa_required, purpose, challenge, expires_in:300}`, không có business token.

| POST endpoint | Xác thực và kết quả |
| --- | --- |
| `/api/mfa/enrollment/start` | Clean pre-auth request, body `challenge`; trả secret/otpauth URI đúng một lần cho enrollment attempt. Không gửi URI ra dịch vụ QR ngoài. |
| `/api/mfa/enrollment/confirm` | Body `challenge, otp`; xác nhận pending secret, trả 10 recovery codes một lần + reauthentication_required, không token. |
| `/api/mfa/login` | Body `challenge` và đúng một trong `otp`/`recovery_code`; OTP thành công trả user/token. Recovery code chỉ trả recovery_enroll challenge, không business token. |
| `/api/mfa/step-up` | Real MFA PAT + body password/otp/action/scope; proof server-side 5 phút, một lần, gắn user/PAT/action/scope/credential/MFA version. |
| `/api/mfa/recovery-codes/regenerate` | Real MFA PAT + proof mfa.recovery_codes; thu hồi codes cũ và sessions, trả codes mới một lần. |
| `/api/mfa/device/change` | Real MFA PAT + proof mfa.device_change; trả limited enrollment challenge. Thiết bị cũ vẫn active tới khi OTP mới xác minh. |

Ba pre-auth endpoints từ chối bearer/cross-session và query strings. Enrollment và
OTP verification không cấp role. Mỗi MFA endpoint có limiter riêng 5/minute/IP/user;
factor verification còn có account-wide budget 5/minute và mỗi challenge tối đa 5
attempts. Password-change có limiter riêng 5/minute, không chia bucket với API thường.
`PUT /api/password` của account MFA cần proof account.password, thu hồi sessions;
canonical Admin vẫn chịu continuity guard (sole Admin credential change còn bị chặn).

Role scopes: assign={user_id,role_id}; create={name,permissions};
clone/rename={role_id,name}; permissions={role_id,permissions}; delete={role_id}.
Permissions là final set (có thể rỗng), không delta. Các action MFA/password dùng
scope rỗng. bootstrap.finish dùng scope installation/user do server tự dựng.
Proof không phải permission: protected roles/grants và case/PII scope vẫn bị Policy
chặn. Không mở role editor hoặc public bootstrap/recovery HTTP endpoint.

Xem `SECURITY_PHASE3_B2_4_REPORT.md` cho trạng thái test và release blockers.

Preview compatibility (2026-10-08): the document-collection detail response now
includes `workflow_state` and `latest_task_submission` from the same
permission-filtered serializer used by the list. An invisible task still yields
`latest_task_submission: null`; no file paths or extra Drive credentials are
exposed. Preview continues to use the existing version-specific generated-PDF
and received-file download endpoints. Submission-only Drive links remain
external fallbacks because no submission download endpoint has been added.

Base URL mặc định: `http://localhost:8000/api`. Nội dung request/response là JSON, trừ endpoint tải Excel. Các endpoint có biểu tượng khóa yêu cầu header:

```http
Authorization: Bearer <sanctum-token>
Accept: application/json
```

## Xác thực

### Security B2.3 — account activation local (2026-10-20)

`POST /employees` giữ request HR/code allocator và response `employee`/201, nhưng user
mới là pending: password ngẫu nhiên không công bố, `activation_required=true`,
`activated_at=null`, `must_change_password=true`. Không còn shared password hoặc tự gán
Level 2; role/grant bundle mới chưa được duyệt nên account không được gán role tự động.
Không nhận activation/PII/role/password từ payload tạo nhân viên. Existing users không
bị reset/pending/backfill. Create chưa gửi/phát hành link vì kênh bàn giao chưa được duyệt.

`POST /account-activation/complete` là ngoại lệ public hẹp, throttle 5/minute, nhận token
hex64 trong POST body + password/confirmation (11+ chars, uppercase, symbol; max128).
Không chấp nhận secret từ query string, không GET consume, không nhận user_id/identity
để đổi target. Token phải đúng hash/purpose/user/identity/expiry/unused/unrevoked và
active pending account có active Employee không bị xóa. Thành công200 không token/
auto-login; đặt password, clear pending/password-change requirement, revoke stale
sessions/unused invitations và required audit trong transaction. Invalid/unusable422
generic, không cập nhật credentials/state hoặc history; audit persistence failure rollback.
Protected Admin/Developer/verified-lawyer/Level5 hoặc legacy-admin activation hiện deny,
chờ protocol được duyệt, không bypass guard.

Service nội bộ `AccountActivationService::issue/revoke` yêu cầu quyền explicit
`employee.activation.manage` và tài khoản đích đủ điều kiện. Tạo nhân viên và phát hành mã là hai thao tác riêng.

ADMIN có thể phát hành mã tại tab アカウント管理 của chi tiết nhân viên. `GET /api/organization`
trả `can_issue_activation_invite` cho từng dòng. `POST /api/employees/{employee}/activation-invite`
yêu cầu xác minh MFA `employee.issue_activation_invite` gắn với `user_id` và `employee_id`.
Phản hồi 201 có `activation_code` và `expires_at`, với `Cache-Control: no-store, private`.
Mã được hiển thị trong phiên phát hành để Admin bàn giao trực tiếp. Mỗi mã dùng một lần trong 24 giờ.
Phát hành lại thu hồi mã cũ. Backend lưu hash và nhật ký thao tác trong cùng transaction.

**PII gate:** B2.2 bridge dựa trên employee.update rộng hơn quyết định owner. Với new
identities, marker nội bộ `pii_requires_explicit=true` giữ qua activation/role changes:
/organization chỉ trả private fields khi EmployeePolicy cho explicit private-read.
Không dùng tuổi account, Level/title hoặc không có Admin để chứng minh HR approval.
Legacy rows chưa đối soát vẫn giữ bridge để tránh âm thầm thu hồi quyền hợp pháp:
newly granted employee.update/custom role vẫn có thể mở PII cho legacy identities.
**Legacy mapping BLOCKED / ba security tests RED**, không phải đã hoàn tất SEC-02/Admin A.
Xem `SECURITY_PHASE3_B2_3_REPORT.md` trước mọi release. Summary Employee whitelist giữ nguyên.

### Security Phase 3 B1 — giới hạn hồ sơ và review (2026-10-19)

- Permission phải có tên hợp lệ, khớp chính xác catalog DB; unknown/wildcard/typo
  bị từ chối kể cả legacy admin/Level 5. Không đổi grant/pivot hoặc cutover legacy
  admin trong B1; quyền ngầm đối với permission hợp lệ vẫn là rủi ro còn mở.
- Task submission approve/reject yêu cầu đồng thời `case.view`, `task.review`,
  parent case còn tồn tại và đúng case/task/document/submission. Workflow service
  tự kiểm tra, không chỉ route middleware. Generated approval/C-001 reject cũng
  yêu cầu quyền xem case; không thay reviewer population hoặc workflow pháp lý.
- Response approve/reject là `{task: CaseTask | null}`: người được review file nhưng
  không được xem private task nhận `task: null`. Đây vẫn là thao tác thành công;
  frontend refresh workspace/document state, không dựng lại private task từ cache.
- `GET /approvals` không trả C-001 hoặc metadata của case mà người gọi không có
  quyền xem, kể cả case đã soft-delete. Counts do frontend tính từ response đã lọc.
  General approval payload có `case_id`, `case_file_id`, `case_document_id` hoặc
  `case_task_id` (kể cả lồng nhau) phải thỏa quyền resource; task reference giữ
  TaskVisibility. Lọc trước giới hạn 100 kết quả và kiểm tra lại trước approve/reject,
  kể cả response conflict của request đã xử lý. General approvals không gắn case
  giữ quyền `approval.view`/`approval.approve` hiện hữu; legacy execute vẫn 410.
- Notifications mới được lọc theo quyền case/context và không đưa private task
  title/IDs cho reviewer thiếu quyền xem task. Không xóa notification lịch sử.

`case.view` hiện vẫn là scope rộng theo RBAC; B1 **chưa có membership/confidential-case
ACL**. Không suy hạn chế case từ assignee/title/Level. Payload approval tự do không có
resource reference chưa thể tự phân loại nội dung nhạy cảm; không coi B1 đã giải quyết
policy cho mọi payload tùy ý. Xem `SECURITY_PHASE3_B1_REPORT.md` tại repository root.

### Giới hạn dữ liệu nhân viên (Security Phase 1)

Employee tự serialize (kể cả quan hệ `assigned_employee`, `created_by_employee`,
`confirmed_by_employee`, `registered_by_employee`, login và `/me`) chỉ trả whitelist
thông tin nghiệp vụ: `id`, `employee_code`, `full_name`, `full_name_kana`, `gender`,
`hire_date`, `office_id`, `department_id`, `position_title`, `employment_type`,
`work_email`, `avatar_path`, `avatar_updated_at`, `status`, `created_at`, `updated_at`
khi các thuộc tính đó được query. Quan hệ đã load vẫn giữ cấu trúc hiện tại.
Không tự serialize `phone`, `date_of_birth`, `nationality_code`, `termination_date`,
avatar binary/token hay thuộc tính mới chưa được cho phép. Dữ liệu trong DB không bị xóa.
`GET /organization` giữ projection riêng. Từ Security B2.2, canonical Admin (pivot
`admin`) cần `employee.view_private` được cấp explicit để đọc phone/DOB/nationality;
`employee.update` và legacy override không cấp quyền này cho Admin mới. Người không
có pivot Admin vẫn giữ projection `employee.update` cũ theo quyết định compatibility
của chủ dự án, hoặc có explicit private-read grant. Chưa chuyển mapping HR reader thật.

### Security Phase 3 B2.2 — administration preparation (2026-10-20)

- EmployeePolicy/RolePolicy đã register thật; không Gate::before bypass. Scope HR hiện
  vẫn là scope organization hiện hữu, chưa có office/case membership mới.
- Existing legacy role editor giữ quyền hợp lệ và Developer explicit; không cấp role
  `admin`/`verified_lawyer` hoặc protected capability mới qua custom-role alias. Canonical
  Admin đi qua RolePolicy + strong-auth contract; provider hiện **deny tất cả** vì chưa
  có MFA/step-up thật. Client `mfa_verified`/`step_up` và bearer không phải proof.
- `POST /employees`, legacy role assignment và employee deletion ghi required audit
  cùng transaction. Audit persistence lỗi thì không thành công, rollback mutation/
  pivots/notification; không đổi logger login/chấm công thành fail-closed.
- Nếu guard table mới chưa migrate và chưa có canonical role, legacy HR vẫn hoạt động
  với required audit, dùng existing catalog row làm lock anchor; không tự tạo schema.
  Canonical administration tuyệt đối không dùng fallback này.
- Canonical admin lifecycle/pivot loss bị guard chặn với validation `errors.admin`/422.
  CLI password command và manager reset không được reset canonical Admin bằng flow cũ.
  Không tạo bootstrap/activation/recovery endpoint hoặc tài khoản mới thật trong B2.2.
- Role create/clone/rename/permissions/delete service mới chưa có public routes và
  vẫn fail-closed khi thiếu MFA. Canonical account không thể tự cấp lawyer/PII/developer.
  Legacy authority resolver/seeder chưa cutover; P3-03/SEC-03 vẫn OPEN.

### Án lệ theo hồ sơ (Security Phase 1)

- `GET /case-files/{caseFile}/precedents`: Sanctum + `case.view`.
- `POST /case-files/{caseFile}/precedents`: Sanctum + **cả** `case.view` và `case.update`.
- POST chỉ nhận nội dung (`title`, `citation`, `summary`, `relevance`, `source_url`).
  Creator luôn lấy từ tài khoản xác thực; `created_by_employee_id`, `created_by_ai_name`
  và `case_file_id` gửi từ client bị bỏ qua. Parent lấy từ route binding hồ sơ còn tồn tại.
- Tạo án lệ và activity `precedent.created` nằm cùng transaction. Activity lưu actor
  user ID thật kể cả tài khoản hợp lệ không có Employee. Không sửa tác giả lịch sử.
- Giữ nguyên phạm vi hồ sơ theo RBAC hiện tại: không tự thêm giới hạn assignee/office.
  Chưa có endpoint sửa/xóa án lệ; không thêm endpoint mới trong phase này.

| Method & path | Khóa | Nội dung request | Kết quả |
| --- | --- | --- | --- |
| `POST /login` | Không | `email` (email), `password`, `remember` (boolean, tùy chọn) | Trả `user` và token mới. Rate limit 5 request/phút. |
| `GET /me` | Có | — | Trả user hiện tại cùng `employee.office` và `employee.department`. |
| `POST /presence/heartbeat` | Có | — | Heartbeat nhẹ của tab đã đăng nhập. Sanctum cập nhật `personal_access_tokens.last_used_at`; frontend gửi mỗi 30 giây và khi tab trở lại trạng thái visible. |
| `PUT /password` | Có | `current_password`, `password`, `password_confirmation` | Đổi mật khẩu, bỏ cờ bắt buộc đổi và thu hồi toàn bộ token. Rate limit 5 request/phút. |
| `POST /logout` | Có | — | Xóa token hiện tại và trả thông báo. |

Token không ghi nhớ hết hạn sau 12 giờ; token có `remember: true` hết hạn sau 30 ngày. Frontend lưu token vào `sessionStorage` hoặc `localStorage` tương ứng.

Security Phase 2: mọi route API có `auth:sanctum` còn yêu cầu `account.active`,
chạy ngay sau auth và trước route binding/permission. Trạng thái được đọc lại từ DB:
user inactive hoặc employee đã liên kết bị soft-delete/khác `active` nhận JSON 401,
kể cả `/me`, heartbeat, logout và đổi mật khẩu vốn miễn `password.changed`.
Đổi trạng thái bằng Eloquent sẽ thu hồi mọi token và database session ngay; thay đổi
qua raw query/import được chặn và thu hồi khi request tiếp theo đi qua guard.
Re-enable/restore không phục hồi token cũ. Không đổi mật khẩu hay HR status tự động.
Tài khoản active không gắn Employee từ trước vẫn giữ phạm vi API/RBAC hiện có;
login vẫn yêu cầu employee active như trước. Bảo vệ onboarding SEC-03 đang chờ
phê duyệt quy trình kích hoạt, chưa được triển khai; xem `SECURITY_REMEDIATION_PHASE2.md`.

## Application release API

Tất cả endpoint dưới đây cần Sanctum và middleware bắt đổi mật khẩu hiện hữu.

| Method | Endpoint | Quyền | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/system/release/current` | User đã xác thực | Bản `released` mới nhất; chỉ trả metadata an toàn, release notes, môi trường và ngày build. |
| `GET` | `/developer/releases?page=1&per_page=15` | `developer.view` | Lịch sử phân trang, mới nhất trước; thêm actor/build metadata dành cho Developer Console. |
| `POST` | `/developer/releases` | `developer.release.manage` | Tạo release metadata mới trong transaction và ghi audit. |

Payload POST chỉ nhận `release_type` (`patch|minor|major`), `title` và `release_notes`. `release_notes` có bốn mảng tùy chọn `ui`, `new_features`, `improvements`, `bug_fixes` và phải có ít nhất một item. Client không gửi/không điều khiển version; server khóa release hiện tại rồi tự tính version tiếp theo. Xung đột unique trả `409`, validation trả `422`, thiếu quyền trả `403`. Codename/môi trường kế thừa release hiện tại. Hành động này không deploy source code.

### Ảnh đại diện nhân viên

`POST /me/avatar` yêu cầu Sanctum và chỉ thay ảnh của **employee đang đăng nhập**. Gửi `multipart/form-data` với field `avatar`: JPG/PNG/WebP, tối đa 2 MB, tối đa 2048 × 2048. Frontend hiện crop ảnh thành 512 × 512 trước khi gửi. Response là `{message, user}` với `user.employee.avatar_path` mới. Ảnh mới được lưu trong database để không phụ thuộc filesystem tạm của Railway; `avatar_path` là URL có version dạng `/api/employee-avatars/{random-token}?v=...`. `GET /employee-avatars/{random-token}` là endpoint ảnh public dùng token ngẫu nhiên 64 ký tự, chỉ trả bytes ảnh với cache immutable và không trả metadata hồ sơ; token và dữ liệu base64 đều bị ẩn khi serialize model. Ảnh mặc định `/images/boy.png`, `/images/girl.png` và ảnh storage legacy vẫn tương thích. Tài khoản chưa có employee profile nhận 403.

Tài khoản có `must_change_password=true` chỉ được gọi `/me`, `/password` và `/logout`. Mọi API nghiệp vụ khác trả `403` với `code: password_change_required`. Mật khẩu mới phải có ít nhất 11 ký tự, gồm tối thiểu một chữ hoa và một ký hiệu. Sau khi đổi thành công, người dùng phải đăng nhập lại vì tất cả token cũ đã bị thu hồi.

## Hồ sơ khách hàng và案件

Popup tạo案件 dùng progressive profiling và chỉ gửi **một** `POST /case-files`. Với khách hàng đã có, payload dùng `client_id`; với khách hàng mới, payload dùng object `client`. Trường `employments` là mảng tùy chọn nên quick intake vẫn hợp lệ khi không nhập勤務先. Khi có dữ liệu, backend tạo Client, CaseFile và toàn bộ勤務先 trong cùng transaction; validation lỗi rollback cả ba. Frontend tự ghép `title` từ tên khách hàng + loại案件 trong giới hạn 255 ký tự và vẫn giữ bước xác nhận cuối trước khi gửi. Xem [CASE_MANAGEMENT_UI.md](frontend/CASE_MANAGEMENT_UI.md).

Khách hàng (`clients`) lưu dữ liệu liên hệ: `phone`, `email`, `address`, `nationality`, cùng `name`, `name_kana`, `birth_date` (nullable, `YYYY-MM-DD`) và `client_type` (`individual`/`corporate`; UI hiển thị 個人/組織). Khi tạo mới `case-files`, payload `client` có thể bao gồm các trường này; email hợp lệ, điện thoại tối đa 30 ký tự, địa chỉ tối đa 255 ký tự. `GET /case-files/{id}` trả thông tin khách hàng, bên liên quan và lịch sử hiện có để hiển thị trong hồ sơ; `PUT /clients/{client}` cập nhật hồ sơ khi người gọi có `case.update`.

Mỗi client có nhiều勤務先 (`client_employments`). Item gồm `company_name` (bắt buộc), `company_address` (bắt buộc), `company_phone`, `employment_status` (`employed`, `leave`, `former`, `unknown`), `start_date`, `end_date`, `is_current` và `notes`. Bản ghi hiện tại luôn có `end_date=null`; bản ghi quá khứ luôn có `is_current=false`. Các route lồng sau kiểm tra employment thuộc đúng client:

| Method & path | Quyền | Hành vi |
| --- | --- | --- |
| `GET /clients/{client}/employments` | `case.view` | Danh sách勤務先, ưu tiên nơi đang làm rồi ngày bắt đầu mới nhất. |
| `POST /clients/{client}/employments` | `case.update` | Thêm勤務先 sau khi案件 đã được tạo. |
| `PATCH /clients/{client}/employments/{employment}` | `case.update` | Cập nhật toàn bộ dữ liệu của một勤務先 thuộc client. |
| `DELETE /clients/{client}/employments/{employment}` | `case.update` | Xóa một勤務先 thuộc client; không xóa client hoặc案件. |

Mỗi hồ sơ có thể có tab tự do ngoài ba tab mặc định. `POST /case-files/{caseFile}/custom-sections` tạo tab với `title` (bắt buộc, tối đa 80 ký tự) và `content` (tùy chọn). `PATCH` hoặc `DELETE /case-files/{caseFile}/custom-sections/{customSection}` cập nhật hoặc xóa tab; các thao tác này yêu cầu quyền `case.update`.

`GET /case-files` trả tiến độ tài liệu cho danh sách: `documents_count` chỉ đếm `case_documents` có `necessity_status=required`. `confirmed_documents_count` chỉ đếm các tài liệu cần thiết có `review_status=reviewed` và `fulfillment_status` là `satisfied` hoặc `satisfied_by_alternative`. Vì vậy hồ sơ mới hoặc chỉ có tài liệu `undetermined`/`not_required` hiển thị `0 / 0`; việc chỉ nhận file chưa tự được coi là hoàn thành.

### Workspace hồ sơ và checklist

`POST /case-files` giữ nguyên request/response shape và quyền, nhưng CaseFile mới bắt đầu với **0 `case_documents`** (`documents_count = 0`, `confirmed_documents_count = 0`), kể cả khi case type có template legacy đang hiệu lực. Không gọi legacy template engine hoặc V2 generator và không ghi activity initialize trong lúc tạo案件. Hồ sơ/tài liệu đã tồn tại không bị thay đổi.

Vòng đời V2: tạo案件 → GET `document-collection/initialization-preview` → người dùng xác nhận → POST `document-collection/initialize` → `CaseDocumentChecklistGenerator::generateForCase`. Preview chỉ đọc; initialize tạo candidate còn thiếu và ghi activity khi thực sự tạo item; chạy lại không tạo trùng. Template legacy còn giữ dưới dạng deprecated/compatibility-only, chỉ qua API tường minh bên dưới. Xem [PHASE_1D_CHECKLIST_GENERATOR.md](PHASE_1D_CHECKLIST_GENERATOR.md) về transaction, inheritance và snapshot.

| Method & path | Quyền | Hành vi |
| --- | --- | --- |
| `GET /case-files/{id}/workspace` | `case.view` | Trả hồ sơ, checklist, bên liên quan, deadline, task, timeline và summary tiến độ. |
| `PATCH /case-files/{id}/incident` | `case.update` | Cập nhật riêng 5 trường nullable `incident_summary`, `occurred_at`, `injury_details`, `incident_location`, `current_status_memo`; ghi lịch sử workspace trong cùng transaction. |
| `POST /case-files/{id}/apply-document-template` | `document.create` | Compatibility-only: áp dụng template legacy tường minh; chạy lại không tạo trùng checklist. Không tự chạy khi tạo案件. |
| `POST/PATCH/DELETE /case-files/{id}/parties/...` | `case.update` | Quản lý gia đình, công ty, đối phương, bảo hiểm, bệnh viện và bên liên quan khác. |
| `POST/PATCH/DELETE /case-files/{id}/deadlines/...` | `case.update` | Quản lý hạn lưu trú, nộp hồ sơ, bổ sung, thời hiệu và hạn nội bộ. |
| `GET /case-files/{id}/case-tasks` | `case.view` | Danh sách task hồ sơ, ưu tiên task đang hoạt động rồi deadline gần nhất. |
| `GET /case-files/{id}/case-tasks/{task}` | `case.view` + visibility | Task được phép xem; task của người khác trả 403, task sai case trả 404. |
| `GET /case-files/{id}/case-tasks/options` | `task.manage` | Chỉ tài liệu `necessity_status=required`, cờ `has_existing_task` tính từ mọi task record cùng case/document (kể cả final/soft-delete), task metadata được phép xem và nhân viên active. |
| `POST /case-files/{id}/case-tasks/batch` | `task.manage` | Tạo nguyên tử một task `unaccepted` cho mỗi tài liệu đã chọn; task record đã tồn tại trả 409 `case_document_task_exists`, rollback toàn bộ batch. |
| `POST /case-files/{id}/case-tasks/{task}/accept` | `task.update` + assignee | `unaccepted → in_progress`, ghi `accepted_at`. |
| `POST /case-files/{id}/case-tasks/{task}/submissions` | `task.update` + assignee | Upload file lên Google Drive, tạo version bất biến và chuyển task sang `pending_review`. |
| `POST /case-files/{id}/case-tasks/{task}/submissions/{submission}/approve` | `task.review` | Duyệt đúng version pending mới nhất và chuyển task sang `completed`. |
| `POST /case-files/{id}/case-tasks/{task}/submissions/{submission}/reject` | `task.review` | Bắt buộc `reason`, từ chối đúng version pending mới nhất và chuyển task sang `changes_requested`. |
| `PATCH /case-files/{id}/case-tasks/{task}` | `task.manage` | Chỉ đổi assignee/deadline/priority/description; field `status` bị từ chối. |
| `DELETE /case-files/{id}/case-tasks/{task}` | `task.manage` | Hành động nghiệp vụ cancel, không xóa lịch sử. |
| `POST /case-files/{id}/activities` | `case.update` | Legacy communication-only writer; activity_type phải là communication, metadata do client gửi bị từ chối. Ghi audit tự động. |
| `GET /case-files/{id}/history` | `case.view` | Timeline chuẩn hóa + pagination: kind system/communication, type, actor_id, from/to (Y-m-d), search, page, per_page (1–50, mặc định 15). Metadata current_page/per_page/last_page/total/from/to; counts all/system/communication theo bộ lọc được phép (không giới hạn trang, độc lập tab kind). Sort occurred_at DESC, id DESC, source DESC. Trang vượt phạm vi được đưa về trang cuối, hoặc 1 nếu rỗng. |
| `GET /case-files/{id}/history/options` | `case.view` | Client/party/employee references và capabilities can_view_history/can_add_communication/can_edit_communication/can_create_task. |
| `POST /case-files/{id}/communications` | `case.view` + `case.update` | Tạo liên lạc có cấu trúc và audit trong cùng transaction; trả entry. |
| `GET/PATCH /case-files/{id}/communications/{communication}` | view / view+update | Chỉ record liên lạc cấu trúc đúng case; audit/legacy record không có edit endpoint. PATCH là full form thay thế, creator/link task không writable. |
| `POST /case-files/{id}/history/uploads` | `case.view` + `case.update` | Chuẩn bị một tệp với `name`, `size` (byte) và `communication_id` khi sửa. Trả `upload_id`. |
| `POST/DELETE /case-files/{id}/history/uploads/{upload}` | `case.view` + `case.update` | POST multipart với `offset` (byte) và `chunk` tối đa 4 MiB, trả `next_offset`. DELETE hủy tệp tạm. ID chỉ dùng được bởi người tạo, trong đúng hồ sơ. |
| `GET /case-files/{id}/communications/{communication}/attachments/{attachment}` | `case.view` + quyền hồ sơ | Tải tệp theo UUID của bản ghi, trả dữ liệu dạng attachment qua THEMIS. Không trả ID/link Google Drive. |
| `POST /case-files/{id}/communications/{communication}/task` | view+update+task.manage | Explicit next-action task: title, active assigned_employee_id, optional due_at; 409 khi đã có linked task; trả task hoặc null theo task visibility. |

Communication fields: `communication_type`, nullable `direction`, `started_at`,
nullable `ended_at`, required `subject`/`summary`/`counterparties`, present
`participants`, optional `details`/`outcome`/`next_action`/`next_action_due_at`.
People are `{type: client|party|employee|external, id?, name?}`; counterparties
exclude employee. References must belong to current case (client/party), employees
must be active; names are resolved server-side. External fallback requires name
and no ID. Duration/actor/audit metadata cannot be supplied. History search is
escaped LIKE over title/content only. Existing private-task audit filtering runs
before history pagination. Full model/UI conventions: [CASE_HISTORY.md](frontend/CASE_HISTORY.md).

Tạo và sửa liên lạc bằng JSON có thể kèm `staged_attachment_ids`. Upload tạm phải đủ dung lượng đã khai báo và khớp đúng người dùng, hồ sơ và bản ghi đang sửa. Tệp tạm nằm trên disk `local` riêng tư, có hạn 2 giờ và được dọn sau xử lý. Nếu chạy nhiều instance, các request upload và lưu cần dùng cùng vùng lưu tạm và cơ chế khóa dùng chung. Backend kiểm tra nội dung tệp trước khi gửi Google Drive.

Giới hạn mỗi lần lưu là 5 tệp và tổng 300 MiB, tối đa 10 tệp trên một bản ghi. PDF và JPG/PNG/WebP tối đa 20 MiB mỗi tệp, MP3/WAV/M4A/AAC/OGG/Opus 100 MiB, MP4/MOV/WebM 250 MiB. Client cũ vẫn có thể gửi `multipart/form-data` bằng POST với `communication_data` và `attachments[]` (thêm `_method=PATCH` khi sửa), theo giới hạn cũ 20 MiB mỗi tệp và 32 MiB tổng. `history/options` trả `can_upload_attachments`. `entry.attachments` chỉ trả UUID, tên, MIME và kích thước. Tệp đã lưu được giữ nguyên khi sửa nội dung.

`case_parties` là nguồn dữ liệu 関係先 theo từng hồ sơ. API parties hiện có nhận thêm `entity_type`, `relation_type`, `relation_status`, `contact_person`, `reference_number`, `start_date`, `end_date`, `is_current`, `metadata` và `sort_order`; các cột liên hệ/tên/ghi chú cũ vẫn giữ. `GET /case-files/{id}/workspace` nhúng danh sách này nên không cần một GET related-entities song song. UI 新規案件 hiện không nhập勤務先; trường `employments` cũ ở API vẫn được hỗ trợ để không phá client hiện có.

Task workflow dùng **mục checklist bắt buộc** làm nguồn chuẩn. Trạng thái là `unaccepted`, `in_progress`, `pending_review`, `changes_requested`, `completed`, `cancelled`; overdue là giá trị dẫn xuất từ deadline và không phải status. Luồng tạo task tài liệu bình thường không được tạo lại nếu đã có task record cho cặp case/document, kể cả `completed`, `cancelled` hoặc soft-delete. Khóa case/document và kiểm tra task hiện tại nằm trong cùng transaction; không thêm lifetime unique constraint hay UI follow-up. Mỗi submission manual/C-001 dùng chung `case_task_submissions`, có version tăng dần và review status riêng `pending_review|approved|rejected`; bản bị từ chối không bị ghi đè. Drive phải trả thành công trước khi tạo submission/đổi task; lỗi DB sau upload manual gọi cleanup file Drive. Assignment/submission/review ghi case activity và dùng notification hiện có.

Tên file mới (2026-11-28): submission upload dùng `{reference_number}_DOC-{document_id}_v{version}_{tên gốc an toàn}`, ví dụ `KK-001_DOC-1162_v2_Invoice.pdf`. C-001 XLSX/PDF và PDF chung cũng lấy mã từ `CaseFile::filenameReference()`. Mã trống/không dùng được mới fallback `CASE-{id}`; ký tự đường dẫn/control được loại khỏi phần mã. Tên provider xác nhận được lưu vào submission/artifact và trả cho giao diện như trước. Không đổi file/metadata/version đã lưu, ID/link Drive, thư mục hoặc khóa retry dựa trên ID nội bộ. Không migration/backfill.

Task privacy: Level 1–3 chỉ nhận task gắn với `users.employee_id`; `task.assign`
không cấp quyền xem task của người khác. `task.view_all` thuộc Level 4/5 theo RBAC.
Case/view/update middleware và ownership case vẫn áp dụng; view-all không bỏ qua
case gate. Không có ACL office riêng cho CaseFile trong kiến trúc hiện tại.

GET case-tasks lọc visibility **trước** `status`, `assignee_id`, `search`, `overdue=1`,
sort và pagination. Không truyền `page`/`per_page` giữ response `{tasks}` cũ;
khi có pagination, `{tasks,pagination}` có total/last_page/from/to chỉ tính task
được phép xem. Workspace `case_tasks`, `summary.open_tasks` và task trong options
cũng chỉ gồm task visible. PATCH/DELETE task không visible trả 403 trước mutation.
Options trả tất cả trạng thái/record lịch sử **visible** trong `case_tasks`, mới nhất
trước; `has_existing_task` độc lập với task visibility để task private không trở
thành ứng viên tạo trùng. Cờ chỉ công bố tồn tại, không lộ tên/mô tả/assignee của
task private. Conflict luôn dùng thông báo chung, không chứa task ID/title.

Level 1–3 không có `task.manage`/`task.review`/`task.assign`: họ chỉ accept và submit task của chính mình. Level 4/5 có `task.manage` và `task.review` để assign, đổi assignee/deadline, cancel, approve và reject. Mọi response task có `status_label`, `is_overdue`, `latest_submission` và `allowed_actions` do backend tính; frontend không tự suy quyền.

Collection list/detail trả tiến độ tài liệu cho mọi user có `case.view`: trạng thái,
assignee/deadline, file/version và thời gian cập nhật. Filter/sort không còn che các
metadata này theo task assignment. Chỉ metadata tiến độ được công bố; title/description
của task private, raw workspace task records và task events khác vẫn bị lọc. File
upload/review audit có cờ `document_file_event` được hiển thị theo quyền case.
PATCH/upload/review vẫn kiểm tra capability và RBAC riêng ở backend. Organization
và attendance-active giữ thông tin presence/attendance, che current-task của
người khác nếu thiếu `task.view_all`. UI task không được thiết kế lại.

Với案件交通事故, `relation_type=opponent_company` biểu diễn 「相手方企業（加害者側会社）」. Các trường riêng dùng `metadata.driver_name`, `metadata.vehicle_info`, `metadata.vehicle_number`, `metadata.accident_relationship`; người liên hệ tiếp tục dùng cột chung `contact_person`. Bảo hiểm phân phía bằng `metadata.insurance_side`: `own`, `opponent` hoặc `other`.

Tài liệu hỗ trợ `requirement_level`: `required`, `conditional`, `optional`; và trạng thái nghiệp vụ: `not_requested`, `requested`, `waiting`, `received`, `reviewing`, `deficient`, `resubmission_requested`, `confirmed`, `submitted`, `not_required`. Tài liệu thêm thủ công không phụ thuộc template. Xóa tài liệu dùng soft delete để phục hồi/audit về sau.

### V2 資料収集 — Phase 1E-A

Frontend consumer từ Phase 1E-C: tab 資料収集 trong CaseWorkspace gọi các endpoint 1E-A/1E-B hiện có, không thay contract. Xem [production integration](frontend/DOCUMENT_COLLECTION_INTEGRATION.md); các ghi chú “chưa nối frontend” bên dưới mô tả thời điểm triển khai backend tương ứng.

API này độc lập với các route `documents` legacy và **không khởi tạo checklist**. Không gọi generator khi GET/PATCH, tạo CaseFile hoặc đăng ký tệp. Không gửi yêu cầu bên ngoài, OCR hoặc quyết định pháp lý bằng AI.

| Method & path | Quyền | Response |
| --- | --- | --- |
| `GET /case-files/{caseFile}/document-collection` | `case.view` | `{ documents: [...], pagination: {...}, summary: {...} }` |
| `GET /case-files/{caseFile}/document-collection/{caseDocument}` | `case.view` | `{ document: {...} }` chi tiết |
| `PATCH /case-files/{caseFile}/document-collection/{caseDocument}` | `case.update` | `{ document: {...} }` chi tiết sau cập nhật |
| `POST /case-files/{caseFile}/document-collection/{caseDocument}/received-documents` | `case.view` + backend `can_upload` | Đăng ký file/link phiên bản mới, chuyển sang xác nhận chờ; trả detail HTTP 201 |
| `POST /case-files/{caseFile}/document-collection/{caseDocument}/file-review` | **cả** `case.view` và `task.review` | Xác nhận hoặc trả lại đúng latest collected file; trả detail HTTP 200 |
| `GET /case-files/{caseFile}/document-collection/{caseDocument}/received-documents/{receivedDocument}/download` | `case.view` | Tải tệp upload riêng tư khi tệp, mục và hồ sơ cùng thuộc một CaseFile; link ngoài vẫn mở ở URL gốc |

List/detail trả thêm `active_task`, `workflow_state` dẫn xuất và `latest_task_submission`, cùng `generated_versions`. 必要資料 hiển thị 選定済み khi required nhưng chưa có task, rồi 未受領/対応中/確認待ち/差戻し/完了 từ cùng task/version data. Không sao chép trạng thái sang cột presentation riêng. URL artifact chỉ được trả khi là HTTP/HTTPS hợp lệ.

Status synchronization audit (2026-10-09): `workflow_state.code` remains the canonical high-level document response, not a new database column. `case_tasks.status` records handling progress; latest manual `case_task_submissions.review_status` / linked `received_documents.review_status` records per-version review. Accept changes unaccepted → in_progress; upload/resubmission changes task → pending_review and document collection/review → received/reviewing in the existing transaction. A new manual file also resets fulfillment → undetermined so an older insufficient/satisfied assessment is not reused. Confirm changes file → approved, task → completed, document → reviewed/satisfied; return changes file → rejected, task → changes_requested, document → returned/insufficient. Prior versions are unchanged. Required-without-task remains selected; creating its task introduces unaccepted. Generated instance draft/review/approved and C-001 PDF/Drive flows remain separate and unchanged.

Giữ nguyên Sanctum, middleware bắt đổi mật khẩu, rate limit và RBAC workspace. Role chính thức level 1/2 đọc; level 3 trở lên có `case.update`. **Không thêm ACL hồ sơ riêng**: hiện CaseWorkspace cấp quyền theo RBAC dùng chung, không giới hạn người được phân công từng hồ sơ. PATCH người phụ trách mục thu thập không thay người phụ trách CaseFile (route assign CaseFile vẫn giữ quy tắc level 4/5). Detail/PATCH kiểm tra item thuộc đúng case trước validation hoặc trả dữ liệu; sai case, case/item đã soft-delete hoặc không tồn tại trả 404. Không thay đổi permission seeder hay middleware.

#### Query parameters

Các filter kết hợp AND; chỉ áp dụng cho các CaseDocument chưa soft-delete của hồ sơ trong URL. Không group theo document_type: hai mục D-003 theo bệnh viện/đối tượng/kỳ khác nhau vẫn là hai hàng theo `CaseDocument.id`.

| Parameter | Hành vi |
| --- | --- |
| `search` | Tối đa 255 ký tự, tìm substring code/tên Nhật của document type và title của item thủ công; LOWER, escape `%`/`_` để tìm literal |
| `purpose` | Mã purpose, ví dụ `W3`; lọc qua EXISTS của pivot, không nhân đôi hàng nhiều purpose |
| `source` | So khớp toàn bộ `case_documents.collection_source`, tối đa 255; không lấy `standard_source` từ master |
| `assignee_id` | ID integer dương của nhân viên được phân công; ID không khớp trả danh sách rỗng |
| `necessity_status` | undetermined / required / not_required |
| `collection_status` | not_started / preparing / requested / partially_received / received / difficult / closed |
| `collection_result` | Mã ngoại lệ bên dưới; query rỗng được Laravel chuẩn hóa null để tìm item chưa có kết quả |
| `fulfillment_status` | undetermined / insufficient / satisfied / satisfied_by_alternative |
| `review_status` | unreviewed / reviewing / reviewed / returned |
| `overdue` | true/false/1/0; quá hạn = response_deadline < now() theo timezone ứng dụng và collection_status không là received/closed |
| `preservation_priority` | true/false/1/0; cờ bảo toàn độc lập với độ ưu tiên công việc |
| `priority` | low / normal / high / critical, lọc collection_priority |
| `deadline_from`, `deadline_to` | YYYY-MM-DD; giới hạn ngày response_deadline bao gồm cả hai đầu, hỗ trợ một đầu; to không nhỏ hơn from |
| `sort` | document_code / document_name / deadline / assignee / priority / updated_at |
| `direction` | asc (mặc định khi có sort) / desc |
| `page`, `per_page` | page >= 1; per_page 1–100, mặc định 25 |

Sort priority theo low → normal → high → critical; assignee theo full_name. Giá trị null luôn cuối trong sort tường minh; hòa giá trị thì ID tăng dần. Không có sort thì `sort_order ASC, id ASC`. Không suy mức quan trọng pháp lý từ tên/mã tài liệu. `overdue=false` là phần bù, bao gồm deadline null/đúng hiện tại/tương lai và item received/closed. `not_required` không tự loại khỏi overdue, vì cần thiết và tiến độ là hai chiều độc lập. Query sai enum/kiểu/date/sort/page trả Laravel 422 `{message, errors}`.

#### List response

Mỗi phần tử `documents` có:

- `id`, `title`, `document_type: {id, code, name_ja} | null`, `purposes: [{id, code, name_ja}]`.
- `target_person`, `collection_source`, `collection_method`, `target_period_from/to`, `target_scope`.
- `necessity_status`, `collection_status`, `collection_result`, `fulfillment_status`, `review_status`.
- `assigned_employee: {id, display_name} | null`, `requested_at`, `response_deadline`.
- `collection_priority`, `preservation_priority` (boolean), `preservation_reason`.
- `applicability_condition_snapshot`, `is_template_generated` (boolean), `received_document_count`, `created_at`, `updated_at`.

Ngày thuần trả YYYY-MM-DD; datetime trả ISO-8601 UTC, nullable giữ null. `display_name` là Employee.full_name; không trả email, điện thoại, role hay thông tin cá nhân khác của nhân viên. Resource whitelist không serialize toàn bộ model/master relations.

`pagination`: `{current_page, per_page, last_page, total, from, to}`; total là số item sau lọc, from/to null khi trang rỗng. `summary` luôn tính **toàn hồ sơ**, không bị filter hoặc page làm thay đổi:

```json
{
  "total": 55,
  "necessity": {"undetermined": 55, "required": 0, "not_required": 0},
  "overdue": 0,
  "preservation_priority": 1,
  "collection_result_count": 0,
  "filtered_count": 12
}
```

Đây là ví dụ response, không phải dữ liệu vận hành được seed. `collection_result_count` đếm item có result không null; `preservation_priority` đếm cờ true, không phải item priority high.

#### Detail / PATCH response

`document` trả:

- `id`, `title`, `document_type` (thêm description), `purposes`, `is_template_generated`.
- `rule: {version_snapshot, source_snapshot, applicability_condition_snapshot}` từ snapshot đã lưu, không đọc live rule để thay thế.
- `necessity: {status, reason, decided_by: {id, display_name} | null, decided_at}`.
- `collection: {target_person, source, method, target_period_from, target_period_to, target_scope, status, result, requested_at, response_deadline, priority, preservation_priority, preservation_reason}`.
- `fulfillment_status`, `review_status`, `assigned_employee`, `received_document_count`, `received_documents`, `created_at`, `updated_at`.

Mỗi `received_documents` gồm `id`, `title`, `original_filename`, `storage_type`, `external_url`, `version`, `received_at`, `original_or_copy`, `return_required`, `returned_at`, `registered_by_employee: {id, display_name} | null`, `notes`, `relationship_type` từ pivot. Chỉ file chưa soft-delete **cùng case** được trả/đếm, kể cả pivot bị nối sai case trong DB. Cùng file có thể xuất hiện ở nhiều item; cùng item có thể có nhiều file. Không trả `storage_path`, toàn bộ pivot hay thông tin tài khoản. URL chỉ trả cho storage google_drive/external_link có URL hợp lệ http/https trong ranh giới quyền case. Storage upload trả external_url null và chỉ tải qua endpoint được xác thực ở trên.

`POST .../received-documents` dùng `multipart/form-data`: `storage_type` (`upload`, `google_drive`, `external_link`), `title` bắt buộc, `file` bắt buộc khi upload (tối đa 20 MB), hoặc `external_url` bắt buộc khi liên kết (chỉ HTTP/HTTPS). Các trường receipt/original/copy/physical return/notes cũ giữ nguyên. Backend ghi người đăng ký, tạo file/path mới và version lớn hơn mọi submission/generated/received version (kể cả received soft-deleted), không ghi đè file cũ. Collection chuyển `received`, review `reviewing`, fulfillment `undetermined`: nhận file không đồng nghĩa đã xác nhận. Khi có task, registration tạo submission `manual_upload` tham chiếu `received_document_id`, chuyển task `pending_review` và dùng audit/notification hiện có. Không có task thì không tự tạo task.

### Required-document collected-file review (2026-10-09)

Receipt timezone correction (2026-10-15): `POST .../received-documents` normalizes
offset-aware `received_at` into `app.timezone` before writing the existing
timezone-less DATETIME column. API serialization remains UTC ISO-8601. Input
`2026-10-15T01:30:00Z` therefore reloads as the same instant and displays as
10:30 in Japan, not 01:30. Timezone-less legacy input is interpreted in the
application timezone as before. Existing receipt values are not backfilled.

List/detail thêm `capabilities` gồm `can_upload`, `can_change_assignee`, `can_change_deadline`, `can_review`, `can_return`, `can_edit`, và `file_review` gồm source/id/version/status, filename/MIME/upload time, reason/detail, reviewer/time, `returned_by`/`returned_at` hoặc `confirmed_at`. Detail thêm `task_submissions` với safe file metadata của toàn bộ version; không công bố private task description hoặc local storage path. `received_document_id` + `storage_provider=upload` dùng download endpoint xác thực để preview cùng file từ Task hoặc Required Documents.

Upload task-bound yêu cầu đúng assignee + `task.update`, trạng thái `in_progress`, `changes_requested` hoặc `completed` (correction từ document inspector mở lại task). `unaccepted`, `pending_review`, `cancelled` không nhận file mới. Không có task: assignee có `task.update` hoặc manager có cả `task.manage`/`case.update` được upload. Metadata planning chưa có task giữ grant `case.update`; task-bound edits yêu cầu assignee hoặc manager. Reassignment/deadline yêu cầu `task.manage`. Generic PATCH không được đổi collection/review/fulfillment khi đã có submission hoặc received file, kể cả file legacy; review phải qua endpoint riêng.

`POST .../file-review`: `{source: "received"|"task_submission", file_id: number, action: "confirm"|"return", reason?: string, detail?: string}`. Return bắt buộc một trong `内容に不足がある`, `ファイルが不鮮明`, `誤った資料`, `最新版が必要`, `その他`; detail tùy chọn tối đa 5.000 ký tự. Actor/time chỉ do server ghi. Latest pending file mới được xử lý; wrong/stale/already-reviewed ID trả 422, wrong-case document 404, thiếu quyền 403. `task.review` là grant RBAC tường minh, ordinary assignee không thể tự review.

Manual task submissions tái sử dụng `CaseTaskWorkflowService` approve/reject và đồng bộ ReceivedDocument khi có liên kết. Confirm ghi `approved` (UI **確認済み**), task `completed`, document `reviewed`/`satisfied`; return ghi `rejected` (UI **差し戻し**), task `changes_requested`, document `returned`/`insufficient`. Các file mới luôn tạo next version/pending review. Generated submissions không được nhận ở endpoint này; approval/generation API hiện có giữ nguyên.

Review actor/time/reason/detail lưu trên file/submission; file history ghi `case_activities` qua `CaseWorkspaceAuditService`, không có log song song. `returned_*`/`confirmed_at` là aliases của review actor/time, **không** phải physical `received_documents.returned_at`. Legacy latest received file chưa có per-file review và document chưa được xác nhận vẫn có thể review; không tạo upload history/reviewer trong quá khứ. Legacy task không có submission được đồng bộ kết quả review; không backfill submission giả. Không tự diễn giải file legacy đã xác nhận thành một per-file approval mới.

#### PATCH contract và tính độc lập

Body là các field phẳng và partial; bỏ qua field nghĩa là giữ nguyên. Chỉ cho phép:

| Field | Validation |
| --- | --- |
| target_person, collection_source | string tối đa 255, nullable |
| collection_method, target_scope | text tự do tối đa 10.000, nullable; không enum hoặc tự suy từ source |
| target_period_from, target_period_to | YYYY-MM-DD nullable; kiểm tra cả giá trị đã lưu của đầu còn lại khi PATCH một phía |
| assigned_employee_id | integer tồn tại, chưa soft-delete; null để bỏ phân công |
| requested_at, response_deadline | date/datetime hợp lệ, nullable; offset đầu vào được chuẩn hóa về timezone ứng dụng để lưu |
| collection_priority | low / normal / high / critical, không null |
| preservation_priority | boolean true/false hoặc 1/0, không null |
| preservation_reason, necessity_reason | string tối đa 5.000, nullable |
| necessity_status, collection_status, fulfillment_status | enum của trục tương ứng ở bảng filter, không null |
| review_status | unreviewed / reviewing / reviewed / returned, không null; chỉ Level 4 hoặc Level 5 được PATCH |
| collection_result | null hoặc not_exist / not_disclosed / partially_disclosed / custodian_unknown / other |

Mã kết quả: `not_exist` = 不存在; `not_disclosed` = 不開示; `partially_disclosed` = 一部不開示; `custodian_unknown` = 保管先不明; `other` = その他. Null nghĩa là chưa ghi nhận ngoại lệ, không phải completed.

Mọi key ngoài allowlist bị từ chối 422, **kể cả khi gửi null**. Bao gồm case_file_id, document_type_id, case_type_document_rule_id, cả ba snapshot, is_template_generated, created_by provenance, necessity_decided_by_employee_id/necessity_decided_at, purposes, received_documents và legacy status/file_url/version. Không sửa master, pivot hoặc diễn giải lại API legacy.

- Candidate != required: không đánh giá applicability_condition.
- Received != reviewed và received != sufficient: cập nhật collection_status không cascade sang review/fulfillment.
- Not required != collection completed: không tự đóng hoặc gán kết quả/trạng thái đủ/đã xem.
- Collection result != collection status: not_exist không tự đổi necessity/fulfillment.
- Preservation priority != collection priority: high + false, normal + true đều hợp lệ.
- Collection method != source: cách thu thập là mô tả độc lập, không lấy từ master gợi ý.

Khi necessity_status **thay đổi** sang required/not_required, hệ thống ghi employee đã xác thực và now(); nếu user không có employee hợp lệ thì từ chối quyết định này bằng 403. Gửi lại cùng status hoặc chỉ sửa reason không thay người/thời điểm quyết định. not_required yêu cầu reason không rỗng/không chỉ whitespace khi cập nhật status/reason, dùng reason hiện có nếu bỏ qua. Khi chuyển về undetermined, xóa reason/actor/time hiện tại (kể cả gửi reason cùng request); history vẫn giữ bản trước. Các PATCH không liên quan necessity không ép sửa quyết định cũ thiếu reason.

`review_status` là bước xác nhận toàn bộ tài liệu sau khi đã kiểm tra việc thu thập và nội dung. Chỉ user có role `level_4` hoặc `level_5` mới được cập nhật field này; các role khác nhận 403, kể cả khi có quyền `case.update`. Các field PATCH khác vẫn dùng quyền `case.update` hiện có.

PATCH khóa CaseFile rồi CaseDocument trong transaction, đọc state mới nhất để validate các cặp giá trị partial. Mỗi lần có thay đổi thật ghi một `case_activities` qua `CaseWorkspaceAuditService`, title `資料収集項目を更新`, metadata gồm event `document_collection.updated`, document_id, actor_user_id, `changes` chứa before/after từng field thay đổi (bao gồm actor/time do server ghi). Nhân viên, thời điểm và tên item nằm trong activity theo convention workspace. Bao phủ đổi trạng thái, review/returned, yêu cầu thêm, khó thu thập, reason, assignee/deadline và preservation. Audit thất bại rollback cả update và history. PATCH no-op không thay updated_at hoặc tạo history thừa. Security audit 401/403/429 hiện có giữ nguyên; không đưa nội dung tài liệu sang external logger.

Kiểm chứng Phase 1E-A ngày 2026-08-31: 97 test API mới; toàn bộ backend **322 tests / 3.078 assertions PASS**, gồm regression generator và workspace legacy. Frontend production build PASS, cảnh báo bundle >500 kB hiện có. SQL list/filter/6 sort được kiểm tra thêm trên MySQL trong transaction READ ONLY, không tạo fixture trên DB vận hành. Master giữ nguyên checksum/count 78/11/103/107; clients/case_files/case_documents vẫn 0/0/0. Không migration/seed/deploy trong phase này.

### V2 checklist initialization — Phase 1E-B

Luồng tường minh: case → preview ứng viên → người vận hành xác nhận → POST initialize → GET collection hiện có. **Candidate != required**: mọi item mới vẫn necessity_status=undetermined; không đánh giá điều kiện áp dụng. Không tự khởi tạo V2 hoặc áp dụng template legacy khi tạo CaseFile; legacy chỉ còn qua API tường minh. Phase 1E-B không nối frontend hoặc thay mock data; tích hợp frontend sau đó được mô tả riêng.

| Method & path | Quyền | Hành vi |
| --- | --- | --- |
| `GET /case-files/{caseFile}/document-collection/initialization-preview` | `case.view` | Chỉ đọc kế hoạch hiện tại và cảnh báo coexistence |
| `POST /case-files/{caseFile}/document-collection/initialize` | `case.update` | Gọi generator, chỉ tạo candidate còn thiếu |

Cả hai static route nằm trước route động `/{caseDocument}`. Giữ Sanctum, password-change restriction, throttle và RBAC CaseWorkspace hiện có; không thêm role bypass hoặc ACL mới. POST không có business payload: mọi field body/query, kể cả null, bị từ chối 422, không nhận document/rule IDs, actor, necessity/status hay purposes. Không cần idempotency key. GET không thay checklist/pivot/snapshot/master/activity; middleware auth/throttle hiện có không bị bỏ qua.

Preview trả trực tiếp:

```json
{
  "case": {"id": 123, "case_type": {"id": 10, "name": "労災"}},
  "initialization": {
    "available": true,
    "candidate_count": 55,
    "existing_generated_count": 0,
    "missing_candidate_count": 55,
    "skipped_candidate_count": 0,
    "manual_item_count": 0,
    "total_existing_collection_items": 0,
    "legacy_item_count": 0,
    "soft_deleted_generated_count": 0
  },
  "purposes": [{"code": "COMMON", "name_ja": "事件共通の資料", "candidate_count": 4}],
  "warnings": []
}
```

IDs/purpose list trên chỉ là ví dụ rút gọn. `purposes` đếm theo toàn bộ tập candidate đã resolve, không chỉ phần thiếu. Một candidate phục vụ nhiều purpose nên tổng purpose counts có thể lớn hơn candidate_count; không dùng tổng này làm số checklist duy nhất.

`candidate_count` là số ứng viên hiệu lực sau kế thừa/dedup; `missing_candidate_count` dùng đúng guard chống trùng của generator, `skipped_candidate_count = candidate - missing`. Các count existing/manual/total/legacy chỉ xét item chưa soft-delete. `existing_generated_count` đếm cờ is_template_generated có sẵn, **kể cả cờ của template cũ**, không khẳng định toàn bộ đã sinh bằng V2. Manual count đếm cờ false. Legacy count cảnh báo item có template_item_id, thiếu document_type_id, có file_url hoặc legacy status khác not_requested; count có thể chồng với manual/generated, không cộng các count này thành total. Legacy dấu hiệu không được dùng để tự di chuyển/gộp dữ liệu.

Generated item đã soft-delete vẫn chặn sinh lại theo generator hiện có, không tự restore; soft_deleted_generated_count và warning giải thích trường hợp missing=0 nhưng active total giảm. Item của rule bị bỏ/vô hiệu vẫn giữ nên existing có thể lớn hơn candidate. Manual có cùng document type vẫn hợp lệ theo nguồn/đối tượng/kỳ/phạm vi khác nhau; chỉ duplicate ngữ cảnh hẹp được bỏ qua, không sửa hoặc gắn lại purpose cho item manual.

Warning structure: `{code, message}` (tiếng Nhật), gồm:

- `manual_items_present`: có mục nhập tay, nên kiểm tra trùng.
- `legacy_document_items_present`: có dấu hiệu template/legacy coexistence, không tự migrate.
- `deleted_generated_items_present`: mục generated đã xóa sẽ không tự tạo lại.
- `no_rules`: case type hợp lệ nhưng không có rule hiệu lực; candidate/missing=0, POST 200 no-op, không activity.
- `case_type_missing`: selected type null/không tồn tại; preview 200 với available=false và case_type=null, POST 422 `code: case_type_required`.

Warning coexistence không chặn POST. Hierarchy lỗi hoặc metadata candidate không thể lưu an toàn trả 422 `checklist_planning_unavailable`, không lộ stack trace, model name hoặc ID rule nội bộ. Case đã xóa/không tồn tại trả 404. Case type hợp lệ ở đây là ID tồn tại; không thêm một bộ lọc is_active của type khác với generator hiện có.

POST thành công trả 200:

```json
{
  "initialization": {
    "candidate_count": 55,
    "created_count": 55,
    "skipped_count": 0,
    "created_case_document_ids": [201, 202],
    "total_collection_items": 55
  }
}
```

Danh sách IDs trong ví dụ đã rút gọn; response thật chứa IDs mới tạo, không trả lại toàn bộ item. Lần hai created=0/skipped=55 và không activity mới. Nếu sau này master thêm 2 ứng viên thiếu, preview missing=2, POST chỉ tạo 2; không sửa quyết định hoặc snapshot cũ.

Preview và generator dùng chung private `plan()` của `CaseDocumentChecklistGenerator`: cùng lineage, active/effective rules, latest version mỗi cấp, nearest child metadata, union purpose và manual/generated duplicate guard. Preview không lock/write, là ảnh chụp mang tính tham khảo, không giữ chỗ hoặc đóng băng master. POST re-plan trạng thái mới nhất dưới khóa case, không tin count hoặc composition từ frontend.

Generator giữ transaction riêng, parent `FOR UPDATE` và current locking read trên existing documents. Controller có outer transaction cùng thứ tự khóa chỉ để kiểm tra type dưới khóa và bảo đảm activity atomic; generator dùng nested transaction/savepoint hiện có, không commit sớm khỏi outer transaction. Hai initialize hợp tác qua cùng case lock sẽ không tạo trùng; writer legacy không dùng khóa này nằm ngoài bảo đảm đó. Preview và POST có thể khác nếu rule/case đổi giữa hai request.

Khi created_count>0, ghi một case activity qua `CaseWorkspaceAuditService`: title `資料収集リストを作成`, metadata event `document_collection_initialized`, actor_user_id, created_count, candidate_count. case/employee/time dùng convention activity hiện có; user không gắn employee vẫn có actor_user_id, created_by_employee_id nullable như các workspace activity khác. Audit lỗi rollback toàn bộ tài liệu/purpose được tạo. Không ghi activity cho no-op; không event sourcing.

### Bulk necessity decision

`PATCH /case-files/{caseFile}/document-collection/bulk-necessity` và PATCH từng mục gửi `necessity_status` hoặc `necessity_reason` yêu cầu role `lawyer` được gán tường minh, quyền `case.update` và phạm vi ghi của hồ sơ. PATCH từng mục vẫn kiểm tra quyền chỉnh sửa tài liệu. STAFF, LEGAL_ASSISTANT, ADMIN và Level cũ không có quyền này chỉ nhờ quyền sửa hồ sơ. `GET /case-files/{caseFile}/workspace` trả `can_decide_document_necessity` cho giao diện. API tài liệu legacy cũng giới hạn thay đổi phân loại cần thiết; tạo danh sách ứng viên chưa quyết định vẫn dùng quyền hiện có.

### Ủy quyền thao tác theo hồ sơ

- `GET /case-task-delegation-candidates` và `POST /case-files` hỗ trợ ủy quyền trong form tạo hồ sơ. Trường tùy chọn `task_delegations` nhận các mục `{user_id, create_tasks, review_tasks, edit_overview, add_documents}`. Cờ `add_documents` tùy chọn, mặc định false khi không gửi; ba cờ cũ vẫn bắt buộc.
- `GET /case-files/{id}/task-delegations` trả danh sách quyền, ứng viên và `revision`. `PUT` cùng đường dẫn nhận `task_delegations` và `revision`. Gửi danh sách rỗng để thu hồi tất cả. Phiên bản đã cũ trả HTTP 409.
- Chỉ Admin hoặc luật sư đang hoạt động có `case.assign` và quyền ghi hồ sơ được quản lý ủy quyền. Người nhận phải có quyền ghi trên hồ sơ từ trước. Quyền tạo hoặc duyệt task cho phép đọc danh sách task của hồ sơ đó. Nhân viên chỉ được nhận và nộp task giao cho chính mình.
- Tài khoản `legal_assistant` đang hoạt động được xem task trong hồ sơ có quyền đọc và tạo task trong hồ sơ có quyền ghi cùng các quyền chức năng tạo/giao task. Quyền duyệt task và sửa tổng quan của trợ lý vẫn cần ủy quyền.
- `GET /case-files/{id}/workspace` trả `operations` gồm `create_tasks`, `review_tasks`, `edit_overview`, `add_documents`, `edit_client`, `manage_tasks` và `delegate`. `PATCH /case-files/{id}/client-overview` và `PATCH /case-files/{id}/incident` kiểm tra quyền tổng quan. Sửa dữ liệu khách hàng dùng chung cần quyền trên tất cả hồ sơ liên kết.
- Quyền duyệt theo hồ sơ áp dụng cho bài nộp task thông thường. Chọn tài liệu cần thiết vẫn kiểm tra luật sư. Phê duyệt pháp lý giữ chính sách riêng.

Payload hàng loạt gồm `case_document_ids` (1–100 ID duy nhất thuộc đúng case), `necessity_status` (`undetermined`, `required`, `not_required`) và `necessity_reason` khi chọn `not_required`.

Endpoint khóa case và toàn bộ tài liệu được chọn trong một transaction. Nếu một ID không hợp lệ hoặc thuộc case khác, toàn bộ request bị từ chối và không cập nhật một phần. Mỗi thay đổi dùng đúng `necessity_*` canonical fields và ghi `document_collection.updated` bằng `CaseWorkspaceAuditService` với cờ `bulk_necessity`; không tạo ReceivedDocument, task, notification hay external request. Khi trả về `undetermined`, reason/actor/timestamp được xóa theo cùng semantics với PATCH một tài liệu.

Giới hạn cross-domain: traffic case chỉ dùng lineage/rules traffic hiện tại (48 ứng viên, gồm các mục cross-domain có điều kiện đã có trong master). Không tự thêm toàn bộ 55 mục 労災 vào mọi traffic case. Tự kết hợp nhiều case type hoặc thuộc tính “業務中・通勤中” cần phase riêng. **Initialize không liên hệ bên ngoài**, không upload, gửi yêu cầu, thực thi approval, OCR hoặc quyết định pháp lý AI.

Kiểm chứng Phase 1E-B ngày 2026-08-31: 18 test initialization API / 387 assertions khi chạy riêng; toàn bộ backend **340 tests / 3.462 assertions PASS**, bao gồm 1E-A API và generator regression. Bốn parent/subtype lần lượt 55/48/48/55; lần hai tạo 0, rule mới chỉ thêm phần thiếu, quyết định/manual/legacy và snapshots giữ nguyên. Frontend build PASS (cảnh báo bundle >500 kB hiện có). Master checksum/count giữ 78/11/103/107; local clients/case_files/case_documents = 0/0/0. Generation tests chạy SQLite cô lập; khóa MySQL FOR UPDATE được giữ nguyên nhưng phase này chưa chạy thử tải hai request MySQL đồng thời. Không initialize DB local đang dùng, không sửa frontend, gửi bên ngoài hoặc deploy.

## Chấm công và báo cáo

| Method & path | Khóa | Nội dung request | Hành vi |
| --- | --- | --- | --- |
| `GET /attendances/active` | Có | — | Danh sách tất cả attendance chưa clock-out ở trạng thái `working`, `break`, `outside`, kèm profile và work session active. |
| `POST /attendances/start` | Có | — | Bắt đầu attendance của chính nhân viên đang đăng nhập; nếu đã có attendance mở thì trả lại bản đó. |
| `PATCH /attendances/{attendance}/status` | Có | Xem bên dưới | Cập nhật trạng thái attendance thuộc chính nhân viên. |
| `GET /attendances/my-report` | Có | — | Download file `.xlsx` của duy nhất nhân viên hiện tại; response là stream với `Content-Disposition`. |

Payload đổi trạng thái:

```json
{ "status": "break" }
```

```json
{
  "status": "outside",
  "outside_start": "10:00",
  "outside_expected_end": "12:00",
  "outside_destination": "大阪法務局で書類提出"
}
```

`status` phải là `working`, `break`, `outside` hoặc `offline`. Ba trường `outside_*` là bắt buộc khi `status = outside`; thời gian có dạng `HH:mm`. Thời gian dự kiến nhỏ hơn/bằng lúc bắt đầu được hiểu là ngày kế tiếp. Attendance đã `clock_out` không thể đổi thêm.

## Work session

| Method & path | Khóa | Nội dung request | Hành vi |
| --- | --- | --- | --- |
| `POST /work-sessions` | Có | `attendance_id`, `task_description` (tối đa 255), `expected_end_time` (`HH:mm`) | Hoàn tất phiên active trước đó (nếu có), tạo phiên mới active và đồng bộ Excel. |
| `PATCH /work-sessions/{workSession}/complete` | Có | — | Hoàn tất idempotent work session thuộc attendance của người gọi. |

`attendance_id` phải tồn tại, thuộc người gọi và chưa clock-out. Nếu giờ kết thúc dự kiến không còn ở tương lai trong ngày, backend chuyển sang ngày mai.

## Tổ chức và giao việc

| Method & path | Khóa | Nội dung request | Hành vi |
| --- | --- | --- | --- |
| `GET /organization` | Có | — | Nhân viên, office/department, trạng thái hiện tại, task hiện tại và tổng `summary`. `presence_status` là online khi có ít nhất một Sanctum token hợp lệ được sử dụng trong 90 giây gần nhất; `work_status` là offline nếu không còn presence, nếu online thì ưu tiên attendance working/break/outside và dùng online khi chưa chấm công. PII chỉ có cho manager/admin. |
| `POST /employees` | Có, `employee.create` | `full_name`, `office_id`, `hire_date`, `work_email` và các trường tùy chọn `full_name_kana`, `position_title`, `gender` | Backend tạo `employee_code` từ `offices.office_code` theo mẫu `THEMIS → TMS-YYNNN` hoặc `CHUKA_LAW → TLW-YYNNN`. Cùng transaction tạo tài khoản chờ kích hoạt với `work_email`, `login_id=employee_code` và danh sách role rỗng. |
| `DELETE /employees/{employee}` | Có, `employee.disable` và Admin hoặc Level 4/5 theo chính sách hiện hành | — | Vô hiệu hóa đăng nhập, thu hồi phiên và lời mời chưa dùng, soft-delete hồ sơ nhân viên và ghi audit trong cùng transaction. Giữ tài khoản ở trạng thái inactive để bảo toàn tham chiếu từ chat và lịch sử nghiệp vụ. |
| `POST /employees/{employee}/tasks` | Có | `title`, `description` (tùy chọn, tối đa 5000), `duration_minutes`: `30`, `60` hoặc `120` | Giao task mới ở trạng thái `pending`, gắn với đúng một employee. Người nhận phải đang online và người giao không thể tự giao việc cho chính mình. |
| `GET /my/tasks` | Có | — | Các task của employee hiện tại có trạng thái `pending`, `accepted`, `in_progress`, bao gồm task được tạo khi xác nhận mục C「依頼・準備」của tài liệu. |
| `PATCH /tasks/{task}/accept` | Có | — | Chỉ nhân viên nhận task đó có thể chuyển `pending` sang `accepted`, và đặt `accepted_at`. |
| `PATCH /tasks/{task}/status` | Có | `status`: `in_progress` hoặc `completed` | Nhân viên nhận task bắt đầu task đã xác nhận, hoặc hoàn tất task đang thực hiện. Khi bắt đầu, API tạo `work_session` liên kết với attendance đang mở để Current Task luôn đồng bộ. |
| `PUT /employees/{employee}/password-reset` | Có, Level 4/5 | — | Hệ thống tự tạo mật khẩu tạm 12 ký tự và chỉ trả về một lần trong phản hồi để quản trị viên sao chép gửi cho nhân viên. Thu hồi token và bắt buộc đổi mật khẩu ở lần đăng nhập tiếp theo. Level 4 không thể đặt lại mật khẩu Level 5. |

Chỉ `manager` và `admin` được giao việc. Mỗi task luôn gắn với đúng một `employee_id` từ URL `/employees/{employee}/tasks`, không có danh sách task dùng chung. Employee chỉ có thể cập nhật task của chính mình theo luồng `pending → accepted → in_progress → completed`. Đồng hồ bắt đầu đếm từ `accepted_at`, không tính từ lúc manager giao việc.

## 在留申請進捗管理

| Method & path | Khóa | Hành vi |
| --- | --- | --- |
| `GET /visa-progress` | Có, `case.view` | Đọc workbook Excel đã cấu hình trong Google Drive, chuẩn hoá và trả dashboard. Chỉ đọc, không ghi file hay database. |

Gửi `?refresh=1` để bỏ cache ngắn và lấy workbook mới nhất. Khi Google Drive chưa cấu hình, endpoint trả `503` với `code: google_drive_not_configured`. File không truy cập được, lỗi nguồn hoặc file Excel không hợp lệ được trả về bằng message/code an toàn, không chứa credential hay exception stack trace.

Ví dụ response (đã rút gọn):

```json
{
  "data": {
    "source": {
      "name": "在留申請進捗管理.xlsx",
      "modified_at": "2026-08-25T01:05:00+00:00",
      "synced_at": "2026-08-25T01:06:00+00:00",
      "sheet_name": "追加資料管理"
    },
    "summary": {
      "total": 12,
      "in_review": 3,
      "additional_documents": 2,
      "approved": 4,
      "attention_required": 2
    },
    "applications": [
      {
        "id": "VISA-001",
        "case_id": "VISA-001",
        "applicant_name": "山田 太郎",
        "case_type": "在留期間更新",
        "status": "審査中",
        "responsible_person": "鈴木",
        "application_date": "2026-08-10",
        "deadline": "2026-08-28",
        "deadlines": [{ "label": "追加資料提出期限", "date": "2026-08-28" }],
        "days_remaining": 3,
        "deadline_level": "critical",
        "residence_deadline": null,
        "supplement_deadline": {
          "label": "追完期限 1回目",
          "date": "2026-08-28",
          "category": "supplement",
          "days_remaining": 3,
          "deadline_level": "critical"
        }
      }
    ]
  }
}
```

`deadline_level` là `overdue`, `critical` (0–5 ngày), `warning` (6–10 ngày), `notice` (11–15 ngày), `upcoming` (16–30 ngày), `normal` hoặc `none`. Với workbook vận hành đầy đủ, `residence_deadline` chỉ được tính từ `在留期限` khi status là `新規受付` hoặc `申請準備完了`; `supplement_deadline` chỉ được tính từ `追完期限 1回目〜3回目` khi status là `審査中` hoặc `追加資料依頼①〜③`. Hai trường này giữ riêng trạng thái deadline để dashboard không trộn hai luồng nghiệp vụ. `deadline` vẫn được giữ làm deadline vận hành đại diện cho bảng/lọc tương thích. Response cũng có `deadline_label`, `deadline_category` (`residence`/`supplement`) và `message_link` khi `請求関係` có liên kết Messenger HTTPS hợp lệ. Status không có trong mapping vẫn được trả nguyên văn từ workbook.

## Dạng response và lỗi

### V2: tạm ngừng AI task legacy và execution cũ

- `GET /api/personas` trả `task_management` khi persona được cấp skill này. Task được đọc bằng `query_case_tasks` qua `CaseTask::visibleTo`/TaskVisibility, không inject snapshot `employee_tasks` legacy; không thể thay đổi task qua chat. `morning_briefing` vẫn không khả dụng.
- `POST /api/ai/chat` trả `422`, `code: ai_skill_unavailable` nếu yêu cầu skill bị tắt hoặc không thuộc persona. Không gọi provider/tool trong trường hợp này. Các kiểm tra đăng nhập/quyền vẫn giữ.
- Endpoint execution cũ của approval trả `410`, `code: legacy_execution_unavailable` sau middleware xác thực/phân quyền. Không đọc Task hoặc thực thi payload cũ; không chuyển `task_id` sang `case_tasks`.
- Approval list/approve/reject và thông báo vẫn giữ. `request_approval` từ chối `action_type` hoặc `tool_name` là `delete_task`; frontend bỏ nút execution. AI page/mascot hiển thị thông báo tạm dừng khi không còn skill khả dụng.

### AI task result presentation (2026-10-08)

`POST /api/ai/chat` giữ envelope hiện có: `data.message` và `data.tool_executions`. Frontend dùng output thành công của execution có `name: query_case_tasks` để render card; không suy ra task/ID/quyền từ lời văn model. History gửi lại API vẫn chỉ có `role`/`content`.

Với lệnh tìm/mở hồ sơ và tài liệu tiếng Nhật hoặc tiếng Việt, API có thể trả thêm `data.navigation`: `status` là `open`, `choose`, `not_found` hoặc `clarify`; `options` chứa tối đa 6 lựa chọn đã qua kiểm quyền. `open_case` có `case_id`; `open_case_document` thêm `document_id`, `document_version_id`, `source` (`received` hoặc `generated`) và `version`. Các trường `label`, `client_name`, `case_code`, `title` và `details` chỉ dùng để hiển thị. Không trả URL, đường dẫn lưu file hoặc nội dung tài liệu trong kết quả này.

Tool chạy tại backend bằng tài khoản xác thực và scope đọc CaseFile. Tool nhận cả lệnh tiếng Việt có dấu và không dấu, hỗ trợ tên khách hàng khớp một phần, và xử lý lệnh đã nhận diện ngay tại backend. Case không được xem và case không tồn tại có cùng phản hồi. Khi người dùng bấm mở một tài liệu, frontend vào tab 必要資料 và mở ngăn chi tiết của tài liệu qua `/quests/{caseId}?document={documentId}`. Ngăn chi tiết tải qua API hồ sơ đã kiểm quyền và cung cấp các phiên bản file. C001 chỉ tìm PDF đã lưu. Phạm vi tra cứu gồm tài liệu đã nhận và phiên bản PDF đủ điều kiện xem.

- Tool nhận `offset` tùy chọn (0–10000), trả tối đa 100 task mỗi lần. Output bổ sung `query`, `total_count`, `has_more`, `next_offset`; tổng và phân trang chỉ tính sau visibility và filters.
- Mỗi task bổ sung `title`, `required_document_code`, `allowed_actions` và `deadline_approaching`. `due_date` dùng timezone ứng dụng; `overdue` dùng model hiện có. `deadline_approaching` chỉ đúng với task active, chưa overdue và đến hạn trong 3 ngày tới.
- Scope `my` mặc định lấy task active; status filter rõ ràng (kể cả `completed`) được giữ. Kết quả ưu tiên overdue,差戻し,active rồi review/final. Không có schema/route/workflow mới.
- Execution lỗi có `error_message` cố định an toàn cho query task; không expose raw exception, hidden tasks hay hidden counts. Frontend phân biệt lỗi với output rỗng thành công.

Response thành công thường bao bọc thực thể dưới các khóa `user`, `attendance`, `work_session`, `task`, `tasks`, hoặc `employees`. Response validation Laravel có mã `422` và trường `errors`; lỗi ownership là `403`, không có token là `401`, quá rate limit là `429`.

Ví dụ đăng nhập thành công (đã rút gọn):

```json
{
  "message": "ログインしました。",
  "user": {
    "id": 1,
    "email": "employee@example.com",
    "role": "employee",
    "employee": { "id": 1, "employee_code": "TMS-26001", "status": "active" }
  },
  "token": "1|..."
}
```

Tất cả API response được thêm các security header, không cache, và lỗi 401/403/429 được audit (có khử trùng lặp). Xem chi tiết trong [DATA_MODEL.md](DATA_MODEL.md).

## Generic document creation persistence

Các route dưới đây dùng Sanctum, kiểm tra `case_document` thuộc đúng `case_file` và không trộn workflow tạo văn bản với các trạng thái thu thập tài liệu:

| Method | Route | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/case-files/{case}/document-collection/{document}/creation` | `case.view` | Trả active template, instance hiện tại hoặc prefill `not_created`; không tạo record. |
| `PATCH` | `.../creation/draft` | `case.update` | Tạo/cập nhật draft và chuyển trạng thái về `draft`. Với C‑001 nhận thêm `success_fee_percentage`; không tạo hoặc cập nhật file Drive. |
| `POST` | `.../creation/review` | `case.update` | Validate field bắt buộc, lưu draft hiện tại và chuyển sang preview `review`; không yêu cầu Drive. Với C‑001 nhận thêm `success_fee_percentage`. |
| `POST` | `.../creation/approve` | `case.update` | Chỉ nhận document ở `review`; C‑001 còn bắt buộc working workbook hiện tại đã được sync sau lần sửa cuối. Transaction đóng băng `approved_data`, actor và thời gian. |
| `POST` | `.../creation/revision` | `case.update` | Chỉ nhận phiên bản mới nhất đã approved; tạo draft phiên bản kế tiếp từ approved snapshot mà không sửa phiên bản cũ. |
| `GET` | `.../creation/approved` | `case.view` | Trả approved snapshot đã đóng băng; `404` nếu chưa từng approve. |
| `GET` | `.../creation/pdf` | `case.view` | PDF A4 từ approved_data + template đã pin; attachment UTF-8 filename. `404` nếu sai case/item hoặc chưa có instance, `422` nếu chưa approved hoặc renderer/template không hỗ trợ. |
| `POST` | `.../creation/google-drive` | `case.update` | Lưu PDF approved lên Drive; trả artifact đã có nếu lưu trước đó. `404` sai case/item hoặc thiếu instance; `422` chưa approved; `503` Drive chưa khả dụng/lỗi upload hoặc cần reconciliation; `500` lỗi tạo PDF nội bộ. |
| `GET` | `.../creation/c001/preview?version=N` | `case.view` | Trả PDF `inline` tạm thời được chuyển trực tiếp từ working XLSX hiện tại. Response `no-store`; không tạo artifact, không chốt version và không ghi vào Drive. |
| `GET` | `.../creation/c001/pdf?version=N` | `case.view` | Trả đúng PDF chính thức của version đã chọn để viewer hiển thị/tải; nếu bỏ version thì chọn bản có PDF mới nhất. |
| `GET` | `.../creation/c001/download?version=N` | `case.view` | Tải đúng XLSX nguồn C‑001 đã chốt của version yêu cầu; nếu bỏ version thì chọn bản đã chốt mới nhất. |
| `POST` | `.../creation/c001/sync` | `case.update` | Hành động `確定・保存`: chỉ nhận working draft ở trạng thái `review`, tạo artifact XLSX của version kế tiếp trong `作成書類`. Body `{ success_fee_percentage }`; chấp nhận preset 20/22/24 hoặc giá trị custom `> 0`, `<= 100`, tối đa 2 chữ số thập phân. Artifact đã tồn tại làm request idempotent và không bị ghi đè; muốn thay đổi phải chuẩn bị working draft của version tiếp theo. |
| `POST` | `.../creation/c001/reject` | Lawyer/Admin + `case.update` | Trả C‑001 đang chờ duyệt về draft/rejected để nhân viên chỉnh sửa thành version tiếp theo. |

`GET creation` trả `{ supported, template, document, current_version, versions }`. `supported=false` khi document type không có active generation template. `document.workflow_status` là `not_created`, `draft`, `review` hoặc `approved`; `draft_data`/`approved_data` là JSON field-value thuần, không chứa label React. `versions` liệt kê lịch sử theo phiên bản, trạng thái, người/thời gian approve và Drive artifact. GET creation/approved/pdf và POST google-drive nhận query `version` tùy chọn để đọc hoặc lưu đúng phiên bản; bỏ query luôn dùng phiên bản mới nhất. API list/detail 資料収集 bổ sung `document_type.creation_supported`, được tính từ active template hoặc instance đã pin, không hardcode code C‑001.

Với C‑001 chính thức, `GET creation` và API list/detail 資料収集 còn trả `c001`: trạng thái `missing|draft|pending_approval|complete|rejected`, phần trăm success fee, tên/địa chỉ khách hàng, `latest_version`, `next_version`, `working_version`, metadata `artifact` PDF chính, `pdf_artifact`, `workbook_artifact`, thời gian/người cập nhật draft, thông tin duyệt và `can_approve`. Luồng là auto-fill → cấu hình fee → lưu working draft (tùy chọn) → PDF tạm từ working XLSX → `確定・保存` cặp XLSX/PDF lên Drive thành vN → lawyer review tại 承認室 → approve. Dòng C‑001 chưa có đủ artifact `source_workbook` + `pdf` chỉ là working draft và không xuất hiện trong danh sách version chính thức; nếu hủy trước xác nhận cuối thì không có artifact chính thức và số kế tiếp được tái sử dụng. Khi chỉnh bản đã chốt vN, PATCH draft/POST review tạo hoặc cập nhật working draft vN+1, không sửa row/artifact vN. C‑001 chỉ ghi `client_name`, `client_address` lấy lại từ Case DB và `success_fee_percentage`; generic fields không được đưa trở lại. Chỉ role luật sư (`level_3`) hoặc admin (`level_5`) được approve/reject, và giao diện tạo/xem C‑001 không chứa nút duyệt. Approve hoàn tất đồng thời workflow instance và các trạng thái collection/fulfillment/review; manager không được duyệt C‑001.

`document_type` trên API list/detail 資料収集 còn trả `handling_type` và `capabilities`: `generation_supported`, `collection_only`, `official_form`, `reference_only`, `source_available`. `creation_supported` được giữ để tương thích frontend và bằng `generation_supported`. Chỉ `office_generated` có active generation template mới mở luồng tạo/chỉnh sửa; `collected` vẫn dùng luồng receive/upload và bị chặn khỏi mutation editor kể cả khi gắn nhầm template. Các route view/PDF của instance lịch sử không bị xóa. Registry source chưa có CRUD/import API trong phase chuẩn bị này; `DocumentSourceImportPlanner` là dry-run nội bộ, không ghi DB hoặc Drive.

API tạo Client/Case trả thêm `drive.status` (`ready` hoặc `failed`) sau khi record MySQL đã commit; lỗi Drive không rollback record. `POST /clients/{client}/google-drive/provision` và `POST /case-files/{caseFile}/google-drive/provision` (`case.update`) retry idempotent. Artifact Drive trả `external_file_id`, `url`, `filename`, `uploaded_at`; không trả OAuth token. OAuth admin local dùng `GET /google-drive/oauth/authorize` và callback cố định `GET /google-drive/oauth/callback`, không khả dụng ngoài environment local/testing.

Local/testing có thể đặt `GOOGLE_DRIVE_LOCAL_ROOT_FOLDER_ID` để dùng thư mục Drive riêng; nếu để trống sẽ dùng `GOOGLE_DRIVE_ROOT_FOLDER_ID`. Production luôn bỏ qua override local.

C‑001 v1, renderer `generic_legal_document`, format `html`, vẫn là skeleton lịch sử và không bị sửa. C‑001 v2 là template active mới cho instance chưa được tạo: đây là `参考テンプレート / 事務所承認前`, chỉ mô tả cấu trúc và các placeholder do operator nhập, không phải nội dung được văn phòng phê duyệt. Instance đã tồn tại tiếp tục dùng template version đã pin.

Mỗi phiên bản `approved` là bất biến: PATCH draft và POST review không sửa phiên bản đã approve; POST approve lặp lại trả `422` và giữ nguyên actor/thời gian. Muốn sửa phải POST revision trên phiên bản mới nhất đã approved; API tạo `vN+1` ở trạng thái draft, copy dữ liệu từ approved snapshot và tiếp tục dùng template đã pin. Unique `(case_document_id, version)` cùng khóa transaction ngăn tạo trùng phiên bản.

PDF tạo on-demand bằng mPDF; không lưu binary trong DB hoặc lưu PDF lâu dài. Response `application/pdf`, `Content-Disposition: attachment` có filename ASCII fallback và `filename*` UTF-8; CORS đã expose header này. Frontend dùng Axios có Sanctum token, nhận Blob và tải theo tên backend; chỉ bản approved có nút tải, Drive phụ thuộc capability backend bên dưới. Lỗi nhận JSON không được lưu nhầm thành PDF.

Creation state hỗ trợ thêm `drive: { available: boolean, artifact: { url, filename, uploaded_at } | null }`. available chỉ true khi instance approved, người gọi có case.update, chưa có artifact và backend xác minh destination Shared Drive folder cho phép thêm file. Thiếu write config không gọi Google. Artifact cũ vẫn hiển thị với case.view khi write bị tắt. POST trả `{ drive }` sau khi metadata commit thành công; frontend không đọc env hoặc giả lập thành công. Nút PDF không đổi; nút Drive dùng capability, busy guard và mở link HTTPS Drive bằng noopener/noreferrer.

### Local request diagnostics (2026-10-22)

Chỉ trong `local`/`testing`, `LocalRequestTiming` gắn UUID `X-Request-ID` do server
tạo vào API response đi qua middleware thành công. Request lỗi hoặc chậm từ 1 giây
được ghi vào `storage/logs/local-request-timing.log`; fatal shutdown được ghi best
effort. Chỉ ghi `request_id`, route **template**, method, duration_ms và error_category;
không ghi URL cụ thể, query, SQL, body, user, token hoặc shared logging context.
Ngoài hai environment trên middleware không thêm header/log. Không thay đổi body,
status, authorization hay timeout runtime. Đây là hỗ trợ điều tra, không phải bản
sửa root cause của PHP60s; chưa xác định được caller từ log lịch sử.

### Read projections — performance fixes (2026-10-22)

Không đổi endpoint, schema, permission catalog hoặc response fields. Organization
directory dùng EmployeePolicy `viewPrivateDirectory` một lần mỗi response; cùng
actor-wide explicit PII rule với `viewPrivate` trên Employee chưa soft-delete.
Legacy HR bridge giữ nguyên. Assignment/case visibility dùng các scope cũ theo
batch ID sets chỉ sống trong projection; request kế tiếp đọc grants/lifecycle mới.
Không dùng eager-loaded roles để authorize, không thay mutation authorization.

Workspace eager-load ba quan hệ task-metadata privacy của documents. CaseDocument
ẩn các quan hệ private trước Eloquent serialization (trước đây đã xóa khỏi output
sau serialize); vẫn gọi nguyên kiểm tra `taskMetadataVisibleTo` và redaction cũ.
Query-scaling/full-body/privacy regressions chạy bằng safe runner suite Performance.
Đây là N+1 fixes có bằng chứng, không khẳng định đã sửa PHP60s lịch sử.

## Internal chat Phase 1 — THEMIS_GENERAL

Tất cả endpoint nằm trong nhóm Sanctum + active account + password/MFA hiện hữu. Actor lấy từ session; active Employee/Office là điều kiện eligible, không chia kênh theo Office. Tất cả nhân viên nội bộ eligible dùng chung `THEMIS_GENERAL`. Payload `sender_id`, `user_id`, `employee_id`, `office_id`, `room_id`, `chat_room_id` bị từ chối khi gửi. Không có UI/API chọn kênh.

| Method | Endpoint | Mục đích |
| --- | --- | --- |
| GET | `/api/internal-chat/messages?after_id=&before_id=&limit=` | Mặc định lấy 20 tin gần nhất hoặc 20 tin trước `before_id`. Đồng bộ tin mới qua `after_id` (cho phép 0 khi kênh đang trống). Trả trạng thái chưa đọc, tổng số thành viên và người đã đọc các tin người gọi có quyền xem. Có thể yêu cầu tối đa 50 `receipt_ids[]` mà không tải lại nội dung. Số người đã nhận chỉ trả cho người gửi. |
| POST | `/api/internal-chat/messages` | Gửi JSON `{ text, client_message_id, reply_to_message_id? }` như trước hoặc multipart với các trường đó và `attachments[]`. Có thể gửi riêng tệp. Mỗi tin tối đa 2.000 ký tự và 4 tệp thuộc allowlist PDF, Word, Excel, JPEG, PNG, WebP. Giới hạn 10 MiB mỗi tệp và 20 MiB tổng. Gửi lại cùng UUID cần giữ nguyên nội dung và tệp. |
| GET | `/api/internal-chat/messages/{id}` | Lấy một tin trong kênh để mở trích dẫn hoặc tin ghim nằm ngoài trang hiện tại. Tin đã ẩn với người gọi trả 404. |
| POST | `/api/internal-chat/messages/{id}/translations` | Yêu cầu Gemini dịch tin hiện có với `{ pair }`. Hai lựa chọn là `ja-vi` và `ja-zh` (tiếng Trung giản thể). Trả `translations` đã lưu. Tin đã ẩn, thu hồi hoặc chỉ chứa tệp trả 404. |
| GET | `/api/internal-chat/messages/{id}/attachments/{attachment}` | Tải tệp qua quyền truy cập Chat hiện tại. ID tệp là thứ tự trong tin, bắt đầu từ 1. Tệp của tin đã thu hồi hoặc đã ẩn với người gọi trả 404. API tin nhắn chỉ trả ID, tên, kích thước và MIME của tệp. |
| GET | `/api/internal-chat/messages/{id}/attachments/{attachment}/thumbnail` | Thumbnail JPEG cạnh dài tối đa 512px cho ảnh JPEG/PNG/WebP, tạo theo nhu cầu và cache private. Kiểm tra đầy đủ eligibility/room/ẩn/thu hồi/file gốc trước cả khi dùng cache; không trả đường dẫn kho. Non-image trả 404; ảnh vượt ngân sách decode trả 422; thiếu GD trả 503. File gốc và endpoint download giữ nguyên. |
| PATCH | `/api/internal-chat/messages/{id}/{recall\|pin\|unpin\|hide\|retry}` | Người gửi có thể thu hồi tin của mình hoặc thử dịch lại tin dịch lỗi khi bộ dịch hoạt động. Mọi nhân viên đủ điều kiện dùng Chat đều có thể ghim và bỏ ghim. Ẩn chỉ áp dụng cho tài khoản đang gọi. |
| GET | `/api/internal-chat/pins` | Lấy các tin đang ghim cho thành viên đủ điều kiện. |
| GET | `/api/internal-chat/members?q=` | Gợi ý tối đa 20 nhân viên đủ điều kiện dùng kênh chung, tìm theo tên/kana/mã nhân viên. Chỉ trả user_id, employee_id, name, employee_code và avatar_path. Không trả email hoặc dữ liệu HR riêng tư. Chưa có schema mentions trả 503. |
| GET | `/api/internal-chat/unread` | Trả `unread_count` và `first_unread_id` trong THEMIS_GENERAL. Tin của chính người gọi, tin đã ẩn, đã thu hồi hoặc đã xem không tính vào kết quả. |
| PATCH | `/api/internal-chat/delivered` | Ghi `{ message_id }` sau khi client nhận dữ liệu từ API. Cursor thuộc user hiện tại. |
| PATCH | `/api/internal-chat/read` | Ghi `{ message_id, visible_ids }` khi panel đang mở và tab hiển thị. Server trả `read_cursor`, `unread_count`, `first_unread_id` và `acknowledged_ids`. Tin đã xem ngoài chuỗi liên tục có thể hiện người đọc ngay khi bảng `chat_message_views` đã được tạo. |

Client dùng cùng nút nhảy tới tin chưa đọc đầu tiên và cùng dữ liệu người đọc trên Employee Room và floating Chat. Avatar đánh dấu tin xa nhất đã xem trong lịch sử đang tải, loại trừ người gửi của từng tin. Âm báo thường và quyền thông báo thiết bị được lưu theo tài khoản trong trình duyệt. Tin tag trực tiếp luôn bật âm báo ứng dụng theo quyền và khả năng phát âm của thiết bị. Thông báo hệ thống dùng Service Worker, chỉ hiện nội dung chung và phụ thuộc vào polling khi THEMIS còn chạy.

Gửi tin có thể kèm `mentions: [{ type: "user", user_id, start, end }]` (tối đa 10; multipart dùng `mentions[0][user_id]` và các trường tương ứng). Offset tính bằng UTF-16, đoạn `[start,end)` phải đúng `@` + tên nhân viên hiện tại; server kiểm tra tài khoản/nhân viên/office active, không nhận tên tự khai hoặc loại bot. Nội dung gửi được trim, client điều chỉnh offset trước khi gửi. Response thêm `mentions` gồm các trường trên và `name` snapshot; tin cũ/thu hồi trả `[]`. Gửi lại cùng UUID phải giữ cả mentions. Mỗi người được tag nhận tối đa một notification `chat_mention` trong cùng transaction, loại trừ người gửi; notification không chứa nội dung chat, được lọc lại theo quyền xem tin và trả `chat_message_id` để mở đúng tin. Tag không gọi AI hoặc tự cấp quyền truy cập hồ sơ.

Gửi tin và chọn cặp ngôn ngữ không tạo job dịch. Nút dịch xác thực quyền xem và lưu yêu cầu theo tài khoản, tin nhắn và cặp ngôn ngữ. Máy chủ dùng lại bản dịch hoặc job đang chờ cho cùng tin và cặp ngôn ngữ. Nếu chưa có kết quả dùng lại được, máy chủ đưa ID tin vào hàng đợi `chat-translations`. Danh sách, chi tiết, tin ghim và `translation_updates` chỉ trả bản dịch cho người đã yêu cầu cặp đó. Client có thể gửi tối đa 50 `translation_ids[]` mỗi lượt đồng bộ. Bản dịch JP/VI đã có từ trước cũng được dùng lại khi người xem bấm dịch.

Khi Gemini trả `429`, `408`, `504` hoặc kết nối bị timeout hay gián đoạn, bản dịch vẫn `pending` và tin gốc vẫn hiển thị. Job mới có tối đa sáu lần thử lại, với các khoảng chờ 30 giây, 2 phút, 15 phút, 1 giờ, 4 giờ và 19 giờ. Worker tôn trọng `Retry-After` nếu giá trị này dài hơn lịch trên, tối đa 24 giờ cho mỗi lần chờ. Khi dịch thành công, polling cập nhật bản dịch trên cùng tin nhắn. Nếu hết lượt, trạng thái chuyển sang `failed` và có thể bấm dịch lại. Worker bỏ qua job tự động từ phiên bản cũ.

Dịch mặc định ở chế độ `pending`. Để bật ở môi trường đã duyệt, cấu hình `CHAT_TRANSLATION_PROVIDER=gemini` và `CHAT_TRANSLATION_GEMINI_KEY` riêng ở backend. Trên Windows local, [launcher THEMIS](../README.md#mở-themis-local-trên-windows) khởi động worker cùng ứng dụng. Lệnh chạy worker riêng là `php artisan queue:work database --queue=chat-translations --timeout=25`. Queue database dùng chung connection với bảng Chat và `retry_after` phải lớn hơn 25 giây. Nạp lại worker `chat-translations` sau khi cập nhật source. Job đã được xếp hàng giữ giới hạn trong payload cũ. Các tin lịch sử không được tự động đưa vào hàng đợi.

Receipt kết hợp cursor và các tin riêng lẻ đã được ghi nhận cho từng thành viên hợp lệ. Tin chưa xem vẫn được tính là chưa đọc. Reader chỉ gồm user ID, employee ID, tên hiển thị và avatar. Online dùng cùng ngưỡng 90 giây của Sanctum presence như Employee Room. `delivery_enabled` cho biết hai cột receipt đã có trên database đang kết nối.

Sau migration thao tác tin nhắn, API trả `actions_enabled` và `can_pin`. Client dùng `after_action_id` với `action_cursor` để đồng bộ thu hồi và ghim qua `message_actions`. `reply_to` chứa ID, tên người gửi và đoạn trích ngắn của tin gốc. Tin đã thu hồi vẫn giữ ID nhưng API bỏ nội dung gốc, bản dịch và đoạn trích từ các reply trỏ tới tin đó.

Phase 2 bổ sung `hide_enabled`, `can_recall` và `can_retry_translation`. Sự kiện ẩn chỉ được trả về cho người đã ẩn tin. Thử dịch lại cần trạng thái `failed`, có thời gian chờ 30 giây giữa các lượt và dùng mã lượt thử để bỏ qua kết quả từ job cũ.
## RBAC Phase 1

Khi đã cài đủ danh mục 5 role, `GET /api/organization` trả `main_roles_enabled: true` và `available_roles` gồm đúng ADMIN, LAWYER, LEGAL_ASSISTANT, STAFF và PART_TIME. Trường `assignable` cho biết lựa chọn có phù hợp với role của người đang thao tác. Backend vẫn kiểm tra tài khoản đích, phạm vi và MFA khi lưu.

STAFF có quyền `employee.create` để đăng ký nhân viên qua `POST /api/employees`. Tài khoản mới ở trạng thái chờ kích hoạt và có danh sách role rỗng. Các bản cài đã có role STAFF nhận quyền qua migration `2026_11_11_120000_grant_employee_creation_to_staff.php`.

`PUT /api/employees/{employee}/roles` nhận một `role_ids` như trước. Luồng 5 role yêu cầu MFA step-up `role.assign` ràng buộc `user_id` và `role_id`. ADMIN gán bốn role vận hành. LEGAL_ASSISTANT gán STAFF hoặc PART_TIME và STAFF gán PART_TIME cho tài khoản cấp dưới cùng văn phòng. ADMIN thuộc luồng cấp đặc quyền riêng.

Phê duyệt thường dùng `approval.approve` cùng kiểm tra phạm vi. Tài liệu sinh tự động dùng cùng `LegalFinalizationGate` ở `/creation/approve` và `/creation/reject`. Đường dẫn `/creation/c001/reject` dùng chung handler để tương thích client cũ. Endpoint `/creation/c001/final-decisions` và MFA action `legal.c001.final_approve` đã ngừng hoạt động.

### MFA tự chọn trong Cài đặt

| Endpoint | Hành vi |
| --- | --- |
| `GET /api/mfa/settings` | Trả `enabled` theo trạng thái đã xác nhận và `required` theo chính sách của tài khoản hiện tại. |
| `POST /api/mfa/enrollment/opt-in` | Yêu cầu phiên đăng nhập và mật khẩu hiện tại. Trả challenge `opt_in_enroll` có hạn 5 phút. Hai endpoint `enrollment/start` và `enrollment/confirm` hiện có xử lý challenge này. |
| `POST /api/mfa/disable` | Chỉ dùng cho MFA tự chọn. Yêu cầu step-up `mfa.disable` của chính tài khoản. Thu hồi phiên và mã dự phòng, ghi audit cùng giao dịch. |

MFA khi đăng nhập là tự chọn cho `LAWYER`, `LEGAL_ASSISTANT`, `STAFF` và `PART_TIME`. Đổi sang các role này không kích hoạt MFA. Tài khoản đã xác nhận Authenticator tiếp tục dùng mã khi đăng nhập cho đến khi chính chủ tắt trong Cài đặt. `ADMIN` và tài khoản bootstrap vẫn phải dùng MFA. Người thực hiện thao tác gán role cần step-up theo quy định ở trên, kể cả khi MFA khi đăng nhập là tự chọn đối với role của họ.

## Quản lý lịch sử nhanh — Quick history

Các endpoint dưới đây nằm trong nhóm Sanctum, account.active và password.changed hiện có. Mọi tài khoản đang hoạt động đều có thể tạo lịch sử tên tự nhập; không cần quyền tạo task hoặc sửa hồ sơ.

| Endpoint | Hành vi |
| --- | --- |
| `GET /api/quick-history` | Phân trang tối đa 15 bản ghi theo occurred_at rồi id. Nhận q (tên/nội dung, tối đa 255 ký tự), author_id, from/to và created_from/created_to (YYYY-MM-DD theo múi giờ ứng dụng), sort=newest/oldest, page, per_page (1–15). Trả entries, authors trong phạm vi được xem và pagination. |
| `GET /api/quick-history/clients?q=` | Tối đa 20 gợi ý id/name/name_kana từ khách hàng được xem theo case.view và CaseAccessService. Không có case.view trả danh sách rỗng. |
| `GET /api/quick-history/drive-clients?q=&page_token=&refresh=` | Folder sống trực tiếp dưới root demo v2 do server cấu hình. Trả clients `{id: string, name, name_kana: null}` và next_page_token, 100 folder/trang; tên Drive nguyên văn, cùng quyền active Employee/case.view/feature. Dữ liệu nhẹ, cache server 60 giây theo root/generation/search/cursor; refresh=1 bỏ qua cache. |
| `POST /api/quick-history` | Nhận request_key UUID, client_id tùy chọn hoặc client_name, occurred_at có múi giờ và content tối đa 10.000 ký tự. Trả entry, HTTP 201 khi tạo hoặc 200 khi gửi lại cùng UUID và cùng nội dung. UUID đã dùng cho người/nội dung khác trả 422. |

Từ 2026-12-01, POST thêm `drive_folder_id` nullable (ID Drive, không nhận đồng thời client_id). Khi có ID, backend kiểm tra folder sống, trực tiếp dưới root demo v2, lấy tên và root từ Drive/server để lưu snapshot; client_name gửi lên không quyết định danh tính. `drive_root_id` từ client bị cấm. GET entries trả thêm drive_folder_id/drive_root_id nullable; UI dùng folder ID để mở `/drive-workspace-v2?folder=...`. Entry Drive chỉ hiển thị cho người có case.view khi feature bật và root trùng root hiện tại; không trở thành ghi chú tên tự nhập dù client_id null. Replay cùng UUID kiểm tra nội dung/actor/nguồn liên kết và quyền xem hiện tại, trả bản ghi cũ không cần gọi Drive lại. Đổi root/quyền không làm lộ entry cũ. Endpoint SQL clients và client_id còn giữ cho tương thích; form mới chuyển sang Drive. Tên tự nhập vẫn được lưu riêng, không tạo folder Drive hay Client SQL. Không tự ghép lịch sử cũ theo tên; nội dung Quick History vẫn lưu trong DB, không tạo file hoặc thay đổi Drive.

Picker không còn gọi listing đầy đủ: Drive query chỉ folder còn hoạt động tại root, fields id/name/mimeType/parents/trashed, không đọc metadata root/revision/capability và không tải file. Kiểm tra quyền trước khi đọc cache; không cache lỗi provider. Thao tác app hoàn tất trên mục trực tiếp dưới root đổi generation để làm mới danh sách khách. Frontend tải các trang tên/ID tuần tự sau khi feed sẵn sàng, giữ trong bộ nhớ của trang theo user; tìm mã/tên lọc NFKC/case-insensitive tại máy, không gọi API theo từng phím. 「候補を更新」 gọi refresh=1; kiểm tra folder lúc POST vẫn đọc Drive thật.

Người tạo, mã nhân viên và created_at do server ghi; không nhận các trường này từ người gửi. occurred_at là thời gian sự việc do người dùng chọn, khác với thời gian thêm. Tên tự nhập chỉ tạo lịch sử dùng chung cho các tài khoản đang hoạt động, không tự tạo Client. Lịch sử gắn Client chỉ được đọc/thêm trong phạm vi khách hàng được xem; khách bị xóa không làm lịch sử này trở thành dữ liệu dùng chung. Không có endpoint sửa/xóa trong phiên bản này. Thiếu bảng quick_history_entries trả 503 khi đọc/tạo lịch sử.

## Loại hồ sơ và mã đăng ký — 2026-11-27

GET /api/case-types bổ sung reference_prefix nullable ở các loại cấp gốc. Form 新規案件 hiển thị theo thứ tự H 法テラス, R 労災, KT 交通事故, M 民事, K 刑事, Z 在留申請, T 通訳, KK 解雇.

POST /api/case-files giữ các trường xác thực/phân quyền, classification và client/client_id hiện có. Với loại có prefix (hoặc subtype thuộc loại đó), server cấp reference_number dạng R-001 và title dạng R-001 TÊN KHÁCH HÀNG. Title preview từ frontend không quyết định số; reference_number do request gửi lên bị 422 cả khi tạo và sửa. Prefix có bộ đếm riêng, tối thiểu ba chữ số, sau 999 là 1000. Số được cấp trong transaction tạo client/case/audit bằng khóa bộ đếm. Lỗi DB/audit rollback cả số; lỗi Drive xảy ra sau commit, vẫn giữ hồ sơ và mã.

PUT /api/case-files/{id} không cấp lại mã khi đổi title/loại. Hồ sơ cũ không được backfill hay đổi tên/mã. Loại custom/legacy không có prefix giữ contract title hiện tại. Migration danh mục không tạo quy tắc tài liệu hay tự chọn tài liệu cần thiết.

## Bộ ứng viên thu thập chung cho các loại mới — 2026-11-27

SharedCaseDocumentRuleSeeder đăng ký 78 mã ứng viên duy nhất cho mỗi loại H/M/K/Z/T/KK, từ hợp 55 mục 労災 và 48 mục 交通事故, loại 25 mã trùng. Đây là đầu mục thu thập, không phải file đã upload. POST document-collection/initialize và preview giữ contract/phân quyền hiện có; mọi mục được tạo là 未判定, không tự chuyển sang 必要. Rule R/KT và checklist cũ không bị sửa. Xem [báo cáo và cách áp dụng](features/SHARED_COLLECTION_CANDIDATES.md).

## Thêm tài liệu cần thiết ngoài mẫu — 2026-11-27

POST /api/case-files/{caseFile}/document-collection nhận request_key UUID, document_code (required, max64), title (required, max255), description (nullable, max5000). Mã được trim/chuyển chữ hoa và chỉ nhận `[A-Z0-9][A-Z0-9._-]*`; mã trùng tài liệu nhập tay hoặc tài liệu mẫu trong cùng hồ sơ, kể cả đã xóa mềm, trả 422. Các trường collection_source (nullable, max255), necessity_reason/note (nullable, max5000) vẫn được chấp nhận cho client cũ.

Yêu cầu case.view, CaseFilePolicy::view và operations.add_documents trên đúng hồ sơ có phạm vi ghi. Luật sư/Admin đang hoạt động cần document.create; nhân viên/trợ lý chỉ thêm khi được cấp riêng add_documents qua 担当者. Cờ mặc định tắt; tạo task/sửa tổng quan không tự cấp cờ này. Quyền mới chỉ thêm đầu mục nhập tay required, không cho chọn/bỏ tài liệu mẫu hoặc đổi necessity của tài liệu đã có. Người tạo/quyết định và thời gian do server xác định; mọi trường payload khác bị 422. Schema chưa sẵn sàng thì capability false.

Trả document gồm id/document_code/title/description/created_at/created_by_employee_id/necessity_status/is_template_generated, HTTP 201 khi tạo và 200 khi gửi lại cùng key/payload/actor trong cùng hồ sơ. Khác nội dung/actor hoặc tài liệu đã xóa trả 409. GET collection/detail bổ sung document_code, description, created_by `{id, display_name}`; tìm kiếm hỗ trợ mã/mô tả nhập tay. Ghi CaseDocument + audit cùng transaction, không tạo document_types/rules hoặc task. Tài liệu mới required/not_started/undetermined/unreviewed, không gắn type/rule/template. Upload và giao việc dùng các API chi tiết hiện có. Xem features/MANUAL_REQUIRED_DOCUMENTS.md.

## Demo Drive workspace v2 — 2026-11-30, local

Prefix `/api/drive-workspace-v2`, Sanctum + active account + `case.view`; service yêu cầu Employee active và feature enabled. Owner cho phép mọi nhân viên có quyền module thao tác toàn bộ root demo; không dùng permission document necessity của quy trình cũ. Root chỉ lấy từ server config, mọi ID phải chứng minh là descendant của root qua Drive metadata.

| Method / route | Contract |
| --- | --- |
| GET `/` | `folder_id?`, `page_token?`, `q?` (tên trong folder hiện tại), `trashed?`; trả root_id, folder, breadcrumbs, items, next_page_token, observed_at, can_write; tối đa 100 mục/trang |
| GET `/items/{id}` | `{item}` gồm metadata và capabilities đã lọc bảo vệ |
| GET `/items/{id}/download` | Binary streaming private/no-store/nosniff; Google native yêu cầu mở Drive |
| GET `/history` | `item_id?`, `action?`, `before_id?` (ID nguyên dương); trả `{operations, next_before_id}` mới nhất trước, 10 intent/trang, null khi hết; actor snapshot, before/result và thời gian tạo/cập nhật; chỉ root đang cấu hình |
| POST `/operations` | Multipart: request_key UUID, action, target_id, name?, description?, expected_version?, file?; trả `{item, operation_id}` |

Action: `create_client` (chỉ folder tại root), `create_folder`, `upload`, `rename`, `describe`, `replace`, `trash`, `restore`. Không tạo Client/CaseFile hoặc renumber thư mục cũ. Upload giữ tên file; replace giữ ID/tên, cùng extension và pin revision nhị phân trước khi ghi. Xóa chỉ trash. Từ 2026-12-02, folder có nội dung cũng được chuyển sau khi duyệt đủ cây và chặn mọi mục protected; chỉ PATCH parent, không xóa con riêng. Quét vượt giới hạn hoặc không hoàn tất trả 409 trước ghi. Metadata edits cần expected_version; stale trả 409. File tối đa 20 MiB qua allowlist hiện có; TXT/CSV/JSON UTF-8 không NUL tối đa 1 MiB. root_id/user_id/parents/permissions từ client bị cấm. Không theo shortcut hoặc thay sharing/parent.

Bổ sung local 2026-12-02: `update_client` trên cùng POST operations, nhận các trường client_name/client_name_kana/client_address/client_region/case_prefix cùng expected_version. Chỉ folder khách đã phân loại trực tiếp dưới root, không protected/trash, cần cả canEdit và canRename của Drive. Case prefix phải khớp hiện tại; client_reference do client gửi bị cấm. Một PATCH cập nhật đồng thời tên chuẩn và description, giữ memo, appProperties, ID/parent/sharing và counter. Dùng cùng journal/UUID/reconcile như thao tác khác; history chấp nhận bộ lọc update_client. Item bổ sung customer_info (các trường khách và memo; thiếu dữ liệu giữ chuỗi rỗng) và can_update_client. customer_info đọc từ metadata Drive hiện tại, không dùng snapshot lúc tạo; kana/region có thể lấy từ tên chuẩn khi description thiếu. Không đoán tên thật/địa chỉ từ tên folder. Quyền truy cập module không thay đổi.

History từ 2026-12-01 giữ trường `operations`, bổ sung cursor `next_before_id` và giảm mặc định 50 xuống 10 mục; frontend đã cập nhật. `action` nhận đúng tám action trên. `item_id` phải qua kiểm tra containment Drive, gồm mục trong trash nhưng không qua ancestor đã trash. Với folder, trả lịch sử chính folder và mọi file/folder con (đệ quy), căn cứ ancestry snapshot tại lúc ghi; nhật ký cũ chưa có ancestry dùng parent snapshot và metadata chỉ đọc còn truy cập được. Với file, chỉ trả intent tạo có result.item.id tương ứng và cập nhật target_id trực tiếp. Tạo chưa xác minh chưa có ID con vẫn hiện ở lịch sử folder cha và toàn kho, không gán thành công. Không nhận root khác từ client, không trả request key/hash/marker. Lịch sử chung vẫn giữ bản ghi khi mục bị đổi tên/xóa/move trực tiếp trên Drive; không ghi nhận thao tác trực tiếp bên Drive, chỉ xem hay download.

create_client bắt buộc client_name, client_name_kana, client_address, case_prefix (H/R/KT/M/K/Z/T/KK active). Từ 2026-12-02 nhận thêm client_region nullable tối đa 40 ký tự; bỏ trống thì suy ra từ đầu địa chỉ Nhật, không nhận diện được trả lỗi yêu cầu nhập khu vực. name/client_reference tự truyền bị 422; backend cấp mã root/type dạng R49, tạo tên `フリガナ（地域・案件種別）・顧客コード`, ví dụ `チャン チー クオン（大阪・労災）・R49`; tên gốc/địa chỉ đầy đủ giữ trong description. Các action khác không nhận các trường khách hàng. Rename folder khách đã phân loại trực tiếp dưới root phải giữ mẫu/mã/loại; các mục khác giữ rename thường. GET case_types và item.case_category `{prefix,name,reference}` nullable; reference hiển thị không gạch nối/đệm 0, vẫn đọc tag/mã R-049 cũ. Query case_prefix nhận tám prefix hoặc unclassified ở root. Pagination giữ Drive cursor; trang lọc rỗng có thể còn next_page_token. Đọc/lọc không ghi tag cũ. Xem [quy tắc chung](features/DRIVE_CUSTOMER_NAMING.md).

Một request_key chỉ dùng cho cùng actor/hash/root. Intent unknown/pending được đối chiếu marker, không tự ghi lại; completed trả kết quả cũ. Feature/schema chưa bật trả 503; ngoài root trả 404; mục quy trình cũ được bảo vệ không được sửa. Không có bảo đảm compare-and-swap giữa app và người dùng Drive khi provider không trả ETag. Xem [phạm vi, an toàn và giới hạn](features/DRIVE_WORKSPACE_V2.md).


## Admin password reset preserving employee MFA — local 2026-12-02

PUT /employees/{employee}/password-reset retains permission + verified Admin session + exact fresh step-up, 15-minute one-time temporary handover and session/challenge revocation. Canonical Admin/protected legal targets remain denied. A row in account_mfa alone is not enrollment: confirmed_at=null does not block ordinary reset. Confirmed/decryptable MFA is preserved, not disabled or re-enrolled; confirmed but unusable state returns 409/password_reset_mfa_recovery_required.

For a managed pending handover with confirmed MFA, POST /login with the temporary password returns 202, mfa_required=true, purpose=password_reset_mfa, challenge hex64, expires_in=300, no token/user. The challenge is bound to user/password identity and MFA version, checked against current active status and current unexpired handover at every completion. Effective lifetime is bounded by both challenge and 15-minute handover expiry.

New POST /mfa/password-reset/complete (public pre-auth; same mfa-login throttle) accepts only body challenge, otp, password, password_confirmation. Password: 11..128 characters, uppercase + symbol, confirmed, different from temporary. Reject URL query, bearer/session, client user_id/is_admin/mfa_verified and recovery_code. This purpose cannot be used at /mfa/login or enrollment routes; normal login challenges cannot be used for completion.

Inside the existing administration transaction, verify current handover/identity/MFA version and existing TOTP with anti-replay/account-wide attempt budget; consume challenge + handover, update hash/clear must_change_password, revoke sessions and outstanding challenges, and record required audit administration.mfa_password_reset_completed. Audit failure rolls back password, factor step, challenge and handover consumption. MFA secret/version and recovery codes are retained. Response 200 {password_reset_complete:true,reauthentication_required:true}, no-store/private, no token/user; only a separate new-password + fresh OTP login creates a business session. Existing VerifiedMfaSessions still rejects every forced-change business token. No new tables or migrations for this flow. Frontend/backend must ship together; no push/deploy authorized.
