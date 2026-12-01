<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('drive_workspace_operations', function (Blueprint $table): void {
            $table->string('client_reference', 24)->nullable();
            $table->json('client_details')->nullable();
            $table->unique(['root_id', 'client_reference'], 'drive_v2_root_reference_unique');
        });
        Schema::create('drive_workspace_reference_counters', function (Blueprint $table): void {
            $table->id();
            $table->string('root_id', 160);
            $table->string('prefix', 2);
            $table->unsignedBigInteger('last_number')->default(0);
            $table->unique(['root_id', 'prefix'], 'drive_v2_root_prefix_unique');
        });
    }

    public function down(): void
    {
        throw new RuntimeException('Issued Drive references and customer snapshots require a data-preserving rollback.');
    }
};
