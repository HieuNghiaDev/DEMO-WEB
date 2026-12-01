<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

final class DriveWorkspaceOperation extends Model
{
    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['before' => 'array', 'result' => 'array', 'client_details' => 'array'];
    }
}
