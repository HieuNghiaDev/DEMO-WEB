<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('quick_history_entries', function (Blueprint $table): void {
            $table->id();
            $table->uuid('request_key')->unique();
            $table->foreignId('client_id')->nullable()->constrained()->nullOnDelete();
            // Preserve the access boundary after a linked client is removed.
            $table->boolean('client_linked');
            $table->string('client_name');
            $table->dateTime('occurred_at')->index();
            $table->text('content');
            $table->foreignId('author_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('author_name');
            $table->string('author_employee_code')->nullable();
            $table->timestamps();
            $table->index(['author_id', 'occurred_at']);
            $table->index(['client_id', 'occurred_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('quick_history_entries');
    }
};
