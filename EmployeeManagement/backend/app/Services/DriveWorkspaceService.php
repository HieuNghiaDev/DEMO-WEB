<?php

namespace App\Services;

use App\Models\DriveWorkspaceOperation;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class DriveWorkspaceService
{
    private array $protectionCache = [];
    public function __construct(private readonly DriveWorkspaceGateway $drive, private readonly DriveWorkspaceClientFolders $customers) {}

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

    public function mutate(User $actor, string $key, string $action, string $id, array $input, ?UploadedFile $upload): array
    {
        $root = $this->root($actor);
        abort_unless($this->drive->canWrite(), 503, '接続中のGoogle Driveには書き込み権限がありません。');
        $hash = hash('sha256', json_encode([$action, $id, $input, $upload ? hash_file('sha256', $upload->getRealPath()) : null], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
        return Cache::lock('drive-v2:operation:'.hash('sha256', $root.'|'.$key), 180)->block(5, function () use ($actor, $root, $key, $action, $id, $input, $upload, $hash) {
            $operation = DriveWorkspaceOperation::where('root_id', $root)->where('request_key', $key)->first();
            if ($operation) {
                abort_unless((int) $operation->user_id === (int) $actor->id && hash_equals($operation->input_hash, $hash), 409, 'この操作IDは別のリクエストで使用されています。');
                if ($operation->status === 'completed') return $operation->result;
                return $this->reconcile($operation, $root);
            }
            return Cache::lock('drive-v2:file:'.hash('sha256', $root.'|'.$id), 180)->block(5, function () use ($actor, $root, $key, $action, $id, $input, $upload, $hash) {
                [$file] = $this->scoped($id, $root, $action === 'restore');
                $creating = in_array($action, ['create_folder', 'create_client', 'upload'], true);
                if ($creating) {
                    abort_unless($file['mimeType'] === DriveWorkspaceGateway::FOLDER && ($file['capabilities']['canAddChildren'] ?? false), 403, 'このフォルダーに項目を作成する権限がありません。');
                    abort_if($this->protected($file), 403, 'このフォルダーは既存の案件処理で使用されています。元の案件画面で操作してください。');
                    if ($action === 'create_client') abort_unless($id === $root, 422, '顧客フォルダーはデモのルート直下に作成してください。');
                } else {
                    abort_if($id === $root || $this->protected($file), 403, 'この項目は既存の案件処理により保護されています。');
                    abort_unless((string) ($file['version'] ?? '') !== '' && (string) $file['version'] === (string) ($input['expected_version'] ?? ''), 409, 'Drive上でファイルが変更されました。保存する前に再読み込みしてください。');
                    $capability = $action === 'trash' ? 'canTrash' : ($action === 'rename' ? 'canRename' : 'canEdit');
                    abort_unless($file['capabilities'][$capability] ?? false, 403, 'Google Driveでこの操作が許可されていません。');
                    if ($action === 'trash' && $file['mimeType'] === DriveWorkspaceGateway::FOLDER) {
                        $children = $this->drive->children($id);
                        abort_if($children['files'] !== [] || ! empty($children['nextPageToken']), 409, 'このデモでは空のフォルダーのみゴミ箱へ移動できます。');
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
                    'status' => 'pending', 'before' => $this->snapshot($file),
                ];
                $operation = $action === 'create_client'
                    ? $this->customers->reserve($attributes, $root, $this->customers->details($input))
                    : DriveWorkspaceOperation::create($attributes);
                try {
                    if ($creating) {
                        $name = $action === 'create_client' ? $this->customers->folderName($operation->client_details, $operation->client_reference) : $input['name'];
                        $changed = $this->drive->create($id, $name, $operation->marker, $upload,
                            $action === 'create_client' ? $this->customers->driveMetadata($operation) : []);
                    } else {
                        $metadata = ['appProperties' => [...($file['appProperties'] ?? []), 'themis_v2_operation' => $operation->marker]];
                        if ($action === 'rename') $metadata['name'] = $input['name'];
                        if ($action === 'describe') $metadata['description'] = $input['description'];
                        if ($action === 'trash' || $action === 'restore') $metadata['trashed'] = $action === 'trash';
                        if ($action === 'replace') $metadata['mimeType'] = $file['mimeType'];
                        $changed = $this->drive->update($file, $metadata, $upload);
                    }
                    abort_unless(is_string($changed['id'] ?? null), 503, '保存結果を確認できません。');
                    [$confirmed] = $this->scoped($changed['id'], $root, $action === 'trash');
                    abort_unless(($confirmed['appProperties']['themis_v2_operation'] ?? null) === $operation->marker, 503, 'Drive上の操作結果を確認できません。');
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
        } else {
            [$file] = $this->scoped($operation->target_id, $root, true);
            abort_unless(($file['appProperties']['themis_v2_operation'] ?? null) === $operation->marker, 409, '前回の操作結果を確認できません。新しい操作を行う前にDriveで確認してください。');
        }
        return $this->complete($operation, $file, $root);
    }

    private function complete(DriveWorkspaceOperation $operation, array $file, string $root): array
    {
        $result = ['item' => $this->present($file, $root), 'operation_id' => $operation->id];
        $operation->update(['status' => 'completed', 'result' => $result]);
        return $result;
    }

    public function history(User $actor): array
    {
        return DriveWorkspaceOperation::where('root_id', $this->root($actor))->latest('id')->limit(50)
            ->get(['id', 'actor_name', 'action', 'status', 'before', 'result', 'created_at', 'updated_at'])->all();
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
            if (str_starts_with($key, 'themis_') && ! in_array($key, ['themis_v2_operation', 'themis_v2_case_prefix', 'themis_v2_reference'], true)) return true;
        }
        // Also protect old submissions/master artifacts that predate appProperties tagging.
        $this->warmProtection([$file['id']]);
        return $this->protectionCache[$file['id']];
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
        return array_intersect_key($file, array_flip(['id', 'name', 'mimeType', 'parents', 'version', 'modifiedTime', 'size', 'description', 'trashed']));
    }

    private function present(array $file, string $root): array
    {
        $folder = $file['mimeType'] === DriveWorkspaceGateway::FOLDER;
        $protected = $this->protected($file) || $file['id'] === $root;
        $caps = $file['capabilities'] ?? [];
        return [
            ...$this->snapshot($file), 'is_folder' => $folder, 'protected' => $protected,
            'case_category' => $this->customers->classification($file),
            'url' => $folder ? 'https://drive.google.com/drive/folders/'.$file['id'] : 'https://drive.google.com/file/d/'.$file['id'].'/view',
            'can_edit' => ! $protected && ($caps['canEdit'] ?? false) && $this->drive->canWrite(),
            'can_rename' => ! $protected && ($caps['canRename'] ?? false) && $this->drive->canWrite(),
            'can_trash' => ! $protected && ($caps['canTrash'] ?? false) && $this->drive->canWrite(),
            'can_add' => $folder && ($caps['canAddChildren'] ?? false) && $this->drive->canWrite() && (! $protected || $file['id'] === $root),
            'can_download' => ! str_starts_with($file['mimeType'], 'application/vnd.google-apps.') && ($caps['canDownload'] ?? false),
        ];
    }
}
