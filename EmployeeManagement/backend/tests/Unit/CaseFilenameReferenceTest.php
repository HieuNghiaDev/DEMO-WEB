<?php

namespace Tests\Unit;

use App\Models\CaseFile;
use PHPUnit\Framework\Attributes\TestWith;
use Tests\TestCase;

class CaseFilenameReferenceTest extends TestCase
{
    #[TestWith([null, 'CASE-54'])]
    #[TestWith(['   ', 'CASE-54'])]
    #[TestWith([' . / : ? ', 'CASE-54'])]
    #[TestWith(['../KK-001/?:*', 'KK-001'])]
    #[TestWith([' KT-1000 ', 'KT-1000'])]
    #[TestWith(['CASE-000054', 'CASE-000054'])]
    public function test_case_reference_is_safe_without_mutating_the_stored_code(?string $reference, string $expected): void
    {
        $case = (new CaseFile(['reference_number' => $reference]))->forceFill(['id' => 54]);
        $this->assertSame($expected, $case->filenameReference());
        $this->assertSame($reference, $case->reference_number);
        $this->assertDoesNotMatchRegularExpression('~[\\\\/:*?"<>|\x00-\x1F]~', $case->filenameReference());
    }
}
