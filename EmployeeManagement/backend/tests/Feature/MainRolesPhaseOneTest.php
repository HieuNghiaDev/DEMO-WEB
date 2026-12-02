<?php

namespace Tests\Feature;

use App\Models\ApprovalRequest;
use App\Models\CaseType;
use App\Models\DocumentType;
use App\Models\EmployeeTask;
use App\Models\Office;
use App\Models\Role;
use App\Models\User;
use App\Services\Administration\AccountActivationService;
use App\Services\Administration\MainRoles;
use App\Services\Administration\Totp;
use Illuminate\Support\Facades\DB;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\TestWith;
use Tests\Support\B21\B21TestCase;

class MainRolesPhaseOneTest extends B21TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        MainRoles::install();
    }

    public static function roles(): array
    {
        return array_combine(MainRoles::NAMES, array_map(fn ($name) => [$name], MainRoles::NAMES));
    }

    private function account(string $role, string $label = 'subject'): User
    {
        $user = $this->fixtureUser("p1-{$role}-{$label}", []);
        // Fixture only. The application grants the first admin through the guarded local operation.
        DB::table('user_roles')->where('user_id', $user->id)->delete();
        DB::table('user_roles')->insert(['user_id' => $user->id, 'role_id' => $this->role($role)->id]);
        return $user->fresh();
    }

    private function role(string $role): Role
    {
        return Role::where('name', $role)->sole();
    }

    public function test_admin_can_reset_staff_password_using_real_login_step_up_and_forced_change(): void
    {
        $admin = $this->account('admin', 'password-reset');
        $staff = $this->account('staff', 'password-reset');
        $staff->createToken('synthetic-old-staff-session');
        $secret = $this->loginAs($admin, true);
        $this->assertTrue($admin->hasPermission('employee.reset_password'));
        foreach (['lawyer', 'legal_assistant', 'staff', 'part_time'] as $name) {
            $this->assertNotContains('employee.reset_password', MainRoles::baseline($name));
        }
        $this->getJson('/api/me')->assertOk()->assertJsonFragment(['employee.reset_password']);
        $endpoint = '/api/employees/'.$staff->employee_id.'/password-reset';
        $this->putJson($endpoint)->assertForbidden();
        $this->travel(31)->seconds();
        $this->postJson('/api/mfa/step-up', ['password' => self::SYNTHETIC_PASSWORD,
            'otp' => app(Totp::class)->code($secret, now()->timestamp), 'action' => 'employee.reset_password',
            'scope' => ['user_id' => $staff->id, 'employee_id' => $staff->employee_id]])->assertOk();
        $temporary = $this->putJson($endpoint)->assertOk()->assertHeader('Cache-Control', 'no-store, private')->json('temporary_password');
        $this->assertTrue($staff->fresh()->must_change_password);
        $this->assertSame(0, $staff->tokens()->count());
        $this->putJson($endpoint)->assertForbidden(); // The fresh proof is single use.
        $this->app['auth']->forgetGuards(); $this->flushHeaders();
        $login = $this->postJson('/api/login', ['email' => $staff->email, 'password' => $temporary])->assertOk();
        $this->withToken($login->json('token'))->getJson('/api/organization')->assertForbidden();
        $this->putJson('/api/password', ['current_password' => $temporary,
            'password' => 'SyntheticNew!Password-2026', 'password_confirmation' => 'SyntheticNew!Password-2026'])->assertOk();
        $this->assertFalse($staff->fresh()->must_change_password);
        $this->app['auth']->forgetGuards(); $this->flushHeaders();
        $this->postJson('/api/login', ['email' => $staff->email, 'password' => 'SyntheticNew!Password-2026'])->assertOk();
    }

    public function test_existing_admin_permission_migration_adds_only_reset_grant_and_is_repeatable(): void
    {
        $admin = $this->role('admin');
        $permission = DB::table('permissions')->where('name', 'employee.reset_password')->value('id');
        DB::table('role_permissions')->where('role_id', $admin->id)->where('permission_id', $permission)->delete();
        $before = DB::table('role_permissions')->orderBy('role_id')->orderBy('permission_id')->get()->toArray();
        $users = DB::table('user_roles')->orderBy('user_id')->orderBy('role_id')->get()->toArray();
        $migration = require database_path('migrations/2026_12_02_100000_restore_admin_password_reset_permission.php');
        $migration->up(); $migration->up();
        $this->assertSame(1, DB::table('role_permissions')->where('role_id', $admin->id)->where('permission_id', $permission)->count());
        $after = DB::table('role_permissions')->whereNot(fn ($q) => $q->where('role_id', $admin->id)->where('permission_id', $permission))
            ->orderBy('role_id')->orderBy('permission_id')->get()->toArray();
        $this->assertEquals($before, $after);
        $this->assertEquals($users, DB::table('user_roles')->orderBy('user_id')->orderBy('role_id')->get()->toArray());
        MainRoles::install(); // Corrected grants remain compatible with the role installer.
    }

    private function loginAs(User $user, bool $mfa): ?string
    {
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $login = ['email' => $user->email, 'password' => self::SYNTHETIC_PASSWORD];
        $response = $this->postJson('/api/login', $login);
        $secret = null;
        if ($mfa) {
            if ($user->hasRole('admin')) {
                $challenge = $response->assertStatus(202)->assertJsonMissingPath('token')
                    ->assertJsonPath('purpose', 'login_enroll')->json('challenge');
            } else {
                $token = $response->assertOk()->assertJsonPath('authentication.requires_mfa', false)->json('token');
                $this->app['auth']->forgetGuards();
                $challenge = $this->withToken($token)->postJson('/api/mfa/enrollment/opt-in', ['password' => self::SYNTHETIC_PASSWORD])
                    ->assertOk()->assertJsonPath('purpose', 'opt_in_enroll')->json('challenge');
                $this->flushHeaders();
                $this->app['auth']->forgetGuards();
            }
            $secret = $this->postJson('/api/mfa/enrollment/start', compact('challenge'))->assertOk()->json('secret');
            $totp = app(Totp::class);
            $this->postJson('/api/mfa/enrollment/confirm', ['challenge' => $challenge,
                'otp' => $totp->code($secret, now()->timestamp)])->assertOk();
            $challenge = $this->postJson('/api/login', $login)->assertStatus(202)->assertJsonMissingPath('token')
                ->assertJsonPath('purpose', 'login_mfa')->json('challenge');
            $this->travel(31)->seconds();
            $response = $this->postJson('/api/mfa/login', ['challenge' => $challenge,
                'otp' => $totp->code($secret, now()->timestamp)]);
        }
        $token = $response->assertOk()->assertJsonPath('user.id', $user->id)
            ->assertJsonPath('authentication.requires_mfa', $mfa)->json('token');
        $this->app['auth']->forgetGuards();
        $this->withToken($token);
        return $secret;
    }

    private function pendingMfaPasswordReset(): array
    {
        $staff = $this->account('staff', 'mfa-reset');
        $staffSecret = $this->loginAs($staff, true);
        $mfa = DB::table('account_mfa')->where('user_id', $staff->id)->first();
        $codes = DB::table('mfa_recovery_codes')->where('user_id', $staff->id)->get()->toArray();
        $admin = $this->account('admin', 'mfa-reset');
        $adminSecret = $this->loginAs($admin, true);
        $this->travel(31)->seconds();
        $this->postJson('/api/mfa/step-up', ['password' => self::SYNTHETIC_PASSWORD,
            'otp' => app(Totp::class)->code($adminSecret, now()->timestamp), 'action' => 'employee.reset_password',
            'scope' => ['user_id' => $staff->id, 'employee_id' => $staff->employee_id]])->assertOk();
        $temporary = $this->putJson('/api/employees/'.$staff->employee_id.'/password-reset')->assertOk()->json('temporary_password');
        $this->assertSame(0, $staff->tokens()->count());
        $this->app['auth']->forgetGuards(); $this->flushHeaders();
        $login = $this->postJson('/api/login', ['email' => $staff->email, 'password' => $temporary, 'remember' => true])
            ->assertStatus(202)->assertJsonPath('purpose', 'password_reset_mfa')->assertJsonMissingPath('token')->assertJsonMissingPath('user');
        return [$staff, $staffSecret, $temporary, $login->json('challenge'), $mfa, $codes];
    }

    public function test_mfa_employee_reset_requires_existing_otp_and_changes_password_without_issuing_session_or_rotating_mfa(): void
    {
        [$staff, $secret, $temporary, $challenge, $beforeMfa, $beforeCodes] = $this->pendingMfaPasswordReset();
        $this->getJson('/api/organization')->assertUnauthorized();
        $this->postJson('/api/mfa/login', ['challenge' => $challenge, 'otp' => app(Totp::class)->code($secret, now()->timestamp)])->assertUnprocessable();
        $payload = ['challenge' => $challenge, 'otp' => app(Totp::class)->code($secret, now()->timestamp),
            'password' => 'SyntheticNew!Password-2026', 'password_confirmation' => 'SyntheticNew!Password-2026'];
        $this->postJson('/api/mfa/password-reset/complete?challenge='.$challenge, $payload)->assertUnprocessable();
        $this->withToken('synthetic-foreign-token')->postJson('/api/mfa/password-reset/complete', $payload)->assertForbidden();
        $this->flushHeaders(); $this->app['auth']->forgetGuards();
        $this->postJson('/api/mfa/password-reset/complete', [...$payload, 'recovery_code' => str_repeat('a', 32)])->assertUnprocessable();
        $this->postJson('/api/mfa/password-reset/complete', [...$payload, 'password_confirmation' => 'Mismatch!Password123'])->assertUnprocessable();
        $this->travel(61)->seconds(); // Exercise factor verification after the HTTP validation-rate window.
        $payload['otp'] = app(Totp::class)->code($secret, now()->timestamp);
        $wrong = '000000';
        while (app(Totp::class)->matchingStep($secret, $wrong, now()->timestamp, -1) !== null) $wrong = str_pad((string) ((int) $wrong + 1), 6, '0', STR_PAD_LEFT);
        $this->postJson('/api/mfa/password-reset/complete', [...$payload, 'otp' => $wrong])->assertUnprocessable();
        $this->assertTrue($staff->fresh()->must_change_password);
        $this->assertTrue(\Illuminate\Support\Facades\Hash::check($temporary, $staff->fresh()->password));
        $this->postJson('/api/mfa/password-reset/complete', $payload)->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('password_reset_complete', true)->assertJsonPath('reauthentication_required', true)->assertJsonMissingPath('token')->assertJsonMissingPath('user');
        $this->assertSame(0, $staff->tokens()->count());
        $this->assertFalse($staff->fresh()->must_change_password);
        $afterMfa = DB::table('account_mfa')->where('user_id', $staff->id)->first();
        $this->assertSame($beforeMfa->secret_ciphertext, $afterMfa->secret_ciphertext);
        $this->assertSame($beforeMfa->version, $afterMfa->version);
        $this->assertEquals($beforeCodes, DB::table('mfa_recovery_codes')->where('user_id', $staff->id)->get()->toArray());
        $this->postJson('/api/mfa/password-reset/complete', $payload)->assertUnprocessable();
        $this->postJson('/api/login', ['email' => $staff->email, 'password' => $temporary])->assertUnprocessable();
        $login = $this->postJson('/api/login', ['email' => $staff->email, 'password' => $payload['password']])->assertStatus(202)->assertJsonPath('purpose', 'login_mfa');
        $this->postJson('/api/mfa/password-reset/complete', [...$payload, 'challenge' => $login->json('challenge')])->assertUnprocessable();
        $this->travel(31)->seconds();
        $token = $this->postJson('/api/mfa/login', ['challenge' => $login->json('challenge'), 'otp' => app(Totp::class)->code($secret, now()->timestamp)])
            ->assertOk()->assertJsonPath('authentication.requires_mfa', true)->json('token');
        $this->withToken($token)->getJson('/api/organization')->assertOk();
        $audit = DB::table('security_audit_logs')->get()->toJson();
        foreach ([$temporary, $payload['password'], $secret, $challenge] as $sensitive) $this->assertStringNotContainsString($sensitive, $audit);
    }

    public function test_mfa_password_reset_challenge_and_handover_expiry_cannot_change_password(): void
    {
        [$staff, $secret, $temporary, $challenge] = $this->pendingMfaPasswordReset();
        $hash = $staff->fresh()->password;
        $this->travel(6)->minutes();
        $payload = ['challenge' => $challenge, 'otp' => app(Totp::class)->code($secret, now()->timestamp),
            'password' => 'SyntheticNew!Password-2026', 'password_confirmation' => 'SyntheticNew!Password-2026'];
        $this->postJson('/api/mfa/password-reset/complete', $payload)->assertUnprocessable();
        $this->travel(8)->minutes();
        $next = $this->postJson('/api/login', ['email' => $staff->email, 'password' => $temporary])->assertStatus(202)->json('challenge');
        $this->travel(2)->minutes();
        $this->postJson('/api/mfa/password-reset/complete', [...$payload, 'challenge' => $next, 'otp' => app(Totp::class)->code($secret, now()->timestamp)])->assertUnprocessable();
        $this->assertSame($hash, $staff->fresh()->password);
        $this->assertTrue($staff->fresh()->must_change_password);
        $this->assertSame(0, $staff->tokens()->count());
    }

    public function test_mfa_password_reset_audit_failure_rolls_back_password_otp_and_handover(): void
    {
        [$staff, $secret, , $challenge] = $this->pendingMfaPasswordReset();
        $hash = $staff->fresh()->password;
        $step = DB::table('account_mfa')->where('user_id', $staff->id)->value('last_step');
        \Illuminate\Support\Facades\Schema::drop('security_audit_logs'); // Fault injection on SQLite RAM only.
        $this->postJson('/api/mfa/password-reset/complete', ['challenge' => $challenge,
            'otp' => app(Totp::class)->code($secret, now()->timestamp), 'password' => 'SyntheticNew!Password-2026',
            'password_confirmation' => 'SyntheticNew!Password-2026'])->assertStatus(500);
        $this->assertSame($hash, $staff->fresh()->password);
        $this->assertSame($step, DB::table('account_mfa')->where('user_id', $staff->id)->value('last_step'));
        $this->assertNull(DB::table('account_action_tokens')->where('user_id', $staff->id)->where('purpose', 'password_reset_handover')->sole()->used_at);
    }

    public function test_mfa_password_reset_stale_identity_is_rejected_without_changing_credentials(): void
    {
        [$staff, $secret, , $challenge] = $this->pendingMfaPasswordReset();
        $hash = $staff->fresh()->password;
        $staff->fresh()->forceFill(['email' => 'changed-identity@example.test'])->save();
        $this->postJson('/api/mfa/password-reset/complete', ['challenge' => $challenge,
            'otp' => app(Totp::class)->code($secret, now()->timestamp), 'password' => 'SyntheticNew!Password-2026',
            'password_confirmation' => 'SyntheticNew!Password-2026'])->assertUnprocessable();
        $this->assertSame($hash, $staff->fresh()->password);
        $this->assertTrue($staff->fresh()->must_change_password);
        $this->assertSame(0, $staff->tokens()->count());
        $this->assertNull(DB::table('account_action_tokens')->where('user_id', $staff->id)->where('purpose', 'password_reset_handover')->sole()->used_at);
    }

    #[DataProvider('roles')]
    public function test_role_login_and_operational_boundaries(string $role): void
    {
        $actor = $this->account($role);
        $partTime = $role === 'part_time';
        $professional = in_array($role, ['admin', 'lawyer', 'legal_assistant'], true);
        $canClose = in_array($role, ['admin', 'lawyer'], true);
        $canManageRoles = in_array($role, ['admin', 'legal_assistant', 'staff'], true);
        $case = $this->matter();
        $case->forceFill(['is_confidential' => false, 'reference_number' => 'C-001'])->save();
        $other = $this->matter();
        $other->forceFill(['is_confidential' => false])->save();
        $caseType = CaseType::create(['name' => 'Synthetic P1', 'is_active' => true]);
        $this->loginAs($actor, $role === 'admin');

        $this->getJson('/api/me')->assertOk()->assertJsonPath('user.role_names', [$role]);
        $this->getJson('/api/mfa/settings')->assertOk()
            ->assertJsonPath('required', $role === 'admin')->assertJsonPath('enabled', $role === 'admin');
        $this->getJson('/api/attendances/my-timeline')->assertOk();
        $this->getJson('/api/internal-chat/messages')->assertOk();
        $this->getJson('/api/notifications/center')->assertOk();
        $this->getJson('/api/my/tasks')->assertOk();
        $ownTask = EmployeeTask::create(['employee_id' => $actor->employee_id, 'title' => 'Assigned task',
            'assigned_by' => $actor->id, 'duration_minutes' => 30, 'status' => 'in_progress']);
        $this->patchJson("/api/tasks/{$ownTask->id}/status", ['status' => 'completed'])->assertOk()
            ->assertJsonPath('task.status', 'completed');
        $this->assertSame($canManageRoles, $actor->hasPermission('employee.manage_roles'));
        $this->assertSame($role === 'admin', $actor->hasPermission('settings.manage'));

        $this->getJson("/api/case-files/{$case->id}")->assertStatus($partTime ? 404 : 200);
        if ($partTime) {
            DB::table('case_memberships')->insert([
                'case_file_id' => $case->id, 'user_id' => $actor->id, 'employee_id' => $actor->employee_id,
                'can_read' => true, 'can_write' => true, 'can_read_confidential' => false,
                'expires_at' => now()->addDay(),
            ]);
            $this->getJson("/api/case-files/{$case->id}")->assertOk();
            $this->getJson("/api/case-files/{$other->id}")->assertNotFound();
            $this->getJson('/api/visa-progress')->assertForbidden();
        }
        $this->postJson('/api/case-files', ['classification' => 'normal', 'title' => 'Synthetic new case',
            'client_id' => $case->client_id, 'case_type_id' => $caseType->id])->assertStatus($partTime ? 403 : 201);
        $this->putJson("/api/case-files/{$case->id}", ['title' => 'Synthetic edited case'])->assertStatus($partTime ? 403 : 200);
        $this->putJson("/api/case-files/{$case->id}", ['status' => 'closed'])->assertStatus($canClose ? 200 : 403);
        $this->getJson("/api/case-files/{$case->id}/documents")->assertOk();
        $this->postJson("/api/case-files/{$case->id}/documents", ['title' => 'Synthetic document', 'category' => 'required',
            'file_url' => 'https://example.test/synthetic.pdf'])->assertStatus($professional ? 201 : 403);
        $document = $case->documents()->create(['title' => 'Existing document', 'category' => 'required',
            'assigned_employee_id' => $actor->employee_id]);
        $this->patchJson("/api/case-files/{$case->id}/documents/{$document->id}", ['title' => 'Updated document'])
            ->assertStatus($professional ? 200 : 403);
        Storage::fake('local');
        $this->post("/api/case-files/{$case->id}/document-collection/{$document->id}/received-documents", [
            'title' => 'Uploaded document', 'storage_type' => 'upload',
            'file' => UploadedFile::fake()->createWithContent('evidence.pdf', "%PDF-1.4\n% Synthetic evidence\n%%EOF"),
        ], ['Accept' => 'application/json'])->assertStatus($professional ? 201 : 403);
        $this->postJson("/api/case-files/{$case->id}/case-tasks", ['title' => 'Synthetic task'])
            ->assertStatus($professional ? 201 : 403);
        $approval = ApprovalRequest::create(['action_type' => 'ordinary_review', 'status' => 'pending',
            'payload' => ['case_file_id' => $case->id]]);
        $this->patchJson("/api/approvals/{$approval->id}/approve")->assertStatus($professional ? 200 : 403);
        $this->getJson("/api/case-files/{$case->id}/interpretation-requests")->assertStatus($professional ? 200 : 403);
        $this->postJson('/api/ai/chat', [])->assertStatus($partTime ? 403 : 422);
    }

    #[TestWith(['staff'])]
    #[TestWith(['legal_assistant'])]
    public function test_manager_can_map_an_account_with_exact_mfa_and_preserve_specialist_grants(string $newRole): void
    {
        $admin = $this->account('admin');
        $target = $this->fixtureLegacy('p1-unmapped', 'level_2', 'employee');
        $specialist = Role::create(['name' => 'interpretation_coordinator_local', 'display_name' => 'Coordinator']);
        $target->roles()->attach($specialist->id);
        $secret = $this->loginAs($admin, true);
        $options = $this->getJson('/api/organization')->assertOk()->json('available_roles');
        $this->assertSame(MainRoles::NAMES, array_column($options, 'name'));
        $url = "/api/employees/{$target->employee_id}/roles";
        $role = $this->role($newRole);
        $this->putJson($url, ['role_ids' => [$role->id]])->assertForbidden();
        $this->travel(31)->seconds();
        $this->postJson('/api/mfa/step-up', ['action' => 'role.assign',
            'scope' => ['user_id' => $target->id, 'role_id' => $role->id],
            'password' => self::SYNTHETIC_PASSWORD, 'otp' => app(Totp::class)->code($secret, now()->timestamp)])->assertOk();
        $this->putJson($url, ['role_ids' => [$role->id]])->assertOk();
        $this->assertEqualsCanonicalizing([$newRole, 'interpretation_coordinator_local'], $target->fresh()->role_names);
        $this->putJson($url, ['role_ids' => [$role->id]])->assertForbidden();
        $this->putJson($url, ['role_ids' => [$this->role('admin')->id]])->assertForbidden();
        $this->postJson('/api/mfa/step-up', ['action' => 'legal.c001.final_approve',
            'scope' => [], 'password' => self::SYNTHETIC_PASSWORD, 'otp' => '000000'])->assertForbidden();

        $this->loginAs($target, false);
        $this->getJson('/api/me')->assertOk()->assertJsonPath('authentication.requires_mfa', false);
        $this->getJson('/api/mfa/settings')->assertOk()->assertJsonPath('required', false)->assertJsonPath('enabled', false);
        $this->assertDatabaseMissing('account_mfa', ['user_id' => $target->id]);
    }

    public function test_staff_can_map_a_lower_account_but_cannot_use_the_proof_to_promote_it(): void
    {
        $staff = $this->account('staff');
        $target = $this->fixtureLegacy('p1-junior', 'level_1', 'part_time');
        $url = "/api/employees/{$target->employee_id}/roles";
        $partTime = $this->role('part_time');
        $this->loginAs($staff, false);
        $this->putJson($url, ['role_ids' => [$partTime->id]])->assertForbidden();
        $secret = $this->loginAs($staff, true);
        $this->travel(31)->seconds();
        $this->postJson('/api/mfa/step-up', ['action' => 'role.assign',
            'scope' => ['user_id' => $target->id, 'role_id' => $partTime->id],
            'password' => self::SYNTHETIC_PASSWORD, 'otp' => app(Totp::class)->code($secret, now()->timestamp)])->assertOk();
        $this->putJson($url, ['role_ids' => [$this->role('lawyer')->id]])->assertForbidden();
        $this->putJson($url, ['role_ids' => [$partTime->id]])->assertOk();
        $this->assertSame(['part_time'], $target->fresh()->role_names);
    }

    public function test_installed_staff_role_can_register_an_employee_after_the_permission_upgrade(): void
    {
        $staff = $this->account('staff');
        $partTime = $this->account('part_time');
        $role = $this->role('staff');
        $baseline = $role->permissions()->pluck('name')->all();
        $permission = $role->permissions()->where('name', 'employee.create')->sole();
        $role->permissions()->detach($permission->id);
        $payload = $this->employeePayload($staff, 'staff-registration');

        $this->loginAs($staff, false);
        $this->postJson('/api/employees', $payload)->assertForbidden();

        $migration = require database_path('migrations/2026_11_11_120000_grant_employee_creation_to_staff.php');
        $migration->up();
        $migration->up();

        $this->assertEqualsCanonicalizing($baseline, $role->permissions()->pluck('name')->all());
        $this->assertSame(1, DB::table('security_audit_logs')
            ->where('event', 'administration.staff_employee_create_granted')->count());
        $permissions = $this->getJson('/api/me')->assertOk()->json('user.permission_names');
        $this->assertContains('employee.create', $permissions);

        $employee = $this->postJson('/api/employees', $payload + ['role_ids' => [$this->role('admin')->id]])
            ->assertCreated()->json('employee');
        $createdUser = User::query()->where('employee_id', $employee['id'])->sole();
        $this->assertTrue($createdUser->activation_required);
        $this->assertSame([], $createdUser->role_names);

        $this->loginAs($partTime, false);
        $this->postJson('/api/employees', $payload)->assertForbidden();
    }

    public function test_admin_can_issue_an_activation_code_for_the_verified_employee_and_employee_can_log_in(): void
    {
        $staff = $this->account('staff');
        $this->postJson("/api/employees/{$staff->employee_id}/activation-invite")->assertUnauthorized();
        $this->loginAs($staff, false);
        $first = $this->postJson('/api/employees', $this->employeePayload($staff, 'invite-first'))->assertCreated();
        $second = $this->postJson('/api/employees', $this->employeePayload($staff, 'invite-second'))->assertCreated();
        $employeeId = $first->json('employee.id');
        $pending = User::query()->where('employee_id', $employeeId)->sole();
        $url = "/api/employees/{$employeeId}/activation-invite";
        $scope = ['user_id' => $pending->id, 'employee_id' => $employeeId];
        $this->postJson($url)->assertForbidden()->assertJsonMissingPath('activation_code');
        $this->postJson('/api/mfa/step-up', [
            'action' => AccountActivationService::ISSUE_ACTION, 'scope' => $scope,
            'password' => self::SYNTHETIC_PASSWORD, 'otp' => '123456',
        ])->assertForbidden();
        $this->assertFalse(collect($this->getJson('/api/organization')->assertOk()->json('employees'))
            ->firstWhere('id', $employeeId)['can_issue_activation_invite']);

        $admin = $this->account('admin');
        $secret = $this->loginAs($admin, true);
        $this->assertTrue(collect($this->getJson('/api/organization')->assertOk()->json('employees'))
            ->firstWhere('id', $employeeId)['can_issue_activation_invite']);
        $this->postJson($url)->assertForbidden();
        $this->travel(31)->seconds();
        $this->postJson('/api/mfa/step-up', [
            'action' => AccountActivationService::ISSUE_ACTION, 'scope' => $scope,
            'password' => self::SYNTHETIC_PASSWORD, 'otp' => app(Totp::class)->code($secret, now()->timestamp),
        ])->assertOk()->assertJsonPath('verified', true);
        $otherEmployeeId = $second->json('employee.id');
        $this->postJson("/api/employees/{$otherEmployeeId}/activation-invite")->assertForbidden();

        $invitation = $this->postJson($url)->assertCreated()
            ->assertHeader('Cache-Control', 'no-store, private')->assertJsonStructure(['activation_code', 'expires_at']);
        $code = $invitation->json('activation_code');
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/D', $code);
        $this->postJson($url)->assertForbidden();
        $this->assertDatabaseCount('account_action_tokens', 1);
        $this->assertDatabaseHas('account_action_tokens', [
            'user_id' => $pending->id, 'issued_by' => $admin->id, 'token_hash' => hash('sha256', $code),
        ]);
        $this->assertDatabaseHas('security_audit_logs', [
            'event' => 'administration.activation_invite_issued', 'user_id' => $admin->id,
        ]);

        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $password = self::SYNTHETIC_PASSWORD.'-New';
        $payload = ['token' => $code, 'password' => $password, 'password_confirmation' => $password];
        $this->postJson('/api/account-activation/complete', $payload)->assertOk()->assertJsonMissingPath('token');
        $this->postJson('/api/account-activation/complete', $payload)->assertUnprocessable();
        $this->postJson('/api/login', ['email' => $pending->email, 'password' => $password])
            ->assertOk()->assertJsonPath('user.id', $pending->id)->assertJsonPath('user.role_names', []);
    }

    public function test_legal_assistant_can_assign_only_lower_roles_to_colleagues_in_the_same_office(): void
    {
        $assistant = $this->account('legal_assistant');
        $colleague = $this->fixtureLegacy('p1-assistant-colleague', 'level_1');
        $external = $this->fixtureLegacy('p1-assistant-other-office', 'level_1');
        $otherOffice = Office::create(['office_code' => 'P1-OTHER', 'name' => 'Synthetic other office', 'status' => 'active']);
        $external->employee->update(['office_id' => $otherOffice->id]);
        $secret = $this->loginAs($assistant, true);
        $role = $this->role('staff');
        $url = "/api/employees/{$colleague->employee_id}/roles";

        $this->putJson("/api/employees/{$assistant->employee_id}/roles", ['role_ids' => [$role->id]])->assertForbidden();
        $this->putJson("/api/employees/{$external->employee_id}/roles", ['role_ids' => [$role->id]])->assertForbidden();
        $this->putJson($url, ['role_ids' => [$this->role('lawyer')->id]])->assertForbidden();
        $this->assertSame(['level_1'], $external->fresh()->role_names);

        foreach ([$role, $this->role('part_time')] as $lowerRole) {
            $this->travel(31)->seconds();
            $this->postJson('/api/mfa/step-up', ['action' => 'role.assign',
                'scope' => ['user_id' => $colleague->id, 'role_id' => $lowerRole->id],
                'password' => self::SYNTHETIC_PASSWORD, 'otp' => app(Totp::class)->code($secret, now()->timestamp)])->assertOk();
            $this->putJson($url, ['role_ids' => [$lowerRole->id]])->assertOk();
            $this->assertSame([$lowerRole->name], $colleague->fresh()->role_names);
        }
    }

    public function test_admin_can_remove_a_staff_account_and_keep_the_account_identity_for_history(): void
    {
        $admin = $this->account('admin');
        $staff = $this->account('staff');
        $this->actingAs($admin, 'sanctum')->deleteJson("/api/employees/{$staff->employee_id}")->assertOk();

        $this->assertDatabaseHas('users', ['id' => $staff->id, 'is_active' => false]);
        $this->assertSoftDeleted('employees', ['id' => $staff->employee_id]);
        $this->assertDatabaseHas('security_audit_logs', ['event' => 'administration.employee_deleted', 'user_id' => $admin->id]);
    }

    public function test_case_reference_and_document_type_do_not_change_approval_authorization(): void
    {
        $lawyer = $this->account('lawyer');
        $this->loginAs($lawyer, false);
        foreach (['C-001', 'X-P1'] as $code) {
            $case = $this->matter();
            $case->forceFill(['reference_number' => $code, 'is_confidential' => false])->save();
            $type = DocumentType::create(['code' => $code, 'name_ja' => 'Synthetic', 'document_group' => 'C', 'handling_type' => 'office_generated']);
            $document = $case->documents()->create(['title' => 'Synthetic', 'category' => 'required', 'document_type_id' => $type->id]);
            $url = "/api/case-files/{$case->id}/document-collection/{$document->id}/creation";
            $this->postJson($url.'/approve')->assertForbidden();
            $this->postJson($url.'/reject')->assertForbidden();
            $this->postJson($url.'/c001/final-decisions')->assertNotFound();
            $case->forceFill(['is_confidential' => true])->save();
            $this->getJson("/api/case-files/{$case->id}")->assertNotFound();
        }
    }
}
