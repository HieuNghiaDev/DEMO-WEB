<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CaseFile;
use App\Services\ApprovedDocumentExportService;
use App\Services\CaseOperationalAccess;
use App\Services\GoogleDriveProvisioningService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;

class ApprovedDocumentExportController extends Controller
{
    public function show(Request $request, CaseFile $caseFile, GoogleDriveProvisioningService $folders): JsonResponse
    {
        Gate::authorize('view', $caseFile);
        $ready = Schema::hasColumn('approved_document_exports', 'revision');
        $counts = $ready ? DB::table('approved_document_exports')->whereIn('case_document_id', $caseFile->documents()->select('id'))
            ->selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status')->all() : [];
        return response()->json(['folder' => $folders->approvedDocumentsState($caseFile), 'counts' => $counts,
            'can_sync' => $ready && CaseOperationalAccess::capabilities($request->user(), $caseFile->id, true)['review_tasks']])
            ->header('Cache-Control', 'no-store, private');
    }

    public function store(Request $request, CaseFile $caseFile): JsonResponse
    {
        Gate::authorize('view', $caseFile);
        CaseOperationalAccess::authorize($request->user(), $caseFile->id, 'review_tasks');
        abort_unless(Schema::hasColumn('approved_document_exports', 'revision'), 503, '同期の準備ができていません。');
        abort_unless($request->all() === [], 422);
        // This only schedules existing approvals; no file becomes approved through this endpoint.
        DB::transaction(function () use ($caseFile, $request): void {
            $case = CaseFile::whereKey($caseFile->id)->lockForUpdate()->firstOrFail();
            Gate::authorize('view', $case);
            CaseOperationalAccess::authorize($request->user(), $case->id, 'review_tasks');
            foreach ($case->documents()->pluck('id') as $id) ApprovedDocumentExportService::request($id);
        });
        return response()->json(['status' => 'queued'], 202)->header('Cache-Control', 'no-store, private');
    }
}
