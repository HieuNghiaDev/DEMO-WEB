<?php

namespace Tests\Feature;

use App\Models\CaseFile;
use App\Models\CaseTypeDocumentRule;
use App\Models\DocumentType;
use App\Services\CaseWorkspaceAuditService;
use Illuminate\Support\Str;
use Tests\Support\B21\B21TestCase;

class ManualCaseDocumentTest extends B21TestCase
{
    private function payload(array $extra = []): array
    {
        return array_replace(['request_key' => (string) Str::uuid(), 'title' => '  Synthetic dismissal notice  ',
            'document_code' => ' add-001 ', 'description' => ' Synthetic description ', 'collection_source' => ' Client ', 'necessity_reason' => 'Synthetic reason', 'note' => 'Synthetic note'], $extra);
    }

    private function lawyer(): void
    {
        $this->actingAs($this->fixtureUser('manual-lawyer', ['case.view', 'case.update', 'document.create', 'document.update'], 'lawyer'));
    }

    private function url(CaseFile $case): string
    {
        return '/api/case-files/'.$case->id.'/document-collection';
    }

    public function test_lawyer_adds_a_case_only_required_document_with_trusted_actor_and_audit(): void
    {
        $this->lawyer(); $case = $this->matter(); $other = $this->matter();
        $types = DocumentType::count(); $rules = CaseTypeDocumentRule::count();
        $response = $this->postJson($this->url($case), $this->payload())->assertCreated()
            ->assertJsonPath('document.document_code', 'ADD-001')->assertJsonPath('document.description', 'Synthetic description')
            ->assertJsonPath('document.title', 'Synthetic dismissal notice')->assertJsonPath('document.necessity_status', 'required')
            ->assertJsonPath('document.is_template_generated', false);
        $item = $case->documents()->sole();
        $this->assertNull($item->document_type_id); $this->assertNull($item->case_type_document_rule_id);
        $this->assertSame(auth()->user()->employee_id, $item->necessity_decided_by_employee_id);
        $this->assertSame(auth()->user()->employee_id, $item->created_by_employee_id);
        $this->assertNotNull($item->necessity_decided_at);
        $this->assertSame('not_started', $item->collection_status); $this->assertSame('unreviewed', $item->review_status);
        $this->assertSame(0, $other->documents()->count());
        $this->assertSame($types, DocumentType::count()); $this->assertSame($rules, CaseTypeDocumentRule::count());
        $this->assertDatabaseCount('case_tasks', 0); $this->assertSame(1, $case->activities()->count());
        $this->getJson($this->url($case))->assertOk()->assertJsonPath('summary.necessity.required', 1);
        $this->getJson($this->url($case).'/'.$response->json('document.id'))->assertOk()->assertJsonPath('document.document_type', null)
            ->assertJsonPath('document.created_by.id', auth()->user()->employee_id);
        $this->getJson($this->url($case).'?search=ADD-001')->assertOk()->assertJsonCount(1, 'documents');
    }

    public function test_non_lawyers_cannot_create_required_documents_even_with_case_update(): void
    {
        $case = $this->matter();
        foreach (['staff', 'legal_assistant', 'level_5'] as $role) {
            $user = $this->fixtureUser('manual-'.$role, ['case.view', 'case.update', 'document.create', 'document.update'], $role);
            $this->actingAs($user)->postJson($this->url($case), $this->payload())->assertForbidden();
        }
        $this->assertDatabaseCount('case_documents', 0); $this->assertSame(0, $case->activities()->count());
    }

    public function test_guest_hidden_case_and_read_only_lawyer_are_rejected(): void
    {
        $case = $this->matter();
        $this->postJson($this->url($case), $this->payload())->assertUnauthorized();
        $this->actingAs($this->fixtureUser('manual-reader', ['case.view'], 'lawyer'))->postJson($this->url($case), $this->payload())->assertForbidden();
        $this->actingAs($this->fixtureUser('manual-no-create', ['case.view', 'case.update'], 'lawyer'))->postJson($this->url($case), $this->payload())->assertForbidden();
        $this->lawyer();
        $case->forceFill(['is_confidential' => true])->save();
        $this->postJson($this->url($case), $this->payload())->assertNotFound();
        $this->assertDatabaseCount('case_documents', 0);
    }

    public function test_retry_is_idempotent_and_conflicting_or_deleted_retries_do_not_create(): void
    {
        $this->lawyer(); $case = $this->matter(); $payload = $this->payload();
        $created = $this->postJson($this->url($case), $payload)->assertCreated()->json('document.id');
        $this->postJson($this->url($case), $payload)->assertOk()->assertJsonPath('document.id', $created);
        $this->postJson($this->url($case), [...$payload, 'title' => 'Changed'])->assertConflict();
        $this->assertSame(1, $case->documents()->count()); $this->assertSame(1, $case->activities()->count());
        $owner = auth()->user();
        $this->actingAs($this->fixtureUser('manual-other-lawyer', ['case.view', 'case.update', 'document.create'], 'lawyer'))
            ->postJson($this->url($case), $payload)->assertConflict();
        $this->actingAs($owner);
        $case->documents()->findOrFail($created)->delete();
        $this->postJson($this->url($case), $payload)->assertConflict();
        $this->assertSame(1, $case->documents()->withTrashed()->count());
    }

    public function test_invalid_or_forged_fields_are_rejected_without_partial_creation(): void
    {
        $this->lawyer(); $case = $this->matter();
        foreach ([['title' => '　 '], ['title' => ['bad']], ['title' => str_repeat('x', 256)], ['request_key' => 'bad'], ['document_code' => ''], ['document_code' => 'bad code'],
            ['document_code' => str_repeat('a', 65)], ['description' => str_repeat('a', 5001)],
            ['created_at' => '2020-01-01'], ['created_by_employee_id' => 999],
            ['document_type_id' => 1], ['case_file_id' => $case->id], ['necessity_decided_by_employee_id' => 999],
            ['status' => 'confirmed'], ['necessity_status' => 'undetermined']] as $extra) {
            $this->postJson($this->url($case), $this->payload($extra))->assertUnprocessable();
        }
        $this->assertSame(0, $case->documents()->count()); $this->assertSame(0, $case->activities()->count());
    }

    public function test_audit_failure_rolls_back_the_new_document(): void
    {
        $this->lawyer(); $case = $this->matter();
        $this->mock(CaseWorkspaceAuditService::class)->shouldReceive('record')->once()->andThrow(new \RuntimeException('Synthetic audit failure'));
        $this->postJson($this->url($case), $this->payload())->assertStatus(500);
        $this->assertSame(0, $case->documents()->count());
    }

    public function test_codes_are_unique_within_case_including_templates_and_deleted_documents(): void
    {
        $this->lawyer(); $case = $this->matter(); $other = $this->matter();
        $type = DocumentType::create(['code' => 'C-001', 'name_ja' => 'Synthetic template']);
        $template = $case->documents()->create(['title' => 'Template', 'document_type_id' => $type->id, 'category' => 'Synthetic']);
        $this->postJson($this->url($case), $this->payload(['document_code' => 'c-001']))->assertUnprocessable()->assertJsonValidationErrors('document_code');
        $template->delete();
        $this->postJson($this->url($case), $this->payload(['document_code' => 'C-001']))->assertUnprocessable();
        $id = $this->postJson($this->url($case), $this->payload())->assertCreated()->json('document.id');
        $this->postJson($this->url($case), $this->payload())->assertUnprocessable();
        $case->documents()->findOrFail($id)->delete();
        $this->postJson($this->url($case), $this->payload())->assertUnprocessable();
        $this->postJson($this->url($other), $this->payload())->assertCreated();
    }
}
