<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('quick_history_entries', function (Blueprint $table): void {
            $table->string('drive_root_id', 160)->nullable();
            $table->string('drive_folder_id', 160)->nullable();
            $table->index(['drive_root_id', 'drive_folder_id', 'occurred_at'], 'quick_history_drive_customer_time');
        });
    }

    public function down(): void
    {
        throw new RuntimeException('Drive customer links must be preserved. Review and export records before any rollback.');
    }
};
