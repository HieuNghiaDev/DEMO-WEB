# 確認済み資料 — local implementation, 2026-11-28

Each case has a new Google Drive child folder **確認済み資料**. It is a downloadable projection of the latest approved file of each document. **作成書類**, submission/received-file records, versions, review history and existing URLs remain intact. The AI document-pattern work is not extended by this change.

## Business behavior

| Event | Projection |
|---|---|
| Upload a pending file | Does not replace the approved snapshot |
| Return/reject a newer version | Previous approved snapshot stays |
| Approve a newer version | Queue synchronization; verify the new copy, then trash superseded managed copies |
| Retry the same version | Reuse the existing tagged copy; reconcile duplicate managed copies if necessary |
| Drive/queue outage | Approval remains committed; pending/failed synchronization stays visible and retryable |
| No approved file | No file is published |

Selection is by highest approved version, then approval time/record identity. Linked received/submission aliases are not exported twice. Generated documents use their approved PDF artifact, not the editable workbook. C-001 additionally requires its immutable legal-decision receipt. No generic approval gate, role, delegation or necessity-selection permission is changed.

Drive-backed files are copied without downloading their contents to PHP. Legacy received files stored on the local disk can be uploaded as approved snapshots, restricted to the existing case-received-documents directory and 20 MB. Their originals and history remain in the existing application storage; **this change does not migrate every legacy local upload into 作成書類**. External links are never fetched: unsupported sources are marked failed, without silently substituting an older approved file.

New snapshots use the current case reference, e.g. `KK-001_DOC-1162_v2_Invoice.pdf`; legacy names are not duplicated into the prefix. Names/IDs of original historical files are unchanged.

## API / UI / authorization

- `GET /api/case-files/{caseFile}/approved-documents`: case.view and existing case visibility; folder state/URL, aggregate sync counts, can_sync. Read-only, no Drive writes or calls, private no-store response.
- `POST /api/case-files/{caseFile}/approved-documents/sync`: empty JSON body only; existing case write scope plus review_tasks authority, rechecked under case lock; 6/min; returns 202 queued. It queues existing documents, **does not approve files**, and cannot change document necessity. Ordinary Staff without the review delegation cannot call it.
- 必要資料 contains a compact status row, **Driveで開く**, and **同期** for authorized reviewers. A delegated Staff reviewer may sync already approved evidence, using the same existing review authority. A non-reviewer can open the folder only with their own existing Google access; the application grants no Drive permissions.
- Pending states refresh every five seconds while mounted; focus refreshes the last known state. Counts describe the application's most recent synchronization, not continuous monitoring of manual Drive edits. Opening the Drive folder allows the normal Drive folder-download action.

## Persistence / synchronization

Migration `2026_11_28_160000_create_approved_document_exports.php` adds only `approved_document_exports`: unique case_document_id, FK RESTRICT, status pending/synced/failed/empty, source_key, external_file_id, synced_at and timestamps. `2026_11_28_161000_add_revision_to_approved_document_exports.php` adds an unsigned revision counter to this new table. No business-data backfill or role grants. Rollback refuses destructive deletion of synchronization evidence.

The existing external_storage_locations table maps `approved_documents_folder`; no change to its schema. Folder creation uses the existing provider marker, a per-case cache lock and the mapping uniqueness constraint. Existing cases obtain the folder when first synchronized; new case folder provisioning includes it.

Successful standalone-file review, task review, C001 legal final decision and approved generic-PDF storage add/increment the outbox row in their business transaction. Dispatch happens after commit on the dedicated `approved-documents` database queue. The worker reads current approved evidence, never a stale payload containing client-supplied file IDs. A per-document cache lock serializes workers; provider I/O holds no database transaction or approval-row lock. Completion/failure updates require the observed revision, so an older in-flight worker cannot erase a newer pending request. Failed dispatch leaves a durable pending row. Deployments with multiple worker hosts must share an atomic cache/lock store.

Copies are tagged with private appProperties, scoped to the destination folder and document marker. A verified destination must match its ID, parent, type, marker and source key before superseded copies can be trashed. Cleanup rechecks each candidate, excludes the source file, and never permanently deletes history or modifies sharing. Untagged/manual files are left untouched.

Ambiguous provider writes keep a cache attempt guard and reconcile by marker before retrying. If no copy can be found after an ambiguous write, the operator must inspect Drive before clearing the attempt guard; automatic blind uploads are intentionally blocked. Preserve APP_KEY and the existing persistent cache configuration. Duplicate tagged snapshots discovered later are reconciled to one verified copy.

## Running locally / later deployment

Applied **only to guarded localhost MySQL employee_management**. Existing counts preserved: case_files 24, case_documents 966, received_documents 5, case_task_submissions 9, users 10. No Railway migration, push or deployment.

The local launcher now also starts one hidden worker:

```powershell
php artisan queue:work database --queue=approved-documents --timeout=70 --sleep=3
```

Queue retry_after must exceed 70 seconds (default 90). The existing chat translation worker is separate. Production adoption will require this worker and the existing Laravel scheduler, in addition to the exact additive migration:

```powershell
php artisan migrate --path=database/migrations/2026_11_28_160000_create_approved_document_exports.php --force
php artisan migrate --path=database/migrations/2026_11_28_161000_add_revision_to_approved_document_exports.php --force
php artisan drive:sync-approved --case=54
php artisan drive:sync-approved --pending
```

The scheduler requeues pending/failed records older than 15 minutes every 15 minutes. Bulk case synchronization is explicit; existing approvals are not exported by the migration. No polling sends data to Gemini or changes AI settings.

## Verification

- **46 backend tests / 780 assertions passed**: ApprovedDocumentExportTest, GoogleDriveApprovedCopyTest, GoogleDriveProvisioningTest, CaseOperationalDelegationTest, FinalApprovalWriterTest. Includes review hook, transaction rollback, unauthorized sync/forged fields, pending-only, newer rejected/pending versions, legacy local and Drive sources, provider failure, timeout reconciliation, duplicate cleanup, unverifiable destination, incomplete search, and a newer approval scheduled during an older worker's provider call.
- **50 frontend tests passed**: documentDrive, taskUpload, fileReview, requiredWorkflowPresentation, requiredDocumentPagination. Pagination harness explicitly stubs the new independent folder component, like its other network-backed children.
- Production frontend build passed, with the existing >500 kB bundle warning. New component manually checked in a memory-only fixture at 390/768/1024/1440px without horizontal overflow, light/mobile and dark/desktop; retry status, role-dependent sync action and rejection of non-Drive URLs verified.
- Real local Staff tab for KK-001 showed the actual new folder link and zero synced files. This account already has review_tasks on this case, so it correctly sees the sync action. No role/grant changes were made.
- **Real Drive QA passed** in a separate synthetic child folder: copy v1, same-version retry, replace with v2, byte-for-byte preservation of both original synthetic PDFs. All seven artifacts created by that run were cleaned afterward; no customer file was read or altered by the test.
- Actual folder for KK-001: https://drive.google.com/drive/folders/1LcjjwD0fe4jSvk_-L7BlBWZM4RXTR02C. It is empty because this case currently has no approved file. Pending-only document 1162 was processed by the real local worker: status empty, no exported file, queue drained.

### Follow-up: both older test failures resolved — 2026-11-29

The two failures in RequiredDocumentFileReviewTest were reproduced before editing (14 tests, 2 failures). Both were test-fixture/expectation issues; no runtime approval, authorization, API or database-schema code was changed in this follow-up.

- Each test now has its own randomly named Laravel fake disk aliased to `local`, with strict filesystem errors. Teardown validates its resolved directory is exactly the expected child of framework/testing/disks before removing only that fixture. The shared pre-existing file is not deleted or used. The unsupported-upload test also seeds existing synthetic evidence and verifies both the file inventory and its exact bytes are preserved after rejected ZIP uploads.
- The outdated generated-submission success expectation is replaced by `test_generated_submission_cannot_bypass_legal_finalization_through_collected_file_or_task_review`. Ordinary collected-file confirmation returns422; generic task approve and reject return403 for the internal reviewer. Task, submission, document attributes and business history remain unchanged, and no approved-export row is created. The existing legal gate and dedicated legal approval workflow stay intact. Positive manual-file approval remains covered by the other tests.

Local rerun results:

- RequiredDocumentFileReviewTest alone: **14 tests / 252 assertions passed**.
- Combined RequiredDocumentFileReviewTest + ApprovedDocumentExportTest + GoogleDriveApprovedCopyTest + GoogleDriveProvisioningTest + CaseOperationalDelegationTest + FinalApprovalWriterTest: **60 tests / 1,029 assertions passed**.
- The same five frontend suites listed above: **50 tests passed**.
- No isolated fixture directories remained after execution; the shared pre-existing fake-storage file was left untouched.

The backend runs used SQLite `:memory:` and synthetic storage; frontend tests used their existing mocked transports. No real MySQL/Drive data, production migration, push or deployment was performed. No frontend/runtime implementation changed, so the earlier production build was not repeated for this test-only correction. These results cover the listed suites, not the entire repository test suite.

Drive API references: [files.copy](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/copy), [custom properties/search](https://developers.google.com/workspace/drive/api/guides/search-files), [File resource](https://developers.google.com/workspace/drive/api/reference/rest/v3/files).
