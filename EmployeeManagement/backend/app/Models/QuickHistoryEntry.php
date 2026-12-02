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
            $visible->where(fn ($manual) => $manual->where('client_linked', false)->whereNull('drive_folder_id'));
            if ($user->hasPermission('case.view')) {
                $visible->orWhereIn('client_id', CaseAccessService::clientsVisibleTo(Client::query(), $user)->select('clients.id'));
                $root = trim((string) config('services.drive_workspace_v2.root_folder_id'));
                if ($user->is_active && $user->employee?->status === 'active'
                    && config('services.drive_workspace_v2.enabled') && $root !== '') {
                    $visible->orWhere(fn ($drive) => $drive->where('drive_root_id', $root)->whereNotNull('drive_folder_id'));
                }
            }
        });
    }
}
