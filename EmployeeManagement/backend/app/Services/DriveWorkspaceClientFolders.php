<?php

namespace App\Services;

use App\Models\CaseType;
use App\Models\DriveWorkspaceOperation;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;

/** Customer folder metadata, dedicated info file, and numbering belong to the demo root, independently of CaseFile numbering. */
final class DriveWorkspaceClientFolders
{
    public const INFO_FILE_NAME = '顧客基本情報.txt';
    private const CHUNK_BYTES = 96;
    private const CHUNK_SLOTS = 4;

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
        $details = array_intersect_key($input, array_flip(['client_name', 'client_name_kana', 'client_address', 'client_region', 'case_prefix']));
        foreach ($details as $key => $value) $details[$key] = trim((string) $value);
        $details['client_name_kana'] = mb_convert_kana($details['client_name_kana'] ?? '', 'KVC', 'UTF-8');
        $details['client_name_kana'] = str_replace(['−', '‐', '－', '-'], 'ー', $details['client_name_kana']);
        $details['client_region'] = trim($details['client_region'] ?? '') ?: $this->addressRegion($details['client_address'] ?? '');
        $validated = validator($details, [
            'client_name' => ['required', 'string', 'max:80', 'not_regex:/[\p{C}]/u'],
            'client_name_kana' => ['required', 'string', 'max:80', 'regex:/^[\p{Katakana}\p{M}ー・ 　]+$/u'],
            'client_address' => ['required', 'string', 'max:120', 'not_regex:/[\p{C}]/u'],
            'client_region' => ['required', 'string', 'max:40', 'not_regex:/[\p{C}]/u'],
            'case_prefix' => ['required', Rule::in(array_column($this->categories(), 'prefix'))],
        ], [
            'required' => ':attributeを入力してください。', 'max' => ':attributeが長すぎます。',
            'not_regex' => ':attributeに使用できない文字が含まれています。',
            'client_name_kana.regex' => 'フリガナはカタカナで入力してください。', 'in' => '有効な案件種別を選択してください。',
        ], ['client_name' => '氏名', 'client_name_kana' => 'フリガナ', 'client_address' => '住所', 'client_region' => '地域', 'case_prefix' => '案件種別'])->validate();

        if (array_key_exists('description', $input)) {
            $validated['description'] = trim((string) ($input['description'] ?? ''));
        }

        return $validated;
    }

    /** A preview never reserves a number or writes counters; save checks again under the counter lock. */
    public function referencePreview(string $root, string $prefix, ?string $requested): array
    {
        validator(['case_prefix' => $prefix], ['case_prefix' => [Rule::in(array_column($this->categories(), 'prefix'))]])->validate();
        $requested = $requested === null ? null : $this->requestedReference($prefix, $requested);
        $used = $this->driveReferences($root, $prefix) + $this->reservedReferences($root, $prefix);
        $last = (int) DB::table('drive_workspace_reference_counters')->where(['root_id' => $root, 'prefix' => $prefix])->value('last_number');
        $next = max([$last, 0, ...array_keys($used)]) + 1;
        abort_if($next > 999999999, 409, '顧客番号の上限に達しました。');
        $reference = $requested ?? $prefix.$next;
        return ['reference' => $reference, 'available' => ! isset($used[(int) substr($reference, strlen($prefix))]),
            'suggested_reference' => $prefix.$next];
    }

    private function requestedReference(string $prefix, string $requested): string
    {
        $value = mb_convert_kana(strtoupper(trim($requested)), 'as', 'UTF-8');
        $pattern = '/^'.preg_quote($prefix, '/').'[\-‐－]?(0*[1-9][0-9]{0,8})$/D';
        validator(['client_reference' => $value], ['client_reference' => ['required', 'regex:'.$pattern]],
            ['client_reference.regex' => '顧客コードは選択した案件種別の記号と1〜999999999の番号で入力してください。'])->validate();
        return $prefix.(int) preg_replace('/^'.preg_quote($prefix, '/').'[\-‐－]?/', '', $value);
    }

    private function reservedReferences(string $root, string $prefix): array
    {
        $used = [];
        foreach (DriveWorkspaceOperation::where('root_id', $root)->whereNotNull('client_reference')->pluck('client_reference') as $reference) {
            foreach ($this->references(['name' => $reference]) as $match) {
                if ($match['prefix'] === $prefix) $used[$match['number']] = true;
            }
        }
        return $used;
    }

    private function driveReferences(string $root, string $prefix): array
    {
        abort_unless(Schema::hasTable('drive_workspace_reference_counters') && Schema::hasColumn('drive_workspace_operations', 'client_details'),
            503, '顧客フォルダーのデータベース更新が必要です。');
        $used = [];
        foreach ([false, true] as $trash) {
            $page = null;
            $seen = [];
            do {
                $result = $this->drive->children($root, $page, trashed: $trash);
                foreach ($result['files'] as $file) {
                    if ($file['mimeType'] !== DriveWorkspaceGateway::FOLDER) continue;
                    foreach ($this->references($file) as $reference) {
                        if ($reference['prefix'] === $prefix) $used[$reference['number']] = true;
                    }
                }
                $page = $result['nextPageToken'] ?? null;
                abort_if($page && (isset($seen[$page]) || count($seen) >= 500), 503, '既存の顧客番号を確認できません。再読み込みしてください。');
                if ($page) $seen[$page] = true;
            } while ($page);
        }
        return $used;
    }

    public function reserve(array $attributes, string $root, array $details, ?string $requested = null): DriveWorkspaceOperation
    {
        $reference = $requested === null ? null : $this->requestedReference($details['case_prefix'], $requested);
        // Drive I/O stays outside the short transaction; reservations serialize app writers.
        $driveUsed = $this->driveReferences($root, $details['case_prefix']);
        return DB::transaction(function () use ($attributes, $root, $details, $driveUsed, $reference) {
            $key = ['root_id' => $root, 'prefix' => $details['case_prefix']];
            DB::table('drive_workspace_reference_counters')->insertOrIgnore([...$key, 'last_number' => 0]);
            $counter = DB::table('drive_workspace_reference_counters')->where($key)->lockForUpdate()->first();
            $used = $driveUsed + $this->reservedReferences($root, $details['case_prefix']);
            $number = $reference === null ? max([(int) $counter->last_number, 0, ...array_keys($used)]) + 1
                : (int) substr($reference, strlen($details['case_prefix']));
            if (isset($used[$number])) {
                abort(response()->json(['code' => 'drive_reference_unavailable',
                    'message' => 'この顧客コードは使用済みです。別の番号を指定してください。'], 409));
            }
            abort_if($number > 999999999, 409, '顧客番号の上限に達しました。');
            $reference = $details['case_prefix'].$number;
            abort_if(mb_strlen($this->folderName($details, $reference)) > 255, 422, 'フォルダー名が255文字を超えます。氏名・フリガナ・住所を短くしてください。');
            DB::table('drive_workspace_reference_counters')->where($key)->update(['last_number' => max($number, (int) $counter->last_number)]);
            return DriveWorkspaceOperation::create([...$attributes, 'client_reference' => $reference, 'client_details' => $details]);
        });
    }

    public function folderName(array $details, string $reference): string
    {
        $region = trim($details['client_region'] ?? '') ?: $this->addressRegion($details['client_address']);
        abort_if($region === '', 422, 'フォルダーに表示する地域を入力してください。');
        $kana = preg_replace('/[ 　]+/u', ' ', trim($details['client_name_kana']));
        return $kana.'（'.$region.'・'.$this->categoryName($details['case_prefix']).'）・'.$this->referenceLabel($reference);
    }

    public function addressRegion(string $address): string
    {
        if (! preg_match('/^(北海道|東京都|(?:京都|大阪)府|(?:神奈川|和歌山|鹿児島|[一-龯]{2})県)/u', trim($address), $match)) return '';
        return $match[1] === '北海道' ? '北海道' : mb_substr($match[1], 0, -1);
    }

    public function referenceLabel(string $reference): string
    {
        abort_unless(preg_match('/^(KT|KK|H|R|M|K|Z|T)[\s\-‐－]?(\d+)$/iu', trim($reference), $match), 422, '顧客コードを確認できません。');
        return strtoupper($match[1]).(int) $match[2];
    }

    public function assertCustomerFolderName(string $name, array $category): void
    {
        $type = preg_quote($category['name'], '/');
        $reference = preg_quote($category['reference'], '/');
        abort_unless(preg_match('/^[\p{Hiragana}\p{Katakana}\p{M}ー・ 　]+（[^（）・\p{C}]{1,40}・'.$type.'）・'.$reference.'$/uD', $name),
            422, '顧客フォルダー名は「フリガナ（地域・'.$category['name'].'）・'.$category['reference'].'」の形式にしてください。顧客コードと案件種別は変更できません。');
    }

    /** Basic info lives in structured appProperties + dedicated info file; Drive description stays pure case memo. */
    public function driveMetadata(DriveWorkspaceOperation $operation): array
    {
        $details = $operation->client_details;
        $memo = trim((string) ($details['description'] ?? ''));

        return [
            'description' => $memo,
            'appProperties' => [
                'themis_v2_case_prefix' => $details['case_prefix'],
                'themis_v2_reference' => $operation->client_reference,
                ...$this->clientAppProperties($details),
            ],
        ];
    }

    public function infoFileContent(array $details, string $reference): string
    {
        $region = trim($details['client_region'] ?? '') ?: $this->addressRegion($details['client_address'] ?? '');

        return implode("\n", [
            '顧客コード：'.$this->referenceLabel($reference),
            '氏名：'.trim((string) ($details['client_name'] ?? '')),
            'フリガナ：'.trim((string) ($details['client_name_kana'] ?? '')),
            '案件種別：'.$this->categoryName((string) ($details['case_prefix'] ?? '')),
            '地域：'.$region,
            '住所：'.trim((string) ($details['client_address'] ?? '')),
        ])."\n";
    }

    public function clientAppProperties(array $details, bool $includeNullClears = false): array
    {
        $region = trim($details['client_region'] ?? '') ?: $this->addressRegion($details['client_address'] ?? '');

        return [
            ...$this->encodeChunks('themis_v2_cn', trim((string) ($details['client_name'] ?? '')), $includeNullClears),
            ...$this->encodeChunks('themis_v2_ck', trim((string) ($details['client_name_kana'] ?? '')), $includeNullClears),
            ...$this->encodeChunks('themis_v2_cr', $region, $includeNullClears),
            ...$this->encodeChunks('themis_v2_ca', trim((string) ($details['client_address'] ?? '')), $includeNullClears),
        ];
    }

    public function hasStructuredAppProperties(array $file): bool
    {
        $props = $file['appProperties'] ?? [];

        return array_key_exists('themis_v2_cn1', $props)
            || array_key_exists('themis_v2_ck1', $props)
            || array_key_exists('themis_v2_ca1', $props)
            || array_key_exists('themis_v2_cr1', $props);
    }

    public function categoryName(string $prefix): string
    {
        return collect($this->categories())->firstWhere('prefix', $prefix)['name'] ?? $prefix;
    }

    /** Read live Drive appProperties first, falling back to legacy description lines and folder name. */
    public function customerInfo(array $file): array
    {
        $props = $file['appProperties'] ?? [];
        $fields = ['氏名' => 'client_name', 'フリガナ' => 'client_name_kana', '住所' => 'client_address', '地域' => 'client_region'];
        $legacyDetails = array_fill_keys(array_values($fields), '');
        $memo = [];
        foreach (preg_split('/\r?\n/u', $file['description'] ?? '') as $line) {
            if (preg_match('/^(氏名|フリガナ|住所|地域)[：:]\s*(.*)$/u', $line, $match)) $legacyDetails[$fields[$match[1]]] = $match[2];
            elseif (! preg_match('/^(顧客コード|案件種別)[：:]/u', $line)) $memo[] = $line;
        }

        $structuredName = $this->decodeChunks($props, 'themis_v2_cn');
        $structuredKana = $this->decodeChunks($props, 'themis_v2_ck');
        $structuredRegion = $this->decodeChunks($props, 'themis_v2_cr');
        $structuredAddress = $this->decodeChunks($props, 'themis_v2_ca');

        $details = [
            'client_name' => $structuredName !== null ? $structuredName : $legacyDetails['client_name'],
            'client_name_kana' => $structuredKana !== null ? $structuredKana : $legacyDetails['client_name_kana'],
            'client_region' => $structuredRegion !== null ? $structuredRegion : $legacyDetails['client_region'],
            'client_address' => $structuredAddress !== null ? $structuredAddress : $legacyDetails['client_address'],
        ];

        $category = $this->classification($file);
        $details['case_prefix'] = $category['prefix'] ?? '';
        if (preg_match('/^(.+?)（([^（）・]+)・[^（）]+）・(?:KT|KK|H|R|M|K|Z|T)[\s\-‐－]?\d+$/u', $file['name'], $match)) {
            if ($details['client_name_kana'] === '') $details['client_name_kana'] = $match[1];
            if ($details['client_region'] === '') $details['client_region'] = $match[2];
        }

        return [...$details, 'memo' => trim(implode("\n", $memo))];
    }

    public function updatedMetadata(array $file, array $details, string $reference): array
    {
        $prefix = $details['case_prefix'];
        $category = ['prefix' => $prefix, 'name' => $this->categoryName($prefix), 'reference' => $this->referenceLabel($reference)];
        $name = $this->folderName($details, $category['reference']);
        $this->assertCustomerFolderName($name, $category);
        $memo = $this->customerInfo($file)['memo'];

        return [
            'name' => $name,
            'description' => $memo,
            'appProperties' => [
                'themis_v2_case_prefix' => $category['prefix'],
                'themis_v2_reference' => $category['reference'],
                ...$this->clientAppProperties($details, true),
            ],
            '_details' => $details,
            '_reference' => $category['reference'],
        ];
    }

    public function classification(array $file): ?array
    {
        if ($file['mimeType'] !== DriveWorkspaceGateway::FOLDER) return null;
        $tag = $file['appProperties']['themis_v2_reference'] ?? null;
        $references = $this->references(['name' => $tag ?: $file['name']]);
        $prefixes = array_unique(array_column($references, 'prefix'));
        // Ambiguous legacy names stay unclassified; never guess a legal case category.
        if (count($prefixes) !== 1) return null;
        return ['prefix' => $prefixes[0], 'name' => $this->categoryName($prefixes[0]), 'reference' => $this->referenceLabel($references[0]['raw'])];
    }

    private function references(array $file): array
    {
        $name = mb_convert_kana(($file['appProperties']['themis_v2_reference'] ?? '').' '.$file['name'], 'as', 'UTF-8');
        preg_match_all('/(?<![A-Z0-9])(KT|KK|H|R|M|K|Z|T)[\s\-‐－]?(\d+)(?![A-Z0-9])/iu', $name, $matches, PREG_SET_ORDER);
        return array_map(fn ($match) => ['prefix' => strtoupper($match[1]), 'number' => min(1000000000, (int) $match[2]), 'raw' => $match[0]], $matches);
    }

    /** Split UTF-8 strings safely under Google Drive's 124-byte-per-appProperty limit. */
    private function encodeChunks(string $prefix, string $value, bool $includeNullClears = false): array
    {
        $result = [];
        $remaining = $value;
        for ($slot = 1; $slot <= self::CHUNK_SLOTS; $slot++) {
            $key = $prefix.$slot;
            if ($remaining === '') {
                if ($slot === 1) {
                    $result[$key] = '';
                } elseif ($includeNullClears) {
                    $result[$key] = null;
                }
                continue;
            }
            $piece = mb_strcut($remaining, 0, self::CHUNK_BYTES, 'UTF-8');
            $result[$key] = $piece;
            $remaining = substr($remaining, strlen($piece));
        }

        return $result;
    }

    private function decodeChunks(array $props, string $prefix): ?string
    {
        if (! array_key_exists($prefix.'1', $props)) return null;
        $out = '';
        for ($slot = 1; $slot <= self::CHUNK_SLOTS; $slot++) {
            $part = $props[$prefix.$slot] ?? null;
            if (is_string($part)) $out .= $part;
        }

        return $out;
    }
}
