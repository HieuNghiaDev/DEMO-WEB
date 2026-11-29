<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CaseFile;
use App\Services\{CaseDocumentPatternMatcher, CaseDocumentPatternService, CaseWorkspaceAuditService, GeminiClient};
use Illuminate\Http\{JsonResponse, Request};
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class CaseDocumentPatternController extends Controller
{
    public function __construct(private CaseDocumentPatternService $patterns, private CaseDocumentPatternMatcher $matcher) {}

    private function validate(Request $request, array $rules): array
    {
        $allowed = array_unique(array_map(fn ($key) => explode('.', $key)[0], array_keys($rules)));
        if ($unknown = array_diff(array_keys($request->all()), $allowed)) throw ValidationException::withMessages(array_fill_keys($unknown, 'この項目は指定できません。'));
        return $request->validate($rules);
    }

    private function response(array $data, int $status = 200): JsonResponse
    {
        return response()->json($data, $status)->header('Cache-Control', 'no-store, private');
    }

    public function index(Request $request, CaseFile $caseFile): JsonResponse
    {
        $actor = $this->patterns->authorize($request, $caseFile);
        return $this->response(['profile' => $caseFile->document_match_profile, 'profile_revision' => $this->patterns->profileRevision($caseFile),
            'source_revision' => $this->patterns->revision($caseFile), 'options' => $this->matcher->options($caseFile),
            'can_save' => $caseFile->status === 'closed' && $actor->can('decideDocumentNecessity', $caseFile),
            'eligible_documents' => $this->patterns->eligible($caseFile), 'suggestions' => $this->patterns->suggestions($caseFile, $actor)]);
    }

    public function profile(Request $request, CaseFile $caseFile, CaseWorkspaceAuditService $audit): JsonResponse
    {
        $this->patterns->authorize($request, $caseFile, true);
        $data = $this->validate($request, [...$this->matcher->rules($caseFile), 'revision' => ['required', 'string', 'size:64']]);
        DB::transaction(function () use ($caseFile, $request, $data, $audit) {
            $case = CaseFile::whereKey($caseFile->id)->lockForUpdate()->firstOrFail();
            $this->patterns->authorize($request, $case, true);
            abort_unless($this->matcher->family($case), 422, '事件類型を設定してください。');
            abort_unless(hash_equals($this->patterns->profileRevision($case), $data['revision']), 409, '比較条件が更新されました。再読み込みしてください。');
            $profile = $data['profile']; sort($profile['tags']);
            if ($case->document_match_profile !== $profile) {
                $case->forceFill(['document_match_profile' => $profile])->save();
                $audit->record($case, $request, '資料比較の条件を更新', null, ['event' => 'document_pattern.profile_updated']);
            }
        });
        return $this->index($request, $caseFile->fresh());
    }

    public function store(Request $request, CaseFile $caseFile): JsonResponse
    {
        $this->patterns->authorize($request, $caseFile, true);
        if (is_string($request->input('name'))) $request->merge(['name' => trim($request->input('name'))]);
        $data = $this->validate($request, ['request_key' => ['required', 'uuid'], 'revision' => ['required', 'string', 'size:64'],
            'name' => ['required', 'string', 'max:120'], 'confirmed_generic' => ['required', 'accepted'],
            'document_ids' => ['required', 'array', 'min:1', 'max:100'], 'document_ids.*' => ['required', 'integer', 'min:1', 'distinct']]);
        $result = $this->patterns->save($caseFile, $request, $data);
        return $this->response($result, $result['replayed'] ? 200 : 201);
    }

    public function preview(Request $request, CaseFile $caseFile, int $pattern): JsonResponse
    {
        $actor = $this->patterns->authorize($request, $caseFile, true);
        return $this->response($this->patterns->preview($caseFile, $this->patterns->accessible($actor, $pattern)));
    }

    public function apply(Request $request, CaseFile $caseFile, int $pattern): JsonResponse
    {
        $actor = $this->patterns->authorize($request, $caseFile, true);
        $data = $this->validate($request, ['request_key' => ['required', 'uuid'], 'revision' => ['required', 'string', 'size:64'],
            'selected_keys' => ['required', 'array', 'min:1', 'max:100'], 'selected_keys.*' => ['required', 'string', 'regex:/^[0-9]{1,20}$/D', 'distinct']]);
        return $this->response($this->patterns->apply($caseFile, $this->patterns->accessible($actor, $pattern), $request, $data));
    }

    public function explain(Request $request, CaseFile $caseFile, GeminiClient $gemini): JsonResponse
    {
        $actor = $this->patterns->authorize($request, $caseFile);
        $this->validate($request, []);
        return $this->response($this->patterns->explain($caseFile, $actor, $gemini));
    }
}
