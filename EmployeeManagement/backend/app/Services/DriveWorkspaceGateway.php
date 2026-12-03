<?php

namespace App\Services;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Http\UploadedFile;
use GuzzleHttp\Psr7\AppendStream;
use GuzzleHttp\Psr7\Utils;

/** Narrow Drive protocol boundary. No caller can supply a URL or sharing/parent mutation. */
final class DriveWorkspaceGateway
{
    public const FOLDER = 'application/vnd.google-apps.folder';
    public const FIELDS = 'id,name,mimeType,parents,trashed,version,modifiedTime,createdTime,size,description,headRevisionId,md5Checksum,appProperties,capabilities(canEdit,canRename,canTrash,canAddChildren,canDownload)';
    private const BASE = 'https://www.googleapis.com/drive/v3/files';

    public function __construct(private readonly GoogleDriveService $drive) {}

    public function id(string $id): string
    {
        abort_unless(preg_match('/^[A-Za-z0-9_-]{1,160}$/D', $id), 422, 'Drive IDが無効です。');
        return $id;
    }

    public function metadata(string $id): array
    {
        $response = $this->request()->timeout(10)->get(self::BASE.'/'.$this->id($id), ['fields' => self::FIELDS, 'supportsAllDrives' => 'true']);
        $data = $this->data($response);
        abort_unless(($data['id'] ?? null) === $id && is_string($data['name'] ?? null) && is_string($data['mimeType'] ?? null), 503, 'Driveのデータを確認できません。');
        $data['_etag'] = $response->header('ETag');
        return $data;
    }

    public function children(string $parent, ?string $page = null, string $search = '', bool $trashed = false, ?string $marker = null): array
    {
        $q = "'".$this->id($parent)."' in parents and trashed = ".($trashed ? 'true' : 'false');
        if ($search !== '') $q .= " and name contains '".$this->literal($search)."'";
        if ($marker) $q .= " and appProperties has { key='themis_v2_operation' and value='".$this->literal($marker)."' }";
        $data = $this->data($this->request()->timeout(15)->get(self::BASE, [
            'q' => $q, 'fields' => 'nextPageToken,incompleteSearch,files('.self::FIELDS.')',
            'pageSize' => 100, 'pageToken' => $page, 'orderBy' => 'folder,name',
            'supportsAllDrives' => 'true', 'includeItemsFromAllDrives' => 'true',
        ]));
        abort_unless(is_array($data['files'] ?? null) && ! ($data['incompleteSearch'] ?? false), 503, 'Driveの一覧を完全に取得できませんでした。再度お試しください。');
        foreach ($data['files'] as $item) {
            abort_unless(in_array($parent, $item['parents'] ?? [], true), 503, 'ファイルの保存先フォルダーを確認できません。');
        }
        return $data;
    }

    public function create(string $parent, string $name, string $marker, ?UploadedFile $file, array $customerMetadata = []): array
    {
        $meta = ['name' => $name, 'parents' => [$parent], 'appProperties' => ['themis_v2_operation' => $marker]];
        if ($customerMetadata) {
            $meta['description'] = $customerMetadata['description'] ?? '';
            $meta['appProperties'] = [...$meta['appProperties'], ...($customerMetadata['appProperties'] ?? [])];
        }
        if (! $file) {
            $meta['mimeType'] = self::FOLDER;
            return $this->data($this->request(true)->post(self::BASE.'?supportsAllDrives=true&fields='.urlencode(self::FIELDS), $meta));
        }
        return $this->upload(null, $meta, $file);
    }

    public function upsertTextFile(string $parent, string $name, string $content, array $appProperties, ?array $existing = null): array
    {
        $id = $existing['id'] ?? null;
        $headers = ! empty($existing['_etag']) ? ['If-Match' => $existing['_etag']] : [];
        $metadata = [
            'name' => $name,
            'mimeType' => 'text/plain',
            'appProperties' => $appProperties,
        ];
        if (! $id) {
            $metadata['parents'] = [$parent];
        }

        $url = 'https://www.googleapis.com/upload/drive/v3/files'.($id ? '/'.$this->id($id) : '')
            .'?uploadType=multipart&supportsAllDrives=true&fields='.urlencode(self::FIELDS);
        $boundary = 'themis_v2_'.bin2hex(random_bytes(16));
        $body = '--'.$boundary."\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"
            .json_encode($metadata, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)
            ."\r\n--".$boundary."\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n"
            .$content
            ."\r\n--".$boundary."--\r\n";

        $request = $this->request(true)->withHeaders($headers)->withBody($body, 'multipart/related; boundary='.$boundary);

        return $this->data($id ? $request->patch($url) : $request->post($url));
    }

    /** Customer picker needs names and IDs only, not capabilities, revisions or document metadata. */
    public function customerFolders(string $parent, ?string $page = null, string $search = ''): array
    {
        $q = "'".$this->id($parent)."' in parents and trashed = false and mimeType = '".self::FOLDER."'";
        if ($search !== '') $q .= " and name contains '".$this->literal($search)."'";
        $data = $this->data($this->request()->timeout(15)->get(self::BASE, [
            'q' => $q, 'fields' => 'nextPageToken,incompleteSearch,files(id,name,mimeType,parents,trashed)',
            'pageSize' => 100, 'pageToken' => $page, 'orderBy' => 'name',
            'supportsAllDrives' => 'true', 'includeItemsFromAllDrives' => 'true',
        ]));
        abort_unless(is_array($data['files'] ?? null) && ! ($data['incompleteSearch'] ?? false), 503, 'Driveの顧客一覧を取得できませんでした。');
        $clients = [];
        foreach ($data['files'] as $file) {
            abort_unless(($file['parents'] ?? []) === [$parent], 503, '顧客フォルダーの保存先を確認できません。');
            if (($file['mimeType'] ?? '') !== self::FOLDER || ($file['trashed'] ?? false)) continue;
            $clients[] = ['id' => $this->id($file['id'] ?? ''), 'name' => $file['name'], 'name_kana' => null];
        }
        return ['clients' => $clients, 'next_page_token' => $data['nextPageToken'] ?? null];
    }

    public function update(array $file, array $metadata, ?UploadedFile $upload = null): array
    {
        $headers = ! empty($file['_etag']) ? ['If-Match' => $file['_etag']] : [];
        if ($upload) {
            // Preserve the previous binary revision BEFORE replacing the head. Drive may otherwise purge it.
            $revision = $file['headRevisionId'] ?? null;
            abort_unless(is_string($revision) && preg_match('/^[A-Za-z0-9_-]+$/D', $revision), 409, '保存すべき元の版を確認できません。先にDriveで確認してください。');
            $this->data($this->request(true)->patch(self::BASE.'/'.$file['id'].'/revisions/'.$revision.'?supportsAllDrives=true', ['keepForever' => true]));
            $fresh = $this->metadata($file['id']);
            foreach (['name', 'description', 'headRevisionId', 'md5Checksum', 'modifiedTime'] as $field) {
                abort_unless(($fresh[$field] ?? null) === ($file[$field] ?? null), 409, 'Drive上でファイルが変更されました。保存する前に再読み込みしてください。');
            }
            return $this->upload($file['id'], $metadata, $upload, ! empty($fresh['_etag']) ? ['If-Match' => $fresh['_etag']] : []);
        }
        return $this->data($this->request(true)->withHeaders($headers)->patch(self::BASE.'/'.$file['id'].'?supportsAllDrives=true&fields='.urlencode(self::FIELDS), $metadata));
    }

    public function download(string $id): Response
    {
        $response = $this->request()->withOptions(['stream' => true])->get(self::BASE.'/'.$this->id($id), ['alt' => 'media', 'supportsAllDrives' => 'true']);
        if (! $response->successful()) $this->data($response);
        return $response;
    }

    public function canWrite(): bool { return $this->drive->workspaceCanWrite(); }

    private function request(bool $write = false): PendingRequest { return $this->drive->workspaceRequest($write); }

    private function upload(?string $id, array $metadata, UploadedFile $file, array $headers = []): array
    {
        $stream = fopen($file->getRealPath(), 'rb');
        abort_unless($stream, 422, 'アップロードするファイルを読み込めません。');
        try {
            $url = 'https://www.googleapis.com/upload/drive/v3/files'.($id ? '/'.$this->id($id) : '')
                .'?uploadType=multipart&supportsAllDrives=true&fields='.urlencode(self::FIELDS).($id ? '&keepRevisionForever=true' : '');
            $boundary = 'themis_v2_'.bin2hex(random_bytes(16));
            $mime = match (strtolower($file->getClientOriginalExtension())) {
                'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'csv' => 'text/csv', 'json' => 'application/json', 'txt' => 'text/plain',
                default => $file->getMimeType() ?: 'application/octet-stream',
            };
            $metadata['mimeType'] ??= $mime;
            $body = new AppendStream([
                Utils::streamFor('--'.$boundary."\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".json_encode($metadata, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)
                    ."\r\n--".$boundary."\r\nContent-Type: ".$mime."\r\n\r\n"),
                Utils::streamFor($stream), Utils::streamFor("\r\n--".$boundary."--\r\n"),
            ]);
            $request = $this->request(true)->withHeaders($headers)->withBody($body, 'multipart/related; boundary='.$boundary);
            return $this->data($id ? $request->patch($url) : $request->post($url));
        } finally { fclose($stream); }
    }

    private function data(Response $response): array
    {
        abort_if($response->status() === 404, 404, 'ファイルが存在しないか、接続中のGoogleアカウントにアクセス権がありません。');
        abort_if(in_array($response->status(), [409, 412], true), 409, 'Drive上でファイルが変更されました。保存する前に再読み込みしてください。');
        abort_if(in_array($response->status(), [401, 403], true), 503, '接続中のGoogleアカウントには、この操作に必要な権限がありません。');
        abort_unless($response->successful() && is_array($response->json()), 503, 'Google Driveで操作結果を確認できません。再試行する前に結果を確認してください。');
        return $response->json();
    }

    private function literal(string $value): string { return str_replace(["\\", "'"], ["\\\\", "\\'"], $value); }
}
