import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '../src/config/prisma';
import { parsePdfToPages } from '../src/services/pdfService';
import { buildUpdatedMathsChunks } from './verify_92_chunk_reconstruction';
import {
  buildChunkDocumentEmbeddingInput,
  generateEmbeddingsBatch,
  validateEmbedding
} from '../src/services/rag/embedding.service';

const MATHS_TEXTBOOK_ID = 'cmwwaq89n0001ovn3goxjvspb';
const EVS_TEXTBOOK_ID = 'cmwwe9l0h00015yd80c4w7qei';
const EXPECTED_EVS_CHUNKS_DIGEST = '3da07bb1aa9ee6707bfe47ff081d1d6228a8964ad44c12ae0b1dddad83bf950e';

async function computeChunksDigest(textbookId: string): Promise<{ count: number; digest: string }> {
  const chunks = await prisma.textbookChunk.findMany({
    where: { textbookId },
    orderBy: { chunkIndex: 'asc' },
  });
  const digest = crypto.createHash('sha256').update(
    chunks.map((c: any) => `${c.chunkIndex}:${c.contentHash}:${c.tokenCount}:${c.startPage}-${c.endPage}`).join('|')
  ).digest('hex');
  return { count: chunks.length, digest };
}

async function main() {
  console.log('================================================================');
  console.log('   PHASE 5D.2: CONTROLLED MATHEMATICS DATABASE RE-EXTRACTION   ');
  console.log('================================================================\n');

  // 1. Pre-execution safety verification
  console.log('--- Step 1: Pre-Execution Safety Verification ---');
  const backupSqlPath = path.resolve('backups/varchlearn_db_pre_phase5d2_2026-11-28T05-00-52-498Z.sql');
  const snapshotJsonPath = path.resolve('backups/maths_evs_snapshot_pre_phase5d2_2026-11-28T05-00-52-498Z.json');

  if (!fs.existsSync(backupSqlPath) || !fs.existsSync(snapshotJsonPath)) {
    throw new Error('Pre-execution backup files missing! Refusing to proceed.');
  }
  console.log(`Verified SQL backup: ${backupSqlPath} (${fs.statSync(backupSqlPath).size} bytes)`);
  console.log(`Verified JSON snapshot: ${snapshotJsonPath} (${fs.statSync(snapshotJsonPath).size} bytes)`);

  // Verify EVS baseline
  const evsBaseline = await computeChunksDigest(EVS_TEXTBOOK_ID);
  console.log(`EVS Baseline: ${evsBaseline.count} chunks, digest: ${evsBaseline.digest}`);
  if (evsBaseline.count !== 59 || evsBaseline.digest !== EXPECTED_EVS_CHUNKS_DIGEST) {
    throw new Error(`EVS baseline mismatch! Expected 59 chunks with digest ${EXPECTED_EVS_CHUNKS_DIGEST}, found ${evsBaseline.count} / ${evsBaseline.digest}`);
  }
  console.log('EVS Baseline strictly verified.\n');

  // 2. Prepare re-extracted rawText and updated 92 chunks
  console.log('--- Step 2: Preparing Coordinate-Aware Re-Extraction & Chunks ---');
  const { updatedChunks, rawText } = await buildUpdatedMathsChunks();
  console.log(`Re-extracted RawText length: ${rawText.length} characters.`);
  console.log(`Prepared ${updatedChunks.length} chunks.`);

  // Assert chunk requirements
  if (updatedChunks.length !== 92) {
    throw new Error(`Expected 92 updated chunks, got ${updatedChunks.length}`);
  }
  const uniqueTopics = new Set(updatedChunks.map(c => c.topicId));
  if (uniqueTopics.size !== 40) {
    throw new Error(`Expected 40 canonical topics, got ${uniqueTopics.size}`);
  }
  const chunk73 = updatedChunks[73];
  if (!chunk73.content.includes('Bhaskar took') || !chunk73.content.includes('₹ 40')) {
    throw new Error(`Chunk #73 truncated word problem restoration failed!`);
  }
  console.log('Chunk #73 restoration confirmed:');
  console.log(`   "${chunk73.content}"\n`);

  // 3. Generate Ollama Embeddings
  console.log('--- Step 3: Generating 768-d Ollama Embeddings ---');
  console.log(`Generating embeddings for ${updatedChunks.length} chunks in batches...`);

  const embeddingInputs = updatedChunks.map(chunk =>
    buildChunkDocumentEmbeddingInput(
      {
        chapterTitle: chunk.chapterTitle,
        topicTitle: chunk.topicTitle,
        content: chunk.content,
      },
      { className: 'Class 4', subject: 'Mathematics' }
    )
  );

  const batchSize = 16;
  const vectorsWithLiterals: string[] = [];

  for (let i = 0; i < embeddingInputs.length; i += batchSize) {
    const batch = embeddingInputs.slice(i, i + batchSize);
    const vecs = await generateEmbeddingsBatch(batch, { mode: 'document' });
    for (const vec of vecs) {
      const valid = validateEmbedding(vec, 768);
      vectorsWithLiterals.push(`[${valid.join(',')}]`);
    }
    process.stdout.write(`   Generated ${vectorsWithLiterals.length} / ${updatedChunks.length} embeddings...\r`);
  }
  console.log(`\nSuccessfully generated and validated ${vectorsWithLiterals.length} embeddings (all 768-d finite floats).\n`);

  // 4. Atomic PostgreSQL Transaction
  console.log('--- Step 4: Atomic PostgreSQL Transaction ---');
  console.log('Starting transaction...');

  await prisma.$transaction(async (tx) => {
    // 4a. Update Textbook rawText
    await tx.textbook.update({
      where: { id: MATHS_TEXTBOOK_ID },
      data: {
        extractedRawText: rawText,
      }
    });

    // 4b. Delete existing Mathematics chunks
    const deleteResult = await tx.textbookChunk.deleteMany({
      where: { textbookId: MATHS_TEXTBOOK_ID }
    });
    console.log(`   Deleted ${deleteResult.count} existing Mathematics chunks.`);

    // 4c. Insert updated 92 chunks with embeddings
    for (let i = 0; i < updatedChunks.length; i++) {
      const c = updatedChunks[i];
      const vectorLiteral = vectorsWithLiterals[i];

      await tx.$executeRaw`
        INSERT INTO "TextbookChunk" (
          "id",
          "textbookId",
          "chapterId",
          "topicId",
          "chapterNumber",
          "chapterTitle",
          "topicTitle",
          "chunkType",
          "startPage",
          "endPage",
          "chunkIndex",
          "content",
          "contentHash",
          "tokenCount",
          "embedding",
          "createdAt",
          "updatedAt"
        ) VALUES (
          ${c.id},
          ${c.textbookId},
          ${c.chapterId},
          ${c.topicId},
          ${c.chapterNumber},
          ${c.chapterTitle},
          ${c.topicTitle},
          ${c.chunkType},
          ${c.startPage},
          ${c.endPage},
          ${c.chunkIndex},
          ${c.content},
          ${c.contentHash},
          ${c.tokenCount},
          ${vectorLiteral}::vector(768),
          NOW(),
          NOW()
        )
      `;
    }
    console.log(`   Inserted 92 updated Mathematics chunks with new 768-d embeddings.`);
  }, { timeout: 60000 });

  console.log('Database transaction successfully committed!\n');

  // 5. Post-Execution Verification
  console.log('--- Step 5: Post-Execution Verification ---');
  const postMathsChunks = await prisma.textbookChunk.findMany({
    where: { textbookId: MATHS_TEXTBOOK_ID },
    orderBy: { chunkIndex: 'asc' }
  });
  console.log(`Total Mathematics chunks in DB: ${postMathsChunks.length}`);

  const postMathsTopics = new Set(postMathsChunks.map(c => c.topicId));
  console.log(`Total unique canonical topics associated: ${postMathsTopics.size}`);

  // Check embeddings in DB
  const embeddedResult: any = await prisma.$queryRaw`
    SELECT COUNT("embedding")::int as "embeddedCount"
    FROM "TextbookChunk"
    WHERE "textbookId" = ${MATHS_TEXTBOOK_ID}
  `;
  const embeddedCount = embeddedResult[0]?.embeddedCount ?? 0;
  console.log(`Total Mathematics chunks with valid vector(768) embeddings: ${embeddedCount}`);

  // Re-verify EVS textbook: absolute 0% regression check
  const postEvsBaseline = await computeChunksDigest(EVS_TEXTBOOK_ID);
  console.log(`Post-execution EVS: ${postEvsBaseline.count} chunks, digest: ${postEvsBaseline.digest}`);
  if (postEvsBaseline.count !== 59 || postEvsBaseline.digest !== EXPECTED_EVS_CHUNKS_DIGEST) {
    throw new Error(`CRITICAL ALARM: EVS was modified during Phase 5D.2 execution!`);
  }
  console.log('EVS textbook remains 100% UNTOUCHED (0% regression).\n');

  console.log('================================================================');
  console.log('   PHASE 5D.2 EXECUTION COMPLETED SUCCESSFULLY WITH ZERO ERRORS   ');
  console.log('================================================================');
}

main().catch((err) => {
  console.error('\n*** ERROR DURING PHASE 5D.2 EXECUTION ***', err);
  process.exit(1);
}).finally(() => {
  prisma.$disconnect();
});
