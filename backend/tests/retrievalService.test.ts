import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CANDIDATE_POOL,
  DEFAULT_FTS_WEIGHT,
  DEFAULT_RRF_K,
  DEFAULT_TOP_K,
  DEFAULT_VECTOR_WEIGHT,
  FtsCandidateRow,
  HybridChunkStore,
  VectorCandidateRow,
  buildRelaxedFtsQuery,
  computeWeightedRrfResults,
  formatPgVectorLiteral,
  retrieveHybridChunks,
} from '../src/services/rag/retrieval.service';
import {
  formatHybridChunksContext,
  matchStoredChapterId,
  resolveTextbookContext,
} from '../src/services/rag/context.service';
import { EMBEDDING_DIMENSIONS } from '../src/services/rag/embedding.service';

function makeVector(seed = 0.05, length = EMBEDDING_DIMENSIONS): number[] {
  return Array.from({ length }, (_, idx) => Number((seed + idx * 0.0001).toFixed(6)));
}

function makeBaseChunk(chunkIndex: number, overrides: Partial<VectorCandidateRow> = {}) {
  return {
    id: `chunk_${chunkIndex}`,
    textbookId: 'tb_1',
    chapterId: 'ch_6',
    topicId: null,
    chapterNumber: 6,
    chapterTitle: 'Each drop',
    topicTitle: null,
    chunkType: 'prose',
    startPage: 50 + chunkIndex,
    endPage: 51 + chunkIndex,
    chunkIndex,
    content: `Educational content for chunk ${chunkIndex} about water cycle evaporation and condensation.`,
    tokenCount: 120,
    ...overrides,
  };
}

function makeVecCandidate(chunkIndex: number, similarity: number, overrides: Partial<VectorCandidateRow> = {}): VectorCandidateRow {
  return {
    ...makeBaseChunk(chunkIndex, overrides),
    similarity,
  };
}

function makeFtsCandidate(chunkIndex: number, ftsScore: number, overrides: Partial<FtsCandidateRow> = {}): FtsCandidateRow {
  return {
    ...makeBaseChunk(chunkIndex, overrides),
    ftsScore,
  };
}

test('Weighted RRF ranking uses 0.65 vector + 0.35 FTS weights with k=60', () => {
  const vec = [
    makeVecCandidate(21, 0.6527), // rank 1 vec
    makeVecCandidate(23, 0.7506), // rank 2 vec
  ];
  const fts = [
    makeFtsCandidate(21, 0.8), // rank 1 fts
    makeFtsCandidate(23, 0.5), // rank 2 fts
  ];

  const ranked = computeWeightedRrfResults(vec, fts);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].chunkIndex, 21);
  assert.equal(ranked[1].chunkIndex, 23);
  assert.ok(Math.abs(ranked[0].rrfScore - (0.65 / 61 + 0.35 / 61)) < 1e-12);
  assert.ok(Math.abs(ranked[1].rrfScore - (0.65 / 62 + 0.35 / 62)) < 1e-12);

  // Swap vector ranks so #23 is vec rank 1 & fts rank 2; vector weight (0.65) outranks #21 (vec rank 2 & fts rank 1)
  const vecSwapped = [
    makeVecCandidate(23, 0.7506), // rank 1 vec
    makeVecCandidate(21, 0.6527), // rank 2 vec
  ];
  const weightedWinner = computeWeightedRrfResults(vecSwapped, fts, {
    vectorWeight: DEFAULT_VECTOR_WEIGHT,
    ftsWeight: DEFAULT_FTS_WEIGHT,
    rrfK: DEFAULT_RRF_K,
    topK: DEFAULT_TOP_K,
  });
  assert.equal(weightedWinner[0].chunkIndex, 23);
  assert.equal(weightedWinner[1].chunkIndex, 21);
  assert.ok(weightedWinner[0].rrfScore > weightedWinner[1].rrfScore);
});

test('Missing results in either retrieval list contribute 0 and retain null scores/ranks', () => {
  const vec = [makeVecCandidate(10, 0.78)];
  const fts = [makeFtsCandidate(11, 1.4)];

  const ranked = computeWeightedRrfResults(vec, fts, { topK: 5 });
  assert.equal(ranked.length, 2);

  // Chunk 10 present only in vector list
  assert.equal(ranked[0].chunkIndex, 10);
  assert.equal(ranked[0].vectorRank, 1);
  assert.equal(ranked[0].vectorSimilarity, 0.78);
  assert.equal(ranked[0].ftsRank, null);
  assert.equal(ranked[0].ftsScore, null);
  assert.ok(Math.abs(ranked[0].rrfScore - 0.65 / 61) < 1e-12);

  // Chunk 11 present only in FTS list
  assert.equal(ranked[1].chunkIndex, 11);
  assert.equal(ranked[1].vectorRank, null);
  assert.equal(ranked[1].vectorSimilarity, null);
  assert.equal(ranked[1].ftsRank, 1);
  assert.equal(ranked[1].ftsScore, 1.4);
  assert.ok(Math.abs(ranked[1].rrfScore - 0.35 / 61) < 1e-12);
});

test('Equal RRF scores tie-break deterministically by cosine similarity descending', () => {
  // With equal weights 0.5 / 0.5, chunk 21 (vec rank 2, fts rank 1) ties chunk 23 (vec rank 1, fts rank 2)
  // Chunk 23 has higher cosine similarity (0.7506 > 0.6527) and must rank first.
  const vec = [
    makeVecCandidate(23, 0.7506), // vec rank 1
    makeVecCandidate(21, 0.6527), // vec rank 2
  ];
  const fts = [
    makeFtsCandidate(21, 0.9), // fts rank 1
    makeFtsCandidate(23, 0.4), // fts rank 2
  ];

  const ranked = computeWeightedRrfResults(vec, fts, {
    vectorWeight: 0.5,
    ftsWeight: 0.5,
    rrfK: 60,
  });

  assert.equal(ranked[0].rrfScore, ranked[1].rrfScore);
  assert.equal(ranked[0].chunkIndex, 23);
  assert.equal(ranked[1].chunkIndex, 21);
});

test('Query normalization sanitizes SQL/tsquery operators and constructs OR-based lexeme string', () => {
  const normal = buildRelaxedFtsQuery("How much of the Earth's water is salty?");
  assert.deepEqual(normal.terms, ['much', 'earth', 's', 'water', 'salty']);
  assert.equal(normal.tsQuery, 'much | earth | s | water | salty');

  // Injection / tsquery syntax chars stripped cleanly
  const malicious = buildRelaxedFtsQuery("evaporation'; DROP TABLE \"TextbookChunk\"; -- & | ! () :*");
  assert.deepEqual(malicious.terms, ['evaporation', 'drop', 'table', 'textbookchunk']);
  assert.equal(malicious.tsQuery, 'evaporation | drop | table | textbookchunk');

  // Duplicate words collapsed and stopwords excluded
  const duped = buildRelaxedFtsQuery('Water, water!! and vitamin D; Vitamin d');
  assert.deepEqual(duped.terms, ['water', 'vitamin', 'd']);
  assert.equal(duped.tsQuery, 'water | vitamin | d');

  // Stopword-only query safely yields empty tsQuery instead of invalid tsquery syntax
  const stopOnly = buildRelaxedFtsQuery('What is it for?');
  assert.deepEqual(stopOnly.terms, []);
  assert.equal(stopOnly.tsQuery, '');
});

test('Invalid embedding dimensions and empty queries are rejected before vector search', async () => {
  assert.throws(() => formatPgVectorLiteral(makeVector(0.1, 512)), /expected 768, received 512/i);
  assert.throws(() => formatPgVectorLiteral(makeVector(0.1, 769)), /expected 768, received 769/i);

  let storeCalled = false;
  const mockStore: HybridChunkStore = {
    async countIndexedChunks() {
      return 10;
    },
    async searchVector() {
      storeCalled = true;
      return [];
    },
    async searchFts() {
      storeCalled = true;
      return [];
    },
  };

  await assert.rejects(
    () => retrieveHybridChunks({ query: '   ', textbookId: 'tb_1' }, { store: mockStore }),
    /cannot be empty/i
  );

  await assert.rejects(
    () => retrieveHybridChunks({ query: 'What is evaporation?', textbookId: '' }, { store: mockStore }),
    /textbookId is required/i
  );

  await assert.rejects(
    () =>
      retrieveHybridChunks(
        { query: 'What is evaporation?', textbookId: 'tb_1' },
        {
          store: mockStore,
          embedQuery: async () => makeVector(0.1, 384),
        }
      ),
    /expected 768, received 384/i
  );

  assert.equal(storeCalled, false);
});

test('Textbook scoping and optional relational chapterId filtering are passed cleanly to store', async () => {
  const calls: Array<{
    op: string;
    textbookId: string;
    chapterId?: string;
    limit?: number;
  }> = [];

  const scopedStore: HybridChunkStore = {
    async countIndexedChunks(textbookId, chapterId) {
      calls.push({ op: 'count', textbookId, chapterId });
      return 59;
    },
    async searchVector({ textbookId, chapterId, limit }) {
      calls.push({ op: 'vector', textbookId, chapterId, limit });
      return [makeVecCandidate(23, 0.75, { textbookId, chapterId: chapterId ?? 'ch_6' })];
    },
    async searchFts({ textbookId, chapterId, limit }) {
      calls.push({ op: 'fts', textbookId, chapterId, limit });
      return [makeFtsCandidate(23, 0.8, { textbookId, chapterId: chapterId ?? 'ch_6' })];
    },
  };

  // With explicit chapterId
  const chapterScoped = await retrieveHybridChunks(
    {
      query: 'What is evaporation?',
      textbookId: 'tb_pilot',
      chapterId: 'ch_6_id',
      topK: 4,
    },
    {
      store: scopedStore,
      embedQuery: async () => makeVector(0.2),
    }
  );

  assert.equal(chapterScoped.textbookId, 'tb_pilot');
  assert.equal(chapterScoped.chapterId, 'ch_6_id');
  assert.equal(chapterScoped.hasIndexedChunks, true);
  assert.equal(chapterScoped.chunks.length, 1);
  assert.deepEqual(calls, [
    { op: 'count', textbookId: 'tb_pilot', chapterId: 'ch_6_id' },
    { op: 'vector', textbookId: 'tb_pilot', chapterId: 'ch_6_id', limit: DEFAULT_CANDIDATE_POOL },
    { op: 'fts', textbookId: 'tb_pilot', chapterId: 'ch_6_id', limit: DEFAULT_CANDIDATE_POOL },
  ]);

  calls.length = 0;

  // Without chapterId -> textbook-wide search within requested textbookId only
  const textbookWide = await retrieveHybridChunks(
    {
      query: 'What is evaporation?',
      textbookId: 'tb_pilot',
    },
    {
      store: scopedStore,
      embedQuery: async () => makeVector(0.2),
    }
  );

  assert.equal(textbookWide.chapterId, null);
  assert.deepEqual(calls, [
    { op: 'count', textbookId: 'tb_pilot', chapterId: undefined },
    { op: 'vector', textbookId: 'tb_pilot', chapterId: undefined, limit: DEFAULT_CANDIDATE_POOL },
    { op: 'fts', textbookId: 'tb_pilot', chapterId: undefined, limit: DEFAULT_CANDIDATE_POOL },
  ]);

  // Relational chapter matching avoids fuzzy chapter-title substring leakage
  const chapters = [
    { id: 'c1', number: 6, title: 'Each drop.......39 -' },
    { id: 'c2', number: 7, title: 'Water pollution - Conservation' },
  ];
  assert.equal(matchStoredChapterId('Each drop.......39 -', chapters), 'c1');
  assert.equal(matchStoredChapterId('Each drop', chapters), 'c1');
  assert.equal(matchStoredChapterId('Chapter 6: Water Drop', chapters), 'c1');
  assert.equal(matchStoredChapterId('Water', chapters), undefined);
});

test('No indexed chunks skips embedding and falls back safely to heuristic retrieval', async () => {
  let embedCalled = false;
  const emptyStore: HybridChunkStore = {
    async countIndexedChunks() {
      return 0;
    },
    async searchVector() {
      throw new Error('searchVector must not run when indexed chunk count is 0');
    },
    async searchFts() {
      throw new Error('searchFts must not run when indexed chunk count is 0');
    },
  };

  const retrieval = await retrieveHybridChunks(
    { query: 'What is evaporation?', textbookId: 'tb_unindexed' },
    {
      store: emptyStore,
      embedQuery: async () => {
        embedCalled = true;
        return makeVector();
      },
    }
  );
  assert.equal(retrieval.hasIndexedChunks, false);
  assert.deepEqual(retrieval.chunks, []);
  assert.equal(embedCalled, false);

  const resolved = await resolveTextbookContext(
    {
      textbookId: 'tb_unindexed',
      rawText: 'Chapter 6 Each drop\nEvaporation\nWater turns into vapour on heating.',
      chapterTitle: 'Each drop',
      topicTitle: 'Evaporation',
    },
    {
      ragEnabled: true,
      findChaptersByTextbook: async () => [],
      retrieveChunks: async (req) => retrieveHybridChunks(req, { store: emptyStore }),
      extractHeuristicContext: (_raw, ch, topic) => `Chapter: ${ch}\nTopic: ${topic}\n\nHeuristic fallback body.`,
    }
  );

  assert.equal(resolved.retrievalMode, 'heuristic_fallback_no_chunks');
  assert.match(resolved.context, /Heuristic fallback body/);
});

test('Feature flag disabled (RAG_ENABLED=false) uses heuristic retrieval with zero embeddings or SQL', async () => {
  let embedOrRagCalled = false;
  let chapterLookupCalled = false;

  const resolved = await resolveTextbookContext(
    {
      textbookId: 'tb_1',
      rawText: 'raw pdf text',
      chapterTitle: 'Water pollution - Conservation',
      topicTitle: 'CONSERVATION',
    },
    {
      ragEnabled: false,
      findChaptersByTextbook: async () => {
        chapterLookupCalled = true;
        return [];
      },
      retrieveChunks: async () => {
        embedOrRagCalled = true;
        throw new Error('Must not be called when RAG_ENABLED=false');
      },
      extractHeuristicContext: (_raw, ch, topic) => `Chapter: ${ch}\nTopic: ${topic}\n\nHeuristic exact output.`,
    }
  );

  assert.equal(resolved.retrievalMode, 'heuristic');
  assert.equal(embedOrRagCalled, false);
  assert.equal(chapterLookupCalled, false);
  assert.deepEqual(resolved.chunks, []);
  assert.equal(resolved.context, 'Chapter: Water pollution - Conservation\nTopic: CONSERVATION\n\nHeuristic exact output.');
});

test('Safe fallback on retrieval error or incomplete context logs sanitized warning without secrets', async () => {
  const warnings: string[] = [];

  const resolvedOnThrow = await resolveTextbookContext(
    {
      textbookId: 'tb_1',
      rawText: 'raw pdf text',
      chapterTitle: 'Food - Health',
      topicTitle: 'FOOD',
    },
    {
      ragEnabled: true,
      findChaptersByTextbook: async () => [{ id: 'ch_8', number: 8, title: 'Food - Health' }],
      retrieveChunks: async () => {
        throw new Error(
          'Connection failed for postgresql://user:supersecret@localhost:5432/varchlearn_db with gsk_secretToken123'
        );
      },
      extractHeuristicContext: (_raw, ch, topic) => `Chapter: ${ch}\nTopic: ${topic}\n\nSafe heuristic context.`,
      warn: (msg) => warnings.push(msg),
    }
  );

  assert.equal(resolvedOnThrow.retrievalMode, 'heuristic_fallback_error');
  assert.match(resolvedOnThrow.context, /Safe heuristic context/);
  assert.equal(warnings.length, 1);
  assert.ok(!warnings[0].includes('supersecret'));
  assert.ok(!warnings[0].includes('gsk_secretToken123'));
  assert.ok(warnings[0].includes('[REDACTED_DB_URL]'));
  assert.ok(warnings[0].includes('[REDACTED_SECRET]'));

  // Empty/insufficient RAG context must not silently return incomplete context as hybrid_rag
  warnings.length = 0;
  const tinyChunk = {
    ...makeBaseChunk(1, { content: 'Too short' }),
    rrfScore: 0.02,
    vectorRank: 1,
    vectorSimilarity: 0.7,
    ftsRank: null,
    ftsScore: null,
  };
  const resolvedIncomplete = await resolveTextbookContext(
    {
      textbookId: 'tb_1',
      rawText: 'raw pdf text',
      chapterTitle: 'Ch 1',
      topicTitle: 'T1',
    },
    {
      ragEnabled: true,
      findChaptersByTextbook: async () => [],
      retrieveChunks: async () => ({
        textbookId: 'tb_1',
        chapterId: null,
        query: 'T1 Ch 1',
        tsQuery: 't1 | ch | 1',
        topK: 5,
        hasIndexedChunks: true,
        chunks: [tinyChunk],
        candidates: { vectorCount: 1, ftsCount: 0 },
      }),
      extractHeuristicContext: () => 'Chapter: Ch 1\nTopic: T1\n\nFallback complete heuristic content.',
      warn: (msg) => warnings.push(msg),
    }
  );

  assert.equal(resolvedIncomplete.retrievalMode, 'heuristic_fallback_error');
  assert.match(resolvedIncomplete.context, /Fallback complete heuristic content/);
  assert.equal(warnings.length, 1);

  // Valid RAG result formats cleanly within maxChars
  const richChunks = [
    {
      ...makeBaseChunk(23, { startPage: 52, endPage: 53, chunkType: 'prose', content: 'Evaporation changes liquid water into vapour upon heating.' }),
      rrfScore: 0.03,
      vectorRank: 1,
      vectorSimilarity: 0.75,
      ftsRank: 1,
      ftsScore: 0.5,
    },
  ];
  const formatted = formatHybridChunksContext({
    chapterTitle: 'Chapter 6: Each drop',
    topicTitle: 'Evaporation',
    chunks: richChunks,
    maxChars: 500,
  });
  assert.ok(formatted.startsWith('Chapter: Each drop\nTopic: Evaporation\n\n[Excerpt 1 | p.52-53 | prose]'));
  assert.ok(formatted.length <= 500);
});
