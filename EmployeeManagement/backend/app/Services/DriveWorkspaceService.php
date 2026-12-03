<?php

namespace App\Services;

use App\Models\DriveWorkspaceOperation;
use App\Models\User;
use App\Services\Administration\MfaAuthenticationService;
use App\Services\Administration\VerifiedMfaSessions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class DriveWorkspaceService
{
    private array $protectionCache = [];
    public function __construct(private readonly DriveWorkspaceGateway $drive, private readonly DriveWorkspaceClientFolders $customers,
        private readonly MfaAuthenticationService $mfa) {}

    public function root(User $actor): string
    {
        $this->protectionCache = [];
        // The owner explicitly grants this separate workspace to all active case.view staff.
        abort_unless($actor->is_active && $actor->hasPermission('case.view')
            && $actor->employee?->status === 'active', 403);
        abort_unless(config('services.drive_workspace_v2.enabled'), 503, 'デモ：案件管理 v2は有効になっていません。');
        abort_unless(Schema::hasTable('drive_workspace_operations'), 503, 'デモ v2のデータベース更新が必要です。管理者に確認してください。');
        return $this->drive->id(trim((string) config('services.drive_workspace_v2.root_folder_id')));
    }

    public function listing(User $actor, ?string $folder, ?string $page, string $search, bool $trashed, string $casePrefix = ''): array
    {
        $root = $this->root($actor);
        [$current, $chain] = $this->scoped($folder ?: $root, $root);
        abort_unless($current['mimeType'] === DriveWorkspaceGateway::FOLDER, 422, 'この項目はフォルダーではありません。');
        abort_if($casePrefix !== '' && $current['id'] !== $root, 422, '案件種別の絞り込みはルートフォルダーで使用してください。');
        $result = $this->drive->children($current['id'], $page, $search, $trashed);
        if ($casePrefix !== '') {
            $result['files'] = array_values(array_filter($result['files'], function ($file) use ($casePrefix) {
                $category = $this->customers->classification($file);
                return $casePrefix === 'unclassified' ? $category === null : ($category['prefix'] ?? '') === $casePrefix;
            }));
        }
        $this->warmProtection(array_column($result['files'], 'id'));
        return [
            'root_id' => $root, 'folder' => $this->present($current, $root),
            'breadcrumbs' => array_map(fn ($file) => ['id' => $file['id'], 'name' => $file['name']], array_reverse($chain)),
            'items' => array_map(fn ($file) => $this->present($file, $root), $result['files']),
            'next_page_token' => $result['nextPageToken'] ?? null,
            'observed_at' => now()->toISOString(), 'can_write' => $this->drive->canWrite(),
            'case_types' => $this->customers->categories(),
        ];
    }

    public function detail(User $actor, string $id): array
    {
        $root = $this->root($actor);
        [$file] = $this->scoped($id, $root, true);
        return $this->present($file, $root);
    }

    public function clientReference(User $actor, string $prefix, ?string $reference): array
    {
        $root = $this->root($actor);
        [$folder] = $this->scoped($root, $root);
        abort_unless($this->drive->canWrite() && ($folder['capabilities']['canAddChildren'] ?? false), 403);
        return $this->customers->referencePreview($root, $prefix, $reference);
    }

    /** Prove containment from provider metadata every time. Shortcuts never extend this boundary. */
    private function scoped(string $id, string $root, bool $allowTrashed = false): array
    {
        $chain = [];
        $seen = [];
        $current = $this->drive->id($id);
        for ($depth = 0; $depth < 40; $depth++) {
            abort_if(isset($seen[$current]), 404, 'Driveのフォルダーパスを確認できません。');
            $seen[$current] = true;
            $file = $this->drive->metadata($current);
            abort_if(($file['trashed'] ?? false) && ! ($allowTrashed && $depth === 0), 404, 'この項目はゴミ箱にあります。');
            $chain[] = $file;
            if ($current === $root) {
                abort_unless($file['mimeType'] === DriveWorkspaceGateway::FOLDER, 503, 'デモのルートフォルダーが無効です。');
                return [$chain[0], $chain];
            }
            abort_unless(count($file['parents'] ?? []) === 1, 404, 'この項目はデモフォルダーの外にあります。');
            $current = $file['parents'][0];
        }
        abort(422, 'フォルダー階層が深すぎます。この項目はDriveで直接開いてください。');
    }

    public function mutate(User $actor, string $key, string $action, string $id, array $input, ?UploadedFile $upload, #[\SensitiveParameter] ?string $otp = null): array
    {
        $root = $this->root($actor);
        abort_unless($this->drive->canWrite(), 503, '接続中のGoogle Driveには書き込み権限がありません。');
        $trashToken = $action === 'trash' ? $this->mfa->driveTrashSession($actor) : null;
        $hash = hash('sha256', json_encode([$action, $id, $input, $upload ? hash_file('sha256', $upload->getRealPath()) : null], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
        return Cache::lock('drive-v2:operation:'.hash('sha256', $root.'|'.$key), 180)->block(5, function () use ($actor, $root, $key, $action, $id, $input, $upload, $hash, $otp, $trashToken) {
            $operation = DriveWorkspaceOperation::where('root_id', $root)->where('request_key', $key)->first();
            if ($operation) {
                abort_unless((int) $operation->user_id === (int) $actor->id && hash_equals($operation->input_hash, $hash), 409, 'この操作IDは別のリクエストで使用されています。');
                if ($action === 'trash') {
                    $authorization = $operation->before['trash_authorization'] ?? [];
                    abort_unless(($authorization['token_id'] ?? null) === $trashToken->id
                        && (int) ($authorization['mfa_version'] ?? -1) === (int) $trashToken->mfa_version
                        && hash_equals((string) ($authorization['identity_hash'] ?? ''), VerifiedMfaSessions::identityHash($actor->fresh())), 403,
                        'この削除操作を認証したセッションではありません。Driveの状態と操作履歴を確認してください。');
                }
                if ($operation->status === 'completed') return $operation->result;
                return Cache::lock('drive-v2:file:'.hash('sha256', $root.'|'.$id), 180)->block(5,
                    fn () => $this->reconcile($operation, $root));
            }
            return Cache::lock('drive-v2:file:'.hash('sha256', $root.'|'.$id), 180)->block(5, function () use ($actor, $root, $key, $action, $id, $input, $upload, $hash, $otp) {
                [$file, $chain] = $this->scoped($id, $root, $action === 'restore');
                $creating = in_array($action, ['create_folder', 'create_client', 'upload'], true);
                if ($creating) {
                    abort_unless($file['mimeType'] === DriveWorkspaceGateway::FOLDER && ($file['capabilities']['canAddChildren'] ?? false), 403, 'このフォルダーに項目を作成する権限がありません。');
                    abort_if($this->protected($file), 403, 'このフォルダーは既存の案件処理で使用されています。元の案件画面で操作してください。');
                    if ($action === 'create_client') abort_unless($id === $root, 422, '顧客フォルダーはデモのルート直下に作成してください。');
                } else {
                    abort_if($id === $root || $this->protected($file), 403, 'この項目は既存の案件処理により保護されています。');
                    $updateClientDetails = null;
                    $updateClientCategory = null;
                    $changingClientCategory = false;
                    if ($action === 'update_client') {
                        abort_unless($file['mimeType'] === DriveWorkspaceGateway::FOLDER && ($file['parents'] ?? []) === [$root]
                            && ($updateClientCategory = $this->customers->classification($file)), 422, '案件種別のある顧客フォルダーのみ編集できます。');
                        abort_unless($file['capabilities']['canRename'] ?? false, 403, 'フォルダー名を変更する権限がありません。');
                        $updateClientDetails = $this->customers->details($input);
                        $changingClientCategory = $updateClientDetails['case_prefix'] !== $updateClientCategory['prefix'];
                    }
                    if ($action === 'rename' && $file['mimeType'] === DriveWorkspaceGateway::FOLDER
                        && ($file['parents'] ?? []) === [$root] && ($category = $this->customers->classification($file))) {
                        $this->customers->assertCustomerFolderName($input['name'], $category);
                    }
                    abort_unless((string) ($file['version'] ?? '') !== '' && (string) $file['version'] === (string) ($input['expected_version'] ?? ''), 409, 'Drive上でファイルが変更されました。保存する前に再読み込みしてください。');
                    $capability = $action === 'trash' ? 'canTrash' : ($action === 'rename' ? 'canRename' : 'canEdit');
                    abort_unless($file['capabilities'][$capability] ?? false, 403, 'Google Driveでこの操作が許可されていません。');
                    if ($action === 'trash' && $file['mimeType'] === DriveWorkspaceGateway::FOLDER) {
                        $this->assertTrashableTree($id);
                    }
                    if ($action === 'replace') {
                        abort_if(str_starts_with($file['mimeType'], 'application/vnd.google-apps.'), 422, 'Google形式のドキュメントはDriveで開いて編集してください。アップロードによる差し替えはできません。');
                        abort_unless($upload, 422);
                        $extension = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
                        $uploadedExtension = strtolower($upload->getClientOriginalExtension());
                        abort_unless($extension === $uploadedExtension || (in_array($extension, ['jpg', 'jpeg'], true) && in_array($uploadedExtension, ['jpg', 'jpeg'], true)), 422, '差し替えるファイルは元のファイルと同じ形式にしてください。');
                    }
                }
                $attributes = [
                    'root_id' => $root, 'user_id' => $actor->id, 'actor_name' => $actor->employee?->full_name ?? $actor->name,
                    'request_key' => $key, 'action' => $action, 'target_id' => $id, 'input_hash' => $hash,
                    'marker' => hash('sha256', config('app.key').'|'.$root.'|'.$key),
                    'status' => 'pending', 'before' => [
                        ...$this->snapshot($file),
                        // Preserve the event's location even after external moves or deletion.
                        'ancestor_ids' => array_column($chain, 'id'),
                        'ancestor_path' => array_map(fn ($item) => ['id' => $item['id'], 'name' => $item['name']], array_reverse($chain)),
                    ],
                ];
                // Every customer edit must retain the intended info-file contents for reconciliation,
                // including edits that keep the same case type/reference.
                if ($action === 'update_client' && ! $changingClientCategory) {
                    // client_reference is a UNIQUE allocation reservation, not a repeated edit field.
                    $attributes['client_details'] = [...$updateClientDetails, 'client_reference' => $updateClientCategory['reference']];
                }
                $operation = $action === 'create_client'
                    ? $this->customers->reserve($attributes, $root, $this->customers->details($input), $input['client_reference'] ?? null)
                    : ($action === 'update_client' && $changingClientCategory && $updateClientDetails
                        ? $this->customers->reserve($attributes, $root, $updateClientDetails)
                        : ($action === 'trash'
                            ? $this->mfa->authorizeDriveTrash($actor, $otp, function (array $authorization) use ($actor, $root, $attributes) {
                                abort_unless($this->root($actor->fresh()) === $root && $this->drive->canWrite(), 403);
                                return DriveWorkspaceOperation::create([
                                    ...$attributes, 'before' => [...$attributes['before'], 'trash_authorization' => $authorization],
                                ]);
                            })
                            : DriveWorkspaceOperation::create($attributes)));
                $customerMetadata = null;
                if ($action === 'update_client' && $updateClientDetails && $updateClientCategory) {
                    $targetReference = $changingClientCategory
                        ? (string) $operation->client_reference
                        : $updateClientCategory['reference'];
                    $customerMetadata = $this->customers->updatedMetadata($file, $updateClientDetails, $targetReference);
                }
                try {
                    if ($creating) {
                        $name = $action === 'create_client' ? $this->customers->folderName($operation->client_details, $operation->client_reference) : $input['name'];
                        $changed = $this->drive->create($id, $name, $operation->marker, $upload,
                            $action === 'create_client' ? $this->customers->driveMetadata($operation) : []);
                    } else {
                        $metadata = ['appProperties' => [...($file['appProperties'] ?? []), 'themis_v2_operation' => $operation->marker]];
                        if ($action === 'rename') $metadata['name'] = $input['name'];
                        if ($action === 'describe') {
                            // Preserve legacy basic info in appProperties before overwriting description with pure memo.
                            if ($file['mimeType'] === DriveWorkspaceGateway::FOLDER
                                && ($file['parents'] ?? []) === [$root]
                                && ($category = $this->customers->classification($file))
                                && ! $this->customers->hasStructuredAppProperties($file)) {
                                $legacyInfo = $this->customers->customerInfo($file);
                                $metadata['appProperties'] = [
                                    ...$metadata['appProperties'],
                                    'themis_v2_case_prefix' => $category['prefix'],
                                    'themis_v2_reference' => $category['reference'],
                                    ...$this->customers->clientAppProperties($legacyInfo),
                                ];
                            }
                            $metadata['description'] = $input['description'];
                        }
                        if ($action === 'update_client') {
                            $metadata['name'] = $customerMetadata['name'];
                            $metadata['description'] = $customerMetadata['description'];
                            $metadata['appProperties'] = [...$metadata['appProperties'], ...$customerMetadata['appProperties']];
                        }
                        if ($action === 'trash' || $action === 'restore') $metadata['trashed'] = $action === 'trash';
                        if ($action === 'replace') $metadata['mimeType'] = $file['mimeType'];
                        $changed = $this->drive->update($file, $metadata, $upload);
                    }
                    abort_unless(is_string($changed['id'] ?? null), 503, '保存結果を確認できません。');
                    [$confirmed] = $this->scoped($changed['id'], $root, $action === 'trash');
                    abort_unless(($confirmed['appProperties']['themis_v2_operation'] ?? null) === $operation->marker, 503, 'Drive上の操作結果を確認できません。');
                    if ($action === 'create_client') {
                        $this->syncClientInfoFile($confirmed['id'], $operation->client_details, $operation->client_reference, $operation->marker);
                    } elseif ($action === 'update_client' && isset($customerMetadata['_details'], $customerMetadata['_reference'])) {
                        $this->syncClientInfoFile($confirmed['id'], $customerMetadata['_details'], $customerMetadata['_reference'], $operation->marker);
                    }
                    return $this->complete($operation, $confirmed, $root);
                } catch (Throwable $error) {
                    // A provider timeout may follow a successful write. Never blindly repeat a write.
                    $operation->update(['status' => 'unknown']);
                    if ($error instanceof HttpExceptionInterface) throw $error;
                    abort(503, 'Driveで結果を確認できません。同じ操作IDのまま再試行して結果を確認し、新しい操作を作成しないでください。');
                }
            });
        });
    }

    private function reconcile(DriveWorkspaceOperation $operation, string $root): array
    {
        if (in_array($operation->action, ['create_folder', 'create_client', 'upload'], true)) {
            $this->scoped($operation->target_id, $root);
            $result = $this->drive->children($operation->target_id, marker: $operation->marker);
            abort_unless(count($result['files']) === 1 && empty($result['nextPageToken']), 409, '前回の操作結果を確認できません。新しい操作を行う前にDriveで確認してください。');
            $file = $result['files'][0];
            if ($operation->action === 'create_client' && is_array($operation->client_details) && $operation->client_reference) {
                $this->syncClientInfoFile($file['id'], $operation->client_details, $operation->client_reference, $operation->marker);
            }
        } else {
            [$file] = $this->scoped($operation->target_id, $root, true);
            abort_unless(($file['appProperties']['themis_v2_operation'] ?? null) === $operation->marker, 409, '前回の操作結果を確認できません。新しい操作を行う前にDriveで確認してください。');
            if ($operation->action === 'update_client') {
                $reference = $operation->client_reference ?? ($operation->client_details['client_reference'] ?? null);
                abort_unless(is_array($operation->client_details) && $reference, 409,
                    '前回の顧客情報更新の内容を確認できません。Driveの基本情報ファイルを確認してください。');
                $this->syncClientInfoFile($file['id'], $operation->client_details, $reference, $operation->marker);
            }
        }
        return $this->complete($operation, $file, $root);
    }

    /** Create or update the dedicated 顧客基本情報.txt file inside a customer folder. */
    private function syncClientInfoFile(string $folderId, array $details, string $reference, string $marker): void
    {
        $existing = $this->findClientInfoFile($folderId);
        $content = $this->customers->infoFileContent($details, $reference);
        $props = [
            'themis_v2_client_info' => '1',
            'themis_v2_reference' => $this->customers->referenceLabel($reference),
            'themis_v2_operation' => $marker,
        ];
        if ($existing) {
            $fresh = $this->drive->metadata($existing['id']);
            abort_unless(($fresh['parents'] ?? []) === [$folderId] && ! ($fresh['trashed'] ?? false)
                && ($fresh['appProperties']['themis_v2_client_info'] ?? null) === '1', 409,
                '顧客基本情報ファイルの保存先または識別情報が変更されています。Driveで確認してください。');
            $this->drive->upsertTextFile($folderId, DriveWorkspaceClientFolders::INFO_FILE_NAME, $content, [...($fresh['appProperties'] ?? []), ...$props], $fresh);
            return;
        }
        $this->drive->upsertTextFile($folderId, DriveWorkspaceClientFolders::INFO_FILE_NAME, $content, $props);
    }

    private function findClientInfoFile(string $folderId): ?array
    {
        $page = null;
        $seen = [];
        $found = null;
        do {
            $result = $this->drive->children($folderId, $page);
            foreach ($result['files'] as $child) {
                if (($child['mimeType'] ?? '') === DriveWorkspaceGateway::FOLDER) continue;
                $managed = ($child['appProperties']['themis_v2_client_info'] ?? null) === '1';
                if (! $managed && ($child['name'] ?? '') !== DriveWorkspaceClientFolders::INFO_FILE_NAME) continue;
                // Never overwrite a user's unrelated file merely because it has the same name.
                abort_unless($managed && ($child['mimeType'] ?? '') === 'text/plain' && $found === null, 409,
                    '顧客基本情報ファイルが重複しているか、アプリ管理外の同名ファイルがあります。Driveで確認してください。');
                $found = $child;
            }
            $page = $result['nextPageToken'] ?? null;
            abort_if($page && (isset($seen[$page]) || count($seen) >= 500), 503, '顧客基本情報ファイルの一覧を確認できません。');
            if ($page) $seen[$page] = true;
        } while ($page);
        return $found;
    }

    private function complete(DriveWorkspaceOperation $operation, array $file, string $root): array
    {
        $result = ['item' => $this->present($file, $root), 'operation_id' => $operation->id];
        $operation->update(['status' => 'completed', 'result' => $result]);
        if (in_array($root, $file['parents'] ?? [], true)) {
            Cache::forever('drive-v2:customers:generation:'.hash('sha256', $root), (string) Str::uuid());
        }
        return $result;
    }

    public function customerChoices(User $actor, ?string $page = null, string $search = '', bool $refresh = false): array
    {
        // Authorize before cache access. Cached suggestions never authorize a save.
        $root = $this->root($actor);
        $generation = Cache::get('drive-v2:customers:generation:'.hash('sha256', $root), 'initial');
        $key = 'drive-v2:customers:'.hash('sha256', json_encode([$root, $generation, $page, $search], JSON_THROW_ON_ERROR));
        if ($refresh) Cache::forget($key);
        return Cache::lock($key.':fill', 30)->block(5, fn () => Cache::remember($key, 60,
            fn () => $this->drive->customerFolders($root, $page, $search)));
    }

    public function history(User $actor, ?string $itemId = null, ?int $beforeId = null, ?string $action = null): array
    {
        $root = $this->root($actor);
        $creating = ['create_folder', 'create_client', 'upload'];
        $query = DriveWorkspaceOperation::where('root_id', $root);
        if ($itemId !== null) {
            [$item, $chain] = $this->scoped($itemId, $root, true);
            if ($item['mimeType'] === DriveWorkspaceGateway::FOLDER) {
                if ($itemId !== $root) {
                    $legacyIds = $this->legacyFolderHistoryIds($root, $itemId, $chain);
                    $query->where(fn ($query) => $query->whereJsonContains('before->ancestor_ids', $itemId)
                        ->orWhere('result->item->id', $itemId)->orWhereIn('id', $legacyIds));
                }
            } else {
                // Creation targets the parent; the result identifies the uploaded file.
                $query->where(function ($query) use ($itemId, $creating) {
                    $query->where(fn ($query) => $query->whereNotIn('action', $creating)->where('target_id', $itemId))
                        ->orWhere(fn ($query) => $query->whereIn('action', $creating)->where('result->item->id', $itemId));
                });
            }
        }
        if ($beforeId !== null) $query->where('id', '<', $beforeId);
        if ($action !== null) $query->where('action', $action);
        $records = $query->latest('id')->limit(11)
            ->get(['id', 'actor_name', 'action', 'status', 'before', 'result', 'created_at', 'updated_at']);
        $operations = $records->take(10)->values();
        foreach ($operations as $operation) {
            $before = $operation->before ?? [];
            unset($before['trash_authorization']);
            $operation->before = $before; // Response projection only; never rewrite the journal.
        }
        return ['operations' => $operations->all(), 'next_before_id' => $records->count() > 10 ? $operations->last()->id : null];
    }

    /** Read old journals without rewriting them or enumerating/downloading the Drive tree. */
    private function legacyFolderHistoryIds(string $root, string $folderId, array $chain): array
    {
        $parents = [];
        $intents = [];
        $remember = function (array $file) use (&$parents) {
            if (! is_string($file['id'] ?? null) || ! is_array($file['parents'] ?? null)) return;
            $parents[$file['id']] ??= [];
            foreach ($file['parents'] as $parent) $parents[$file['id']][$parent] = true;
        };
        foreach ($chain as $item) $remember($item);
        DriveWorkspaceOperation::where('root_id', $root)->whereNull('before->ancestor_ids')
            ->select(['id', 'target_id', 'before', 'result'])->chunkById(200, function ($records) use (&$intents, $remember) {
                foreach ($records as $operation) {
                    $before = $operation->before ?? [];
                    $remember($before);
                    $remember($operation->result['item'] ?? []);
                    $intents[] = ['id' => $operation->id, 'target' => $operation->target_id, 'parents' => $before['parents'] ?? null];
                }
            });
        $matches = [];
        foreach ($intents as $intent) {
            $current = $intent['target'];
            $seen = [];
            for ($depth = 0; $depth < 40; $depth++) {
                if ($current === $folderId) { $matches[] = $intent['id']; break; }
                if ($current === $root || isset($seen[$current])) break;
                $seen[$current] = true;
                if ($depth === 0 && is_array($intent['parents'])) {
                    $next = $intent['parents'];
                } else {
                    if (! array_key_exists($current, $parents)) {
                        try {
                            $metadata = $this->drive->metadata($current);
                            $parents[$current] = [];
                            if ($metadata['mimeType'] !== 'application/vnd.google-apps.shortcut') $remember($metadata);
                        } catch (HttpExceptionInterface $error) {
                            if ($error->getStatusCode() !== 404) throw $error;
                            $parents[$current] = [];
                        }
                    }
                    $next = array_keys($parents[$current]);
                }
                // Conflicting historical parents cannot establish a reliable path.
                if (count($next) !== 1) break;
                $current = $next[0];
            }
        }
        return $matches;
    }

    public function download(User $actor, string $id): array
    {
        $root = $this->root($actor);
        [$file] = $this->scoped($id, $root);
        abort_if(str_starts_with($file['mimeType'], 'application/vnd.google-apps.'), 422, 'このドキュメントはGoogle Driveで開いてダウンロード・エクスポートしてください。');
        abort_unless($file['capabilities']['canDownload'] ?? false, 403);
        return [$file, $this->drive->download($id)];
    }

    private function protected(array $file): bool
    {
        foreach (array_keys($file['appProperties'] ?? []) as $key) {
            if (str_starts_with($key, 'themis_') && ! str_starts_with($key, 'themis_v2_')) return true;
        }
        // Also protect old submissions/master artifacts that predate appProperties tagging.
        $this->warmProtection([$file['id']]);
        return $this->protectionCache[$file['id']];
    }

    /** Trash only the parent, but do not bypass legacy protection through an enclosing folder. */
    private function assertTrashableTree(string $folder): void
    {
        $queue = [[$folder, 0]];
        $seen = [$folder => true];
        $count = 0;
        $reads = 0;
        $deadline = microtime(true) + 30;
        for ($index = 0; $index < count($queue); $index++) {
            [$parent, $depth] = $queue[$index];
            abort_if($depth >= 40, 409, '階層が深いため、フォルダー内の保護状態を確認できません。');
            $cursor = null;
            $cursors = [];
            do {
                abort_if(++$reads > 50 || microtime(true) >= $deadline, 409, 'フォルダー内の確認が完了しませんでした。対象を小さな単位に分けてください。');
                $page = $this->drive->children($parent, $cursor);
                $count += count($page['files']);
                abort_if($count > 1000, 409, '項目が多いため、安全なゴミ箱移動を確認できません。対象を小さな単位に分けてください。');
                $this->warmProtection(array_column($page['files'], 'id'));
                foreach ($page['files'] as $child) {
                    abort_if($this->protected($child), 403, '保護対象の資料が含まれています。元の案件画面で操作してください。');
                    abort_if(isset($seen[$child['id']]), 409, 'フォルダー構成を確認できません。再読み込みしてください。');
                    $seen[$child['id']] = true;
                    if ($child['mimeType'] === DriveWorkspaceGateway::FOLDER) $queue[] = [$child['id'], $depth + 1];
                }
                $cursor = $page['nextPageToken'] ?? null;
                if ($cursor) {
                    abort_if(isset($cursors[$cursor]), 409, 'フォルダーの全項目を確認できません。再読み込みしてください。');
                    $cursors[$cursor] = true;
                }
            } while ($cursor);
        }
    }

    private function warmProtection(array $ids): void
    {
        $ids = array_values(array_filter($ids, fn ($id) => ! array_key_exists($id, $this->protectionCache)));
        if (! $ids) return;
        foreach ($ids as $id) $this->protectionCache[$id] = false;
        foreach (['case_task_submissions', 'generated_document_artifacts', 'document_source_files', 'approved_document_exports'] as $table) {
            if (! Schema::hasColumn($table, 'external_file_id')) continue;
            foreach (DB::table($table)->whereIn('external_file_id', $ids)->pluck('external_file_id') as $id) $this->protectionCache[$id] = true;
        }
    }

    private function snapshot(array $file): array
    {
        return array_intersect_key($file, array_flip(['id', 'name', 'mimeType', 'parents', 'version', 'createdTime', 'modifiedTime', 'size', 'description', 'trashed']));
    }

    private function present(array $file, string $root): array
    {
        $folder = $file['mimeType'] === DriveWorkspaceGateway::FOLDER;
        $protected = $this->protected($file) || $file['id'] === $root;
        $caps = $file['capabilities'] ?? [];
        return [
            ...$this->snapshot($file), 'is_folder' => $folder, 'protected' => $protected,
            'case_category' => $this->customers->classification($file),
            'customer_info' => $folder ? $this->customers->customerInfo($file) : null,
            'can_update_client' => $folder && ($file['parents'] ?? []) === [$root] && $this->customers->classification($file)
                && ! $protected && ! ($file['trashed'] ?? false) && ($caps['canEdit'] ?? false) && ($caps['canRename'] ?? false) && $this->drive->canWrite(),
            'url' => $folder ? 'https://drive.google.com/drive/folders/'.$file['id'] : 'https://drive.google.com/file/d/'.$file['id'].'/view',
            'can_edit' => ! $protected && ($caps['canEdit'] ?? false) && $this->drive->canWrite(),
            'can_rename' => ! $protected && ($caps['canRename'] ?? false) && $this->drive->canWrite(),
            'can_trash' => ! $protected && ($caps['canTrash'] ?? false) && $this->drive->canWrite(),
            'can_add' => $folder && ($caps['canAddChildren'] ?? false) && $this->drive->canWrite() && (! $protected || $file['id'] === $root),
            'can_download' => ! str_starts_with($file['mimeType'], 'application/vnd.google-apps.') && ($caps['canDownload'] ?? false),
        ];
    }
}
