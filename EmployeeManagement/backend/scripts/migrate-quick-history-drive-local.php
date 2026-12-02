<?php

// This helper applies only the additive quick-history link migration on the named local database.
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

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
$before = DB::table('quick_history_entries')->count();
$exit = Artisan::call('migrate', ['--path' => 'database/migrations/2026_12_01_150000_link_quick_history_to_drive_customers.php', '--force' => true]);
echo Artisan::output();
if (DB::table('quick_history_entries')->count() !== $before) throw new RuntimeException('Existing history count changed.');
echo "Existing quick-history records preserved: {$before}\n";
exit($exit);
