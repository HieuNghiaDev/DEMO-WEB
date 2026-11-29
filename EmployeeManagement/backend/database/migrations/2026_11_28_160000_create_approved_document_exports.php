<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('approved_document_exports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('case_document_id')->unique()->constrained()->restrictOnDelete();
            $table->string('status', 20)->default('pending')->index();
            $table->string('source_key', 64)->nullable();
            $table->string('external_file_id')->nullable();
            $table->timestamp('synced_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        // Contains synchronization evidence; rollback requires a separate retention review.
        throw new LogicException('Approved export records must be retained.');
    }
};
