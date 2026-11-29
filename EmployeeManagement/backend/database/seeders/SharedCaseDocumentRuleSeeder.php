<?php

namespace Database\Seeders;

use App\Models\CaseType;
use App\Models\CaseTypeDocumentRule;
use App\Models\DocumentPurpose;
use App\Models\DocumentType;
use Illuminate\Database\Seeder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use RuntimeException;

class SharedCaseDocumentRuleSeeder extends Seeder
{
    public const MASTER_SOURCE = 'shared-document-collection-v1';
    public const PREFIXES = ['H', 'M', 'K', 'Z', 'T', 'KK'];

    public function run(): void
    {
        $master = json_decode(file_get_contents(__DIR__.'/data/case_type_document_rule_master_v1.json'), true, 512, JSON_THROW_ON_ERROR);
        $groups = collect($master['rules'])->groupBy('document_code');
        if ($groups->count() !== 78 || collect($master['rules'])->pluck('case_type')->unique()->sort()->values()->all() !== ['交通事故', '労災']) {
            throw new RuntimeException('Unexpected source catalog for the shared candidate set.');
        }

        DB::transaction(function () use ($groups): void {
            $targets = collect(self::PREFIXES)->map(fn ($prefix) => CaseType::whereNull('parent_id')->where('reference_prefix', $prefix)->sole());
            $types = DocumentType::whereIn('code', $groups->keys())->get()->keyBy('code');
            $purposes = DocumentPurpose::pluck('id', 'code');
            if ($types->count() !== $groups->count()) throw new RuntimeException('Shared candidate definitions are incomplete.');

            foreach ($targets as $target) {
                foreach ($groups->values() as $index => $entries) {
                    $code = $entries->first()['document_code'];
                    $identity = ['case_type_id' => $target->id, 'document_type_id' => $types[$code]->id, 'version' => 1];
                    $rule = CaseTypeDocumentRule::where($identity)->lockForUpdate()->first();
                    if ($rule && $rule->master_source !== self::MASTER_SOURCE) {
                        throw new RuntimeException('Shared candidate identity conflicts with an operator-owned rule. No changes applied.');
                    }
                    $rule ??= new CaseTypeDocumentRule($identity);
                    $purposeIds = $entries->pluck('purposes')->flatten()->unique()->map(function ($purpose) use ($purposes) {
                        if (! isset($purposes[$purpose])) throw new RuntimeException('A shared candidate purpose is missing.');
                        return $purposes[$purpose];
                    })->values()->all();
                    if ($purposeIds === []) throw new RuntimeException('A shared candidate has no purpose.');

                    $source = $this->mergeText($entries, 'standard_source');
                    $person = $this->mergeText($entries, 'standard_target_person');
                    if (mb_strlen($source ?? '') > 255 || mb_strlen($person ?? '') > 255) {
                        throw new RuntimeException('Shared candidate suggestions exceed the checklist field capacity.');
                    }
                    $prerequisites = $entries->pluck('prerequisite_code')->unique()->values();
                    if ($prerequisites->count() !== 1) throw new RuntimeException('Conflicting shared candidate prerequisites.');
                    $prerequisite = $prerequisites->first();
                    if ($prerequisite !== null && ! isset($types[$prerequisite])) throw new RuntimeException('Shared prerequisite is missing.');
                    $conditions = $entries->filter(fn ($entry) => filled($entry['applicability_condition']))
                        ->map(fn ($entry) => '【元資料: '.$entry['case_type'].'】'.$entry['applicability_condition'])->unique()->implode("\n");
                    $rule->fill([
                        'requirement_level' => 'conditional',
                        'applicability_condition' => '労災・交通事故の候補を統合した暫定リストです。案件ごとの必要性は弁護士が判断してください。'.($conditions ? "\n".$conditions : ''),
                        'standard_source' => $source, 'standard_target_person' => $person,
                        'standard_period_rule' => $this->mergeText($entries, 'standard_period_rule'),
                        'prerequisite_document_type_id' => $prerequisite === null ? null : $types[$prerequisite]->id,
                        'priority_default' => $entries->contains('priority_default', 'high') ? 'high' : 'normal',
                        'preservation_priority' => $entries->contains('preservation_priority', true),
                        'sort_order' => $index + 1, 'is_active' => true,
                    ]);
                    $rule->master_source = self::MASTER_SOURCE;
                    $rule->save();
                    $rule->purposes()->syncWithoutDetaching($purposeIds);
                }
            }
        });
        $this->command?->info('78 unique candidates registered for each of H/M/K/Z/T/KK; existing checklists and R/KT rules unchanged.');
    }

    private function mergeText(Collection $entries, string $field): ?string
    {
        $text = $entries->pluck($field)->filter(fn ($value) => filled($value))->unique()->implode("\n");
        return $text === '' ? null : $text;
    }
}
