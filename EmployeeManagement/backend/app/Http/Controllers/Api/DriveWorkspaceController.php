<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Rules\AllowedEvidenceFile;
use App\Services\DriveWorkspaceService;
use App\Services\CaseReferenceNumber;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class DriveWorkspaceController extends Controller
{
    private const VALIDATION_MESSAGES = [
        'required' => ':attributeは必須です。',
        'required_if' => ':attributeは必須です。',
        'prohibited_unless' => ':attributeはこの操作では指定できません。',
        'string' => ':attributeは文字列で入力してください。',
        'max' => ':attributeの値が上限を超えています。',
        'file.max' => 'アップロードできるファイルは20 MiB以下です。',
        'boolean' => ':attributeの指定が無効です。',
        'uuid' => ':attributeの形式が無効です。',
        'in' => ':attributeの指定が無効です。',
        'not_regex' => ':attributeに使用できない文字が含まれています。',
        'file' => '有効なファイルを選択してください。',
        'uploaded' => 'ファイルをアップロードできませんでした。サイズと通信状態を確認してください。',
        'prohibited' => ':attributeは指定できません。',
    ];

    private const VALIDATION_ATTRIBUTES = [
        'folder_id' => 'フォルダーID', 'page_token' => 'ページ情報', 'q' => '検索語', 'trashed' => 'ゴミ箱表示',
        'request_key' => '操作ID', 'action' => '操作', 'target_id' => '対象ID', 'name' => '名前',
        'description' => '説明', 'expected_version' => 'バージョン', 'file' => 'ファイル',
        'parents' => '保存先', 'permissions' => '共有権限', 'root_id' => 'ルートID', 'user_id' => 'ユーザーID',
        'client_name' => '氏名', 'client_name_kana' => 'フリガナ', 'client_address' => '住所', 'client_region' => '地域', 'case_prefix' => '案件種別', 'client_reference' => '顧客コード',
    ];

    public function __construct(private readonly DriveWorkspaceService $workspace) {}

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'folder_id' => ['nullable', 'string', 'max:160'], 'page_token' => ['nullable', 'string', 'max:2000'],
            'q' => ['nullable', 'string', 'max:255'], 'trashed' => ['sometimes', 'boolean'],
            'case_prefix' => ['nullable', Rule::in([...CaseReferenceNumber::PREFIXES, 'unclassified'])],
        ], self::VALIDATION_MESSAGES, self::VALIDATION_ATTRIBUTES);
        return response()->json($this->workspace->listing($request->user(), $data['folder_id'] ?? null, $data['page_token'] ?? null,
            trim($data['q'] ?? ''), (bool) ($data['trashed'] ?? false), $data['case_prefix'] ?? ''))->header('Cache-Control', 'private, no-store');
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json(['item' => $this->workspace->detail($request->user(), $id)])->header('Cache-Control', 'private, no-store');
    }

    public function clientReference(Request $request): JsonResponse
    {
        $data = $request->validate([
            'case_prefix' => ['required', Rule::in(CaseReferenceNumber::PREFIXES)],
            'client_reference' => ['sometimes', 'required', 'string', 'max:24'],
        ], self::VALIDATION_MESSAGES, self::VALIDATION_ATTRIBUTES);
        return response()->json($this->workspace->clientReference($request->user(), $data['case_prefix'], $data['client_reference'] ?? null))
            ->header('Cache-Control', 'private, no-store');
    }

    public function mutate(Request $request): JsonResponse
    {
        abort_if($request->input('action') === 'trash' && $request->query->count() > 0, 422, '認証コードはPOST本文に入力してください。');
        $data = $request->validate([
            'request_key' => ['required', 'uuid'], 'action' => ['required', 'in:create_folder,create_client,update_client,upload,rename,describe,replace,trash,restore'],
            'target_id' => ['required', 'string', 'max:160'], 'name' => ['nullable', 'string', 'max:255', 'not_regex:/[\p{C}]/u'],
            'description' => ['nullable', 'string', 'max:2000'], 'expected_version' => ['nullable', 'string', 'max:64'],
            'file' => ['nullable', 'file', 'max:20480'],
            'client_name' => ['required_if:action,create_client,update_client', 'string', 'max:80', 'prohibited_unless:action,create_client,update_client'],
            'client_name_kana' => ['required_if:action,create_client,update_client', 'string', 'max:80', 'prohibited_unless:action,create_client,update_client'],
            'client_address' => ['required_if:action,create_client,update_client', 'string', 'max:120', 'prohibited_unless:action,create_client,update_client'],
            'client_region' => ['nullable', 'string', 'max:40', 'prohibited_unless:action,create_client,update_client'],
            'case_prefix' => ['required_if:action,create_client,update_client', Rule::in(CaseReferenceNumber::PREFIXES), 'prohibited_unless:action,create_client,update_client'],
            'client_reference' => ['sometimes', 'required', 'string', 'max:24', 'prohibited_unless:action,create_client'],
            'otp' => ['sometimes', 'required', 'string', 'regex:/^[0-9]{6}$/D', 'prohibited_unless:action,trash'],
            'mfa_verified' => ['prohibited'], 'recovery_code' => ['prohibited'],
            'parents' => ['prohibited'], 'permissions' => ['prohibited'], 'root_id' => ['prohibited'], 'user_id' => ['prohibited'],
        ], self::VALIDATION_MESSAGES, self::VALIDATION_ATTRIBUTES);
        $action = $data['action'];
        $file = $request->file('file');
        if (in_array($action, ['upload', 'replace'], true)) {
            abort_unless($file instanceof UploadedFile, 422, 'ファイルを選択してください。');
            $this->validateFile($file);
        } else abort_if($file, 422, 'この操作ではファイルを指定できません。');
        if ($action === 'upload') $data['name'] = $file->getClientOriginalName();
        if (in_array($action, ['create_client', 'update_client'], true)) abort_if(isset($data['name']), 422, '顧客フォルダー名と番号は入力情報から自動で設定されます。');
        if (in_array($action, ['create_folder', 'upload', 'rename'], true)) {
            $data['name'] = trim($data['name'] ?? '');
            abort_if($data['name'] === '' || preg_match('/[\p{C}]/u', $data['name']), 422, '有効な名前を入力してください。');
        }
        $input = array_intersect_key($data, array_flip(['name', 'description', 'expected_version', 'client_name', 'client_name_kana', 'client_address', 'client_region', 'case_prefix', 'client_reference']));
        if ($action === 'describe') $input['description'] = $input['description'] ?? '';
        return response()->json($this->workspace->mutate($request->user(), $data['request_key'], $action, $data['target_id'], $input, $file, $data['otp'] ?? null))
            ->header('Cache-Control', 'private, no-store');
    }

    public function history(Request $request): JsonResponse
    {
        $data = $request->validate([
            'item_id' => ['nullable', 'string', 'max:160', 'regex:/^[A-Za-z0-9_-]+$/'],
            'before_id' => ['nullable', 'integer', 'min:1'],
            'action' => ['nullable', Rule::in(['create_folder', 'create_client', 'update_client', 'upload', 'rename', 'describe', 'replace', 'trash', 'restore'])],
        ], self::VALIDATION_MESSAGES, self::VALIDATION_ATTRIBUTES);
        return response()->json($this->workspace->history($request->user(), $data['item_id'] ?? null,
            isset($data['before_id']) ? (int) $data['before_id'] : null, $data['action'] ?? null))
            ->header('Cache-Control', 'private, no-store');
    }

    public function download(Request $request, string $id): StreamedResponse
    {
        [$file, $response] = $this->workspace->download($request->user(), $id);
        $name = preg_replace('/[\\\\\/\p{C}]+/u', '_', $file['name']) ?: 'download';
        return response()->streamDownload(function () use ($response) {
            $stream = $response->toPsrResponse()->getBody();
            try { while (! $stream->eof()) echo $stream->read(65536); }
            finally { $stream->close(); }
        }, $name, ['Content-Type' => 'application/octet-stream', 'X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store']);
    }

    private function validateFile(UploadedFile $file): void
    {
        $extension = strtolower($file->getClientOriginalExtension());
        if (in_array($extension, ['txt', 'csv', 'json'], true)) {
            abort_if($file->getSize() > 1024 * 1024, 422, 'テキストファイルは1 MiB以下にしてください。');
            $text = file_get_contents($file->getRealPath());
            abort_unless(mb_check_encoding($text, 'UTF-8') && ! str_contains($text, "\0"), 422, 'テキストファイルはUTF-8形式（NUL文字を含まないもの）を使用してください。');
            return;
        }
        validator(['file' => $file], ['file' => [new AllowedEvidenceFile]])->validate();
    }
}
