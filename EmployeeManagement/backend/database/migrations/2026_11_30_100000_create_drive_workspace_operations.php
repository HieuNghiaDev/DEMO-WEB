<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('drive_workspace_operations', function (Blueprint $table) {
            $table->id();
            $table->string('root_id', 160);
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('actor_name');
            $table->uuid('request_key');
            $table->string('action', 32);
            $table->string('target_id', 160);
            $table->char('input_hash', 64);
            $table->char('marker', 64)->unique();
            $table->string('status', 16);
            $table->json('before')->nullable();
            $table->json('result')->nullable();
            $table->timestamps();
            $table->unique(['root_id', 'request_key'], 'drive_v2_root_request_unique');
            $table->index(['root_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('drive_workspace_operations');
    }
};
