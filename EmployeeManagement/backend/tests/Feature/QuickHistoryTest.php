<?php

namespace Tests\Feature;

use App\Models\QuickHistoryEntry;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Support\B21\B21TestCase;

class QuickHistoryTest extends B21TestCase
{
    private function payload(array $overrides = []): array
    {
        return array_replace(['request_key' => (string) Str::uuid(), 'client_name' => 'Synthetic quick-history client',
            'occurred_at' => '2026-11-25T10:30:00+09:00', 'content' => 'Synthetic progress note.'], $overrides);
    }

    public function test_every_active_employee_can_add_a_free_name_with_trusted_author_and_time(): void
    {
        $user = $this->fixtureUser('history-staff', [], 'staff');
        $other = $this->fixtureUser('history-other', []);
        $payload = $this->payload(['author_id' => $other->id, 'author_name' => 'Forged name', 'created_at' => '2000-01-01']);
        $response = $this->actingAs($user)->postJson('/api/quick-history', $payload)->assertCreated();
        $response->assertJsonPath('entry.author_id', $user->id)->assertJsonPath('entry.author_name', $user->employee->full_name)
            ->assertJsonPath('entry.client_linked', false)->assertJsonMissingPath('entry.request_key');
        $this->assertNotSame('2000-01-01', substr($response->json('entry.created_at'), 0, 10));
        $this->assertDatabaseCount('clients', 0);
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(1, 'entries');
    }

    public function test_retrying_the_same_submission_is_idempotent_and_changed_payload_is_rejected(): void
    {
        $user = $this->fixtureUser('history-repeat', []);
        $payload = $this->payload();
        $this->actingAs($user)->postJson('/api/quick-history', $payload)->assertCreated();
        $this->postJson('/api/quick-history', $payload)->assertOk();
        $this->postJson('/api/quick-history', array_replace($payload, ['content' => 'Changed content']))->assertUnprocessable();
        $this->assertDatabaseCount('quick_history_entries', 1);
        $other = $this->fixtureUser('history-repeat-other', []);
        $this->actingAs($other)->postJson('/api/quick-history', $payload)->assertUnprocessable();
        $this->assertDatabaseCount('quick_history_entries', 1);
    }

    public function test_linked_client_uses_the_database_name_and_author_snapshot_survives_deletion(): void
    {
        $user = $this->fixtureUser('history-linked', ['case.view']);
        $case = $this->matter();
        $response = $this->actingAs($user)->postJson('/api/quick-history', $this->payload([
            'client_id' => $case->client_id, 'client_name' => 'Untrusted client label',
        ]))->assertCreated()->assertJsonPath('entry.client_name', $case->client->name)->assertJsonPath('entry.client_linked', true);
        $this->getJson('/api/quick-history/clients')->assertOk()->assertJsonPath('clients.0.id', $case->client_id);
        $this->getJson('/api/quick-history')->assertOk()->assertJsonPath('entries.0.id', $response->json('entry.id'));
        $name = $response->json('entry.author_name');
        DB::table('users')->where('id', $user->id)->delete();
        $this->assertDatabaseHas('quick_history_entries', ['id' => $response->json('entry.id'), 'author_id' => null, 'author_name' => $name]);
    }

    public function test_hidden_clients_and_their_history_cannot_be_searched_read_or_selected(): void
    {
        $user = $this->fixtureUser('history-reader', ['case.view']);
        $case = $this->matter();
        $case->forceFill(['is_confidential' => true])->save();
        QuickHistoryEntry::create([...$this->payload(), 'client_id' => $case->client_id, 'client_linked' => true,
            'author_id' => $user->id, 'author_name' => 'Secret author']);
        $this->actingAs($user)->getJson('/api/quick-history/clients')->assertOk()->assertJsonCount(0, 'clients');
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(0, 'entries')->assertJsonCount(0, 'authors');
        $this->postJson('/api/quick-history', $this->payload(['client_id' => $case->client_id]))->assertNotFound();
    }

    public function test_client_deletion_does_not_make_linked_history_public(): void
    {
        $user = $this->fixtureUser('history-deleted-client', ['case.view']);
        $case = $this->matter();
        $this->actingAs($user)->postJson('/api/quick-history', $this->payload(['client_id' => $case->client_id]))->assertCreated();
        $case->forceDelete();
        $case->client->forceDelete();
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(0, 'entries');
        $this->assertDatabaseHas('quick_history_entries', ['client_id' => null, 'client_linked' => true]);
    }

    public function test_author_date_and_text_filters_and_pagination_work(): void
    {
        $first = $this->fixtureUser('history-first', []);
        $second = $this->fixtureUser('history-second', []);
        for ($i = 0; $i < 22; $i++) {
            QuickHistoryEntry::create([...$this->payload(['content' => 'Progress '.$i]), 'client_linked' => false,
                'author_id' => $first->id, 'author_name' => $first->employee->full_name]);
        }
        $this->actingAs($second)->postJson('/api/quick-history', $this->payload(['client_name' => 'Another client', 'occurred_at' => '2026-11-26T10:00:00+09:00']))->assertCreated();
        $this->getJson('/api/quick-history')->assertOk()->assertJsonCount(15, 'entries')->assertJsonPath('pagination.total', 23)->assertJsonPath('pagination.per_page', 15);
        $this->getJson('/api/quick-history?page=2')->assertOk()->assertJsonCount(8, 'entries');
        $this->getJson('/api/quick-history?per_page=20')->assertUnprocessable();
        $this->getJson('/api/quick-history?author_id='.$second->id.'&q=Another&from=2026-11-26&to=2026-11-26')
            ->assertOk()->assertJsonCount(1, 'entries');
        $this->getJson('/api/quick-history?to=2026-11-25')->assertOk()->assertJsonPath('pagination.total', 22);
        $this->getJson('/api/quick-history?from=2026-11-25&to=2026-11-26&sort=newest')
            ->assertOk()->assertJsonPath('entries.0.client_name', 'Another client');
        $this->getJson('/api/quick-history?from=2026-11-25&to=2026-11-26&sort=oldest')
            ->assertOk()->assertJsonPath('entries.0.content', 'Progress 0');
        $this->getJson('/api/quick-history?sort=invalid')->assertUnprocessable();

        // Filtering by created_from / created_to uses created_at independently of occurred_at.
        $past = QuickHistoryEntry::create([
            ...$this->payload(['client_name' => 'Old created record', 'occurred_at' => '2026-11-25T10:30:00+09:00']),
            'client_linked' => false,
            'author_id' => $first->id,
            'author_name' => $first->employee->full_name,
        ]);
        DB::table('quick_history_entries')->where('id', $past->id)->update(['created_at' => '2026-11-10 09:00:00']);
        $this->getJson('/api/quick-history?created_from=2026-11-10&created_to=2026-11-10')
            ->assertOk()->assertJsonCount(1, 'entries')->assertJsonPath('entries.0.client_name', 'Old created record');
    }

    public function test_invalid_content_and_guest_or_inactive_requests_are_rejected(): void
    {
        $this->postJson('/api/quick-history', $this->payload())->assertUnauthorized();
        $user = $this->fixtureUser('history-validation', []);
        $this->actingAs($user)->postJson('/api/quick-history', $this->payload(['content' => '   ']))->assertUnprocessable();
        $this->postJson('/api/quick-history', $this->payload(['content' => ['bad']]))->assertUnprocessable();
        $this->postJson('/api/quick-history', $this->payload(['occurred_at' => 'invalid']))->assertUnprocessable();
        $user->update(['is_active' => false]);
        $this->getJson('/api/quick-history')->assertUnauthorized();
        $this->assertDatabaseCount('quick_history_entries', 0);
    }
}
