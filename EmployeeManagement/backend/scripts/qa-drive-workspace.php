<?php

// Reproducible, local-only smoke check. Every mutation is restricted to this run's synthetic folder.
use App\Models\User;
use App\Services\DriveWorkspaceService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

require dirname(__DIR__).'/vendor/autoload.php';
$app = require dirname(__DIR__).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
$db = config('database.connections.mysql');
if (! app()->environment('local') || config('database.default') !== 'mysql' || ! in_array($db['host'] ?? '', ['127.0.0.1', 'localhost'], true)
    || (string) ($db['port'] ?? '') !== '3306' || ($db['database'] ?? '') !== 'employee_management' || ! empty($db['url']) || isset($db['read']) || isset($db['write'])) {
    fwrite(STDERR, "Stopped: expected isolated local MySQL configuration.\n"); exit(2);
}
$mode = $argv[1] ?? 'inspect';
if (in_array($mode, ['migrate', 'migrate-clients'], true)) {
    if (app()->configurationIsCached()) Artisan::call('config:clear');
    $path = $mode === 'migrate-clients' ? 'database/migrations/2026_12_01_100000_add_drive_workspace_client_details.php' : 'database/migrations/2026_11_30_100000_create_drive_workspace_operations.php';
    $exit = Artisan::call('migrate', ['--path' => $path, '--force' => true]);
    echo Artisan::output(); exit($exit);
}
$expectedRoot = '1IWvZ89x-8QgavyAdjqFUqPD8_2Sv98mv';
if (config('services.drive_workspace_v2.root_folder_id') !== $expectedRoot || ! config('services.drive_workspace_v2.enabled')) {
    fwrite(STDERR, "Stopped: expected the owner's explicit demo root and enabled local feature.\n"); exit(2);
}
$actor = User::findOrFail(1);
$service = app(DriveWorkspaceService::class);
$service->root($actor);
$manifestPath = 'qa/drive-workspace-smoke.json';
$disk = Storage::disk('local');
try {
    if ($mode === 'benchmark-customers') {
        $results = [];
        foreach (['previous_listing', 'catalog_cold', 'catalog_warm'] as $step) {
            $start = hrtime(true);
            $result = $step === 'previous_listing' ? $service->listing($actor, null, null, '', false)
                : $service->customerChoices($actor, refresh: $step === 'catalog_cold');
            $results[$step] = ['milliseconds' => round((hrtime(true) - $start) / 1e6, 2),
                'items' => count($result['clients'] ?? $result['items'])];
        }
        echo json_encode($results, JSON_PRETTY_PRINT)."\n";
        exit(0);
    }
    if ($mode === 'inspect') {
        $page = $service->listing($actor, null, null, '', false);
        echo json_encode(['root_id' => $page['root_id'], 'root_name' => $page['folder']['name'],
            'first_page_items' => count($page['items']), 'has_more' => (bool) $page['next_page_token'],
            'can_write' => $page['can_write'], 'can_add' => $page['folder']['can_add'], 'actor_user_id' => $actor->id], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT)."\n";
        exit(0);
    }
    if ($mode === 'inspect-qa') {
        $manifest = json_decode($disk->get($manifestPath), true, flags: JSON_THROW_ON_ERROR);
        if ($manifest['root'] !== $expectedRoot) throw new RuntimeException('Manifest root mismatch.');
        $ids = [$manifest['folder'], ...$manifest['items']];
        $entries = \App\Models\DriveWorkspaceOperation::where('root_id', $expectedRoot)->whereIn('target_id', $ids)->latest('id')->limit(12)
            ->get(['id', 'action', 'status', 'before', 'result'])->map(fn ($entry) => [
                'id' => $entry->id, 'action' => $entry->action, 'status' => $entry->status,
                'before_version' => $entry->before['version'] ?? null, 'before_time' => $entry->before['modifiedTime'] ?? null,
                'result_version' => $entry->result['item']['version'] ?? null,
            ]);
        $metadata = [];
        foreach ($manifest['items'] as $id) {
            $file = app(\App\Services\DriveWorkspaceGateway::class)->metadata($id);
            $metadata[] = ['id' => $id, 'version' => $file['version'] ?? null, 'head_revision' => $file['headRevisionId'] ?? null,
                'modified_time' => $file['modifiedTime'] ?? null, 'has_etag' => ! empty($file['_etag'])];
        }
        echo json_encode(['operations' => $entries, 'synthetic_items' => $metadata], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)."\n";
        exit(0);
    }
    if ($mode === 'verify-revisions') {
        $manifest = json_decode($disk->get($manifestPath), true, flags: JSON_THROW_ON_ERROR);
        if ($manifest['root'] !== $expectedRoot) throw new RuntimeException('Manifest root mismatch.');
        $id = $manifest['items'][1];
        $item = $service->detail($actor, $id);
        if (! in_array($manifest['items'][0], $item['parents'], true) || $item['name'] !== 'QA-renamed.txt') throw new RuntimeException('Synthetic file identity mismatch.');
        $drive = app(\App\Services\GoogleDriveService::class);
        $base = 'https://www.googleapis.com/drive/v3/files/'.$id;
        $response = $drive->workspaceRequest()->get($base.'/revisions', ['fields' => 'nextPageToken,revisions(id,keepForever)', 'pageSize' => 1000]);
        if (! $response->successful() || $response->json('nextPageToken')) throw new RuntimeException('Cannot verify complete revision list.');
        $originalFound = false;
        $previousFound = false;
        foreach ($response->json('revisions', []) as $revision) {
            if (! ($revision['keepForever'] ?? false)) continue;
            $content = $drive->workspaceRequest()->get($base.'/revisions/'.$revision['id'], ['alt' => 'media']);
            if (! $content->successful()) throw new RuntimeException('Cannot read pinned synthetic revision.');
            $originalFound = $originalFound || $content->body() === "Synthetic original\n日本語・tiếng Việt\n";
            $previousFound = $previousFound || $content->body() === "Synthetic updated\n日本語・tiếng Việt v2\n";
        }
        [, $current] = $service->download($actor, $id);
        if (! $originalFound || ! $previousFound || $current->body() !== "Synthetic browser edit\n日本語・tiếng Việt browser QA\n") throw new RuntimeException('Revision byte verification failed.');
        echo "PASS: original and pre-browser revisions remain pinned and byte-identical; current bytes match the Staff browser edit.\n";
        exit(0);
    }
    $call = fn ($action, $id, $input = [], $file = null) => $service->mutate($actor, (string) Str::uuid(), $action, $id, $input, $file)['item'];
    if ($mode === 'cleanup') {
        if (! $disk->exists($manifestPath)) throw new RuntimeException('No smoke manifest.');
        $manifest = json_decode($disk->get($manifestPath), true, flags: JSON_THROW_ON_ERROR);
        if ($manifest['root'] !== $expectedRoot) throw new RuntimeException('Manifest root mismatch.');
        $folder = $service->detail($actor, $manifest['folder']);
        $numberedOperation = \App\Models\DriveWorkspaceOperation::where('root_id', $expectedRoot)->where('action', 'create_client')
            ->where('result->item->id', $folder['id'])->latest('id')->first();
        $syntheticName = str_starts_with($folder['name'], 'QA Drive v2 ') || (($manifest['numbered_customer'] ?? false)
            && str_starts_with($numberedOperation?->client_details['client_name'] ?? '', 'QA Drive v2 '));
        if ($folder['name'] !== $manifest['name'] || ! $syntheticName) throw new RuntimeException('Synthetic folder identity mismatch.');
        if ($folder['trashed']) { echo "Synthetic folder is already in Drive trash.\n"; exit(0); }
        foreach (array_reverse($manifest['items']) as $id) {
            $item = $service->detail($actor, $id);
            $parent = $item['parents'][0] ?? null;
            $seen = [];
            while ($parent !== $manifest['folder']) {
                if (! $parent || $parent === $expectedRoot || isset($seen[$parent])) throw new RuntimeException('Cleanup target is outside the synthetic folder.');
                $seen[$parent] = true;
                $parentItem = $service->detail($actor, $parent);
                $parent = $parentItem['parents'][0] ?? null;
            }
            if (! $item['trashed']) $call('trash', $id, ['expected_version' => $item['version']]);
        }
        $folder = $service->detail($actor, $manifest['folder']);
        if (! $folder['trashed']) $call('trash', $folder['id'], ['expected_version' => $folder['version']]);
        echo "Synthetic files/folders moved to Drive trash; no permanent deletion.\n"; exit(0);
    }
    if (! in_array($mode, ['run', 'run-client'], true)) throw new RuntimeException('Unsupported smoke mode.');
    if ($disk->exists($manifestPath)) {
        $old = json_decode($disk->get($manifestPath), true);
        if (! ($service->detail($actor, $old['folder'])['trashed'] ?? false)) throw new RuntimeException('An earlier smoke run still exists; inspect/cleanup first.');
    }
    $name = 'QA Drive v2 '.now()->format('Ymd-His').'-'.substr((string) Str::uuid(), 0, 6);
    if ($mode === 'run-client') {
        $key = (string) Str::uuid();
        $input = ['client_name' => $name, 'client_name_kana' => 'キューエー テスト', 'client_address' => '大阪府大阪市（架空・QA）', 'case_prefix' => 'R'];
        $folder = $service->mutate($actor, $key, 'create_client', $expectedRoot, $input, null)['item'];
        $manifest = ['root' => $expectedRoot, 'folder' => $folder['id'], 'name' => $folder['name'], 'items' => [], 'numbered_customer' => true];
        $disk->put($manifestPath, json_encode($manifest, JSON_PRETTY_PRINT));
        $replayed = $service->mutate($actor, $key, 'create_client', $expectedRoot, $input, null)['item'];
        $page = $service->listing($actor, null, null, '', false, 'R');
        $fresh = $service->detail($actor, $folder['id']);
        if ($replayed['id'] !== $folder['id'] || ! in_array($folder['id'], array_column($page['items'], 'id'), true)
            || ! str_contains($fresh['description'], $input['client_address']) || ! str_contains($fresh['description'], $input['client_name_kana'])
            || ! str_starts_with($fresh['name'], $fresh['case_category']['reference'].' ')) throw new RuntimeException('Numbered customer smoke mismatch.');
        echo 'PASS: numbered customer '.$fresh['case_category']['reference']."; Drive name/description, category filter and idempotent replay verified.\n";
        exit(0);
    }
    $folder = $call('create_folder', $expectedRoot, ['name' => $name]);
    $manifest = ['root' => $expectedRoot, 'folder' => $folder['id'], 'name' => $name, 'items' => []];
    $saveManifest = function () use (&$manifest, $disk, $manifestPath) { $disk->put($manifestPath, json_encode($manifest, JSON_PRETTY_PRINT)); };
    $saveManifest();
    $child = $call('create_folder', $folder['id'], ['name' => '09_原本・翻訳']);
    $manifest['items'][] = $child['id']; $saveManifest();
    $temp = tempnam(sys_get_temp_dir(), 'themis-drive-v2-');
    try {
        file_put_contents($temp, "Synthetic original\n日本語・tiếng Việt\n");
        $upload = new UploadedFile($temp, 'QA-original.txt', 'text/plain', null, true);
        $item = $call('upload', $child['id'], ['name' => 'QA-original.txt'], $upload);
        $manifest['items'][] = $item['id']; $saveManifest();
        [$metadata, $download] = $service->download($actor, $item['id']);
        if ($download->body() !== file_get_contents($temp)) throw new RuntimeException('Upload/download mismatch.');
        echo "PASS: customer folder, nested folder, upload and exact-byte download.\n";
        $item = $service->detail($actor, $item['id']);
        $item = $call('rename', $item['id'], ['name' => 'QA-renamed.txt', 'expected_version' => $item['version']]);
        $item = $service->detail($actor, $item['id']);
        $item = $call('describe', $item['id'], ['description' => 'Synthetic QA description', 'expected_version' => $item['version']]);
        $item = $service->detail($actor, $item['id']);
        $staleVersion = $item['version'];
        file_put_contents($temp, "Synthetic updated\n日本語・tiếng Việt v2\n");
        $item = $call('replace', $item['id'], ['expected_version' => $item['version']], new UploadedFile($temp, 'QA-renamed.txt', 'text/plain', null, true));
        [$metadata, $download] = $service->download($actor, $item['id']);
        if ($download->body() !== file_get_contents($temp) || $metadata['name'] !== 'QA-renamed.txt') throw new RuntimeException('Update mismatch.');
        echo "PASS: rename, description and content update preserve the same file ID.\n";
        try { $call('rename', $item['id'], ['name' => 'SHOULD-NOT-CHANGE.txt', 'expected_version' => $staleVersion]); throw new RuntimeException('Stale update unexpectedly allowed.'); }
        catch (\Symfony\Component\HttpKernel\Exception\HttpExceptionInterface $error) { if ($error->getStatusCode() !== 409) throw $error; }
        $item = $service->detail($actor, $item['id']);
        $item = $call('trash', $item['id'], ['expected_version' => $item['version']]);
        if (! $item['trashed']) throw new RuntimeException('Trash mismatch.');
        $item = $service->detail($actor, $item['id']);
        $item = $call('restore', $item['id'], ['expected_version' => $item['version']]);
        if ($item['trashed']) throw new RuntimeException('Restore mismatch.');
        echo "PASS: stale version rejected; trash and restore round trip.\n";
    } finally { if (is_file($temp)) unlink($temp); }
    echo "Smoke complete. Run cleanup to move only these synthetic artifacts into Drive trash.\n";
} catch (Throwable $error) {
    $status = $error instanceof \Symfony\Component\HttpKernel\Exception\HttpExceptionInterface ? $error->getStatusCode() : null;
    echo json_encode(['status' => 'stopped', 'http_status' => $status, 'category' => class_basename($error),
        'message' => $status ? $error->getMessage() : 'Smoke stopped; inspect the local synthetic manifest. No credentials logged.'], JSON_UNESCAPED_UNICODE)."\n";
    exit(1);
}
