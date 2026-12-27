import { prisma } from '../src/config/prisma';
import crypto from 'crypto';

const MATHS_ID = 'cmwwaq89n0001ovn3goxjvspb';
const EVS_ID = 'cmwwe9l0h00015yd80c4w7qei';
const EXPECTED_EVS_CHUNKS_DIGEST = '3da07bb1aa9ee6707bfe47ff081d1d6228a8964ad44c12ae0b1dddad83bf950e';

async function runAudit() {
  console.log('=== PHASE 5D.2 POST-EXECUTION COMPREHENSIVE AUDIT ===\n');

  // 1. Mathematics Textbook Record
  const maths = await prisma.textbook.findUniqueOrThrow({
    where: { id: MATHS_ID },
    include: {
      chapters: {
        orderBy: { number: 'asc' },
        include: { topics: true }
      },
      chunks: {
        orderBy: { chunkIndex: 'asc' }
      }
    }
  });

  console.log('1. MATHEMATICS CORPUS INTEGRITY:');
  console.log(`- Textbook ID: ${maths.id}`);
  console.log(`- Title / Original Name: ${maths.originalName}`);
  console.log(`- Extracted RawText Length: ${maths.extractedRawText?.length} characters`);
  console.log(`- Total Chapters: ${maths.chapters.length} (Expected: 9)`);

  const totalTopics = maths.chapters.reduce((sum, ch) => sum + ch.topics.length, 0);
  console.log(`- Total Topics: ${totalTopics} (Expected: 40 canonical)`);
  console.log(`- Total Chunks: ${maths.chunks.length} (Expected: 92)`);

  const associatedTopicIds = new Set(maths.chunks.map(c => c.topicId).filter(Boolean));
  console.log(`- Canonical Topics Associated: ${associatedTopicIds.size} / 40`);

  const nullTopicChunks = maths.chunks.filter(c => !c.topicId);
  console.log(`- Chunks with Null Topic: ${nullTopicChunks.length} (Expected: 0)`);

  // Check 768-d embeddings
  const embeddedResult: any = await prisma.$queryRaw`
    SELECT COUNT("embedding")::int as "count"
    FROM "TextbookChunk"
    WHERE "textbookId" = ${MATHS_ID}
  `;
  console.log(`- Stored 768-d Embeddings: ${embeddedResult[0]?.count} / 92`);

  // Check problem #73
  const c73 = maths.chunks.find(c => c.chunkIndex === 73);
  console.log('\n2. PROBLEM #73 RESTORATION:');
  console.log(`- Chunk Index: ${c73?.chunkIndex} (Pages ${c73?.startPage}-${c73?.endPage})`);
  console.log(`- Content: "${c73?.content}"`);
  console.log(`- Token Count: ${c73?.tokenCount}`);

  // Check Chapter 9 fractions
  const ch9Chunks = maths.chunks.filter(c => c.chapterNumber === 9);
  let ch9FractionsCount = 0;
  ch9Chunks.forEach(c => {
    if (/\d+\/\d+/.test(c.content)) ch9FractionsCount++;
  });
  console.log('\n3. CHAPTER 9 FRACTION RECOVERY:');
  console.log(`- Ch 9 Chunks with Reconstructed Fractions: ${ch9FractionsCount} / ${ch9Chunks.length}`);
  const c86 = maths.chunks.find(c => c.chunkIndex === 86);
  console.log(`- Chunk #86 Snippet:\n  "${c86?.content.slice(0, 200).replace(/\n/g, ' ')}..."`);

  // Check mathematical symbols
  let rupeeCount = 0, multCount = 0, divCount = 0, cm2Count = 0;
  maths.chunks.forEach(c => {
    if (c.content.includes('₹')) rupeeCount++;
    if (c.content.includes('×')) multCount++;
    if (c.content.includes('÷')) divCount++;
    if (c.content.includes('cm²')) cm2Count++;
  });
  console.log('\n4. MATHEMATICAL SYMBOLS:');
  console.log(`- Chunks with Indian Rupee (₹): ${rupeeCount}`);
  console.log(`- Chunks with Multiplication (×): ${multCount}`);
  console.log(`- Chunks with Division (÷): ${divCount}`);
  console.log(`- Chunks with Area (cm²): ${cm2Count}`);

  // 5. EVS Regression Check
  console.log('\n5. EVS PILOT PRESERVATION:');
  const evs = await prisma.textbook.findUniqueOrThrow({
    where: { id: EVS_ID },
    include: {
      chapters: { include: { topics: true } },
      chunks: { orderBy: { chunkIndex: 'asc' } }
    }
  });
  console.log(`- EVS Textbook ID: ${evs.id}`);
  console.log(`- EVS Chapters: ${evs.chapters.length} (Expected: 12)`);
  console.log(`- EVS Chunks: ${evs.chunks.length} (Expected: 59)`);

  const evsChunksDigest = crypto.createHash('sha256').update(
    evs.chunks.map((c: any) => `${c.chunkIndex}:${c.contentHash}:${c.tokenCount}:${c.startPage}-${c.endPage}`).join('|')
  ).digest('hex');
  console.log(`- EVS Chunks Digest: ${evsChunksDigest}`);
  console.log(`- Expected Digest:   ${EXPECTED_EVS_CHUNKS_DIGEST}`);
  console.log(`- Match: ${evsChunksDigest === EXPECTED_EVS_CHUNKS_DIGEST ? 'PERFECT 100% MATCH (0% REGRESSION)' : 'MISMATCH'}`);

  // 6. RAG Setting
  console.log('\n6. RAG SYSTEM SETTING:');
  console.log(`- RAG_ENABLED: ${process.env.RAG_ENABLED ?? 'false'}`);
}

runAudit().catch(console.error).finally(() => prisma.$disconnect());
