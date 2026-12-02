<?php

// Owner-requested sample notes. Local database only; Google Drive is read-only.
use App\Models\QuickHistoryEntry;
use App\Models\User;
use App\Services\DriveWorkspaceService;
use App\Services\DriveWorkspaceClientFolders;
use App\Services\DriveWorkspaceGateway;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

require dirname(__DIR__).'/vendor/autoload.php';
$app = require dirname(__DIR__).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
$connection = config('database.connections.mysql');
$expectedRoot = '1IWvZ89x-8QgavyAdjqFUqPD8_2Sv98mv';
if (! app()->environment('local') || config('database.default') !== 'mysql'
    || ! in_array($connection['host'] ?? '', ['127.0.0.1', 'localhost'], true)
    || (string) ($connection['port'] ?? '') !== '3306' || ($connection['database'] ?? '') !== 'employee_management'
    || ! empty($connection['url']) || isset($connection['read']) || isset($connection['write'])
    || config('services.drive_workspace_v2.root_folder_id') !== $expectedRoot) {
    fwrite(STDERR, "Stopped: expected the named local database and demo Drive root.\n"); exit(2);
}
$actor = User::findOrFail(1);
$workspace = app(DriveWorkspaceService::class);
$workspace->root($actor);
$examples = [
    'H' => ['相談内容と確認事項を整理する想定の記録です。次の対応：相談メモを確認する。',
        '申込関係の資料を一覧にまとめる想定の記録です。次の対応：不足項目を整理する。'],
    'KK' => ['雇用契約書と通知書の提出予定を確認する想定の記録です。次の対応：資料一覧を更新する。',
        '出来事の時系列をメモに整理する想定の記録です。次の対応：確認したい日付を一覧にする。'],
    'KT' => ['事故に関する写真と連絡先を整理する想定の記録です。次の対応：提出予定の資料を確認する。',
        '領収書と通院日を整理する想定の記録です。次の対応：資料の名称と日付を照合する。'],
    'M' => ['依頼内容と関連書面を分類する想定の記録です。次の対応：未確認事項をメモにする。',
        '提出済み・未提出の資料を整理する想定の記録です。次の対応：次回確認項目を更新する。'],
    'R' => ['発生日時と勤務状況を整理する想定の記録です。次の対応：本人メモの確認事項をまとめる。',
        '勤務記録と診療関係資料を分類する想定の記録です。次の対応：不足している資料を一覧にする。'],
    'Z' => ['本人確認資料と在留関係の情報を整理する想定の記録です。次の対応：記載項目の確認表を作る。',
        '提出予定の資料と次回連絡事項を整理する想定の記録です。次の対応：確認メモを更新する。'],
];
$customers = [];
$naming = app(DriveWorkspaceClientFolders::class);
$preferred = [];
$sampleIndex = 0;
foreach ($examples as $prefix => $notes) {
    $sampleIndex++;
    $marker = '【サンプル・架空／DEMO-20261202-'.str_pad((string) $sampleIndex, 2, '0', STR_PAD_LEFT).'】';
    $previous = QuickHistoryEntry::where('content', 'like', $marker.'%')->first();
    if ($previous) $preferred[$prefix] = $previous->drive_folder_id;
    $sampleIndex += count($notes) - 1;
}
$cursor = null;
$seen = [];
do {
    $page = $workspace->customerChoices($actor, $cursor, refresh: true);
    foreach ($page['clients'] as $customer) {
        $category = $naming->classification(['name' => $customer['name'], 'mimeType' => DriveWorkspaceGateway::FOLDER]);
        $prefix = $category['prefix'] ?? '';
        if (isset($examples[$prefix]) && (! isset($preferred[$prefix]) || $preferred[$prefix] === $customer['id'])
            && ! isset($customers[$prefix])) $customers[$prefix] = $customer;
    }
    $cursor = $page['next_page_token'];
    if ($cursor && isset($seen[$cursor])) throw new RuntimeException('Repeated provider cursor.');
    if ($cursor) $seen[$cursor] = true;
} while ($cursor && count($customers) < count($examples));
foreach ($examples as $prefix => $_) {
    if (! isset($customers[$prefix])) throw new RuntimeException('Missing sample customer category: '.$prefix);
    $item = $workspace->detail($actor, $customers[$prefix]['id']);
    if (! $item['is_folder'] || ($item['trashed'] ?? false) || ($item['parents'] ?? []) !== [$expectedRoot]
        || mb_strlen($item['name']) > 255) throw new RuntimeException('Sample customer folder is no longer valid.');
    $customers[$prefix] = $item;
}
$before = QuickHistoryEntry::count();
$created = 0;
$ids = [];
$anchor = Carbon::parse('2026-12-02', 'Asia/Tokyo');
DB::transaction(function () use ($examples, $customers, $actor, $expectedRoot, $anchor, &$created, &$ids): void {
    $index = 0;
    foreach ($examples as $prefix => $notes) foreach ($notes as $note) {
        $index++;
        $hash = hash('sha256', 'themis-local-quick-history-samples-20261202-'.$index);
        $key = substr($hash, 0, 8).'-'.substr($hash, 8, 4).'-4'.substr($hash, 13, 3).'-8'.substr($hash, 17, 3).'-'.substr($hash, 20, 12);
        $content = '【サンプル・架空／DEMO-20261202-'.str_pad((string) $index, 2, '0', STR_PAD_LEFT).'】' ."\n".$note
            ."\n※画面確認用の架空データです。実際の連絡・申請・資料確認は行っていません。";
        $customer = $customers[$prefix];
        $existing = QuickHistoryEntry::where('request_key', $key)->first();
        if ($existing) {
            if ($existing->drive_root_id !== $expectedRoot || $existing->drive_folder_id !== $customer['id']
                || (int) $existing->author_id !== (int) $actor->id || $existing->content !== $content) {
                throw new RuntimeException('Existing sample key has different content; nothing was overwritten.');
            }
            $ids[] = $existing->id;
            continue;
        }
        $entry = QuickHistoryEntry::create([
            'request_key' => $key, 'client_id' => null, 'client_linked' => false,
            'drive_root_id' => $expectedRoot, 'drive_folder_id' => $customer['id'], 'client_name' => $customer['name'],
            'occurred_at' => $anchor->copy()->subDays(1 + (($index - 1) % 6))
                ->setTime(9 + intdiv($index - 1, 2), 10 + 5 * (($index - 1) % 6))->setTimezone(config('app.timezone')),
            'content' => $content, 'author_id' => $actor->id,
            'author_name' => $actor->employee?->full_name ?? $actor->name,
            'author_employee_code' => $actor->employee?->employee_code,
        ]);
        $created++;
        $ids[] = $entry->id;
    }
});
if (QuickHistoryEntry::count() !== $before + $created || QuickHistoryEntry::visibleTo($actor)->whereIn('id', $ids)->count() !== 12) {
    throw new RuntimeException('Sample count or visibility verification failed.');
}
Storage::disk('local')->put('qa/quick-history-samples-20261202.json', json_encode([
    'batch' => 'DEMO-20261202', 'entry_ids' => $ids, 'actor_user_id' => $actor->id,
    'created_this_run' => $created, 'total_after' => QuickHistoryEntry::count(),
], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));
echo json_encode(['created' => $created, 'sample_records' => count($ids), 'linked_customers' => count($customers),
    'total_before' => $before, 'total_after' => QuickHistoryEntry::count(), 'visible_sample_records' => 12,
    'drive_writes' => 0], JSON_PRETTY_PRINT)."\n";
