<?php

namespace Tests\Feature;

use App\Models\DriveWorkspaceOperation;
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
    private bool $conflictPatch = false;
    private int $created = 0;
    private array $nextRootPage = [];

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
        $input = ['action' => $action, 'target_id' => $target, 'request_key' => $key ?? (string) Str::uuid(), ...$fields];
        if (! in_array($action, ['create_folder', 'create_client', 'upload'], true) && ! array_key_exists('expected_version', $input)) {
            $input['expected_version'] = $this->files[$target]['version'] ?? '1';
        }
        return $this->post('/api/drive-workspace-v2/operations', $input, ['Accept' => 'application/json']);
    }

    private function provider(Request $request)
    {
        $path = parse_url($request->url(), PHP_URL_PATH);
        parse_str(parse_url($request->url(), PHP_URL_QUERY) ?? '', $query);
        $method = $request->method();
        if ($method === 'GET' && $path === '/drive/v3/files') {
            preg_match("/^'([^']+)' in parents/", $query['q'], $match);
            $parent = $match[1] ?? '';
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
        $result = $this->op('create_client', 'demo_root', $this->customer(), $key)->assertOk()
            ->assertJsonPath('item.case_category.prefix', 'R')->assertJsonPath('item.case_category.reference', 'R-046');
        $this->assertStringStartsWith('R-046 QA TRAN CHI CUONG（チャン チー クオン・大阪府大阪市（架空）・労災）', $result->json('item.name'));
        $this->assertStringContainsString('住所：大阪府大阪市（架空）', $this->files['created_1']['description']);
        $this->op('create_client', 'demo_root', $this->customer(), $key)->assertOk();
        $this->assertSame(1, $this->created);
        $this->assertDatabaseCount('drive_workspace_operations', 1);
        $this->assertDatabaseHas('drive_workspace_operations', ['client_reference' => 'R-046']);
        $this->assertSame('チャン チー クオン', DriveWorkspaceOperation::first()->client_details['client_name_kana']);
        $this->assertSame('ちゃー チャン チ− クオン・R45', $this->files['client']['name']);
        $this->assertDatabaseCount('clients', 0);
        $this->assertDatabaseCount('case_files', 0);
        $this->op('create_client', 'demo_root', [...$this->customer(), 'client_name' => 'Changed'], $key)->assertConflict();
        $this->op('create_client', 'client', $this->customer())->assertUnprocessable();
        $this->op('rename', 'created_1', ['name' => 'Changed folder title'])->assertOk()->assertJsonPath('item.case_category.prefix', 'R');
    }

    public function test_customer_numbers_include_trash_and_later_pages_and_separate_prefixes(): void
    {
        $this->files['archived'] = [...$this->file('archived', '古い顧客 R-088', 'demo_root', true), 'trashed' => true];
        $this->nextRootPage = [$this->file('later', '後のページ（労災）・R120', 'demo_root', true)];
        $this->op('create_client', 'demo_root', $this->customer())->assertOk()->assertJsonPath('item.case_category.reference', 'R-121');
        $this->op('create_client', 'demo_root', $this->customer('KT'))->assertOk()->assertJsonPath('item.case_category.reference', 'KT-001');
        $this->op('create_client', 'demo_root', $this->customer('KK'))->assertOk()->assertJsonPath('item.case_category.reference', 'KK-001');
        $this->assertDatabaseHas('drive_workspace_reference_counters', ['root_id' => 'demo_root', 'prefix' => 'R', 'last_number' => 121]);
    }

    public function test_customer_lost_response_reuses_reservation_and_does_not_reuse_uncertain_number(): void
    {
        $this->loseCreateResponse = true;
        $key = (string) Str::uuid();
        $this->op('create_client', 'demo_root', $this->customer(), $key)->assertStatus(503);
        $this->op('create_client', 'demo_root', $this->customer(), $key)->assertOk()->assertJsonPath('item.case_category.reference', 'R-046');
        $this->op('create_client', 'demo_root', $this->customer())->assertOk()->assertJsonPath('item.case_category.reference', 'R-047');
        $this->assertSame(2, $this->created);
    }

    public function test_customer_required_fields_and_forged_number_are_rejected_before_writes(): void
    {
        foreach ([[], ['client_name_kana' => 'latin'], ['case_prefix' => 'XX'], ['client_address' => ''], ['name' => 'R-999 forged'], ['client_reference' => 'R-999']] as $input) {
            $payload = $input === [] ? [] : [...$this->customer(), ...$input];
            $this->op('create_client', 'demo_root', $payload)->assertUnprocessable();
        }
        $this->assertSame([], $this->writes);
        $this->assertDatabaseCount('drive_workspace_operations', 0);
        $this->assertDatabaseCount('drive_workspace_reference_counters', 0);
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

    public function test_trash_restore_are_reversible_and_nonempty_folders_and_root_are_protected(): void
    {
        $this->op('trash', 'original')->assertOk()->assertJsonPath('item.trashed', true);
        $this->getJson('/api/drive-workspace-v2?folder_id=nested&trashed=1')->assertOk()->assertJsonPath('items.0.id', 'original');
        $this->get('/api/drive-workspace-v2/items/original/download')->assertNotFound();
        $this->op('restore', 'original')->assertOk()->assertJsonPath('item.trashed', false);
        $this->op('trash', 'client')->assertConflict();
        $this->op('trash', 'demo_root')->assertForbidden();
        $this->op('trash', 'empty')->assertOk();
        $this->assertSame('%PDF synthetic original', $this->bytes['original']);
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
