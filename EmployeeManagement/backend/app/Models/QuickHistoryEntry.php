<?php

namespace App\Models;

use App\Services\CaseAccessService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class QuickHistoryEntry extends Model
{
    protected $guarded = ['id'];

    protected $hidden = ['request_key', 'updated_at'];

    protected function casts(): array
    {
        return ['client_linked' => 'boolean', 'occurred_at' => 'datetime'];
    }

    public function scopeVisibleTo(Builder $query, User $user): Builder
    {
        return $query->where(function (Builder $visible) use ($user): void {
            $visible->where('client_linked', false);
            if ($user->hasPermission('case.view')) {
                $visible->orWhereIn('client_id', CaseAccessService::clientsVisibleTo(Client::query(), $user)->select('clients.id'));
            }
        });
    }
}
