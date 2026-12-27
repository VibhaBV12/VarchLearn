import { ENV } from '../../config/env';
import { prisma } from '../../config/prisma';
import { extractRelevantChapterContext } from '../pdfService';
import {
  HybridRetrievalInput,
  HybridRetrievalResult,
  HybridRetrievedChunk,
  retrieveHybridChunks,
} from './retrieval.service';

export type ContextRetrievalMode =
  | 'heuristic'
  | 'hybrid_rag'
  | 'heuristic_fallback_no_chunks'
  | 'heuristic_fallback_error';

export interface ChapterRef {
  id: string;
  number: number;
  title: string;
}

export interface ResolveTextbookContextInput {
  textbookId: string;
  rawText: string;
  chapterTitle: string;
  topicTitle: string;
  chapterId?: string;
  chapters?: ChapterRef[];
  queryHint?: string;
  topK?: number;
  maxChars?: number;
}

export interface ResolveTextbookContextResult {
  context: string;
  retrievalMode: ContextRetrievalMode;
  chapterId: string | null;
  chunks: HybridRetrievedChunk[];
}

export interface ResolveTextbookContextDependencies {
  ragEnabled?: boolean;
  ragTopK?: number;
  retrieveChunks?: (input: HybridRetrievalInput) => Promise<HybridRetrievalResult>;
  findChaptersByTextbook?: (textbookId: string) => Promise<ChapterRef[]>;
  extractHeuristicContext?: typeof extractRelevantChapterContext;
  warn?: (message: string) => void;
}

function normalizeChapterLabel(value: string): string {
  return value
    .toLowerCase()
    .replace(/^(?:chapter|unit|lesson|module)\s*[ivxlcdm\d]+[:.\-\s]*/i, '')
    .replace(/\.{2,}\s*\d*\s*[-–—]*\s*$/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLeadingChapterNumber(value: string): number | null {
  const m = value.trim().match(/^(?:chapter|unit|lesson|module)?\s*(\d+)\b/i);
  if (!m) return null;
  const parsed = parseInt(m[1], 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Resolves a real database `Chapter.id` for optional relational chapter scoping.
 * Returns `undefined` when no unambiguous stored chapter record matches so callers fall
 * back to textbook-wide chunk filtering rather than chapter-title substring matching.
 */
export function matchStoredChapterId(
  chapterTitle: string,
  chapters: ChapterRef[]
): string | undefined {
  if (!chapterTitle || chapters.length === 0) return undefined;

  const trimmed = chapterTitle.trim();
  if (!trimmed) return undefined;

  const exactRaw = chapters.find((ch) => ch.title.trim().toLowerCase() === trimmed.toLowerCase());
  if (exactRaw) return exactRaw.id;

  const normInput = normalizeChapterLabel(trimmed);
  if (normInput) {
    const exactNorm = chapters.find((ch) => normalizeChapterLabel(ch.title) === normInput);
    if (exactNorm) return exactNorm.id;
  }

  const chapterNum = parseLeadingChapterNumber(trimmed);
  if (chapterNum !== null) {
    const byNumber = chapters.find((ch) => ch.number === chapterNum);
    if (byNumber) return byNumber.id;
  }

  return undefined;
}

/**
 * Formats retrieved textbook chunks into the context header + body structure
 * expected by existing prompt builders without exceeding `maxChars`.
 */
export function formatHybridChunksContext(params: {
  chapterTitle: string;
  topicTitle: string;
  chunks: HybridRetrievedChunk[];
  maxChars?: number;
}): string {
  const maxChars = params.maxChars ?? 6000;
  const cleanChapter = params.chapterTitle
    .replace(/^(?:chapter|unit|lesson|module)\s*\d+[:.\-\s]*/i, '')
    .trim();
  const cleanTopic = params.topicTitle.trim();

  const header = `Chapter: ${cleanChapter || params.chapterTitle}\nTopic: ${cleanTopic}\n\n`;
  if (params.chunks.length === 0) return '';

  const parts: string[] = [];
  let currentLength = header.length;

  for (let i = 0; i < params.chunks.length; i++) {
    const chunk = params.chunks[i];
    const body = chunk.content.trim();
    if (!body) continue;

    const pageInfo =
      chunk.startPage !== null
        ? chunk.endPage !== null && chunk.endPage !== chunk.startPage
          ? `p.${chunk.startPage}-${chunk.endPage}`
          : `p.${chunk.startPage}`
        : null;

    const metaParts = [`Excerpt ${i + 1}`, pageInfo, chunk.chunkType].filter(Boolean);
    const section = `[${metaParts.join(' | ')}]\n${body}`;
    const separatorLen = parts.length > 0 ? 2 : 0;

    if (currentLength + separatorLen + section.length <= maxChars) {
      parts.push(section);
      currentLength += separatorLen + section.length;
    } else if (parts.length === 0) {
      const remaining = Math.max(0, maxChars - header.length);
      if (remaining >= 60) {
        parts.push(section.slice(0, remaining).trim());
      }
      break;
    } else {
      break;
    }
  }

  if (parts.length === 0) return '';
  return `${header}${parts.join('\n\n')}`.trim();
}

function buildRetrievalQueryText(input: {
  chapterTitle: string;
  topicTitle: string;
  queryHint?: string;
}): string {
  const cleanChapter = normalizeChapterLabel(input.chapterTitle);
  const cleanTopic = input.topicTitle.trim();
  const cleanHint = (input.queryHint || '').trim();

  const pieces: string[] = [];
  if (cleanTopic) pieces.push(cleanTopic);
  if (cleanChapter && cleanChapter.toLowerCase() !== cleanTopic.toLowerCase()) {
    pieces.push(cleanChapter);
  }
  if (cleanHint) pieces.push(cleanHint);

  return pieces.join(' ').trim();
}

function sanitizeErrorForLog(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown retrieval error');
  return raw
    .replace(/(?:postgres(?:ql)?:\/\/)[^\s]+/gi, '[REDACTED_DB_URL]')
    .replace(/(?:bearer|gsk_|sk-)[a-zA-Z0-9_-]+/gi, '[REDACTED_SECRET]')
    .slice(0, 240);
}

/**
 * Resolves grounded textbook context behind `ENV.ragEnabled`.
 * - When disabled (`RAG_ENABLED=false`), preserves exact existing heuristic behavior with zero embedding/SQL calls.
 * - When enabled (`RAG_ENABLED=true`), attempts Hybrid RRF retrieval and falls back safely to heuristic
 *   extraction if no indexed chunks exist or if retrieval errors/incomplete output occur.
 */
export async function resolveTextbookContext(
  input: ResolveTextbookContextInput,
  deps: ResolveTextbookContextDependencies = {}
): Promise<ResolveTextbookContextResult> {
  const ragEnabled = deps.ragEnabled ?? ENV.ragEnabled;
  const extractHeuristic = deps.extractHeuristicContext ?? extractRelevantChapterContext;
  const maxChars = input.maxChars ?? 6000;

  if (!ragEnabled) {
    return {
      context: extractHeuristic(input.rawText, input.chapterTitle, input.topicTitle, maxChars),
      retrievalMode: 'heuristic',
      chapterId: null,
      chunks: [],
    };
  }

  const warn = deps.warn ?? ((msg: string) => console.warn(msg));
  const retrieveChunks = deps.retrieveChunks ?? ((req: HybridRetrievalInput) => retrieveHybridChunks(req));
  const findChapters =
    deps.findChaptersByTextbook ??
    ((textbookId: string) =>
      prisma.chapter.findMany({
        where: { textbookId },
        select: { id: true, number: true, title: true },
      }));

  try {
    let resolvedChapterId = input.chapterId?.trim() || undefined;
    if (!resolvedChapterId) {
      const chapterList = input.chapters ?? (await findChapters(input.textbookId));
      resolvedChapterId = matchStoredChapterId(input.chapterTitle, chapterList);
    }

    const queryText = buildRetrievalQueryText({
      chapterTitle: input.chapterTitle,
      topicTitle: input.topicTitle,
      queryHint: input.queryHint,
    });

    if (!queryText) {
      warn(
        `[rag.context] Empty retrieval query constructed for textbook=${input.textbookId}; falling back to heuristic retrieval.`
      );
      return {
        context: extractHeuristic(input.rawText, input.chapterTitle, input.topicTitle, maxChars),
        retrievalMode: 'heuristic_fallback_error',
        chapterId: resolvedChapterId ?? null,
        chunks: [],
      };
    }

    const retrievalResult = await retrieveChunks({
      query: queryText,
      textbookId: input.textbookId,
      chapterId: resolvedChapterId,
      topK: input.topK ?? deps.ragTopK ?? ENV.ragTopK,
    });

    if (!retrievalResult.hasIndexedChunks) {
      return {
        context: extractHeuristic(input.rawText, input.chapterTitle, input.topicTitle, maxChars),
        retrievalMode: 'heuristic_fallback_no_chunks',
        chapterId: retrievalResult.chapterId,
        chunks: [],
      };
    }

    if (retrievalResult.chunks.length === 0) {
      warn(
        `[rag.context] Hybrid retrieval returned zero chunks for indexed textbook=${input.textbookId}; falling back to heuristic retrieval.`
      );
      return {
        context: extractHeuristic(input.rawText, input.chapterTitle, input.topicTitle, maxChars),
        retrievalMode: 'heuristic_fallback_error',
        chapterId: retrievalResult.chapterId,
        chunks: [],
      };
    }

    const rawBodyChars = retrievalResult.chunks.reduce((sum, c) => sum + c.content.trim().length, 0);
    const formatted = formatHybridChunksContext({
      chapterTitle: input.chapterTitle,
      topicTitle: input.topicTitle,
      chunks: retrievalResult.chunks,
      maxChars,
    });

    if (rawBodyChars < 40 || formatted.trim().length < 60) {
      warn(
        `[rag.context] Hybrid retrieval context was shorter than minimum grounding threshold for textbook=${input.textbookId}; falling back to heuristic retrieval.`
      );
      return {
        context: extractHeuristic(input.rawText, input.chapterTitle, input.topicTitle, maxChars),
        retrievalMode: 'heuristic_fallback_error',
        chapterId: retrievalResult.chapterId,
        chunks: [],
      };
    }

    return {
      context: formatted,
      retrievalMode: 'hybrid_rag',
      chapterId: retrievalResult.chapterId,
      chunks: retrievalResult.chunks,
    };
  } catch (err) {
    warn(
      `[rag.context] Hybrid retrieval failed for textbook=${input.textbookId}; falling back to heuristic retrieval. reason=${sanitizeErrorForLog(err)}`
    );
    return {
      context: extractHeuristic(input.rawText, input.chapterTitle, input.topicTitle, maxChars),
      retrievalMode: 'heuristic_fallback_error',
      chapterId: null,
      chunks: [],
    };
  }
}
