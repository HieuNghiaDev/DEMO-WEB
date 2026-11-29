<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('case_files', fn (Blueprint $table) => $table->json('document_match_profile')->nullable());
        Schema::create('case_document_patterns', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('source_case_id')->constrained('case_files')->restrictOnDelete();
            $table->foreignId('case_type_id')->constrained('case_types')->restrictOnDelete();
            $table->foreignId('created_by_employee_id')->constrained('employees')->restrictOnDelete();
            $table->string('name', 120);
            $table->json('profile');
            $table->json('items');
            $table->uuid('request_key');
            $table->string('request_hash', 64);
            $table->timestamps();
            $table->unique(['source_case_id', 'request_key']);
            $table->index('case_type_id');
        });
    }

    public function down(): void
    {
        throw new RuntimeException('Document pattern rollback requires a reviewed data-preserving plan.');
    }
};
