# Kiến trúc và chỉ mục mã nguồn

## Thư mục Drive chỉ chứa bản đã duyệt — local 2026-11-28

ApprovedDocumentExportService tạo durable projection từ các luồng duyệt hiện hữu; SyncApprovedDocument dùng queue database riêng approved-documents, không tham gia quyết định pháp lý. GoogleDriveService xác minh bản sao mới trước khi trash bản projection cũ, giữ file gốc/phiên bản; GoogleDriveProvisioningService bổ sung mapping folder 確認済み資料. API/RequiredDocumentsPanel hiển thị trạng thái và sync theo quyền review_tasks, không đổi necessity/AI. [Vận hành và kiểm thử](features/APPROVED_DOCUMENT_FOLDER.md).

## Bộ tài liệu từ vụ tương tự — local 2026-11-28

CaseDocumentPatternMatcher so khớp root loại vụ và profile có cấu trúc, không dùng danh tính/file hoặc cùng danh sách ứng viên để suy tương tự. CaseDocumentPatternService lưu snapshot từ case closed, lọc nguồn theo CaseAccessService trước khi trả gợi ý, dựng preview và apply có lock/revision/idempotency/audit. Quyền luật sư và decideDocumentNecessity giữ nguyên; add_documents không cấp quyền chọn bộ. GeminiClient chỉ tạo notes theo nút, payload whitelist điều kiện/count, không quyết định tài liệu; lỗi provider không chặn matching. DocumentPatternPanel nằm trong RequiredDocumentsPanel, dùng InspectorShell/Buttons/tokens hiện có. Chi tiết giới hạn và kiểm thử: [CASE_DOCUMENT_PATTERNS](features/CASE_DOCUMENT_PATTERNS.md).

## Ủy quyền thao tác theo hồ sơ

Với danh mục năm vai trò đã cài, `CaseOperationalAccess` kiểm tra quyền theo hồ sơ trước khi tạo task,
duyệt bài nộp thông thường hoặc sửa thông tin khách hàng và sự việc. Vai trò luật sư/Admin có quyền chức năng
tương ứng vẫn phải qua ranh giới hồ sơ hiện có. Quyền mới không cấp case membership, thay vai trò,
hay được dùng để chọn tài liệu cần thiết. `担当者` chính là một trường thông tin riêng, không tự phát sinh quyền.
Trợ lý luật sư có quyền xem và tạo task theo phạm vi đọc và ghi của từng hồ sơ. Quyền duyệt task
và sửa tổng quan của trợ lý do luật sư hoặc Admin cấp theo hồ sơ.
Ở hệ thống chưa cài danh mục năm vai trò, contract tương thích cũ vẫn áp dụng.

## 通訳管理 Phase 1 — source local, 2026-11-01

CaseWorkspacePage dùng tab interpretation thay deadlines trong 7 tab chính. DeadlinesPanel, API và
state deadlines giữ nguyên, có lối vào từ overview. Feature frontend/src/features/interpretation tái dùng
Button/MetricCard/StatusBadge/ModalShell (portal, focus, scroll lock), không thêm modal framework.

Interpreter là danh bạ tối thiểu duy nhất cho cả nội bộ (FK Employee, không copy HR) và bên ngoài (tên).
InterpretationRequest liên kết CaseFile; client lấy từ case, không snapshot khách hàng. InterpretationWorkflow
kiểm policy trong transaction, lock parent/request/interpreter, request-key/hash và revision; audit qua
CaseWorkspaceAuditService trong cùng transaction. Lịch trùng chỉ trả boolean/409, không lộ case khác.
API dùng whitelist, không serialize model HR hoặc future finance fields.

Permissions interpretation.view/create/update/assign/transition/cancel/view_costs chỉ được đăng ký catalog
trong migration mới, không gán role. Case scope và account guard hiện hữu bắt buộc. Không thay C001/auth/RBAC
resolver. Migration chưa chạy trên source; dữ liệu và quyền thật giữ nguyên. G6 manifests vẫn là bản pin cũ,
không được coi là artifact hỗ trợ module này. Xem features/INTERPRETATION_PHASE1_REPORT.md.

Work records/finance/invoice để Phase 2; office-wide quản lý danh bạ/lịch/report để Phase 3, chưa triển khai.

## HOSTING-G6 — Explicit synthetic provisioning, no deployment (2026-10-29)

`backend/database/tools/provision_synthetic_staging.php` is an unregistered CLI entry point with pinned structural/
fixture manifests under database/staging. It admits only a new standalone MariaDB10.4.32 G6 target, not source or
remote hosting. Private schema journal replaces any fabricated migration ledger; application context skips .env/
receipt, uses its own DB/storage/key and disables providers. See security/HOSTING_G6_STAGING_PROVISIONING.md.
No web fake-provider binding or C001 staging activation; G3/G5 guards remain unchanged.

## HOSTING-G3 — Installed loopback-local small-office C001 (2026-10-29)

Approved local employee_management now has the eight lifecycle/MFA/lock/evidence tables and a dedicated
owner-controlled legal role granted only to User10/Employee9. User14 receives no legal grant. No enterprise
admission tables, credential resets, historical approval backfill, MFA enrollment or canonical-RBAC cutover.
LocalC001Installation admits only local environment + exact127.0.0.1:3306/employee_management + raw loopback HTTP
peer + authenticated encrypted private installation receipt matching the DB installation identity. No request/env
feature toggle. Other environments retain Pending. Only the new exact-proof C001 final-decisions endpoint invokes
the operational writer; generic approvals and all legal rejection remain fail-closed. Eligible legal users must
complete real B24 enrollment/login, then fresh TOTP300s/one-use for each exact decision. Real Lawyer E2E is pending.
See security/HOSTING_G3_OPERATIONAL_APPLY.md. Prior sections below describe their historical activation state.

## C001.4 — Small-office authority source, not operationally activated (2026-10-29)

Owner supersedes the initial-launch enterprise chain with explicit `document.approve_legal`.
`SmallOfficeC001AuthorityPolicy` reuses the existing policy contract, CaseAccessService and
authenticated provenance ledger. The same C001LegalAuthority/DecisionContext/final writer
can prepare and commit exact-version TOTP decisions without professional/issuer/delegation tables.
Proof contexts identify this policy separately; enterprise admission writers return false in
small-office mode. Historical policy/tests/records remain intact. Active linked identity,
scope, fresh six-digit TOTP/TTL300/one use, hashes, state/CAS/locks, receipt and required audit remain.
Default provider still binds Pending, public LegalFinalizationGate remains closed, and positive
writer execution remains isolated-test-only. No real grant/MFA/schema apply or HTTP enablement.
See `security/C001_4_SMALL_OFFICE_SIMPLIFICATION.md` and `security/HOSTING_SECURITY_GATE_V1.md`.
Earlier C001.3C/3D operational requirements below are historical, not prerequisites for the new candidate.

## C001.3C — Independent non-lawyer delegation issuer (2026-10-28)

Owner D2 supersession: issuer no longer needs professional LawyerVerification or
`document.approve_legal`. A separate, independent owner-admitted identity needs explicit
`document.delegate_legal`, active User/Employee and scoped case write/confidential access.
`LegalDelegationIssuer` is case-bound C001 admission with immutable identity/evidence/scope,
explicit validity and one-way revocation. Pending policy admits nobody; no role/title fallback.
Authenticated issuer may issue/revoke exact C001 delegation to another verified lawyer.
Approver verification, explicit legal permission, complete provenance, six-digit B24 TOTP,
TTL300/one use, receipt/audit/transaction and C001.3B self-content policy remain strict.
Issuer cannot self-delegate and does not gain final approval from issuer status. Old issuer
verification references are retained historically, never treated as new issuer admission.
See security/C001_3C_MANAGER_ISSUER_MODEL.md; real schema/grants/admissions and approval remain closed.

## C001.3B — C001-specific owner policy supersession (2026-10-28)

VERIFIED_LAWYER_SELF_FINAL_APPROVAL_WITH_TOTP supersedes the prior C001 contributor DENY.
Only verified C001 final-approve eligibility changes; independent verification/delegation,
explicit legal permission, case scope, complete provenance and transactional reauthorization remain.
Server derives self status from authenticated provenance and current creator/editor/submitter
attribution, then binds it with method=TOTP/required=true to the existing one-use B24 proof.
Non-self C001 approval uses the same mandatory TOTP. Immutable context and required audit/history
label SELF_FINAL_APPROVAL_WITH_STEP_UP; no contributor evidence is erased or retroactively certified.
Pending admission and the public fail-closed gate remain; generic/manual review, Manager operations,
scoped staff tasks and legal reject are unchanged. D2 still requires a distinct verified issuer,
so a single independently verified lawyer in total cannot satisfy the current delegation contract.
That separate issuer decision has not been implemented. Historical reports retain their old policy.

## C001.2 — Proof-bound candidate writer (2026-10-28)

Owner approved legal action legal.c001.final_approve, TTL300 seconds, exact server-side
context, one-use proof and receipt/idempotency rules. Existing B24 TOTP issues proofs;
C001DecisionContext resolves commitments and verifies prepared bytes before the legal
transaction. C001VersionProvenance observes authenticated version/edit/generation/submission
contributors; unavailable/incomplete history is denied, never backfilled as trusted.
C001FinalApprovalWriter::approveDecision atomically consumes proof, writes final state,
immutable receipt and required audit/history. Positive invocation requires PHPUnit/CLI RAM or the explicit C001.3A marked-disposable engine capability;
real HTTP/workflow still use the unchanged LegalFinalizationGate/Pending policy.
No real verifier/issuer admission, grants or operational schema apply. Proposal files
remain outside migration discovery. See C001.2 report for test and concurrency limits.

## A04.1 — Owner decision closure (2026-10-28)

A04 **FIXED FOR INITIAL LAUNCH POLICY**: owner duyệt private-reader set=[], non-self scope=[],
replacement grants=[] và NO_CROSS_EMPLOYEE_PRIVATE_PII_READ. Giữ runtime A04 hiện hữu,
không thêm grant/HR registry/private-profile feature hoặc đổi WORK/profile classification.
V1 và historical evidence bất biến; manifest V2 ghi quyết định mới. HR admission chỉ
xem xét theo workflow được duyệt riêng nếu có nhu cầu sau launch. Mục PARTIAL bên dưới
là trạng thái tại thời điểm A04, đã được quyết định A04.1 thay thế.

## A04 — Remove employee.update PII bridge (source local, 2026-10-27)

Directory private eligibility chỉ từ EmployeePolicy explicit employee.view_private, rồi
subject predicate riêng trên từng row. Bounded default=self với persisted identity check;
không có HR-wide access chỉ từ grant. Work data và safe Employee nested whitelist giữ nguyên.
Subject lookup chỉ query candidate self row, không mỗi Employee; chưa cache quyền qua request.
4 local identities có legacy bridge eligibility được ghi trong read-only manifest; không
private-value read, replacement grants, migration hoặc real account changes. Cross-employee
HR mapping chưa duyệt nên A04 PARTIAL; không bind RAM HR registry vào runtime.

## A03 — Explicit action authority, source local 2026-10-27

Default User resolver/projection chỉ nhận catalog-valid role permission pivots;
`hasRole` chỉ nhận explicit user_roles, không users.role aliases. Approval notifications
chọn người nhận bằng explicit approval.approve và giữ resource-scope checks. Không
wildcard/Admin override hoặc role/default grant mới. Historical Level5 ceiling giữ
nguyên danh sách, không dùng để authorize. Đã đối chiếu9 active local identities:
0 missing-explicit edges,0 replacement grants; không migrate/write MySQL.

Canonical Admin Policy/continuity/MFA, A01/A02 scope và C001 fail-closed giữ nguyên.
CanonicalRbacResolver có identity/HR mapping vẫn RAM-only/unbound; không phải activation
toàn bộ Admin A. Legacy PII bridge là A04, chưa xử lý. Xem báo cáo/manifest A03.

## A02.3 — Local activation 2026-10-27

Controlled runner đã apply local employee_management:19 owner-approved cases NORMAL,
0membership, catalog case.manage_access không role grants, required rollout audit đúng1.
Shared content scope hiện có classification/membership schema thật ở local; không kích hoạt
strict all-case rehearsal hoặc canonical cutover. Quyền/pivots cũ và scope đọc NORMAL được
đối chiếu trước/sau không đổi. Không áp dụng Railway/production hoặc mở C001 final approval.

New-case classification admission vẫn BLOCKED: default NULL→UNKNOWN→deny, kể cả creator/
assignee; không tự default NORMAL. Đây là next launch blocker, không được sửa trong A02.3.
Xem `security/A02_3_LOCAL_MYSQL_APPLY_REPORT.md`; các mục preparation bên dưới là lịch sử.

## A02.2 — Owner-approved NORMAL rollout preparation (2026-10-26)

Owner duyệt19 case IDs trong `security/A02_2_APPROVED_CLASSIFICATION_MANIFEST.md` là NORMAL,
không phải default cho case mới. Machine manifest version/digest + metadata baseline được kiểm tra
bởi `CaseAccessRollout`; CLI riêng dry-run default, explicit apply cần backup attestation và
maintenance có sẵn. Target/schema/drift checks, serialized local rollout, transactional classification/
catalog + required audit; không chạy MySQL trong nhiệm vụ này. `RuntimeCaseAccessSchema` giữ staging
NULL deny, optional membership expiry, evidence/FK/index validation; không blanket migrate/seed.

Content membership hỗ trợ permanent NULL expiry hoặc explicit future expiry, revoke vẫn có hiệu lực
request tiếp theo. `case.manage_access` chỉ catalog, ngoài frozen Level5/ordinary Admin grant ceilings;
không tự có content/PII/legal rights. Guarded RAM metadata projection không mở HTTP management API
hoặc operational grant writer. Future confidential admission/manager issuer và new-case classification
còn cần contract; không bật C001 hoặc Railway. Xem `security/A02_2_ROLLOUT_PLAN.md`.

## A02 — Runtime confidential scope preparation (2026-10-26)

`CaseAccessService::contentScope/contentAllows` là shared read/write boundary; không
instantiate/bind RAM-only grant writer trong runtime. Runtime giữ normal cases
workspace-wide khi có functional permission; classified confidential cases cần
exact active User/Employee membership, read/confidential và write riêng. Predicate
SQL membership dùng chung với strict B3.1 rehearsal (rehearsal vẫn hạn chế cả normal
cases và giữ sandbox guards). CaseFilePolicy, list, shared parent middleware, task/AI,
typed approval references và resolvable notifications đi qua boundary này.

MySQL local kiểm tra chỉ đọc CHƯA có classification/membership schema. Khi cột chưa
có, compatibility cũ vẫn giữ; không tuyên bố real runtime đã confidential-isolated.
Local schema proposal nằm ngoài auto-migrate, không backfill: unknown/null classification
bị deny khi schema được áp dụng. Cần owner duyệt classification/membership admission
và rollout để tránh khóa hồ sơ hợp lệ. No MySQL migration/grants thực tế.

Mixed/shared Client chỉ trả visible case relations, không trả folder URL có context
ẩn; shared identity/employment và legacy opaque notice provenance còn cần policy.
Admin HR/account operations không là content grant; confidential assignment management
không-content chưa có admission được duyệt. C001/A03/A04 không đổi. Xem
`A02_RUNTIME_CASE_ACCESS_REPORT.md`.

## C001 final writer — 2026-10-26, D4 vẫn BLOCKED

`C001FinalApprovalWriter` gom candidate commit C001: shared case fence, locked exact
document/version, optimistic comparison với observed DB row (không phải MFA proof),
reauthorization bằng C001LegalAuthority trong transaction, kiểm tra artifact/linked
submission và conditional review→approved update. Actor/time/snapshot, collection/task
states và required security audit/case history nằm trong cùng transaction source.
Không tự chọn latest nếu thiếu observation; không audit C001 ở controller sau commit.
C001 service và typed generated-task branch dùng cùng writer; queue/opaque aliases
vẫn qua gate, không tự suy target/version từ payload.

`LegalFinalizationGate` và default PendingC001AuthorityPolicy KHÔNG đổi. Gate luôn
từ chối trước candidate commit: không legal action/TTL/proof consume hoặc final ALLOW
mới; successful final writer/proof rollback/concurrent success chưa được xác minh.
Operational scope/provenance/permission lock protocol, HTTP proof/version binding và
idempotency/retry còn phụ thuộc D1–D4; không thể mở bằng một flag. Không schema/migration
hoặc real account change. Xem `THEMIS_C001_FINAL_WRITER_REPORT.md`.

## C001 authority foundation — local implementation, finalization vẫn khóa

`C001LegalAuthority` là service registry/precondition dùng `LawyerVerification` và
`LegalDelegation`, không phải final writer. `C001AuthorityPolicy` là trusted server
admission/scope/provenance boundary; provider mặc định bind `PendingC001AuthorityPolicy`
(deny/null), không dùng synthetic B3.2, env/header/query hoặc role/title để admission.
Issue/renew/revoke ghi required audit cùng transaction. Verification/delegation đọc
fresh identity, exact attestation IDs, explicit grants, case/confidential scope,
version/workflow và complete contributor ledger; lịch sử không đủ => deny.
Renewal là admission mới, thu hồi attestation cũ và vô hiệu exact grants cũ.

Schema nằm ngoài auto-migrate tại `database/proposals/create_c001_authority.php`,
chỉ chạy thủ công trong PHPUnit SQLite RAM. Không chuyển các migration rehearsal
sang production, không record/grant thật. D1 source/verifier/expiry, issuer admission,
provenance và D4 còn pending; không legal MFA action, TTL/proof binding/consume hoặc
ALLOW mới. `LegalFinalizationGate` vẫn chặn tất cả final writers/aliases mặc định.
Helper C001 không còn fallback case.view + task.review. Không HTTP admission routes
hoặc UI tự xác minh/cấp delegation. Xem `THEMIS_C001_IMPLEMENTATION_REPORT.md`.

## B3.3 — Owner-approved fail-closed legal finalization (source local)

`LegalFinalizationGate` nay áp dụng mặc định tại C001 approve/reject service,
generated-creation controller, generated-linked task review và typed generated
approval queue transitions. Không dựa vào optional rehearsal binding/env flag.
Thiếu explicit legal permission =>403; có permission nhưng chưa có approved verifier/
legal policy =>409, không có ALLOW path. Manual internal review vẫn giữ nguyên.
Owner duyệt chặn default local trong B3.3; không deploy, không xác minh người thật.
Chi tiết/tác động regression: SECURITY_B33_C001_APPROVAL_FIX_REPORT.md.

## B3.2 local — Assigned review và legal boundary

`RehearsalDocumentAuthority` chỉ explicit PHPUnit RAM binding cùng B3.1; không provider/
env/client activation. Manual file review cần explicit internal permission và assignment
đúng file/version, case scope, live synthetic verified issuer. Required audit rollback.
Verification admission/final legal approval vẫn BLOCKED; không title/Level/Admin fallback.
Không thêm legal action vào production MFA catalog. Default runtime không đổi.
Xem `security/B3_2_DOCUMENT_AUTHORITY_CONTRACT.md` và SECURITY_PHASE3_B3_2_REPORT.md.

## B3.1 local — Case membership rehearsal, không activation thật

`CaseAccessService` chỉ được explicit bind trong PHPUnit CLI/testing/SQLite RAM;
provider không bind, không env/header/client switch. Service và proposed migration
đều kiểm tra isolation trước SQL, kể cả metadata của connection đã resolve.
CaseFilePolicy + `case.rehearsal` middleware thêm parent read/write gate, nested-ID
checks và fail-closed policy-pending paths. Default runtime vẫn B2.7, năm RED cũ còn.

Membership content read/write/confidential tách khỏi management delegation theo case.
Không suy grant từ creator/assignee/Level/Admin. `visibleTo` là SQL scope trước list/
count; task scopes, approval references và notification exposure cũng kiểm tra case.
Request-local presentation snapshot chỉ dùng cho response flags; writes reauthorize.
Grant/revoke internal writer có ceiling, lease, non-self và mandatory audit transaction.
Delegation admission/public management/creator rule/final legal authority chưa được
owner duyệt; không tự thêm routes/memberships thật. Xem SECURITY_PHASE3_B3_1_REPORT.md.

## B2.7 local — Bounded legacy compatibility, chưa canonical cutover

User resolver mặc định chỉ suy quyền trong frozen pre-B2 32-name legacy ceiling;
catalog growth không mở rộng authority, canonical Admin pivot luôn explicit-only
trong permission resolver. Legacy role-based workflows chưa chuyển đổi. Directory
PII authorization tách actor-wide eligibility (fresh một lần/request) và shared
per-subject EmployeePolicy boundary (mỗi row, query-free); single-profile policy
dùng cùng boundary. Chưa tạo HR subject mapping/ACL, chưa bỏ legacy PII bridge.
5 RED cũ còn BLOCKED mapping/continuity approval; xem SECURITY_PHASE3_B2_7_REPORT.md.

## Frontend MFA local — 2026-10-21

AuthContext tiếp tục quản lý session; AuthFlow external store chỉ giữ trạng thái
challenge/enrollment/codes tạm thời. HTTP202 không tạo user/bearer. Shared Axios có
explicit pre-auth Authorization opt-out, không client thứ hai hoặc persisted proof.
Server-derived authentication.requires_mfa trên session responses giúp UX chọn step-up
không suy role/Level/title. Laravel Policies/verifier vẫn là authorization authority.
StepUpDialog dùng ModalShell; scope/payload cố định, same-session fencing, one mutation
và không auto retry. No production RBAC cutover/DB change. Xem
`frontend/AUTHENTICATION.md` và `../SECURITY_PHASE3_FRONTEND_MFA_REPORT.md`.

## B2.6 local — Reconciliation boundary

`tests/Support/B26/EntitlementManifest` capture allowlisted non-credential state,
generate V1 proposals/deltas/reasons và review digest/revision/conflict/scope/evidence.
`resolverFor` chỉ trả resolver cho exact target fixture đã được review; không ghi
role/pivot hoặc tự bind provider. B2.5 low-level identity binding vẫn là trusted
fixture seam, không production approval verifier. Narrow case/HR requirements BLOCKED.

`RehearsalHrApprovals` là RAM-only synthetic registry, không signature/owner service.
Fresh canonical permission_names/hasPermission/EmployeePolicy cần explicit private
pivot + independent fixture evidence cho toàn bộ existing organization projection.
Approval bị vô hiệu khi hết hạn, revoke, identity/approver thay đổi hoặc guard revision
đổi (kể cả unrelated administrative mutation, fail-closed cần remap). Credential hashes
chỉ dùng nội bộ session binding, không export manifest. Production vẫn legacy mode;
không writer/apply/migration/cutover mới. Xem `../SECURITY_PHASE3_B2_6_REPORT.md`.

## B2.5 local — Catalog-only seeding và canonical rehearsal

`RolePermissionSeeder`, `TaskVisibilityPermissionSeeder`, `TaskWorkflowPermissionSeeder`
chỉ đăng ký permission bằng firstOrCreate. Không tạo role, sync/attach/detach grants,
map users hoặc sửa lifecycle. `DatabaseSeeder → CleanV2MasterSeeder` gọi catalog-only
chain trên cả fresh/existing installation; business master seeders không đổi.
EmployeeUser/AdditionalEmployeeUser/ManagerTestUser seeders đã retired thành no-op
có warning, kể cả local: DB local cũng có thể chứa tài khoản thật.

Default grants production/fresh installation chưa được duyệt, không tự tạo Admin
hoặc Level 2. Legacy matrices chỉ tồn tại trong `tests/Support/LegacyRbacFixtureSeeder`,
explicit PHPUnit CLI + SQLite RAM arrange; không import từ app hoặc production seeders.

`CanonicalRbacResolver` dùng fresh pivots/catalog strict, không legacy alias/Level5
implicit/wildcard. Nó KHÔNG được bind trong provider; chỉ PHPUnit CLI RAM có explicit
identity-fingerprint mapping mới được rehearsal. User projections và AdminCapabilities
có seam hẹp cho binding này. Unmapped/stale identity fail closed; resolver kiểm tra
lại sandbox ở mỗi lần dùng. Không HTTP/env/config mode switch, không legacy union.
MFA-ready unmapped account không là replacement usable. Canonical rehearsal bỏ legacy
HR bridge; default app vẫn giữ bridge/legacy authority và các acceptance RED tương ứng.

Catalog-only nghĩa là không WRITE pivots/grants. Legacy Level5/Admin còn implicit
known-permission authority nên missing/new catalog entries vẫn có thể đổi effective
access ở default mode. Catalog additions cần entitlement review/release gate; không
kết luận đã đóng mọi seeder-related effective-authority risk trước canonical cutover.

Action/field/resource comparison có helper test-only, không apply path/approval giả.
Case membership/HR field ACL chưa có; xem `security/B2_6_ENTITLEMENT_MANIFEST.md` và
`../SECURITY_PHASE3_B2_5_REPORT.md`. Railway chain chưa sửa, BLOCKED trước deploy.

## B2.4 local — First Admin và MFA

`FirstAdminBootstrap`/Artisan tạo NEW Employee + pending User không role, dùng
activation verifier B2.3 nguyên vẹn; chỉ admission Admin sau enrollment, password +
TOTP login thật và bootstrap.finish step-up. Singleton reservation/admin_seen,
transaction, consume-once challenges và required audit bảo vệ resume/replay.
Bootstrap apply hard-block ngoài testing SQLite :memory:; CLI dry-run không đọc DB.
CLI RAM được kiểm thử trong cùng application harness, không phải bộ cài production
chạy qua nhiều process với state persistent. Không dùng legacy Level làm Admin.

`MfaAuthenticationService` quản lý password-bound pre-auth, encrypted enrollment,
OTP/recovery verification, session issuance và scoped step-up. `VerifiedMfaSessions`
chỉ tin PAT/server state; `TotpAdministrativeAuthentication` thay adapter unavailable,
Policy kiểm tra proof và writer consume proof bên trong transaction required audit.
Continuity phân biệt MFA-ready persistent identity với session online/step-up TTL.
Không thay canonical authority resolver hoặc các legacy PII/seeder gates còn RED.

Lost-device recovery: password + one-use code chỉ mở new-device enrollment; cần OTP
mới và clean password/TOTP login để có bearer. Total-loss/compromise recovery CLI
apply luôn BLOCKED do chưa có independent owner verifier/operator/custody được duyệt.
Backend-only: chưa có UI enrollment/recovery/step-up; không chứng nhận end-to-end UX
hoặc sẵn sàng deploy. Chi tiết ở `SECURITY_PHASE3_B2_4_REPORT.md`.

## Tổng quan luồng xử lý

```mermaid
flowchart LR
    Browser["Trình duyệt / React SPA"] -->|"Bearer token · /api"| Laravel["Laravel API"]
    Laravel --> Sanctum["Sanctum tokens"]
    Laravel --> DB[("Cơ sở dữ liệu")]
    Laravel --> Excel["attendance.xlsx / báo cáo cá nhân"]
    Laravel --> Drive["Google Drive / 在留申請進捗管理.xlsx"]
    Laravel --> Audit["security_audit_logs"]
```

Frontend chỉ giữ token ở `sessionStorage` hoặc `localStorage`; mọi quyết định về nhân viên, quyền sở hữu chấm công và dữ liệu nhạy cảm đều được thực hiện ở backend.

## Security B2.3 — local activation boundary

Employee provisioning giờ tạo pending User/unassigned roles, random undisclosed hash;
DB legacy-compatible defaults khác secure defaults của new Eloquent User. Login và
RequireActiveAccount chặn pending kể cả bearer cũ. AccountActivationService tách khỏi
password reset legacy: internal issue/reissue/revoke có explicit invitation policy,
hash-only24h identity-bound secrets; POST complete public có rate limit/password policy,
transaction/row locks/CAS/required audit và session cleanup. No auto-login/email verification.
Không thêm mail/notification transport, UI, public invite editor, bootstrap/recovery/MFA.
Secret object chống JSON/PHP serialization và debug output không chứa secret. Tests
chỉ chuyển token trong RAM; production delivery cần owner phê duyệt riêng.

Continuity guard vẫn giữ protected writers/canonical Admin deny; pending không được
tính replacement và activation không phải MFA. New accounts luôn explicit-only PII,
không hưởng employee.update bridge. Legacy HR reader mapping chưa có: bridge cũ vẫn
rò PII cho newly granted work-editor/custom role; **BLOCKED** việc chuyển đổi, giữ
security tests RED, không giả tuổi account/Level/Admin absence là HR approval.
Chi tiết, release blockers migration/seeder/delivery và evidence tại
`SECURITY_PHASE3_B2_3_REPORT.md`. Không chạy migration/seed hoặc đổi account thật.

## Generic PDF generation

`CaseDocumentCreationController::pdf` kiểm tra ownership và middleware Sanctum/case.view. `DocumentPdfRenderer` chỉ nhận instance approved, dùng template relation đã pin và chọn renderer bằng `renderer_type`. `GenericLegalDocumentRenderer` xử lý `generic_legal_document`: parse template_body bằng DOM không nạp external entities, chỉ giữ tag cho phép và bỏ mọi attribute; thay `{{ field_key }}` trong text node bằng approved_data đã escape (không Blade/eval). Marker `<section data-template-fields>` hiện hữu mở rộng thành các field của pinned schema. Script/style/image/link/PDF directive và tài nguyên bên ngoài không được chuyển tới mPDF.

mPDF 8.2.x nhúng subset font Sun-ExtA được cung cấp trong dependency (không copy font hệ thống). PDF là A4 dọc; template skeleton v1 có ghi chú chưa có nội dung hợp đồng chính thức, còn C‑001 v2 hiển thị rõ đây là `参考テンプレート / 事務所承認前` và chỉ chứa cấu trúc cùng giá trị do operator nhập, không tự thêm điều khoản pháp lý. Bộ đệm metrics font tại `storage/framework/cache/document-pdf` cần writable; bytes PDF chỉ tồn tại trong memory/response. Không đọc Client/CaseFile live để dựng nội dung hoặc tên khách hàng; filename dùng case ID ổn định và tên trong approved_data. Tên/code văn bản vẫn từ metadata document type liên kết với pinned template, như API editor hiện có; không đảm bảo title bất biến nếu quản trị sửa master trực tiếp. Muốn tái tạo pixel-identical dài hạn vẫn cần pin renderer/font và đóng băng metadata trong phase riêng.

## Generated-document Drive storage

`GeneratedDocumentStorageService` tái sử dụng `DocumentPdfRenderer::render/filename` và client `GoogleDriveService` hiện hữu cho luồng PDF generic. C‑001 chính thức dùng `C001DocumentWorkflowService`, `C001WorkbookService` và `C001WorkbookPdfConverter`: resolve đúng một master XLSX theo file ID đã cấu hình (đồng thời xác minh tên, MIME và folder), tải master chỉ đọc, thay đúng ba ô báo phí/tên/địa chỉ bằng label anchor rồi chuyển chính working workbook đó sang PDF bằng PhpSpreadsheet/mPDF đã có sẵn. Preview trả PDF tạm `no-store` và không ghi Drive. Chỉ `確定・保存` mới upload cặp XLSX/PDF có appProperties riêng theo version vào folder `作成書類`; DB chỉ công bố version sau khi cả hai upload thành công, nên v1/v2/v3 không ghi đè nhau và request xác nhận lặp lại là idempotent. Mọi media PATCH đều từ chối khi target trùng master ID. Chỉ sau khi Drive cập nhật thành công hệ thống mới chuyển trạng thái collection/review. Xác thực được chọn bằng `GOOGLE_DRIVE_AUTH_MODE`: `service_account` dùng JWT cho Shared Drive/company; `oauth_user` lưu token trong private Laravel storage ở local hoặc đọc OAuth client/refresh token từ deployment secrets khi production được bật rõ ràng bằng `GOOGLE_DRIVE_OAUTH_PRODUCTION_ENABLED`. OAuth callback dùng state theo session và vẫn chỉ mở ở local/testing; production không ghi credential vào filesystem. Token exchange retry ngắn chỉ cho lỗi transport và không trả credential/token qua API. Không thêm Google SDK.

`GoogleDriveProvisioningService` dùng `external_storage_locations` để giữ folder ID theo provider/entity/location, không dò theo tên ở mỗi request. Local OAuth tái sử dụng root `THEMIS_TESTING`, rồi tạo/reuse `Client/CL-<ID>_<name>/CASE-<ID>_<title>/作成書類`. Tạo Client/Case trong MySQL hoàn tất trước khi gọi Drive; lỗi Drive không rollback entity và có endpoint retry. Service Account vẫn dùng `GOOGLE_DRIVE_GENERATED_DOCUMENTS_FOLDER_ID` cho destination Shared Drive. Không chia sẻ public hoặc overwrite file.

Lưu artifact chỉ sau upload; lock case → checklist item → instance tương thích collection, unique artifact bảo vệ DB. POST file không tự retry. File có appProperties định danh từ hash app key + instance + approval time; request sau tra tag trước để phục hồi upload đã thành công nhưng DB thất bại. DB lỗi sau Drive thành công ghi log chỉ instance ID/file ID/recovery key, không credential, token, PDF hay thông tin khách hàng. Marker trong cache được ghi trước upload và giữ lại cho kết quả chưa rõ/success; khi marker tồn tại nhưng file chưa tìm thấy, yêu cầu can thiệp thay vì tạo bản trùng. Cần shared persistent cache giữa các worker; không flush marker khi đang xử lý sự cố. Mất cả cache và artifact trong lúc Google chưa trả kết quả tìm kiếm không bảo đảm exactly-once; không có distributed transaction với Drive. Thay APP_KEY/destination trong lúc cần recovery cũng cần operator kiểm tra trước.

Artifact đã lưu được coi là tham chiếu lịch sử; mỗi revision approved tạo một `case_generated_documents` riêng và có thể lưu một Drive artifact riêng với filename chứa `vN`. Revision mới copy approved snapshot vào draft mới, giữ nguyên row, PDF và Drive link của mọi phiên bản trước. Hệ thống không tự kiểm tra file đã bị xóa ngoài Drive. Quyền Drive link vẫn do Shared Drive quản lý. Không upload thật từ automated tests.

## Document source master preparation

`document_types` là master duy nhất (78 mã hiện tại). Cột nullable `handling_type` phân loại capability theo `office_generated`, `collected`, `official_form`, `reference_only`; null có nghĩa là chưa được operator phân loại, không phải một giá trị ngầm định. Chỉ C‑001 được seed `office_generated` vì đây là loại duy nhất hiện có generation template làm bằng chứng xác định. Không suy đoán 77 loại còn lại từ code hoặc filename.

`document_source_files` là registry metadata của nguồn master, không chứa binary. Mỗi row liên kết bằng `document_type_id`, có source version/kind, tên gốc, MIME, provider, Drive file ID/URL hoặc relative local reference, SHA‑256 và metadata vận hành. Unique `(document_type_id, source_version, source_kind)` ngăn ghi đè cùng identity; các trường nguồn vật lý bất biến ở Eloquent, thay file phải đăng ký source version mới. `original`, `derived_template`, và case-specific `generated_document_artifacts` là ba khái niệm tách biệt.

`DocumentSourceImportPlanner` chỉ đọc folder thật, liệt kê file, nhận mapping exact relative path → stable document code, kiểm tra format/target/checksum/duplicate và báo unmapped hoặc ambiguous. Nó có thể đưa ra gợi ý khi đường dẫn chứa đúng một token code master, nhưng mọi gợi ý đều `requires_confirmation` và `plan()` vẫn bắt buộc manifest xác định; planner không tự tạo row, upload hoặc dùng filename làm identity. Master source Drive phải dùng root riêng qua `GOOGLE_DRIVE_DOCUMENT_SOURCES_FOLDER_ID`, khuyến nghị `THEMIS_TESTING/Master/DocumentSources`; không trỏ vào `Client/Case/作成書類`. Chưa có mapping master tương đương trong local DB nên migration/config không tạo folder Drive.

## Frontend

### Application release metadata

`app_releases` trong Laravel là nguồn chuẩn duy nhất cho phiên bản phát hành và release notes. `AppReleaseService` khóa bản phát hành mới nhất trong transaction, tự tính semantic version patch/minor/major và ghi actor/thời gian; thao tác này chỉ công bố metadata nội bộ, không giả lập deploy GitHub/Railway. `SecurityAuditLogger` ghi sự kiện `app.release.created`.

Frontend tải `GET /api/system/release/current` một lần qua `AppReleaseProvider`/`useAppRelease()`. Footer, version popover, popup cập nhật và Developer Console đều đọc cùng state này; build metadata vẫn tách riêng. Nếu API lỗi, provider giữ fallback build-time để ứng dụng còn sử dụng được. Popup cập nhật dùng `themis:lastSeenVersion`, trong khi thao tác xem release notes thủ công luôn mở được.

Hai permission `developer.view` và `developer.release.manage` là quyền explicit: kể cả `level_5` cũng không nhận tự động. Role `developer` không được gán cho user khi migrate/seed; chỉ một Level 5 khác có thể gán role này qua luồng quản trị hiện hữu.

| Tệp/khu vực | Trách nhiệm |
| --- | --- |
| `src/main.tsx` | Điểm khởi động React; khởi tạo theme trước khi render để tránh nháy màu. |
| `src/App.tsx` | Khai báo router, bọc `ThemeProvider`/`AuthProvider`, và bảo vệ các trang nội bộ. |
| `src/services/api.ts` | Axios dùng `VITE_API_URL` hoặc ghép `VITE_BACKEND_URL/api`; tự chèn `Authorization: Bearer` và quản lý token. |
| `src/contexts/AuthContext.tsx` | Kiểu dữ liệu người dùng, đăng nhập/đăng xuất, tải lại `/me` và trạng thái đang khởi tạo phiên. |
| `src/contexts/ThemeContext.tsx`, `src/utils/theme.ts` | Chế độ sáng/tối, ưu tiên đã lưu hoặc theme hệ điều hành, lớp CSS `dark`. |
| `src/components/auth/ProtectedRoute.tsx` | Hiện màn hình chờ trong lúc xác minh token; chuyển khách đến `/login`; tài khoản dùng mật khẩu tạm được chuyển đến `/change-password`. |
| `src/layouts/MainLayout.tsx` | Khung chung gồm sidebar và nội dung route con. |
| `src/components/layout/Sidebar.tsx` | Điều hướng giữa các không gian làm việc, thông tin phiên và công tắc theme. |
| `src/components/layout/Header.tsx` | Tiêu đề/đầu trang dùng lại cho các trang. |
| `src/pages/Login.tsx` | Biểu mẫu email/mật khẩu/ghi nhớ; hiển thị lỗi API và quay lại route được yêu cầu sau đăng nhập. |
| `src/pages/EmployeeRoom.tsx` | Màn hình nghiệp vụ chính: bắt đầu/kết thúc làm việc, nghỉ, ra ngoài, quản lý work session, tải Excel, danh sách đang hoạt động, việc được giao và thông báo cục bộ. `JapaneseTimePicker` là bộ chọn giờ dùng cho các modal. |
| `src/pages/OrganizationDesign.tsx` | Tải tổ chức, lọc theo văn phòng, thống kê trạng thái, xem chi tiết nhân viên và giao việc. Các component ở cuối tệp là phần trình bày/modal nội bộ của trang. |
| `src/pages/BusinessQuest.tsx`, `AI.tsx`, `ApprovalRoom.tsx` | Các không gian nghiệp vụ hiện có. |
| `src/features/case-workspace/*` | Workspace hồ sơ theo 6 tab: tổng quan, checklist tài liệu, task, deadline, bên liên quan và timeline. Tất cả thao tác dùng API hiện có, hỗ trợ light/dark và responsive. |
| `src/pages/VisaProgress.tsx`, `src/features/visa-progress/*` | Dashboard chỉ đọc cho tiến độ hồ sơ tại lưu trú: gọi API, lọc/search dữ liệu Excel, hiển thị nguồn, hạn xử lý và bảng responsive. |
| `src/pages/ComingSoon.tsx` | Thành phần placeholder có tiêu đề truyền vào. |
| `src/index.css`, `src/App.css` | Token giao diện, dark mode, animation và các style toàn cục. |
| `src/assets/*`, `public/images/*`, `public/*.svg` | Ảnh minh họa, avatar, biểu tượng và favicon; không chứa logic chạy. |
| `src/types/index.ts` | Điểm tập trung dự kiến cho kiểu dùng chung; hiện chưa khai báo kiểu nào. |
| `vite.config.ts` | React + Tailwind Vite plugin; build dùng base `/DEMO-WEB/`, dev dùng `/`. |
| `eslint.config.js`, `tsconfig*.json` | Quy tắc lint và biên dịch TypeScript. |

`src/pages/EmployeeRoom.tsx.backup` là bản sao lưu, không được Vite nhập hay thực thi; không dùng làm nguồn chuẩn khi sửa tính năng.

### Điều hướng frontend

| URL | Bảo vệ | Màn hình |
| --- | --- | --- |
| `/login` | Công khai | Đăng nhập. |
| `/change-password` | Có token hợp lệ | Đổi mật khẩu tạm thời; thành công sẽ thu hồi token và yêu cầu đăng nhập lại. |
| `/` | Có token hợp lệ | Employee Room. |
| `/organization` | Có token hợp lệ | Organization Design. |
| `/quests` | Có token hợp lệ | 案件管理: danh sách, tìm kiếm, bộ lọc và phân công theo quyền hiện có. |
| `/quests`, `/quests/{id}/edit`, `/quests/{id}` | Có token hợp lệ | `+ 新規案件` mở popup intake bốn phần + xác nhận cuối.勤務先 là optional progressive section (gợi ý cho 労災, thu gọn cho 交通事故), hỗ trợ nhiều nơi làm việc; Client +勤務先 + CaseFile được gửi trong một request transaction. Workspace chi tiết cho phép CRUD勤務先 về sau. `/quests/new` chuyển hướng về danh sách; tạo mới không khởi tạo checklist. Xem [CASE_MANAGEMENT_UI.md](frontend/CASE_MANAGEMENT_UI.md). |
| `/ai`, `/approvals` | Có token hợp lệ | Không gian nghiệp vụ. |
| `/visa-progress` | Có token hợp lệ | 在留申請進捗管理; API còn yêu cầu `case.view`. |
| `/design/case-document-collection` | Có token hợp lệ | Prototype 資料収集 dùng React state và fixture chính thức; không gọi API/generator, không thay CaseWorkspacePage. Xem [hướng dẫn review](frontend/DOCUMENT_COLLECTION_MOCKUP.md). |

Mọi URL khác được chuyển về `/`. `BrowserRouter` dùng `import.meta.env.BASE_URL`, vì vậy đường dẫn vẫn hoạt động khi deploy dưới `/DEMO-WEB/`.

## Backend

| Tệp/khu vực | Trách nhiệm |
| --- | --- |
| `bootstrap/app.php` | Khởi tạo Laravel, định nghĩa route API/web/console/health và gắn hai middleware bảo mật toàn cục. |
| `routes/api.php` | Bề mặt REST API. Login giới hạn 5 lần/phút; các route còn lại dùng Sanctum và giới hạn 60 lần/phút. |
| `routes/web.php`, `routes/console.php` | Route trang chào Laravel và điểm đăng ký lệnh console. |
| `app/Http/Controllers/Api/AuthController.php` | Đăng nhập, `/me`, đổi mật khẩu và đăng xuất; cấp Sanctum token 12 giờ hoặc 30 ngày khi ghi nhớ. |
| `app/Http/Middleware/RequirePasswordChange.php` | Chặn API nghiệp vụ khi tài khoản còn cờ `must_change_password`; vẫn cho phép `/me`, đổi mật khẩu và đăng xuất. |
| `app/Http/Middleware/RequireActiveAccount.php` | Mọi API đã xác thực đọc lại user/employee state trước binding/permission, chặn tài khoản inactive hoặc employee liên kết đã xóa/ngừng active bằng 401; không miễn trừ cho route đổi mật khẩu. |
| `app/Http/Controllers/Api/AttendanceController.php` | Bắt đầu ca, đổi trạng thái, liệt kê người đang hoạt động, tải báo cáo Excel cá nhân và kiểm soát ownership. |
| `app/Http/Controllers/Api/WorkSessionController.php` | Tạo/kết thúc phiên công việc; chỉ một phiên active trên một attendance tại cùng thời điểm. |
| `app/Http/Controllers/Api/OrganizationController.php` | Trả về danh sách nhân viên, trạng thái hiện tại và thống kê; chỉ manager/admin nhận PII. |
| `app/Http/Controllers/Api/CaseWorkspaceController.php` | Trả dữ liệu tổng hợp, tiến độ, thiếu tài liệu và áp dụng template tài liệu có phiên bản cho một hồ sơ. |
| `app/Http/Controllers/Api/CaseWorkspaceItemController.php` | CRUD các bên liên quan, deadline, task và ghi timeline của hồ sơ. |
| `app/Services/CaseDocumentChecklistService.php` | Compatibility-only/deprecated: sao chép template legacy khi gọi API áp dụng template tường minh; không chạy khi tạo CaseFile. |
| `app/Http/Controllers/Api/EmployeeTaskController.php` | Giao việc (manager/admin), lấy việc của tôi, xác nhận, bắt đầu và hoàn tất công việc. |
| `app/Http/Controllers/Api/VisaProgressController.php` | API read-only cho 在留申請進捗管理; cache dashboard ngắn, không lộ thông tin credential và trả lỗi cấu hình/nguồn/file theo contract. |
| `app/Http/Middleware/SecurityHeaders.php` | Thêm cache-control, CSP, anti-frame, referrer, permissions và HSTS phù hợp cho API. |
| `app/Http/Middleware/SecurityEventAudit.php` | Ghi các response 401/403/429, khử trùng lặp theo IP/method/path/người dùng trong một phút. |
| `app/Services/AttendanceExcelService.php` | Đồng bộ attendance và work session vào workbook dùng chung `storage/app/attendance/attendance.xlsx`. |
| `app/Services/PersonalAttendanceReportService.php` | Tạo workbook trong bộ nhớ chỉ gồm dữ liệu của nhân viên hiện tại, phục vụ download. |
| `app/Services/GoogleDriveService.php` | Service-account JWT: đọc workbook với `drive.readonly`; upload PDF approved qua write scope riêng khi operator bật cấu hình. Workbook tạm được xóa sau khi parse. |
| `app/Services/VisaProgressSpreadsheetService.php` | Dò sheet/header Excel, chuẩn hoá ngày/giá trị, chọn deadline vận hành, giữ nguyên status lạ và dựng summary cho dashboard. |
| `app/Services/SecurityAuditLogger.php` | Lưu audit log theo hướng fail-open, băm định danh và bỏ các khóa nhạy cảm trước khi ghi. |
| `app/Models/*.php` | Eloquent model, mass-assignable fields, casts và các quan hệ được mô tả trong [mô hình dữ liệu](DATA_MODEL.md). |
| `database/migrations/*.php` | Lịch sử tạo bảng/mở rộng schema; cần được chạy theo thứ tự thời gian. |
| `database/seeders/*.php` | Tạo dữ liệu nền; tài khoản/nhân viên demo chỉ được tạo trong `local/testing`, không chạy ở production. |
| `database/factories/UserFactory.php` | Factory User phục vụ test. |
| `tests/Feature/*.php` | Kiểm thử API, authorization, audit, báo cáo cá nhân, trạng thái ngoài văn phòng và work session. |
| `tests/Unit/AttendanceExcelServiceTest.php` | Kiểm thử cấu trúc/nội dung hai sheet Excel trong storage tạm. |
| `config/cors.php` | Chỉ cho phép `FRONTEND_URL`, Vite local và GitHub Pages; expose `Content-Disposition` để tải file. |
| `config/*.php` khác | Cấu hình Laravel chuẩn cho app, auth, Sanctum, DB, session, queue, mail, cache, filesystem, log, services và trusted proxy. |
| `resources/js/*`, `resources/css/app.css`, `public/index.php` | Entry assets/trang mặc định của Laravel; API hiện không dựa vào các asset này. |
| `railway.json` | Trước deploy chạy `php artisan migrate --force && php artisan db:seed --force`. |

Security Phase 2 bổ sung `account.active` ngay sau Sanctum trong middleware priority.
User/Employee model events gọi `User::revokeSessions()` khi disable, nghỉ việc hoặc
xóa để thu hồi toàn bộ bearer token và database session. Guard bắt cả thay đổi
query-builder/import khi request tiếp theo tới; không sửa HR state hoặc mật khẩu.
Standalone account active không liên kết Employee giữ RBAC hiện có (login vẫn có
quy tắc Employee riêng). Quy trình activation SEC-03 mới chỉ là đề xuất chờ duyệt.

Security Phase 3 B1 tái sử dụng ranh giới case hiện hữu qua `CaseFile::visibleTo/isVisibleTo`
(case.view + case chưa xóa), không thêm membership/schema. Workflow review tự kiểm tra
parent access và quan hệ task/document/submission/file. Mutation chỉ trả raw task khi
TaskVisibility cho phép; reviewer file thiếu quyền xem task nhận task=null. Approval Queue
C-001 lọc theo cùng case scope; `ApprovalContextAccess` kiểm tra các reference hồ sơ/task
trong JSON general approval cho list/transition/notification. Không đổi approval workflow.
User permission resolver từ chối tên sai/không có trong catalog trước legacy admin shortcut;
legacy authority và các seeder khôi phục quyền hợp lệ chưa cutover. SEC-01/02/06 giữ nguyên.

Security B2.2 (2026-10-20) thêm EmployeePolicy/RolePolicy thật và
`AdministrativeRoleService` (policy + transaction + required audit, không API mới).
`AdminContinuityGuard` request-scoped khóa singleton row `security_administration_state.id=1`
trước snapshot/write/recheck/audit. User/Employee/Role/Permission save/delete wrappers
và `AdministrativeBelongsToMany` bảo vệ standard pivot writers, kể cả quiet/force-delete;
không chỉ observers. Ordinary login timestamps/attendance không đi qua admin audit lock.
Canonical Admin/essential grants/active linked Employee tạo conservative protection floor,
không phải chứng nhận usable Admin: `AdministrativeAuthentication` chưa có activation/MFA
adapter, default implementation luôn deny mutation proof/replacement readiness. Không
coi active/pending account hoặc bearer là MFA. Chưa cutover resolver hoặc tạo Admin.
Guard marker phân biệt chưa từng thấy canonical Admin với mất Admin sau khi đã observe;
bootstrap/recovery protocol thật còn chưa triển khai. Missing guard schema với canonical
Admin fail-closed; legacy-only HR trên schema cũ giữ required audit + existing permission
row lock, không auto-migration hoặc canonical fallback. Raw/bulk SQL, query-builder writes, migrations,
seeders và operator bypass cần controls vận hành; SQLite không chứng nhận MySQL race parity.
Required audit cho account creation, legacy role assignment/deletion API và canonical
entitlement/model/pivot transitions dùng cùng DB transaction; logger login/attendance
vẫn fail-open. Audit model append-only; audit/query-builder/DB-operator retention còn cần
controls. Projection PII giữ compatibility legacy đã duyệt nhưng Admin pivot mới chỉ
đọc private fields khi có explicit grant; Employee summary whitelist không đổi.

## Nền tảng thu thập tài liệu theo loại hồ sơ (Phase 1A)

Miền chuẩn là `clients → case_files → case_documents ↔ received_documents`: client là khách hàng, case_file là 案件, case_document là một mục checklist, received_document là metadata của tài liệu/file/phiên bản thực nhận. Pivot `case_document_received_documents` hỗ trợ quan hệ nhiều–nhiều với liên kết duy nhất cho từng cặp.

Danh mục mới đi theo `case_types → case_type_document_rules → document_types`. Rule mô tả tài liệu ứng viên, không khẳng định nghĩa vụ pháp lý; mặc định `conditional`. DocumentType có code ổn định và document_group độc lập prefix. Model mới khai báo quan hệ với case, checklist, rule, prerequisite và employee; chưa có UI/API, seed master hoàn chỉnh hay tự sinh checklist theo rule mới.

CaseDocument có bốn trục varchar độc lập: necessity, collection, fulfillment, review; trạng thái ban đầu lần lượt là undetermined/not_started/undetermined/unreviewed. Constants nằm trong model để dùng khi triển khai validation ở phase sau. Trạng thái legacy và `file_url` vẫn phục vụ API/UI hiện tại; không tự chuyển URL sang received_documents và không tự đồng bộ các trạng thái. Template engine hiện tại không thay đổi.

V2 đã bỏ model/tool runtime của `matters/tasks`; B2 local đã hoàn tất. Cleanup local không còn trong chuỗi migration deploy. DB phát triển mới chạy migrate → master seed → command local `themis:v2-cleanup-legacy --confirm-local` để bỏ hai bảng legacy **rỗng**; không tự chạy trên remote. DB local đã hoàn tất B2 giữ nguyên lịch sử, không chạy lại cleanup. Chi tiết trong [V2_MIGRATION_PATH.md](V2_MIGRATION_PATH.md). `case_files` là 案件 chuẩn, `case_tasks` là việc của hồ sơ, `employee_tasks` là công việc nhân viên. Không ánh xạ ID legacy sang hai miền task còn lại. AI page/mascot/provider và approval list/approve/reject được giữ, nhưng hai skill legacy và execution cũ bị vô hiệu hóa. Không upload file, OCR hay gọi Google Drive trong cleanup.

### Phase 1C — official candidate rules

Master JSON và `CaseTypeDocumentRuleMasterSeeder` cung cấp 103 rule ứng viên cho hai root canonical 労災/交通事故, liên kết 107 purpose. Rule identity được unique ở DB; `master_source` phân biệt rule seed với custom. Seed chỉ cập nhật metadata thuộc nguồn chính thức và bổ sung purpose, không sửa hồ sơ/checklist hoặc đánh giá điều kiện. Chi tiết mapping, provenance và kiểm thử: [PHASE_1C_RULE_MASTER.md](PHASE_1C_RULE_MASTER.md). Generator backend Phase 1D nằm trong service riêng mô tả bên dưới.

### Phase 1D — explicit checklist generation action

`app/Services/CaseDocumentChecklistGenerator.php` tạo candidate từ rule của selected type và lineage: nearest rule metadata, latest effective version mỗi cấp, union purpose, snapshot ngữ cảnh và necessity undetermined. Transaction khóa CaseFile, chỉ thêm mục thiếu, không ghi đè quyết định hoặc snapshot cũ. Generator chỉ chạy qua thao tác initialize tường minh, không tự nối vào creation API. Không thay thế `CaseDocumentChecklistService`. Xem [PHASE_1D_CHECKLIST_GENERATOR.md](PHASE_1D_CHECKLIST_GENERATOR.md).

### Vòng đời tạo案件 V2 — backend patch trước C0

`POST /case-files` → CaseFile mới với **0 case_documents** → GET `document-collection/initialization-preview` (chỉ đọc) → người dùng xác nhận → POST `document-collection/initialize` → V2 generator. `CaseFileController::store` không còn gọi `applyDefaultTemplate`, kể cả khi có template legacy đang hiệu lực. Không thay payload/response shape, quyền hoặc audit tạo案件; không ghi lịch sử initialize khi tạo案件. Activity initialize chỉ được ghi khi endpoint V2 thực sự tạo item.

Intake frontend dùng progressive profiling: thông tin Client/案件 tối thiểu luôn hiển thị, còn `employments` là mảng tùy chọn. Với client mới, `CaseFileController::store` tạo Client, các `client_employments` đã gửi và CaseFile trong cùng transaction; client đã có chỉ dùng `client_id`.勤務先 thuộc Client chứ không thuộc riêng CaseFile, được eager-load trong workspace và quản lý tiếp qua nested CRUD `/clients/{client}/employments`. Luồng xác nhận trước submit, quyền và quy tắc không tự khởi tạo checklist vẫn giữ nguyên.

Hạ tầng template legacy là deprecated/compatibility-only: service và `POST /case-files/{id}/apply-document-template` vẫn tồn tại để phục vụ thao tác tường minh, không phải luồng V2 chuẩn. Không migrate template, sửa hồ sơ cũ hoặc xóa tài liệu; thay đổi chỉ ảnh hưởng việc tạo案件 mới.

Kiểm chứng patch ngày 2026-08-31: CaseFile/workspace/initialization **29 tests / 615 assertions PASS**; toàn bộ backend (gồm generator và collection API) **344 tests / 3.624 assertions PASS**. Regression đi từ POST tạo案件 có active legacy template qua preview → initialize → chạy lại cho cả 4 parent/subtype chính thức (55/48/48/55); xác minh không tự gọi hai engine, không tạo activity giả và giữ dữ liệu cũ. Tests chạy `APP_ENV=testing`, SQLite `:memory:`, không dùng MySQL vận hành. Frontend production build PASS, còn cảnh báo bundle >500 kB hiện có. Không migration/seed DB local, deploy hoặc tiếp tục UI C0 trong patch này.

### API 資料収集 V2 (Phase 1E-A)

`CaseDocumentCollectionController` cung cấp ba route GET list, GET detail và PATCH dưới `case-files/{caseFile}/document-collection`; dùng `case.view`/`case.update` của CaseWorkspace, không thêm ACL riêng theo assignee. Hai Laravel Resources chỉ xuất các trường theo hợp đồng, không dump model. List lọc theo giá trị hồ sơ, eager-load quan hệ, paginate, sort whitelist và summary toàn case; ID item giữ độc lập dù cùng document type. PATCH khóa case rồi item, validate trạng thái/cặp ngày đã lưu và ghi before/after qua `CaseWorkspaceAuditService` cùng transaction. Snapshot/master và legacy status/file_url/version không được sửa từ route này. ReceivedDocument chỉ biểu diễn metadata, luôn lọc cùng case kể cả pivot sai. Không gọi generator hoặc thay create/template/AI/frontend workflow. Hợp đồng đầy đủ và policy necessity/overdue ở [API.md](API.md#v2-資料収集--phase-1e-a).

### Explicit initialization (Phase 1E-B)

`CaseDocumentInitializationController` thêm preview GET và initialize POST trước route động collection item. `CaseDocumentChecklistGenerator::previewForCase()` và `generateForCase()` dùng chung private planner (lineage, effective rules, purposes, existing/manual guard); không copy logic vào controller. Generator giữ parent lock/current document read và transaction; outer transaction ở endpoint cần cho kiểm tra case type và rollback cả generation khi activity lỗi. `ChecklistPlanningException` tách lỗi cấu hình domain để trả 422 an toàn, không nuốt lỗi DB/audit. No-op không tạo activity. Không nối generator vào create CaseFile hoặc frontend. Xem [API.md](API.md#v2-checklist-initialization--phase-1e-b).

### Frontend 資料収集 (Phase 1E-C)

`CaseWorkspacePage` bổ sung tab 資料収集, lazy-load `features/document-collection`. Feature dùng Axios hiện có cho preview → xác nhận → initialize, list/filter/page/summary và detail/PATCH; không tự sinh checklist khi tạo CaseFile. Mockup đã duyệt tiếp tục tồn tại, dùng chung list/inspector shell/CSS nhưng tách hoàn toàn dữ liệu mô phỏng. Nhân viên lấy từ `/organization`, lịch sử lọc metadata của workspace hiện có. Không đổi backend hoặc workflow file/approval. Chi tiết kiểm thử và giới hạn ở [DOCUMENT_COLLECTION_INTEGRATION.md](frontend/DOCUMENT_COLLECTION_INTEGRATION.md).

## Quy ước trạng thái

### Unified case history

`CaseHistoryController` paginates the existing visible `case_activities` and
legacy `case_meeting_logs` as one normalized timeline. Communications are validated
structured metadata on `case_activities`; automatic audit is still produced only
by `CaseWorkspaceAuditService`. Create/edit plus audit are atomic; system events
have no write UI/API. Explicit next-action task creation reuses standalone
`CaseTaskService::createStandalone`, with case/activity locks and a stored source
link preventing repeats. No new tables or migration. See
[CASE_HISTORY.md](frontend/CASE_HISTORY.md) for contracts, compatibility and scope.

Task privacy dùng `TaskVisibility::scopeAssignment` chung cho `CaseTask::visibleTo`
và `EmployeeTask::visibleTo`; User ID không được dùng thay Employee ID. Case task
scope giữ `case.view` và loại task thuộc case đã soft-delete. REST, AI query,
workspace/options/task counts đều dựa vào scope này. Collection list/detail là
ngoại lệ tường minh: tiến độ tài liệu/file/assignee/deadline được xem theo `case.view`,
không phải task assignment; task descriptions và raw task records vẫn private.
Level 1–3 không có `task.view_all`; Level 4/5 được cấp qua RBAC, không qua
`task.assign`. Từ B2.5 `TaskVisibilityPermissionSeeder` chỉ đăng ký catalog;
không cập nhật pivot. Các Level grants ở trên là cấu hình historical/fixture,
không phải instruction tự đặt lại quyền mỗi deploy.
Không cần migration schema. Các task/audit records được giữ, chỉ lọc response.

Required-document task workflow được tập trung trong `CaseTaskWorkflowService`.
Controller không nhận status tùy ý: assign tạo `unaccepted`; assignee accept rồi
submit; Level 4/5 review chính xác submission mới nhất. Manual upload và C-001
đều kết thúc ở cùng `case_task_submissions`; received registration dùng file/link
hiện có với `received_document_id`, Task uploads vẫn dùng Google Drive. RBAC dùng
`task.manage`/`task.review`; từ B2.5 `TaskWorkflowPermissionSeeder` không sửa grants
của bất kỳ Level/custom role nào. `期限超過` và trạng thái 必要資料 là
derived response, không phải state ghi thêm.

`RequiredDocumentAccess` tách document viewing khỏi action capabilities.

Tên file mới dùng `CaseFile::filenameReference()` lấy reference_number đã cấp theo loại hồ sơ, với fallback CASE-id và làm sạch phần mã cho filesystem. CaseTaskWorkflowService (upload), C001DocumentWorkflowService (Excel/PDF), DocumentPdfRenderer (PDF download/Drive) dùng chung quy tắc này. Khóa storage/retry và quan hệ vẫn theo ID nội bộ; tên của submission/artifact đã lưu là metadata lịch sử, không tự đổi lại theo mã hiện tại.
`RequiredDocumentFileReview` chỉ review latest collected/manual file; task-bound
files tái sử dụng `CaseTaskWorkflowService`, file không có task không tự tạo task.
Received upload dùng version tiếp theo và giữ file/review cũ. Return reason/detail
và reviewer/time lưu trên record, history dùng `CaseWorkspaceAuditService` với
`document_file_event`, không thêm logging framework. Generated-document approval
vẫn là luồng riêng. Migration additive `2026_10_09_100000` phải được áp dụng khi
phát hành backend; không backfill confirmation hoặc chạy trên DB vận hành bởi agent.


| Miền | Giá trị |
| --- | --- |
| Attendance | `working`, `break`, `outside`, `offline` |
| Browser presence | `online`, `offline` từ heartbeat Sanctum (`personal_access_tokens.last_used_at`) |
| Work session | `active`, `completed` |
| Employee task | `pending`, `accepted`, `in_progress`, `completed` |
| Case required-document task | `unaccepted`, `in_progress`, `pending_review`, `changes_requested`, `completed`, `cancelled` |
| User role | `employee`, `manager`, `admin` |
| Employee | `active`, `on_leave`, `resigned` |

Luồng chấm công: `working` → `break`/`outside`/`offline`; khi quay về `working`, thời điểm kết thúc nghỉ/ra ngoài được đóng. Chuyển sang `offline` tự kết thúc work session đang active. Khi mở work session mới, phiên active trước đó cũng tự hoàn tất trong transaction.

Browser presence độc lập với chấm công. Frontend gửi heartbeat mỗi 30 giây; organization coi user online khi có ít nhất một token hợp lệ được dùng trong 90 giây gần nhất. Nếu không còn presence thì UI hiển thị offline dù attendance vẫn đang mở; nếu có presence thì ưu tiên nhãn attendance `working/break/outside`, hoặc `online` khi chưa chấm công. Logout xóa token hiện tại; đóng toàn bộ tab sẽ hết presence theo timeout mà không làm thay đổi attendance.

Luồng giao việc: manager/admin tạo task `pending`; nhân viên xác nhận (`accepted`), bắt đầu (`in_progress`) và hoàn tất (`completed`).

### 在留申請進捗管理 (Phase 1)

Google Drive Excel là source of truth. `VisaProgressController` lấy dashboard từ cache 60 giây (hoặc bỏ cache bằng `?refresh=1`), `GoogleDriveService` tải file vào storage tạm, `VisaProgressSpreadsheetService` đọc xong rồi file tạm được xoá. Khi workbook có đủ sheet vận hành, service ghép `本人情報` (thông tin và `在留期限`), `資料管理` (`追完期限 1回目〜3回目`) và `請求関係` (`メッセージリンク`) theo `案件ID`. Deadline lưu trú và deadline nộp bổ sung được trả độc lập, theo nhóm status nghiệp vụ, để dashboard hiển thị hai luồng cảnh báo riêng. Phase 1 không tạo bảng database, không ghi Excel/Google Drive và không chạy scheduler.

### 社内チャット (Phase 1 source implementation)

`InternalChatProvider` là nguồn state duy nhất cho panel trong 社員ルーム và floating drawer ở các route đã xác thực khác. Polling theo cursor chờ 10 giây khi Chat mở, 30 giây khi Chat đóng và 60 giây khi tab ẩn. Tab trở lại hiển thị sẽ đồng bộ ngay. Provider chặn request chồng, tăng thời gian chờ tối đa 120 giây khi gặp lỗi và hủy request khi phiên kết thúc. Backend chọn duy nhất `THEMIS_GENERAL` qua singleton_slot=1, không chọn theo office. Active User/Employee/Office là eligibility; sender lấy từ Sanctum. Browser không được cung cấp sender/room/office. Không có private/case/department/task channel.

Tin nhắn, bản JP/VI và read cursor được lưu trong `chat_rooms`, `chat_messages`, `chat_read_states`. `ChatTranslationProvider` là boundary duy nhất cho dịch; binding mặc định `PendingChatTranslationProvider` không gọi dịch vụ ngoài và giữ nguyên văn bản với trạng thái `pending`. Schema Chat đã kích hoạt local. Migration tiếp theo `2026_11_02_210000_make_internal_chat_singleton.php` hợp nhất lịch sử cũ, giữ message IDs/content và reset read cursor bảo thủ một lần. Trạng thái apply xem báo cáo Chat singleton.

Poll xác nhận delivered từ ID thực nhận trong trang delta. Chỉ panel đang hiển thị mới quan sát tin đến qua IntersectionObserver để gửi read. Một lượt query lấy thành viên và cursor cho toàn bộ nhóm receipt. Receipt cập nhật theo tối đa 50 ID tin đã gửi cùng delta poll và theo trang khi mở lịch sử cũ.

MessageList dùng cửa sổ theo vị trí cuộn, tối đa 80 row được mount; spacer giữ chiều cao lịch sử và đo lại row bằng ResizeObserver. Neo theo ID/vị trí pixel khi thêm lịch sử hoặc đổi chiều cao; ghim/trích dẫn/nhảy chưa đọc có thể mount đích ngoài cửa sổ. Read observer chỉ xác nhận row thật còn nằm trong viewport lúc flush. ChatAttachment lấy thumbnail private 512px qua API; mở ảnh lớn/download mới tải binary gốc, hủy request và revoke Blob URL khi unmount/đóng ảnh. Backend ChatAttachmentThumbnailService tạo cache theo nhu cầu, kiểm tra quyền qua InternalChatService trước mọi lần phục vụ. Xem [INTERNAL_CHAT_PERFORMANCE](features/INTERNAL_CHAT_PERFORMANCE.md); thay đổi hiện chỉ ở local, không thêm schema/dependency.

## Quick history workspace

Sidebar dẫn tới `/quick-history`, dùng MainLayout và các thành phần UI dùng chung. Module frontend `src/features/quick-history` cung cấp danh sách, tìm tên/nội dung, bộ lọc người thêm/ngày sự việc và form thêm. API `QuickHistoryController` lưu `QuickHistoryEntry` trong MySQL; tác giả/thời gian thêm được xác định ở backend. Tên tự nhập là bản ghi lịch sử dùng chung, không tạo Client. Khi chọn Client hiện có, cả gợi ý và lịch sử đều áp dụng `CaseAccessService::clientsVisibleTo` cùng quyền case.view. Việc thêm lịch sử không cấp quyền hoặc thay đổi hồ sơ/task/tài liệu. Danh sách tải lại khi tạo thành công hoặc bấm làm mới; không có polling nền.

Từ 2026-12-01, form Quick History chọn khách từ folder trực tiếp dưới root demo v2 qua DriveWorkspaceService; lưu drive_root_id/drive_folder_id và client_name snapshot trong DB, link mở đúng folder trong demo v2. Không tạo file ghi chú trên Drive. Mọi liên kết được backend xác nhận là folder sống, trực tiếp dưới root cấu hình và dùng cùng quyền active User/Employee + case.view. Entry Drive chỉ được đọc trên root hiện tại khi feature bật; legacy Client SQL và ghi chú tên tự nhập giữ quy tắc cũ, không tự map tên. Xem [QUICK_HISTORY_DRIVE_CUSTOMERS](features/QUICK_HISTORY_DRIVE_CUSTOMERS.md).

Picker dùng customerChoices/customerFolders riêng với cache server 60 giây và metadata tối giản. useDriveCustomerDirectory tải catalog sau feed, giữ tên/ID trong bộ nhớ của trang theo user và lọc tại máy khi gõ; không dùng listing toàn bộ Drive hay gọi API theo từng từ khóa. Khi tạo note, backend tiếp tục xác nhận trực tiếp Drive. Không đổi schema trong tối ưu này.

Quy tắc chung tên folder khách Drive owner chốt 2026-12-02 là `フリガナ（地域・案件種別）・顧客コード`; implementation tại DriveWorkspaceClientFolders và frontend clientFields, rename khách tại root kiểm tra cùng mã/loại. Đọc [DRIVE_CUSTOMER_NAMING](features/DRIVE_CUSTOMER_NAMING.md) trước khi đổi logic đặt tên/hiển thị mã này. Không áp lên tên file hoặc bộ mã CaseFile cũ.

## Đăng ký hồ sơ theo loại — 2026-11-27

NewCaseDialog hiển thị 8 loại từ case-types và preview PREFIX-… + tên khách; không lấy số tiếp theo bằng request đọc. Khi xác nhận tạo, CaseFileController gọi CaseReferenceNumber trong cùng transaction với client/case/audit. Khóa case_reference_counters theo prefix tuần tự hóa các lượt cấp số cùng loại. Danh sách/workspace tiếp tục dùng reference_number trả từ API và ID nội bộ để điều hướng. Không đổi quy trình tài liệu, task, phê duyệt hoặc Google Drive.

## Thu thập tài liệu cho các loại mới — 2026-11-27

CleanV2MasterSeeder gọi SharedCaseDocumentRuleSeeder sau master gốc. Seeder mới dùng hợp chốt từ JSON master v1, 78 document_code duy nhất, để đăng ký ứng viên cho sáu root H/M/K/Z/T/KK. Tái dùng nguyên generator/preview/initialize/collection và kiểm quyền hiện tại; không thêm fallback động hoặc nhân bản định nghĩa tài liệu. Case tạo mới vẫn không tự khởi tạo checklist; initialize chỉ tạo ứng viên chưa phán định. Rule gốc R/KT và checklist lịch sử giữ nguyên. Báo cáo: features/SHARED_COLLECTION_CANDIDATES.md.

## Thêm tài liệu riêng từ 必要資料 — 2026-11-27

RequiredDocumentsPanel mở ManualDocumentDialog qua capability riêng operations.add_documents. CaseOperationalAccess cho phép luật sư/Admin có document.create hoặc nhân viên được ủy quyền theo hồ sơ; cờ add_documents mặc định false và không cấp quyền chọn/bỏ tài liệu mẫu. Controller kiểm tra lại role/grant/write scope dưới khóa hồ sơ; tạo tài liệu có mã/mô tả/người tạo/thời gian + audit trong transaction. Unique mã theo hồ sơ và kiểm tra mã mẫu tránh trùng; retry dùng request_key. Refresh danh sách/workspace và mở inspector mới sau thành công. Không đi qua master seeder hoặc thay generator; file/task/duyệt tiếp tục dùng luồng hiện có. Xem features/MANUAL_REQUIRED_DOCUMENTS.md.

## Demo quản lý hồ sơ v2 — 2026-11-30, local

Ghi chú 2026-12-01: entry BusinessQuest của `/quests/*` hiện mount CaseManagementPaused theo yêu cầu owner, nên trang cũ và link hồ sơ trực tiếp hiện thông báo một thời gian thay vì mount luồng cũ. Không khóa API hoặc sửa quyền/schema/dữ liệu. Có liên kết tới Drive v2; Sidebar đánh dấu 一時停止, tách workspace scroll và settings cố định. Xem [CASE_MANAGEMENT_UI_PAUSE](features/CASE_MANAGEMENT_UI_PAUSE.md).

Route lazy `/drive-workspace-v2`, Sidebar với `case.view`, frontend `features/drive-workspace` dùng MainLayout/shared UI/theme. DriveWorkspaceController → DriveWorkspaceService (quyền/root/containment/idempotency) → DriveWorkspaceGateway (Drive v3 protocol) → GoogleDriveService (kết nối OAuth hiện có). Root demo cấu hình riêng, mặc định disabled; không fallback vào root hồ sơ chính. Owner cấp toàn bộ kho demo cho nhân viên active có case.view; không mở quyền chọn tài liệu mẫu.

Drive là nguồn cây/file; MySQL chỉ lưu journal intent và metadata, không mirror binary/Client/CaseFile. Đọc metadata theo cursor 100 mục/lượt, frontend hiển thị 10 mục/trang sau bộ lọc; tìm trong folder và chỉ đọc lại khi điều hướng, người dùng yêu cầu hoặc ghi thành công. Đã bỏ refresh focus/30 giây để giữ vị trí đang xem. DriveItemActions gom capability cũ trong menu portal; dòng folder có vùng bấm rộng. Thay đổi app ghi trực tiếp Drive. Nội dung nhị phân cũ được pin trước replace; xóa dùng trash/restore. Request UUID/hash và provider marker tránh tự lặp write khi timeout; preflight version không bảo đảm cập nhật nguyên tử với sửa trực tiếp ngoài Drive nếu không có ETag. Không thay luồng tài liệu/task/duyệt cũ. Xem [DRIVE_WORKSPACE_V2](features/DRIVE_WORKSPACE_V2.md).

Từ 2026-12-01, DriveWorkspaceClientFolders xử lý catalog CaseType active, Katakana, reservation mã theo root/prefix và nhận diện loại folder cũ. Reserve dùng counter riêng + journal client metadata trong transaction ngắn sau khi scan root Drive live/trash; gửi marker/reference/type và description khi tạo folder. Frontend DriveWorkspaceClientFields/ clientFields cung cấp form bốn trường, preview và lỗi theo trường; root listing thêm bộ lọc loại theo cursor. Không đổi số CaseFile hoặc folder cũ. Số đã reserve không tái sử dụng cả khi Drive lỗi hoặc thử QA.

## Admin-issued password reset with retained employee MFA — local 2026-12-02

The existing Sanctum/MFA admission remains unchanged for business sessions. A managed temporary-password handover for an ordinary confirmed-MFA employee now issues a pre-authentication password_reset_mfa challenge, not a PAT. POST /mfa/password-reset/complete verifies the existing authenticator and updates only the password under the administration/audit transaction; session issuance requires a separate clean login afterward. Unconfirmed MFA records remain ordinary no-MFA accounts. No new persistence layer or schema; see [recovery flow](features/ADMIN_PASSWORD_RESET_RESTORATION.md) and [authentication UI](frontend/AUTHENTICATION.md).
