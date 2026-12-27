import { prisma } from '../src/config/prisma';

async function main() {
  const MATHS_ID = 'cmwwaq89n0001ovn3goxjvspb';

  // Chunks 31 & 32
  console.log('========================================================');
  console.log('=== CHUNK #31 & CHUNK #32 INSPECTION ===');
  console.log('========================================================');
  const c31 = await prisma.textbookChunk.findFirst({ where: { textbookId: MATHS_ID, chunkIndex: 31 } });
  const c32 = await prisma.textbookChunk.findFirst({ where: { textbookId: MATHS_ID, chunkIndex: 32 } });
  console.log(`--- Chunk #31 (Pages: ${c31?.startPage}-${c31?.endPage}, Topic: ${c31?.topicTitle}, Tokens: ${c31?.tokenCount}) ---`);
  console.log('Tail of #31:\n', c31?.content.slice(-300));
  console.log(`\n--- Chunk #32 (Pages: ${c32?.startPage}-${c32?.endPage}, Topic: ${c32?.topicTitle}, Tokens: ${c32?.tokenCount}) ---`);
  console.log('Head of #32:\n', c32?.content.slice(0, 300));

  // Chunks 44 & 45
  console.log('\n========================================================');
  console.log('=== CHUNK #44 & CHUNK #45 INSPECTION ===');
  console.log('========================================================');
  const c44 = await prisma.textbookChunk.findFirst({ where: { textbookId: MATHS_ID, chunkIndex: 44 } });
  const c45 = await prisma.textbookChunk.findFirst({ where: { textbookId: MATHS_ID, chunkIndex: 45 } });
  console.log(`--- Chunk #44 (Pages: ${c44?.startPage}-${c44?.endPage}, Topic: ${c44?.topicTitle}, Tokens: ${c44?.tokenCount}) ---`);
  console.log('Tail of #44:\n', c44?.content.slice(-300));
  console.log(`\n--- Chunk #45 (Pages: ${c45?.startPage}-${c45?.endPage}, Topic: ${c45?.topicTitle}, Tokens: ${c45?.tokenCount}) ---`);
  console.log('Head of #45:\n', c45?.content.slice(0, 300));

  // Chunks 51 & 52
  console.log('\n========================================================');
  console.log('=== CHUNK #51 & CHUNK #52 INSPECTION ===');
  console.log('========================================================');
  const c51 = await prisma.textbookChunk.findFirst({ where: { textbookId: MATHS_ID, chunkIndex: 51 } });
  const c52 = await prisma.textbookChunk.findFirst({ where: { textbookId: MATHS_ID, chunkIndex: 52 } });
  console.log(`--- Chunk #51 (Pages: ${c51?.startPage}-${c51?.endPage}, Topic: ${c51?.topicTitle}, Tokens: ${c51?.tokenCount}) ---`);
  console.log('Tail of #51:\n', c51?.content.slice(-300));
  console.log(`\n--- Chunk #52 (Pages: ${c52?.startPage}-${c52?.endPage}, Topic: ${c52?.topicTitle}, Tokens: ${c52?.tokenCount}) ---`);
  console.log('Head of #52:\n', c52?.content.slice(0, 300));
}

main().catch(console.error).finally(() => prisma.$disconnect());
