import { ENV } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';
import {
  GeneratedTextbookChunk,
  buildEmbeddingInput,
  computeEmbeddingCacheKey,
} from './chunking.service';

export const EMBEDDING_DIMENSIONS = 768;
export const DOCUMENT_EMBEDDING_PREFIX = 'search_document: ';
export const QUERY_EMBEDDING_PREFIX = 'search_query: ';
export const DEFAULT_EMBEDDING_TIMEOUT_MS = 30_000;
export const DEFAULT_EMBEDDING_BATCH_SIZE = 16;
export const MAX_EMBEDDING_CACHE_ENTRIES = 1000;

export type EmbeddingMode = 'document' | 'query';

export interface EmbeddingCallOptions {
  baseUrl?: string;
  model?: string;
  mode?: EmbeddingMode;
  timeoutMs?: number;
  batchSize?: number;
  expectedDimensions?: number;
  useCache?: boolean;
  /** Optional fetch override for deterministic unit testing. Defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

interface OllamaEmbedResponse {
  model?: string;
  embeddings?: unknown;
}

// Bounded in-memory LRU cache keyed by sha256(model + final prefixed input).
// Stores numeric embedding vectors only; never stores credentials or API keys.
const embeddingCache = new Map<string, number[]>();

function getCachedEmbedding(cacheKey: string): number[] | undefined {
  const hit = embeddingCache.get(cacheKey);
  if (!hit) return undefined;
  // Refresh recency for bounded LRU eviction
  embeddingCache.delete(cacheKey);
  embeddingCache.set(cacheKey, hit);
  return [...hit];
}

function setCachedEmbedding(cacheKey: string, vector: number[]): void {
  if (embeddingCache.has(cacheKey)) {
    embeddingCache.delete(cacheKey);
  } else if (embeddingCache.size >= MAX_EMBEDDING_CACHE_ENTRIES) {
    const oldestKey = embeddingCache.keys().next().value;
    if (oldestKey !== undefined) {
      embeddingCache.delete(oldestKey);
    }
  }
  embeddingCache.set(cacheKey, [...vector]);
}

function resolveConfig(options: EmbeddingCallOptions = {}) {
  const baseUrl = (options.baseUrl ?? ENV.ollamaBaseUrl).replace(/\/+$/, '');
  const model = (options.model ?? ENV.ollamaEmbedModel).trim();
  const mode: EmbeddingMode = options.mode ?? 'document';
  const timeoutMs = options.timeoutMs ?? DEFAULT_EMBEDDING_TIMEOUT_MS;
  const batchSize = options.batchSize ?? DEFAULT_EMBEDDING_BATCH_SIZE;
  const expectedDimensions = options.expectedDimensions ?? EMBEDDING_DIMENSIONS;
  const useCache = options.useCache !== false;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (!baseUrl) {
    throw new AppError('OLLAMA_BASE_URL is not configured.', 500);
  }
  if (!model) {
    throw new AppError('OLLAMA_EMBED_MODEL is not configured.', 500);
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new AppError(`Invalid embedding timeoutMs: ${timeoutMs}`, 400);
  }
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new AppError(`Invalid embedding batchSize: ${batchSize}`, 400);
  }

  return {
    baseUrl,
    model,
    mode,
    timeoutMs,
    batchSize,
    expectedDimensions,
    useCache,
    fetchFn,
  };
}

/**
 * Formats document text for nomic-embed-text using the required `search_document: ` prefix.
 */
export function buildDocumentEmbeddingInput(text: string): string {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) {
    throw new AppError('Cannot build document embedding input from empty text.', 400);
  }
  if (trimmed.startsWith(QUERY_EMBEDDING_PREFIX)) {
    throw new AppError('Document embedding input cannot start with query prefix.', 400);
  }
  return trimmed.startsWith(DOCUMENT_EMBEDDING_PREFIX)
    ? trimmed
    : `${DOCUMENT_EMBEDDING_PREFIX}${trimmed}`;
}

/**
 * Formats a textbook chunk with optional class/subject metadata and the `search_document: ` prefix.
 */
export function buildChunkDocumentEmbeddingInput(
  chunk: Pick<GeneratedTextbookChunk, 'chapterTitle' | 'topicTitle' | 'content'>,
  context?: { className?: string; subject?: string }
): string {
  if (!chunk.content || !chunk.content.trim()) {
    throw new AppError('Cannot build chunk embedding input from empty chunk content.', 400);
  }
  return buildEmbeddingInput(chunk, {
    className: context?.className,
    subject: context?.subject,
    prefix: DOCUMENT_EMBEDDING_PREFIX,
  });
}

/**
 * Formats search query text for nomic-embed-text using the required `search_query: ` prefix.
 */
export function buildQueryEmbeddingInput(query: string): string {
  const trimmed = typeof query === 'string' ? query.trim() : '';
  if (!trimmed) {
    throw new AppError('Cannot build query embedding input from empty query.', 400);
  }
  if (trimmed.startsWith(DOCUMENT_EMBEDDING_PREFIX)) {
    throw new AppError('Query embedding input cannot start with document prefix.', 400);
  }
  return trimmed.startsWith(QUERY_EMBEDDING_PREFIX)
    ? trimmed
    : `${QUERY_EMBEDDING_PREFIX}${trimmed}`;
}

function formatInputForMode(text: string, mode: EmbeddingMode): string {
  return mode === 'query' ? buildQueryEmbeddingInput(text) : buildDocumentEmbeddingInput(text);
}

/**
 * Validates that an embedding vector is a finite numeric array with exact expected dimensions (default 768).
 */
export function validateEmbedding(
  vector: unknown,
  expectedDimensions = EMBEDDING_DIMENSIONS
): number[] {
  if (!Array.isArray(vector)) {
    throw new AppError('Invalid embedding payload: expected an array of numbers.', 502);
  }
  if (vector.length !== expectedDimensions) {
    throw new AppError(
      `Invalid embedding dimension: expected ${expectedDimensions}, received ${vector.length}.`,
      502
    );
  }
  for (let i = 0; i < vector.length; i++) {
    const val = vector[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new AppError(
        `Invalid embedding value at index ${i}: expected finite number, received ${String(val)}.`,
        502
      );
    }
  }
  return [...vector];
}

async function requestOllamaEmbedBatch(
  prefixedInputs: string[],
  cfg: ReturnType<typeof resolveConfig>
): Promise<number[][]> {
  const endpoint = `${cfg.baseUrl}/api/embed`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), cfg.timeoutMs);

  try {
    const response = await cfg.fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        input: prefixedInputs,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new AppError(
        `Ollama embedding request failed (${response.status}): ${errBody.slice(0, 200) || response.statusText}`,
        response.status >= 400 && response.status < 500 ? response.status : 502
      );
    }

    let parsed: OllamaEmbedResponse;
    try {
      parsed = (await response.json()) as OllamaEmbedResponse;
    } catch {
      throw new AppError('Ollama returned malformed JSON from /api/embed.', 502);
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.embeddings)) {
      throw new AppError('Malformed Ollama /api/embed response: missing "embeddings" array.', 502);
    }

    if (parsed.embeddings.length !== prefixedInputs.length) {
      throw new AppError(
        `Ollama batch embedding count mismatch: requested ${prefixedInputs.length}, received ${parsed.embeddings.length}.`,
        502
      );
    }

    return parsed.embeddings.map((vec) => validateEmbedding(vec, cfg.expectedDimensions));
  } catch (err: any) {
    if (err instanceof AppError) {
      throw err;
    }
    if (err?.name === 'AbortError') {
      throw new AppError(
        `Ollama embedding request timed out after ${cfg.timeoutMs}ms at ${endpoint}.`,
        504
      );
    }
    const detail = err?.cause?.code || err?.code || err?.message || 'Connection failed';
    throw new AppError(`Ollama embedding service is unavailable at ${endpoint}: ${detail}`, 503);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Generates a single 768-dimensional embedding via Ollama `/api/embed`.
 * Defaults to `document` mode (`search_document: ` prefix); pass `{ mode: 'query' }`
 * or use `generateQueryEmbedding()` for retrieval queries.
 */
export async function generateEmbedding(
  text: string,
  options: EmbeddingCallOptions = {}
): Promise<number[]> {
  const [vector] = await generateEmbeddingsBatch([text], options);
  return vector;
}

/**
 * Convenience helper for query embeddings that enforces the `search_query: ` prefix.
 */
export async function generateQueryEmbedding(
  query: string,
  options: Omit<EmbeddingCallOptions, 'mode'> = {}
): Promise<number[]> {
  return generateEmbedding(query, { ...options, mode: 'query' });
}

/**
 * Generates validated 768-dimensional embeddings for an ordered list of inputs via Ollama `/api/embed`.
 * Deduplicates cache misses within the call, respects batchSize, and caches by sha256(model + final prefixed input).
 */
export async function generateEmbeddingsBatch(
  texts: string[],
  options: EmbeddingCallOptions = {}
): Promise<number[][]> {
  if (!Array.isArray(texts) || texts.length === 0) {
    throw new AppError('Cannot generate embeddings for an empty batch.', 400);
  }

  const cfg = resolveConfig(options);
  const formattedInputs = texts.map((t) => formatInputForMode(t, cfg.mode));
  const cacheKeys = formattedInputs.map((input) => computeEmbeddingCacheKey(input, cfg.model));

  const results: Array<number[] | undefined> = new Array(texts.length);
  const uncachedInputs: string[] = [];
  const uncachedKeyToIdx = new Map<string, number>();
  const uncachedTargetPositions: number[][] = [];

  for (let i = 0; i < formattedInputs.length; i++) {
    const key = cacheKeys[i];
    if (cfg.useCache) {
      const cached = getCachedEmbedding(key);
      if (cached) {
        results[i] = cached;
        continue;
      }
    }

    const existingBatchIdx = uncachedKeyToIdx.get(key);
    if (existingBatchIdx !== undefined) {
      uncachedTargetPositions[existingBatchIdx].push(i);
    } else {
      const batchIdx = uncachedInputs.length;
      uncachedKeyToIdx.set(key, batchIdx);
      uncachedInputs.push(formattedInputs[i]);
      uncachedTargetPositions.push([i]);
    }
  }

  for (let start = 0; start < uncachedInputs.length; start += cfg.batchSize) {
    const sliceInputs = uncachedInputs.slice(start, start + cfg.batchSize);
    const sliceVectors = await requestOllamaEmbedBatch(sliceInputs, cfg);

    for (let j = 0; j < sliceVectors.length; j++) {
      const vec = sliceVectors[j];
      const globalMissIdx = start + j;
      const positions = uncachedTargetPositions[globalMissIdx];
      const key = cacheKeys[positions[0]];

      if (cfg.useCache) {
        setCachedEmbedding(key, vec);
      }
      for (const pos of positions) {
        results[pos] = [...vec];
      }
    }
  }

  return results as number[][];
}

export class OllamaEmbeddingService {
  public static readonly DIMENSIONS = EMBEDDING_DIMENSIONS;
  public static readonly DOCUMENT_PREFIX = DOCUMENT_EMBEDDING_PREFIX;
  public static readonly QUERY_PREFIX = QUERY_EMBEDDING_PREFIX;

  public static buildDocumentEmbeddingInput = buildDocumentEmbeddingInput;
  public static buildChunkDocumentEmbeddingInput = buildChunkDocumentEmbeddingInput;
  public static buildQueryEmbeddingInput = buildQueryEmbeddingInput;
  public static validateEmbedding = validateEmbedding;
  public static generateEmbedding = generateEmbedding;
  public static generateQueryEmbedding = generateQueryEmbedding;
  public static generateEmbeddingsBatch = generateEmbeddingsBatch;

  public static clearCache(): void {
    embeddingCache.clear();
  }

  public static getCacheStats(): { size: number; maxEntries: number } {
    return { size: embeddingCache.size, maxEntries: MAX_EMBEDDING_CACHE_ENTRIES };
  }
}
