import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { prisma } from '../src/config/prisma';

const MATHS_TEXTBOOK_ID = 'cmwwaq89n0001ovn3goxjvspb';
const EVS_TEXTBOOK_ID = 'cmwwe9l0h00015yd80c4w7qei';
const EXPECTED_EVS_DIGEST = '3da07bb1aa9ee6707bfe47ff081d1d6228a8964ad44c12ae0b1dddad83bf950e';

test('1. Database Invariant: Mathematics corpus contains exactly 92 contiguous chunks (0-91)', async () => {
  const chunks = await prisma.textbookChunk.findMany({
    where: { textbookId: MATHS_TEXTBOOK_ID },
    orderBy: { chunkIndex: 'asc' },
    select: { chunkIndex: true, contentHash: true },
  });

  assert.equal(chunks.length, 92, 'Mathematics corpus MUST have exactly 92 chunks');
  for (let i = 0; i < 92; i++) {
    assert.equal(chunks[i].chunkIndex, i, `Chunk index at offset ${i} must be ${i}`);
  }
});

test('2. Database Invariant: Mathematics embeddings are 100% complete and 768-dimensional', async () => {
  const nullCountResult = await prisma.$queryRaw<Array<{ count: bigint | number }>>`
    SELECT count(*)::int as count
    FROM "TextbookChunk"
    WHERE "textbookId" = ${MATHS_TEXTBOOK_ID}
      AND embedding IS NULL;
  `;
  const nullCount = Number(nullCountResult[0]?.count || 0);
  assert.equal(nullCount, 0, 'Zero null embeddings permitted in Mathematics corpus');

  // Verify vector dimension from raw sql
  const rawDims = await prisma.$queryRaw<Array<{ dims: number }>>`
    SELECT vector_dims(embedding) as dims
    FROM "TextbookChunk"
    WHERE "textbookId" = ${MATHS_TEXTBOOK_ID}
    LIMIT 1;
  `;
  assert.equal(rawDims[0]?.dims, 768, 'Mathematics embeddings must be 768-dimensional');
});

test('3. Database Invariant: EVS pilot corpus contains exactly 59 contiguous chunks (0-58)', async () => {
  const chunks = await prisma.textbookChunk.findMany({
    where: { textbookId: EVS_TEXTBOOK_ID },
    orderBy: { chunkIndex: 'asc' },
    select: { chunkIndex: true },
  });

  assert.equal(chunks.length, 59, 'EVS corpus MUST have exactly 59 chunks');
  for (let i = 0; i < 59; i++) {
    assert.equal(chunks[i].chunkIndex, i, `Chunk index at offset ${i} must be ${i}`);
  }
});

test('4. Database Invariant: EVS pilot corpus SHA-256 digest is 100% identical (0% regression)', async () => {
  const chunks = await prisma.textbookChunk.findMany({
    where: { textbookId: EVS_TEXTBOOK_ID },
    orderBy: { chunkIndex: 'asc' },
  });

  const digest = crypto
    .createHash('sha256')
    .update(
      chunks.map((c: any) => `${c.chunkIndex}:${c.contentHash}:${c.tokenCount}:${c.startPage}-${c.endPage}`).join('|')
    )
    .digest('hex');

  assert.equal(digest, EXPECTED_EVS_DIGEST, 'EVS corpus digest must match expected Phase 5 baseline');
});

test('5. Database Invariant: Verified remediated Chunk #86 equations intact in PostgreSQL', async () => {
  const chunk86 = await prisma.textbookChunk.findFirst({
    where: { textbookId: MATHS_TEXTBOOK_ID, chunkIndex: 86 },
    select: { content: true },
  });

  assert.ok(chunk86, 'Chunk #86 must exist');
  assert.ok(chunk86.content.includes('2/3 = (2 × 2) / (3 × 2) = 4/6'));
  assert.ok(chunk86.content.includes('4/5 = (4 × 2) / (5 × 2) = 8/10'));
  assert.ok(!chunk86.content.includes('22/32'), 'Spurious 22/32 artifact must be 100% absent');
});
