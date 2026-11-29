<?php

namespace Tests\Feature;

use App\Jobs\SyncApprovedDocument;
use App\Models\{CaseDocument, CaseFile, CaseTask, CaseTaskSubmission, Client, ExternalStorageLocation, ReceivedDocument, User};
use App\Services\{ApprovedDocumentExportService, GoogleDriveService};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\{DB, Http, Queue, Storage};
use Mockery;
use Tests\Support\LegacyRbacFixtureSeeder;
use Tests\TestCase;

class ApprovedDocumentExportTest extends TestCase
{
    use RefreshDatabase;

    private CaseFile $case;
    private CaseDocument $document;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame('sqlite', config('database.default'));
        $this->assertSame(':memory:', config('database.connections.sqlite.database'));
        Http::preventStrayRequests();
        Queue::fake();
        Storage::fake('local');
        $client = Client::create(['name' => 'Synthetic approved projection']);
        $this->case = CaseFile::create(['client_id' => $client->id, 'title' => 'Synthetic case', 'reference_number' => 'KK-999', 'status' => 'active']);
        $this->document = $this->case->documents()->create(['title' => 'Synthetic evidence', 'category' => '追加資料', 'status' => 'not_requested', 'necessity_status' => 'required']);
        ExternalStorageLocation::create(['provider' => 'google_drive', 'entity_type' => 'case_file', 'entity_id' => $this->case->id,
            'location_type' => 'approved_documents_folder', 'external_folder_id' => 'approved_folder',
            'external_url' => 'https://drive.google.com/drive/folders/approved_folder', 'display_name' => '確認済み資料']);
    }

    private function received(int $version, string $status = 'approved', string $provider = 'upload'): ReceivedDocument
    {
        $path = 'case-received-documents/'.$this->case->id.'/synthetic-'.$version.'.pdf';
        Storage::disk('local')->put($path, "%PDF-1.4\nSynthetic {$version}\n%%EOF");
        $file = ReceivedDocument::create(['case_file_id' => $this->case->id, 'title' => 'Synthetic.pdf', 'original_filename' => 'Synthetic.pdf',
            'storage_type' => $provider, 'storage_path' => $provider === 'upload' ? $path : null,
            'external_url' => $provider === 'google_drive' ? 'https://drive.google.com/file/d/source_'.$version.'/view' : 'https://example.test/file',
            'version' => $version, 'review_status' => $status, 'reviewed_at' => $status === 'pending_review' ? null : now()]);
        $this->document->receivedDocuments()->attach($file->id);
        return $file;
    }

    public function test_only_highest_approved_version_is_published_and_history_is_untouched(): void
    {
        $old = $this->received(1);
        $latest = $this->received(2);
        $this->received(3, 'rejected');
        $this->received(4, 'pending_review');
        $drive = Mockery::mock(GoogleDriveService::class);
        $drive->shouldReceive('publishApprovedCopy')->once()->with('approved_folder', Mockery::type('string'), Mockery::type('string'),
            'KK-999_DOC-'.$this->document->id.'_v2_Synthetic.pdf', null, Mockery::on(fn ($bytes) => str_contains($bytes, 'Synthetic 2')), 'application/pdf')->andReturn('published_v2');
        $this->app->instance(GoogleDriveService::class, $drive);
        ApprovedDocumentExportService::request($this->document->id);
        app(ApprovedDocumentExportService::class)->sync($this->document->id);
        $this->assertDatabaseHas('approved_document_exports', ['status' => 'synced', 'external_file_id' => 'published_v2']);
        $this->assertDatabaseCount('received_documents', 4);
        Storage::disk('local')->assertExists($old->storage_path);
        Storage::disk('local')->assertExists($latest->storage_path);
        $this->assertSame('approved', $old->fresh()->review_status);
    }

    public function test_drive_source_is_copied_without_downloading_and_current_reference_is_used_once(): void
    {
        $file = $this->received(1, 'approved', 'google_drive');
        $file->update(['original_filename' => 'CASE-54_DOC-1162_v1_Invoice.pdf']);
        $drive = Mockery::mock(GoogleDriveService::class);
        $drive->shouldReceive('publishApprovedCopy')->once()->with('approved_folder', Mockery::type('string'), Mockery::type('string'),
            'KK-999_DOC-'.$this->document->id.'_v1_Invoice.pdf', 'source_1', null, null)->andReturn('copy_one');
        $this->app->instance(GoogleDriveService::class, $drive);
        ApprovedDocumentExportService::request($this->document->id);
        app(ApprovedDocumentExportService::class)->sync($this->document->id);
        $this->assertDatabaseHas('approved_document_exports', ['status' => 'synced']);
    }

    public function test_failure_is_retryable_and_does_not_undo_approval_or_clear_previous_copy(): void
    {
        $file = $this->received(1);
        ApprovedDocumentExportService::request($this->document->id);
        DB::table('approved_document_exports')->update(['external_file_id' => 'previous_copy']);
        $drive = Mockery::mock(GoogleDriveService::class);
        $drive->shouldReceive('publishApprovedCopy')->once()->andThrow(new \RuntimeException('private provider message'));
        $this->app->instance(GoogleDriveService::class, $drive);
        try { app(ApprovedDocumentExportService::class)->sync($this->document->id); $this->fail('Must fail safely'); }
        catch (\RuntimeException $error) { $this->assertStringNotContainsString('private', $error->getMessage()); }
        $this->assertDatabaseHas('approved_document_exports', ['status' => 'failed', 'external_file_id' => 'previous_copy']);
        $this->assertSame('approved', $file->fresh()->review_status);
    }

    public function test_pending_only_does_not_create_drive_files(): void
    {
        $this->received(1, 'pending_review');
        ApprovedDocumentExportService::request($this->document->id);
        app(ApprovedDocumentExportService::class)->sync($this->document->id);
        $this->assertDatabaseHas('approved_document_exports', ['status' => 'empty', 'external_file_id' => null]);
        Http::assertNothingSent();
    }

    public function test_external_links_are_not_fetched_or_silently_substituted_with_an_older_version(): void
    {
        $this->received(1);
        $this->received(2, 'approved', 'external_link');
        ApprovedDocumentExportService::request($this->document->id);
        try { app(ApprovedDocumentExportService::class)->sync($this->document->id); $this->fail('Unsupported source'); }
        catch (\RuntimeException) {}
        $this->assertDatabaseHas('approved_document_exports', ['status' => 'failed']);
        Http::assertNothingSent();
    }

    public function test_read_is_side_effect_free_staff_cannot_sync_and_input_cannot_forge_approval(): void
    {
        $this->seed(LegacyRbacFixtureSeeder::class);
        $staff = User::factory()->withRole('level_2')->create();
        $url = '/api/case-files/'.$this->case->id.'/approved-documents';
        $this->actingAs($staff, 'sanctum')->getJson($url)->assertOk()->assertJsonPath('can_sync', false);
        $this->postJson($url.'/sync', [])->assertForbidden();
        $manager = User::factory()->withRole('level_4')->create();
        $this->actingAs($manager, 'sanctum')->postJson($url.'/sync', ['review_status' => 'approved'])->assertUnprocessable();
        $this->assertDatabaseCount('approved_document_exports', 0);
        Http::assertNothingSent();
    }

    public function test_sync_request_creates_only_outbox_and_does_not_change_business_states(): void
    {
        $this->seed(LegacyRbacFixtureSeeder::class);
        $manager = User::factory()->withRole('level_4')->create();
        $file = $this->received(1, 'pending_review');
        $this->actingAs($manager, 'sanctum')->postJson('/api/case-files/'.$this->case->id.'/approved-documents/sync', [])->assertStatus(202);
        $this->assertDatabaseHas('approved_document_exports', ['case_document_id' => $this->document->id, 'status' => 'pending']);
        $this->assertSame('pending_review', $file->fresh()->review_status);
        Http::assertNothingSent();
    }

    public function test_approval_schedule_rolled_back_with_business_transaction(): void
    {
        try {
            DB::transaction(function () { ApprovedDocumentExportService::request($this->document->id); throw new \RuntimeException('rollback'); });
        } catch (\RuntimeException) {}
        $this->assertDatabaseCount('approved_document_exports', 0);
        Queue::assertNothingPushed();
    }

    public function test_successful_standalone_review_schedules_export_without_synchronous_drive_io(): void
    {
        $this->seed(LegacyRbacFixtureSeeder::class);
        $manager = User::factory()->withRole('level_4')->create();
        $file = $this->received(1, 'pending_review');
        $this->document->update(['review_status' => 'reviewing', 'collection_status' => 'received']);
        $this->actingAs($manager, 'sanctum')->postJson('/api/case-files/'.$this->case->id.'/document-collection/'.$this->document->id.'/file-review',
            ['source' => 'received', 'file_id' => $file->id, 'action' => 'confirm'])->assertOk();
        $this->assertSame('approved', $file->fresh()->review_status);
        $this->assertDatabaseHas('approved_document_exports', ['case_document_id' => $this->document->id, 'status' => 'pending']);
        Http::assertNothingSent();
    }

    public function test_new_approval_during_provider_io_cannot_be_overwritten_by_an_old_worker(): void
    {
        $this->received(1);
        $drive = Mockery::mock(GoogleDriveService::class);
        $drive->shouldReceive('publishApprovedCopy')->once()->andReturnUsing(function () {
            // A concurrent business commit queues a newer projection while the old copy is in flight.
            ApprovedDocumentExportService::request($this->document->id);
            return 'old_worker_copy';
        });
        $this->app->instance(GoogleDriveService::class, $drive);
        ApprovedDocumentExportService::request($this->document->id);
        app(ApprovedDocumentExportService::class)->sync($this->document->id);
        $this->assertDatabaseHas('approved_document_exports', ['case_document_id' => $this->document->id,
            'revision' => 2, 'status' => 'pending', 'external_file_id' => null]);
    }
}
