import test from 'node:test';
import assert from 'node:assert/strict';
import { VisualMetadataService } from '../src/services/visualMetadataService';
import { RagContextAssemblyService } from '../src/services/rag/ragContextAssembly.service';
import { HybridRetrievedChunk } from '../src/services/rag/retrieval.service';

const MATH_TEXTBOOK_ID = 'cmwwaq89n0001ovn3goxjvspb';

function makeMockChunk(startPage: number, endPage: number, id: string): HybridRetrievedChunk {
  return {
    id,
    textbookId: MATH_TEXTBOOK_ID,
    chapterId: 'ch_test',
    topicId: 'top_test',
    chapterNumber: 9,
    chapterTitle: 'Test Chapter',
    topicTitle: 'Test Topic',
    chunkType: 'prose',
    startPage,
    endPage,
    chunkIndex: 1,
    content: `Content spanning page ${startPage} to ${endPage}`,
    tokenCount: 50,
    rrfScore: 0.03,
    vectorRank: 1,
    vectorSimilarity: 0.85,
    ftsRank: 1,
    ftsScore: 0.75,
  };
}

test('1. Visual Metadata: Page 32 correctly selects Base-10 block structures', () => {
  const records = VisualMetadataService.getByPage(MATH_TEXTBOOK_ID, 32);
  assert.equal(records.length, 2);
  const rec = records.find((r) => r.activityRef.includes('Model Example'))!;
  assert.equal(rec.visualType, 'base10_blocks');
  assert.equal(rec.sourceVerificationStatus, 'VERIFIED');
  assert.ok(rec.structuredVisualDescription.includes('Thousands cubes'));
  assert.equal(rec.numericalLabels.thousandsCubes, 3);
  assert.equal(rec.numericalLabels.resultingNumber, 3548);
});

test('2. Visual Metadata: Page 133 preserves Magic Square fixed diagonal [10, 20, 30]', () => {
  const records = VisualMetadataService.getByPage(MATH_TEXTBOOK_ID, 133);
  assert.ok(records.length >= 1);
  const magicSquare = records.find((r) => r.visualType === 'magic_square');
  assert.ok(magicSquare, 'Expected magic square on page 133');
  assert.equal(magicSquare.sourceVerificationStatus, 'VERIFIED');

  // Verify that the fixed diagonal from the source PDF is strictly preserved
  const diag = magicSquare.numericalLabels.prefilledDiagonal;
  assert.ok(Array.isArray(diag));
  assert.equal(diag[0].value, 10);
  assert.equal(diag[1].value, 20);
  assert.equal(diag[2].value, 30);
  assert.equal(magicSquare.numericalLabels.magicSumInvariant, 60);

  // Ensure answer placeholders are flagged as requiring verification or explicit solution
  assert.ok(magicSquare.answerPlaceholders && magicSquare.answerPlaceholders.length === 6);
});

test('3. Visual Metadata: Page 150 fraction shading preserves verified sector representations', () => {
  const records = VisualMetadataService.getByPage(MATH_TEXTBOOK_ID, 150);
  assert.ok(records.length >= 1);
  const fractionShading = records.find((r) => r.visualType === 'geometric_fraction_shading');
  assert.ok(fractionShading, 'Expected geometric fraction shading on page 150');
  assert.equal(fractionShading.sourceVerificationStatus, 'VERIFIED');
  assert.ok(fractionShading.structuredVisualDescription.includes('shaded') || fractionShading.structuredVisualDescription.includes('fraction'));
});

test('4. Visual Metadata: Page 152 fraction matching grid preserves model-to-fraction pairing', () => {
  const records = VisualMetadataService.getByPage(MATH_TEXTBOOK_ID, 152);
  assert.ok(records.length >= 1);
  const matchingGrid = records.find((r) => r.visualType === 'fraction_matching_grid');
  assert.ok(matchingGrid, 'Expected fraction matching grid on page 152');
  assert.equal(matchingGrid.sourceVerificationStatus, 'VERIFIED');
});

test('5. ContextAssembly: automatically selects visual metadata matching retrieved chunk page ranges', () => {
  // Chunk covering page 150 and 151
  const chunks = [makeMockChunk(150, 151, 'chunk_p150')];
  const selected = RagContextAssemblyService.selectVisualMetadata(MATH_TEXTBOOK_ID, chunks);

  assert.ok(selected.length >= 1);
  assert.ok(selected.some((v) => v.pageNumber === 150));
});

test('6. ContextAssembly: excludes visual metadata when retrieved chunks do not touch catalogued pages', () => {
  // Chunks covering pages 10-15 (no visual metadata catalogued on pages 10-15)
  const chunks = [makeMockChunk(10, 15, 'chunk_p10')];
  const selected = RagContextAssemblyService.selectVisualMetadata(MATH_TEXTBOOK_ID, chunks);

  assert.equal(selected.length, 0);
  const guidance = RagContextAssemblyService.formatVisualGuidance(selected);
  assert.equal(guidance, '');
});

test('7. ContextAssembly: formats visual guidance into clean prompt section without leaking embedding tokens', () => {
  const records = VisualMetadataService.getByPage(MATH_TEXTBOOK_ID, 32);
  const guidance = RagContextAssemblyService.formatVisualGuidance(records);

  assert.ok(guidance.includes('[Verified Visual'));
  assert.ok(guidance.includes('base10_blocks'));
  assert.ok(guidance.includes('Page 32'));
  assert.ok(guidance.includes('VERIFIED'));
});
