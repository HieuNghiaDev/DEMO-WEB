<?php

namespace App\Services;

use App\Models\CaseFile;
use App\Models\CaseType;
use Illuminate\Validation\Rule;

/** Structured, explainable matching. No client names, file contents or legal conclusions. */
final class CaseDocumentPatternMatcher
{
    public const SCENARIOS = [
        'H' => ['aid_consultation' => '相談援助', 'aid_application' => '援助申込'],
        'R' => ['work_injury' => '業務中の負傷', 'commuting_injury' => '通勤中の負傷', 'occupational_illness' => '業務に関連する疾病'],
        'KT' => ['bodily_injury' => '人身事故', 'property_damage' => '物損事故', 'fatal_accident' => '死亡事故'],
        'M' => ['contract' => '契約紛争', 'debt' => '金銭請求', 'damages' => '損害賠償'],
        'K' => ['defense' => '弁護相談', 'complaint' => '告訴・被害相談'],
        'Z' => ['residence_change' => '在留資格変更', 'renewal' => '在留期間更新', 'permanent_residence' => '永住申請'],
        'T' => ['consultation' => '相談通訳', 'court' => '裁判関連通訳', 'administrative' => '行政手続通訳'],
        'KK' => ['dismissal' => '解雇', 'non_renewal' => '雇止め', 'resignation_pressure' => '退職勧奨'],
    ];
    public const TAGS = ['fixed_term' => '有期契約', 'indefinite_term' => '無期契約', 'notice_received' => '通知書あり',
        'reason_disputed' => '理由に争いあり', 'wage_disputed' => '賃金に争いあり', 'injury' => '負傷あり',
        'hospitalization' => '入院あり', 'disability' => '後遺障害の検討', 'insurance' => '保険対応あり',
        'third_party' => '第三者が関与', 'disclosure' => '資料開示が必要', 'documents_missing' => '手元資料が不足'];
    public const STAGES = ['consultation' => '相談・整理', 'collection' => '資料収集', 'negotiation' => '交渉', 'procedure' => '手続準備'];

    public function family(CaseFile $case): ?array
    {
        $id = $case->case_type_id; $seen = [];
        while ($id !== null && !isset($seen[$id])) {
            $seen[$id] = true;
            $type = CaseType::find($id);
            if (!$type) return null;
            if ($type->parent_id === null) return ['id' => $type->id, 'prefix' => $type->reference_prefix, 'name' => $type->name];
            $id = $type->parent_id;
        }
        return null;
    }

    public function options(CaseFile $case): array
    {
        $family = $this->family($case);
        return ['family' => $family, 'scenarios' => [...(self::SCENARIOS[$family['prefix'] ?? ''] ?? []), 'other' => 'その他'],
            'tags' => self::TAGS, 'stages' => self::STAGES];
    }

    public function rules(CaseFile $case): array
    {
        return ['profile' => ['required', 'array:scenario,tags,stage'],
            'profile.scenario' => ['required', Rule::in(array_keys($this->options($case)['scenarios']))],
            'profile.tags' => ['present', 'array', 'max:8'], 'profile.tags.*' => ['required', 'distinct', Rule::in(array_keys(self::TAGS))],
            'profile.stage' => ['required', Rule::in(array_keys(self::STAGES))]];
    }

    public function score(CaseFile $target, CaseFile $source, array $profile): ?array
    {
        $targetProfile = $target->document_match_profile;
        if (!$targetProfile || !$this->family($target) || $this->family($target)['id'] !== ($this->family($source)['id'] ?? null)) return null;
        $scenario = $targetProfile['scenario'] !== 'other' && $targetProfile['scenario'] === $profile['scenario'];
        $shared = array_values(array_intersect($targetProfile['tags'], $profile['tags']));
        // A shared root/category alone is insufficient, even if every case has the same candidate list.
        if (!$scenario && count($shared) < 2) return null;
        $reasons = ['同じ事件類型']; $differences = [];
        if ($scenario) $reasons[] = '同じ具体的な事案'; else $differences[] = '具体的な事案が異なります';
        if ($shared) $reasons[] = '共通の特徴：'.implode('・', array_map(fn ($tag) => self::TAGS[$tag], $shared));
        $sameStage = $targetProfile['stage'] === $profile['stage'];
        if ($sameStage) $reasons[] = '同じ処理段階'; else $differences[] = '処理段階が異なります';
        if (array_diff($profile['tags'], $targetProfile['tags']) || array_diff($targetProfile['tags'], $profile['tags'])) $differences[] = '一致しない特徴があります';
        $score = ($scenario ? 50 : 0) + min(count($shared) * 10, 30) + ($sameStage ? 10 : 0) + ($target->case_type_id === $source->case_type_id ? 10 : 0);
        return ['score' => $score, 'level' => $scenario && count($shared) >= 2 ? 'high' : 'medium', 'reasons' => $reasons, 'differences' => $differences];
    }
}
