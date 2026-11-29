<?php

namespace App\Services;

use App\Jobs\SyncApprovedDocument;
use App\Models\CaseDocument;
use App\Models\CaseTaskSubmission;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

/** A durable projection of approved evidence, never a new approval authority. */
class ApprovedDocumentExportService
{
    public function __construct(private GoogleDriveService $drive, private GoogleDriveProvisioningService $folders) {}

    public static function request(int $documentId): void
    {
        // Allows an additive rollout before the dedicated migration, without changing approval results.
        if (! Schema::hasColumn('approved_document_exports', 'revision')) return;
        DB::transaction(function () use ($documentId): void {
            DB::table('approved_document_exports')->insertOrIgnore([
                'case_document_id' => $documentId, 'status' => 'pending', 'revision' => 0, 'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('approved_document_exports')->where('case_document_id', $documentId)
                ->update(['revision' => DB::raw('revision + 1'), 'status' => 'pending', 'updated_at' => now()]);
            DB::afterCommit(function () use ($documentId): void {
                try {
                    SyncApprovedDocument::dispatch($documentId);
                } catch (Throwable) {
                    // The pending row survives queue outages and is recovered by drive:sync-approved.
                    Log::warning('Approved document export awaiting queue recovery.', ['document_id' => $documentId]);
                }
            });
        });
    }

    /** Highest approved version; a newer pending/rejected version does not displace it. */
    public function source(CaseDocument $document): ?array
    {
        $candidates = [];
        foreach ($document->taskSubmissions()->where('review_status', 'approved')->whereNotNull('reviewed_at')
            ->whereNull('case_generated_document_id')->where('source_type', 'manual_upload')->whereNull('received_document_id')->get() as $file) {
            $candidates[] = ['kind' => 'submission', 'id' => $file->id, 'version' => $file->version,
                'at' => $file->reviewed_at->getTimestamp(), 'provider' => $file->storage_provider,
                'file_id' => $file->external_file_id, 'filename' => $file->filename];
        }
        foreach ($document->receivedDocuments()->where('review_status', 'approved')->whereNotNull('reviewed_at')
            ->where('case_file_id', $document->case_file_id)->get() as $file) {
            // Generated evidence must use its legal decision and artifact, not a received-file alias.
            if (CaseTaskSubmission::where('received_document_id', $file->id)->where(fn ($q) => $q
                ->whereNotNull('case_generated_document_id')->orWhere('source_type', 'auto_generated'))->exists()) continue;
            $id = null;
            if ($file->storage_type === 'google_drive') {
                $parts = parse_url((string) $file->external_url);
                if (($parts['scheme'] ?? '') === 'https' && ($parts['host'] ?? '') === 'drive.google.com') {
                    if (preg_match('~^/file/d/([\w-]+)(?:/|$)~D', $parts['path'] ?? '', $match)) $id = $match[1];
                    elseif (in_array($parts['path'] ?? '', ['/open', '/uc'], true)) {
                        parse_str($parts['query'] ?? '', $query);
                        $id = is_string($query['id'] ?? null) ? $query['id'] : null;
                    }
                }
            }
            $candidates[] = ['kind' => 'received', 'id' => $file->id, 'version' => $file->version,
                'at' => $file->reviewed_at->getTimestamp(), 'provider' => $file->storage_type,
                'file_id' => $id, 'path' => $file->storage_path, 'filename' => $file->original_filename ?: $file->title];
        }
        foreach ($document->generatedDocuments()->with('artifacts', 'template.documentType')
            ->where('workflow_status', 'approved')->whereNotNull('approved_at')->get() as $generated) {
            // C001 is published only with an immutable legal receipt; generic status is insufficient.
            if (($document->documentType?->code === 'C-001' || $generated->template?->documentType?->code === 'C-001')
                && (! Schema::hasTable('c001_legal_decisions') || ! DB::table('c001_legal_decisions')
                    ->where('case_generated_document_id', $generated->id)->exists())) continue;
            $artifact = $generated->artifacts->where('artifact_type', 'pdf')->where('storage_provider', 'google_drive')->first();
            if (! $artifact) continue;
            $candidates[] = ['kind' => 'generated', 'id' => $generated->id, 'version' => $generated->version,
                'at' => $generated->approved_at->getTimestamp(), 'provider' => 'google_drive',
                'file_id' => $artifact->external_file_id, 'filename' => $artifact->filename];
        }
        usort($candidates, fn ($a, $b) => [$b['version'], $b['at'], $b['id'], $b['kind']] <=> [$a['version'], $a['at'], $a['id'], $a['kind']]);
        return $candidates[0] ?? null;
    }

    public function sync(int $documentId): void
    {
        $revision = null;
        try {
            Cache::lock('drive.approved-document.'.$documentId, 180)->block(1, function () use ($documentId, &$revision): void {
                // Serialize workers only. No database locks are held during provider I/O, so approvals never wait on Drive.
                $row = DB::table('approved_document_exports')->where('case_document_id', $documentId)->first();
                if (! $row) return;
                $revision = $row->revision;
                $document = CaseDocument::find($documentId);
                if (! $document || ! $document->caseFile) throw new RuntimeException('Missing export source.');
                $source = $this->source($document);
                if (! $source) {
                    DB::table('approved_document_exports')->where('id', $row->id)->where('revision', $revision)
                        ->update(['status' => 'empty', 'updated_at' => now()]);
                    return;
                }
                $folder = $this->folders->provisionApprovedDocuments($document->caseFile);
                $marker = hash('sha256', config('app.key').'|approved-document|'.$documentId);
                $key = hash('sha256', json_encode($source, JSON_THROW_ON_ERROR));
                $baseName = preg_replace('/^(?:CASE-\d+|[A-Z]+-\d+)_DOC-\d+_v\d+_/', '', $source['filename']);
                $name = $document->caseFile->filenameReference().'_DOC-'.$documentId.'_v'.$source['version'].'_'
                    .preg_replace('/[\\\\\/:*?"<>|\x00-\x1F]+/u', '-', mb_substr($baseName, 0, 160));
                $bytes = null;
                $mime = null;
                if ($source['provider'] === 'upload') {
                    $path = $source['path'] ?? '';
                    if (! is_string($path) || ! str_starts_with($path, 'case-received-documents/'.$document->case_file_id.'/')
                        || str_contains($path, '..') || ! Storage::disk('local')->exists($path)
                        || Storage::disk('local')->size($path) > 20 * 1024 * 1024) throw new RuntimeException('Unavailable local evidence.');
                    $bytes = Storage::disk('local')->get($path);
                    $mime = (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) ?: 'application/octet-stream';
                } elseif ($source['provider'] !== 'google_drive' || ! is_string($source['file_id'])
                    || ! preg_match('/^[\w-]+$/D', $source['file_id'])) {
                    throw new RuntimeException('Unsupported evidence provider.');
                }
                $exported = $this->drive->publishApprovedCopy($folder->external_folder_id, $marker, $key,
                    $name, $source['file_id'], $bytes, $mime);
                DB::table('approved_document_exports')->where('id', $row->id)->where('revision', $revision)->update([
                    'status' => 'synced', 'source_key' => $key, 'external_file_id' => $exported,
                    'synced_at' => now(), 'updated_at' => now(),
                ]);
            });
        } catch (Throwable $error) {
            if ($revision !== null) DB::table('approved_document_exports')->where('case_document_id', $documentId)->where('revision', $revision)
                ->update(['status' => 'failed', 'updated_at' => now()]);
            // Never expose provider messages, paths, OAuth tokens or file contents to the API/logs.
            throw new RuntimeException('Approved document export could not be synchronized.');
        }
    }
}
