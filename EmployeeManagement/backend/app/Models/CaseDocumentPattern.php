<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CaseDocumentPattern extends Model
{
    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['profile' => 'array', 'items' => 'array'];
    }

    public function sourceCase(): BelongsTo
    {
        return $this->belongsTo(CaseFile::class, 'source_case_id');
    }
}
