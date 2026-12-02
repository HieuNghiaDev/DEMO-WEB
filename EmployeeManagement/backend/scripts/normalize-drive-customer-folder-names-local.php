<?php

// Owner-authorized rename of customer folders in the explicitly configured demo root only.
use App\Models\DriveWorkspaceOperation;
use App\Models\QuickHistoryEntry;
use App\Models\User;
use App\Services\DriveWorkspaceClientFolders;
use App\Services\DriveWorkspaceService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

require dirname(__DIR__).'/vendor/autoload.php';
$app = require dirname(__DIR__).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
$db = config('database.connections.mysql');
$root = '1IWvZ89x-8QgavyAdjqFUqPD8_2Sv98mv';
if (! app()->environment('local') || config('database.default') !== 'mysql'
    || ! in_array($db['host'] ?? '', ['127.0.0.1', 'localhost'], true)
    || (string) ($db['port'] ?? '') !== '3306' || ($db['database'] ?? '') !== 'employee_management'
    || ! empty($db['url']) || isset($db['read']) || isset($db['write'])
    || config('services.drive_workspace_v2.root_folder_id') !== $root) {
    fwrite(STDERR, "Stopped: expected the named local database and owner-selected demo root.\n"); exit(2);
}
$actor = User::findOrFail(1);
$workspace = app(DriveWorkspaceService::class);
$naming = app(DriveWorkspaceClientFolders::class);
$workspace->root($actor);
$disk = Storage::disk('local');
$path = 'qa/drive-customer-naming-20261202.json';
$mode = $argv[1] ?? 'plan';
$counters = fn () => DB::table('drive_workspace_reference_counters')->where('root_id', $root)->orderBy('prefix')->pluck('last_number', 'prefix')->all();
if ($mode === 'plan') {
    if ($disk->exists($path)) throw new RuntimeException('A saved rename plan exists; inspect it instead of replacing it.');
    $plan = ['root' => $root, 'actor_id' => $actor->id, 'rule' => 'kana-region-category-code-v1',
        'counters_before' => $counters(), 'history_count_before' => QuickHistoryEntry::count(), 'changes' => [], 'skipped' => []];
    $cursor = null;
    $seen = [];
    do {
        $page = $workspace->listing($actor, null, $cursor, '', false);
        foreach ($page['items'] as $item) {
            if (! $item['is_folder']) continue;
            $category = $item['case_category'];
            if (! $category) { $plan['skipped'][] = ['name' => $item['name'], 'reason' => 'not a classified customer']; continue; }
            $operation = DriveWorkspaceOperation::where('root_id', $root)->where('action', 'create_client')
                ->where('result->item->id', $item['id'])->latest('id')->first();
            $details = $operation?->client_details;
            if (! $details) {
                $plan['skipped'][] = ['name' => $item['name'], 'reason' => 'existing convention or missing verified customer metadata'];
                continue;
            }
            $details = $naming->details($details);
            $newName = $naming->folderName($details, $category['reference']);
            if ($newName === $item['name']) { $plan['skipped'][] = ['name' => $item['name'], 'reason' => 'already standardized']; continue; }
            if (! $item['can_rename'] || ($item['parents'] ?? []) !== [$root]) throw new RuntimeException('Customer folder is protected or outside the root.');
            $plan['changes'][] = ['request_key' => (string) Str::uuid(), 'id' => $item['id'], 'before' => $item, 'name' => $newName];
        }
        $cursor = $page['next_page_token'];
        if ($cursor && isset($seen[$cursor])) throw new RuntimeException('Repeated provider cursor.');
        if ($cursor) $seen[$cursor] = true;
    } while ($cursor);
    if (! $disk->put($path, json_encode($plan, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR))) throw new RuntimeException('Could not save the rename plan.');
    echo json_encode(['planned' => count($plan['changes']), 'new_names' => array_column($plan['changes'], 'name'),
        'skipped' => $plan['skipped'], 'drive_writes' => 0], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)."\n";
    exit(0);
}
if (! in_array($mode, ['apply', 'inspect'], true) || ! $disk->exists($path)) throw new RuntimeException('Expected plan, inspect or apply with a saved plan.');
$plan = json_decode($disk->get($path), true, flags: JSON_THROW_ON_ERROR);
if ($plan['root'] !== $root || $plan['actor_id'] !== $actor->id || $plan['rule'] !== 'kana-region-category-code-v1') throw new RuntimeException('Plan scope mismatch.');
if ($mode === 'inspect') {
    foreach ($plan['changes'] as $change) {
        $operation = DriveWorkspaceOperation::where('root_id', $root)->where('request_key', $change['request_key'])->first();
        $live = $workspace->detail($actor, $change['id']);
        echo json_encode(['planned_name' => $change['name'], 'current_name' => $live['name'],
            'status' => $operation?->status ?? 'not_started', 'same_version_as_plan' => $live['version'] === $change['before']['version']], JSON_UNESCAPED_UNICODE)."\n";
    }
    exit(0);
}
// Check every target before starting; never rename a changed/moved folder by guessing.
foreach ($plan['changes'] as $change) {
    $live = $workspace->detail($actor, $change['id']);
    if (($live['parents'] ?? []) !== [$root] || ! $live['is_folder'] || ($live['trashed'] ?? false)
        || ! in_array($live['name'], [$change['before']['name'], $change['name']], true)
        || ($live['name'] !== $change['name'] && $live['version'] !== $change['before']['version'])) {
        throw new RuntimeException('Folder changed since the plan; no additional writes performed.');
    }
}
$renamed = 0;
foreach ($plan['changes'] as $index => $change) {
    $live = $workspace->detail($actor, $change['id']);
    $operation = DriveWorkspaceOperation::where('root_id', $root)->where('request_key', $change['request_key'])->first();
    if ($live['name'] !== $change['name'] || ($operation && $operation->status !== 'completed')) {
        $result = $workspace->mutate($actor, $change['request_key'], 'rename', $change['id'],
            ['name' => $change['name'], 'expected_version' => $change['before']['version']], null);
        $live = $result['item'];
        $renamed++;
    }
    if ($live['id'] !== $change['id'] || $live['name'] !== $change['name'] || ($live['parents'] ?? []) !== [$root]
        || ($live['description'] ?? '') !== ($change['before']['description'] ?? '')) throw new RuntimeException('Rename verification failed.');
    $plan['changes'][$index]['verified'] = true;
    if (! $disk->put($path, json_encode($plan, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR))) throw new RuntimeException('Could not update verification plan.');
}
if ($counters() !== $plan['counters_before']) throw new RuntimeException('Reference counters changed during this operation; review before continuing.');
echo json_encode(['renamed_this_run' => $renamed, 'verified_folder_ids' => count($plan['changes']),
    'number_counters_unchanged' => true, 'history_records' => QuickHistoryEntry::count(),
    'new_names' => array_column($plan['changes'], 'name')], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)."\n";
