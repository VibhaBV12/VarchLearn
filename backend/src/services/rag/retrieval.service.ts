import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import {
  EMBEDDING_DIMENSIONS,
  generateQueryEmbedding,
  validateEmbedding,
} from './embedding.service';

export const DEFAULT_VECTOR_WEIGHT = 0.65;
export const DEFAULT_FTS_WEIGHT = 0.35;
export const DEFAULT_RRF_K = 60;
export const DEFAULT_CANDIDATE_POOL = 20;
export const DEFAULT_TOP_K = 5;
export const MAX_TOP_K = 25;
export const MAX_CANDIDATE_POOL = 50;
export const MAX_FTS_TERMS = 32;

/**
 * English stopword set aligned with PostgreSQL `'english'` text search configuration
 * so relaxed OR-based lexeme queries focus on discriminating content terms.
 */
const ENGLISH_STOPWORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and',
  'any', 'are', 'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below',
  'between', 'both', 'but', 'by', 'can', 'cannot', 'could', 'did', 'do', 'does',
  'doing', 'down', 'during', 'each', 'few', 'for', 'from', 'further', 'had', 'has',
  'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his',
  'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'me',
  'might', 'more', 'most', 'must', 'my', 'myself', 'no', 'nor', 'not', 'now', 'of',
  'off', 'on', 'once', 'only', 'or', 'other', 'our', 'ours', 'ourselves', 'out',
  'over', 'own', 'same', 'she', 'should', 'so', 'some', 'such', 'than', 'that',
  'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'these', 'they',
  'this', 'those', 'through', 'to', 'too', 'under', 'until', 'up', 'very', 'was',
  'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why',
  'will', 'with', 'would', 'you', 'your', 'yours', 'yourself', 'yourselves',
]);

export interface ChunkCandidateRecord {
  id: string;
  textbookId: string;
  chapterId: string | null;
  topicId: string | null;
  chapterNumber: number | null;
  chapterTitle: string | null;
  topicTitle: string | null;
  chunkType: string;
  startPage: number | null;
  endPage: number | null;
  chunkIndex: number;
  content: string;
  tokenCount: number;
}

export interface VectorCandidateRow extends ChunkCandidateRecord {
  similarity: number;
}

export interface FtsCandidateRow extends ChunkCandidateRecord {
  ftsScore: number;
}

export interface HybridRetrievedChunk extends ChunkCandidateRecord {
  rrfScore: number;
  vectorRank: number | null;
  vectorSimilarity: number | null;
  ftsRank: number | null;
  ftsScore: number | null;
}

export interface HybridRetrievalInput {
  query: string;
  textbookId: string;
  chapterId?: string | null;
  topK?: number;
  candidatePool?: number;
  vectorWeight?: number;
  ftsWeight?: number;
  rrfK?: number;
}

export interface HybridRetrievalResult {
  textbookId: string;
  chapterId: string | null;
  query: string;
  tsQuery: string;
  topK: number;
  hasIndexedChunks: boolean;
  chunks: HybridRetrievedChunk[];
  candidates: {
    vectorCount: number;
    ftsCount: number;
  };
}

export interface HybridChunkStore {
  countIndexedChunks(textbookId: string, chapterId?: string): Promise<number>;
  searchVector(params: {
    textbookId: string;
    chapterId?: string;
    vectorLiteral: string;
    limit: number;
  }): Promise<VectorCandidateRow[]>;
  searchFts(params: {
    textbookId: string;
    chapterId?: string;
    tsQuery: string;
    limit: number;
  }): Promise<FtsCandidateRow[]>;
}

export interface HybridRetrievalDependencies {
  store?: HybridChunkStore;
  embedQuery?: (query: string) => Promise<number[]>;
  expectedDimensions?: number;
}

/**
 * Normalizes a free-text query and constructs a PostgreSQL `to_tsquery('english', ...)`
 * OR-joined lexeme string containing only sanitized `[a-z0-9]+` tokens.
 */
export function buildRelaxedFtsQuery(query: string): { tsQuery: string; terms: string[] } {
  if (typeof query !== 'string') {
    return { tsQuery: '', terms: [] };
  }

  const normalized = query
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!normalized) {
    return { tsQuery: '', terms: [] };
  }

  const seen = new Set<string>();
  const terms: string[] = [];

  for (const token of normalized.split(/\s+/)) {
    if (!/^[a-z0-9]+$/.test(token)) continue;
    if (ENGLISH_STOPWORDS.has(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    terms.push(token);
    if (terms.length >= MAX_FTS_TERMS) break;
  }

  return {
    tsQuery: terms.join(' | '),
    terms,
  };
}

/**
 * Validates finite vector elements and exact dimensionality (default 768)
 * before formatting a pgvector array literal for parameterized SQL binding.
 */
export function formatPgVectorLiteral(
  vector: unknown,
  expectedDimensions = EMBEDDING_DIMENSIONS
): string {
  const validated = validateEmbedding(vector, expectedDimensions);
  return `[${validated.join(',')}]`;
}

/**
 * Combines ranked vector and FTS candidate lists via weighted Reciprocal Rank Fusion.
 * Absent list entries contribute 0 and retain `null` score/rank values rather than synthetic defaults.
 * Ties in RRF score break deterministically by cosine similarity, then FTS score, then chunkIndex.
 */
export function computeWeightedRrfResults(
  vectorCandidates: VectorCandidateRow[],
  ftsCandidates: FtsCandidateRow[],
  options?: {
    vectorWeight?: number;
    ftsWeight?: number;
    rrfK?: number;
    topK?: number;
  }
): HybridRetrievedChunk[] {
  const vectorWeight = options?.vectorWeight ?? DEFAULT_VECTOR_WEIGHT;
  const ftsWeight = options?.ftsWeight ?? DEFAULT_FTS_WEIGHT;
  const rrfK = options?.rrfK ?? DEFAULT_RRF_K;
  const topK = options?.topK ?? DEFAULT_TOP_K;

  if (!Number.isFinite(vectorWeight) || vectorWeight < 0) {
    throw new AppError(`Invalid vectorWeight: ${vectorWeight}`, 400);
  }
  if (!Number.isFinite(ftsWeight) || ftsWeight < 0) {
    throw new AppError(`Invalid ftsWeight: ${ftsWeight}`, 400);
  }
  if (!Number.isFinite(rrfK) || rrfK <= 0) {
    throw new AppError(`Invalid rrfK: ${rrfK}`, 400);
  }
  if (!Number.isInteger(topK) || topK < 1) {
    throw new AppError(`Invalid topK: ${topK}`, 400);
  }

  const merged = new Map<string, HybridRetrievedChunk>();

  vectorCandidates.forEach((row, index) => {
    const vectorRank = index + 1;
    const vectorContribution = vectorWeight / (rrfK + vectorRank);
    merged.set(row.id, {
      id: row.id,
      textbookId: row.textbookId,
      chapterId: row.chapterId,
      topicId: row.topicId,
      chapterNumber: row.chapterNumber,
      chapterTitle: row.chapterTitle,
      topicTitle: row.topicTitle,
      chunkType: row.chunkType,
      startPage: row.startPage,
      endPage: row.endPage,
      chunkIndex: row.chunkIndex,
      content: row.content,
      tokenCount: row.tokenCount,
      rrfScore: vectorContribution,
      vectorRank,
      vectorSimilarity: Number(row.similarity),
      ftsRank: null,
      ftsScore: null,
    });
  });

  ftsCandidates.forEach((row, index) => {
    const ftsRank = index + 1;
    const ftsContribution = ftsWeight / (rrfK + ftsRank);
    const existing = merged.get(row.id);

    if (existing) {
      existing.rrfScore += ftsContribution;
      existing.ftsRank = ftsRank;
      existing.ftsScore = Number(row.ftsScore);
    } else {
      merged.set(row.id, {
        id: row.id,
        textbookId: row.textbookId,
        chapterId: row.chapterId,
        topicId: row.topicId,
        chapterNumber: row.chapterNumber,
        chapterTitle: row.chapterTitle,
        topicTitle: row.topicTitle,
        chunkType: row.chunkType,
        startPage: row.startPage,
        endPage: row.endPage,
        chunkIndex: row.chunkIndex,
        content: row.content,
        tokenCount: row.tokenCount,
        rrfScore: ftsContribution,
        vectorRank: null,
        vectorSimilarity: null,
        ftsRank,
        ftsScore: Number(row.ftsScore),
      });
    }
  });

  return Array.from(merged.values())
    .sort((a, b) => {
      if (b.rrfScore !== a.rrfScore) {
        return b.rrfScore - a.rrfScore;
      }

      const simA = a.vectorSimilarity ?? -Infinity;
      const simB = b.vectorSimilarity ?? -Infinity;
      if (simB !== simA) {
        return simB - simA;
      }

      const ftsA = a.ftsScore ?? -Infinity;
      const ftsB = b.ftsScore ?? -Infinity;
      if (ftsB !== ftsA) {
        return ftsB - ftsA;
      }

      return a.chunkIndex - b.chunkIndex;
    })
    .slice(0, topK);
}

/**
 * Default PostgreSQL + pgvector + GIN FTS store backed by parameterized Prisma queries.
 */
export function createPrismaChunkStore(): HybridChunkStore {
  return {
    async countIndexedChunks(textbookId: string, chapterId?: string): Promise<number> {
      const chapterFilter = chapterId
        ? Prisma.sql`AND "chapterId" = ${chapterId}`
        : Prisma.empty;

      const rows = await prisma.$queryRaw<{ count: number }[]>(Prisma.sql`
        SELECT COUNT(*)::int AS count
        FROM "TextbookChunk"
        WHERE "textbookId" = ${textbookId}
          AND "embedding" IS NOT NULL
          ${chapterFilter}
      `);

      return rows[0]?.count ?? 0;
    },

    async searchVector({ textbookId, chapterId, vectorLiteral, limit }): Promise<VectorCandidateRow[]> {
      const chapterFilter = chapterId
        ? Prisma.sql`AND "chapterId" = ${chapterId}`
        : Prisma.empty;

      // Uses TextbookChunk_embedding_hnsw_idx (vector_cosine_ops) with cosine distance (<=>)
      const rows = await prisma.$queryRaw<VectorCandidateRow[]>(Prisma.sql`
        SELECT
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
          "tokenCount",
          (1 - ("embedding" <=> ${vectorLiteral}::vector))::double precision AS similarity
        FROM "TextbookChunk"
        WHERE "textbookId" = ${textbookId}
          AND "embedding" IS NOT NULL
          ${chapterFilter}
        ORDER BY "embedding" <=> ${vectorLiteral}::vector ASC, "chunkIndex" ASC
        LIMIT ${limit}
      `);

      return rows;
    },

    async searchFts({ textbookId, chapterId, tsQuery, limit }): Promise<FtsCandidateRow[]> {
      if (!tsQuery) return [];

      const chapterFilter = chapterId
        ? Prisma.sql`AND "chapterId" = ${chapterId}`
        : Prisma.empty;

      // Exact expression matching TextbookChunk_fts_gin_idx:
      // to_tsvector('english', coalesce("chapterTitle", '') || ' ' || coalesce("topicTitle", '') || ' ' || "content")
      const rows = await prisma.$queryRaw<Array<ChunkCandidateRecord & { fts_score: number }>>(Prisma.sql`
        SELECT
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
          "tokenCount",
          ts_rank(
            to_tsvector('english', coalesce("chapterTitle", '') || ' ' || coalesce("topicTitle", '') || ' ' || "content"),
            to_tsquery('english', ${tsQuery})
          )::double precision AS fts_score
        FROM "TextbookChunk"
        WHERE "textbookId" = ${textbookId}
          ${chapterFilter}
          AND to_tsvector('english', coalesce("chapterTitle", '') || ' ' || coalesce("topicTitle", '') || ' ' || "content") @@ to_tsquery('english', ${tsQuery})
        ORDER BY fts_score DESC, "chunkIndex" ASC
        LIMIT ${limit}
      `);

      return rows.map(({ fts_score, ...rest }) => ({
        ...rest,
        ftsScore: Number(fts_score),
      }));
    },
  };
}

/**
 * Executes weighted Hybrid RRF retrieval scoped to `textbookId` and optionally `chapterId`.
 */
export async function retrieveHybridChunks(
  input: HybridRetrievalInput,
  deps: HybridRetrievalDependencies = {}
): Promise<HybridRetrievalResult> {
  const query = typeof input.query === 'string' ? input.query.trim() : '';
  if (!query) {
    throw new AppError('Retrieval query cannot be empty.', 400);
  }

  const textbookId = typeof input.textbookId === 'string' ? input.textbookId.trim() : '';
  if (!textbookId) {
    throw new AppError('textbookId is required for hybrid retrieval.', 400);
  }

  const chapterId =
    typeof input.chapterId === 'string' && input.chapterId.trim().length > 0
      ? input.chapterId.trim()
      : undefined;

  const requestedTopK = input.topK ?? DEFAULT_TOP_K;
  if (!Number.isInteger(requestedTopK) || requestedTopK < 1) {
    throw new AppError(`Invalid topK: ${requestedTopK}`, 400);
  }
  const topK = Math.min(requestedTopK, MAX_TOP_K);

  const requestedPool = input.candidatePool ?? DEFAULT_CANDIDATE_POOL;
  if (!Number.isInteger(requestedPool) || requestedPool < 1) {
    throw new AppError(`Invalid candidatePool: ${requestedPool}`, 400);
  }
  const candidatePool = Math.min(Math.max(requestedPool, topK), MAX_CANDIDATE_POOL);

  const vectorWeight = input.vectorWeight ?? DEFAULT_VECTOR_WEIGHT;
  const ftsWeight = input.ftsWeight ?? DEFAULT_FTS_WEIGHT;
  const rrfK = input.rrfK ?? DEFAULT_RRF_K;
  const expectedDimensions = deps.expectedDimensions ?? EMBEDDING_DIMENSIONS;

  const store = deps.store ?? createPrismaChunkStore();
  const embedQuery = deps.embedQuery ?? ((q: string) => generateQueryEmbedding(q));

  const indexedCount = await store.countIndexedChunks(textbookId, chapterId);
  if (indexedCount === 0) {
    return {
      textbookId,
      chapterId: chapterId ?? null,
      query,
      tsQuery: '',
      topK,
      hasIndexedChunks: false,
      chunks: [],
      candidates: {
        vectorCount: 0,
        ftsCount: 0,
      },
    };
  }

  const { tsQuery, terms } = buildRelaxedFtsQuery(query);
  const rawQueryVector = await embedQuery(query);
  const vectorLiteral = formatPgVectorLiteral(rawQueryVector, expectedDimensions);

  const fetchFtsCandidates = async (): Promise<FtsCandidateRow[]> => {
    if (!tsQuery) return [];
    if (terms.length >= 2) {
      // 1. Attempt stricter AND-based FTS query first
      const strictTsQuery = terms.join(' & ');
      const strictCandidates = await store.searchFts({
        textbookId,
        chapterId,
        tsQuery: strictTsQuery,
        limit: candidatePool,
      });
      // 2. If sufficient relevant candidates are returned, use strict AND
      if (strictCandidates.length >= topK) {
        return strictCandidates;
      }
    }
    // 3. Fallback to relaxed OR-based strategy
    return store.searchFts({
      textbookId,
      chapterId,
      tsQuery,
      limit: candidatePool,
    });
  };

  const [vectorCandidates, ftsCandidates] = await Promise.all([
    store.searchVector({
      textbookId,
      chapterId,
      vectorLiteral,
      limit: candidatePool,
    }),
    fetchFtsCandidates(),
  ]);

  const chunks = computeWeightedRrfResults(vectorCandidates, ftsCandidates, {
    vectorWeight,
    ftsWeight,
    rrfK,
    topK,
  });

  return {
    textbookId,
    chapterId: chapterId ?? null,
    query,
    tsQuery,
    topK,
    hasIndexedChunks: true,
    chunks,
    candidates: {
      vectorCount: vectorCandidates.length,
      ftsCount: ftsCandidates.length,
    },
  };
}
