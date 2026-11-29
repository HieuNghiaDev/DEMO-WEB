<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CaseFile;
use App\Services\CaseOperationalAccess;
use App\Services\CaseWorkspaceAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

class ManualCaseDocumentController extends Controller
{
    public function store(Request $request, CaseFile $caseFile, CaseWorkspaceAuditService $audit): JsonResponse
    {
        Gate::authorize('view', $caseFile);
        CaseOperationalAccess::authorize($request->user(), $caseFile->id, 'add_documents');
        abort_unless($request->user()->employee_id !== null, 403);
        $rules = ['request_key' => ['required', 'uuid'], 'title' => ['required', 'string', 'max:255'],
            'document_code' => ['required', 'string', 'max:64', 'regex:/^[A-Z0-9][A-Z0-9._-]*$/D'],
            'description' => ['nullable', 'string', 'max:5000'],
            'collection_source' => ['nullable', 'string', 'max:255'],
            'necessity_reason' => ['nullable', 'string', 'max:5000'], 'note' => ['nullable', 'string', 'max:5000']];
        $unknown = array_diff(array_keys($request->all()), array_keys($rules));
        if ($unknown) throw ValidationException::withMessages(array_fill_keys($unknown, 'この項目は指定できません。'));
        foreach (['document_code', 'description', 'title', 'collection_source', 'necessity_reason', 'note'] as $field) {
            if (is_string($request->input($field))) $request->merge([$field => preg_replace('/^[\s\p{Z}]+|[\s\p{Z}]+$/u', '', $request->input($field))]);
        }
        if (is_string($request->input('document_code'))) $request->merge(['document_code' => strtoupper($request->input('document_code'))]);
        $data = $request->validate($rules);
        $payload = ['document_code' => $data['document_code'], 'title' => $data['title'], 'description' => filled($data['description'] ?? null) ? $data['description'] : null,
            'collection_source' => filled($data['collection_source'] ?? null) ? $data['collection_source'] : null,
            'necessity_reason' => filled($data['necessity_reason'] ?? null) ? $data['necessity_reason'] : null,
            'note' => filled($data['note'] ?? null) ? $data['note'] : null];
        $hash = hash('sha256', json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));

        return $caseFile->getConnection()->transaction(function () use ($caseFile, $request, $audit, $data, $payload, $hash): JsonResponse {
            $case = CaseFile::whereKey($caseFile->id)->lockForUpdate()->firstOrFail();
            Gate::authorize('view', $case);
            CaseOperationalAccess::authorize($request->user(), $case->id, 'add_documents');
            // Serialize retries with the case lock; the system event identifies this creation.
            $prior = $case->activities()->where('metadata->event', 'document_collection.manual_created')
                ->where('metadata->request_key', $data['request_key'])->first();
            if ($prior) {
                abort_unless(($prior->metadata['actor_user_id'] ?? null) === $request->user()->id
                    && ($prior->metadata['request_hash'] ?? null) === $hash, 409, '同じ送信番号で異なる内容は追加できません。');
                $document = $case->documents()->find($prior->metadata['document_id'] ?? 0);
                abort_unless($document, 409, '追加済みの資料は削除されています。資料一覧を確認してください。');
            } else {
                $duplicate = $case->documents()->withTrashed()->where(fn ($query) => $query->where('document_code', $payload['document_code'])
                    ->orWhereHas('documentType', fn ($type) => $type->where('code', $payload['document_code'])))->exists();
                if ($duplicate) throw ValidationException::withMessages(['document_code' => 'この案件では資料コードが使用済みです。別のコードを入力してください。']);
                $document = $case->documents()->create([...$payload,
                    'category' => '追加資料', 'requirement_level' => 'required', 'status' => 'not_requested', 'version' => '1',
                    'is_template_generated' => false, 'necessity_status' => 'required',
                    'created_by_employee_id' => $request->user()->employee_id,
                    'necessity_decided_by_employee_id' => $request->user()->employee_id, 'necessity_decided_at' => now(),
                    'collection_status' => 'not_started', 'fulfillment_status' => 'undetermined', 'review_status' => 'unreviewed',
                    'sort_order' => ((int) $case->documents()->withTrashed()->max('sort_order')) + 1,
                ]);
                $audit->record($case, $request, '必要資料を手動追加', $document->title, [
                    'event' => 'document_collection.manual_created', 'document_id' => $document->id,
                    'request_key' => $data['request_key'], 'request_hash' => $hash,
                    'changes' => ['necessity_status' => ['before' => null, 'after' => 'required']],
                ]);
            }
            return response()->json(['document' => $document->only(['id', 'document_code', 'title', 'description', 'created_at', 'created_by_employee_id', 'necessity_status', 'is_template_generated'])], $prior ? 200 : 201)
                ->header('Cache-Control', 'no-store, private');
        });
    }
}
