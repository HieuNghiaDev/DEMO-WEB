<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::transaction(function (): void {
            $admin = DB::table('roles')->where('name', 'admin')->value('id');
            if ($admin === null) return; // A future MainRoles::install grants the corrected baseline.
            DB::table('permissions')->insertOrIgnore([
                'name' => 'employee.reset_password', 'display_name' => '社員のパスワードを再設定',
                'created_at' => now(), 'updated_at' => now(),
            ]);
            $permission = DB::table('permissions')->where('name', 'employee.reset_password')->value('id');
            // Only the canonical Admin role; preserve every existing role, grant and user assignment.
            DB::table('role_permissions')->insertOrIgnore(['role_id' => $admin, 'permission_id' => $permission]);
        });
    }

    public function down(): void
    {
        throw new RuntimeException('Restored administrator capabilities require an explicit, reviewed rollback.');
    }
};
