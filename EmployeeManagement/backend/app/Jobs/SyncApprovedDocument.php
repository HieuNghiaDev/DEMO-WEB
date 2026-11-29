<?php

namespace App\Jobs;

use App\Services\ApprovedDocumentExportService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

class SyncApprovedDocument implements ShouldQueue
{
    use Queueable;

    public int $tries = 4;
    public int $timeout = 70;

    public function __construct(public int $documentId)
    {
        $this->onConnection('database')->onQueue('approved-documents');
    }

    public function backoff(): array
    {
        return [30, 120, 600];
    }

    public function handle(ApprovedDocumentExportService $exports): void
    {
        $exports->sync($this->documentId);
    }
}
