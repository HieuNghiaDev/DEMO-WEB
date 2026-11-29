<?php

namespace Tests\Feature;

use App\Models\CaseFile;
use App\Models\CaseType;
use App\Models\CaseTypeDocumentRule;
use App\Models\Client;
use App\Services\CaseDocumentChecklistGenerator;
use Database\Seeders\CaseTypeDocumentRuleMasterSeeder;
use Database\Seeders\CaseTypeSeeder;
use Database\Seeders\DocumentPurposeSeeder;
use Database\Seeders\DocumentTypeMasterSeeder;
use Database\Seeders\SharedCaseDocumentRuleSeeder;
use Illuminate\Support\Facades\DB;
use Tests\Support\B21\B21TestCase;

class SharedCaseDocumentRuleTest extends B21TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->seed([CaseTypeSeeder::class, DocumentTypeMasterSeeder::class, DocumentPurposeSeeder::class, CaseTypeDocumentRuleMasterSeeder::class]);
    }

    private function caseFor(string $prefix): CaseFile
    {
        return CaseFile::create(['client_id' => Client::create(['name' => 'Synthetic shared candidate customer'])->id,
            'case_type_id' => CaseType::where('reference_prefix', $prefix)->sole()->id, 'title' => 'Synthetic candidate case']);
    }

    private function catalogSnapshot(array $tables): array
    {
        return collect($tables)->mapWithKeys(fn ($table) => [$table => DB::table($table)->orderBy('id')->get()->toJson()])->all();
    }

    public function test_six_categories_receive_the_same_deduplicated_union_without_changing_sources(): void
    {
        $sources = DB::table('case_type_document_rules')->orderBy('id')->get()->toJson();
        $before = $this->catalogSnapshot(['document_types', 'document_purposes']);
        $sourceTypes = CaseType::whereIn('reference_prefix', ['R', 'KT'])->pluck('id');
        $sourceDocumentIds = CaseTypeDocumentRule::whereIn('case_type_id', $sourceTypes)->pluck('document_type_id')->unique()->sort()->values()->all();
        $this->assertCount(78, $sourceDocumentIds);
        $this->seed(SharedCaseDocumentRuleSeeder::class);
        foreach (SharedCaseDocumentRuleSeeder::PREFIXES as $prefix) {
            $rules = CaseType::where('reference_prefix', $prefix)->sole()->documentRules;
            $this->assertCount(78, $rules);
            $this->assertSame($sourceDocumentIds, $rules->pluck('document_type_id')->sort()->values()->all());
            $this->assertSame(['conditional'], $rules->pluck('requirement_level')->unique()->values()->all());
            $this->assertSame([SharedCaseDocumentRuleSeeder::MASTER_SOURCE], $rules->pluck('master_source')->unique()->values()->all());
            $this->assertSame(3, $rules->where('preservation_priority', true)->count());
            $this->assertTrue($rules->every(fn ($rule) => $rule->purposes()->exists()));
        }
        $this->assertSame($sources, DB::table('case_type_document_rules')->whereIn('case_type_id', $sourceTypes)->orderBy('id')->get()->toJson());
        $this->assertSame($before, $this->catalogSnapshot(array_keys($before)));
        $this->assertDatabaseCount('case_type_document_rules', 571);
        $this->assertDatabaseCount('case_documents', 0);
        $this->assertDatabaseCount('case_files', 0);
        $this->assertDatabaseCount('clients', 0);
    }

    public function test_seed_and_initialization_are_repeatable_and_every_candidate_stays_undetermined(): void
    {
        $this->seed(SharedCaseDocumentRuleSeeder::class);
        $before = $this->catalogSnapshot(['case_type_document_rules', 'case_type_document_rule_purposes']);
        $this->travel(1)->hours();
        $this->seed(SharedCaseDocumentRuleSeeder::class);
        $this->assertSame($before, $this->catalogSnapshot(array_keys($before)));
        foreach (SharedCaseDocumentRuleSeeder::PREFIXES as $prefix) {
            $case = $this->caseFor($prefix);
            $generator = app(CaseDocumentChecklistGenerator::class);
            $this->assertSame(78, $generator->previewForCase($case)['initialization']['missing_candidate_count']);
            $this->assertSame(0, $case->documents()->count());
            $this->assertSame(78, $generator->generateForCase($case)['created_count']);
            $this->assertSame(0, $generator->generateForCase($case)['created_count']);
            $this->assertSame(78, $case->documents()->distinct()->count('document_type_id'));
            $this->assertSame(78, $case->documents()->where('necessity_status', 'undetermined')->whereNull('necessity_decided_at')
                ->where('collection_status', 'not_started')->where('fulfillment_status', 'undetermined')->where('review_status', 'unreviewed')->count());
        }
    }

    public function test_dismissal_http_preview_initialize_and_staff_necessity_boundary(): void
    {
        $this->seed(SharedCaseDocumentRuleSeeder::class);
        $user = $this->fixtureUser('shared-editor', ['case.view', 'case.update']);
        $case = $this->caseFor('KK');
        $url = '/api/case-files/'.$case->id.'/document-collection';
        $this->actingAs($user)->getJson($url.'/initialization-preview')->assertOk()->assertJsonPath('initialization.candidate_count', 78);
        $this->postJson($url.'/initialize')->assertOk()->assertJsonPath('initialization.created_count', 78);
        $this->postJson($url.'/initialize')->assertOk()->assertJsonPath('initialization.created_count', 0);
        $this->getJson($url)->assertOk()->assertJsonPath('summary.total', 78)->assertJsonPath('summary.necessity.required', 0)
            ->assertJsonPath('summary.necessity.undetermined', 78);
        $item = $case->documents()->firstOrFail();
        $this->patchJson($url.'/'.$item->id, ['necessity_status' => 'required'])->assertForbidden();
        $this->patchJson($url.'/bulk-necessity', ['case_document_ids' => [$item->id], 'necessity_status' => 'required'])->assertForbidden();
        $this->assertSame('undetermined', $item->fresh()->necessity_status);
    }

    public function test_conflicting_operator_rule_rolls_back_without_overwriting_existing_documents(): void
    {
        $case = $this->caseFor('KK');
        $document = $case->documents()->create(['title' => 'Keep operator item', 'category' => 'Manual', 'necessity_status' => 'required', 'version' => '7']);
        $source = CaseTypeDocumentRule::firstOrFail();
        CaseTypeDocumentRule::create(['case_type_id' => $case->case_type_id, 'document_type_id' => $source->document_type_id,
            'version' => 1, 'applicability_condition' => 'Operator rule; do not overwrite']);
        $before = $this->catalogSnapshot(['case_documents', 'case_type_document_rules', 'case_type_document_rule_purposes']);
        try {
            $this->seed(SharedCaseDocumentRuleSeeder::class);
            $this->fail('Expected the custom rule collision to abort the entire seed.');
        } catch (\RuntimeException $error) {
            $this->assertStringContainsString('operator-owned', $error->getMessage());
        }
        $this->assertSame($before, $this->catalogSnapshot(array_keys($before)));
        $this->assertSame('required', $document->fresh()->necessity_status);
    }
}
