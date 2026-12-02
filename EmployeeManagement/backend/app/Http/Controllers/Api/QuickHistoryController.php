<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Client;
use App\Models\QuickHistoryEntry;
use App\Services\CaseAccessService;
use App\Services\DriveWorkspaceService;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;

class QuickHistoryController extends Controller
{
    public function __construct(private readonly DriveWorkspaceService $workspace) {}

    public function index(Request $request): JsonResponse
    {
        $this->ready();
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:255'],
            'author_id' => ['nullable', 'integer', 'min:1'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', ...($request->filled('from') ? ['after_or_equal:from'] : [])],
            'created_from' => ['nullable', 'date_format:Y-m-d'],
            'created_to' => ['nullable', 'date_format:Y-m-d', ...($request->filled('created_from') ? ['after_or_equal:created_from'] : [])],
            'sort' => ['nullable', 'in:newest,oldest'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:15'],
        ]);
        $visible = QuickHistoryEntry::visibleTo($request->user());
        $authors = (clone $visible)->whereNotNull('author_id')->select('author_id', 'author_name')
            ->distinct()->orderBy('author_name')->get();
        $query = clone $visible;
        if ($term = trim($filters['q'] ?? '')) {
            $query->where(fn ($search) => $search->where('client_name', 'like', '%'.$term.'%')
                ->orWhere('content', 'like', '%'.$term.'%'));
        }
        if (! empty($filters['author_id'])) $query->where('author_id', $filters['author_id']);
        if (! empty($filters['from'])) $query->where('occurred_at', '>=', Carbon::parse($filters['from'])->startOfDay());
        if (! empty($filters['to'])) $query->where('occurred_at', '<=', Carbon::parse($filters['to'])->endOfDay());
        if (! empty($filters['created_from'])) $query->where('created_at', '>=', Carbon::parse($filters['created_from'])->startOfDay());
        if (! empty($filters['created_to'])) $query->where('created_at', '<=', Carbon::parse($filters['created_to'])->endOfDay());
        $perPage = min((int) ($filters['per_page'] ?? 15), 15);
        $sort = $filters['sort'] ?? 'newest';
        if ($sort === 'oldest') {
            $query->orderBy('occurred_at')->orderBy('id');
        } else {
            $query->orderByDesc('occurred_at')->orderByDesc('id');
        }
        $page = $query->paginate($perPage);

        return response()->json([
            'entries' => $page->items(), 'authors' => $authors,
            'pagination' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ])->header('Cache-Control', 'no-store, private');
    }

    public function clients(Request $request): JsonResponse
    {
        $data = $request->validate(['q' => ['nullable', 'string', 'max:255']]);
        if (! $request->user()->hasPermission('case.view')) return response()->json(['clients' => []]);
        $query = CaseAccessService::clientsVisibleTo(Client::query(), $request->user());
        if ($term = trim($data['q'] ?? '')) {
            $query->where(fn ($search) => $search->where('name', 'like', '%'.$term.'%')
                ->orWhere('name_vn', 'like', '%'.$term.'%')->orWhere('name_kana', 'like', '%'.$term.'%'));
        }
        return response()->json(['clients' => $query->orderBy('name')->limit(20)->get(['id', 'name', 'name_kana'])])
            ->header('Cache-Control', 'no-store, private');
    }

    public function driveClients(Request $request): JsonResponse
    {
        $data = $request->validate(['q' => ['nullable', 'string', 'max:255'], 'page_token' => ['nullable', 'string', 'max:2000'], 'refresh' => ['sometimes', 'boolean']]);
        return response()->json($this->workspace->customerChoices($request->user(), $data['page_token'] ?? null,
            trim($data['q'] ?? ''), (bool) ($data['refresh'] ?? false)))->header('Cache-Control', 'no-store, private');
    }

    public function store(Request $request): JsonResponse
    {
        $this->ready();
        foreach (['client_name', 'content'] as $field) {
            if (is_string($request->input($field))) $request->merge([$field => trim($request->input($field))]);
        }
        $data = $request->validate([
            'request_key' => ['required', 'uuid'],
            'client_id' => ['nullable', 'integer', 'min:1'],
            'drive_folder_id' => ['nullable', 'string', 'max:160', 'regex:/^[A-Za-z0-9_-]+$/', 'prohibits:client_id'],
            'drive_root_id' => ['prohibited'],
            'client_name' => ['required_without_all:client_id,drive_folder_id', 'nullable', 'string', 'max:255'],
            'occurred_at' => ['required', 'date'],
            'content' => ['required', 'string', 'max:10000'],
        ]);
        $driveRoot = ! empty($data['drive_folder_id']) ? $this->workspace->root($request->user()) : null;
        $existing = QuickHistoryEntry::where('request_key', $data['request_key'])->first();
        if ($existing) {
            abort_unless(QuickHistoryEntry::visibleTo($request->user())->whereKey($existing->id)->exists(), 404);
            $this->sameSubmission($existing, $request, $data, $driveRoot);
            return response()->json(['entry' => $existing])->header('Cache-Control', 'no-store, private');
        }
        $client = null;
        if (! empty($data['client_id'])) {
            abort_unless($request->user()->hasPermission('case.view'), 404);
            $client = CaseAccessService::clientsVisibleTo(Client::query(), $request->user())->findOrFail($data['client_id']);
        }
        $driveClient = null;
        if ($driveRoot !== null) {
            $driveClient = $this->workspace->detail($request->user(), $data['drive_folder_id']);
            abort_unless($driveClient['is_folder'] && ! ($driveClient['trashed'] ?? false) && ($driveClient['parents'] ?? []) === [$driveRoot],
                422, 'デモ v2のルート直下にある顧客フォルダーを選択してください。');
            abort_if(mb_strlen($driveClient['name']) > 255, 422, '顧客フォルダー名は255文字以内にしてください。');
        }
        $attributes = ['client_id' => $client?->id, 'client_linked' => $client !== null,
            'drive_root_id' => $driveRoot, 'drive_folder_id' => $driveClient['id'] ?? null,
            'client_name' => $driveClient['name'] ?? $client?->name ?? $data['client_name'],
            'occurred_at' => Carbon::parse($data['occurred_at'])->setTimezone(config('app.timezone'))->startOfSecond(),
            'content' => $data['content'], 'author_id' => $request->user()->id,
            'author_name' => $request->user()->employee?->full_name ?? $request->user()->name,
            'author_employee_code' => $request->user()->employee?->employee_code];
        try {
            $entry = DB::transaction(fn () => QuickHistoryEntry::firstOrCreate(['request_key' => $data['request_key']], $attributes));
        } catch (QueryException $error) {
            // A concurrent retry can win the unique key after the first SELECT.
            $entry = QuickHistoryEntry::where('request_key', $data['request_key'])->first();
            if (! $entry) throw $error;
        }
        $this->sameSubmission($entry, $request, $data, $driveRoot);
        return response()->json(['entry' => $entry], $entry->wasRecentlyCreated ? 201 : 200)
            ->header('Cache-Control', 'no-store, private');
    }

    private function sameSubmission(QuickHistoryEntry $entry, Request $request, array $data, ?string $driveRoot): void
    {
        if ((int) $entry->author_id !== (int) $request->user()->id || $entry->client_id !== (isset($data['client_id']) ? (int) $data['client_id'] : null)
            || $entry->drive_folder_id !== ($data['drive_folder_id'] ?? null) || $entry->drive_root_id !== $driveRoot
            || (empty($data['client_id']) && empty($data['drive_folder_id']) && $entry->client_name !== $data['client_name'])
            || ! $entry->occurred_at->equalTo(Carbon::parse($data['occurred_at'])->setTimezone(config('app.timezone'))->startOfSecond())
            || $entry->content !== $data['content']) {
            throw ValidationException::withMessages(['request_key' => 'この送信はすでに別の内容で保存されています。再読み込みして確認してください。']);
        }
    }

    private function ready(): void
    {
        abort_unless(Schema::hasTable('quick_history_entries'), 503, 'クイック履歴は準備中です。管理者にお問い合わせください。');
        abort_unless(Schema::hasColumn('quick_history_entries', 'drive_folder_id'), 503, 'クイック履歴のデータベース更新が必要です。');
    }
}
