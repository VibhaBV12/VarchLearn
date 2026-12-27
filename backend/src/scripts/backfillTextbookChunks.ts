import crypto from 'crypto';
import { prisma } from '../config/prisma';
import { ENV } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import {
  ChunkingTextbookInput,
  ChunkingResult,
  GeneratedTextbookChunk,
  TextbookChunkingService,
} from '../services/rag/chunking.service';
import {
  DEFAULT_EMBEDDING_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
  buildChunkDocumentEmbeddingInput,
  generateEmbeddingsBatch,
  validateEmbedding,
} from '../services/rag/embedding.service';

export interface BackfillTextbookRow {
  id: string;
  fileName: string;
  originalName: string;
  filePath: string;
  className: string;
  subject: string;
  pageCount: number;
  extractedRawText: string | null;
  chapters: Array<{
    id: string;
    number: number;
    title: string;
    topics: Array<{
      id: string;
      title: string;
      subtopics: string[];
      extractedConcepts: string[];
    }>;
  }>;
}

export interface ExistingChunkSummary {
  textbookId: string;
  totalChunks: number;
  embeddedChunks: number;
  minIndex: number | null;
  maxIndex: number | null;
}

export type IndexingStatus =
  | 'unindexed'
  | 'already_indexed'
  | 'partially_indexed'
  | 'count_mismatch';

export interface PreparedTextbookChunkRecord extends GeneratedTextbookChunk {
  hasValidEmbedding: boolean;
  embeddingDimensions: number;
}

export interface BackfillTextbookReport {
  textbookId: string;
  originalName: string;
  className: string;
  subject: string;
  eligible: boolean;
  skipReason: string | null;
  chapterCount: number;
  topicCount: number;
  generatedChunks: number;
  estimatedTotalTokens: number;
  embeddingsGenerated: number;
  skippedOrInvalidChunks: number;
  hasPageMetadata: boolean;
  existingChunkCount: number;
  existingEmbeddedCount: number;
  indexingStatus: IndexingStatus;
  concerns: string[];
  error: string | null;
}

export interface BackfillDryRunTotals {
  dryRun: true;
  totalTextbooksInspected: number;
  eligibleTextbooks: number;
  skippedTextbooks: number;
  skipReasons: Record<string, number>;
  alreadyIndexedTextbooks: number;
  partiallyIndexedTextbooks: number;
  existingChunkCount: number;
  totalChunksPrepared: number;
  totalTokensEstimated: number;
  totalEmbeddingsGenerated: number;
  totalSkippedOrInvalidChunks: number;
  ollamaFailures: number;
  chunkingFailures: number;
  estimatedProcessingTimeSeconds: number;
}

export interface BackfillDryRunResult {
  dryRun: true;
  batchSize: number;
  model: string;
  totals: BackfillDryRunTotals;
  textbooks: BackfillTextbookReport[];
}

export interface BackfillOptions {
  dryRun?: boolean;
  write?: boolean;
  batchSize?: number;
  limit?: number;
  textbookId?: string;
  skipEmbeddings?: boolean;
  onProgress?: (message: string) => void;
}

export interface PilotWriteChunkPayload extends GeneratedTextbookChunk {
  id: string;
  vectorLiteral: string;
}

export interface PilotWriteResult {
  dryRun: false;
  textbookId: string;
  originalName: string;
  className: string;
  subject: string;
  executed: boolean;
  stoppedReason: string | null;
  indexingStatusBefore: IndexingStatus;
  existingChunkCountBefore: number;
  preparedChunks: number;
  insertedChunks: number;
  embeddingsGenerated: number;
  estimatedTotalTokens: number;
  hasPageMetadata: boolean;
  warnings: string[];
}

export interface PilotWriteDependencies extends BackfillDependencies {
  insertChunksInTransaction: (
    textbookId: string,
    chunks: PilotWriteChunkPayload[],
    expectedMetadata?: {
      originalName: string;
      className: string;
      subject: string;
    }
  ) => Promise<number>;
}

export interface BackfillDependencies {
  fetchTextbooks: (filter: { textbookId?: string; limit?: number }) => Promise<BackfillTextbookRow[]>;
  getExistingChunkStats: (textbookIds: string[]) => Promise<Map<string, ExistingChunkSummary>>;
  chunkTextbook: (input: ChunkingTextbookInput) => ChunkingResult;
  embedBatch: (texts: string[], batchSize: number) => Promise<number[][]>;
}

const MIN_USABLE_RAW_TEXT_CHARS = 40;
const ESTIMATED_SECONDS_PER_CHUNK = 0.08;

function createDefaultDependencies(): BackfillDependencies {
  return {
    async fetchTextbooks({ textbookId, limit }) {
      return prisma.textbook.findMany({
        where: textbookId ? { id: textbookId } : undefined,
        take: limit,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          fileName: true,
          originalName: true,
          filePath: true,
          className: true,
          subject: true,
          pageCount: true,
          extractedRawText: true,
          chapters: {
            orderBy: { number: 'asc' },
            select: {
              id: true,
              number: true,
              title: true,
              topics: {
                select: {
                  id: true,
                  title: true,
                  subtopics: true,
                  extractedConcepts: true,
                },
              },
            },
          },
        },
      });
    },

    async getExistingChunkStats(textbookIds: string[]) {
      const map = new Map<string, ExistingChunkSummary>();
      if (textbookIds.length === 0) return map;

      // Strictly read-only aggregate inspection of existing TextbookChunk rows.
      const rows = await prisma.$queryRaw<
        Array<{
          textbookId: string;
          totalChunks: number;
          embeddedChunks: number;
          minIndex: number | null;
          maxIndex: number | null;
        }>
      >`
        SELECT
          "textbookId",
          COUNT(*)::int AS "totalChunks",
          COUNT("embedding")::int AS "embeddedChunks",
          MIN("chunkIndex")::int AS "minIndex",
          MAX("chunkIndex")::int AS "maxIndex"
        FROM "TextbookChunk"
        GROUP BY "textbookId"
      `;

      for (const row of rows) {
        if (textbookIds.includes(row.textbookId)) {
          map.set(row.textbookId, {
            textbookId: row.textbookId,
            totalChunks: Number(row.totalChunks),
            embeddedChunks: Number(row.embeddedChunks),
            minIndex: row.minIndex !== null ? Number(row.minIndex) : null,
            maxIndex: row.maxIndex !== null ? Number(row.maxIndex) : null,
          });
        }
      }
      return map;
    },

    chunkTextbook(input) {
      return TextbookChunkingService.chunkTextbook(input);
    },

    async embedBatch(texts, batchSize) {
      return generateEmbeddingsBatch(texts, {
        mode: 'document',
        batchSize,
      });
    },
  };
}

function classifyEligibility(row: BackfillTextbookRow): { eligible: boolean; skipReason: string | null } {
  if (row.extractedRawText === null || row.extractedRawText === undefined) {
    return { eligible: false, skipReason: 'Missing extractedRawText (NULL)' };
  }
  if (row.extractedRawText.trim().length < MIN_USABLE_RAW_TEXT_CHARS) {
    return {
      eligible: false,
      skipReason: `Insufficient extractedRawText (${row.extractedRawText.trim().length} chars < ${MIN_USABLE_RAW_TEXT_CHARS})`,
    };
  }
  return { eligible: true, skipReason: null };
}

function evaluateExistingIndexing(
  existing: ExistingChunkSummary | undefined,
  preparedCount: number | null
): { status: IndexingStatus; concerns: string[] } {
  const concerns: string[] = [];
  if (!existing || existing.totalChunks === 0) {
    return { status: 'unindexed', concerns };
  }

  const hasMissingEmbeddings = existing.embeddedChunks < existing.totalChunks;
  const hasIndexGaps =
    existing.minIndex !== 0 ||
    existing.maxIndex !== existing.totalChunks - 1;

  if (hasMissingEmbeddings) {
    concerns.push(
      `Partial embeddings: ${existing.embeddedChunks}/${existing.totalChunks} existing chunks have vectors.`
    );
  }
  if (hasIndexGaps) {
    concerns.push(
      `Non-contiguous existing chunkIndex range (${existing.minIndex ?? 'null'}..${existing.maxIndex ?? 'null'} for ${existing.totalChunks} chunks).`
    );
  }

  if (hasMissingEmbeddings || hasIndexGaps) {
    return { status: 'partially_indexed', concerns };
  }

  if (preparedCount !== null && existing.totalChunks !== preparedCount) {
    concerns.push(
      `Existing chunk count (${existing.totalChunks}) differs from newly chunked count (${preparedCount}).`
    );
    return { status: 'count_mismatch', concerns };
  }

  return { status: 'already_indexed', concerns };
}

/**
 * Executes a strict DRY-RUN backfill of existing textbooks:
 * reads textbooks + Chapter/Topic metadata, generates chunks & embeddings in memory per textbook,
 * prepares TextbookChunk-shaped records without writing to PostgreSQL, and returns a detailed report.
 */
export async function runTextbookBackfillDryRun(
  options: BackfillOptions = {},
  depsOverride: Partial<BackfillDependencies> = {}
): Promise<BackfillDryRunResult> {
  if (options.dryRun === false) {
    throw new AppError(
      'Write mode is disabled in Phase 5A. Backfill is strictly DRY-RUN ONLY until Phase 5B approval.',
      400
    );
  }

  const batchSize = options.batchSize ?? DEFAULT_EMBEDDING_BATCH_SIZE;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 128) {
    throw new AppError(`Invalid batchSize (${batchSize}); expected integer between 1 and 128.`, 400);
  }
  if (options.limit !== undefined && (!Number.isInteger(options.limit) || options.limit < 1)) {
    throw new AppError(`Invalid limit (${options.limit}); expected positive integer.`, 400);
  }

  const deps: BackfillDependencies = {
    ...createDefaultDependencies(),
    ...depsOverride,
  };
  const log = options.onProgress ?? (() => {});

  const textbooks = await deps.fetchTextbooks({
    textbookId: options.textbookId,
    limit: options.limit,
  });

  const existingStatsMap = await deps.getExistingChunkStats(textbooks.map((t) => t.id));

  // Track duplicate original filenames across textbook rows for diagnostic awareness
  const nameCounts = new Map<string, number>();
  for (const tb of textbooks) {
    nameCounts.set(tb.originalName, (nameCounts.get(tb.originalName) || 0) + 1);
  }

  const reports: BackfillTextbookReport[] = [];
  const skipReasons: Record<string, number> = {};

  let eligibleTextbooks = 0;
  let skippedTextbooks = 0;
  let alreadyIndexedTextbooks = 0;
  let partiallyIndexedTextbooks = 0;
  let totalExistingChunks = 0;
  let totalChunksPrepared = 0;
  let totalTokensEstimated = 0;
  let totalEmbeddingsGenerated = 0;
  let totalSkippedOrInvalidChunks = 0;
  let ollamaFailures = 0;
  let chunkingFailures = 0;

  for (let idx = 0; idx < textbooks.length; idx++) {
    const tb = textbooks[idx];
    const chapterCount = tb.chapters.length;
    const topicCount = tb.chapters.reduce((sum, ch) => sum + ch.topics.length, 0);
    const existing = existingStatsMap.get(tb.id);
    const existingChunkCount = existing?.totalChunks ?? 0;
    const existingEmbeddedCount = existing?.embeddedChunks ?? 0;
    totalExistingChunks += existingChunkCount;

    const baseConcerns: string[] = [];
    if ((nameCounts.get(tb.originalName) || 0) > 1) {
      baseConcerns.push(`Duplicate textbook filename in DB: "${tb.originalName}" appears ${nameCounts.get(tb.originalName)} times.`);
    }
    if (chapterCount === 0) {
      baseConcerns.push('Textbook has 0 persisted Chapter records; chunks will preserve unlinked or heading-detected chapters.');
    }

    const eligibility = classifyEligibility(tb);
    if (!eligibility.eligible) {
      skippedTextbooks++;
      const reason = eligibility.skipReason || 'Ineligible';
      skipReasons[reason] = (skipReasons[reason] || 0) + 1;

      const idxEval = evaluateExistingIndexing(existing, null);
      if (idxEval.status === 'already_indexed') alreadyIndexedTextbooks++;
      if (idxEval.status === 'partially_indexed' || idxEval.status === 'count_mismatch') {
        partiallyIndexedTextbooks++;
      }

      reports.push({
        textbookId: tb.id,
        originalName: tb.originalName,
        className: tb.className,
        subject: tb.subject,
        eligible: false,
        skipReason: reason,
        chapterCount,
        topicCount,
        generatedChunks: 0,
        estimatedTotalTokens: 0,
        embeddingsGenerated: 0,
        skippedOrInvalidChunks: 0,
        hasPageMetadata: false,
        existingChunkCount,
        existingEmbeddedCount,
        indexingStatus: idxEval.status,
        concerns: [...baseConcerns, ...idxEval.concerns],
        error: null,
      });
      log(`[${idx + 1}/${textbooks.length}] Skipped ${tb.id} (${tb.originalName}): ${reason}`);
      continue;
    }

    eligibleTextbooks++;
    log(`[${idx + 1}/${textbooks.length}] Processing ${tb.id} (${tb.originalName})...`);

    let chunkResult: ChunkingResult;
    try {
      chunkResult = deps.chunkTextbook({
        id: tb.id,
        className: tb.className,
        subject: tb.subject,
        pageCount: tb.pageCount,
        extractedRawText: tb.extractedRawText!,
        chapters: tb.chapters,
      });
    } catch (err: any) {
      chunkingFailures++;
      const idxEval = evaluateExistingIndexing(existing, null);
      if (idxEval.status === 'already_indexed') alreadyIndexedTextbooks++;
      if (idxEval.status === 'partially_indexed' || idxEval.status === 'count_mismatch') {
        partiallyIndexedTextbooks++;
      }

      reports.push({
        textbookId: tb.id,
        originalName: tb.originalName,
        className: tb.className,
        subject: tb.subject,
        eligible: true,
        skipReason: null,
        chapterCount,
        topicCount,
        generatedChunks: 0,
        estimatedTotalTokens: 0,
        embeddingsGenerated: 0,
        skippedOrInvalidChunks: 0,
        hasPageMetadata: false,
        existingChunkCount,
        existingEmbeddedCount,
        indexingStatus: idxEval.status,
        concerns: [...baseConcerns, ...idxEval.concerns],
        error: `Chunking failed: ${err?.message || String(err)}`,
      });
      continue;
    }

    const dedupSkippedCount = chunkResult.warnings.filter((w) => w.startsWith('Skipped duplicate chunk')).length;
    const validationInvalidCount = chunkResult.validation.isValid ? 0 : chunkResult.validation.issues.length;
    const skippedOrInvalidChunks = dedupSkippedCount + validationInvalidCount;

    if (!chunkResult.hasReliablePageMarkers) {
      baseConcerns.push('No physical [PAGE n] markers in extractedRawText; startPage/endPage remain null.');
    }
    if (!chunkResult.validation.isValid) {
      baseConcerns.push(
        `Chunk validation reported ${chunkResult.validation.issues.length} issue(s): ${chunkResult.validation.issues
          .map((i) => i.code)
          .join(', ')}`
      );
    }

    const idxEval = evaluateExistingIndexing(existing, chunkResult.chunks.length);
    if (idxEval.status === 'already_indexed') alreadyIndexedTextbooks++;
    if (idxEval.status === 'partially_indexed' || idxEval.status === 'count_mismatch') {
      partiallyIndexedTextbooks++;
    }

    totalChunksPrepared += chunkResult.chunks.length;
    totalTokensEstimated += chunkResult.totalTokens;
    totalSkippedOrInvalidChunks += skippedOrInvalidChunks;

    let embeddingsGenerated = 0;
    let textbookError: string | null = null;

    if (!options.skipEmbeddings && chunkResult.chunks.length > 0) {
      try {
        // Prepare records one textbook at a time using bounded batches, then discard vectors.
        const preparedRecords: PreparedTextbookChunkRecord[] = [];
        const embeddingInputs = chunkResult.chunks.map((chunk) =>
          buildChunkDocumentEmbeddingInput(chunk, {
            className: tb.className,
            subject: tb.subject,
          })
        );

        for (let start = 0; start < embeddingInputs.length; start += batchSize) {
          const sliceInputs = embeddingInputs.slice(start, start + batchSize);
          const sliceChunks = chunkResult.chunks.slice(start, start + batchSize);
          const rawVectors = await deps.embedBatch(sliceInputs, batchSize);

          if (!Array.isArray(rawVectors) || rawVectors.length !== sliceChunks.length) {
            throw new AppError(
              `Embedding batch count mismatch for textbook "${tb.id}": expected ${sliceChunks.length}, got ${
                Array.isArray(rawVectors) ? rawVectors.length : 'non-array'
              }.`,
              502
            );
          }

          for (let j = 0; j < sliceChunks.length; j++) {
            const validVec = validateEmbedding(rawVectors[j], EMBEDDING_DIMENSIONS);
            preparedRecords.push({
              ...sliceChunks[j],
              hasValidEmbedding: true,
              embeddingDimensions: validVec.length,
            });
            embeddingsGenerated++;
          }
        }

        // Discard temporary in-memory records immediately after validation for bounded memory.
        preparedRecords.length = 0;
      } catch (err: any) {
        ollamaFailures++;
        textbookError = `Embedding failed: ${err?.message || String(err)}`;
      }
    } else if (!options.skipEmbeddings && chunkResult.chunks.length === 0) {
      baseConcerns.push('Chunking produced 0 chunks from extractedRawText.');
    }

    totalEmbeddingsGenerated += embeddingsGenerated;

    reports.push({
      textbookId: tb.id,
      originalName: tb.originalName,
      className: tb.className,
      subject: tb.subject,
      eligible: true,
      skipReason: null,
      chapterCount,
      topicCount,
      generatedChunks: chunkResult.chunks.length,
      estimatedTotalTokens: chunkResult.totalTokens,
      embeddingsGenerated,
      skippedOrInvalidChunks,
      hasPageMetadata: chunkResult.hasReliablePageMarkers,
      existingChunkCount,
      existingEmbeddedCount,
      indexingStatus: idxEval.status,
      concerns: [...baseConcerns, ...idxEval.concerns],
      error: textbookError,
    });
  }

  const estimatedProcessingTimeSeconds = Number(
    (totalChunksPrepared * ESTIMATED_SECONDS_PER_CHUNK).toFixed(1)
  );

  return {
    dryRun: true,
    batchSize,
    model: ENV.ollamaEmbedModel,
    totals: {
      dryRun: true,
      totalTextbooksInspected: textbooks.length,
      eligibleTextbooks,
      skippedTextbooks,
      skipReasons,
      alreadyIndexedTextbooks,
      partiallyIndexedTextbooks,
      existingChunkCount: totalExistingChunks,
      totalChunksPrepared,
      totalTokensEstimated,
      totalEmbeddingsGenerated,
      totalSkippedOrInvalidChunks,
      ollamaFailures,
      chunkingFailures,
      estimatedProcessingTimeSeconds,
    },
    textbooks: reports,
  };
}

function createDefaultPilotDependencies(): PilotWriteDependencies {
  return {
    ...createDefaultDependencies(),
    async insertChunksInTransaction(textbookId, chunks, expectedMetadata) {
      return prisma.$transaction(
        async (tx) => {
          if (expectedMetadata) {
            const tbRows = await tx.$queryRaw<
              Array<{ originalName: string; className: string; subject: string }>
            >`
              SELECT "originalName", "className", "subject"
              FROM "Textbook"
              WHERE "id" = ${textbookId}
            `;
            const tbRow = tbRows[0];
            if (
              !tbRow ||
              tbRow.originalName !== expectedMetadata.originalName ||
              tbRow.className !== expectedMetadata.className ||
              tbRow.subject !== expectedMetadata.subject
            ) {
              throw new AppError(
                `Refusing to insert: textbook "${textbookId}" metadata changed or record was removed.`,
                409
              );
            }
          }

          const existingRows = await tx.$queryRaw<Array<{ cnt: number }>>`
            SELECT COUNT(*)::int AS cnt
            FROM "TextbookChunk"
            WHERE "textbookId" = ${textbookId}
          `;
          const existingCount = Number(existingRows[0]?.cnt ?? 0);
          if (existingCount > 0) {
            throw new AppError(
              `Refusing to insert: textbook "${textbookId}" already has ${existingCount} existing chunk(s).`,
              409
            );
          }

          let inserted = 0;
          for (const c of chunks) {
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
                ${c.vectorLiteral}::vector(768),
                NOW(),
                NOW()
              )
            `;
            inserted++;
          }

          if (inserted !== chunks.length) {
            throw new AppError(
              `Inserted chunk count mismatch for "${textbookId}": expected ${chunks.length}, inserted ${inserted}.`,
              500
            );
          }
          return inserted;
        },
        { timeout: 30_000 }
      );
    },
  };
}

function assertValidNonZeroVector(vector: unknown): number[] {
  const validVec = validateEmbedding(vector, EMBEDDING_DIMENSIONS);
  if (validVec.every((v) => v === 0)) {
    throw new AppError('Refusing placeholder zero embedding vector.', 502);
  }
  return validVec;
}

/**
 * Controlled Phase 5B single-textbook backfill pilot:
 * - Strictly requires an explicit `textbookId` (refuses bulk writes).
 * - Checks eligibility, chunking warnings/validation, and existing chunk state before writing.
 * - Stops without inserting if the textbook already has chunks.
 * - Generates and validates 768-d embeddings with `search_document: `, then inserts all chunks
 *   for that single textbook inside one atomic PostgreSQL transaction.
 */
export async function runSingleTextbookPilotWrite(
  options: Pick<BackfillOptions, 'textbookId' | 'batchSize' | 'onProgress'>,
  depsOverride: Partial<PilotWriteDependencies> = {}
): Promise<PilotWriteResult> {
  const textbookId = options.textbookId?.trim();
  if (!textbookId) {
    throw new AppError(
      'Single-textbook pilot write requires an explicit --textbook-id=<id>. Bulk writes are disabled in Phase 5B.',
      400
    );
  }

  const batchSize = options.batchSize ?? DEFAULT_EMBEDDING_BATCH_SIZE;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 128) {
    throw new AppError(`Invalid batchSize (${batchSize}); expected integer between 1 and 128.`, 400);
  }

  const deps: PilotWriteDependencies = {
    ...createDefaultPilotDependencies(),
    ...depsOverride,
  };
  const log = options.onProgress ?? (() => {});

  const rows = await deps.fetchTextbooks({ textbookId, limit: 2 });
  if (rows.length === 0) {
    throw new AppError(`Textbook "${textbookId}" was not found.`, 404);
  }
  if (rows.length > 1) {
    throw new AppError(`Expected single textbook for "${textbookId}", received ${rows.length}.`, 500);
  }

  const tb = rows[0];
  const existingMap = await deps.getExistingChunkStats([tb.id]);
  const existing = existingMap.get(tb.id);
  const existingChunkCountBefore = existing?.totalChunks ?? 0;

  const eligibility = classifyEligibility(tb);
  if (!eligibility.eligible) {
    return {
      dryRun: false,
      textbookId: tb.id,
      originalName: tb.originalName,
      className: tb.className,
      subject: tb.subject,
      executed: false,
      stoppedReason: `Ineligible textbook: ${eligibility.skipReason}`,
      indexingStatusBefore: evaluateExistingIndexing(existing, null).status,
      existingChunkCountBefore,
      preparedChunks: 0,
      insertedChunks: 0,
      embeddingsGenerated: 0,
      estimatedTotalTokens: 0,
      hasPageMetadata: false,
      warnings: [],
    };
  }

  const chunkResult = deps.chunkTextbook({
    id: tb.id,
    className: tb.className,
    subject: tb.subject,
    pageCount: tb.pageCount,
    extractedRawText: tb.extractedRawText!,
    chapters: tb.chapters,
  });

  const idxEval = evaluateExistingIndexing(existing, chunkResult.chunks.length);
  if (existingChunkCountBefore > 0) {
    return {
      dryRun: false,
      textbookId: tb.id,
      originalName: tb.originalName,
      className: tb.className,
      subject: tb.subject,
      executed: false,
      stoppedReason: `Textbook "${tb.id}" already has ${existingChunkCountBefore} existing chunk(s) (status: ${idxEval.status}). Stopping without modifying existing records.`,
      indexingStatusBefore: idxEval.status,
      existingChunkCountBefore,
      preparedChunks: chunkResult.chunks.length,
      insertedChunks: 0,
      embeddingsGenerated: 0,
      estimatedTotalTokens: chunkResult.totalTokens,
      hasPageMetadata: chunkResult.hasReliablePageMarkers,
      warnings: [...chunkResult.warnings, ...idxEval.concerns],
    };
  }

  if (chunkResult.chunks.length === 0) {
    return {
      dryRun: false,
      textbookId: tb.id,
      originalName: tb.originalName,
      className: tb.className,
      subject: tb.subject,
      executed: false,
      stoppedReason: 'Chunking produced 0 chunks.',
      indexingStatusBefore: idxEval.status,
      existingChunkCountBefore,
      preparedChunks: 0,
      insertedChunks: 0,
      embeddingsGenerated: 0,
      estimatedTotalTokens: 0,
      hasPageMetadata: chunkResult.hasReliablePageMarkers,
      warnings: chunkResult.warnings,
    };
  }

  if (!chunkResult.validation.isValid || chunkResult.warnings.length > 0) {
    const reasons = [
      ...chunkResult.warnings,
      ...chunkResult.validation.issues.map((i) => `${i.code}: ${i.message}`),
    ];
    return {
      dryRun: false,
      textbookId: tb.id,
      originalName: tb.originalName,
      className: tb.className,
      subject: tb.subject,
      executed: false,
      stoppedReason: `Preflight chunking check failed: ${reasons.join(' | ')}`,
      indexingStatusBefore: idxEval.status,
      existingChunkCountBefore,
      preparedChunks: chunkResult.chunks.length,
      insertedChunks: 0,
      embeddingsGenerated: 0,
      estimatedTotalTokens: chunkResult.totalTokens,
      hasPageMetadata: chunkResult.hasReliablePageMarkers,
      warnings: chunkResult.warnings,
    };
  }

  log(`[Pilot Write] Generating ${chunkResult.chunks.length} embeddings for ${tb.id} (${tb.originalName})...`);
  const embeddingInputs = chunkResult.chunks.map((chunk) =>
    buildChunkDocumentEmbeddingInput(chunk, {
      className: tb.className,
      subject: tb.subject,
    })
  );

  const payload: PilotWriteChunkPayload[] = [];
  for (let start = 0; start < embeddingInputs.length; start += batchSize) {
    const sliceInputs = embeddingInputs.slice(start, start + batchSize);
    const sliceChunks = chunkResult.chunks.slice(start, start + batchSize);
    const rawVectors = await deps.embedBatch(sliceInputs, batchSize);

    if (!Array.isArray(rawVectors) || rawVectors.length !== sliceChunks.length) {
      throw new AppError(
        `Embedding batch count mismatch for textbook "${tb.id}": expected ${sliceChunks.length}, got ${
          Array.isArray(rawVectors) ? rawVectors.length : 'non-array'
        }.`,
        502
      );
    }

    for (let j = 0; j < sliceChunks.length; j++) {
      const validVec = assertValidNonZeroVector(rawVectors[j]);
      payload.push({
        ...sliceChunks[j],
        id: `chk_${crypto.randomUUID().replace(/-/g, '')}`,
        vectorLiteral: `[${validVec.join(',')}]`,
      });
    }
  }

  log(`[Pilot Write] Inserting ${payload.length} chunks into TextbookChunk inside a single transaction...`);
  const insertedChunks = await deps.insertChunksInTransaction(tb.id, payload, {
    originalName: tb.originalName,
    className: tb.className,
    subject: tb.subject,
  });
  const embeddingsGenerated = payload.length;
  payload.length = 0;

  return {
    dryRun: false,
    textbookId: tb.id,
    originalName: tb.originalName,
    className: tb.className,
    subject: tb.subject,
    executed: true,
    stoppedReason: null,
    indexingStatusBefore: idxEval.status,
    existingChunkCountBefore,
    preparedChunks: chunkResult.chunks.length,
    insertedChunks,
    embeddingsGenerated,
    estimatedTotalTokens: chunkResult.totalTokens,
    hasPageMetadata: chunkResult.hasReliablePageMarkers,
    warnings: chunkResult.warnings,
  };
}

export function parseBackfillCliArgs(argv: string[]): BackfillOptions {
  const opts: BackfillOptions = { dryRun: true, write: false };

  for (const arg of argv) {
    if (arg === '--commit' || arg === '--dry-run=false') {
      throw new AppError(
        'Bulk commit flags are disabled in Phase 5B. Use --dry-run, or --write --textbook-id=<id> for the single-textbook pilot.',
        400
      );
    }
    if (arg === '--write') {
      opts.write = true;
      opts.dryRun = false;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
      opts.write = false;
    } else if (arg === '--skip-embeddings') {
      opts.skipEmbeddings = true;
    } else if (arg.startsWith('--batch-size=')) {
      opts.batchSize = Number(arg.split('=')[1]);
    } else if (arg.startsWith('--limit=')) {
      opts.limit = Number(arg.split('=')[1]);
    } else if (arg.startsWith('--textbook-id=')) {
      opts.textbookId = arg.split('=')[1];
    }
  }

  if (opts.write && !opts.textbookId?.trim()) {
    throw new AppError(
      'Write mode in Phase 5B is strictly limited to a single pilot textbook (--write --textbook-id=<id>). Bulk writes are disabled.',
      400
    );
  }

  return opts;
}

export function formatBackfillDryRunReport(result: BackfillDryRunResult): string {
  const lines: string[] = [];
  lines.push('=== VarchLearn TextbookChunk Backfill (DRY-RUN ONLY — ZERO DB WRITES) ===');
  lines.push(`Model: ${result.model} | Batch Size: ${result.batchSize}`);
  lines.push('');
  lines.push('--- Per-Textbook Summary ---');
  for (const tb of result.textbooks) {
    const status = tb.eligible ? 'ELIGIBLE' : `SKIPPED (${tb.skipReason})`;
    lines.push(
      `[${tb.textbookId}] ${tb.originalName} (${tb.className} / ${tb.subject}) | ${status} | ` +
        `Chapters=${tb.chapterCount} Topics=${tb.topicCount} | ` +
        `Chunks=${tb.generatedChunks} Tokens=${tb.estimatedTotalTokens} Embeddings=${tb.embeddingsGenerated} ` +
        `Skipped/Invalid=${tb.skippedOrInvalidChunks} | PageMeta=${tb.hasPageMetadata} | ` +
        `ExistingChunks=${tb.existingChunkCount} (${tb.indexingStatus})` +
        (tb.error ? ` | ERROR: ${tb.error}` : '')
    );
    if (tb.concerns.length > 0) {
      lines.push(`  Concerns: ${tb.concerns.join(' ; ')}`);
    }
  }
  lines.push('');
  lines.push('--- Aggregate Totals ---');
  lines.push(JSON.stringify(result.totals, null, 2));
  return lines.join('\n');
}

async function main() {
  const opts = parseBackfillCliArgs(process.argv.slice(2));
  if (opts.write) {
    const pilotResult = await runSingleTextbookPilotWrite({
      textbookId: opts.textbookId,
      batchSize: opts.batchSize,
      onProgress: (msg) => console.log(msg),
    });
    console.log('\n=== VarchLearn Phase 5B Single-Textbook Pilot Result ===');
    console.log(JSON.stringify(pilotResult, null, 2));
    if (!pilotResult.executed) {
      process.exitCode = 1;
    }
    return;
  }

  const result = await runTextbookBackfillDryRun({
    ...opts,
    onProgress: (msg) => console.log(msg),
  });
  console.log('\n' + formatBackfillDryRunReport(result));
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error('[Backfill Dry-Run Error]', err?.message || err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect().catch(() => {});
    });
}
