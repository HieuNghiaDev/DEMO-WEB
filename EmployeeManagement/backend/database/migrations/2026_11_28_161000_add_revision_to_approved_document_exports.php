<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('approved_document_exports', function (Blueprint $table) {
            $table->unsignedBigInteger('revision')->default(0);
        });
    }

    public function down(): void
    {
        throw new LogicException('Approved export revisions must be retained.');
    }
};
