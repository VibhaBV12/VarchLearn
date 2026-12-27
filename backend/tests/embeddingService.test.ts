import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCUMENT_EMBEDDING_PREFIX,
  EMBEDDING_DIMENSIONS,
  OllamaEmbeddingService,
  QUERY_EMBEDDING_PREFIX,
  buildDocumentEmbeddingInput,
  buildQueryEmbeddingInput,
  generateEmbedding,
  generateEmbeddingsBatch,
  generateQueryEmbedding,
  validateEmbedding,
} from '../src/services/rag/embedding.service';
import { computeEmbeddingCacheKey } from '../src/services/rag/chunking.service';

function makeVector(seed = 0.01, length = EMBEDDING_DIMENSIONS): number[] {
  return Array.from({ length }, (_, i) => Number((seed + i * 0.0001).toFixed(6)));
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('Mocked Ollama: valid 768-dimensional document and query embeddings with correct prefixes', async () => {
  OllamaEmbeddingService.clearCache();
  const capturedBodies: Array<{ model: string; input: string[] }> = [];

  const mockFetch: typeof fetch = async (url, init) => {
    assert.equal(String(url), 'http://localhost:11434/api/embed');
    const parsed = JSON.parse(String(init?.body));
    capturedBodies.push(parsed);
    return makeJsonResponse({
      model: parsed.model,
      embeddings: parsed.input.map((_: string, idx: number) => makeVector(0.1 + idx * 0.01)),
    });
  };

  const docVec = await generateEmbedding('Photosynthesis occurs in chloroplasts.', {
    fetchImpl: mockFetch,
    useCache: false,
  });
  assert.equal(docVec.length, 768);
  assert.equal(capturedBodies[0].model, 'nomic-embed-text');
  assert.equal(
    capturedBodies[0].input[0],
    `${DOCUMENT_EMBEDDING_PREFIX}Photosynthesis occurs in chloroplasts.`
  );

  const queryVec = await generateQueryEmbedding('How do plants make food?', {
    fetchImpl: mockFetch,
    useCache: false,
  });
  assert.equal(queryVec.length, 768);
  assert.equal(
    capturedBodies[1].input[0],
    `${QUERY_EMBEDDING_PREFIX}How do plants make food?`
  );
  assert.ok(!capturedBodies[1].input[0].startsWith(DOCUMENT_EMBEDDING_PREFIX));

  assert.equal(buildDocumentEmbeddingInput('Solid matter'), 'search_document: Solid matter');
  assert.equal(buildQueryEmbeddingInput('Solid matter'), 'search_query: Solid matter');
});

test('Mocked Ollama: rejects invalid embedding dimensions (e.g. 512 or 769)', async () => {
  OllamaEmbeddingService.clearCache();

  assert.throws(
    () => validateEmbedding(makeVector(0.1, 512)),
    /expected 768, received 512/i
  );

  const mockFetch: typeof fetch = async () =>
    makeJsonResponse({ model: 'nomic-embed-text', embeddings: [makeVector(0.1, 769)] });

  await assert.rejects(
    () => generateEmbedding('Invalid dimension test', { fetchImpl: mockFetch, useCache: false }),
    /expected 768, received 769/i
  );
});

test('Validation: rejects empty input for single, query, and batch calls', async () => {
  await assert.rejects(() => generateEmbedding('   '), /empty text/i);
  await assert.rejects(() => generateQueryEmbedding(''), /empty query/i);
  await assert.rejects(() => generateEmbeddingsBatch([]), /empty batch/i);
  await assert.rejects(
    () => generateEmbeddingsBatch(['Valid text', '   ']),
    /empty text/i
  );
  assert.throws(() => buildDocumentEmbeddingInput(''), /empty text/i);
  assert.throws(() => buildQueryEmbeddingInput('   '), /empty query/i);
});

test('Mocked Ollama: rejects malformed JSON and missing embeddings array', async () => {
  const badJsonFetch: typeof fetch = async () =>
    new Response('{not-valid-json', { status: 200, headers: { 'Content-Type': 'application/json' } });

  await assert.rejects(
    () => generateEmbedding('Malformed json test', { fetchImpl: badJsonFetch, useCache: false }),
    /malformed JSON/i
  );

  const missingFieldFetch: typeof fetch = async () =>
    makeJsonResponse({ model: 'nomic-embed-text', data: [] });

  await assert.rejects(
    () => generateEmbedding('Missing field test', { fetchImpl: missingFieldFetch, useCache: false }),
    /missing "embeddings" array/i
  );

  const httpErrFetch: typeof fetch = async () =>
    new Response('model not found', { status: 404, statusText: 'Not Found' });

  await assert.rejects(
    () => generateEmbedding('HTTP 404 test', { fetchImpl: httpErrFetch, useCache: false }),
    /failed \(404\)/i
  );
});

test('Mocked Ollama: handles Ollama unavailable (network error)', async () => {
  const unavailableFetch: typeof fetch = async () => {
    const err = new TypeError('fetch failed') as TypeError & { cause?: { code: string } };
    err.cause = { code: 'ECONNREFUSED' };
    throw err;
  };

  await assert.rejects(
    () => generateEmbedding('Service down test', { fetchImpl: unavailableFetch, useCache: false }),
    /unavailable.*ECONNREFUSED/i
  );
});

test('Mocked Ollama: handles request timeout cleanly via AbortController', async () => {
  const slowFetch: typeof fetch = (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      });
    });

  await assert.rejects(
    () =>
      generateEmbedding('Timeout test', {
        fetchImpl: slowFetch,
        timeoutMs: 25,
        useCache: false,
      }),
    /timed out after 25ms/i
  );
});

test('Mocked Ollama: rejects batch response count mismatch and supports safe batch chunking', async () => {
  OllamaEmbeddingService.clearCache();

  const mismatchFetch: typeof fetch = async () =>
    makeJsonResponse({ model: 'nomic-embed-text', embeddings: [makeVector(0.1)] });

  await assert.rejects(
    () =>
      generateEmbeddingsBatch(['First chunk', 'Second chunk'], {
        fetchImpl: mismatchFetch,
        useCache: false,
      }),
    /count mismatch.*requested 2, received 1/i
  );

  let batchCalls = 0;
  const batchedFetch: typeof fetch = async (_url, init) => {
    batchCalls++;
    const parsed = JSON.parse(String(init?.body));
    return makeJsonResponse({
      model: parsed.model,
      embeddings: parsed.input.map((_: string, idx: number) => makeVector(0.2 * batchCalls + idx * 0.01)),
    });
  };

  const vectors = await generateEmbeddingsBatch(['A', 'B', 'C'], {
    fetchImpl: batchedFetch,
    batchSize: 2,
    useCache: false,
  });
  assert.equal(batchCalls, 2);
  assert.equal(vectors.length, 3);
  assert.ok(vectors.every((v) => v.length === 768));
});

test('Validation: rejects NaN, Infinity, -Infinity, and non-numeric vector elements', async () => {
  const nanVec = makeVector(0.1);
  nanVec[10] = Number.NaN;
  assert.throws(() => validateEmbedding(nanVec), /index 10/i);

  const infVec = makeVector(0.1);
  infVec[500] = Number.POSITIVE_INFINITY;
  assert.throws(() => validateEmbedding(infVec), /index 500/i);

  const strVec: unknown[] = makeVector(0.1);
  strVec[0] = '0.1';
  const mockFetch: typeof fetch = async () =>
    makeJsonResponse({ model: 'nomic-embed-text', embeddings: [strVec] });

  await assert.rejects(
    () => generateEmbedding('Bad element test', { fetchImpl: mockFetch, useCache: false }),
    /index 0/i
  );
});

test('Cache behavior: separates cache entries by prefix (document vs query) and model name', async () => {
  OllamaEmbeddingService.clearCache();
  let fetchCount = 0;

  const mockFetch: typeof fetch = async (_url, init) => {
    fetchCount++;
    const parsed = JSON.parse(String(init?.body));
    const seed = parsed.input[0].startsWith(QUERY_EMBEDDING_PREFIX)
      ? 0.5
      : parsed.model === 'nomic-embed-text'
      ? 0.2
      : 0.8;
    return makeJsonResponse({
      model: parsed.model,
      embeddings: parsed.input.map(() => makeVector(seed)),
    });
  };

  const text = 'Evaporation turns liquid water into vapour.';
  const doc1 = await generateEmbedding(text, { fetchImpl: mockFetch, mode: 'document' });
  const doc2 = await generateEmbedding(text, { fetchImpl: mockFetch, mode: 'document' });
  assert.equal(fetchCount, 1, 'Identical document input + model should hit cache');
  assert.deepEqual(doc1, doc2);

  // Same raw text in query mode must NOT reuse document embedding
  const query1 = await generateQueryEmbedding(text, { fetchImpl: mockFetch });
  assert.equal(fetchCount, 2, 'Query prefix must miss document cache');
  assert.notEqual(query1[0], doc1[0]);

  // Same raw text with different model name must NOT reuse cached embedding
  const otherModelVec = await generateEmbedding(text, {
    fetchImpl: mockFetch,
    mode: 'document',
    model: 'nomic-embed-text-v2',
  });
  assert.equal(fetchCount, 3, 'Different model name must miss cache');
  assert.notEqual(otherModelVec[0], doc1[0]);

  // Verify cache key helper directly
  const docKey = computeEmbeddingCacheKey(buildDocumentEmbeddingInput(text), 'nomic-embed-text');
  const queryKey = computeEmbeddingCacheKey(buildQueryEmbeddingInput(text), 'nomic-embed-text');
  const altModelKey = computeEmbeddingCacheKey(buildDocumentEmbeddingInput(text), 'nomic-embed-text-v2');
  assert.notEqual(docKey, queryKey);
  assert.notEqual(docKey, altModelKey);
  assert.ok(OllamaEmbeddingService.getCacheStats().size >= 3);
});

// ---------------------------------------------------------------------------
// Optional Live Ollama Test (strictly opt-in via OLLAMA_LIVE_TEST=true)
// ---------------------------------------------------------------------------
test(
  'LIVE OLLAMA TEST: generates 768-d document and query embeddings via local nomic-embed-text',
  { skip: process.env.OLLAMA_LIVE_TEST !== 'true' },
  async () => {
    OllamaEmbeddingService.clearCache();
    const docVec = await generateEmbedding('Photosynthesis is the process by which green plants make food.');
    const queryVec = await generateQueryEmbedding('How do green plants produce food?');
    assert.equal(docVec.length, 768);
    assert.equal(queryVec.length, 768);
    assert.ok(docVec.every((n) => typeof n === 'number' && Number.isFinite(n)));
    assert.ok(queryVec.every((n) => typeof n === 'number' && Number.isFinite(n)));
  }
);
