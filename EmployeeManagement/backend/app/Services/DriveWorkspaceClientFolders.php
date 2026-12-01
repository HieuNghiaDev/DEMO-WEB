<?php

namespace App\Services;

use App\Models\CaseType;
use App\Models\DriveWorkspaceOperation;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;

/** Customer folder metadata and numbering belong to the demo root, independently of CaseFile numbering. */
final class DriveWorkspaceClientFolders
{
    private ?array $categoryCache = null;
    public function __construct(private readonly DriveWorkspaceGateway $drive) {}

    public function categories(): array
    {
        return $this->categoryCache ??= CaseType::whereNull('parent_id')->where('is_active', true)
            ->whereIn('reference_prefix', CaseReferenceNumber::PREFIXES)->get(['reference_prefix', 'name'])
            ->sortBy(fn ($type) => array_search($type->reference_prefix, CaseReferenceNumber::PREFIXES, true))
            ->map(fn ($type) => ['prefix' => $type->reference_prefix, 'name' => $type->name])->values()->all();
    }

    public function details(array $input): array
    {
        $details = array_intersect_key($input, array_flip(['client_name', 'client_name_kana', 'client_address', 'case_prefix']));
        foreach ($details as $key => $value) $details[$key] = trim((string) $value);
        $details['client_name_kana'] = mb_convert_kana($details['client_name_kana'] ?? '', 'KVC', 'UTF-8');
        return validator($details, [
            'client_name' => ['required', 'string', 'max:80', 'not_regex:/[\p{C}]/u'],
            'client_name_kana' => ['required', 'string', 'max:80', 'regex:/^[\p{Katakana}\p{M}ー・ 　]+$/u'],
            'client_address' => ['required', 'string', 'max:120', 'not_regex:/[\p{C}]/u'],
            'case_prefix' => ['required', Rule::in(array_column($this->categories(), 'prefix'))],
        ], [
            'required' => ':attributeを入力してください。', 'max' => ':attributeが長すぎます。',
            'not_regex' => ':attributeに使用できない文字が含まれています。',
            'client_name_kana.regex' => 'フリガナはカタカナで入力してください。', 'in' => '有効な案件種別を選択してください。',
        ], ['client_name' => '氏名', 'client_name_kana' => 'フリガナ', 'client_address' => '住所', 'case_prefix' => '案件種別'])->validate();
    }

    public function reserve(array $attributes, string $root, array $details): DriveWorkspaceOperation
    {
        abort_unless(Schema::hasTable('drive_workspace_reference_counters') && Schema::hasColumn('drive_workspace_operations', 'client_details'),
            503, '顧客フォルダーのデータベース更新が必要です。');
        // Read every direct customer folder, including trash, before opening the short SQL transaction.
        $maximum = 0;
        foreach ([false, true] as $trash) {
            $page = null;
            $seen = [];
            do {
                $result = $this->drive->children($root, $page, trashed: $trash);
                foreach ($result['files'] as $file) {
                    if ($file['mimeType'] !== DriveWorkspaceGateway::FOLDER) continue;
                    foreach ($this->references($file) as $reference) {
                        if ($reference['prefix'] === $details['case_prefix']) $maximum = max($maximum, $reference['number']);
                    }
                }
                $page = $result['nextPageToken'] ?? null;
                abort_if($page && (isset($seen[$page]) || count($seen) >= 500), 503, '既存の顧客番号を確認できません。再読み込みしてください。');
                if ($page) $seen[$page] = true;
            } while ($page);
        }
        return DB::transaction(function () use ($attributes, $root, $details, $maximum) {
            $key = ['root_id' => $root, 'prefix' => $details['case_prefix']];
            DB::table('drive_workspace_reference_counters')->insertOrIgnore([...$key, 'last_number' => 0]);
            $counter = DB::table('drive_workspace_reference_counters')->where($key)->lockForUpdate()->first();
            $number = max((int) $counter->last_number, $maximum) + 1;
            abort_if($number > 999999999, 409, '顧客番号の上限に達しました。');
            $reference = $details['case_prefix'].'-'.str_pad((string) $number, 3, '0', STR_PAD_LEFT);
            abort_if(mb_strlen($this->folderName($details, $reference)) > 255, 422, 'フォルダー名が255文字を超えます。氏名・フリガナ・住所を短くしてください。');
            DB::table('drive_workspace_reference_counters')->where($key)->update(['last_number' => $number]);
            return DriveWorkspaceOperation::create([...$attributes, 'client_reference' => $reference, 'client_details' => $details]);
        });
    }

    public function folderName(array $details, string $reference): string
    {
        return $reference.' '.$details['client_name'].'（'.$details['client_name_kana'].'・'.$details['client_address'].'・'.$this->categoryName($details['case_prefix']).'）';
    }

    public function driveMetadata(DriveWorkspaceOperation $operation): array
    {
        $details = $operation->client_details;
        return ['description' => implode("\n", [
            '顧客コード：'.$operation->client_reference, '氏名：'.$details['client_name'],
            'フリガナ：'.$details['client_name_kana'], '案件種別：'.$this->categoryName($details['case_prefix']), '住所：'.$details['client_address'],
        ]), 'appProperties' => ['themis_v2_case_prefix' => $details['case_prefix'], 'themis_v2_reference' => $operation->client_reference]];
    }

    public function categoryName(string $prefix): string
    {
        return collect($this->categories())->firstWhere('prefix', $prefix)['name'] ?? $prefix;
    }

    public function classification(array $file): ?array
    {
        if ($file['mimeType'] !== DriveWorkspaceGateway::FOLDER) return null;
        $tag = $file['appProperties']['themis_v2_reference'] ?? null;
        $references = $this->references(['name' => $tag ?: $file['name']]);
        $prefixes = array_unique(array_column($references, 'prefix'));
        // Ambiguous legacy names stay unclassified; never guess a legal case category.
        if (count($prefixes) !== 1) return null;
        return ['prefix' => $prefixes[0], 'name' => $this->categoryName($prefixes[0]), 'reference' => $references[0]['raw']];
    }

    private function references(array $file): array
    {
        $name = mb_convert_kana(($file['appProperties']['themis_v2_reference'] ?? '').' '.$file['name'], 'as', 'UTF-8');
        preg_match_all('/(?<![A-Z0-9])(KT|KK|H|R|M|K|Z|T)[\s\-‐－]?(\d+)(?![A-Z0-9])/iu', $name, $matches, PREG_SET_ORDER);
        return array_map(fn ($match) => ['prefix' => strtoupper($match[1]), 'number' => min(1000000000, (int) $match[2]), 'raw' => $match[0]], $matches);
    }
}
