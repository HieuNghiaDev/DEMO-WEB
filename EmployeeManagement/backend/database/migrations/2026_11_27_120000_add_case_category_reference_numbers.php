<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('case_types', function (Blueprint $table): void {
            $table->string('reference_prefix', 2)->nullable();
        });
        Schema::create('case_reference_counters', function (Blueprint $table): void {
            $table->string('prefix', 2)->primary();
            $table->unsignedBigInteger('last_number')->default(0);
        });

        // Preserve existing type IDs, children, document rules and all historical case codes.
        foreach (['H' => '法テラス', 'R' => '労災', 'KT' => '交通事故', 'M' => '民事', 'K' => '刑事', 'Z' => '在留申請', 'T' => '通訳', 'KK' => '解雇'] as $prefix => $name) {
            $type = DB::table('case_types')->where('name', $name)->first();
            if ($type) {
                DB::table('case_types')->where('id', $type->id)->update(['reference_prefix' => $prefix, 'is_active' => true]);
            } else {
                DB::table('case_types')->insert(['name' => $name, 'parent_id' => null, 'reference_prefix' => $prefix,
                    'is_active' => true, 'sort_order' => 1000, 'created_at' => now(), 'updated_at' => now()]);
            }
            $last = 0;
            foreach (DB::table('case_files')->where('reference_number', 'like', $prefix.'-%')->pluck('reference_number') as $code) {
                if (preg_match('/^'.preg_quote($prefix, '/').'-(\d+)$/D', $code, $match)) $last = max($last, (int) $match[1]);
            }
            DB::table('case_reference_counters')->insert(['prefix' => $prefix, 'last_number' => $last]);
        }
    }

    public function down(): void
    {
        // Counters may already have issued customer-visible identifiers; never reset or reuse them.
        throw new RuntimeException('Case reference numbering requires a reviewed data-preserving rollback.');
    }
};
