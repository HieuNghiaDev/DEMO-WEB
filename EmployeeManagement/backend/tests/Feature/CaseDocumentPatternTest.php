<?php

namespace Tests\Feature;

use App\Models\{CaseDocumentPattern, CaseFile, CaseType, DocumentType, Role, User};
use App\Services\{Administration\MainRoles, CaseWorkspaceAuditService, GeminiClient};
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\TestWith;
use Tests\Support\B21\B21TestCase;

class CaseDocumentPatternTest extends B21TestCase
{
    private User $lawyer;

    protected function setUp(): void
    {
        parent::setUp(); MainRoles::install();
        $this->lawyer = $this->account('pattern-lawyer', 'lawyer');
        $this->actingAs($this->lawyer, 'sanctum');
    }

    private function account(string $name, string $role): User
    {
        $user = $this->fixtureUser($name, []);
        $user->getConnection()->table('user_roles')->insert(['user_id' => $user->id, 'role_id' => Role::where('name', $role)->sole()->id]);
        return $user->fresh();
    }

    private function case(string $status = 'active'): CaseFile
    {
        $case = $this->matter();
        $case->forceFill(['is_confidential' => false, 'case_type_id' => CaseType::where('reference_prefix', 'KK')->sole()->id,
            'status' => $status, 'reference_number' => 'KK-'.str_pad((string)$case->id, 3, '0', STR_PAD_LEFT)])->save();
        return $case;
    }

    private function url(CaseFile $case): string { return "/api/case-files/{$case->id}/document-patterns"; }

    private function profile(CaseFile $case, array $extra = []): void
    {
        $revision = $this->getJson($this->url($case))->assertOk()->json('profile_revision');
        $this->putJson($this->url($case).'/profile', ['revision' => $revision, 'profile' => array_replace([
            'scenario' => 'dismissal', 'tags' => ['fixed_term', 'notice_received'], 'stage' => 'collection'], $extra)])->assertOk();
        $case->refresh();
    }

    private function source(): array
    {
        $source = $this->case('closed'); $this->profile($source);
        $type = DocumentType::create(['code' => 'C-QA', 'name_ja' => 'Generic master document', 'is_active' => true, 'description' => 'Generic master description']);
        $master = $source->documents()->create(['document_type_id' => $type->id, 'title' => 'PRIVATE SOURCE NAME',
            'description' => 'PRIVATE SOURCE DESCRIPTION', 'category' => 'QA', 'necessity_status' => 'required']);
        $manual = $source->documents()->create(['document_code' => 'ADD-QA', 'title' => 'Generic additional document',
            'description' => 'Generic description', 'category' => 'QA', 'necessity_status' => 'required',
            'note' => 'PRIVATE NOTE', 'file_url' => 'https://private.example.test/file', 'collection_source' => 'PRIVATE PERSON']);
        $snapshot = $this->getJson($this->url($source))->assertOk()->json();
        $payload = ['request_key' => (string)Str::uuid(), 'name' => 'PRIVATE PATTERN TITLE', 'confirmed_generic' => true,
            'revision' => $snapshot['source_revision'], 'document_ids' => [$master->id, $manual->id]];
        $id = $this->postJson($this->url($source), $payload)->assertCreated()->json('pattern_id');
        return [$source, $master, $manual, $id, $payload];
    }

    public function test_lawyer_saves_only_selected_required_items_from_closed_case_with_idempotency(): void
    {
        [$source, $master, $manual, $id, $payload] = $this->source();
        $this->postJson($this->url($source), $payload)->assertOk()->assertJsonPath('pattern_id', $id)->assertJsonPath('replayed', true);
        $this->postJson($this->url($source), [...$payload, 'name' => 'Different'])->assertConflict();
        $this->assertDatabaseCount('case_document_patterns', 1);
        $items = CaseDocumentPattern::sole()->items;
        $this->assertSame('Generic master document', $items[0]['title']);
        $this->assertSame('Generic additional document', $items[1]['title']);
        $this->assertStringNotContainsString('PRIVATE', json_encode($items));
        $this->assertSame(['key','document_type_id','code','title','description'], array_keys($items[1]));
        $source->update(['status' => 'active']);
        $this->postJson($this->url($source), [...$payload, 'request_key' => (string)Str::uuid()])->assertUnprocessable();
        $source->update(['status' => 'closed']);
        $this->postJson($this->url($source), [...$payload, 'request_key' => (string)Str::uuid(), 'document_ids' => [999999]])->assertUnprocessable();
        $this->postJson($this->url($source), [...$payload, 'request_key' => (string)Str::uuid(), 'confirmed_generic' => false])->assertUnprocessable();
        $this->assertDatabaseCount('case_document_patterns', 1);
    }

    public function test_matching_needs_more_than_case_type_and_filters_inaccessible_or_reopened_sources(): void
    {
        [$source, , , $id] = $this->source(); $target = $this->case();
        $this->getJson($this->url($target))->assertOk()->assertJsonCount(0, 'suggestions');
        $this->profile($target, ['scenario' => 'non_renewal', 'tags' => []]);
        $this->getJson($this->url($target))->assertOk()->assertJsonCount(0, 'suggestions');
        $this->profile($target);
        $this->getJson($this->url($target))->assertOk()->assertJsonPath('suggestions.0.id', $id)->assertJsonPath('suggestions.0.level', 'high');
        $source->forceFill(['is_confidential' => true])->save();
        $this->getJson($this->url($target))->assertOk()->assertJsonCount(0, 'suggestions')->assertDontSee('PRIVATE PATTERN TITLE');
        $this->getJson($this->url($target)."/{$id}/preview")->assertNotFound();
        $source->forceFill(['is_confidential' => false, 'status' => 'active'])->save();
        $this->getJson($this->url($target))->assertOk()->assertJsonCount(0, 'suggestions');
        $this->getJson($this->url($target)."/{$id}/preview")->assertNotFound();
    }

    #[TestWith(['staff'])]
    #[TestWith(['legal_assistant'])]
    #[TestWith(['admin'])]
    public function test_non_lawyers_cannot_read_save_profile_preview_or_apply_even_with_operational_grants(string $role): void
    {
        [$source, , , $id, $savePayload] = $this->source(); $target = $this->case(); $this->profile($target);
        $preview = $this->getJson($this->url($target)."/{$id}/preview")->assertOk()->json();
        $savePayload['revision'] = $this->getJson($this->url($source))->assertOk()->json('source_revision');
        $savePayload['request_key'] = (string)Str::uuid();
        $actor = $this->account('pattern-'.$role, $role);
        $actor->getConnection()->table('case_operational_grants')->insert(['case_file_id' => $target->id, 'user_id' => $actor->id,
            'employee_id' => $actor->employee_id, 'create_tasks' => true, 'review_tasks' => true, 'edit_overview' => true, 'add_documents' => true]);
        $snapshot = fn () => [$source->fresh()->getAttributes(), $target->fresh()->getAttributes(),
            $source->documents()->orderBy('id')->get()->map(fn ($d) => $d->getAttributes())->all(),
            CaseDocumentPattern::orderBy('id')->get()->map(fn ($p) => $p->getAttributes())->all(),
            $source->activities()->count(), $target->activities()->count()];
        $before = $snapshot();
        Http::preventStrayRequests();
        $this->actingAs($actor, 'sanctum');
        $this->getJson($this->url($target))->assertForbidden();
        $this->putJson($this->url($target).'/profile', [])->assertForbidden();
        $this->postJson($this->url($source), $savePayload)->assertForbidden();
        $this->getJson($this->url($target)."/{$id}/preview")->assertForbidden();
        $this->postJson($this->url($target)."/{$id}/apply", ['request_key' => (string)Str::uuid(), 'revision' => $preview['revision'],
            'selected_keys' => array_column($preview['items'], 'key')])->assertForbidden();
        $this->postJson($this->url($target).'/explain')->assertForbidden();
        $this->assertSame(0, $target->documents()->count());
        $this->assertSame($before, $snapshot());
        Http::assertNothingSent();
    }

    public function test_preview_is_read_only_and_apply_uses_only_selected_items_preserving_files_tasks_and_existing_decisions(): void
    {
        [, $master, , $id] = $this->source(); $target = $this->case(); $this->profile($target);
        $existing = $target->documents()->create(['document_type_id' => $master->document_type_id, 'title' => 'Keep this title', 'category' => 'QA',
            'necessity_status' => 'undetermined', 'collection_source' => 'Keep this source', 'collection_status' => 'requested']);
        $url = $this->url($target)."/{$id}";
        $preview = $this->getJson($url.'/preview')->assertOk()->assertJsonPath('items.0.target_document_id', $existing->id)->json();
        $this->assertSame(1, $target->documents()->count());
        $payload = ['revision' => $preview['revision'], 'request_key' => (string)Str::uuid(), 'selected_keys' => [$preview['items'][1]['key']]];
        $this->postJson($url.'/apply', $payload)->assertOk()->assertJsonPath('changed_count', 1);
        $this->postJson($url.'/apply', $payload)->assertOk()->assertJsonPath('replayed', true);
        $this->postJson($url.'/apply', [...$payload, 'selected_keys' => [$preview['items'][0]['key']]])->assertConflict();
        $this->assertSame('undetermined', $existing->fresh()->necessity_status);
        $new = $target->documents()->whereNull('document_type_id')->sole();
        $this->assertSame('ADD-QA', $new->document_code); $this->assertSame('Generic description', $new->description);
        $this->assertNull($new->note); $this->assertNull($new->file_url); $this->assertNull($new->collection_source);
        $this->assertSame($this->lawyer->employee_id, $new->necessity_decided_by_employee_id);
        $this->assertDatabaseCount('case_tasks', 0); $this->assertDatabaseCount('case_task_submissions', 0); $this->assertDatabaseCount('received_documents', 0);
        $this->getJson($url.'/preview')->assertOk()->assertJsonPath('items.1.state', 'already_required');
        $next = $this->getJson($url.'/preview')->json();
        $existing->update(['necessity_status' => 'not_required', 'necessity_reason' => 'Keep decision']);
        $this->postJson($url.'/apply', ['revision' => $next['revision'], 'request_key' => (string)Str::uuid(), 'selected_keys' => [$next['items'][0]['key']]])->assertConflict();
        $blocked = $this->getJson($url.'/preview')->assertOk()->assertJsonPath('items.0.state', 'blocked')->json();
        $this->postJson($url.'/apply', ['revision' => $blocked['revision'], 'request_key' => (string)Str::uuid(), 'selected_keys' => [$blocked['items'][0]['key']]])->assertUnprocessable();
        $this->assertSame('Keep decision', $existing->fresh()->necessity_reason);
        $this->assertSame('Keep this source', $existing->collection_source);
    }

    public function test_apply_changes_an_existing_undetermined_item_without_overwriting_its_workflow(): void
    {
        [, $master, , $id] = $this->source(); $target = $this->case(); $this->profile($target);
        $document = $target->documents()->create(['document_type_id' => $master->document_type_id, 'title' => 'Keep', 'category' => 'QA', 'collection_status' => 'requested']);
        $preview = $this->getJson($this->url($target)."/{$id}/preview")->assertOk()->json();
        $this->postJson($this->url($target)."/{$id}/apply", ['revision' => $preview['revision'], 'request_key' => (string)Str::uuid(),
            'selected_keys' => [$preview['items'][0]['key']]])->assertOk();
        $this->assertSame('required', $document->fresh()->necessity_status);
        $this->assertSame('requested', $document->collection_status); $this->assertSame('Keep', $document->title);
    }

    public function test_invalid_profile_unknown_fields_foreign_documents_and_code_collisions_are_rejected(): void
    {
        [$source, $master, , $id, $payload] = $this->source(); $target = $this->case(); $this->profile($target);
        $revision = $this->getJson($this->url($target))->json('profile_revision');
        $this->putJson($this->url($target).'/profile', ['revision' => $revision, 'profile' => ['scenario' => 'private-name', 'tags' => [], 'stage' => 'collection']])->assertUnprocessable();
        $this->postJson($this->url($source), [...$payload, 'actor_user_id' => 999])->assertUnprocessable();
        $target->documents()->create(['document_code' => 'ADD-QA', 'title' => 'Different document', 'category' => 'QA']);
        $this->getJson($this->url($target)."/{$id}/preview")->assertOk()->assertJsonPath('items.1.state', 'blocked');
        $target->forceFill(['is_confidential' => true])->save();
        $this->getJson($this->url($target))->assertNotFound();
    }

    public function test_audit_failure_rolls_back_every_document_and_no_retry_receipt_is_written(): void
    {
        [, , , $id] = $this->source(); $target = $this->case(); $this->profile($target);
        $preview = $this->getJson($this->url($target)."/{$id}/preview")->assertOk()->json();
        $this->mock(CaseWorkspaceAuditService::class)->shouldReceive('record')->andThrow(new \RuntimeException('Synthetic audit failure'));
        $this->postJson($this->url($target)."/{$id}/apply", ['request_key' => (string)Str::uuid(), 'revision' => $preview['revision'],
            'selected_keys' => array_column($preview['items'], 'key')])->assertServerError();
        $this->assertSame(0, $target->documents()->count());
        $this->assertSame(0, $target->activities()->where('metadata->event', 'document_pattern.applied')->count());
    }

    public function test_gemini_is_explicit_cached_uses_only_comparison_codes_and_never_selects_documents(): void
    {
        [, , , $id] = $this->source(); $target = $this->case(); $this->profile($target);
        $this->mock(GeminiClient::class)->shouldReceive('createMessage')->once()->withArgs(function ($system, $messages) {
            $data = json_decode($messages[0]['content'], true);
            $this->assertSame(['target', 'candidates'], array_keys($data));
            $this->assertSame(['candidate', 'profile', 'document_count'], array_keys($data['candidates'][0]));
            $this->assertStringNotContainsString('PRIVATE', $messages[0]['content']);
            return true;
        })->andReturn(['text' => '{"notes":[{"candidate":1,"text":"同じ事案と特徴です。手動確認が必要です。"},{"candidate":999,"text":"invalid"}]}']);
        $this->getJson($this->url($target))->assertOk();
        $this->postJson($this->url($target).'/explain')->assertOk()->assertJsonPath('notes.0.pattern_id', $id)->assertJsonCount(1, 'notes');
        $this->postJson($this->url($target).'/explain')->assertOk()->assertJsonCount(1, 'notes');
        $this->assertSame(0, $target->documents()->count());
    }

    public function test_gemini_timeout_keeps_structured_suggestions_available_without_any_writes(): void
    {
        $this->source(); $target = $this->case(); $this->profile($target);
        $this->mock(GeminiClient::class)->shouldReceive('createMessage')->once()->andThrow(new \RuntimeException('private provider detail'));
        $this->postJson($this->url($target).'/explain')->assertOk()->assertJsonPath('available', false)->assertDontSee('private provider detail');
        $this->getJson($this->url($target))->assertOk()->assertJsonCount(1, 'suggestions');
        $this->assertSame(0, $target->documents()->count());
    }

    public function test_read_only_scope_and_source_access_revocation_block_mutations_after_preview(): void
    {
        [$source, , , $id] = $this->source(); $target = $this->case(); $this->profile($target);
        $preview = $this->getJson($this->url($target)."/{$id}/preview")->assertOk()->json();
        $payload = ['revision' => $preview['revision'], 'request_key' => (string)Str::uuid(), 'selected_keys' => array_column($preview['items'], 'key')];
        $source->forceFill(['is_confidential' => true])->save();
        $this->postJson($this->url($target)."/{$id}/apply", $payload)->assertNotFound();
        $source->forceFill(['is_confidential' => false])->save();
        $target->forceFill(['is_confidential' => true])->save();
        $this->lawyer->getConnection()->table('case_memberships')->insert(['case_file_id' => $target->id, 'user_id' => $this->lawyer->id,
            'employee_id' => $this->lawyer->employee_id, 'can_read' => true, 'can_write' => false, 'can_read_confidential' => true, 'expires_at' => now()->addDay()]);
        $this->getJson($this->url($target))->assertOk();
        $this->getJson($this->url($target)."/{$id}/preview")->assertForbidden();
        $this->postJson($this->url($target)."/{$id}/apply", $payload)->assertForbidden();
        $this->putJson($this->url($target).'/profile', [])->assertForbidden();
        $this->assertSame(0, $target->documents()->count());
    }

    public function test_cross_type_sets_deleted_items_stale_profiles_and_partial_invalid_selections_never_write(): void
    {
        [, , , $id] = $this->source(); $target = $this->case(); $this->profile($target);
        $preview = $this->getJson($this->url($target)."/{$id}/preview")->assertOk()->json();
        $this->postJson($this->url($target)."/{$id}/apply", ['revision' => $preview['revision'], 'request_key' => (string)Str::uuid(),
            'selected_keys' => [$preview['items'][0]['key'], '999999']])->assertUnprocessable();
        $this->assertSame(0, $target->documents()->count());
        $target->documents()->create(['document_code' => 'ADD-QA', 'title' => 'Generic additional document', 'category' => 'QA'])->delete();
        $this->getJson($this->url($target)."/{$id}/preview")->assertOk()->assertJsonPath('items.1.state', 'blocked');
        $before = $this->getJson($this->url($target))->json('profile_revision');
        $this->profile($target, ['stage' => 'negotiation']);
        $this->putJson($this->url($target).'/profile', ['revision' => $before, 'profile' => $target->document_match_profile])->assertConflict();
        $target->forceFill(['case_type_id' => CaseType::where('reference_prefix', 'KT')->sole()->id])->save();
        $this->getJson($this->url($target))->assertOk()->assertJsonCount(0, 'suggestions');
        $this->getJson($this->url($target)."/{$id}/preview")->assertUnprocessable();
    }

    public function test_target_readers_do_not_learn_source_names_or_private_audit_provenance(): void
    {
        [$source, , , $id] = $this->source(); $target = $this->case(); $this->profile($target);
        $preview = $this->getJson($this->url($target)."/{$id}/preview")->assertOk()->json();
        $this->postJson($this->url($target)."/{$id}/apply", ['revision' => $preview['revision'], 'request_key' => (string)Str::uuid(),
            'selected_keys' => [$preview['items'][0]['key']]])->assertOk();
        $audit = $target->activities()->where('metadata->event', 'document_pattern.applied')->sole();
        $this->assertSame($source->id, $audit->metadata['source_case_id']);
        $source->forceFill(['is_confidential' => true])->save();
        $this->actingAs($this->account('pattern-reader', 'staff'), 'sanctum');
        $response = $this->getJson("/api/case-files/{$target->id}/workspace")->assertOk()->assertDontSee('PRIVATE PATTERN TITLE');
        foreach ($response->json('case_file.activities') as $activity) {
            $this->assertArrayNotHasKey('pattern_id', $activity['metadata']);
            $this->assertArrayNotHasKey('source_case_id', $activity['metadata']);
        }
        $this->getJson("/api/case-files/{$target->id}/history")->assertOk()->assertDontSee('PRIVATE PATTERN TITLE');
    }

    #[TestWith([200])]
    #[TestWith([429])]
    public function test_real_gemini_adapter_handles_notes_and_rate_limit_with_no_customer_payload(int $status): void
    {
        [, , , $id] = $this->source(); $target = $this->case(); $this->profile($target);
        config(['gemini.api_key' => 'synthetic-key', 'gemini.model' => 'gemini-test', 'gemini.fallback_model' => null,
            'gemini.retry_attempts' => 0, 'gemini.max_concurrent_requests' => 0]);
        Http::fake(['https://generativelanguage.googleapis.com/*' => Http::response($status === 200
            ? ['candidates' => [['content' => ['parts' => [['text' => '{"notes":[{"candidate":1,"text":"共通条件を個別に確認してください。"}]}']]], 'finishReason' => 'STOP']]]
            : ['error' => ['message' => 'private quota detail']], $status)]);
        $response = $this->postJson($this->url($target).'/explain')->assertOk()->assertJsonPath('available', $status === 200);
        if ($status === 200) $response->assertJsonPath('notes.0.pattern_id', $id);
        else $response->assertJsonCount(0, 'notes')->assertDontSee('private quota detail');
        Http::assertSentCount(1);
        Http::assertSent(function ($request) {
            $this->assertStringNotContainsString('PRIVATE', $request->body());
            $this->assertStringNotContainsString('document_ids', $request->body());
            return true;
        });
        $this->assertSame(0, $target->documents()->count());
    }
}
