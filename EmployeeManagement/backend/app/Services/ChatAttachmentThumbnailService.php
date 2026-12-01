<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

final class ChatAttachmentThumbnailService
{
    private const EDGE = 512;
    private const MAX_PIXELS = 16_000_000;

    /** Originals are immutable; this private, disposable derivative needs no DB column. */
    public function path(array $attachment): string
    {
        $disk = Storage::disk('local');
        $key = hash('sha256', $attachment['path'].'|'.($attachment['sha256'] ?? ''));
        $path = 'internal-chat-thumbnails/v1/'.$key.'.jpg';
        if ($disk->exists($path)) {
            return $path;
        }

        return Cache::lock('internal-chat-thumbnail:'.$key, 30)->block(5, function () use ($disk, $attachment, $path): string {
            if ($disk->exists($path)) {
                return $path;
            }
            abort_unless(function_exists('imagecreatetruecolor'), 503, '画像プレビューは現在利用できません。');
            $sourcePath = $disk->path($attachment['path']);
            $info = @getimagesize($sourcePath);
            abort_unless($info && $info[0] > 0 && $info[1] > 0 && ($info['mime'] ?? '') === $attachment['mime_type'], 422, '画像を読み込めません。');
            $pixels = $info[0] * $info[1];
            // GD expands compressed input into memory. Refuse a decompression bomb before decoding.
            $memoryLimit = ini_parse_quantity(ini_get('memory_limit'));
            abort_if($pixels > self::MAX_PIXELS || ($memoryLimit > 0
                && memory_get_usage(true) + $pixels * 12 + 8 * 1024 * 1024 > $memoryLimit), 422, 'この画像はプレビューには大きすぎます。元の画像をダウンロードしてください。');

            $source = match ($attachment['mime_type']) {
                'image/jpeg' => @imagecreatefromjpeg($sourcePath),
                'image/png' => @imagecreatefrompng($sourcePath),
                'image/webp' => function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($sourcePath) : false,
                default => false,
            };
            abort_unless($source, 422, '画像を読み込めません。');
            $thumbnail = null;
            try {
                $scale = min(1, self::EDGE / max($info[0], $info[1]));
                $width = max(1, (int) round($info[0] * $scale));
                $height = max(1, (int) round($info[1] * $scale));
                $thumbnail = imagecreatetruecolor($width, $height);
                imagefill($thumbnail, 0, 0, imagecolorallocate($thumbnail, 255, 255, 255));
                imagecopyresampled($thumbnail, $source, 0, 0, 0, 0, $width, $height, $info[0], $info[1]);
                // Apply camera orientation to the small derivative, never to the original file.
                $exif = $attachment['mime_type'] === 'image/jpeg' && function_exists('exif_read_data')
                    ? @exif_read_data($sourcePath) : false;
                $orientation = (int) ($exif['Orientation'] ?? 1);
                if (in_array($orientation, [2, 4, 5, 7], true)) {
                    imageflip($thumbnail, in_array($orientation, [4, 5], true) ? IMG_FLIP_VERTICAL : IMG_FLIP_HORIZONTAL);
                }
                $angle = match ($orientation) { 3 => 180, 5, 6, 7 => -90, 8 => 90, default => 0 };
                if ($angle) {
                    $rotated = imagerotate($thumbnail, $angle, 0);
                    imagedestroy($thumbnail);
                    $thumbnail = $rotated;
                }
                ob_start();
                try {
                    abort_unless(imagejpeg($thumbnail, null, 78), 503, '画像プレビューを作成できません。');
                    $bytes = ob_get_contents();
                } finally {
                    ob_end_clean();
                }
                abort_unless($disk->put($path, $bytes), 503, '画像プレビューを保存できません。');
            } finally {
                imagedestroy($source);
                if ($thumbnail) {
                    imagedestroy($thumbnail);
                }
            }
            return $path;
        });
    }
}
