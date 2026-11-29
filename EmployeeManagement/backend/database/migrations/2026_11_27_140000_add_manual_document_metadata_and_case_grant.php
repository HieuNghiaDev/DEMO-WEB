<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('case_documents', function (Blueprint $table): void {
            $table->string('document_code', 64)->nullable();
            $table->text('description')->nullable();
            $table->unique(['case_file_id', 'document_code'], 'case_documents_case_manual_code_unique');
        });
        Schema::table('case_operational_grants', function (Blueprint $table): void {
            $table->boolean('add_documents')->default(false);
        });
    }

    public function down(): void
    {
        throw new RuntimeException('Manual document metadata and grants require a reviewed data-preserving rollback.');
    }
};
