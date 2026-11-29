<?php

namespace Tests\Feature;

use App\Services\GoogleDriveService;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\{Cache, Http};
use Tests\TestCase;

class GoogleDriveApprovedCopyTest extends TestCase
{
    private array $files = [];
    private int $copies = 0;
    private string $marker;
    private string $key;
    private bool $failCopy = false;
    private bool $timeoutCopy = false;
    private bool $incomplete = false;
    private bool $badParent = false;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        Http::preventStrayRequests();
        $this->marker = hash('sha256', 'document-1');
        $this->key = hash('sha256', 'version-1');
        config(['services.google_drive.enabled' => true, 'services.google_drive.write_enabled' => true,
            'services.google_drive.auth_mode' => 'service_account', 'services.google_drive.service_account_json' => '{}',
            'services.google_drive.write_scope' => 'https://www.googleapis.com/auth/drive.file']);
        Cache::put('google_drive.token.'.hash('sha256', 'https://www.googleapis.com/auth/drive.file|{}'), 'synthetic-token', 600);
        Http::fake(function ($request) {
            $path = parse_url($request->url(), PHP_URL_PATH);
            if ($path === '/drive/v3/files/approved_folder') return Http::response(['id' => 'approved_folder',
                'mimeType' => 'application/vnd.google-apps.folder', 'capabilities' => ['canAddChildren' => true]]);
            if ($path === '/drive/v3/files' && $request->method() === 'GET') {
                return Http::response(['incompleteSearch' => $this->incomplete, 'files' => array_values(array_filter($this->files, fn ($f) => ! ($f['trashed'] ?? false)))]);
            }
            if (str_ends_with($path, '/copy')) {
                $this->copies++;
                if ($this->failCopy) return Http::response([], 503);
                $id = 'copy_'.$this->copies;
                $this->files[$id] = ['id' => $id, 'parents' => ['approved_folder'], 'mimeType' => 'application/pdf',
                    'appProperties' => $request['appProperties']];
                if ($this->timeoutCopy) { $this->timeoutCopy = false; throw new ConnectionException('synthetic ambiguous result'); }
                return Http::response(['id' => $id]);
            }
            $id = basename($path);
            if (isset($this->files[$id])) {
                if ($request->method() === 'PATCH') { $this->files[$id]['trashed'] = true; return Http::response(['id' => $id, 'trashed' => true]); }
                return Http::response([...$this->files[$id], 'parents' => $this->badParent ? ['another_folder'] : ['approved_folder']]);
            }
            throw new \RuntimeException('Unexpected Drive request '.$path);
        });
    }

    private function publish(?string $key = null): string
    {
        return app(GoogleDriveService::class)->publishApprovedCopy('approved_folder', $this->marker, $key ?? $this->key,
            'KK-001_DOC-1_v1_Evidence.pdf', 'original_history_file');
    }

    public function test_repeat_is_idempotent_and_new_version_replaces_only_the_managed_copy(): void
    {
        $this->assertSame('copy_1', $this->publish());
        $this->assertSame('copy_1', $this->publish());
        $this->assertSame(1, $this->copies);
        $this->assertSame('copy_2', $this->publish(hash('sha256', 'version-2')));
        $this->assertTrue($this->files['copy_1']['trashed']);
        $this->assertArrayNotHasKey('trashed', $this->files['copy_2']);
        Http::assertNotSent(fn ($r) => $r->method() === 'DELETE' || (str_contains($r->url(), '/original_history_file') && ! str_contains($r->url(), '/copy')));
    }

    public function test_copy_failure_preserves_old_snapshot_and_unknown_result_is_not_retried_blindly(): void
    {
        $this->publish();
        $this->failCopy = true;
        try { $this->publish(hash('sha256', 'version-2')); $this->fail(); } catch (\App\Exceptions\GeneratedDocumentDriveException) {}
        $this->assertArrayNotHasKey('trashed', $this->files['copy_1']);
        $this->failCopy = false;
        try { $this->publish(hash('sha256', 'version-2')); $this->fail(); } catch (\App\Exceptions\GeneratedDocumentDriveException) {}
        $this->assertSame(2, $this->copies);
    }

    public function test_timeout_after_copy_reconciles_by_marker_without_a_second_copy(): void
    {
        $this->timeoutCopy = true;
        try { $this->publish(); $this->fail(); } catch (ConnectionException) {}
        $this->assertSame('copy_1', $this->publish());
        $this->assertSame(1, $this->copies);
    }

    public function test_unverified_destination_cannot_trigger_old_copy_cleanup(): void
    {
        $this->publish();
        $this->badParent = true;
        try { $this->publish(hash('sha256', 'version-2')); $this->fail(); } catch (\App\Exceptions\GeneratedDocumentDriveException) {}
        Http::assertNotSent(fn ($r) => in_array($r->method(), ['PATCH', 'DELETE']));
        $this->assertArrayNotHasKey('trashed', $this->files['copy_1']);
    }

    public function test_incomplete_search_never_creates_or_removes_files(): void
    {
        $this->incomplete = true;
        try { $this->publish(); $this->fail(); } catch (\App\Exceptions\GeneratedDocumentDriveException) {}
        $this->assertSame(0, $this->copies);
        Http::assertNotSent(fn ($r) => $r->method() !== 'GET');
    }

    public function test_same_source_duplicate_is_reconciled_without_creating_a_third_copy(): void
    {
        $this->publish();
        $this->files['copy_duplicate'] = [...$this->files['copy_1'], 'id' => 'copy_duplicate'];
        $this->assertSame('copy_1', $this->publish());
        $this->assertTrue($this->files['copy_duplicate']['trashed']);
        $this->assertSame(1, $this->copies);
    }
}
