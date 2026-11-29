<?php

namespace Tests\Feature;

use App\Models\CaseFile;
use App\Models\CaseType;
use App\Services\CaseWorkspaceAuditService;
use App\Services\GoogleDriveProvisioningService;
use Illuminate\Support\Facades\DB;
use Tests\Support\B21\B21TestCase;

class CaseReferenceNumberTest extends B21TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs($this->fixtureUser('reference-creator', ['case.create', 'case.view', 'case.update']));
        $this->mock(GoogleDriveProvisioningService::class)->shouldReceive('provisionCaseStructure')->zeroOrMoreTimes()
            ->andThrow(new \RuntimeException('Synthetic offline provider'));
    }

    private function payload(string $prefix, array $overrides = []): array
    {
        return array_replace(['classification' => 'normal', 'title' => 'Untrusted preview',
            'case_type_id' => CaseType::where('reference_prefix', $prefix)->value('id'),
            'client' => ['name' => 'QA 山田']], $overrides);
    }

    public function test_catalog_and_independent_sequences_for_all_eight_categories(): void
    {
        $this->getJson('/api/case-types')->assertOk()->assertJsonCount(8, 'case_types');
        foreach (['H' => '法テラス', 'R' => '労災', 'KT' => '交通事故', 'M' => '民事', 'K' => '刑事', 'Z' => '在留申請', 'T' => '通訳', 'KK' => '解雇'] as $prefix => $name) {
            $this->assertDatabaseHas('case_types', ['name' => $name, 'reference_prefix' => $prefix]);
            $this->postJson('/api/case-files', $this->payload($prefix))->assertCreated()
                ->assertJsonPath('case_file.reference_number', $prefix.'-001')
                ->assertJsonPath('case_file.title', $prefix.'-001 QA 山田')
                ->assertJsonPath('drive.status', 'failed');
        }
        $this->postJson('/api/case-files', $this->payload('R'))->assertCreated()->assertJsonPath('case_file.reference_number', 'R-002');
        $this->assertDatabaseCount('case_documents', 0);
    }

    public function test_existing_client_and_unicode_name_use_server_identity_and_title_limit(): void
    {
        $client = \App\Models\Client::create(['name' => str_repeat('𠮷', 255)]);
        $payload = $this->payload('KK'); unset($payload['client']);
        $response = $this->postJson('/api/case-files', [...$payload, 'client_id' => $client->id])->assertCreated();
        $this->assertSame(255, mb_strlen($response->json('case_file.title')));
        $this->assertStringStartsWith('KK-001 𠮷', $response->json('case_file.title'));
        $this->assertDatabaseCount('clients', 1);
    }

    public function test_deleted_and_existing_codes_are_not_reused_and_number_grows_after_999(): void
    {
        $case = $this->postJson('/api/case-files', $this->payload('R'))->assertCreated()->json('case_file');
        CaseFile::findOrFail($case['id'])->delete();
        $this->postJson('/api/case-files', $this->payload('R'))->assertCreated()->assertJsonPath('case_file.reference_number', 'R-002');
        // Simulate a pre-existing imported identifier ahead of the counter.
        $legacy = $this->matter(); $legacy->update(['reference_number' => 'R-003']);
        $this->postJson('/api/case-files', $this->payload('R'))->assertCreated()->assertJsonPath('case_file.reference_number', 'R-004');
        DB::table('case_reference_counters')->where('prefix', 'R')->update(['last_number' => 999]);
        $this->postJson('/api/case-files', $this->payload('R'))->assertCreated()->assertJsonPath('case_file.reference_number', 'R-1000');
    }

    public function test_case_edit_and_legacy_case_do_not_renumber_or_consume_a_counter(): void
    {
        $legacy = $this->matter(); $legacy->update(['reference_number' => 'CASE-000051']);
        $case = $this->postJson('/api/case-files', $this->payload('R'))->assertCreated()->json('case_file');
        $this->putJson('/api/case-files/'.$case['id'], ['title' => 'Edited title', 'case_type_id' => CaseType::where('reference_prefix', 'KT')->value('id')])
            ->assertOk()->assertJsonPath('case_file.reference_number', 'R-001');
        $this->assertSame('CASE-000051', $legacy->fresh()->reference_number);
        $this->assertSame(0, (int) DB::table('case_reference_counters')->where('prefix', 'KT')->value('last_number'));
        $child = CaseType::create(['name' => 'Synthetic subtype', 'parent_id' => CaseType::where('reference_prefix', 'R')->value('id')]);
        $this->postJson('/api/case-files', $this->payload('R', ['case_type_id' => $child->id]))->assertCreated()
            ->assertJsonPath('case_file.reference_number', 'R-002');
    }

    public function test_failed_validation_and_unauthorized_calls_do_not_allocate_numbers(): void
    {
        $this->postJson('/api/case-files', $this->payload('R', ['reference_number' => 'R-999']))->assertUnprocessable();
        $this->postJson('/api/case-files', $this->payload('R', ['client' => ['name' => '']]))->assertUnprocessable();
        $this->actingAs($this->fixtureUser('reference-denied', ['case.view']));
        $this->postJson('/api/case-files', $this->payload('R'))->assertForbidden();
        $this->assertDatabaseCount('case_files', 0);
        $this->assertDatabaseCount('clients', 0);
        $this->assertSame(0, (int) DB::table('case_reference_counters')->where('prefix', 'R')->value('last_number'));
    }

    public function test_audit_failure_rolls_back_number_client_and_case_together(): void
    {
        $this->mock(CaseWorkspaceAuditService::class)->shouldReceive('record')->once()->andThrow(new \RuntimeException('Synthetic audit failure'));
        $this->postJson('/api/case-files', $this->payload('R'))->assertStatus(500);
        $this->assertDatabaseCount('case_files', 0);
        $this->assertDatabaseCount('clients', 0);
        $this->assertSame(0, (int) DB::table('case_reference_counters')->where('prefix', 'R')->value('last_number'));
    }
}
