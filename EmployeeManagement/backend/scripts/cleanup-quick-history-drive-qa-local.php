<?php

// Archive and remove only the synthetic record created by the 2026-12-01 browser check.
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

require dirname(__DIR__).'/vendor/autoload.php';
$app = require dirname(__DIR__).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
$connection = config('database.connections.mysql');
if (! app()->environment('local') || config('database.default') !== 'mysql'
    || ! in_array($connection['host'] ?? '', ['127.0.0.1', 'localhost'], true)
    || (string) ($connection['port'] ?? '') !== '3306' || ($connection['database'] ?? '') !== 'employee_management'
    || ! empty($connection['url']) || isset($connection['read']) || isset($connection['write'])) {
    fwrite(STDERR, "Stopped: expected the named local MySQL database.\n"); exit(2);
}
DB::transaction(function (): void {
    $query = DB::table('quick_history_entries')->where('author_id', 1)
        ->where('drive_root_id', '1IWvZ89x-8QgavyAdjqFUqPD8_2Sv98mv')
        ->where('drive_folder_id', '1YgjIu4bXdrwCbrTyETU_HO-k10QeW3sC')
        ->where('content', '【QA-QH-DRIVE-20261201-01】動作確認用。Drive顧客フォルダーへの紐づけと画面遷移を確認。');
    $entries = $query->lockForUpdate()->get();
    if ($entries->isEmpty()) { echo "No synthetic browser record remains.\n"; return; }
    if ($entries->count() !== 1) throw new RuntimeException('Ambiguous QA record.');
    $archive = 'qa/quick-history-drive-20261201.json';
    $disk = Storage::disk('local');
    if ($disk->exists($archive)) throw new RuntimeException('QA archive already exists; refusing to overwrite.');
    if (! $disk->put($archive, json_encode($entries->first(), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR))) {
        throw new RuntimeException('Could not preserve QA record before cleanup.');
    }
    if ((clone $query)->where('id', $entries->first()->id)->delete() !== 1) throw new RuntimeException('QA cleanup did not match exactly one row.');
    echo "Synthetic note archived and removed; no Drive changes.\n";
});
echo 'Remaining quick-history records: '.DB::table('quick_history_entries')->count()."\n";
