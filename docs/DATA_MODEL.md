# Dữ liệu, bảo mật và vận hành

## Đồng bộ bản đã duyệt lên Drive

Migration additive `2026_11_28_160000_create_approved_document_exports.php` tạo approved_document_exports, unique case_document_id/FK RESTRICT, status/source_key/external_file_id/synced_at/timestamps. `2026_11_28_161000_add_revision_to_approved_document_exports.php` thêm revision chống worker cũ ghi đè lần duyệt mới. Mapping folder dùng external_storage_locations.location_type=approved_documents_folder. Không backfill nghiệp vụ hay cấp quyền; chỉ áp dụng local. Outbox nằm cùng transaction duyệt, job chạy sau commit; không giữ khóa DB trong lúc gọi Drive, giữ nguyên nguồn/lịch sử. [Chi tiết](features/APPROVED_DOCUMENT_FOLDER.md).

## Bộ tài liệu tham khảo từ vụ tương tự

Migration `2026_11_28_150000_create_case_document_patterns.php` thêm `case_files.document_match_profile` JSON nullable (không fillable qua API sửa hồ sơ chung). `case_document_patterns` lưu snapshot profile/items theo hồ sơ nguồn, loại vụ, nhân viên tạo, tên, request_key/hash, timestamps; unique source/request, FK RESTRICT. Mỗi bộ có 1–100 định nghĩa tài liệu, không binary/file/task/thông tin khách. API không sửa snapshot. Apply thêm/đổi necessity trên case_documents hiện có, audit provenance giữ trong DB nhưng không lộ nguồn riêng qua JSON lịch sử đích. Không bảng tài liệu song song, không backfill, không cấp quyền. Đã áp dụng riêng local, dữ liệu cũ giữ nguyên. Xem [chi tiết](features/CASE_DOCUMENT_PATTERNS.md).

## Ủy quyền thao tác theo hồ sơ

`2026_11_15_120000_create_case_operational_grants.php` thêm bảng `case_operational_grants` với khóa duy nhất
`(case_file_id, user_id)`, FK hồ sơ, tài khoản và nhân viên, cùng ba cờ tạo task, duyệt task và sửa tổng quan.
Khi tài khoản đổi liên kết nhân viên, quyền cũ không còn khớp. Thay đổi toàn bộ danh sách được kiểm tra phiên bản,
khóa hồ sơ và ghi audit trong cùng transaction. Migration không tự cấp quyền cho hồ sơ đang có.

## Yêu cầu đổi email

Migration additive `2026_11_05_120000_create_email_change_requests.php` tạo bảng `email_change_requests`.
UUID định danh yêu cầu, FK User và phiên Sanctum, email đích mã hóa, mã 6 số lưu dưới dạng HMAC ràng buộc UUID,
hash danh tính hiện tại, số lần thử và các mốc hết hạn/đã dùng/thu hồi. Không lưu mã thô trong bảng.
Xóa token đặt FK token_id về null, giữ record đã dùng. Yêu cầu còn hiệu lực phải khớp đúng phiên ban đầu.
Owner đã duyệt và migration đã áp dụng riêng trên employee_management/127.0.0.1:3306.
Postcheck xác nhận thêm đúng một bảng, một ledger row, hai FK và đủ 12 cột. Bảng mới trống,
số lượng Users/Employees giữ nguyên. Chế độ gửi email local dùng log riêng, chưa cấu hình SMTP.

## 通訳管理 Phase 1 — additive migration chưa chạy trên source (2026-11-01)

`2026_11_01_100000_create_interpretation_management.php` thêm2 bảng, không backfill dữ liệu thật:

- `interpreters`: kind employee/external, unique nullable employee_id FK, nullable display_name chỉ cho
  external, active, created_by_user_id, unique registration_key + normalized registration_hash, timestamps.
  Một registry duy nhất; nội bộ lấy full_name từ Employee, không sao chép HR/contact fields.
- `interpretation_requests`: case_file_id/interpreter_id nullable/creator/updater FKs, language/work_type/mode,
  content/location/notes, starts_at/ends_at UTC, status/cancellation_reason, revision, request_key/creation_hash.
  Unique(case,creator,key), indexes case/status/start và interpreter/status/start/end. Không client copy,
  fee/work-record/invoice/finance table trong Phase1. Parent/actor FKs restrict hard delete, không mất lịch sử.
- Lịch sử tái dùng case_activities: event interpretation.*, request ID, actor, before/after status/interpreter/revision;
  không ghi content/notes/fee vào timeline chung. Audit fail rollback mutation.
- 7 permission catalog entries; không thay role_permissions/user_roles, không Admin wildcard/default grant.
- Request cho mass assignment chỉ business fields; trusted identity/state/key chỉ forceFill payload do service dựng.
  Idempotency hashes/keys và actor fields hidden, API whitelist riêng; không serialize HR hoặc finance tự động.

Schema dùng Laravel FK/index/dateTime chuẩn, datetime UTC không lệ thuộc timezone connection. Kiểm tra tiếp theo
đã thực thi migration và race đa connection trên MariaDB10.4.32/InnoDB synthetic tách biệt, ngoài SQLite RAM;
xem features/INTERPRETATION_INTEGRATION_READINESS.md. PostgreSQL/MySQL8 chưa được kiểm trên engine thật.
Writer dùng current/locking reads cho idempotency và reservation để không dùng snapshot cũ sau lock wait
ở InnoDB REPEATABLE READ. Advisory conflict lookup vẫn không khóa và không thay thế kiểm tra tại writer.
Down từ chối rollback tự động vì cần review bảo toàn requests/history/grants. Không blanket migrate/seed
employee_management: lịch sử migration nguồn có operational journal riêng. G6 schema/fixture pin không đổi.

## HOSTING-G6 — Synthetic-only schema inventory (2026-10-29)

71 pinned structural steps plus a fixed synthetic-admission metadata table produce 66 tables/749 columns/99 FKs/
16 C001 triggers on a newly initialized standalone MariaDB10.4.32. Six mixed migrations have dedicated schema-only
copies; credential/role/backfill/rehearsal/retired-table paths are excluded. No migration ledger is fabricated.
Five random-credential fake accounts have only explicit operational grants; no legal/MFA evidence. Backup/restore
checks include schema, row counts, content digests and FK enforcement. Source MySQL is unchanged/not connected.
Remote admission remains blocked; see security/HOSTING_G6_STAGING_PROVISIONING.md for scope and evidence.

## HOSTING-G3 — Controlled local apply (2026-10-29)

Source127.0.0.1:3306/employee_management received exactly8 tables: security_administration_state,
account_action_tokens,account_mfa,authentication_challenges,mfa_recovery_codes,c001_version_provenance,
c001_legal_proofs,c001_legal_decisions. Reviewed lifecycle/B24 columns added to users/personal_access_tokens/state;
existing credential/identity/active/password-change values unchanged. All8 table/index/FK definitions and16 legal
immutability/content triggers match the validated MariaDB engine, ignoring only live AUTO_INCREMENT counters.
No enterprise tables. Ordered explicit inventory lives in backend/database/operations/hosting_g3_small_office.php,
outside migration discovery; no blanket migrate/seed or historical credential migration was run. Existing migrations
ledger was not fabricated; future migration reconciliation needs its own exact inventory before any migrate.

One new catalog permission document.approve_legal and dedicated c001_owner_legal_approver role; exactly one
role-permission edge and one User10/Employee9 membership. All prior roles/permissions/pivots unchanged. Mandatory
offline owner-grant audit has null actor rather than impersonating the Lawyer/Manager. No business/document status
rows changed; MFA/challenge/proof/receipt/provenance rows remain0 at task postcheck. Real enrollment pending.
See security/HOSTING_G3_OPERATIONAL_APPLY.md for fresh independent backup/restore, apply and rollback boundaries.

## C001.4 — Evidence schema independent of dormant enterprise admissions (2026-10-29)

Review-only `create_c001_legal_decisions.php` now requires B24 authentication_challenges and
case_generated_documents, not lawyer_verifications/legal_delegations. No tables are dropped,
altered or applied to source. Existing immutable evidence/content triggers, unique request/
generated/proof constraints, provenance and retained receipts are unchanged. Small-office
proof/receipt contexts bind the explicit legal-permission policy without fabricated enterprise
IDs; required audit accepts the two exact known policy identifiers. Old enterprise contexts
remain supported by their historical policy. Real MFA/lifecycle/evidence prerequisites and
separate approved restore/schema/grant/enrollment/activation gates still apply.
See security/C001_4_SMALL_OFFICE_SIMPLIFICATION.md. C001.3C proposals below remain dormant.

## C001.3C — Additive independent issuer proposal (2026-10-28)

`upgrade_c001_independent_issuers.php`, outside migration discovery, adds
`legal_delegation_issuers`: issuer/admitter User+Employee, exact case, C001 scope,
source/reference/digest, explicit issued/expires/revoked dates. No implicit indefinite admission.
Identity/evidence/scope/validity facts are immutable; revocation cannot be undone and deletion
is blocked. New legal_delegations reference issuer_admission_id (RESTRICT FK). Legacy
issuer_verification_id becomes nullable and retains its old FK for historical evidence;
legacy rows receive no invented admission. INSERT trigger rejects new delegations without
an admission; runtime rejects legacy-only grants. DB nullability supports retention, not fallback.
The proposal guard permits RAM or marked disposable engine validation only. It was applied
only to the existing disposable database; real employee_management schema was not changed.
Proof/receipt/audit bind dedicated issuer admission rather than professional issuer verification.
See security/C001_3C_MANAGER_ISSUER_MODEL.md for constraints, rollback and future apply boundaries.

## C001.3B — New decision metadata; no schema apply (2026-10-28)

New C001 proof/receipt contexts carry server-derived approval_policy, self_approval,
step_up_required=true, step_up_method=TOTP and a self/non-self decision_mode. Required
approval audit/history repeat a strict safe whitelist. Existing receipt proof_id points to
immutable proof/challenge references; OTP values and TOTP secrets are not copied into evidence.
No columns, migrations or real data were changed. Historical proof/receipt rows are not rewritten;
new policy commitments require a new step-up for new decisions. Independent verifier/issuer
structures remain unchanged; real admissions are still empty. See
security/C001_3B_LAWYER_SELF_APPROVAL_POLICY.md for owner supersession and isolated evidence.

## C001.3A — Isolated MariaDB engine evidence (2026-10-28)

C001.2 proposal schema was applied only to a new marked disposable MariaDB database with
synthetic fixtures. Explicit DATETIME(0) issue/expiry/decision/event fields avoid legacy
TIMESTAMP defaults without changing server settings. Delegation lookup uses a short named
index. Source `employee_management` schema/data were not migrated. See
security/C001_3A_MARIADB_ENGINE_VALIDATION.md for actual constraints, triggers and concurrency.

## C001.2 — Review-only additive legal evidence schema (2026-10-28)

`database/proposals/review_operational_c001_authority.php` prepares existing lawyer_verifications
and legal_delegations definitions for separate operational review; no grants/default lifetime.
`review_c001_mfa_prerequisites.php` validates lifecycle/installation prerequisites before reusing
B24 MFA definitions. No real apply is authorized; the wrapper must not bootstrap/repair missing
account lifecycle or Admin state. Its existing installation-id initialization needs separate review.

`create_c001_legal_decisions.php` requires authority + B24 challenge schema before DDL:
- c001_version_provenance: immutable ordered hash chain, exact generated ID, authenticated
  User/Employee, event/content digest, trust marker; missing authenticated creation means incomplete.
- c001_legal_proofs: immutable challenge reference, request key, context/digest, issue/expiry.
  No FK to disposable challenges/tokens, so logout can revoke/delete sessions without erasing evidence.
- c001_legal_decisions: immutable final_approve receipt, unique request/generated/proof identities,
  stable actor/resource/version IDs, proof/context references/digests and decision time. Context
  contains hashes/opaque references, never raw document JSON/professional evidence/PII.

SQLite and C001.3A isolated MariaDB 10.4.32 validation verified trigger branches rejecting evidence UPDATE/DELETE and mutations of
receipt-bound generated rows/artifacts/submissions. Later content needs a new version. Automatic
down refuses evidence destruction. No historical approved row is migrated, certified or rewritten.
All proposal files are outside automatic migrations; only isolated RAM tests executed them here.
Protected issuer permission proposed: document.delegate_legal; absent from catalog/default grants.

## A02.4 — New-case classification, không thay schema (2026-10-27)

Create API normal ghi explicit `case_files.is_confidential=false` và audit metadata
`classification=normal` cùng transaction; không membership. Confidential admission chưa
được duyệt nên API chặn trước ghi. Cột vẫn guarded/hidden, nullable/no default ở database
để các đường chưa phân loại tiếp tục fail-closed. Không đổi19 cases hoặc backfill/schema.

## A02.3 — Local schema đã apply 2026-10-27

Local employee_management hiện có nullable case_files.is_confidential (19 existing rows=false)
và case_memberships (0rows);58tables. Controlled runner đã đăng ký1catalog permission
case.manage_access và1required audit; không thêm role grants hoặc thay pivots/user data.
FK/index/type/default validation PASS trên MariaDB10.4.32. Backup độc lập trên USB được
verify trước apply; không chạy blanket migration/seed hoặc thay production/Railway.

NULL default vẫn giữ để fail-closed cho case mới; chưa có workflow classification admission
vận hành. Các mô tả proposal/preparation chưa apply bên dưới giữ nguyên theo thời điểm lịch sử.

## A02.2 — Proposed schema hardening; chưa apply MySQL

`create_runtime_case_access.php` yêu cầu explicit expected target, dùng `RuntimeCaseAccessSchema`
để fail trước DDL khi pre-existing shape sai. Classification boolean nullable/no default để staging;
19NORMAL chỉ được ghi bởi controlled runner sau approved manifest/backup/maintenance checks.
Không tự backfill từ assignment hoặc tạo grants. `case_memberships.expires_at` nullable: NULL permanent,
timestamp temporary; runtime kiểm tra NULL OR future, revoked_at và exact User/Employee như cũ.

Membership đề xuất có required opaque evidence_ref(80), deny defaults, revision1, unique(case,user),
index(user,revoked,expires). Case/User/Employee/granted_by FKs restrict delete/update để giữ evidence;
granted_by schema nullable nhưng integrity validator từ chối member thiếu issuer, orphan/identity
mismatch/self-issuer. New runtime membership admission chưa triển khai; RAM-only writers không là
quy trình vận hành cho schema mới. FK restrict có thể chặn future hard-delete, cần retention workflow
trước phát hành membership thật. Không sửa migration lịch sử hoặc schema thật trong A02.2.

## A02 runtime schema proposal — 2026-10-26, chưa áp dụng MySQL

Read-only information_schema local xác nhận: case_files chỉ có responsible/creator
employee fields; không is_confidential, case_memberships hoặc case_access_delegations.
Không đọc account/case rows để suy mapping. Assignment không tự trở thành content grant.

`backend/database/proposals/create_runtime_case_access.php` nằm ngoài auto-migration:
thêm nullable is_confidential nếu thiếu và explicit case_memberships nếu chưa có;
identity-bound User+Employee, read/write/confidential booleans, granted_by, expires_at,
revoked_at, revision và timestamps; unique(case,user). Không tạo grant, không tự phân
loại dữ liệu cũ, không TTL mặc định. Unknown/null deny khi schema đã được áp dụng.
Down từ chối tự xóa classifications/grants; rollback dữ liệu cần review riêng.

Đây là local-only proposal được test trên SQLite RAM, KHÔNG chỉ dẫn chạy migrate trên
project DB. Cần approved classification+membership manifest/admission trước rollout;
áp dụng cột nullable khi chưa phân loại sẽ khóa unknown cases. Existing B3.1 guarded
migrations/grant writers không được mở hoặc chuyển sang production bởi thay đổi này.

## C001 registry proposal — chưa chạy trên MySQL

`backend/database/proposals/create_c001_authority.php` không được auto-discover bởi
Laravel migrate; guard trước SQL chỉ cho PHPUnit/SQLite RAM. Hai bảng internal:

- `lawyer_verifications`: subject User/Employee, independent verifier User/Employee,
  source, opaque evidence reference/digest, issued/expiry/revoke, unique supersedes ID.
- `legal_delegations`: subject + issuer identities, exact subject/issuer verification
  IDs, case/document/generated ID/version, final scope, opaque evidence reference/digest,
  issued/expiry/revoke. Không legal grant từ assignment hoặc metadata client.

FK restrict deletion, models guarded toàn bộ; source/evidence hidden, không append
relations lên Employee/User. Required security audit chỉ lưu numeric resource IDs,
không evidence/PII/secrets. Renewal tạo record mới, revoke record cũ trong transaction;
grant tham chiếu record cũ không tự chuyển sang record mới. Chưa có migration/admission
vận hành được duyệt; default policy không tạo verification/delegation thật.

## B3.2 proposed schema — Chỉ PHPUnit SQLite RAM

`2026_10_23_000000_create_rehearsal_review_authorities.php` có sandbox guard trước SQL,
kể cả down; không chạy/deploy nguyên trạng trên MySQL. Hai bảng mới:
`rehearsal_lawyer_verifications` (identity/evidence/independent verifier/expiry/revoke)
và `rehearsal_document_review_grants` (identity/case/document/task/source/file/version/
kind/issuer attestation/expiry/revoke). Guarded models, evidence hidden; không Employee
verified flag, default grants, mapping hay backfill. Chỉ fixtures synthetic admission;
production verification source và final delegation policy còn BLOCKED.
Xem `security/B3_2_DOCUMENT_AUTHORITY_CONTRACT.md`.

## B3.1 proposed additive schema — CHỈ SQLITE RAM

`2026_10_22_000000_create_rehearsal_case_access.php` cố ý từ chối MySQL, non-PHPUnit
và non-memory connection; đây không phải migration production đã được phê duyệt.

- `case_files.is_confidential`: boolean default false trên fixture RAM, hidden và
  không mass assignable/API writable. Không phân loại/backfill hồ sơ thật.
- `case_memberships`: unique `(case_file_id,user_id)`, bound employee_id, read/write/
  confidential-read booleans, granted_by, mandatory expires_at, revoked_at, revision.
  Không auto grant, không seed mapping; models guarded, writer internal có audit.
- `case_access_delegations`: unique case/user, bound employee identity, grantable_scopes,
  approval_ref, expires/revoked. Không là content membership; chỉ trusted synthetic
  fixtures phát hành. approval_ref chưa phải production owner-proof verifier.
- Existing `security_audit_logs` nhận grant/revoke IDs/flags/lease snapshots, không
  case title, tên khách hàng/HR hoặc secrets. Audit failure rollback membership.

Chưa có membership data manifest thật hoặc approved admission/rollback. B2 manifest
không tự cấp case membership. Không chạy file migration này trên project MySQL.

## B2.6 local — Synthetic manifest, không schema change

Không bảng/cột/migration mới. V1 manifest là artifact đối soát giả có source revision,
non-credential expected-before digest, lifecycle/readiness booleans, role/grant refs,
permission deltas/reasons và symbolic approval references. Không export raw PII,
password/hash, token hoặc MFA secret. HR approval registry chỉ nằm trong memory của
PHPUnit, không persisted marker hoặc backfill vào users/roles. Production authority,
legacy PII bridge và account data giữ nguyên. Xem `security/B2_6_ENTITLEMENT_MANIFEST.md`.

## B2.5 local — Không migration/cutover dữ liệu

Giữ roles/user_roles/permissions/role_permissions. Production seeders chỉ thêm missing
permission catalog; không rewrite role metadata, grants, User/Employee, password, MFA
hoặc active state. Default grants fresh installation cần bootstrap/mapping được duyệt
riêng; role rỗng không là lệnh gán Level 2. Ba legacy identity seeders là no-op có
warning. Business masters không đổi; credential migrations/Railway vẫn release-blocked.

Canonical rehearsal chỉ RAM/fake identity, không authority-mode column, schema mới,
persisted approval marker hoặc inventory thật. Legacy Level/columns và default resolver
giữ nguyên. HR reader manifest chưa có dữ liệu thật/approval; không backfill PII grants.
Field/resource comparison không thay ACL chưa có; xem
`security/B2_6_ENTITLEMENT_MANIFEST.md` (proposal, không apply instructions).

## B2.4 additive schema — CHỈ ĐÃ CHẠY TRÊN SQLITE RAM

Migration `2026_10_20_020000_add_administrative_mfa.php` chưa chạy trên MySQL:

- `security_administration_state`: installation_id CSPRNG, bootstrap_user_id
  reservation không cascade, bootstrap_completed_at. Giữ admin_seen/phase/revision cũ.
- `account_mfa`: user_id PK/FK, authenticated-encrypted active/pending secret,
  pending_challenge_id, confirmed_at, version, monotonic last_step, last real MFA
  login/identity fingerprint và recovery_issued_at. Không serialize qua User relations.
- `authentication_challenges`: hashed 256-bit nonce, purpose, user/PAT, identity hash,
  MFA version, action/scope hash, attempts, expires/used/revoked timestamps. PAT FK
  cascade bảo đảm logout không để lại proof dùng được. Setup TTL 15 phút;
  pre-auth/step-up 5 phút. Bootstrap reservation vẫn giữ khi identity bị xóa ngoài app.
- `mfa_recovery_codes`: 10 CSPRNG 128-bit codes, SHA-256 hash-only, used/revoked_at.
  Không có endpoint đọc lại plaintext codes; rotate trong transaction.
- `personal_access_tokens`: server-only mfa_version/mfa_verified_at/mfa_identity_hash;
  missing/stale/expired/revoked/credential-mismatched PAT fail closed.

TOTP secret dùng Laravel Crypt authenticated encryption với application key được
quản lý ngoài source; backup/key rotation/custody production chưa được chứng nhận.
Không sửa credentials/roles/MFA của user hiện hữu trong migration, không backfill
MFA-ready hoặc biến toàn bộ employees thành pending. Không rollback migration thật
hay phục hồi secret/token cũ khi rollback source. Xem báo cáo B2.4 trước mọi rollout.

## Mô hình dữ liệu

```mermaid
erDiagram
    OFFICES ||--o{ DEPARTMENTS : contains
    OFFICES ||--o{ EMPLOYEES : employs
    DEPARTMENTS ||--o{ EMPLOYEES : groups
    EMPLOYEES ||--o| USERS : owns_account
    EMPLOYEES ||--o{ ATTENDANCES : records
    ATTENDANCES ||--o{ WORK_SESSIONS : contains
    EMPLOYEES ||--o{ EMPLOYEE_TASKS : receives
    USERS ||--o{ EMPLOYEE_TASKS : assigns
    USERS ||--o{ SECURITY_AUDIT_LOGS : generates
    EMPLOYEES ||--o{ SECURITY_AUDIT_LOGS : relates_to
```

| Bảng/model | Mục đích và trường đáng chú ý |
| --- | --- |
| `offices` / `Office` | Văn phòng: `office_code` duy nhất, tên, địa chỉ, ảnh phòng, trạng thái. |
| `departments` / `Department` | Phòng ban của office; unique theo cặp `office_id + department_code`. |
| `employees` / `Employee` | Hồ sơ nhân viên: mã duy nhất, tên/kana, nhân khẩu học, office/department, liên hệ, avatar, trạng thái. Dùng soft delete. Avatar mới dùng token ngẫu nhiên `avatar_token` (unique, ẩn khi serialize), `avatar_mime_type`, base64 `avatar_data` (MEDIUMTEXT, ẩn khi serialize) và `avatar_updated_at`; `avatar_path` giữ URL token hóa có version để cache và vẫn tương thích đường dẫn ảnh legacy. Lưu trong DB giúp ảnh tồn tại qua Railway redeploy mà không cần filesystem volume. Mã được backend phát hành bất biến theo office/năm: `TMS-{YY}{NNN}` cho `THEMIS`, `TLW-{YY}{NNN}` cho `CHUKA_LAW`. Migration backfill chuẩn hóa các mã legacy hiện hữu; `users.login_id` chỉ được đồng bộ khi trước đó chính xác là bản sao của mã nhân viên cũ. |
| `employee_code_sequences` / `EmployeeCodeSequence` | Bộ đếm mã nhân viên theo cặp `office_id + sequence_year` (unique). `last_sequence` được khóa trong transaction khi tạo nhân viên để mã mới không trùng và không tái sử dụng sau khi xóa/vô hiệu hóa. |
| `users` / `User` | Tài khoản đăng nhập, liên kết tối đa một employee, role, active, yêu cầu đổi mật khẩu và lần đăng nhập gần nhất. Từ B2.3 local, API tạo user pending cùng Employee, email công việc/login_id=mã nhân viên; random password không công bố, không tự gán Level 2. `activation_required`, `activated_at` và marker nội bộ `pii_requires_explicit` tách pending/new-account PII khỏi HR active. Existing accounts giữ trạng thái/password. Khi gỡ nhân viên qua API, user được vô hiệu hóa và thu hồi phiên cùng lời mời chưa dùng. Employee được soft-delete, còn user được giữ để bảo toàn tham chiếu của chat và lịch sử nghiệp vụ. Password hash và marker PII không serialize. |
| `personal_access_tokens` | Token Sanctum, có thời hạn do AuthController truyền vào khi tạo token. `last_used_at` là nguồn presence hiện có: heartbeat frontend mỗi 30 giây; organization coi user online khi có token chưa hết hạn được dùng trong 90 giây gần nhất. Không dùng attendance để suy đoán tab đang mở. |
| `attendances` / `Attendance` | Một ca làm: employee, ngày, check-in/out, khoảng nghỉ, khoảng ra ngoài/địa điểm và status. Các datetime/date được cast Eloquent. |
| `work_sessions` / `WorkSession` | Công việc theo một attendance: mô tả, bắt đầu/dự kiến/kết thúc và status; index cho `attendance_id + status`. |
| `employee_tasks` / `EmployeeTask` | Việc được giao: người nhận, người giao, mô tả, thời lượng 30/60/120 phút, thời điểm nhận/hoàn tất, `work_session_id`, liên kết nullable `case_document_id` và status theo luồng `pending → accepted → in_progress → completed`. Một task từ mục C「依頼・準備」liên kết đúng một tài liệu; task thủ công giữ `case_document_id` null. |
| `clients` / `Client` | Hồ sơ khách hàng/依頼者: tên, kana, ngày sinh nullable, loại cá nhân/pháp nhân, số điện thoại, email, địa chỉ, quốc tịch và ghi chú. Một client có thể có nhiều `case_files`; dùng soft delete. |
| `client_employments` / `ClientEmployment` | Lịch sử勤務先 one-to-many của client: tên/địa chỉ công ty, điện thoại tùy chọn, trạng thái làm việc, ngày bắt đầu/kết thúc, cờ hiện tại và ghi chú. FK `client_id` cascade delete; index theo client/current/status. |
| `case_custom_sections` / `CaseCustomSection` | Tab nghiệp vụ tự do theo `case_file`: tiêu đề, nội dung ghi chú, thứ tự hiển thị và nhân viên tạo. Dùng cho thông tin phát sinh ngoài ba khu vực mặc định. |
| `case_types` / `CaseType` | Nhóm hồ sơ và subtype theo quan hệ cha-con; case thực tế liên kết vào subtype để chọn đúng checklist. |
| `document_templates`, `document_template_items` | Template tài liệu có version, khoảng hiệu lực, nguồn tham chiếu, thứ tự và mức `required/conditional/optional`. |
| `case_documents` / `CaseDocument` | Mục thu thập/checklist theo hồ sơ; có thể sinh từ template hoặc thêm tự do. Giữ toàn bộ cột legacy (status, file_url, version...), bổ sung các trục necessity/collection/fulfillment/review độc lập ở Phase 1A. |
| `document_types` / `DocumentType` | Master định nghĩa tài liệu: code duy nhất, name_ja/name_vi, description, document_group, version và is_active. Phase 1B cung cấp 78 mã chính thức C/D/W/T/A qua seeder riêng. |
| `case_type_document_rules` / `CaseTypeDocumentRule` | Ứng viên tài liệu theo case type, mục đích/điều kiện/nguồn/đối tượng/kỳ thu thập, tài liệu tiên quyết, ưu tiên, version và hiệu lực. Mặc định conditional, không tự xác định bắt buộc về pháp lý. |
| `document_purposes` / `DocumentPurpose` | Master mục đích xác nhận: code duy nhất, tên Nhật theo tiêu đề nguồn, description nullable, sort_order và is_active. 11 mục chính thức: COMMON, W1–W5, T1–T5. |
| `case_type_document_rule_purposes` | Quan hệ nhiều–nhiều rule ↔ purpose; unique cặp rule/purpose, timestamps. |
| `case_document_purposes` | Quan hệ nhiều–nhiều checklist ↔ purpose, độc lập với rule; unique cặp checklist/purpose, timestamps. |
| `received_documents` / `ReceivedDocument` | File/tài liệu/phiên bản thực nhận theo case: metadata lưu trữ, URL, ngày nhận/hết hạn, bản gốc/bản sao, yêu cầu trả lại và nhân viên đăng ký. Có soft delete. |
| `case_document_received_documents` | Liên kết nhiều–nhiều checklist ↔ file nhận, relationship_type và timestamps; unique cặp case_document_id + received_document_id. |
| `case_parties` / `CaseParty` | 関係先 one-to-many theo案件: gia đình, công ty, đối phương, bảo hiểm, bệnh viện, cảnh sát và các bên phát sinh. Giữ cột liên hệ cũ; thêm loại thực thể/quan hệ/trạng thái, người liên hệ, mã tham chiếu, ngày bắt đầu/kết thúc, cờ hiện tại, `metadata` JSONB và thứ tự. |
| `case_deadlines` / `CaseDeadline` | Hạn lưu trú, nộp hồ sơ, bổ sung, thời hiệu, hạn tài liệu và hạn nội bộ. |
| `case_tasks` / `CaseTask` | Task vận hành gắn với hồ sơ qua `case_file_id`, tài liệu qua nullable `case_document_id`; không có task type/category riêng. Trạng thái: `unaccepted`, `in_progress`, `pending_review`, `changes_requested`, `completed`, `cancelled`; `accepted_at` ghi thời điểm assignee nhận. Normal document-task creation chặn mọi task record cùng cặp case/document, kể cả final/soft-delete, dưới khóa transaction hiện có; không thay schema/unique constraint. |
| `case_task_submissions` / `CaseTaskSubmission` | Version nộp bất biến cho task/tài liệu: source manual hoặc auto-generated, Google Drive ID/URL/file metadata, submitter/time, review status/reviewer/time/reason. Unique `(case_document_id, version)` ngăn ghi đè version; rejected version được giữ. |
| `case_activities` / `CaseActivity` | Timeline: audit bất biến với metadata.history_kind=system; liên lạc cấu trúc dùng metadata.communication, creator/updater user references và optional linked_task_id. metadata.history_attachments giữ UUID và metadata Drive nội bộ, binary ở thư mục lịch sử theo case. Không migration/backfill. Xem frontend/CASE_HISTORY.md. |
| `security_audit_logs` / `SecurityAuditLog` | Nhật ký bất biến theo thời điểm tạo: event/outcome, liên kết user/employee, hash định danh, request metadata. Không có `updated_at`. |
| `cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs`, `sessions`, `password_reset_tokens` | Bảng hạ tầng Laravel. |

Migration giữ lịch sử thay đổi schema, không phải nơi để đặt nghiệp vụ mới. Mọi quan hệ được khai báo trong model; khi thêm cột mới cần đồng thời cập nhật migration, `$fillable`, casts (nếu cần), validation/controller, factory/seeder/test và tài liệu API.

Tạo CaseFile mới luôn bắt đầu với **0 `case_documents`**, kể cả khi case type có template legacy đang hiệu lực. Vòng đời V2 chuẩn là tạo案件 → preview ứng viên (chỉ đọc) → xác nhận → POST initialize → `CaseDocumentChecklistGenerator`; không tự sinh tài liệu hay activity initialize khi tạo案件. Không thay schema/master hoặc reprocess dữ liệu đang có.

`clients` 1—N `client_employments`.勤務先 là hồ sơ của khách hàng, không phải `case_parties` theo từng案件, nên có thể tái sử dụng và chỉnh sửa từ workspace sau khi tạo案件. Popup intake cho phép bỏ qua hoàn toàn hoặc gửi nhiều nơi làm việc; `CaseFileController::store` ghi Client + employment + CaseFile trong cùng transaction. `is_current=true` buộc `end_date=null`; bản ghi quá khứ buộc `is_current=false`. Không tự suy đoán勤務先 từ loại案件 và không bắt buộc dữ liệu này cho quick intake.

Migration `2026_09_17_100000_add_case_intake_and_workspace_fields` chỉ mở rộng các bảng hiện có: `clients.birth_date`; 5 trường tóm tắt sự cố nullable trong `case_files` (`incident_summary`, `occurred_at`, `injury_details`, `incident_location`, `current_status_memo`); và các thuộc tính 関係先 trong `case_parties`. Không tạo bảng mới, không backfill dữ liệu giả và không thay đổi tài liệu/Drive. UI intake hiện tại không gửi勤務先, nhưng API cũ vẫn cho phép `employments` tùy chọn để tương thích ngược.

案件交通事故 tiếp tục dùng cùng bảng `case_parties`: `relation_type=opponent_company` dành cho công ty phía gây tai nạn; thông tin lái xe, xe và quan hệ với tai nạn nằm trong `metadata`. Bảo hiểm phân phía bằng `metadata.insurance_side` (`own`/`opponent`/`other`). Không tạo bảng riêng hay sao chép dữ liệu勤務先.

`document_templates` / `document_template_items` và `CaseDocumentChecklistService` giữ lại ở chế độ deprecated/compatibility-only. Chỉ API áp dụng template legacy tường minh mới sao chép template thành checklist; không còn tự áp dụng trong `CaseFileController::store`. Không thay semantics idempotence/restore hiện có của thao tác legacy hoặc chuyển template sang rule V2.

### 事件類型別資料収集 — Phase 1A (database/model foundation)

`clients` là khách hàng/依頼者; `case_files` là thực thể legal 案件 chuẩn. Phase 1A không thay đổi `matters/tasks`; B2 sau đó đã bỏ hai bảng trên DB local. Migration cleanup `120000` nay được gỡ khỏi chuỗi deploy, nhưng dòng lịch sử local vẫn giữ. Các migration tạo bảng lịch sử không bị squash. Command local riêng chỉ bỏ `tasks` trước `matters` khi cả hai rỗng; không tự chạy trong migrate/seeder. Quy trình DB mới và lưu ý rollback xem [V2_MIGRATION_PATH.md](V2_MIGRATION_PATH.md). `employee_tasks` và cấu trúc `case_tasks` được giữ.

```mermaid
erDiagram
    CLIENTS ||--o{ CASE_FILES : owns
    CLIENTS ||--o{ CLIENT_EMPLOYMENTS : has_history
    CASE_TYPES ||--o{ CASE_FILES : classifies
    CASE_TYPES ||--o{ CASE_TYPE_DOCUMENT_RULES : candidates
    DOCUMENT_TYPES ||--o{ CASE_TYPE_DOCUMENT_RULES : defines
    CASE_FILES ||--o{ CASE_DOCUMENTS : checklist
    CASE_TYPE_DOCUMENT_RULES o|--o{ CASE_DOCUMENTS : optional_origin
    DOCUMENT_TYPES o|--o{ CASE_DOCUMENTS : optional_type
    CASE_FILES ||--o{ RECEIVED_DOCUMENTS : receives
    DOCUMENT_TYPES o|--o{ RECEIVED_DOCUMENTS : optional_type
    CASE_DOCUMENTS ||--o{ CASE_DOCUMENT_RECEIVED_DOCUMENTS : links
    RECEIVED_DOCUMENTS ||--o{ CASE_DOCUMENT_RECEIVED_DOCUMENTS : satisfies
```

Các cột mới của `case_documents` gồm FK nullable `document_type_id`, `case_type_document_rule_id`; ngữ cảnh `target_person`, `collection_source`, `target_period_from/to`, `target_scope`; quyết định cần thiết với lý do, người quyết định và thời điểm; người phụ trách, requested_at, response_deadline, collection_priority và preservation_reason.

| Trục | Mặc định | Giá trị được khai báo trong constants của CaseDocument |
| --- | --- | --- |
| necessity_status | undetermined | undetermined, required, not_required |
| collection_status | not_started | not_started, preparing, requested, partially_received, received, difficult, closed |
| fulfillment_status | undetermined | undetermined, insufficient, satisfied, satisfied_by_alternative |
| review_status | unreviewed | unreviewed, reviewing, reviewed, returned |

Các giá trị dùng varchar để mở rộng về sau; constants là danh sách cho validation ở các phase API tiếp theo, chưa có API mới hoặc state machine. Không có tự động đồng bộ giữa bốn trục này và legacy `status`/`requirement_level`. Một file đã nhận không tự đồng nghĩa đã đủ hay đã kiểm tra. Rule là ứng viên; mặc định `conditional`, priority `normal`, preservation_priority `false`; chưa có cơ chế sinh checklist từ rule mới. `document_group` là metadata tường minh (C/D/W/T/A), không suy ra nghiệp vụ từ prefix của code. Từ Phase 1C-0, nhiều mục đích được gắn vào cùng rule qua pivot, không phải lý do tạo rule trùng cùng case type/document type/version; version chưa có cơ chế tự tăng.

Legacy `case_documents.file_url` tiếp tục phục vụ API/UI cũ. Kiến trúc mới lưu file thực nhận ở `received_documents` và nối qua pivot; không tự chuyển URL cũ, không dual-write. Phase 1A chưa seed master; dữ liệu chính thức được bổ sung riêng ở Phase 1B bên dưới. Một checklist có nhiều file, một file có thể liên kết nhiều checklist. `storage_type` có constants upload/google_drive/external_link; phase này chỉ lưu metadata, không upload, gọi Drive hay kiểm tra nội dung file. Version là số metadata mặc định 1, chưa triển khai lịch sử phiên bản tự động. Trong phase API tiếp theo phải kiểm tra cùng case khi gắn pivot, tính nhất quán document type/rule/case type, điều kiện ngày và quyền của nhân viên; FK hiện chỉ xác minh ID tồn tại.

FK chính của rule dùng RESTRICT khi hard-delete case type/document type; nên vô hiệu hóa master bằng is_active. FK nullable tới rule/type/employee/prerequisite dùng SET NULL để giữ checklist/file khi hard-delete tham chiếu. received_documents.case_file_id và hai FK pivot dùng CASCADE khi hard-delete cha, phù hợp workspace hiện có. Soft-delete case hoặc file không chạy cascade DB; pivot được giữ, quan hệ Eloquent mặc định ẩn file/checklist đã soft-delete và có thể hiện lại khi restore. Không có thao tác xóa storage bên ngoài.

Migration `2026_08_31_100000`–`100400` chỉ thêm schema khi chạy `up`; không sửa/xóa dữ liệu legacy. `down` chỉ tháo phần Phase 1A nhưng sẽ mất dữ liệu mới, vì vậy không rollback trên dữ liệu vận hành nếu chưa backup và được duyệt. Phase này không thay đổi template/API/workspace/AI/approval execution; không tạo collection history, OCR hay rule pháp lý đầy đủ.

### Phase 1B — master tài liệu chính thức

Nguồn: **事件類型別 資料収集マスター**, bản 1.0 ngày 2026-08-30 (`事件類型別-資料収集マスター.docx`). Bản trích dữ liệu và SHA-256 nguồn nằm trong `EmployeeManagement/backend/database/seeders/data/document_type_master_v1.json`. 97 lượt định nghĩa trong nguồn được hợp nhất thành **78 mã duy nhất**: C=4 (chung), D=16 (dùng chung cho lao động/交通事故), W=31 (労災), T=20 (交通事故), A=7 (giấy tờ quyền hạn/thu thập).

Có 18 mã lặp: C-002 xuất hiện 3 lần, D-001–D-014, D-016, D-017 và A-003 xuất hiện 2 lần. Không có xung đột tên; nguồn không định nghĩa D-015 nên không tạo mã này. Tên Nhật giữ nguyên; description giữ nguyên mục đích/điều kiện cùng nhãn chương nguồn, bao gồm các ngữ cảnh khác nhau của cùng mã. Đây chỉ là mô tả, không tự sinh rule, nghĩa vụ bắt buộc hay thời hạn theo case.

Chạy riêng `php artisan db:seed --class=DocumentTypeMasterSeeder` từ backend. Seeder dùng transaction và updateOrCreate theo code, version=1, is_active=true; không xóa mã custom, không truncate. name_vi của bản ghi mới để null; bản dịch đã có trong database được giữ khi seed lại. Trong bản chuẩn bị V2, `DatabaseSeeder` gọi `CleanV2MasterSeeder`, bao gồm master 78 document types và 11 purposes, case types và persona cấu hình. Office/RBAC và template chỉ bootstrap khi danh mục tương ứng rỗng; không seed khách hàng, hồ sơ, nhân viên, tài khoản hay AI demo. Các workspace template/catalog và `case_documents.status/file_url` vẫn giữ.

### Phase 1C-0 — nhiều mục đích cho cùng tài liệu

```mermaid
erDiagram
    DOCUMENT_TYPES ||--o{ CASE_TYPE_DOCUMENT_RULES : defines
    CASE_TYPE_DOCUMENT_RULES }o--o{ DOCUMENT_PURPOSES : purposes
    CASE_DOCUMENTS }o--o{ DOCUMENT_PURPOSES : purposes
```

`CaseTypeDocumentRule.purposes()` và `CaseDocument.purposes()` dùng hai pivot riêng. `DocumentPurpose.rules()`/`caseDocuments()` cung cấp quan hệ ngược để lọc theo mục đích. Cả hai pivot có FK, unique cặp và timestamps; index ngược theo document_purpose_id hỗ trợ lọc. Detach chỉ xóa liên kết, không xóa master. Hard-delete cha xóa pivot bằng cascade; soft-delete checklist giữ liên kết để restore và quan hệ ngược mặc định ẩn checklist đã soft-delete.

**Nhiều mục đích không đồng nghĩa nhiều checklist item.** Định danh logic của rule là `(case_type_id, document_type_id, version)`; seeder/generator ở phase tiếp theo phải hợp nhất mục đích trên cùng định danh. Ví dụ C-002 phục vụ COMMON và W4 vẫn là một mục thu thập khi case, đối tượng, nguồn và phạm vi thu thập giống nhau. Những đối tượng/nguồn/kỳ thu thập khác nhau vẫn có thể cần các item riêng. Phase 1C-0 ghi nhận invariant này nhưng chưa thêm unique vào bảng rule legacy, chưa seed rule và chưa triển khai generator.

Khi có generator sau này, mục đích của rule được sao chép thành liên kết riêng của case item; việc điều chỉnh trên case không được sửa rule master. Hiện không có tự động sao chép/sync, không chuyển dữ liệu từ `purpose_category`, không gắn mục đích vào checklist đang có. `purpose_category` và `applicability_condition` vẫn giữ nguyên cho tương thích; code mới dùng normalized purposes. Yêu cầu tương lai: mỗi case_document hỗ trợ nhiều điều kiện áp dụng (適用条件), tách biệt với nhiều mục đích; phase này chưa tạo condition engine hoặc mô hình điều kiện mới.

`DocumentPurposeSeeder` chạy riêng qua `php artisan db:seed --class=DocumentPurposeSeeder`, updateOrCreate theo code trong transaction; giữ mục custom và description hiện có. Tên Nhật lấy chính xác tiêu đề nguồn v1.0 ngày 2026-08-30, bỏ tiền tố đánh số: COMMON = 事件共通の資料; W1–W5 và T1–T5 giữ tên các tiểu mục tương ứng. Chỉ seed 11 purpose, không gọi DocumentTypeMasterSeeder, không tạo rule hoặc pivot. Ba migration `2026_08_31_110000`–`110200` chỉ tạo bảng mới khi up; 78 document_types và dữ liệu legacy không được sửa.

### Phase 1C — rule master chính thức

`CaseTypeDocumentRuleMasterSeeder` seed 55 rule cho root **労災** và 48 cho root **交通事故**, 107 liên kết purpose. Tất cả là ứng viên `conditional`, không tự sinh `case_documents`, không kế thừa xuống subtype. `CleanV2MasterSeeder` gọi seeder này sau case types/document types/purposes; không thêm khách hàng hay hồ sơ.

Migration `2026_08_31_130000_identify_official_document_rules` bổ sung unique `(case_type_id, document_type_id, version)` và `master_source` nullable. Migration dừng nếu có identity trùng, không tự xóa/gộp. Rule custom mặc định không có dấu nguồn; seeder không nhận quyền sở hữu hay ghi đè rule custom trùng identity mà rollback và báo lỗi. Dấu nguồn chỉ được gán tường minh trong seeder, không thuộc `$fillable`. Rule official seed lại giữ ID; pivot chỉ bổ sung bằng `syncWithoutDetaching`, không gỡ liên kết custom.

Nguồn và điều kiện, 4 rule nhiều purpose, 3 rule bảo toàn chứng cứ, cross-domain W-301–W-304 có điều kiện và giới hạn single prerequisite FK được ghi trong [PHASE_1C_RULE_MASTER.md](PHASE_1C_RULE_MASTER.md). Không tạo FK tiên quyết vô điều kiện từ các phương thức lấy tài liệu có điều kiện. `document_types=78`, `document_purposes=11` không thay đổi.

### Phase 1D-0 — snapshot ngữ cảnh rule theo hồ sơ

Phần này ghi nhận nền tảng tại thời điểm Phase 1D-0; generator backend sau đó đã triển khai ở Phase 1D bên dưới, chưa tự nối vào luồng tạo hồ sơ.

Migration additive `2026_08_31_140000_add_rule_snapshots_to_case_documents` thêm ba cột nullable; không backfill, không tạo checklist hoặc thay đổi rule/master:

| Cột trên `case_documents` | Kiểu | Nguồn sao chép khi Phase 1D triển khai generator sau này |
| --- | --- | --- |
| `rule_version_snapshot` | unsigned integer nullable; Eloquent cast integer | `CaseTypeDocumentRule.version`, độc lập với `case_documents.version` của tài liệu |
| `applicability_condition_snapshot` | text nullable | `CaseTypeDocumentRule.applicability_condition` |
| `rule_source_snapshot` | varchar(100) nullable | `CaseTypeDocumentRule.master_source`, ví dụ `official-document-collection-v1` |

```text
CaseTypeDocumentRule
│
│ snapshot on generation (Phase 1D tương lai, chưa triển khai)
▼
CaseDocument
```

**Master reference = traceability:** `case_type_document_rule_id` tiếp tục tham chiếu rule để truy nguồn; quan hệ `collectionRule` đọc master hiện tại, không phải lịch sử. **Snapshot = historical case context:** các cột snapshot lưu giá trị thuộc hồ sơ tại thời điểm tạo. Không có accessor, observer, trigger hay service đồng bộ lại khi master thay đổi. Xóa rule khiến FK thành null theo quan hệ đã có nhưng không xóa snapshot. Những cột này không phải cơ chế khóa mọi chỉnh sửa; code ở phase sau phải chủ động giữ snapshot khi cập nhật nghiệp vụ.

`rule_source_snapshot` có cơ sở thực tế từ provenance Phase 1C: giữ dấu nguồn ngay cả khi rule đổi provenance hoặc không còn tồn tại. Đây không phải `standard_source` (nơi thu thập) và cũng không phải bản sao toàn bộ nguồn DOCX. Không sao chép purpose sang text/JSON: generator tương lai sẽ gắn các purpose ID vào `case_document_purposes` độc lập; nội dung master purpose vẫn là tham chiếu, không phải snapshot tên mục đích.

Tài liệu nhập tay hoặc dữ liệu trước migration giữ snapshot null, kể cả khi đã có FK rule; không suy ra ngữ cảnh lịch sử từ master hiện tại. Phase này chỉ cho phép lưu snapshot qua model nội bộ và thêm integer cast. API validation, frontend workflow và template engine cũ không đổi. Generator Phase 1D chưa tồn tại và chưa có tự động sao chép purpose/snapshot.

Điều kiện chỉ là hướng dẫn cho luật sư/người vận hành; không suy luận khả năng áp dụng hoặc tự chọn `required`/`not_required`. Mặc định `necessity_status=undetermined` được giữ nguyên. Migration `down` tháo các cột snapshot và sẽ mất nội dung snapshot nếu có; không rollback DB đang dùng nếu chưa có phương án bảo toàn lịch sử.

Kiểm thử: `CaseDocumentRuleSnapshotTest` xác minh nullable, cast, tính độc lập với version tài liệu/master, master đổi/xóa không sửa snapshot và không tự gắn purpose. `CaseDocumentRuleSnapshotMigrationTest` nâng cấp từ trước migration với dữ liệu cũ + 103 rule chính thức, xác minh chỉ thêm ba cột null và giữ nguyên nội dung master/pivot.

Xác minh Phase 1D-0 ngày 2026-08-31: 7 test mới / 104 assertions PASS; toàn bộ backend 192 tests / 1.314 assertions PASS (gồm workspace/API regression); frontend production build PASS với cảnh báo bundle >500 kB đã có. Local `127.0.0.1 / employee_management` đã áp dụng riêng migration bổ sung, không seed/reset: 48 bảng / 56 migration rows, master giữ nguyên checksum và số lượng 78/11/103/107; clients/case_files/case_documents đều 0. Ngoài lịch sử migration, nội dung mọi bảng giữ nguyên; MySQL xác nhận unsigned integer/text/varchar(100), cả ba nullable. Không triển khai generator hoặc deploy.

### Phase 1D — generator backend (gọi tường minh)

`CaseDocumentChecklistGenerator::generateForCase(CaseFile)` chạy trong transaction và khóa CaseFile bằng `FOR UPDATE`; đọc lại case type hiện tại, duyệt lineage với phát hiện cycle/missing parent. Rule active và hiệu lực tại `today()` được chọn: version cao nhất hợp lệ tại mỗi cấp, cấp gần nhất thắng metadata, union purpose của các rule thắng ở từng cấp. Một candidate tự động cho mỗi document type; không thêm global unique hay migration mới.

Item mới giữ `necessity_status=undetermined` và ba trục mặc định khác; snapshot version/condition/master_source và sao chép purpose vào pivot độc lập. `standard_source/standard_target_person` là gợi ý nguồn/đối tượng; `standard_period_rule` là mô tả `target_scope`, không chuyển thành ngày. Priority được giữ, không tự tạo preservation reason.

Generator không bao giờ cập nhật/sync/restore item đã có, kể cả quyết định cần/không cần, snapshot, purpose, các trục trạng thái và soft-delete. Item mới chỉ được thêm nếu chưa có candidate generated cùng document/rule; manual item cùng loại vẫn hợp lệ khi nguồn/đối tượng/kỳ/phạm vi khác. Chỉ skip manual duplicate có ngữ cảnh khớp hẹp, không tự chuyển manual thành generated.

Service là application action riêng, không tự gọi trong `CaseFileController::store`. Patch trước C0 cũng đã gỡ tự áp dụng template legacy khỏi store; cả hai engine chỉ chạy qua thao tác tường minh. Không tự reconcile khi đổi loại hồ sơ. Chi tiết precedence, hạn chế duplicate/locking và kiểm chứng tại Phase 1D **213 tests / 1.465 assertions** ở [PHASE_1D_CHECKLIST_GENERATOR.md](PHASE_1D_CHECKLIST_GENERATOR.md).

### Phase 1E-A0 — acquisition result, method and case-level preservation

Migration `2026_08_31_150000_add_collection_workflow_fields_to_case_documents.php` chỉ bổ sung ba cột: `collection_result` varchar(30) nullable, `collection_method` text nullable và `preservation_priority` boolean **NOT NULL default false**. Dữ liệu cũ nhận null/false từ schema, không backfill quyết định từ legacy status, priority, tên tài liệu hoặc master hiện tại. `preservation_reason` hiện có giữ nguyên.

| Trường | Ý nghĩa độc lập |
| --- | --- |
| `collection_status` | Tiến độ công việc thu thập / 取得作業 |
| `collection_result` | Kết quả ngoại lệ / 結果・例外理由; null = chưa ghi nhận kết quả ngoại lệ |
| `collection_method` | Cách thu thập / 取得方法; mô tả text tự do, không enum, không thay cho nguồn hay phạm vi |
| `collection_priority` | Ưu tiên xử lý công việc: low/normal/high/critical |
| `preservation_priority` | Cờ ưu tiên bảo toàn do nguy cơ chứng cứ biến mất hoặc thay đổi; không suy ra từ collection_priority |
| `preservation_reason` | Giải thích vì sao cần bảo toàn chứng cứ; không tự sinh |

`CaseDocument::COLLECTION_RESULTS` định nghĩa hợp đồng mã nội bộ:

| Mã | Hiển thị |
| --- | --- |
| `not_exist` | 不存在 |
| `not_disclosed` | 不開示 |
| `partially_disclosed` | 一部不開示 |
| `custodian_unknown` | 保管先不明 |
| `other` | その他 |

Đây là varchar với constants dành cho validation, không phải DB enum hay model validator. Test kiểm chứng hợp đồng `nullable` + `Rule::in(CaseDocument::COLLECTION_RESULTS)`; API validation mới chưa triển khai ở A0. Model cho phép lưu ba trường theo fillable nội bộ hiện có và cast `preservation_priority` thành boolean. Allowlist của API cũ và các bảo vệ provenance/identity không thay đổi.

`collection_status=closed`, `collection_result=not_exist`, `necessity_status=required` là tổ hợp hợp lệ. `necessity_status=not_required` cùng `collection_result=null` cũng hợp lệ. Không tự đồng bộ giữa các chiều này.

Khi generator tạo **item mới**, `preservation_priority` sao chép trực tiếp từ **primary rule đã chọn** (cấp gần nhất, version hiệu lực cao nhất tại cấp đó), không hợp nhất cờ từ ancestor, không suy từ tên hoặc `priority_default`. `preservation_reason` vẫn null, result/method cũng null. Cờ trên CaseDocument là dữ liệu theo hồ sơ: chạy lại generator hoặc đổi master/version không ghi đè item hiện có, kể cả nhân viên đã bật/tắt cờ. Master chỉ ảnh hưởng item tạo mới; không thêm observer/reconciliation/API/frontend workflow trong phase này.

Xác minh A0 ngày 2026-08-31: nhóm model/migration/generator **33 tests / 346 assertions PASS**; toàn bộ backend **225 tests / 1.657 assertions PASS**; frontend production build PASS (cảnh báo bundle >500 kB đã có). Local `127.0.0.1 / employee_management` chỉ chạy migration 150000, không reset/seed/generate: master giữ nguyên checksum và counts 78/11/103/107; clients/case_files/case_documents = 0/0/0. Mọi bảng ngoài lịch sử migration giữ nguyên nội dung; MySQL xác nhận varchar(30)/text nullable và tinyint(1) NOT NULL default 0. Không deploy hoặc triển khai Phase 1E-A API.

### Phase 1E-A — API vận hành collection

Phase 1E-A sử dụng schema A0 hiện có, không migration/seed mới. Endpoint collection cho phép cập nhật các trục nghiệp vụ độc lập, source/method/period, assignee/deadline và preservation theo hồ sơ; không sửa master, snapshot, legacy status/file_url hoặc pivot. Khi quyết định necessity đổi, actor/time do server ghi; trở về undetermined xóa reason/actor/time hiện tại nhưng lịch sử before/after trong `case_activities` vẫn còn. `CaseWorkspaceAuditService` chạy cùng transaction với PATCH và lỗi history làm rollback toàn bộ. Rule generator vẫn chỉ là action tường minh, không nối vào endpoint hoặc tạo case. Xem [API.md](API.md#v2-資料収集--phase-1e-a) cho contract/validation và giới hạn quyền CaseWorkspace hiện có.

### Phase 1E-B — explicit checklist initialization

Không schema/master/seed mới. Preview chỉ đọc shared plan; POST initialize tạo riêng những candidate còn thiếu bằng generator, copy snapshots/purposes và giữ necessity undetermined. Activity `document_collection_initialized` (metadata event, activity_type note/internal theo convention) ghi số candidate/mới tạo và actor cùng transaction; no-op không ghi activity. Existing/soft-deleted/manual/template data không tự migrate, sửa hoặc restore. Master mới chỉ thêm candidate thiếu khi người vận hành POST lại. Không tự gọi khi tạo CaseFile; chi tiết count coexistence, warning và limitation cross-domain xem [API.md](API.md#v2-checklist-initialization--phase-1e-b).

## Excel

`AttendanceExcelService` ghi workbook vận hành dùng chung tại `storage/app/attendance/attendance.xlsx` với sheet chấm công và sheet work session. Mọi lần tạo/cập nhật attendance hay work session đều cố đồng bộ workbook; lỗi Excel chỉ ghi warning, không làm hỏng nghiệp vụ chính.

`PersonalAttendanceReportService` khác với workbook trên: nó dựng một file trong bộ nhớ và chỉ stream các record của người đang đăng nhập. Tên file có employee code đã được lọc ký tự an toàn. Nội dung text được xử lý để không biến dữ liệu người dùng thành Excel formula.

### 在留申請進捗管理 (Phase 1)

Không có bảng MySQL nào cho dữ liệu 在留申請 trong Phase 1. Workbook Excel cấu hình trên Google Drive là source of truth và chỉ được tải đọc tạm thời để tạo response API. Dữ liệu không được import, chỉnh sửa hay lưu cache lâu dài vào database. Khi có các sheet `本人情報`, `資料管理`, `請求関係`, dữ liệu được ghép read-only theo `案件ID`; `メッセージリンク` chỉ được trả về khi là URL HTTPS thuộc Messenger/Facebook để tránh liên kết không an toàn từ workbook.

## Bảo mật hiện có

Security B2.3 additive `2026_10_20_010000_add_secure_account_activation`: DB defaults
activation_required=false, activated_at=null, pii_requires_explicit=false để bảo toàn
legacy rows (không coi default=false là bằng chứng HR approval). New Eloquent User
defaults pending/explicit-PII; lifecycle flags không fillable. Pending model creation
thay caller password bằng CSPRNG secret/hash không tiết lộ, legacy role employee; không
grant role/pivot. Factory state false chỉ để dựng existing-user fixtures trong tests.

`account_action_tokens`: user_id FK cascade, purpose, unique SHA256 token_hash, nullable
issued_by FK set-null, subject_email_hash + subject_identity_hash(user/email/login/employee),
issued/expires/used/revoked timestamps. Không plaintext token. Service khóa guard→user→
Employee→token; compare-and-set consume, account update/session revocation/required audit
atomic. Timestamps 24h khi issue; generic invalid response. Normal model lifecycle
email/login/profile change, disable/resign/delete revoke unused invites; bind check và
active/pending request checks vẫn là backstop. Raw SQL/quiet writes không phải lifecycle
authorization API, cần operational controls và không được dùng để re-enable old invitations.

Migration chỉ chạy SQLite RAM. Credential restoration 2026_08_26_130000 có thể chạy
trước additive schema: **RELEASE BLOCKER** nếu chưa được đối soát. Không sửa/mark/rollback
migration lịch sử hoặc kiểm kê MySQL thật. Activation không khắc phục credential cũ,
seeder restoration, MFA/bootstrap/recovery hoặc legacy HR mapping còn BLOCKED.

Security B2.2 thêm migration additive `2026_10_20_000000_create_security_administration_state`:
singleton id=1, phase=`preparation`, admin_seen=false, revision=0. Đây là lock anchor và
lost-admin marker, **không** chuyển authority mode, grant roles, tạo user hoặc thêm
activation/MFA boolean. Guard giữ row lock/update revision trong mutation transaction.
Migration chỉ được chạy trong SQLite RAM khi kiểm thử; chưa chạy trên MySQL dự án.
Tái dùng security_audit_logs: required admin events chứa actor/target IDs, before/after
role/permission allowlist, affected-user count và scope/revision, không password/hash/
token/PII. Actor IDs giữ thêm trong metadata để không mất dấu khi FK nullable bị clear.
Model audit cấm update/delete (kể cả quiet path); không có API sửa/xóa audit. Raw/bulk DB
writes và retention/operator controls nằm ngoài PHP model enforcement. Tại mốc B2.2
activation/token/MFA schema chưa có; B2.3 bổ sung activation ở trên, không MFA và không
chạy/đổi credential migrations lịch sử hoặc production seeders.

Security Phase 2 không đổi schema: User/Employee events thu hồi personal_access_tokens
và database sessions khi user bị disable/xóa hoặc Employee ngừng active/soft-delete.
Middleware đọc lại trạng thái mỗi request, chặn cả stale bearer/session auth; restore
không phục hồi token cũ. Không reset mật khẩu hoặc backfill tài khoản. SEC-03
(mật khẩu khởi tạo chung và migration credential lịch sử) vẫn chờ quyết định onboarding,
không được coi là đã khắc phục chỉ nhờ active-account guard.

- Task privacy: `users.employee_id` liên kết người được giao, không dùng User ID làm assignee. Level 1–3 chỉ xem task của chính mình; `task.view_all` ở Level 4/5 không bỏ qua case middleware. `TaskVisibility` dùng chung cho task hồ sơ, employee task và current-work metadata. Từ 2026-10-09, collection resource công bố document progress/assignee/deadline/file theo `case.view`; private task descriptions/raw task records vẫn bị lọc. Bản ghi task/audit không bị xóa. File audit events được xem theo case; các task events private khác vẫn giữ scope cũ.

### Collected-file review storage (2026-10-09)

Migration additive `2026_10_09_100000_add_collected_file_review` thêm `review_status`
(nullable cho legacy), `reviewed_by` (nullable FK User), `reviewed_at`, `review_reason`,
`review_detail` vào ReceivedDocument. CaseTaskSubmission thêm nullable FK
`received_document_id` (restrict delete) và `review_reason`/`review_detail`; `review_note`
giữ text tương thích cho Task drawer. Các review status là pending_review/approved/rejected;
manual approved hiển thị 確認済み, không phải generated approval.

Registration dưới case lock chọn max version từ submissions/generated/received + 1,
kể cả received soft-deleted; local file luôn có path mới. Linked task dùng submission
hiện có, không nhân bản bytes và không đổi Drive upload pipeline. Review ghi actor/time
server-side, giữ các version cũ và audit trong `case_activities`. Physical `returned_at`
không bị dùng cho file-review return; API returned/confirmed aliases lấy từ reviewed fields.
Legacy files không được backfill confirmed actor/time hoặc upload audit. Migration chưa
được chạy trên DB vận hành trong task này; chỉ chạy trong SQLite test fixtures.
- Task workflow: `task.manage` và `task.review` chỉ ở Level 4/5; Level 1–3 giữ `task.update` để accept/submit task của mình. Generic PATCH không nhận status. Review khóa task + submission và chỉ chấp nhận version pending mới nhất. Migration additive `2026_10_07_090000` ánh xạ status legacy `pending → unaccepted`, thêm `accepted_at` và bảng submission; không xóa dữ liệu hiện hữu.

- Sanctum bearer token bảo vệ toàn bộ API ngoài `POST /login`.
- Backend xác định employee từ token, không tin `employee_id` hay tên gửi từ client; attendance và work session luôn kiểm tra ownership.
- Login chặn account không active hoặc employee profile không active, có throttle 5/phút; API đã xác thực throttle 60/phút.
- Tài khoản dùng mật khẩu tạm thời bị chặn khỏi API nghiệp vụ cho đến khi đổi mật khẩu. Đổi mật khẩu thu hồi toàn bộ Sanctum token và bắt đăng nhập lại.
- Seeder tài khoản nhân viên chỉ chạy ở `local/testing`. Nếu một dữ liệu seed cũ vẫn dùng mật khẩu tạm, tài khoản chỉ được phép đăng nhập để đổi mật khẩu; middleware chặn mọi API nghiệp vụ cho đến khi đổi xong.
- CORS allowlist từ `FRONTEND_URL`, `http://localhost:5173` và GitHub Pages; không dùng credential cookie.
- API có `Cache-Control: no-store, private`, CSP `default-src 'none'`, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, Permissions Policy và HSTS khi production + HTTPS.
- `SecurityAuditLogger` băm định danh bằng `APP_KEY`, loại bỏ metadata có các từ khóa authorization/cookie/password/secret/token, và fail-open để audit không làm gián đoạn app.
- Sự kiện 401/403/429 được deduplicate trong cache một phút để tránh spam log.

## Application releases

`app_releases` lưu lịch sử phát hành ứng dụng nội bộ và là source of truth thay cho version hardcode trong React.

| Cột | Ý nghĩa |
| --- | --- |
| `version`, `major`, `minor`, `patch` | Semantic version duy nhất; unique cả chuỗi và bộ ba số. |
| `codename`, `release_type`, `title` | Codename hiện tại, loại patch/minor/major và tiêu đề hiển thị. |
| `release_notes` | JSON có các category `ui`, `new_features`, `improvements`, `bug_fixes`. |
| `released_at`, `released_by`, `status` | Thời điểm, user phát hành nullable và trạng thái `released`. |
| `environment`, `build_sha`, `build_number`, `build_date` | Metadata build tách khỏi semantic release; SHA/number là tùy chọn. |

Migration khởi tạo đúng release lịch sử `0.11.0 — KAI`, không tạo tài khoản Developer và không gán quyền cho user. Hai permission Developer phải đi qua role explicit; super-admin bypass không áp dụng cho chúng.

## Biến môi trường cần thiết

| Biến | Ứng dụng | Ý nghĩa |
| --- | --- | --- |
| `APP_KEY` | Backend | Khóa Laravel; cũng là secret khi HMAC định danh audit. Không được lộ hoặc thay đổi tùy tiện ở production. |
| `APP_ENV`, `APP_DEBUG`, `APP_URL` | Backend | Môi trường, mức debug và URL public của API. Production phải `APP_DEBUG=false`. |
| `APP_BUILD_SHA`, `APP_BUILD_NUMBER`, `APP_BUILD_DATE` | Backend | Metadata build tùy chọn do pipeline deploy cung cấp; thao tác publish release không tự giả lập các giá trị này. |
| `DB_*` | Backend | Driver, máy chủ, database, user và password của cơ sở dữ liệu. |
| `FRONTEND_URL` | Backend | Origin frontend production được phép CORS. |
| `FILESYSTEM_DISK` | Backend | Disk mặc định Laravel; Excel vận hành đang dùng storage local của ứng dụng. |
| `GOOGLE_DRIVE_DOCUMENT_SOURCES_FOLDER_ID` | Backend | Folder Drive riêng cho nguồn master; không dùng folder artifact `Client/Case/作成書類`. |
| `VITE_BACKEND_URL` | Frontend | Gốc backend, ví dụ `https://api.example.com`; được ghép thêm `/api` nếu không đặt `VITE_API_URL`. |
| `VITE_API_URL` | Frontend | URL API đầy đủ; ưu tiên hơn `VITE_BACKEND_URL`, ví dụ `https://api.example.com/api`. |

Biến `VITE_*` được nhúng vào bundle tại thời điểm build, nên không đặt secret trong chúng. Sau khi thêm/sửa biến Vite cần chạy lại build/dev server.

## Lệnh vận hành

```powershell
# Backend
Set-Location EmployeeManagement/backend
php artisan migrate --seed
php artisan test
php artisan config:clear

# Khôi phục tài khoản đã bị vô hiệu hóa do còn mật khẩu seed mặc định.
# Mật khẩu được nhập ẩn và không xuất hiện trong shell history.
php artisan themis:user-password TM001 --activate

# Frontend
Set-Location ../frontend
npm run lint
npm run build
npm run preview
```

`composer test` cũng xóa config cache trước khi chạy PHPUnit. `railway.json` chạy migration rồi seeder trước deploy; production seeder chỉ tạo dữ liệu nền như office, role, persona và case type, không tạo tài khoản đăng nhập. Cấu hình service Railway phải dùng working directory có `artisan` (hiện là `EmployeeManagement/backend`).

## Bộ kiểm thử

| Nhóm test | Phạm vi |
| --- | --- |
| `AuthTokenTest`, `AttendanceAuthorizationTest`, `AttendanceProfileTest` | Token, profile hiển thị, ownership và dữ liệu attendance cũ. |
| `AttendanceOutsideStatusTest`, `WorkSessionTest` | Chuyển trạng thái ngoài văn phòng, quy tắc thời gian và vòng đời work session. |
| `PersonalAttendanceReportTest`, `AttendanceExcelServiceTest` | Cô lập dữ liệu báo cáo cá nhân, chống Excel formula injection và layout workbook. |
| `ApiSecurityTest`, `SecurityAuditLogTest` | CORS, security header, rate limit, audit và lọc dữ liệu nhạy cảm. |
| `PasswordSecurityTest` | Bắt buộc đổi mật khẩu, thu hồi token, khóa credential seed cũ và lệnh khôi phục tài khoản. |
| `CaseCollectionFoundationTest`, `CaseCollectionMigrationTest` | Phase 1A: master/rule, trạng thái độc lập, FK, pivot nhiều–nhiều và soft delete; nâng cấp có dữ liệu legacy bằng migrate additive trên SQLite :memory:, không tự chuyển file_url. |
| `CaseDocumentTest`, `CaseWorkspaceApiTest`, `CaseFileApiTest` | Hồi quy API tài liệu, workspace/template, khách hàng và hồ sơ hiện có. |
| `DocumentTypeMasterSeederTest` | Phase 1B: đủ 78 mã nguồn, phân nhóm, tên đại diện, mã lặp/unique, seed lặp an toàn, giữ bản dịch/mã custom và dữ liệu legacy. |
| `DocumentPurposeTest` | Phase 1C-0: 11 purpose, seed lặp, quan hệ nhiều–nhiều độc lập, unique/FK, detach/soft delete và bảo toàn 78 document_types/dữ liệu cũ. |

Khi sửa API hoặc schema, hãy thêm test vào đúng nhóm và chạy toàn bộ `php artisan test` trước khi deploy.

## Generic generated documents

`document_templates`/`document_template_items` hiện hữu tiếp tục là checklist template theo loại案件. Nội dung sinh văn bản dùng miền riêng để không thay đổi ý nghĩa của checklist:

- `document_types` 1—N `document_generation_templates`: versioned reusable generation template. Unique `(document_type_id, version)`; `field_schema` là JSON, `template_body` là skeleton/template content, `is_active` quyết định khả năng tạo mới.
- `case_documents` 1—N `case_generated_documents`: mỗi row là một phiên bản văn bản của đúng checklist item. `version` tăng tuần tự và unique cùng `case_document_id`; quan hệ compatibility `generatedDocument` luôn trỏ phiên bản mới nhất. Mỗi phiên bản pin `document_generation_template_id`, nên template version mới không thay đổi lịch sử.
- `case_generated_documents.draft_data`: dữ liệu chỉnh sửa theo field schema.
- `case_generated_documents.success_fee_percentage`: tỷ lệ thành công của C‑001, decimal nullable để không ảnh hưởng document generic; giá trị được lưu cùng instance và audit khi thay đổi.
- `approved_data`, `approved_at`, `approved_by`: snapshot tại lần approve duy nhất của từng phiên bản và user thực hiện. Phiên bản approved là bất biến; revision tạo row phiên bản mới từ snapshot, không reopen hoặc sửa row cũ. Thay đổi Client/CaseFile sau đó không tự cập nhật snapshot lịch sử.
- `workflow_status`: `draft`, `review`, `approved`; trạng thái `not_created` được biểu diễn bằng việc chưa có instance. Đây là workflow độc lập với necessity/collection/fulfillment/review trên `case_documents`.

C‑001 template v1 và v2 được seed idempotent bằng stable code `C-001`; seeder không tạo thêm document master và không sửa v1. Template v2 là reference template (`参考テンプレート / 事務所承認前`), không phải version tài liệu khách hàng. Workflow C‑001 chính thức chỉ map ba giá trị: `clients.name`, `clients.address` và `case_generated_documents.success_fee_percentage`; tên/địa chỉ luôn được đọc lại từ Case DB, còn operator chỉ chọn mức phí 20/22/24% hoặc giá trị custom hợp lệ. Không đưa các field generic về phạm vi hay điều khoản khác vào C‑001.

Generation template được coi là published khi insert: Eloquent chặn sửa document_type_id/version/renderer_type/format/template_body/field_schema của version đã tồn tại; thay nội dung cần version mới. Có thể bật/tắt is_active mà không ảnh hưởng instance đã pin. Seeder chỉ firstOrCreate, không ghi đè hoặc kích hoạt lại v1 hiện hữu. Đây là bảo vệ tầng ứng dụng, không phải DB trigger: raw SQL/query-builder bulk update vẫn có thể bypass, không được dùng để chỉnh published template. Tên/code hiển thị vẫn lấy từ document_types; chưa snapshot master metadata hoặc renderer implementation để tái tạo pixel-identical dài hạn.

`generated_document_artifacts` lưu kết quả đã được Google Drive xác nhận: FK case_generated_document_id (restrict delete), artifact_type, storage_provider, external_file_id/url, filename, mime_type, checksum SHA-256 nullable, uploaded_by (user nullable), uploaded_at và timestamps. Luồng PDF generic dùng artifact `pdf`; mỗi version C‑001 chính thức dùng một cặp `source_workbook` (XLSX nguồn đã chốt) và `pdf` (bản xem/in chính), đều nằm trong `作成書類` và không trỏ tới master. Một instance C‑001 chưa có đủ cặp này là working draft, chưa phải version chính thức; danh sách lịch sử chỉ công bố instance có đủ hai artifact. Unique (instance, artifact_type, storage_provider) giữ xác nhận lặp lại idempotent, còn appProperties key có version và loại artifact bảo đảm mỗi v1/v2/v3 dùng file riêng và không ghi đè lịch sử. Không duplicate case_file_id hoặc binary trong MySQL. `CaseGeneratedDocument::artifacts` là hasMany, artifact liên kết instance và uploader. `received_documents` tiếp tục biểu diễn tài liệu nhận vào, không bị dùng sai cho output. Không cần migration mới vì schema hiện tại đã hỗ trợ nhiều loại artifact trên cùng instance.

`external_storage_locations` là mapping generic cho folder ngoài hệ thống: provider, entity_type/entity_id, location_type, external_folder_id/url, display_name và timestamps. Unique `(provider, entity_type, entity_id, location_type)` bảo đảm mỗi Client/Case/location chỉ có một mapping. Bảng không dùng FK đa hình để vẫn hỗ trợ system root (`entity_type=system`, `entity_id=0`). Migration additive `2026_09_07_100000_create_external_storage_locations_table` đã chạy trên MySQL local; không thay đổi dữ liệu Client/Case lịch sử.

## Document source registry

Migration `2026_09_08_110000_create_document_source_registry.php` bổ sung `document_types.handling_type` nullable/indexed và bảng `document_source_files`. Các handling type hợp lệ là `office_generated`, `collected`, `official_form`, `reference_only`; null giữ nghĩa chưa phân loại để không tạo dữ liệu giả cho master chưa được audit.

| Cột `document_source_files` | Ý nghĩa |
| --- | --- |
| `document_type_id` | FK tới stable document master; restrict delete |
| `source_version`, `source_kind` | Phiên bản nguồn và loại `original`/`derived_template`/`reference`; unique cùng document type |
| `original_filename`, `mime_type` | Tên file nguyên bản và loại nội dung; hỗ trợ DOCX, PDF, HTML/TXT, XLSX, XLSM |
| `storage_provider` | `google_drive` hoặc `local_reference`; binary không lưu trong MySQL |
| `external_file_id`, `external_url`, `local_reference` | Tham chiếu vật lý; local reference bắt buộc là đường dẫn tương đối an toàn |
| `checksum` | SHA‑256 nullable để phát hiện file trùng |
| `is_active`, `effective_from`, `notes`, `created_by` | Metadata vòng đời và audit |

Source version độc lập hoàn toàn với `case_generated_documents.version`: ví dụ C‑001 source v2 và một case document revision 4 có thể cùng tồn tại mà không dùng chung cột version. Registry không sửa `document_generation_templates`, approved snapshot, PDF hay Drive artifact lịch sử. Trường nhận dạng/vị trí/checksum/creator của source đã đăng ký là bất biến qua model; `is_active`, `effective_from` và `notes` được phép quản trị. Bảo vệ bất biến nằm ở Eloquent, nên code vận hành không được bypass bằng raw update.

## Internal chat Phase 1 — một kênh chung

Kiểm tra lưu trữ/dung lượng thực tế local và volume production ngày 2026-11-29: [INTERNAL_CHAT_STORAGE_AUDIT](reviews/INTERNAL_CHAT_STORAGE_AUDIT_20261129.md). Tối ưu hiển thị/ảnh trên local sau audit: [INTERNAL_CHAT_PERFORMANCE](features/INTERNAL_CHAT_PERFORMANCE.md).

Thumbnail là cache dẫn xuất private trong `storage/app/private/internal-chat-thumbnails/v1`, keyed theo path/hash của file gốc bất biến. Không thêm cột/bảng/migration; không đổi JSON attachments, UUID hay binary gốc. Cache không thay thế bản sao lưu file gốc. Nội dung và metadata lịch sử tiếp tục lưu đầy đủ như trước.

- `chat_rooms`: duy nhất THEMIS_GENERAL; singleton_slot=1 với UNIQUE và fixed CHECK (SQLite dùng trigger tương đương). `office_id`/unique office-kind cũ chỉ giữ provenance/FK tương thích, không còn là scope; singleton constraint ngăn room thứ hai bất kể office. Không API chọn hoặc quản lý room.
- `chat_messages`: FK room/user/employee, immutable original text, detected source language, JP/VI content, translation status/error/provider metadata, server timestamps. Unique `(chat_room_id, user_id, client_message_id)` chống retry/double submit; index `(chat_room_id, id)` hỗ trợ cursor pagination.
- Bản dịch theo yêu cầu được lưu trong JSON `chat_messages.translation_provider_metadata.on_demand`, với tối đa hai khóa `ja-vi` và `ja-zh`. Mỗi cặp có revision, trạng thái và kết quả riêng. Metadata `requested_by` lưu tài khoản đã bấm dịch theo từng cặp. API chỉ hiển thị bản dịch cho tài khoản đã yêu cầu. Worker cập nhật kết quả dưới khóa của tin nhắn. Kết quả JP/VI từ các cột cũ cũng được dùng lại khi có yêu cầu.
- Cột JSON nullable `chat_messages.attachments` lưu metadata và đường dẫn nội bộ của tối đa bốn tệp theo thứ tự. Dữ liệu tệp nằm trên disk `local` trong `storage/app/private/internal-chat`, đặt tên UUID. Cần sao lưu kho này cùng database và dùng volume riêng có lưu trữ bền vững khi triển khai. Thu hồi tin chặn tải qua API và giữ tệp trên disk để bảo toàn dữ liệu.
- Migration `2026_11_05_130000_add_chat_mentions.php` thêm JSON nullable `chat_messages.mentions`: danh sách `{type: user, user_id, start, end, name}` đã được server xác thực. Offset UTF-16 khớp bản gốc; `name` là snapshot hiển thị, không phải nguồn authorization. Notification `chat_mention` lưu `chat_message_id`, không lưu nội dung tin. Migration mới cần được apply riêng trước khi dùng tag; không tự chạy hoặc seed dữ liệu cũ.
- `chat_read_states`: một row cho mỗi `(chat_room_id, user_id)`. `last_read_message_id` tiếp tục tính unread. Migration `2026_11_03_100000_add_chat_delivery_cursor.php` thêm hai cursor FK nullable `last_delivered_message_id` và `last_visible_read_message_id`. Tách cursor nhìn thấy giúp giữ unread lịch sử mà không biến dấu đọc tự động của bản cũ thành receipt.
- Migration `2026_11_04_120000_add_chat_message_actions.php` thêm FK reply tùy chọn, dấu thời gian thu hồi và trạng thái ghim vào `chat_messages`. Bảng `chat_message_actions` lưu các thao tác thu hồi, ghim và bỏ ghim cùng actor và thời điểm. Ghim và bỏ ghim hiện dùng điều kiện truy cập Chat chung của nhân viên. Mục `chat.pin` được đăng ký từ migration cũ.
- Migration `2026_11_04_130000_extend_chat_message_actions.php` lưu actor thu hồi, mã lượt dịch và trạng thái ẩn theo cặp người dùng và tin nhắn. Trạng thái ẩn ghi nhận receipt đã có tại thời điểm ẩn để không biến việc bỏ qua tin đã ẩn thành lượt đọc mới. Audit của lượt dịch lại lưu ID tin, actor và thời gian.

Migration gốc `2026_11_02_100000_create_internal_chat.php` đã áp dụng local. Migration `2026_11_02_210000_make_internal_chat_singleton.php` hợp nhất về room ID cũ nhất, không đổi ID/content/sender của message. Read-state còn riêng user; cursor reset null một lần để không bỏ sót tin mới được chia sẻ. Nếu có retry-key collision xuyên room thì fail trước mutation. Không tự split/drop khi down; roll-forward.
## RBAC Phase 1

Danh mục role chính dùng các khóa `admin`, `lawyer`, `legal_assistant`, `staff` và `part_time` trong bảng `roles`. Quyền đến từ `role_permissions` và `user_roles`. Các bảng hiện có cũng giữ role legacy và các quyền chuyên môn. Luồng gán role chính giữ các bundle chuyên môn đã xác định trên tài khoản và ghi audit trong cùng transaction.

PART_TIME đọc hồ sơ theo membership hiệu lực trong `case_memberships`. Nội dung mật yêu cầu cờ đọc mật. Các thao tác cần ghi còn yêu cầu `can_write` và capability của hành động.

## Quick history

Migration: `2026_11_25_120000_create_quick_history_entries_table.php`.

`quick_history_entries` lưu request_key UUID unique (chống tạo trùng), client_id nullable FK nullOnDelete, client_linked boolean, client_name snapshot hoặc tên tự nhập, occurred_at, content, author_id nullable FK nullOnDelete, author_name/author_employee_code snapshot và timestamps. Các chỉ mục hỗ trợ thời gian, tác giả/thời gian và khách hàng/thời gian.

client_linked giữ nguyên khi client_id bị null do khách hàng bị xóa, để bản ghi từng gắn khách hàng không bị chuyển thành lịch sử dùng chung. Snapshot người tạo được giữ khi tài khoản bị xóa. Không có quy trình tự động tạo khách hàng từ tên tự nhập; nội dung lịch sử không thay đổi task, trạng thái hồ sơ hoặc tài liệu.

Migration `2026_12_01_150000_link_quick_history_to_drive_customers.php` bổ sung drive_root_id/drive_folder_id varchar(160) nullable, index (drive_root_id,drive_folder_id,occurred_at), không sửa hay tự map bản ghi cũ. client_name tiếp tục là snapshot tên folder lúc ghi, liên kết dùng Drive ID bền vững qua đổi tên. client_linked vẫn chỉ biểu thị liên kết SQL cũ; Drive entry có client_id null nhưng không được lọt vào nhánh ghi chú tên tự nhập. Chỉ người case.view trên root demo hiện tại, feature bật mới thấy entry Drive. Không có FK đến Drive hoặc đồng bộ xóa cascade. Down từ chối tự rollback để bảo toàn liên kết. Đã áp dụng đúng migration này trên MySQL local, giữ nguyên hai lịch sử cũ; chưa production.

## Mã hồ sơ theo loại — 2026-11-27

Migration 2026_11_27_120000_add_case_category_reference_numbers.php thêm case_types.reference_prefix varchar(2) nullable và case_reference_counters(prefix PK, last_number unsigned bigint). R/KT giữ ID, cây subtype và liên kết document rules hiện có; bổ sung sáu loại gốc còn thiếu. Migration không sửa case_files, không đổi mã CASE cũ, không đổi loại 在留・入管 hoặc 労働問題 cũ.

Bộ đếm được khởi tạo từ mã đúng định dạng prefix-number đã có, kể cả hồ sơ soft-deleted. Writer khóa hàng prefix trong transaction, tăng số và bỏ qua mã đã dùng trước khi ghi reference_number/title vào hồ sơ mới. Không có thao tác reset bộ đếm; down từ chối tự rollback nhằm tránh tái sử dụng số đã cấp. Không đổi ID nội bộ hay tên/tham chiếu lưu trữ Google Drive hiện có.

## Bộ rule chung H/M/K/Z/T/KK — 2026-11-27

Không thêm schema. SharedCaseDocumentRuleSeeder tạo 6 × 78 = 468 rule conditional, master_source=shared-document-collection-v1, dùng lại 78 document_types. Tổng với 103 rule R/KT gốc là 571. Dedup theo document_code/document_type_id; purpose là hợp của hai bộ nguồn. Không xóa/gộp checklist đã có, không đổi ID, file hoặc quyết định necessity. Va chạm identity custom làm rollback. Xem features/SHARED_COLLECTION_CANDIDATES.md.

## Đầu mục cần thiết nhập tay — 2026-11-27

Migration `2026_11_27_140000_add_manual_document_metadata_and_case_grant.php` thêm `case_documents.document_code` varchar(64) nullable, `description` text nullable và unique `(case_file_id, document_code)`. Bản ghi cũ giữ null; mã được chuẩn hóa chữ hoa và kiểm tra trùng với cả document_types.code của checklist cùng hồ sơ. Unique giữ cả bản ghi xóa mềm. Thêm `case_operational_grants.add_documents` boolean default false; không nâng quyền ủy quyền cũ. Rollback tự động bị từ chối để bảo toàn dữ liệu/quyền đã ghi.

CaseDocument nhập tay không có document_type_id/case_type_document_rule_id/template_item_id, is_template_generated=false; chỉ thuộc hồ sơ được chọn. Dùng lại created_at/created_by_employee_id, không thêm cột người tạo/thời gian trùng. Người tạo, người quyết định necessity và thời gian do backend ghi. request_key/request_hash nằm trong audit metadata document_collection.manual_created, dùng kiểm tra retry dưới khóa hồ sơ. Không thay master/rule/checklist đã có. Xem features/MANUAL_REQUIRED_DOCUMENTS.md.

## Drive workspace v2 — 2026-11-30, local

Quy tắc tên từ 2026-12-02 thêm client_region vào client_details JSON của intent mới, không thêm schema. Reference mới R49, KT1… dùng cùng counter số nguyên cũ; reader nhận cả mã/tag R-049 và số đã reserve. Sáu rename theo kế hoạch chỉ ghi audit mới, không sửa counter/reservation/QuickHistory snapshot cũ. Xem [DRIVE_CUSTOMER_NAMING](features/DRIVE_CUSTOMER_NAMING.md).

Drawer khách hàng v2 dùng metadata Drive hiện tại (description và tên chuẩn); `customer_info` chỉ là DTO, không phải bảng mới. Action `update_client` sử dụng drive_workspace_operations hiện có, lưu before/result cho tên và description, giữ nguyên intent client_details, counter và QuickHistory snapshots. Không có migration cho thay đổi này.

Migration `2026_11_30_100000_create_drive_workspace_operations.php` tạo `drive_workspace_operations`: root_id/target_id varchar(160), user_id nullable FK users SET NULL, actor_name snapshot, request_key UUID, action, input_hash SHA-256, marker SHA-256 unique, status pending/unknown/completed, before/result JSON nullable và timestamps. Unique (root_id, request_key), index (root_id, id). Intent được lưu trước khi gọi Drive, không giữ transaction qua network; marker dùng đối chiếu retry. Snapshot không chứa credentials/binary.

Lịch sử chi tiết từ 2026-12-01 dùng lại before/result JSON và timestamps, không thêm schema. Intent create/upload có target_id là parent; ID mục mới nằm trong result.item.id khi xác nhận thành công. Intent mới bổ sung before.ancestor_ids (target rồi các ancestor đến root) và before.ancestor_path (id/name từ root đến target), do server ghi sau kiểm tra containment. Lịch sử folder gồm cả thao tác trên mọi file/folder con theo vị trí sự kiện; lịch sử file chỉ gồm file đó. Nhật ký cũ không sửa lại: ghép parent snapshot, đọc metadata còn thiếu khi cần, không suy đoán parent mâu thuẫn hoặc đã mất. Phân trang cursor id theo root (10/trang).

Drive giữ file/folder và version gốc; không nhân bản vào Client/CaseFile hoặc checklist. Mã trong tên là nguyên văn người dùng/Drive, không do bộ đếm hồ sơ SQL cấp. Bảng chỉ có lịch sử thao tác demo, không thay thế lịch sử revision của Drive. Migration đã áp dụng MySQL local; chưa áp dụng production. Xem [DRIVE_WORKSPACE_V2](features/DRIVE_WORKSPACE_V2.md).

Từ 2026-12-01, migration `2026_12_01_100000_add_drive_workspace_client_details.php` bổ sung journal.client_reference varchar(24) nullable + unique(root_id,client_reference), client_details JSON nullable (name/kana/address/prefix snapshot). Bản ghi cũ vẫn null. `drive_workspace_reference_counters` có id, root_id varchar(160), prefix varchar(2), last_number unsigned bigint, unique(root_id,prefix). Tạo folder khách mới reserve mã trong transaction chung với journal sau preflight đọc Drive; không tái sử dụng số đã cấp, không tác động case_reference_counters. Drive nhận description và tag reference/prefix, không nhân bản file. Migration down từ chối tự động để giữ reservation. Đã áp dụng local; chưa production.

Thùng rác v2 từ 2026-12-02 cho folder có nội dung sau preflight bảo vệ cả cây. Vẫn chỉ journal trash/restore ở ID folder cha, không sinh bản ghi trash giả cho từng file con, không xóa Client/CaseFile/QuickHistory hoặc counter. Không có migration mới.

## Phục hồi quyền reset mật khẩu Admin — local 2026-12-02

Migration `2026_12_02_100000_restore_admin_password_reset_permission.php` là data migration trên permissions/role_permissions, không thêm cột hoặc bảng. Thêm duy nhất grant employee.reset_password cho role admin đã có; tạo permission nếu thiếu, chạy lại không trùng, không thay user_roles/password/MFA. Không xóa grant cũ và không cho rollback tự động. Đã áp dụng DB local; chưa production. Xem [ADMIN_PASSWORD_RESET_RESTORATION](features/ADMIN_PASSWORD_RESET_RESTORATION.md).


MFA-preserving password reset (local 2026-12-02) reuses authentication_challenges purpose password_reset_mfa (existing varchar32), identity_hash/MFA version, expiry/attempts/used/revoked fields and account_action_tokens purpose password_reset_handover. Completion consumes the latest unexpired handover in the same transaction as password change, OTP anti-replay and required audit; no new schema. account_mfa confirmed_at distinguishes enrollment from an unfinished record. The authenticator ciphertext/version and mfa_recovery_codes remain unchanged; sessions and outstanding challenges are revoked. No real account password/MFA was changed by agent verification.
