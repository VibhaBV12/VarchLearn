import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BackfillDependencies,
  BackfillTextbookRow,
  ExistingChunkSummary,
  PilotWriteDependencies,
  formatBackfillDryRunReport,
  parseBackfillCliArgs,
  runSingleTextbookPilotWrite,
  runTextbookBackfillDryRun,
} from '../src/scripts/backfillTextbookChunks';
import { EMBEDDING_DIMENSIONS } from '../src/services/rag/embedding.service';
import { prisma } from '../src/config/prisma';

function makeVector(seed = 0.05, length = EMBEDDING_DIMENSIONS): number[] {
  return Array.from({ length }, (_, i) => Number((seed + i * 0.0001).toFixed(6)));
}

function makeRow(overrides: Partial<BackfillTextbookRow> = {}): BackfillTextbookRow {
  return {
    id: 'tb-1',
    fileName: 'sample.pdf',
    originalName: 'Class_5_Science.pdf',
    filePath: 'uploads/sample.pdf',
    className: 'Class 5',
    subject: 'Science',
    pageCount: 10,
    extractedRawText: `
--- [PAGE 1] ---
Chapter 1: Matter and States

1. Solids and Liquids
Solids keep a fixed shape and volume because particles are closely packed together.
Liquids flow easily and take the shape of the container they are poured into.
`.trim(),
    chapters: [
      {
        id: 'ch-1',
        number: 1,
        title: 'Matter and States',
        topics: [{ id: 'top-1', title: 'Solids and Liquids', subtopics: [], extractedConcepts: [] }],
      },
    ],
    ...overrides,
  };
}

test('Dry-run backfill: processes valid textbook, preserves document prefix, and never calls Prisma writes', async () => {
  const capturedInputs: string[] = [];
  const writeMethods = ['create', 'createMany', 'update', 'updateMany', 'delete', 'deleteMany'] as const;

  // Guard real prisma write methods and raw execution helpers against any invocation
  const originalChunkModel = (prisma as any).textbookChunk;
  const originalTextbookModel = (prisma as any).textbook;
  const originalExecuteRaw = (prisma as any).$executeRaw;
  const originalExecuteRawUnsafe = (prisma as any).$executeRawUnsafe;

  const makeWriteGuard = (label: string) =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (writeMethods.includes(prop as any)) {
            return () => {
              throw new Error(`FORBIDDEN_WRITE: ${label}.${String(prop)} must never be called in dry-run`);
            };
          }
          return undefined;
        },
      }
    );

  (prisma as any).textbookChunk = makeWriteGuard('prisma.textbookChunk');
  (prisma as any).textbook = makeWriteGuard('prisma.textbook');
  (prisma as any).$executeRaw = () => {
    throw new Error('FORBIDDEN_WRITE: prisma.$executeRaw must never be called in dry-run');
  };
  (prisma as any).$executeRawUnsafe = () => {
    throw new Error('FORBIDDEN_WRITE: prisma.$executeRawUnsafe must never be called in dry-run');
  };

  try {
    const deps: BackfillDependencies = {
      fetchTextbooks: async () => [makeRow()],
      getExistingChunkStats: async () => new Map(),
      chunkTextbook: (input) => {
        const { TextbookChunkingService } = require('../src/services/rag/chunking.service');
        return TextbookChunkingService.chunkTextbook(input);
      },
      embedBatch: async (texts) => {
        capturedInputs.push(...texts);
        return texts.map((_, idx) => makeVector(0.1 + idx * 0.01));
      },
    };

    const result = await runTextbookBackfillDryRun({ dryRun: true, batchSize: 4 }, deps);

    assert.equal(result.dryRun, true);
    assert.equal(result.totals.totalTextbooksInspected, 1);
    assert.equal(result.totals.eligibleTextbooks, 1);
    assert.equal(result.totals.skippedTextbooks, 0);
    assert.ok(result.totals.totalChunksPrepared >= 1);
    assert.equal(result.totals.totalEmbeddingsGenerated, result.totals.totalChunksPrepared);
    assert.equal(result.totals.ollamaFailures, 0);
    assert.equal(result.totals.chunkingFailures, 0);

    assert.equal(result.textbooks[0].eligible, true);
    assert.equal(result.textbooks[0].hasPageMetadata, true);
    assert.equal(result.textbooks[0].indexingStatus, 'unindexed');
    assert.ok(capturedInputs.every((t) => t.startsWith('search_document: ')));
    assert.ok(formatBackfillDryRunReport(result).includes('DRY-RUN ONLY'));
  } finally {
    (prisma as any).textbookChunk = originalChunkModel;
    (prisma as any).textbook = originalTextbookModel;
    (prisma as any).$executeRaw = originalExecuteRaw;
    (prisma as any).$executeRawUnsafe = originalExecuteRawUnsafe;
  }
});

test('Dry-run backfill: skips textbook without extractedRawText and reports reason', async () => {
  const deps: Partial<BackfillDependencies> = {
    fetchTextbooks: async () => [
      makeRow({ id: 'tb-null', originalName: 'Seeded_Empty.pdf', extractedRawText: null }),
      makeRow({ id: 'tb-short', originalName: 'Tiny.pdf', extractedRawText: 'Too short.' }),
    ],
    getExistingChunkStats: async () => new Map(),
    embedBatch: async () => {
      throw new Error('embedBatch should not be called for ineligible textbooks');
    },
  };

  const result = await runTextbookBackfillDryRun({ dryRun: true }, deps);

  assert.equal(result.totals.totalTextbooksInspected, 2);
  assert.equal(result.totals.eligibleTextbooks, 0);
  assert.equal(result.totals.skippedTextbooks, 2);
  assert.equal(result.textbooks[0].eligible, false);
  assert.match(result.textbooks[0].skipReason || '', /NULL/i);
  assert.equal(result.textbooks[1].eligible, false);
  assert.match(result.textbooks[1].skipReason || '', /Insufficient/i);
});

test('Dry-run backfill: handles textbook with no chapters and textbook with no page markers', async () => {
  const noChapters = makeRow({
    id: 'tb-no-ch',
    extractedRawText: `
Chapter 1: Light Energy
Light travels in straight lines and reflects off smooth mirrors clearly.
`.trim(),
    chapters: [],
  });

  const noMarkers = makeRow({
    id: 'tb-no-pages',
    extractedRawText: `
Chapter 1: Sound Waves
Sound is produced by vibrating objects and travels through air, liquids, and solids.
`.trim(),
  });

  const result = await runTextbookBackfillDryRun(
    { dryRun: true },
    {
      fetchTextbooks: async () => [noChapters, noMarkers],
      getExistingChunkStats: async () => new Map(),
      embedBatch: async (texts) => texts.map(() => makeVector()),
    }
  );

  assert.equal(result.totals.eligibleTextbooks, 2);
  assert.equal(result.textbooks[0].chapterCount, 0);
  assert.ok(result.textbooks[0].generatedChunks >= 1);
  assert.ok(result.textbooks[0].concerns.some((c) => /0 persisted Chapter/i.test(c)));

  assert.equal(result.textbooks[1].hasPageMetadata, false);
  assert.ok(result.textbooks[1].concerns.some((c) => /startPage\/endPage remain null/i.test(c)));
});

test('Dry-run backfill: detects already partially indexed textbook without silently skipping', async () => {
  const existingMap = new Map<string, ExistingChunkSummary>([
    [
      'tb-partial',
      {
        textbookId: 'tb-partial',
        totalChunks: 3,
        embeddedChunks: 1,
        minIndex: 0,
        maxIndex: 4,
      },
    ],
  ]);

  const result = await runTextbookBackfillDryRun(
    { dryRun: true },
    {
      fetchTextbooks: async () => [makeRow({ id: 'tb-partial' })],
      getExistingChunkStats: async () => existingMap,
      embedBatch: async (texts) => texts.map(() => makeVector()),
    }
  );

  assert.equal(result.totals.partiallyIndexedTextbooks, 1);
  assert.equal(result.totals.existingChunkCount, 3);
  assert.equal(result.textbooks[0].indexingStatus, 'partially_indexed');
  assert.equal(result.textbooks[0].existingChunkCount, 3);
  assert.equal(result.textbooks[0].existingEmbeddedCount, 1);
  assert.ok(result.textbooks[0].concerns.some((c) => /Partial embeddings/i.test(c)));
  assert.ok(result.textbooks[0].concerns.some((c) => /Non-contiguous/i.test(c)));
});

test('Dry-run backfill: isolates Ollama failure and chunking failure per textbook without stopping others', async () => {
  const tbChunkFail = makeRow({ id: 'tb-chunk-err', originalName: 'Broken_Chunker.pdf' });
  const tbOllamaFail = makeRow({ id: 'tb-ollama-err', originalName: 'Ollama_Fail.pdf' });
  const tbSuccess = makeRow({ id: 'tb-ok', originalName: 'Healthy.pdf' });

  let embedCall = 0;
  const result = await runTextbookBackfillDryRun(
    { dryRun: true },
    {
      fetchTextbooks: async () => [tbChunkFail, tbOllamaFail, tbSuccess],
      getExistingChunkStats: async () => new Map(),
      chunkTextbook: (input) => {
        if (input.id === 'tb-chunk-err') {
          throw new Error('Simulated chunking crash');
        }
        const { TextbookChunkingService } = require('../src/services/rag/chunking.service');
        return TextbookChunkingService.chunkTextbook(input);
      },
      embedBatch: async (texts) => {
        embedCall++;
        if (embedCall === 1) {
          throw new Error('Ollama connection refused (ECONNREFUSED)');
        }
        return texts.map(() => makeVector());
      },
    }
  );

  assert.equal(result.totals.totalTextbooksInspected, 3);
  assert.equal(result.totals.chunkingFailures, 1);
  assert.equal(result.totals.ollamaFailures, 1);
  assert.match(result.textbooks[0].error || '', /Chunking failed/i);
  assert.match(result.textbooks[1].error || '', /Embedding failed/i);
  assert.equal(result.textbooks[2].error, null);
  assert.ok(result.textbooks[2].embeddingsGenerated >= 1);
});

test('Dry-run backfill: rejects empty or invalid embedding results and refuses write mode', async () => {
  // Invalid dimension returned by embedBatch
  const badDimRes = await runTextbookBackfillDryRun(
    { dryRun: true },
    {
      fetchTextbooks: async () => [makeRow({ id: 'tb-bad-dim' })],
      getExistingChunkStats: async () => new Map(),
      embedBatch: async () => [makeVector(0.1, 128)],
    }
  );
  assert.equal(badDimRes.totals.ollamaFailures, 1);
  assert.match(badDimRes.textbooks[0].error || '', /expected 768, received 128/i);

  // Empty array returned by embedBatch
  const emptyVecRes = await runTextbookBackfillDryRun(
    { dryRun: true },
    {
      fetchTextbooks: async () => [makeRow({ id: 'tb-empty-vec' })],
      getExistingChunkStats: async () => new Map(),
      embedBatch: async () => [],
    }
  );
  assert.equal(emptyVecRes.totals.ollamaFailures, 1);
  assert.match(emptyVecRes.textbooks[0].error || '', /count mismatch/i);

  // Write mode strictly refused in runTextbookBackfillDryRun and bulk CLI
  await assert.rejects(
    () => runTextbookBackfillDryRun({ dryRun: false }),
    /Write mode is disabled in Phase 5A/i
  );
  assert.throws(
    () => parseBackfillCliArgs(['--write']),
    /strictly limited to a single pilot textbook/i
  );
  assert.doesNotThrow(() => parseBackfillCliArgs(['--write', '--textbook-id=tb-pilot-1']));
});

test('Single-textbook pilot write: inserts atomically with search_document prefix, stops on rerun, and rolls back on failure', async () => {
  const capturedInputs: string[] = [];
  let insertedPayloads: Array<{ textbookId: string; chunkIndex: number; vectorLiteral: string }> = [];

  const pilotDeps: Partial<PilotWriteDependencies> = {
    fetchTextbooks: async ({ textbookId }) => [makeRow({ id: textbookId || 'tb-pilot-1' })],
    getExistingChunkStats: async () => new Map(),
    embedBatch: async (texts) => {
      capturedInputs.push(...texts);
      return texts.map((_, idx) => makeVector(0.1 + idx * 0.01));
    },
    insertChunksInTransaction: async (textbookId, chunks) => {
      insertedPayloads = chunks.map((c) => ({
        textbookId,
        chunkIndex: c.chunkIndex,
        vectorLiteral: c.vectorLiteral,
      }));
      return chunks.length;
    },
  };

  const res = await runSingleTextbookPilotWrite(
    { textbookId: 'tb-pilot-1', batchSize: 4 },
    pilotDeps
  );

  assert.equal(res.executed, true);
  assert.equal(res.textbookId, 'tb-pilot-1');
  assert.equal(res.insertedChunks, res.preparedChunks);
  assert.equal(res.embeddingsGenerated, res.preparedChunks);
  assert.ok(capturedInputs.every((t) => t.startsWith('search_document: ')));
  assert.equal(insertedPayloads.length, res.preparedChunks);
  assert.ok(insertedPayloads[0].vectorLiteral.startsWith('['));

  // Rejects bulk write without textbookId
  await assert.rejects(
    () => runSingleTextbookPilotWrite({}),
    /explicit --textbook-id/i
  );

  // Stops without inserting if textbook already has existing chunks
  let insertCalledOnRerun = false;
  const rerunRes = await runSingleTextbookPilotWrite(
    { textbookId: 'tb-pilot-1' },
    {
      ...pilotDeps,
      getExistingChunkStats: async () =>
        new Map([
          [
            'tb-pilot-1',
            {
              textbookId: 'tb-pilot-1',
              totalChunks: res.preparedChunks,
              embeddedChunks: res.preparedChunks,
              minIndex: 0,
              maxIndex: res.preparedChunks - 1,
            },
          ],
        ]),
      insertChunksInTransaction: async () => {
        insertCalledOnRerun = true;
        return 0;
      },
    }
  );
  assert.equal(rerunRes.executed, false);
  assert.equal(rerunRes.indexingStatusBefore, 'already_indexed');
  assert.equal(insertCalledOnRerun, false);

  // Rejects placeholder all-zero embedding vector before inserting anything
  let insertCalledOnZeroVec = false;
  await assert.rejects(
    () =>
      runSingleTextbookPilotWrite(
        { textbookId: 'tb-pilot-1' },
        {
          ...pilotDeps,
          embedBatch: async (texts) => texts.map(() => new Array(EMBEDDING_DIMENSIONS).fill(0)),
          insertChunksInTransaction: async () => {
            insertCalledOnZeroVec = true;
            return 0;
          },
        }
      ),
    /zero embedding vector/i
  );
  assert.equal(insertCalledOnZeroVec, false);
});

test('Dry-run backfill: keeps repeated uploads of the same PDF independently scoped per textbookId', async () => {
  const uploadA = makeRow({ id: 'tb-upload-a', originalName: 'Repeated_Book.pdf' });
  const uploadB = makeRow({ id: 'tb-upload-b', originalName: 'Repeated_Book.pdf' });

  const result = await runTextbookBackfillDryRun(
    { dryRun: true },
    {
      fetchTextbooks: async () => [uploadA, uploadB],
      getExistingChunkStats: async () => new Map(),
      embedBatch: async (texts) => texts.map(() => makeVector()),
    }
  );

  assert.equal(result.totals.totalTextbooksInspected, 2);
  assert.equal(result.totals.eligibleTextbooks, 2);
  assert.equal(result.textbooks.length, 2);
  assert.equal(result.textbooks[0].textbookId, 'tb-upload-a');
  assert.equal(result.textbooks[1].textbookId, 'tb-upload-b');
  assert.equal(result.textbooks[0].generatedChunks, result.textbooks[1].generatedChunks);
  assert.equal(
    result.totals.totalChunksPrepared,
    result.textbooks[0].generatedChunks + result.textbooks[1].generatedChunks
  );
  assert.ok(result.textbooks[0].concerns.some((c) => /Duplicate textbook filename.*appears 2 times/i.test(c)));
  assert.ok(result.textbooks[1].concerns.some((c) => /Duplicate textbook filename.*appears 2 times/i.test(c)));
});

test('Pilot write: passes expected textbook metadata precondition to insertChunksInTransaction', async () => {
  let receivedMeta: { originalName: string; className: string; subject: string } | undefined;

  const pilotRes = await runSingleTextbookPilotWrite(
    { textbookId: 'tb-pilot-meta' },
    {
      fetchTextbooks: async () => [
        makeRow({
          id: 'tb-pilot-meta',
          originalName: '4th English Maths Part 1 2026-27_compressed.pdf',
          className: 'Class 4',
          subject: 'Mathematics',
        }),
      ],
      getExistingChunkStats: async () => new Map(),
      embedBatch: async (texts) => texts.map((_, i) => makeVector(0.1 + i * 0.01)),
      insertChunksInTransaction: async (_textbookId, chunks, expectedMeta) => {
        receivedMeta = expectedMeta;
        return chunks.length;
      },
    }
  );

  assert.equal(pilotRes.executed, true);
  assert.deepEqual(receivedMeta, {
    originalName: '4th English Maths Part 1 2026-27_compressed.pdf',
    className: 'Class 4',
    subject: 'Mathematics',
  });
});
