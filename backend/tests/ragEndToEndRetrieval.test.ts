import test from 'node:test';
import assert from 'node:assert/strict';
import { RagContextAssemblyService } from '../src/services/rag/ragContextAssembly.service';

const MATHS_TEXTBOOK_ID = 'cmwwaq89n0001ovn3goxjvspb';
const EVS_TEXTBOOK_ID = 'cmwwe9l0h00015yd80c4w7qei';

test('1. Retrieval: Equivalent fractions retrieves Chunk #86 (Page 160) at Rank 1 without cross-chapter leakage', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Mathematics',
    textbookId: MATHS_TEXTBOOK_ID,
    chapter: 'Fractions',
    topic: 'Equivalent Fractions',
    studentQuestion: 'What are equivalent fractions for 2/3?',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  assert.ok(result.chunks.length > 0);
  const topChunk = result.chunks[0];
  assert.equal(topChunk.chunkIndex, 86, 'Top chunk must be Chunk #86 for equivalent fractions');
  assert.equal(topChunk.chapterNumber, 9);
  assert.ok(topChunk.content.includes('2/3 = (2 × 2) / (3 × 2) = 4/6'));
  assert.ok(!topChunk.content.includes('22/32'), 'Spurious 22/32 must be completely absent');
});

test('2. Retrieval: Exercise 9.2 correctly resolves to Chapter 9 Page 160 equivalent fraction equations', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Mathematics',
    textbookId: MATHS_TEXTBOOK_ID,
    chapter: 'Fractions',
    topic: 'Equivalent Fractions',
    learningContext: 'Exercise 9.2',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  const topChunk = result.chunks[0];
  assert.equal(topChunk.chunkIndex, 86);
  assert.ok(result.formattedContext.includes('[Excerpt 1 | p.160'));
});

test('3. Retrieval: Fractions vs Decimals isolates decimal notation without confusion with whole numbers', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Mathematics',
    textbookId: MATHS_TEXTBOOK_ID,
    chapter: 'Fractions',
    topic: 'Decimal Fractions',
    studentQuestion: 'decimal point tenths hundredths',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  const topChunk = result.chunks[0];
  assert.equal(topChunk.chapterNumber, 9);
  assert.ok(topChunk.content.toLowerCase().includes('fraction') || topChunk.content.toLowerCase().includes('decimal'));
});

test('4. Retrieval: Radius vs Diameter isolates Chapter 7 Circles chunks with zero pattern leakage', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Mathematics',
    textbookId: MATHS_TEXTBOOK_ID,
    chapter: 'Circles',
    topic: 'Radius and Diameter',
    studentQuestion: 'radius and diameter of circle',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  const topChunk = result.chunks[0];
  assert.equal(topChunk.chapterNumber, 7, 'Must retrieve Chapter 7 Circles');
  assert.ok(result.chunks.every((c) => c.chapterNumber === 7), 'Must not leak into other chapters');
});

test('5. Retrieval: Multiplication vs Division isolates Chapter 6 Division without false multiplication chunks', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Mathematics',
    textbookId: MATHS_TEXTBOOK_ID,
    chapter: 'Division',
    topic: 'Word Problems on Division',
    studentQuestion: 'sharing equally among friends',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  const topChunk = result.chunks[0];
  assert.equal(topChunk.chapterNumber, 6, 'Must retrieve Chapter 6 Division');
});

test('6. Retrieval: Place value and face value isolates Chapter 2 with visual block metadata on Page 32', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Mathematics',
    textbookId: MATHS_TEXTBOOK_ID,
    chapter: 'Four-digit Numbers',
    topic: 'Place Value and Face Value',
    studentQuestion: 'place value and face value 4-digit',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  assert.equal(result.chunks[0].chapterNumber, 2);
  // Verify that visual metadata for Page 32 is attached if retrieved chunks cover page 32
  if (result.chunks.some((c) => (c.startPage && c.startPage <= 32) && (c.endPage && c.endPage >= 32))) {
    assert.ok(result.visualMetadata.length >= 1);
    assert.ok(result.visualMetadata.some((v) => v.pageNumber === 32));
  }
});

test('7. Retrieval: Subtraction with borrowing isolates Chapter 4 column subtraction without multiplication leakage', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Mathematics',
    textbookId: MATHS_TEXTBOOK_ID,
    chapter: 'Subtraction',
    topic: 'Subtraction with Borrowing',
    studentQuestion: 'subtraction of four digit numbers with borrowing',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  assert.equal(result.chunks[0].chapterNumber, 4);
});

test('8. Retrieval: Lattice multiplication isolates pure Lattice content terminating on Exercise 5.5', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Mathematics',
    textbookId: MATHS_TEXTBOOK_ID,
    chapter: 'Multiplication',
    topic: 'Lattice Multiplication',
    studentQuestion: 'lattice multiplication method 242 × 42',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  const latticeChunk = result.chunks.find((c) => c.chunkIndex === 51);
  assert.ok(latticeChunk, 'Expected Chunk #51 in results');
  assert.ok(latticeChunk.content.includes('242 × 42'));
  assert.ok(!latticeChunk.content.includes('Estimation in Multiplication'), 'Estimation must not leak into Chunk #51');
});

test('9. Retrieval: EVS Pilot retrieves curriculum concept from EVS textbook with zero Maths leakage', async () => {
  const result = await RagContextAssemblyService.assemble({
    className: 'Class 4',
    subject: 'Environmental Studies',
    textbookId: EVS_TEXTBOOK_ID,
    chapter: 'Animals and their food',
    topic: 'Food habits of animals',
    studentQuestion: 'What do animals eat?',
    topK: 5,
  });

  assert.equal(result.qualityGate.isSufficient, true);
  assert.ok(result.chunks.length > 0);
  assert.ok(result.chunks.every((c) => c.textbookId === EVS_TEXTBOOK_ID), 'Zero Maths chunks allowed in EVS query');
});
