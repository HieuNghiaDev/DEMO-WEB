<?php

namespace Tests\Feature;

use App\Models\DriveWorkspaceOperation;
use App\Models\User;
use App\Services\Administration\Totp;
use App\Services\DriveWorkspaceGateway;
use App\Services\GoogleDriveService;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Mockery;
use Tests\Support\B21\B21TestCase;

class DriveWorkspaceApiTest extends B21TestCase
{
    private array $files = [];
    private array $bytes = [];
    private array $revisions = [];
    private array $writes = [];
    private bool $loseCreateResponse = false;
    private bool $losePatchResponse = false;
    private bool $conflictPatch = false;
    private int $created = 0;
    private array $nextRootPage = [];
    private array $folderPages = [];
    private bool $autoTrashMfa = true;
    private ?string $trashSecret = null;
    private ?User $trashActor = null;
    private ?string $trashToken = null;

    protected function setUp(): void
    {
        parent::setUp();
        config(['services.drive_workspace_v2.enabled' => true, 'services.drive_workspace_v2.root_folder_id' => 'demo_root']);
        $this->actingAs($this->fixtureUser('drive-workspace', ['case.view'], 'staff'));
        $drive = Mockery::mock(GoogleDriveService::class);
        $drive->shouldReceive('workspaceRequest')->andReturnUsing(fn () => Http::acceptJson()->withToken('synthetic-only'));
        $drive->shouldReceive('workspaceCanWrite')->andReturnTrue();
        $this->app->instance(GoogleDriveService::class, $drive);
        $this->files = [
            'demo_root' => $this->file('demo_root', 'NGHIA demo', null, true),
            'client' => $this->file('client', 'ちゃー チャン チ− クオン・R45', 'demo_root', true),
            'nested' => $this->file('nested', '09_勤務状況の記録', 'client', true),
            'original' => $this->file('original', 'R-45_09-1_原本.pdf', 'nested'),
            'translation' => $this->file('translation', 'R-45_09-3_日本語訳.pdf', 'nested'),
            'text' => [...$this->file('text', 'notes.txt', 'client'), 'mimeType' => 'text/plain'],
            'empty' => $this->file('empty', 'Empty', 'client', true),
            'outside' => $this->file('outside', 'Outside customer', 'foreign_root'),
            'foreign_root' => $this->file('foreign_root', 'Outside', null, true),
            'protected' => [...$this->file('protected', 'Approved.pdf', 'client'), 'appProperties' => ['themis_task_submission' => 'immutable']],
        ];
        $this->bytes = ['original' => '%PDF synthetic original', 'translation' => '%PDF synthetic translation', 'text' => 'Nội dung cũ'];
        Http::fake(fn (Request $request) => $this->provider($request));
    }

    private function file(string $id, string $name, ?string $parent, bool $folder = false): array
    {
        return ['id' => $id, 'name' => $name, 'mimeType' => $folder ? DriveWorkspaceGateway::FOLDER : 'application/pdf',
            'parents' => $parent ? [$parent] : [], 'trashed' => false, 'version' => '1', 'description' => '',
            'modifiedTime' => '2026-11-30T01:00:00Z', 'createdTime' => '2026-01-01T00:00:00Z',
            'size' => $folder ? null : '100', 'headRevisionId' => 'revision_1', 'md5Checksum' => 'synthetic-checksum',
            'appProperties' => [], 'capabilities' => ['canEdit' => true, 'canRename' => true, 'canTrash' => true, 'canAddChildren' => $folder, 'canDownload' => ! $folder]];
    }

    private function op(string $action, string $target, array $fields = [], ?string $key = null)
    {
        if ($action === 'trash' && $this->autoTrashMfa) {
            if ($this->trashSecret === null) $this->enableTrashMfa();
            $this->travel(31)->seconds();
            $fields['otp'] ??= app(Totp::class)->code($this->trashSecret, now()->timestamp);
        }
        $input = ['action' => $action, 'target_id' => $target, 'request_key' => $key ?? (string) Str::uuid(), ...$fields];
        if (! in_array($action, ['create_folder', 'create_client', 'upload'], true) && ! array_key_exists('expected_version', $input)) {
            $input['expected_version'] = $this->files[$target]['version'] ?? '1';
        }
        return $this->post('/api/drive-workspace-v2/operations', $input, ['Accept' => 'application/json']);
    }

    private function enableTrashMfa(): void
    {
        $user = auth()->user();
        $this->trashActor = $user->fresh();
        $this->app['auth']->forgetGuards(); $this->flushHeaders();
        $login = ['email' => $user->email, 'password' => self::SYNTHETIC_PASSWORD];
        $token = $this->postJson('/api/login', $login)->assertOk()->json('token');
        $this->app['auth']->forgetGuards();
        $challenge = $this->withToken($token)->postJson('/api/mfa/enrollment/opt-in', ['password' => self::SYNTHETIC_PASSWORD])
            ->assertOk()->json('challenge');
        $this->flushHeaders(); $this->app['auth']->forgetGuards();
        $this->trashSecret = $this->postJson('/api/mfa/enrollment/start', compact('challenge'))->assertOk()->json('secret');
        $this->postJson('/api/mfa/enrollment/confirm', ['challenge' => $challenge,
            'otp' => app(Totp::class)->code($this->trashSecret, now()->timestamp)])->assertOk();
        $challenge = $this->postJson('/api/login', $login)->assertStatus(202)->json('challenge');
        $this->travel(31)->seconds();
        $this->trashToken = $this->postJson('/api/mfa/login', ['challenge' => $challenge,
            'otp' => app(Totp::class)->code($this->trashSecret, now()->timestamp)])->assertOk()->json('token');
        $this->app['auth']->forgetGuards(); $this->withToken($this->trashToken);
    }

    private function provider(Request $request)
    {
        $path = parse_url($request->url(), PHP_URL_PATH);
        parse_str(parse_url($request->url(), PHP_URL_QUERY) ?? '', $query);
        $method = $request->method();
        if ($method === 'GET' && $path === '/drive/v3/files') {
            preg_match("/^'([^']+)' in parents/", $query['q'], $match);
            $parent = $match[1] ?? '';
            if (isset($this->folderPages[$parent])) return Http::response($this->folderPages[$parent][$query['pageToken'] ?? '']);
            preg_match("/value='([^']+)'/", $query['q'], $marker);
            $trash = str_contains($query['q'], 'trashed = true');
            $files = array_values(array_filter($this->files, fn ($file) => in_array($parent, $file['parents'], true)
                && $file['trashed'] === $trash && (! isset($marker[1]) || ($file['appProperties']['themis_v2_operation'] ?? '') === $marker[1])));
            if (($query['pageToken'] ?? '') === 'next-page') return Http::response(['files' => $trash ? [] : $this->nextRootPage]);
            return Http::response(['files' => $files, ...($parent === 'demo_root' && ! isset($marker[1]) ? ['nextPageToken' => 'next-page'] : [])]);
        }
        preg_match('~/files/([^/]+)(?:/revisions/([^/]+))?$~', $path, $match);
        $id = $match[1] ?? null;
        if ($method === 'GET' && isset($this->files[$id])) {
            return ($query['alt'] ?? '') === 'media' ? Http::response($this->bytes[$id] ?? '', 200, ['Content-Type' => 'application/octet-stream'])
                : Http::response($this->files[$id], 200, ['ETag' => '"v'.$this->files[$id]['version'].'"']);
        }
        if ($method === 'GET') return Http::response([], 404);
        $upload = str_contains($path, '/upload/');
        $data = $request->data();
        $content = null;
        if ($upload) {
            $type = $request->header('Content-Type')[0] ?? '';
            $this->assertStringContainsString('multipart/related; boundary=', $type);
            $boundary = substr($type, strpos($type, 'boundary=') + 9);
            $parts = explode('--'.$boundary, $request->body());
            $data = json_decode(explode("\r\n\r\n", $parts[1], 2)[1], true);
            $content = substr(explode("\r\n\r\n", $parts[2], 2)[1], 0, -2);
        }
        $this->writes[] = [$method, $id, $data, $content];
        if ($method === 'POST') {
            $id = 'created_'.++$this->created;
            $this->files[$id] = [...$this->file($id, $data['name'], $data['parents'][0], ! $upload), ...$data];
            if ($upload) $this->bytes[$id] = $content;
            if ($this->loseCreateResponse) { $this->loseCreateResponse = false; throw new ConnectionException('Synthetic lost response'); }
            return Http::response($this->files[$id], 200);
        }
        if ($method === 'PATCH' && isset($match[2])) {
            $this->revisions[$id][$match[2]] = $data['keepForever'] ?? false;
            return Http::response(['id' => $match[2], 'keepForever' => true]);
        }
        if ($method === 'PATCH' && isset($this->files[$id])) {
            if ($this->conflictPatch) { $this->conflictPatch = false; return Http::response([], 412); }
            $this->assertSame('"v'.$this->files[$id]['version'].'"', $request->header('If-Match')[0] ?? null);
            $this->files[$id] = [...$this->files[$id], ...$data, 'version' => (string) ((int) $this->files[$id]['version'] + 1)];
            if ($upload) $this->bytes[$id] = $content;
            if ($this->losePatchResponse) { $this->losePatchResponse = false; throw new ConnectionException('Synthetic lost patch response'); }
            return Http::response($this->files[$id]);
        }
        throw new \RuntimeException('Unexpected synthetic Drive request');
    }

    public function test_reads_original_tree_without_importing_or_mutating_files(): void
    {
        $this->getJson('/api/drive-workspace-v2')->assertOk()->assertJsonPath('items.0.name', 'ちゃー チャン チ− クオン・R45')
            ->assertJsonPath('next_page_token', 'next-page')->assertJsonMissingPath('items.0.appProperties')->assertJsonMissingPath('items.0._etag');
        $page = $this->getJson('/api/drive-workspace-v2?folder_id=nested')->assertOk();
        $this->assertSame(['R-45_09-1_原本.pdf', 'R-45_09-3_日本語訳.pdf'], array_column($page->json('items'), 'name'));
        $this->assertSame(['demo_root', 'client', 'nested'], array_column($page->json('breadcrumbs'), 'id'));
        $this->getJson('/api/drive-workspace-v2?page_token=next-page')->assertOk()->assertJsonCount(0, 'items');
        $this->assertSame([], $this->writes);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
    }

    public function test_customer_details_read_live_description_and_never_invent_missing_legacy_fields(): void
    {
        $this->files['client']['name'] = 'チャン チー クオン（大阪・労災）・R45';
        $this->getJson('/api/drive-workspace-v2/items/client')->assertOk()
            ->assertJsonPath('item.customer_info.client_name', '')
            ->assertJsonPath('item.customer_info.client_address', '')
            ->assertJsonPath('item.customer_info.client_name_kana', 'チャン チー クオン')
            ->assertJsonPath('item.customer_info.client_region', '大阪')
            ->assertJsonPath('item.createdTime', '2026-01-01T00:00:00Z')
            ->assertJsonPath('item.can_update_client', true);
        $this->files['client']['description'] = "氏名：Live name\n住所：東京都新宿区\nメモ：原本を保持";
        $this->getJson('/api/drive-workspace-v2/items/client')->assertOk()
            ->assertJsonPath('item.customer_info.client_name', 'Live name')
            ->assertJsonPath('item.customer_info.client_address', '東京都新宿区')
            ->assertJsonPath('item.customer_info.memo', 'メモ：原本を保持');
        $this->assertSame([], $this->writes);
    }

    public function test_customer_edit_updates_name_and_details_in_one_write_preserving_identity_memo_and_history(): void
    {
        $this->files['client']['description'] = "氏名：Old\nフリガナ：チャン\n地域：大阪\n住所：大阪府大阪市\n案件種別：労災\n顧客コード：R45\n大切なメモ\n第二行";
        $fields = [...$this->customer(), 'client_address' => '京都府京都市（架空）', 'client_region' => '', 'expected_version' => '1'];
        $key = (string) Str::uuid();
        $this->op('update_client', 'client', $fields, $key)->assertOk()
            ->assertJsonPath('item.name', 'チャン チー クオン（京都・労災）・R45')
            ->assertJsonPath('item.case_category.reference', 'R45')
            ->assertJsonPath('item.customer_info.client_address', '京都府京都市（架空）')
            ->assertJsonPath('item.customer_info.memo', "大切なメモ\n第二行");
        // Folder description now holds pure case memo only; basic info is stored in appProperties + 顧客基本情報.txt.
        $this->assertSame("大切なメモ\n第二行", $this->files['client']['description']);
        $this->assertSame('顧客基本情報.txt', $this->files['created_1']['name']);
        $this->assertSame(['client'], $this->files['created_1']['parents']);
        $this->assertStringContainsString('住所：京都府京都市（架空）', $this->bytes['created_1']);
        $this->assertSame(['demo_root'], $this->files['client']['parents']);
        $this->assertSame('nested', $this->files['original']['parents'][0]);
        $this->assertCount(2, $this->writes);
        $this->op('update_client', 'client', $fields, $key)->assertOk();
        $this->assertCount(2, $this->writes);
        $this->getJson('/api/drive-workspace-v2/history?item_id=client&action=update_client')->assertOk()
            ->assertJsonPath('operations.0.action', 'update_client')
            ->assertJsonPath('operations.0.before.description', "氏名：Old\nフリガナ：チャン\n地域：大阪\n住所：大阪府大阪市\n案件種別：労災\n顧客コード：R45\n大切なメモ\n第二行");
        $this->assertDatabaseCount('drive_workspace_reference_counters', 0);
    }

    public function test_customer_edit_can_change_case_type_with_safe_renumbering_and_info_file_sync(): void
    {
        $this->files['client']['description'] = '初回面談完了。労災ではなく交通事故として進行中。';
        $fields = [...$this->customer('KT'), 'client_name' => 'TRAN CHI CUONG', 'client_address' => '大阪府大阪市北区1-2-3', 'expected_version' => '1'];
        $key = (string) Str::uuid();
        $this->op('update_client', 'client', $fields, $key)->assertOk()
            ->assertJsonPath('item.name', 'チャン チー クオン（大阪・交通事故）・KT1')
            ->assertJsonPath('item.case_category.prefix', 'KT')
            ->assertJsonPath('item.case_category.reference', 'KT1')
            ->assertJsonPath('item.customer_info.client_name', 'TRAN CHI CUONG')
            ->assertJsonPath('item.customer_info.memo', '初回面談完了。労災ではなく交通事故として進行中。');
        $this->assertSame('初回面談完了。労災ではなく交通事故として進行中。', $this->files['client']['description']);
        $this->assertStringContainsString('顧客コード：KT1', $this->bytes['created_1']);
        $this->assertStringContainsString('案件種別：交通事故', $this->bytes['created_1']);
        $this->assertSame('nested', $this->files['original']['parents'][0]);
        $this->assertDatabaseHas('drive_workspace_reference_counters', ['root_id' => 'demo_root', 'prefix' => 'KT', 'last_number' => 1]);
        // Retrying with the same request_key is idempotent and never allocates KT2.
        $this->op('update_client', 'client', $fields, $key)->assertOk()->assertJsonPath('item.case_category.reference', 'KT1');
        $this->assertDatabaseHas('drive_workspace_reference_counters', ['root_id' => 'demo_root', 'prefix' => 'KT', 'last_number' => 1]);
    }

    public function test_repeated_edits_of_app_created_customer_keep_single_number_reservation_and_one_info_file(): void
    {
        $this->op('create_client', 'demo_root', $this->customer('KT'))->assertOk();
        foreach (['First correction', 'Second correction'] as $name) {
            $this->op('update_client', 'created_1', [...$this->customer('KT'), 'client_name' => $name])->assertOk()
                ->assertJsonPath('item.case_category.reference', 'KT1')
                ->assertJsonPath('item.customer_info.client_name', $name);
        }
        $this->assertSame(1, DriveWorkspaceOperation::whereNotNull('client_reference')->count());
        $this->assertSame(2, $this->created); // One customer folder and its one managed info file.
        $this->assertStringContainsString('氏名：Second correction', $this->bytes['created_2']);
        $this->assertDatabaseHas('drive_workspace_reference_counters', ['prefix' => 'KT', 'last_number' => 1]);
    }

    public function test_same_category_edit_reconciles_lost_folder_response_and_finishes_info_file(): void
    {
        $this->losePatchResponse = true;
        $key = (string) Str::uuid();
        $fields = [...$this->customer(), 'client_name_kana' => 'ちゃ− ちゃん ち‐ くおん', 'expected_version' => '1'];
        $this->op('update_client', 'client', $fields, $key)->assertStatus(503);
        $operation = DriveWorkspaceOperation::sole();
        $this->assertSame('unknown', $operation->status);
        $this->assertNull($operation->client_reference);
        $this->assertSame('R45', $operation->client_details['client_reference']);
        $this->assertSame('チャー チャン チー クオン', $operation->client_details['client_name_kana']);
        $this->assertSame(0, $this->created);
        $this->op('update_client', 'client', $fields, $key)->assertOk()
            ->assertJsonPath('item.name', 'チャー チャン チー クオン（大阪・労災）・R45');
        $this->assertSame(1, $this->created);
        $this->assertStringContainsString('氏名：QA TRAN CHI CUONG', $this->bytes['created_1']);
        $this->assertStringContainsString('顧客コード：R45', $this->bytes['created_1']);
        $this->assertSame('completed', $operation->fresh()->status);
        $this->op('update_client', 'client', $fields, $key)->assertOk();
        $this->assertCount(2, $this->writes); // One folder PATCH, one info-file POST.
    }

    public function test_changed_category_edit_reconciles_lost_info_response_without_duplicate_file_or_number(): void
    {
        $this->loseCreateResponse = true; // The folder PATCH succeeds; only the info-file POST response is lost.
        $key = (string) Str::uuid();
        $fields = [...$this->customer('KT'), 'expected_version' => '1'];
        $this->op('update_client', 'client', $fields, $key)->assertStatus(503);
        $this->assertSame(1, $this->created);
        $this->op('update_client', 'client', $fields, $key)->assertOk()->assertJsonPath('item.case_category.reference', 'KT1');
        $this->assertSame(1, $this->created);
        $this->assertStringContainsString('案件種別：交通事故', $this->bytes['created_1']);
        $this->assertDatabaseHas('drive_workspace_reference_counters', ['prefix' => 'KT', 'last_number' => 1]);
        $this->assertSame(['PATCH', 'POST', 'PATCH'], array_column($this->writes, 0));
        $this->assertSame(['client'], $this->files['created_1']['parents']);
    }

    public function test_info_file_search_follows_pages_and_does_not_duplicate_renamed_managed_file(): void
    {
        $this->files['info'] = [...$this->file('info', '基本情報を保存したファイル.txt', 'client'),
            'mimeType' => 'text/plain', 'appProperties' => ['themis_v2_client_info' => '1']];
        $this->folderPages['client'] = [
            '' => ['files' => [$this->files['nested']], 'nextPageToken' => 'info-page'],
            'info-page' => ['files' => [$this->files['info']]],
        ];
        $this->op('update_client', 'client', $this->customer())->assertOk();
        $this->assertSame(0, $this->created);
        $this->assertSame('顧客基本情報.txt', $this->files['info']['name']);
        $this->assertStringContainsString('顧客コード：R45', $this->bytes['info']);
    }

    public function test_unmanaged_same_name_info_file_is_preserved_and_never_reported_as_completed(): void
    {
        $this->files['info'] = [...$this->file('info', '顧客基本情報.txt', 'client'), 'mimeType' => 'text/plain'];
        $this->bytes['info'] = 'User-owned original content';
        $key = (string) Str::uuid();
        $fields = [...$this->customer(), 'expected_version' => '1'];
        $this->op('update_client', 'client', $fields, $key)->assertConflict();
        $this->op('update_client', 'client', $fields, $key)->assertConflict();
        $this->assertSame('User-owned original content', $this->bytes['info']);
        $this->assertCount(1, $this->writes); // No duplicate folder PATCH or binary overwrite.
        $this->assertSame('unknown', DriveWorkspaceOperation::sole()->status);
    }

    public function test_legacy_incomplete_customer_edit_cannot_report_success_without_info_file_intent(): void
    {
        $this->losePatchResponse = true;
        $key = (string) Str::uuid();
        $fields = [...$this->customer(), 'expected_version' => '1'];
        $this->op('update_client', 'client', $fields, $key)->assertStatus(503);
        DriveWorkspaceOperation::sole()->update(['client_details' => null, 'client_reference' => null]);
        $this->op('update_client', 'client', $fields, $key)->assertConflict();
        $this->assertSame('unknown', DriveWorkspaceOperation::sole()->status);
        $this->assertSame(0, $this->created);
    }

    public function test_customer_edit_rejects_invalid_category_stale_version_scope_and_missing_capabilities(): void
    {
        $this->op('update_client', 'client', [...$this->customer(), 'case_prefix' => 'XX'])->assertUnprocessable();
        $this->op('update_client', 'client', [...$this->customer(), 'client_reference' => 'R999'])->assertUnprocessable();
        $this->op('update_client', 'client', [...$this->customer(), 'expected_version' => '0'])->assertConflict();
        foreach (['nested', 'empty', 'original'] as $id) $this->op('update_client', $id, $this->customer())->assertUnprocessable();
        $this->op('update_client', 'demo_root', $this->customer())->assertForbidden();
        $this->op('update_client', 'outside', $this->customer())->assertNotFound();
        $this->files['client']['capabilities']['canRename'] = false;
        $this->op('update_client', 'client', $this->customer())->assertForbidden();
        $this->files['client']['capabilities']['canRename'] = true;
        $this->files['client']['capabilities']['canEdit'] = false;
        $this->op('update_client', 'client', $this->customer())->assertForbidden();
        $this->actingAs($this->fixtureUser('no-drive', [], 'staff'));
        $this->op('update_client', 'client', $this->customer())->assertForbidden();
        $this->assertSame([], $this->writes);
    }

    public function test_quick_history_customer_picker_reads_only_live_root_folders_and_preserves_cursor(): void
    {
        $this->files['loose'] = $this->file('loose', 'Loose.pdf', 'demo_root');
        $this->files['trashed_client'] = [...$this->file('trashed_client', 'Deleted customer', 'demo_root', true), 'trashed' => true];
        $this->getJson('/api/quick-history/drive-clients')->assertOk()->assertJsonCount(1, 'clients')
            ->assertJsonPath('clients.0.id', 'client');
        $this->nextRootPage = [$this->file('later_customer', 'R-100 Later', 'demo_root', true)];
        $this->getJson('/api/quick-history/drive-clients')->assertOk()->assertJsonPath('next_page_token', 'next-page');
        $this->getJson('/api/quick-history/drive-clients?page_token=next-page')->assertOk()->assertJsonPath('clients.0.id', 'later_customer');
        $this->assertCount(0, $this->writes);
    }

    public function test_quick_history_links_by_drive_id_uses_trusted_name_and_retries_without_drive_writes(): void
    {
        $payload = ['request_key' => (string) Str::uuid(), 'drive_folder_id' => 'client', 'client_name' => 'Forged name',
            'occurred_at' => '2026-12-01T10:30:00+09:00', 'content' => 'QA Drive progress'];
        $this->postJson('/api/quick-history', $payload)->assertCreated()->assertJsonPath('entry.drive_folder_id', 'client')
            ->assertJsonPath('entry.client_name', $this->files['client']['name'])
            ->assertJsonPath('entry.author_id', auth()->id())->assertJsonPath('entry.client_id', null);
        unset($this->files['client']); // A saved retry does not depend on a live provider response.
        $this->postJson('/api/quick-history', $payload)->assertOk();
        $this->postJson('/api/quick-history', [...$payload, 'content' => 'Different'])->assertUnprocessable();
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(1, 'entries')->assertJsonPath('entries.0.drive_folder_id', 'client');
        $this->assertDatabaseCount('quick_history_entries', 1);
        $this->assertDatabaseCount('clients', 0);
        $this->assertCount(0, $this->writes);
    }

    public function test_customer_catalog_cache_avoids_metadata_and_repeat_drive_calls_but_never_bypasses_access(): void
    {
        $this->getJson('/api/quick-history/drive-clients')->assertOk();
        Http::assertSentCount(1);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/drive/v3/files?')
            && str_contains($request->data()['q'] ?? '', "mimeType = 'application/vnd.google-apps.folder'")
            && ! str_contains($request->data()['fields'] ?? '', 'capabilities'));
        $this->getJson('/api/quick-history/drive-clients')->assertOk();
        Http::assertSentCount(1);
        $this->getJson('/api/quick-history/drive-clients?refresh=1')->assertOk();
        Http::assertSentCount(2);
        $this->travel(61)->seconds();
        $this->getJson('/api/quick-history/drive-clients')->assertOk();
        Http::assertSentCount(3);
        $this->actingAs($this->fixtureUser('catalog-denied', []));
        $this->getJson('/api/quick-history/drive-clients')->assertForbidden();
        Http::assertSentCount(3);
    }

    public function test_root_folder_changes_invalidate_cached_customer_choices_and_save_revalidates_live_folder(): void
    {
        $this->getJson('/api/quick-history/drive-clients')->assertOk()->assertJsonPath('clients.0.name', $this->files['client']['name']);
        $this->op('rename', 'client', ['name' => 'チャン チー クオン（大阪・労災）・R45'])->assertOk();
        $this->getJson('/api/quick-history/drive-clients')->assertOk()->assertJsonPath('clients.0.name', 'チャン チー クオン（大阪・労災）・R45');
        $this->files['client']['trashed'] = true; // Cached choices never authorize a save.
        $this->postJson('/api/quick-history', ['request_key' => (string) Str::uuid(), 'drive_folder_id' => 'client',
            'content' => 'QA', 'occurred_at' => '2026-12-01T10:00:00+09:00'])->assertUnprocessable();
        $this->assertDatabaseCount('quick_history_entries', 0);
    }

    public function test_quick_history_rejects_outside_nested_file_trashed_or_forged_customer_links(): void
    {
        $base = ['request_key' => (string) Str::uuid(), 'occurred_at' => '2026-12-01T10:30:00+09:00', 'content' => 'QA'];
        foreach (['nested', 'original', 'demo_root'] as $id) {
            $this->postJson('/api/quick-history', [...$base, 'drive_folder_id' => $id])->assertUnprocessable();
        }
        $this->postJson('/api/quick-history', [...$base, 'drive_folder_id' => 'outside'])->assertNotFound();
        $this->postJson('/api/quick-history', [...$base, 'drive_folder_id' => 'client', 'drive_root_id' => 'foreign_root'])->assertUnprocessable();
        $this->postJson('/api/quick-history', [...$base, 'drive_folder_id' => 'client', 'client_id' => 999])->assertUnprocessable();
        $this->files['client']['trashed'] = true;
        $this->postJson('/api/quick-history', [...$base, 'drive_folder_id' => 'client'])->assertUnprocessable();
        $this->assertDatabaseCount('quick_history_entries', 0);
        $this->assertCount(0, $this->writes);
    }

    public function test_drive_quick_history_never_becomes_public_when_permissions_or_root_change(): void
    {
        $actor = auth()->user();
        $payload = ['request_key' => (string) Str::uuid(), 'drive_folder_id' => 'client',
            'occurred_at' => '2026-12-01T10:30:00+09:00', 'content' => 'QA private Drive-linked note'];
        $this->postJson('/api/quick-history', $payload)->assertCreated();
        config(['services.drive_workspace_v2.root_folder_id' => 'other_root']);
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(0, 'entries')->assertJsonCount(0, 'authors');
        config(['services.drive_workspace_v2.root_folder_id' => 'demo_root', 'services.drive_workspace_v2.enabled' => false]);
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(0, 'entries');
        config(['services.drive_workspace_v2.enabled' => true]);
        $this->actingAs($this->fixtureUser('quick-history-no-case', []));
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(0, 'entries')->assertJsonCount(0, 'authors');
        $this->getJson('/api/quick-history/drive-clients')->assertForbidden();
        $this->postJson('/api/quick-history', [...$payload, 'request_key' => (string) Str::uuid()])->assertForbidden();
        $this->actingAs($actor);
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(1, 'entries');
    }

    public function test_guest_unprivileged_and_inactive_users_are_denied_before_drive(): void
    {
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/drive-workspace-v2')->assertUnauthorized();
        $this->actingAs($this->fixtureUser('no-drive-permission', []));
        $this->getJson('/api/drive-workspace-v2')->assertForbidden();
        $user = $this->fixtureUser('inactive-drive', ['case.view']);
        $user->employee->update(['status' => 'inactive']);
        $this->actingAs($user);
        $this->getJson('/api/drive-workspace-v2')->assertUnauthorized();
        Http::assertNothingSent();
    }

    private function customer(string $prefix = 'R'): array
    {
        return ['client_name' => 'QA TRAN CHI CUONG', 'client_name_kana' => 'ちゃん ちー くおん', 'client_address' => '大阪府大阪市（架空）', 'case_prefix' => $prefix];
    }

    public function test_staff_creates_numbered_customer_once_and_preserves_existing_drive_folder(): void
    {
        $key = (string) Str::uuid();
        $payload = [...$this->customer(), 'description' => '初回面談完了。診断書の原本を回収中。'];
        $result = $this->op('create_client', 'demo_root', $payload, $key)->assertOk()
            ->assertJsonPath('item.case_category.prefix', 'R')->assertJsonPath('item.case_category.reference', 'R46')
            ->assertJsonPath('item.customer_info.client_address', '大阪府大阪市（架空）')
            ->assertJsonPath('item.customer_info.memo', '初回面談完了。診断書の原本を回収中。');
        $this->assertSame('チャン チー クオン（大阪・労災）・R46', $result->json('item.name'));
        $this->assertSame('初回面談完了。診断書の原本を回収中。', $this->files['created_1']['description']);
        $this->assertSame('顧客基本情報.txt', $this->files['created_2']['name']);
        $this->assertSame(['created_1'], $this->files['created_2']['parents']);
        $this->assertStringContainsString('住所：大阪府大阪市（架空）', $this->bytes['created_2']);
        $this->assertStringContainsString('顧客コード：R46', $this->bytes['created_2']);
        $this->op('create_client', 'demo_root', $payload, $key)->assertOk();
        $this->assertSame(2, $this->created);
        $this->assertDatabaseCount('drive_workspace_operations', 1);
        $this->assertDatabaseHas('drive_workspace_operations', ['client_reference' => 'R46']);
        $this->assertSame('チャン チー クオン', DriveWorkspaceOperation::first()->client_details['client_name_kana']);
        $this->assertSame('ちゃー チャン チ− クオン・R45', $this->files['client']['name']);
        $this->assertDatabaseCount('clients', 0);
        $this->assertDatabaseCount('case_files', 0);
        $this->op('create_client', 'demo_root', [...$payload, 'client_name' => 'Changed'], $key)->assertConflict();
        $this->op('create_client', 'client', $this->customer())->assertUnprocessable();
        $this->op('rename', 'created_1', ['name' => 'チャン チー クオン（京都・労災）・R46'])->assertOk()->assertJsonPath('item.case_category.prefix', 'R');
        foreach (['Changed folder title', 'チャン チー クオン（京都・労災）・R999', 'チャン チー クオン（京都・民事）・R46'] as $invalid) {
            $this->op('rename', 'created_1', ['name' => $invalid])->assertUnprocessable();
        }
    }

    public function test_customer_numbers_include_trash_and_later_pages_and_separate_prefixes(): void
    {
        $this->files['archived'] = [...$this->file('archived', '古い顧客 R-088', 'demo_root', true), 'trashed' => true];
        $this->nextRootPage = [$this->file('later', '後のページ（労災）・R120', 'demo_root', true)];
        $this->op('create_client', 'demo_root', $this->customer())->assertOk()->assertJsonPath('item.case_category.reference', 'R121');
        $this->op('create_client', 'demo_root', $this->customer('KT'))->assertOk()->assertJsonPath('item.case_category.reference', 'KT1');
        $this->op('create_client', 'demo_root', $this->customer('KK'))->assertOk()->assertJsonPath('item.case_category.reference', 'KK1');
        $this->assertDatabaseHas('drive_workspace_reference_counters', ['root_id' => 'demo_root', 'prefix' => 'R', 'last_number' => 121]);
    }

    public function test_customer_naming_keeps_full_address_in_info_file_and_requires_region_when_not_inferred(): void
    {
        $this->op('create_client', 'demo_root', [...$this->customer(), 'client_address' => 'Hanoi 123'])->assertUnprocessable();
        $this->op('create_client', 'demo_root', [...$this->customer(), 'client_address' => 'Hanoi 123', 'client_region' => 'ベトナム'])
            ->assertOk()->assertJsonPath('item.name', 'チャン チー クオン（ベトナム・労災）・R46')
            ->assertJsonPath('item.customer_info.client_address', 'Hanoi 123')
            ->assertJsonPath('item.customer_info.client_region', 'ベトナム');
        $this->assertSame('', $this->files['created_1']['description']);
        $this->assertStringContainsString('住所：Hanoi 123', $this->bytes['created_2']);
        $this->assertStringContainsString('地域：ベトナム', $this->bytes['created_2']);
        $naming = app(\App\Services\DriveWorkspaceClientFolders::class);
        foreach (['東京都新宿区' => '東京', '神奈川県横浜市' => '神奈川', '北海道札幌市' => '北海道'] as $address => $region) {
            $this->assertSame($region, $naming->addressRegion($address));
        }
        foreach (['R-048' => 'R48', 'KT-001' => 'KT1', 'KK1' => 'KK1', 'H-1000' => 'H1000'] as $reference => $label) {
            $this->assertSame($label, $naming->referenceLabel($reference));
        }
    }

    public function test_describe_on_legacy_customer_preserves_basic_info_while_saving_pure_memo(): void
    {
        $this->files['client']['description'] = "顧客コード：R45\n氏名：TRAN CHI CUONG\nフリガナ：チャン チー クオン\n案件種別：労災\n住所：大阪府大阪市北区1-2-3";
        $this->op('describe', 'client', ['description' => '労基署への申請書類を作成中'])->assertOk()
            ->assertJsonPath('item.description', '労基署への申請書類を作成中')
            ->assertJsonPath('item.customer_info.client_name', 'TRAN CHI CUONG')
            ->assertJsonPath('item.customer_info.client_address', '大阪府大阪市北区1-2-3')
            ->assertJsonPath('item.customer_info.memo', '労基署への申請書類を作成中');
    }

    public function test_customer_lost_response_reuses_reservation_and_does_not_reuse_uncertain_number(): void
    {
        $this->loseCreateResponse = true;
        $key = (string) Str::uuid();
        $this->op('create_client', 'demo_root', $this->customer(), $key)->assertStatus(503);
        $this->op('create_client', 'demo_root', $this->customer(), $key)->assertOk()->assertJsonPath('item.case_category.reference', 'R46');
        $this->op('create_client', 'demo_root', $this->customer())->assertOk()->assertJsonPath('item.case_category.reference', 'R47');
        $this->assertSame(4, $this->created); // 2 folders + 2 顧客基本情報.txt files
    }

    public function test_customer_required_fields_and_forged_number_are_rejected_before_writes(): void
    {
        foreach ([[], ['client_name_kana' => 'latin'], ['case_prefix' => 'XX'], ['client_address' => ''], ['name' => 'R-999 forged'], ['client_reference' => 'KT-999']] as $input) {
            $payload = $input === [] ? [] : [...$this->customer(), ...$input];
            $this->op('create_client', 'demo_root', $payload)->assertUnprocessable();
        }
        $this->assertSame([], $this->writes);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
        $this->assertDatabaseCount('drive_workspace_reference_counters', 0);
    }

    public function test_reference_preview_is_read_only_checks_all_pages_and_trash_and_reports_exact_number(): void
    {
        $this->nextRootPage = [$this->file('later', 'Later・R120', 'demo_root', true)];
        $this->files['deleted'] = [...$this->file('deleted', 'Deleted・R81', 'demo_root', true), 'trashed' => true];
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R')->assertOk()
            ->assertJsonPath('reference', 'R121')->assertJsonPath('available', true);
        foreach (['R45', 'R-081', 'R120'] as $reference) {
            $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R&client_reference='.$reference)->assertOk()
                ->assertJsonPath('available', false)->assertJsonPath('suggested_reference', 'R121');
        }
        $this->assertSame([], $this->writes);
        $this->assertDatabaseCount('drive_workspace_reference_counters', 0);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
    }

    public function test_manual_number_keeps_requested_code_checks_reservations_and_retries_without_duplicate(): void
    {
        $key = (string) Str::uuid();
        $fields = [...$this->customer(), 'client_reference' => 'R-007'];
        $this->op('create_client', 'demo_root', $fields, $key)->assertOk()->assertJsonPath('item.case_category.reference', 'R7');
        $this->op('create_client', 'demo_root', $fields, $key)->assertOk();
        $this->assertSame(2, $this->created);
        unset($this->files['created_1']); // Removing/moving externally must not free its reservation.
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R&client_reference=R7')->assertOk()->assertJsonPath('available', false);
        $before = count($this->writes);
        $this->op('create_client', 'demo_root', [...$this->customer(), 'client_reference' => 'R7'])->assertConflict()
            ->assertJsonPath('code', 'drive_reference_unavailable');
        $this->assertCount($before, $this->writes);
        $this->assertDatabaseCount('drive_workspace_operations', 1);
        $this->assertDatabaseHas('drive_workspace_reference_counters', ['prefix' => 'R', 'last_number' => 7]);
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R')->assertOk()->assertJsonPath('reference', 'R46');
    }

    public function test_preview_does_not_promise_reservation_save_rechecks_duplicate_before_writes(): void
    {
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R&client_reference=R46')->assertOk()->assertJsonPath('available', true);
        $this->files['other'] = $this->file('other', 'Another customer・R46', 'demo_root', true);
        $this->op('create_client', 'demo_root', [...$this->customer(), 'client_reference' => 'R46'])->assertConflict()
            ->assertJsonPath('code', 'drive_reference_unavailable');
        $this->assertSame([], $this->writes);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
        $this->assertDatabaseCount('drive_workspace_reference_counters', 0);
        $this->files['other']['trashed'] = true;
        $this->op('create_client', 'demo_root', [...$this->customer(), 'client_reference' => 'R46'])->assertConflict();
    }

    public function test_manual_high_number_advances_counter_and_invalid_number_is_rejected(): void
    {
        foreach (['KT2','R0','R-0','R-1000000000','R-1evil'] as $reference) {
            $this->op('create_client', 'demo_root', [...$this->customer(), 'client_reference' => $reference])->assertUnprocessable();
            $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R&client_reference='.$reference)->assertUnprocessable();
        }
        $this->assertSame([], $this->writes);
        $this->op('create_client', 'demo_root', [...$this->customer(), 'client_reference' => 'R200'])->assertOk()
            ->assertJsonPath('item.case_category.reference', 'R200');
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R')->assertOk()->assertJsonPath('reference', 'R201');
        $this->assertDatabaseHas('drive_workspace_reference_counters', ['prefix' => 'R', 'last_number' => 200]);
    }

    public function test_reference_preview_requires_module_access_active_type_and_enabled_feature(): void
    {
        config(['services.drive_workspace_v2.enabled' => false]);
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R')->assertStatus(503);
        Http::assertNothingSent();
        config(['services.drive_workspace_v2.enabled' => true]);
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=XX')->assertUnprocessable();
        \App\Models\CaseType::where('reference_prefix', 'R')->update(['is_active' => false]);
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=R')->assertUnprocessable();
        $count = Http::recorded()->count();
        $this->actingAs($this->fixtureUser('no-reference-access', [], 'staff'));
        $this->getJson('/api/drive-workspace-v2/client-reference?case_prefix=KT')->assertForbidden();
        $this->assertSame($count, Http::recorded()->count());
        $this->assertSame([], $this->writes);
    }

    public function test_case_type_filter_handles_legacy_tagged_and_unclassified_folders_without_writes(): void
    {
        $this->files['ambiguous'] = $this->file('ambiguous', 'H38 R45 要確認', 'demo_root', true);
        $this->files['traffic'] = [...$this->file('traffic', '自由な名前', 'demo_root', true), 'appProperties' => ['themis_v2_reference' => 'KT-003', 'themis_v2_case_prefix' => 'KT']];
        $this->getJson('/api/drive-workspace-v2?case_prefix=R')->assertOk()->assertJsonCount(1, 'items')->assertJsonPath('items.0.id', 'client');
        $this->getJson('/api/drive-workspace-v2?case_prefix=KT')->assertOk()->assertJsonCount(1, 'items')->assertJsonPath('items.0.id', 'traffic');
        $this->getJson('/api/drive-workspace-v2?case_prefix=unclassified')->assertOk()->assertJsonCount(1, 'items')->assertJsonPath('items.0.id', 'ambiguous');
        $this->getJson('/api/drive-workspace-v2?case_prefix=XX')->assertUnprocessable();
        $this->getJson('/api/drive-workspace-v2?folder_id=client&case_prefix=R')->assertUnprocessable();
        $this->assertSame([], $this->writes);
    }

    public function test_upload_keeps_exact_name_and_bytes_and_does_not_replace_existing_files(): void
    {
        $content = "%PDF-1.4\nSynthetic file\n%%EOF";
        $this->op('upload', 'nested', ['file' => UploadedFile::fake()->createWithContent('R-45_原本.pdf', $content)])
            ->assertOk()->assertJsonPath('item.name', 'R-45_原本.pdf');
        $this->assertSame($content, $this->bytes['created_1']);
        $this->assertSame('%PDF synthetic original', $this->bytes['original']);
        $this->assertSame(DriveWorkspaceOperation::first()->marker, $this->files['created_1']['appProperties']['themis_v2_operation']);
    }

    public function test_metadata_edit_uses_version_and_cannot_write_after_a_stale_listing(): void
    {
        $this->op('rename', 'original', ['name' => 'Giữ nguyên ID.pdf'])->assertOk()->assertJsonPath('item.id', 'original');
        $this->op('describe', 'original', ['description' => 'Ghi chú mới'])->assertOk()->assertJsonPath('item.description', 'Ghi chú mới');
        $this->op('rename', 'original', ['name' => 'Stale.pdf', 'expected_version' => '1'])->assertConflict();
        $this->assertSame('Giữ nguyên ID.pdf', $this->files['original']['name']);
        $this->assertSame('%PDF synthetic original', $this->bytes['original']);
        $this->assertDatabaseCount('drive_workspace_operations', 2);
    }

    public function test_folder_history_includes_creation_and_all_descendants_but_not_siblings_or_foreign_operations(): void
    {
        $this->op('create_folder', 'client', ['name' => 'QA history'])->assertOk();
        $createdId = 'created_1';
        $this->op('rename', $createdId, ['name' => 'QA renamed'])->assertOk();
        $this->op('describe', $createdId, ['description' => '説明の履歴'])->assertOk();
        $this->op('create_folder', $createdId, ['name' => 'Child'])->assertOk();
        $this->op('upload', 'created_2', ['file' => UploadedFile::fake()->createWithContent('Nested.txt', 'QA nested')])->assertOk();
        $this->op('rename', 'text', ['name' => 'Sibling.txt'])->assertOk();
        $writes = count($this->writes);
        $history = $this->getJson('/api/drive-workspace-v2/history?item_id='.$createdId)->assertOk()
            ->assertHeader('Cache-Control')->assertJsonCount(5, 'operations')
            ->assertJsonPath('operations.0.action', 'upload')->assertJsonPath('operations.0.result.item.name', 'Nested.txt')
            ->assertJsonPath('operations.0.before.ancestor_ids.1', $createdId)
            ->assertJsonPath('operations.2.action', 'describe')->assertJsonPath('operations.2.before.description', '')
            ->assertJsonPath('operations.2.result.item.description', '説明の履歴')
            ->assertJsonPath('operations.3.before.name', 'QA history')->assertJsonPath('operations.3.result.item.name', 'QA renamed')
            ->assertJsonPath('operations.4.action', 'create_folder');
        $this->assertNotEmpty($history->json('operations.0.actor_name'));
        $this->assertTrue($history->headers->hasCacheControlDirective('no-store'));
        $this->assertTrue($history->headers->hasCacheControlDirective('private'));
        $this->assertArrayNotHasKey('request_key', $history->json('operations.0'));
        $this->getJson('/api/drive-workspace-v2/history?item_id=client')->assertOk()->assertJsonCount(6, 'operations');
        $this->getJson('/api/drive-workspace-v2/history?item_id=created_3')->assertOk()->assertJsonCount(1, 'operations')->assertJsonPath('operations.0.action', 'upload');
        $this->getJson('/api/drive-workspace-v2/history?item_id=outside')->assertNotFound();
        $this->getJson('/api/drive-workspace-v2/history?item_id=created_1&action=rename')->assertOk()->assertJsonCount(1, 'operations');
        $this->assertCount($writes, $this->writes);
    }

    public function test_folder_history_reconstructs_old_nested_journals_and_keeps_deleted_file_events(): void
    {
        $this->op('create_folder', 'client', ['name' => 'History customer'])->assertOk();
        $this->op('create_folder', 'created_1', ['name' => 'Nested'])->assertOk();
        $this->op('upload', 'created_2', ['file' => UploadedFile::fake()->createWithContent('History.txt', 'QA')])->assertOk();
        $this->op('rename', 'created_3', ['name' => 'Renamed.txt'])->assertOk();
        $this->op('trash', 'created_3')->assertOk();
        foreach (DriveWorkspaceOperation::all() as $operation) {
            $before = $operation->before;
            unset($before['ancestor_ids'], $before['ancestor_path']);
            $operation->update(['before' => $before]);
        }
        unset($this->files['created_3']); // No current metadata: use the event snapshots.
        $this->getJson('/api/drive-workspace-v2/history?item_id=created_1')->assertOk()->assertJsonCount(5, 'operations')
            ->assertJsonPath('operations.0.action', 'trash')->assertJsonPath('operations.1.action', 'rename')
            ->assertJsonPath('operations.2.action', 'upload')->assertJsonPath('operations.4.action', 'create_folder');
        // Legacy operations on pre-existing folders can resolve their missing ancestors read-only.
        $this->op('describe', 'original', ['description' => 'Legacy pre-existing'])->assertOk();
        $operation = DriveWorkspaceOperation::latest('id')->first();
        $before = $operation->before;
        unset($before['ancestor_ids'], $before['ancestor_path']);
        $operation->update(['before' => $before]);
        $this->getJson('/api/drive-workspace-v2/history?item_id=client')->assertOk()->assertJsonCount(6, 'operations');
        $this->assertDatabaseCount('drive_workspace_operations', 6);
        $this->assertCount(6, $this->writes);
    }

    public function test_folder_history_pages_past_ten_and_uses_event_ancestry_after_external_moves(): void
    {
        $this->op('create_folder', 'client', ['name' => 'History scope'])->assertOk();
        $this->op('create_folder', 'created_1', ['name' => 'Nested'])->assertOk();
        for ($i = 0; $i < 12; $i++) $this->op('create_folder', 'created_2', ['name' => 'Child '.$i])->assertOk();
        $this->files['created_2']['parents'] = ['demo_root']; // Move directly on Drive after the events.
        $first = $this->getJson('/api/drive-workspace-v2/history?item_id=created_1')->assertOk()->assertJsonCount(10, 'operations');
        $second = $this->getJson('/api/drive-workspace-v2/history?item_id=created_1&before_id='.$first->json('next_before_id'))
            ->assertOk()->assertJsonCount(4, 'operations')->assertJsonPath('next_before_id', null);
        $ids = array_merge(array_column($first->json('operations'), 'id'), array_column($second->json('operations'), 'id'));
        $this->assertCount(14, array_unique($ids));
        $this->assertSame(DriveWorkspaceOperation::latest('id')->pluck('id')->all(), $ids);
    }

    public function test_history_pages_all_records_without_leaking_other_roots_or_skipping_after_new_writes(): void
    {
        $actor = auth()->user();
        $seed = function (string $root = 'demo_root') use ($actor) {
            return DriveWorkspaceOperation::create([
                'root_id' => $root, 'user_id' => $actor->id, 'actor_name' => 'QA actor snapshot',
                'request_key' => (string) Str::uuid(), 'action' => 'rename', 'target_id' => 'original',
                'input_hash' => str_repeat('a', 64), 'marker' => hash('sha256', (string) Str::uuid()),
                'status' => 'unknown', 'before' => ['id' => 'original', 'name' => 'Old.pdf'],
            ]);
        };
        $ids = [];
        for ($i = 0; $i < 25; $i++) $ids[] = $seed()->id;
        $seed('foreign_root');
        $first = $this->getJson('/api/drive-workspace-v2/history')->assertOk()->assertJsonCount(10, 'operations');
        $seed(); // A concurrent operation must not shift the older pages.
        $second = $this->getJson('/api/drive-workspace-v2/history?before_id='.$first->json('next_before_id'))->assertOk()->assertJsonCount(10, 'operations');
        $third = $this->getJson('/api/drive-workspace-v2/history?before_id='.$second->json('next_before_id'))->assertOk()->assertJsonCount(5, 'operations')->assertJsonPath('next_before_id', null);
        $actual = array_merge(array_column($first->json('operations'), 'id'), array_column($second->json('operations'), 'id'), array_column($third->json('operations'), 'id'));
        $this->assertSame(array_reverse($ids), $actual);
        $this->getJson('/api/drive-workspace-v2/history?action=trash')->assertOk()->assertJsonCount(0, 'operations');
        $this->getJson('/api/drive-workspace-v2/history?before_id=-1')->assertUnprocessable();
        $this->getJson('/api/drive-workspace-v2/history?action=invalid')->assertUnprocessable();
        $this->getJson('/api/drive-workspace-v2/history?item_id=bad%2Fpath')->assertUnprocessable();
        $this->actingAs($this->fixtureUser('history-no-access', [], 'staff'));
        $this->getJson('/api/drive-workspace-v2/history')->assertForbidden();
        $this->assertCount(0, $this->writes);
    }

    public function test_binary_update_pins_original_revision_before_upload_and_preserves_identity(): void
    {
        $this->op('replace', 'text', ['file' => UploadedFile::fake()->createWithContent('notes.txt', 'Nội dung mới')])->assertOk()->assertJsonPath('item.name', 'notes.txt');
        $this->assertSame('Nội dung mới', $this->bytes['text']);
        $this->assertTrue($this->revisions['text']['revision_1']);
        $this->assertSame(['keepForever' => true], $this->writes[0][2]);
        $this->assertSame('Nội dung mới', $this->writes[1][3]);
        $this->op('replace', 'text', ['file' => UploadedFile::fake()->createWithContent('wrong.json', '{}')])->assertUnprocessable();
    }

    public function test_provider_precondition_rejection_does_not_change_original_bytes(): void
    {
        $this->conflictPatch = true;
        $this->op('rename', 'original', ['name' => 'Concurrent.pdf'])->assertConflict();
        $this->assertSame('R-45_09-1_原本.pdf', $this->files['original']['name']);
        $this->assertSame('%PDF synthetic original', $this->bytes['original']);
        $this->assertDatabaseHas('drive_workspace_operations', ['status' => 'unknown']);
    }

    public function test_trash_restore_are_reversible_and_protected_subtrees_and_root_are_blocked(): void
    {
        $this->op('trash', 'original')->assertOk()->assertJsonPath('item.trashed', true);
        $this->getJson('/api/drive-workspace-v2?folder_id=nested&trashed=1')->assertOk()->assertJsonPath('items.0.id', 'original');
        $this->get('/api/drive-workspace-v2/items/original/download')->assertNotFound();
        $this->op('restore', 'original')->assertOk()->assertJsonPath('item.trashed', false);
        $this->op('trash', 'client')->assertForbidden();
        $this->op('trash', 'demo_root')->assertForbidden();
        $this->op('trash', 'empty')->assertOk();
        $this->assertSame('%PDF synthetic original', $this->bytes['original']);
    }

    public function test_trash_without_enrolled_mfa_is_denied_before_provider_access_even_with_client_flags(): void
    {
        $this->autoTrashMfa = false;
        $this->op('trash', 'original', ['otp' => '123456'])->assertForbidden()->assertJsonPath('code', 'drive_trash_mfa_required');
        $this->op('trash', 'original', ['otp' => '123456', 'mfa_verified' => true])->assertUnprocessable();
        $this->assertFalse($this->files['original']['trashed']);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
        Http::assertNothingSent();
    }

    public function test_trash_requires_fresh_otp_and_replay_cannot_authorize_another_file_or_operation(): void
    {
        $this->autoTrashMfa = false; $this->enableTrashMfa(); $this->travel(31)->seconds();
        $otp = app(Totp::class)->code($this->trashSecret, now()->timestamp);
        $bad = ($otp[0] === '0' ? '1' : '0').substr($otp, 1);
        $key = (string) Str::uuid();
        $this->op('trash', 'original', ['otp' => $bad], $key)->assertUnprocessable()->assertJsonPath('code', 'drive_trash_otp_invalid');
        $this->op('trash', 'original', [], $key)->assertUnprocessable();
        $this->assertSame([], $this->writes);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
        $this->op('trash', 'original', ['otp' => $otp, 'expected_version' => '1'], $key)->assertOk();
        $this->op('trash', 'translation', ['otp' => $otp])->assertUnprocessable();
        $this->op('trash', 'translation', ['otp' => $otp], $key)->assertConflict();
        $this->op('trash', 'original', ['expected_version' => '1'], $key)->assertOk(); // Readback, never another write/OTP.
        $this->assertCount(1, $this->writes);
        $this->assertFalse($this->files['translation']['trashed']);
        $history = $this->getJson('/api/drive-workspace-v2/history?action=trash')->assertOk();
        $history->assertJsonMissingPath('operations.0.before.trash_authorization');
        $this->assertStringNotContainsString('"'.$otp.'"', json_encode(DriveWorkspaceOperation::sole()->getAttributes()));
        $this->assertDatabaseHas('security_audit_logs', ['event' => 'administration.drive_trash_authorized', 'user_id' => $this->trashActor->id]);
        foreach ($this->writes as $write) $this->assertArrayNotHasKey('otp', $write[2]);
    }

    public function test_trash_otp_cannot_be_sent_in_url_or_as_recovery_code_or_on_other_actions(): void
    {
        $this->autoTrashMfa = false; $this->enableTrashMfa();
        $this->postJson('/api/drive-workspace-v2/operations?otp=123456', ['action' => 'trash', 'target_id' => 'original',
            'request_key' => (string) Str::uuid(), 'expected_version' => '1'])->assertUnprocessable();
        $this->op('trash', 'original', ['otp' => '12345'])->assertUnprocessable();
        $this->op('trash', 'original', ['recovery_code' => str_repeat('a', 32)])->assertUnprocessable();
        $this->op('rename', 'original', ['name' => 'Changed.pdf', 'otp' => '123456'])->assertUnprocessable();
        $this->assertSame([], $this->writes);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
    }

    public function test_trash_factor_attempt_budget_applies_across_operation_keys(): void
    {
        $this->autoTrashMfa = false; $this->enableTrashMfa(); $this->travel(61)->seconds();
        $otp = app(Totp::class)->code($this->trashSecret, now()->timestamp);
        $bad = ($otp[0] === '0' ? '1' : '0').substr($otp, 1);
        for ($i = 0; $i < 5; $i++) $this->op('trash', 'original', ['otp' => $bad])->assertUnprocessable();
        $this->op('trash', 'original', ['otp' => $otp])->assertUnprocessable();
        $this->assertSame([], $this->writes);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
        $this->travel(61)->seconds();
        $this->op('trash', 'original', ['otp' => app(Totp::class)->code($this->trashSecret, now()->timestamp)])->assertOk();
    }

    public function test_trash_audit_failure_rolls_back_otp_and_intent_before_drive_write(): void
    {
        $this->autoTrashMfa = false; $this->enableTrashMfa(); $this->travel(31)->seconds();
        $step = \Illuminate\Support\Facades\DB::table('account_mfa')->where('user_id', $this->trashActor->id)->value('last_step');
        \Illuminate\Support\Facades\Schema::drop('security_audit_logs'); // Synthetic RAM failure injection only.
        $this->op('trash', 'original', ['otp' => app(Totp::class)->code($this->trashSecret, now()->timestamp)])->assertStatus(500);
        $this->assertSame($step, \Illuminate\Support\Facades\DB::table('account_mfa')->where('user_id', $this->trashActor->id)->value('last_step'));
        $this->assertDatabaseCount('drive_workspace_operations', 0);
        $this->assertSame([], $this->writes);
        $this->assertFalse($this->files['original']['trashed']);
    }

    public function test_unknown_trash_can_only_be_reconciled_by_the_authorizing_mfa_session(): void
    {
        $this->autoTrashMfa = false; $this->enableTrashMfa(); $this->travel(31)->seconds();
        $key = (string) Str::uuid();
        $this->losePatchResponse = true;
        $this->op('trash', 'original', ['otp' => app(Totp::class)->code($this->trashSecret, now()->timestamp)], $key)->assertStatus(503);
        $original = $this->trashToken;
        $this->app['auth']->forgetGuards(); $this->flushHeaders();
        $challenge = $this->postJson('/api/login', ['email' => $this->trashActor->email, 'password' => self::SYNTHETIC_PASSWORD])->assertStatus(202)->json('challenge');
        $this->travel(31)->seconds();
        $next = $this->postJson('/api/mfa/login', ['challenge' => $challenge,
            'otp' => app(Totp::class)->code($this->trashSecret, now()->timestamp)])->assertOk()->json('token');
        $this->app['auth']->forgetGuards(); $this->withToken($next);
        $this->op('trash', 'original', ['expected_version' => '1'], $key)->assertForbidden();
        $this->app['auth']->forgetGuards(); $this->withToken($original);
        $this->op('trash', 'original', ['expected_version' => '1'], $key)->assertOk();
        $this->assertCount(1, $this->writes);
    }

    public function test_old_unverified_trash_intent_does_not_become_an_mfa_authorization(): void
    {
        $this->autoTrashMfa = false; $this->enableTrashMfa(); $this->travel(31)->seconds();
        $key = (string) Str::uuid(); $this->losePatchResponse = true;
        $this->op('trash', 'original', ['otp' => app(Totp::class)->code($this->trashSecret, now()->timestamp)], $key)->assertStatus(503);
        $operation = DriveWorkspaceOperation::sole(); $before = $operation->before; unset($before['trash_authorization']);
        $operation->update(['before' => $before]);
        $this->op('trash', 'original', ['expected_version' => '1'], $key)->assertForbidden();
        $this->assertCount(1, $this->writes);
        $this->assertSame('unknown', $operation->fresh()->status);
    }

    public function test_mfa_state_changes_revoke_the_ability_to_reconcile_or_start_trash(): void
    {
        $this->autoTrashMfa = false; $this->enableTrashMfa(); $this->travel(31)->seconds();
        $key = (string) Str::uuid(); $this->losePatchResponse = true;
        $this->op('trash', 'original', ['otp' => app(Totp::class)->code($this->trashSecret, now()->timestamp)], $key)->assertStatus(503);
        $db = \Illuminate\Support\Facades\DB::table('account_mfa')->where('user_id', $this->trashActor->id);
        $version = $db->value('version'); $db->increment('version');
        $this->op('trash', 'original', ['expected_version' => '1'], $key)->assertUnauthorized();
        $db->update(['version' => $version, 'confirmed_at' => null]);
        $this->op('trash', 'original', ['expected_version' => '1'], $key)->assertForbidden();
        $this->op('trash', 'translation', ['otp' => '123456'])->assertForbidden();
        $this->assertCount(1, $this->writes);
        $this->assertFalse($this->files['translation']['trashed']);
    }

    public function test_nonempty_folder_trash_and_restore_keep_children_bytes_ids_and_parent_links(): void
    {
        $children = [$this->files['original'], $this->files['translation']];
        $bytes = $this->bytes;
        $key = (string) Str::uuid();
        $this->op('trash', 'nested', ['expected_version' => '1'], $key)->assertOk()->assertJsonPath('item.trashed', true);
        $this->getJson('/api/drive-workspace-v2?folder_id=client&trashed=1')->assertOk()->assertJsonPath('items.0.id', 'nested');
        $this->getJson('/api/drive-workspace-v2?folder_id=nested')->assertNotFound();
        $this->op('trash', 'nested', ['expected_version' => '1'], $key)->assertOk();
        $this->assertCount(1, $this->writes);
        $this->op('restore', 'nested')->assertOk()->assertJsonPath('item.trashed', false);
        $this->getJson('/api/drive-workspace-v2?folder_id=nested')->assertOk()->assertJsonCount(2, 'items');
        $this->assertSame($children, [$this->files['original'], $this->files['translation']]);
        $this->assertSame($bytes, $this->bytes);
        $this->assertCount(2, $this->writes);
        foreach ($this->writes as [$method, $id, $data]) {
            $this->assertSame('PATCH', $method);
            $this->assertSame('nested', $id);
            $this->assertArrayNotHasKey('parents', $data);
            $this->assertArrayNotHasKey('permissions', $data);
        }
    }

    public function test_folder_trash_checks_later_pages_and_aborts_before_any_write_on_protected_child(): void
    {
        $protected = [...$this->file('guarded', '保護資料.pdf', 'nested'), 'appProperties' => ['themis_task_submission' => 'immutable']];
        $this->folderPages['nested'] = [
            '' => ['files' => [$this->files['original']], 'nextPageToken' => 'guard-page'],
            'guard-page' => ['files' => [$protected]],
        ];
        $this->op('trash', 'nested')->assertForbidden();
        $this->assertFalse($this->files['nested']['trashed']);
        $this->assertSame([], $this->writes);
    }

    public function test_file_trash_rejects_stale_version_missing_capability_and_outside_scope_without_writes(): void
    {
        $this->op('trash', 'original', ['expected_version' => '0'])->assertConflict();
        $this->files['original']['capabilities']['canTrash'] = false;
        $this->op('trash', 'original')->assertForbidden();
        $this->op('trash', 'outside')->assertNotFound();
        $this->op('trash', 'protected')->assertForbidden();
        $this->assertSame([], $this->writes);
    }

    public function test_trash_lost_response_reconciles_same_key_without_repeating_write(): void
    {
        $this->losePatchResponse = true;
        $key = (string) Str::uuid();
        $this->op('trash', 'original', ['expected_version' => '1'], $key)->assertStatus(503);
        $this->assertTrue($this->files['original']['trashed']);
        $this->op('trash', 'original', ['expected_version' => '1'], $key)->assertOk()->assertJsonPath('item.trashed', true);
        $this->assertCount(1, $this->writes);
        $this->getJson('/api/drive-workspace-v2/history?item_id=original&action=trash')->assertOk()
            ->assertJsonCount(1, 'operations')->assertJsonPath('operations.0.status', 'completed');
    }

    public function test_folder_trash_fails_closed_for_large_or_incomplete_provider_listing(): void
    {
        $this->folderPages['nested'] = ['' => ['files' => array_map(fn ($i) => $this->file('large_'.$i, 'QA.pdf', 'nested'), range(1, 1001))]];
        $this->op('trash', 'nested')->assertConflict();
        $this->folderPages['nested'] = [
            '' => ['files' => [], 'nextPageToken' => 'loop'],
            'loop' => ['files' => [], 'nextPageToken' => 'loop'],
        ];
        $this->op('trash', 'nested')->assertConflict();
        $this->assertFalse($this->files['nested']['trashed']);
        $this->assertSame([], $this->writes);
    }

    public function test_outside_ids_shortcut_targets_and_registered_artifacts_cannot_be_mutated(): void
    {
        $this->getJson('/api/drive-workspace-v2?folder_id=foreign_root')->assertNotFound();
        $this->getJson('/api/drive-workspace-v2/items/outside')->assertNotFound();
        $this->op('rename', 'outside', ['name' => 'Forbidden.pdf'])->assertNotFound();
        $this->op('replace', 'protected', ['file' => UploadedFile::fake()->createWithContent('approved.pdf', "%PDF-1.4\nsynthetic\n%%EOF")])->assertForbidden();
        $this->files['shortcut'] = [...$this->file('shortcut', 'Other folder shortcut', 'client'), 'mimeType' => 'application/vnd.google-apps.shortcut', 'shortcutDetails' => ['targetId' => 'outside']];
        $this->getJson('/api/drive-workspace-v2?folder_id=shortcut')->assertUnprocessable();
        $this->getJson('/api/drive-workspace-v2/items/shortcut/download')->assertUnprocessable();
        $this->assertSame([], $this->writes);
    }

    public function test_lost_create_response_reconciles_by_marker_without_duplicate_creation(): void
    {
        $this->loseCreateResponse = true;
        $key = (string) Str::uuid();
        $this->op('create_folder', 'client', ['name' => 'Lost response'], $key)->assertStatus(503);
        $this->assertDatabaseHas('drive_workspace_operations', ['status' => 'unknown']);
        $this->op('create_folder', 'client', ['name' => 'Lost response'], $key)->assertOk()->assertJsonPath('item.id', 'created_1');
        $this->assertSame(1, $this->created);
        $this->assertDatabaseHas('drive_workspace_operations', ['status' => 'completed']);
    }

    public function test_unverifiable_previous_write_is_not_blindly_retried(): void
    {
        $this->loseCreateResponse = true;
        $key = (string) Str::uuid();
        $this->op('create_folder', 'client', ['name' => 'Uncertain'], $key)->assertStatus(503);
        unset($this->files['created_1']);
        $this->op('create_folder', 'client', ['name' => 'Uncertain'], $key)->assertConflict();
        $this->assertSame(1, $this->created);
    }

    public function test_download_is_private_streamed_and_safe_and_inputs_cannot_change_root_or_sharing(): void
    {
        $response = $this->get('/api/drive-workspace-v2/items/original/download')->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertSame('%PDF synthetic original', $response->streamedContent());
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        $this->op('rename', 'original', ['name' => 'x.pdf', 'root_id' => 'foreign_root'])->assertUnprocessable();
        $this->op('rename', 'original', ['name' => 'x.pdf', 'permissions' => ['anyone']])->assertUnprocessable();
        $this->op('upload', 'client', ['file' => UploadedFile::fake()->createWithContent('unsafe.html', '<script>alert(1)</script>')])->assertUnprocessable();
        $this->op('upload', 'client', ['file' => UploadedFile::fake()->createWithContent('spoof.pdf', '<script>alert(1)</script>')])->assertUnprocessable();
        $this->assertSame([], $this->writes);
    }

    public function test_disabled_workspace_does_not_call_drive(): void
    {
        config(['services.drive_workspace_v2.enabled' => false]);
        $this->getJson('/api/drive-workspace-v2')->assertStatus(503);
        Http::assertNothingSent();
    }
}
