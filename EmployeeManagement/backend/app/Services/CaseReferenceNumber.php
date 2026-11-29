<?php

namespace App\Services;

use App\Models\CaseFile;
use App\Models\CaseType;
use App\Models\Client;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class CaseReferenceNumber
{
    public const PREFIXES = ['H', 'R', 'KT', 'M', 'K', 'Z', 'T', 'KK'];

    public function apply(array &$data, Client $client): void
    {
        abort_unless(Schema::hasColumn('case_types', 'reference_prefix') && Schema::hasTable('case_reference_counters'),
            503, '案件番号の設定が必要です。管理者にお問い合わせください。');
        $type = CaseType::findOrFail($data['case_type_id']);
        $seen = [];
        while ($type && ! in_array($type->reference_prefix, self::PREFIXES, true)) {
            if (isset($seen[$type->id])) return;
            $seen[$type->id] = true;
            $type = $type->parent;
        }
        if (! $type) return; // Legacy/custom categories keep their existing create contract.

        // The counter lock is held until the enclosing client/case/audit transaction commits.
        if (DB::transactionLevel() === 0) throw new \LogicException('Case numbering requires a transaction.');
        $counter = DB::table('case_reference_counters')->where('prefix', $type->reference_prefix)->lockForUpdate()->first();
        abort_unless($counter, 503, '案件番号の設定が必要です。管理者にお問い合わせください。');
        $number = (int) $counter->last_number;
        do {
            if ($number >= PHP_INT_MAX) throw ValidationException::withMessages(['case_type_id' => '案件番号の上限に達しました。']);
            $reference = $type->reference_prefix.'-'.str_pad((string) ++$number, 3, '0', STR_PAD_LEFT);
        } while (CaseFile::withTrashed()->where('reference_number', $reference)->exists());
        DB::table('case_reference_counters')->where('prefix', $type->reference_prefix)->update(['last_number' => $number]);
        $data['reference_number'] = $reference;
        $data['title'] = $reference.' '.Str::substr(trim($client->name), 0, 255 - mb_strlen($reference) - 1);
    }
}
