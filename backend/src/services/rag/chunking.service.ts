import crypto from 'crypto';
import {
  DocumentPage,
  LessonBoundary,
  detectLessonBoundaries,
  detectRepeatedHeadersAndFooters,
  findEndOfToc,
  isChapterHeading,
  isCopyrightOrInstitutionalLine,
  isDefinitionLine,
  isExampleLine,
  isExerciseOrActivityHeader,
  isExerciseQuestion,
  isFormFieldOrWorksheetLine,
  isHandsOnActivityInstruction,
  isImageCaptionLine,
  isPageNumberLine,
  isTocOrIndexLine,
  isTopicHeading,
} from '../pdfService';

export type ChunkType = 'prose' | 'definition' | 'table' | 'process' | 'exercise';

export interface ChunkingTopicInput {
  id: string;
  title: string;
  subtopics?: string[];
  extractedConcepts?: string[];
}

export interface ChunkingChapterInput {
  id: string;
  number: number;
  title: string;
  topics?: ChunkingTopicInput[];
}

export interface ChunkingTextbookInput {
  id: string;
  className: string;
  subject: string;
  pageCount?: number | null;
  extractedRawText: string;
  chapters?: ChunkingChapterInput[];
}

export interface ChunkingOptions {
  targetMinTokens?: number;
  targetMaxTokens?: number;
  hardMaxTokens?: number;
  overlapTokens?: number;
}

export interface GeneratedTextbookChunk {
  textbookId: string;
  chapterId: string | null;
  topicId: string | null;
  chapterNumber: number | null;
  chapterTitle: string | null;
  topicTitle: string | null;
  chunkType: ChunkType;
  startPage: number | null;
  endPage: number | null;
  chunkIndex: number;
  content: string;
  contentHash: string;
  tokenCount: number;
}

export type ChunkValidationIssueCode =
  | 'EMPTY_CHUNK'
  | 'DUPLICATE_CHUNK'
  | 'MISSING_TEXTBOOK_ID'
  | 'INVALID_CHAPTER_ASSOCIATION'
  | 'INVALID_TOPIC_ASSOCIATION'
  | 'EXCEEDS_MAX_TOKENS'
  | 'UNRELIABLE_PAGE_METADATA'
  | 'CROSS_CHAPTER_BOUNDARY'
  | 'NON_DETERMINISTIC_INDEX';

export interface ChunkValidationIssue {
  code: ChunkValidationIssueCode;
  chunkIndex?: number;
  message: string;
}

export interface ChunkingResult {
  textbookId: string;
  hasReliablePageMarkers: boolean;
  totalTokens: number;
  chunks: GeneratedTextbookChunk[];
  warnings: string[];
  validation: {
    isValid: boolean;
    issues: ChunkValidationIssue[];
  };
}

interface TrackedLine {
  text: string;
  pageNumber: number | null;
  rawBlankBefore: boolean;
  hasColumnSpacing?: boolean;
}

interface ChapterSegment {
  chapterId: string | null;
  chapterNumber: number | null;
  chapterTitle: string | null;
  topics: ChunkingTopicInput[];
  lines: TrackedLine[];
  startPage: number | null;
  endPage: number | null;
}

interface SemanticBlock {
  type: ChunkType;
  topicTitle: string | null;
  topicId: string | null;
  lines: TrackedLine[];
  text: string;
  tokenCount: number;
  startPage: number | null;
  endPage: number | null;
  isIndivisible?: boolean;
}

const DEFAULT_OPTIONS: Required<ChunkingOptions> = {
  targetMinTokens: 400,
  targetMaxTokens: 600,
  hardMaxTokens: 750,
  overlapTokens: 70,
};

const PAGE_MARKER_SPLIT_RE = /--- \[PAGE (\d+)\] ---\r?\n?/;
const PAGE_MARKER_TEST_RE = /--- \[PAGE \d+\] ---/;
const NUMBERED_STEP_RE = /^\s*(?:step\s*\d+[:.\-\s]+|\d+[\.\)]\s+|[a-z]\)\s+)(.+)$/i;
const PROCESS_LEADIN_RE = /\b(?:steps|procedure|process|method|how\s+to|stages|sequence)\b.*[:\-]\s*$/i;
const TABLE_HEADER_LABEL_RE = /^(?:table|chart|comparison)\b/i;
const TITLE_STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'and', 'or', 'as', 'into', 'its', 'vs',
]);
const WATERMARK_LINE_RE = /^(?:@?ktbs|not|to|be|republished|not\s+to\s+be(?:\s+republished)?)$/i;
const EXERCISE_LEADIN_RE =
  /^(?:fill in the blanks|write the reasons?(?: for the following(?: statements?)?)?|match the\b[^.!?]{0,60}|answer (?:the following|these)(?:\s+questions)?(?:\s+in\s+(?:brief|a\s+sentence(?:\s+each)?|detail|one\s+(?:word|sentence)|one\s+or\s+two\s+sentences))?|choose the correct|tick the correct|circle the odd|state true or false|give two examples|(?:[A-Z][a-z]+(?:\s+[a-z]+)?\s*:\s*)?(?:classify|group)\b[^.!?]{0,60}\b(?:list|table|space given below))\s*[:.]?$/i;
const NUMBERED_BLANK_SLOT_RE = /^\s*\d+[\.\)]\s*[_.\-\s]*$/;
const POEM_START_RE = /^(?:sing and enjoy|let us sing|rhyme|poem)\s*[:.\-]?$/i;
const POEM_STANZA_MARKER_RE = /\|\|\s*\d+\s*\|\|/;
const LIST_PROMPT_RE =
  /\b(?:make a list of|write two uses|fill in the table|know the price|land marks|when do these things decay|give a number to each|write the names of)\b/i;

/**
 * Normalizes whitespace and line endings deterministically before hashing or packing.
 */
export function normalizeChunkContent(text: string): string {
  return text
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Computes SHA-256 hash of normalized chunk body content for deduplication.
 */
export function computeContentHash(content: string): string {
  return crypto.createHash('sha256').update(normalizeChunkContent(content), 'utf8').digest('hex');
}

/**
 * Builds the context-scoped deduplication key so identical content is only
 * considered duplicate when normalized content, chapterId, topicId, and chunkType all match.
 */
export function buildChunkDeduplicationKey(
  chunk: Pick<GeneratedTextbookChunk, 'content' | 'chapterId' | 'topicId' | 'chunkType'>
): string {
  const normalizedHash = computeContentHash(chunk.content);
  const chapterKey = chunk.chapterId ?? '__null_chapter__';
  const topicKey = chunk.topicId ?? '__null_topic__';
  return `${normalizedHash}::${chapterKey}::${topicKey}::${chunk.chunkType}`;
}

/**
 * Builds the exact text sent to the embedding model (optionally including metadata & task prefix)
 * and provides a cache key covering the exact final input + model name.
 */
export function buildEmbeddingInput(
  chunk: Pick<GeneratedTextbookChunk, 'chapterTitle' | 'topicTitle' | 'content'>,
  context?: { className?: string; subject?: string; prefix?: string }
): string {
  const headerParts = [
    context?.className ? `Class: ${context.className}` : null,
    context?.subject ? `Subject: ${context.subject}` : null,
    chunk.chapterTitle ? `Chapter: ${chunk.chapterTitle}` : null,
    chunk.topicTitle ? `Topic: ${chunk.topicTitle}` : null,
  ].filter(Boolean);

  const body = headerParts.length > 0 ? `[${headerParts.join(' | ')}]\n${chunk.content}` : chunk.content;
  return context?.prefix ? `${context.prefix}${body}` : body;
}

export function computeEmbeddingCacheKey(finalEmbeddingInput: string, modelName: string): string {
  return crypto.createHash('sha256').update(`${modelName}::${finalEmbeddingInput}`, 'utf8').digest('hex');
}

/**
 * Lightweight BPE/WordPiece-style token estimator (never reports raw character count).
 * - Alphabetic words <= 7 chars count as 1 token; longer scientific/compound words add 1 token per ~4 extra chars.
 * - Numeric sequences split into ~3-digit chunks.
 * - Punctuation/operators count as ~1 token per 2-char symbol cluster.
 * - Line breaks add mild structural token overhead.
 */
export function estimateTokenCount(text: string): number {
  const normalized = normalizeChunkContent(text);
  if (!normalized) return 0;

  let tokens = 0;
  const parts = normalized.match(/[A-Za-z]+|\d+(?:\.\d+)?|[^\w\s]+/g) || [];
  for (const part of parts) {
    if (/^[A-Za-z]+$/.test(part)) {
      tokens += part.length <= 7 ? 1 : 1 + Math.ceil((part.length - 7) / 4);
    } else if (/^\d/.test(part)) {
      tokens += Math.max(1, Math.ceil(part.replace('.', '').length / 3));
    } else {
      tokens += Math.max(1, Math.ceil(part.length / 2));
    }
  }

  const newlineCount = (normalized.match(/\n/g) || []).length;
  tokens += Math.floor(newlineCount * 0.35);
  return Math.max(1, tokens);
}

function normalizeLabel(value: string): string {
  return value
    .toLowerCase()
    .replace(/^(?:chapter|unit|lesson|module)\s*[ivxlcdm\d]+[:.\-\s]*/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parsePagesFromMarkedText(rawText: string): DocumentPage[] {
  const parts = rawText.split(PAGE_MARKER_SPLIT_RE);
  const pages: DocumentPage[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const pageNumber = parseInt(parts[i], 10);
    const pageText = (parts[i + 1] || '').replace(/\u0000/g, '').trim();
    const lines = pageText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    pages.push({ pageNumber, text: pageText, lines });
  }
  return pages;
}

function matchChapterRecord(
  boundary: Pick<LessonBoundary, 'number' | 'title'>,
  chapters: ChunkingChapterInput[]
): ChunkingChapterInput | null {
  if (chapters.length === 0) return null;

  const normBoundary = normalizeLabel(boundary.title);
  const isSyntheticModule = /core concepts$|overview$/i.test(boundary.title);

  // 1. Exact normalized title match + number agreement
  if (normBoundary) {
    const exactWithNum = chapters.find(
      (ch) => ch.number === boundary.number && normalizeLabel(ch.title) === normBoundary
    );
    if (exactWithNum) return exactWithNum;

    // 2. Exact normalized title match across all chapters
    const exactTitle = chapters.find((ch) => normalizeLabel(ch.title) === normBoundary);
    if (exactTitle) return exactTitle;
  }

  // 3. Chapter number match when boundary isn't a synthetic fallback module
  if (!isSyntheticModule) {
    const byNum = chapters.find((ch) => ch.number === boundary.number);
    if (byNum) return byNum;
  }

  // 4. Substring title match (prefer longest matching chapter title so "Numbers" does not shadow "Fractional Numbers")
  if (normBoundary) {
    const partialMatches = chapters
      .map((ch) => ({ ch, normCh: normalizeLabel(ch.title) }))
      .filter(
        ({ normCh }) =>
          normCh.length >= 4 &&
          (normCh.includes(normBoundary) || normBoundary.includes(normCh))
      )
      .sort((a, b) => b.normCh.length - a.normCh.length);

    if (partialMatches.length > 0) {
      return partialMatches[0].ch;
    }
  }

  // 5. Single-chapter textbook fallback
  if (chapters.length === 1) {
    return chapters[0];
  }
  return null;
}

function matchTopicRecord(heading: string, topics: ChunkingTopicInput[]): ChunkingTopicInput | null {
  if (!heading || topics.length === 0) return null;
  const normHeading = normalizeLabel(heading);
  if (!normHeading) return null;

  // 1. Exact normalized title match across all topics before substring fallback
  const exact = topics.find((t) => normalizeLabel(t.title) === normHeading);
  if (exact) return exact;

  // 2. Longest substring match when heading >= 5 chars
  if (normHeading.length >= 5) {
    const partialMatches = topics
      .map((t) => ({ t, normTopic: normalizeLabel(t.title) }))
      .filter(
        ({ normTopic }) =>
          normTopic.length >= 5 &&
          (normTopic.includes(normHeading) || normHeading.includes(normTopic))
      )
      .sort((a, b) => b.normTopic.length - a.normTopic.length);

    if (partialMatches.length > 0) {
      return partialMatches[0].t;
    }
  }

  return null;
}

/**
 * Removes multi-line institutional watermark stacks (e.g. `@KTBS / NOT / TO / BE / REPUBLISHED`)
 * without ever stripping normal prose words like "not", "to", or "be".
 */
export function stripMultiLineWatermarkLines(rawLines: string[]): string[] {
  const skip = new Array<boolean>(rawLines.length).fill(false);

  const isToken = (s: string, re: RegExp) => re.test(s.trim());
  const nextNonBlank = (from: number): number => {
    let idx = from;
    while (idx < rawLines.length && !rawLines[idx].trim()) idx++;
    return idx;
  };

  for (let i = 0; i < rawLines.length; i++) {
    if (skip[i]) continue;
    const t = rawLines[i].trim();
    if (!t) continue;

    // Case 1: Stacked "@KTBS" / "NOT" / "TO" / "BE" / "REPUBLISHED" sequence
    if (isToken(t, /^@?ktbs$/i)) {
      skip[i] = true;
      let j = nextNonBlank(i + 1);
      while (j < rawLines.length && isToken(rawLines[j], WATERMARK_LINE_RE)) {
        skip[j] = true;
        j = nextNonBlank(j + 1);
      }
      continue;
    }

    // Case 2: Vertical stack starting with "NOT" -> "TO" -> "BE" (optionally followed by "REPUBLISHED")
    if (t === 'NOT') {
      const i2 = nextNonBlank(i + 1);
      const i3 = i2 < rawLines.length ? nextNonBlank(i2 + 1) : rawLines.length;
      if (i3 < rawLines.length && rawLines[i2].trim() === 'TO' && rawLines[i3].trim() === 'BE') {
        skip[i] = true;
        skip[i2] = true;
        skip[i3] = true;
        const i4 = nextNonBlank(i3 + 1);
        if (i4 < rawLines.length && /^republished$/i.test(rawLines[i4].trim())) {
          skip[i4] = true;
        }
        continue;
      }
    }

    // Case 3: Standalone "NOT TO BE" line adjacent to @KTBS / REPUBLISHED / end-of-page footer
    if (/^NOT\s+TO\s+BE$/i.test(t)) {
      const iNext = nextNonBlank(i + 1);
      const nearEnd = iNext >= rawLines.length;
      const followedByRepub = iNext < rawLines.length && /^republished$/i.test(rawLines[iNext].trim());
      if (nearEnd || followedByRepub) {
        skip[i] = true;
        if (followedByRepub) skip[iNext] = true;
      }
    }
  }

  return rawLines
    .filter((_, idx) => !skip[idx])
    .map((line) =>
      line
        .replace(/\s*@KTBS\s+NOT\s+TO\s+BE(?:\s+REPUBLISHED)?\s*/gi, ' ')
        .replace(/\s*\bNOT\s+TO\s+BE\s+REPUBLISHED\b\s*/gi, ' ')
    );
}

/**
 * Contextually detects non-curricular trailing institutional appendices (such as end-of-book
 * Indian Constitution Fundamental Rights/Duties pages) while preserving legitimate civics lessons.
 */
export function isTrailingInstitutionalAppendixText(text: string, chapterTitle: string | null): boolean {
  const clean = text.trim();
  if (!clean) return false;

  // Never exclude a genuine curriculum lesson about constitution, rights, duties, or civics
  if (
    chapterTitle &&
    /\b(?:constitution|fundamental\s+(?:rights|duties)|civics|citizenship|democracy|rights\s+and\s+duties|governance|parliament|judiciary)\b/i.test(
      chapterTitle
    )
  ) {
    return false;
  }
  if (/\b(?:after studying this (?:lesson|chapter)|learning (?:outcomes|objectives)|let us discuss)\b/i.test(clean)) {
    return false;
  }
  if (isChapterHeading(clean.split(/\r?\n/)[0] || '')) {
    return false;
  }

  let signals = 0;
  if (/\bconstitution of india\b/i.test(clean)) signals++;
  if (/\bpreamble\b/i.test(clean) && /\bwe,?\s+the\s+people\s+of\s+india\b/i.test(clean)) signals++;
  if (/\bpart\s+(?:iii|iv\s*a)\b/i.test(clean) && /\barticle(?:s)?\s+(?:12\s*[–-]\s*35|51\s*a)\b/i.test(clean)) signals++;
  if (/\bfundamental duties\b/i.test(clean) && /\bduty of every citizen of india\b/i.test(clean)) signals++;
  if (
    /\bfundamental rights\b/i.test(clean) &&
    /\b(?:right to equality|right to freedom|right against exploitation|right to constitutional remedies)\b/i.test(clean)
  ) {
    signals++;
  }
  if (/(?:42nd|86th)\s+amendment\s+act\b/i.test(clean)) signals++;

  return signals >= 2;
}

function isBlankNoteOrFormPage(rawText: string): boolean {
  const cleanedLines = stripMultiLineWatermarkLines(rawText.split(/\r?\n/))
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !isPageNumberLine(l) &&
        !isFormFieldOrWorksheetLine(l) &&
        !/^note\s*[:.]?$/i.test(l) &&
        !/^sl\.?\s*no\.?\s+(?:date|particulars|topic)\b/i.test(l)
    );
  return cleanedLines.length === 0;
}

const PEDAGOGICAL_BOX_HEADER_RE =
  /^(?:know this|do you know(?:\s+this)?\??|do it yourself|sing and enjoy|let us sing|think and write|try this|play the game)\s*[:.?-]*$/i;
const TEACHING_SECTION_BREAK_RE = /^(?:do you know(?:\s+this)?\??|know this|summary|key points?|remember)\b/i;
const WORKBOOK_TASK_VERB_RE =
  /\b(?:fill in|match the|write\b|make a list|name\s+\d+|draw\b|circle\b|tick\b|put a\b|collect information|enact\b|measure\b|find out|list\s+\d+|identify and write|answer the following|think and write|observe and write)\b/i;
const DUPLICATE_COLUMN_PHRASE_RE = /^(.{3,40}?)\s+\1$/i;

function isPureNoiseLine(line: string, repeatedNoise: Set<string>, inLessonBody: boolean): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^_{1,2}$/.test(trimmed)) return true; // Decorative chapter-opener "_" divider line
  if (/^T(?:\s+T)+$/.test(trimmed)) return true; // Decorative KTBS end-of-chapter ornament
  if (isFormFieldOrWorksheetLine(trimmed)) return true;
  if (isCopyrightOrInstitutionalLine(trimmed)) return true;
  if (!PEDAGOGICAL_BOX_HEADER_RE.test(trimmed) && repeatedNoise.has(trimmed.toLowerCase())) return true;

  // Inside active lesson bodies, do NOT delete standalone digit lines as page numbers
  // because arithmetic steps, matrix rows, column additions, and fraction components are standalone numbers.
  // Outside lesson bodies (or explicit page tags like "Page 14" / "- 14 -"), page numbers are dropped.
  if (inLessonBody) {
    if (/^(?:page\s*\d+|[-–—]\s*\d+\s*[-–—])/i.test(trimmed)) return true;
    if (/\.{3,}\s*\d*\s*$/.test(trimmed)) return true;
    if (/^(?:table of contents|contents|contentsts|sl\.?\s*no\.?\s*(?:lesson|chapter|unit)?\s*page\s*no\.?)$/i.test(trimmed)) {
      return true;
    }
    return false;
  }

  if (isPageNumberLine(trimmed)) return true;
  return isTocOrIndexLine(trimmed);
}

function cleanLinesWithTracking(rawLines: { text: string; pageNumber: number | null }[], repeatedNoise: Set<string>): TrackedLine[] {
  const result: TrackedLine[] = [];
  let sawBlank = false;
  let inLessonBody = false;
  const seenChapterHeadings = new Set<string>();

  for (const item of rawLines) {
    const hasColumnSpacing = /\t|\s{2,}/.test(item.text.trim());
    const trimmed = item.text.replace(/[ \t]+/g, ' ').trim();
    if (!trimmed) {
      sawBlank = true;
      continue;
    }

    // Remove standalone decorative "_" lines from KTBS "LESSON\n_\n<N>" headers while preserving inline blanks
    if (/^_{1,2}$/.test(trimmed)) {
      sawBlank = true;
      continue;
    }

    const chapterHeading = isChapterHeading(trimmed);
    if (chapterHeading) {
      inLessonBody = true;
      const key = `${chapterHeading.number}::${normalizeLabel(chapterHeading.title)}`;
      // Preserve the first occurrence of a chapter heading even if it repeats as a running page header
      if (!seenChapterHeadings.has(key)) {
        seenChapterHeadings.add(key);
        result.push({
          text: trimmed,
          pageNumber: item.pageNumber,
          rawBlankBefore: sawBlank,
          hasColumnSpacing,
        });
        sawBlank = false;
        continue;
      }
    }

    const prevEmitted = result[result.length - 1];
    // Protect sentence continuation lines: lowercase letters, digits, or currency symbols continuing a previous line without end-of-sentence punctuation
    const isSentenceContinuation =
      Boolean(prevEmitted && !/[.!?:"'”)]$/.test(prevEmitted.text.trim())) && /^[a-z0-9`₹$]/.test(trimmed);

    if (!isSentenceContinuation && isPureNoiseLine(trimmed, repeatedNoise, inLessonBody)) {
      continue;
    }

    inLessonBody = true;
    result.push({
      text: trimmed,
      pageNumber: item.pageNumber,
      rawBlankBefore: sawBlank,
      hasColumnSpacing,
    });
    sawBlank = false;
  }

  return result;
}

function splitSegmentByExplicitChapterHeadings(
  lines: TrackedLine[],
  dbChapters: ChunkingChapterInput[],
  reliablePages: boolean
): ChapterSegment[] | null {
  const headingIndices: { number: number; title: string; index: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const h = isChapterHeading(lines[i].text);
    if (h) {
      const prev = headingIndices[headingIndices.length - 1];
      if (!prev || prev.number !== h.number || normalizeLabel(prev.title) !== normalizeLabel(h.title)) {
        headingIndices.push({ ...h, index: i });
      }
    }
  }

  if (headingIndices.length < 2) return null;

  const segments: ChapterSegment[] = [];
  for (let idx = 0; idx < headingIndices.length; idx++) {
    const start = headingIndices[idx].index;
    const end = idx + 1 < headingIndices.length ? headingIndices[idx + 1].index : lines.length;
    const slice = lines.slice(start, end);
    if (slice.length === 0) continue;

    const matched = matchChapterRecord(headingIndices[idx], dbChapters);
    const pageNums = slice.map((l) => l.pageNumber).filter((p): p is number => reliablePages && p !== null);

    segments.push({
      chapterId: matched?.id ?? null,
      chapterNumber: matched?.number ?? headingIndices[idx].number,
      chapterTitle: matched?.title ?? headingIndices[idx].title,
      topics: matched?.topics ?? [],
      lines: slice,
      startPage: reliablePages && pageNums.length > 0 ? Math.min(...pageNums) : null,
      endPage: reliablePages && pageNums.length > 0 ? Math.max(...pageNums) : null,
    });
  }
  return segments.length > 0 ? segments : null;
}

function segmentChaptersFromMarkedPages(
  pages: DocumentPage[],
  textbook: ChunkingTextbookInput,
  repeatedNoise: Set<string>
): ChapterSegment[] {
  const boundaries = detectLessonBoundaries(pages, textbook.subject, textbook.className);
  const dbChapters = textbook.chapters || [];

  const toCleanLines = (targetPages: DocumentPage[]): TrackedLine[] => {
    const rawLines: { text: string; pageNumber: number | null }[] = [];
    for (const page of targetPages) {
      const dewatermarked = stripMultiLineWatermarkLines(page.text.split(/\r?\n/));
      for (const l of dewatermarked) {
        rawLines.push({ text: l, pageNumber: page.pageNumber });
      }
    }
    return cleanLinesWithTracking(rawLines, repeatedNoise);
  };

  // When no TOC exists, detectLessonBoundaries() may collapse the entire PDF into a single module.
  // Check for explicit chapter headings inside those pages so distinct chapters never merge.
  if (boundaries.length === 1) {
    const cleanedAll = toCleanLines(pages);
    const split = splitSegmentByExplicitChapterHeadings(cleanedAll, dbChapters, true);
    if (split) return split;
  }

  const segments: ChapterSegment[] = [];

  for (let bIdx = 0; bIdx < boundaries.length; bIdx++) {
    const boundary = boundaries[bIdx];
    let lessonPages = pages.filter((p) => p.pageNumber >= boundary.startPage && p.pageNumber <= boundary.endPage);
    if (lessonPages.length === 0) continue;

    const matched = matchChapterRecord(boundary, dbChapters);
    const resolvedTitle = matched?.title ?? boundary.title;

    // Trim trailing institutional appendices (e.g. Constitution of India pages) and trailing blank NOTE pages on the final chapter
    if (bIdx === boundaries.length - 1) {
      let cutAt = lessonPages.length;
      for (let pIdx = 0; pIdx < lessonPages.length; pIdx++) {
        if (isTrailingInstitutionalAppendixText(lessonPages[pIdx].text, resolvedTitle)) {
          cutAt = pIdx;
          break;
        }
      }
      lessonPages = lessonPages.slice(0, cutAt);
      while (lessonPages.length > 0 && isBlankNoteOrFormPage(lessonPages[lessonPages.length - 1].text)) {
        lessonPages = lessonPages.slice(0, -1);
      }
      if (lessonPages.length === 0) continue;
    }

    const cleaned = toCleanLines(lessonPages);
    if (cleaned.length === 0) continue;

    const pageNums = cleaned.map((l) => l.pageNumber).filter((p): p is number => p !== null);

    segments.push({
      chapterId: matched?.id ?? null,
      chapterNumber: matched?.number ?? boundary.number,
      chapterTitle: resolvedTitle,
      topics: matched?.topics ?? [],
      lines: cleaned,
      startPage: pageNums.length > 0 ? Math.min(...pageNums) : boundary.startPage,
      endPage: pageNums.length > 0 ? Math.max(...pageNums) : boundary.endPage,
    });
  }

  return segments;
}

function findChapterOffsetsInText(rawText: string, chapters: ChunkingChapterInput[]): { chapter: ChunkingChapterInput; startIndex: number }[] {
  const endToc = findEndOfToc(rawText);
  const searchStart = Math.min(endToc, Math.max(0, rawText.length - 1));
  const body = rawText.slice(searchStart);
  const lowerBody = body.toLowerCase();
  const hits: { chapter: ChunkingChapterInput; startIndex: number }[] = [];

  let cursor = 0;
  for (const ch of chapters) {
    const cleanTitle = normalizeLabel(ch.title);
    const patterns = [
      new RegExp(`(?:^|\\n)\\s*(?:chapter|unit|lesson|module)\\s*[-–—:]?\\s*0*${ch.number}\\b[^\\n]*`, 'i'),
      cleanTitle.length >= 4 ? new RegExp(`(?:^|\\n)\\s*[^\\n]{0,30}${cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*`, 'i') : null,
    ].filter((r): r is RegExp => r !== null);

    let foundOffset = -1;
    for (const re of patterns) {
      const slice = body.slice(cursor);
      const match = slice.match(re);
      if (match && match.index !== undefined) {
        const candidateLine = match[0].trim();
        if (!isTocOrIndexLine(candidateLine)) {
          foundOffset = cursor + match.index + (match[0].startsWith('\n') ? 1 : 0);
          break;
        }
      }
    }

    if (foundOffset === -1 && cleanTitle.length >= 4) {
      const idx = lowerBody.indexOf(cleanTitle, cursor);
      if (idx !== -1) {
        const lineStart = body.lastIndexOf('\n', idx) + 1;
        const lineEnd = body.indexOf('\n', idx);
        const fullLine = body.slice(lineStart, lineEnd === -1 ? undefined : lineEnd).trim();
        if (!isTocOrIndexLine(fullLine)) {
          foundOffset = lineStart;
        }
      }
    }

    if (foundOffset !== -1) {
      hits.push({ chapter: ch, startIndex: searchStart + foundOffset });
      cursor = foundOffset + Math.max(1, ch.title.length);
    }
  }

  return hits;
}

function cleanUnmarkedTextLines(rawTextSlice: string, repeatedNoise: Set<string>, chapterTitle: string | null, isLastSegment: boolean): TrackedLine[] {
  let dewatermarked = stripMultiLineWatermarkLines(rawTextSlice.split(/\r?\n/));
  if (isLastSegment) {
    const appendixLineIdx = dewatermarked.findIndex((_l, idx) => {
      const tail = dewatermarked.slice(idx).join('\n');
      return /\bconstitution of india\b/i.test(dewatermarked[idx]) && isTrailingInstitutionalAppendixText(tail, chapterTitle);
    });
    if (appendixLineIdx !== -1) {
      dewatermarked = dewatermarked.slice(0, appendixLineIdx);
    }
  }
  return cleanLinesWithTracking(
    dewatermarked.map((text) => ({ text, pageNumber: null })),
    repeatedNoise
  );
}

function segmentChaptersFromUnmarkedText(
  rawText: string,
  textbook: ChunkingTextbookInput,
  repeatedNoise: Set<string>
): ChapterSegment[] {
  const dbChapters = [...(textbook.chapters || [])].sort((a, b) => a.number - b.number);

  // Path A: Single known chapter — preserve all cleaned text under that chapter
  if (dbChapters.length === 1) {
    const endToc = findEndOfToc(rawText);
    const bodyText = endToc > 0 && endToc < rawText.length * 0.4 ? rawText.slice(endToc) : rawText;
    const cleaned = cleanUnmarkedTextLines(bodyText, repeatedNoise, dbChapters[0].title, true);
    if (cleaned.length === 0) return [];
    return [
      {
        chapterId: dbChapters[0].id,
        chapterNumber: dbChapters[0].number,
        chapterTitle: dbChapters[0].title,
        topics: dbChapters[0].topics ?? [],
        lines: cleaned,
        startPage: null,
        endPage: null,
      },
    ];
  }

  // Path B: Multiple known chapters — locate contiguous non-overlapping offsets
  if (dbChapters.length > 1) {
    const offsets = findChapterOffsetsInText(rawText, dbChapters);
    if (offsets.length >= 1) {
      const segments: ChapterSegment[] = [];
      for (let i = 0; i < offsets.length; i++) {
        const start = offsets[i].startIndex;
        const end = i + 1 < offsets.length ? offsets[i + 1].startIndex : rawText.length;
        const slice = rawText.slice(start, end);
        const cleaned = cleanUnmarkedTextLines(slice, repeatedNoise, offsets[i].chapter.title, i === offsets.length - 1);
        if (cleaned.length === 0) continue;
        segments.push({
          chapterId: offsets[i].chapter.id,
          chapterNumber: offsets[i].chapter.number,
          chapterTitle: offsets[i].chapter.title,
          topics: offsets[i].chapter.topics ?? [],
          lines: cleaned,
          startPage: null,
          endPage: null,
        });
      }
      if (segments.length > 0) return segments;
    }
  }

  // Path C: Fallback — detect chapter headings directly in raw text
  const allRawLines = rawText.split(/\r?\n/);
  const headingPositions: { number: number; title: string; lineIdx: number }[] = [];
  for (let i = 0; i < allRawLines.length; i++) {
    const ch = isChapterHeading(allRawLines[i]);
    if (ch) headingPositions.push({ ...ch, lineIdx: i });
  }

  if (headingPositions.length > 0) {
    const segments: ChapterSegment[] = [];
    for (let i = 0; i < headingPositions.length; i++) {
      const start = headingPositions[i].lineIdx;
      const end = i + 1 < headingPositions.length ? headingPositions[i + 1].lineIdx : allRawLines.length;
      const matched = matchChapterRecord(headingPositions[i], dbChapters);
      const resolvedTitle = matched?.title ?? headingPositions[i].title;
      const cleaned = cleanUnmarkedTextLines(
        allRawLines.slice(start, end).join('\n'),
        repeatedNoise,
        resolvedTitle,
        i === headingPositions.length - 1
      );
      if (cleaned.length === 0) continue;
      segments.push({
        chapterId: matched?.id ?? null,
        chapterNumber: matched?.number ?? headingPositions[i].number,
        chapterTitle: resolvedTitle,
        topics: matched?.topics ?? [],
        lines: cleaned,
        startPage: null,
        endPage: null,
      });
    }
    if (segments.length > 0) return segments;
  }

  // Path D: Unchaptered text
  const cleaned = cleanUnmarkedTextLines(rawText, repeatedNoise, null, true);
  if (cleaned.length === 0) return [];
  return [
    {
      chapterId: null,
      chapterNumber: null,
      chapterTitle: null,
      topics: [],
      lines: cleaned,
      startPage: null,
      endPage: null,
    },
  ];
}

function isPipeTableRow(text: string): boolean {
  if (!/^\|.*\|$/.test(text)) return false;
  const cells = text.split('|').map((c) => c.trim()).filter(Boolean);
  return cells.length >= 2;
}

function isColumnarTableRow(rawLine: string): boolean {
  const cols = rawLine.split(/\t+|\s{3,}/).map((c) => c.trim()).filter(Boolean);
  return cols.length >= 2 && cols.length <= 6 && cols.every((c) => c.length < 50);
}

function computePageSpan(lines: TrackedLine[], reliablePages: boolean): { startPage: number | null; endPage: number | null } {
  if (!reliablePages) return { startPage: null, endPage: null };
  const pages = lines.map((l) => l.pageNumber).filter((p): p is number => p !== null);
  if (pages.length === 0) return { startPage: null, endPage: null };
  return { startPage: Math.min(...pages), endPage: Math.max(...pages) };
}

function makeBlock(
  type: ChunkType,
  lines: TrackedLine[],
  topicTitle: string | null,
  topicId: string | null,
  reliablePages: boolean,
  isIndivisible = false
): SemanticBlock {
  const text = normalizeChunkContent(lines.map((l) => l.text).join('\n'));
  const { startPage, endPage } = computePageSpan(lines, reliablePages);
  return {
    type,
    topicTitle,
    topicId,
    lines,
    text,
    tokenCount: estimateTokenCount(text),
    startPage,
    endPage,
    isIndivisible,
  };
}

function isTitleCaseHeading(line: string): boolean {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 9) return false;
  let capitalizedCount = 0;
  for (let idx = 0; idx < words.length; idx++) {
    const bare = words[idx].replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    if (!bare) continue;
    if (/^[A-Z]/.test(bare)) {
      capitalizedCount++;
      continue;
    }
    if (idx > 0 && TITLE_STOPWORDS.has(bare.toLowerCase())) {
      continue;
    }
    return false;
  }
  return capitalizedCount >= 1;
}

function isChunkExerciseHeader(line: string): boolean {
  const trimmed = line.trim();
  if (POEM_START_RE.test(trimmed)) return false;
  if (isExerciseOrActivityHeader(trimmed)) return true;
  if (EXERCISE_LEADIN_RE.test(trimmed)) return true;
  return false;
}

function isStructurallyValidTopicTitle(rawLine: string, titleText: string): boolean {
  const trimmed = rawLine.trim();
  const words = titleText.trim().split(/\s+/).filter(Boolean);
  const isAllCaps = /^[A-Z][A-Z0-9\s:,\-&]{2,60}$/.test(trimmed) && words.length >= 2;
  const isNumberedOrPrefixed = /^(?:\d+[\.\)]\s+|\d+\.\d+(?:\.\d+)?\s+|(?:topic|section)\s*\d*[:.\-]\s*)[A-Z]/i.test(trimmed);
  return isAllCaps || isNumberedOrPrefixed || isTitleCaseHeading(titleText);
}

const COMPASS_LABEL_ONLY_RE = /^(?:north|south|east|west)(?:\s+(?:north|south|east|west))+$/i;

function isMalformedTopicLabel(rawLabel: string): boolean {
  const trimmed = rawLabel.trim();
  if (!trimmed) return true;
  if (/\t|\s{2,}/.test(trimmed) || /[a-z][A-Z]/.test(trimmed)) return true;
  const collapsed = trimmed.replace(/\s+/g, ' ');
  if (DUPLICATE_COLUMN_PHRASE_RE.test(collapsed)) return true;
  const words = collapsed.toLowerCase().split(/\s+/);
  if (words.length >= 2 && words.length % 2 === 0) {
    const half = words.length / 2;
    if (words.slice(0, half).join(' ') === words.slice(half).join(' ')) {
      return true;
    }
  }
  return false;
}

function detectKnownTopicLine(
  line: string,
  topics: ChunkingTopicInput[],
  chapterTitle: string,
  prevLineText = '',
  hasColumnSpacing = false
): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Reject multi-column grid/table/compass labels ("East West", "Things  Square Things Square", "B C D E")
  if (hasColumnSpacing || isMalformedTopicLabel(trimmed) || COMPASS_LABEL_ONLY_RE.test(trimmed)) {
    return null;
  }

  // Reject poem stanza lines, list items following a list prompt, and sentence-terminated numbered steps
  if (POEM_STANZA_MARKER_RE.test(trimmed) || POEM_START_RE.test(trimmed)) {
    return null;
  }
  if (LIST_PROMPT_RE.test(prevLineText)) {
    return null;
  }
  if (NUMBERED_STEP_RE.test(trimmed) && /[.!?]$/.test(trimmed)) {
    return null;
  }

  const normLine = normalizeLabel(trimmed);
  if (normLine.length >= 4 && trimmed.length <= 80 && !/[.!?]$/.test(trimmed)) {
    for (const t of topics) {
      if (isMalformedTopicLabel(t.title)) continue;
      if (normalizeLabel(t.title) === normLine && isStructurallyValidTopicTitle(trimmed, t.title)) {
        return t.title;
      }
    }
  }

  const candidate = isTopicHeading(trimmed, chapterTitle);
  if (!candidate) return null;

  // Accept ALL-CAPS multi-word section headings, explicit numbered/prefixed headings, or genuine Title-Case headings.
  // Reject sentence-case fragments (poem lines, tree names, table rows like "Who needs", "Teak wood tree", "Woollen socks").
  if (isStructurallyValidTopicTitle(trimmed, candidate)) {
    return candidate;
  }

  return null;
}

/**
 * Segments a single chapter's cleaned lines into typed semantic blocks
 * (tables, definitions+examples, numbered processes, exercises, and prose paragraphs)
 * without crossing topic boundaries.
 */
function segmentChapterIntoBlocks(segment: ChapterSegment, reliablePages: boolean): SemanticBlock[] {
  const blocks: SemanticBlock[] = [];
  const lines = segment.lines;
  const chapterTitle = segment.chapterTitle || '';

  let currentTopicTitle: string | null = null;
  let currentTopicId: string | null = null;
  let inExerciseSection = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const prevText = i > 0 ? lines[i - 1].text : '';

    // Skip repeated chapter heading line inside chapter text
    if (isChapterHeading(line.text)) {
      i++;
      continue;
    }

    // 1. Detect topic heading transitions (skip when inside an active poem/exercise unless explicit numbered/ALL-CAPS heading)
    let leadingLines: TrackedLine[] = [];
    const detectedTopic = inExerciseSection
      ? null
      : detectKnownTopicLine(line.text, segment.topics, chapterTitle, prevText, Boolean(line.hasColumnSpacing));
    if (detectedTopic) {
      currentTopicTitle = detectedTopic;
      currentTopicId = matchTopicRecord(detectedTopic, segment.topics)?.id ?? null;
      inExerciseSection = false;
      leadingLines = [line];
      i++;
      if (
        i >= lines.length ||
        detectKnownTopicLine(lines[i].text, segment.topics, chapterTitle, line.text, Boolean(lines[i].hasColumnSpacing))
      ) {
        blocks.push(makeBlock('prose', leadingLines, currentTopicTitle, currentTopicId, reliablePages));
        continue;
      }
    }

    const curr = lines[i];

    // 2. Poem / Song block ("Sing and enjoy", stanzas with "|| 1 ||") kept whole
    if (POEM_START_RE.test(curr.text)) {
      const poemLines: TrackedLine[] = [...leadingLines, curr];
      i++;
      while (i < lines.length) {
        const peek = lines[i];
        if (isChapterHeading(peek.text) || isChunkExerciseHeader(peek.text)) break;
        if (
          detectKnownTopicLine(peek.text, segment.topics, chapterTitle, lines[i - 1].text, Boolean(peek.hasColumnSpacing)) &&
          !POEM_STANZA_MARKER_RE.test(peek.text)
        ) {
          break;
        }
        // Stop poem when regular prose/question sentence starts after stanza end
        if (
          peek.rawBlankBefore &&
          /\?$/.test(peek.text) &&
          !POEM_STANZA_MARKER_RE.test(peek.text)
        ) {
          break;
        }
        poemLines.push(peek);
        i++;
      }
      blocks.push(makeBlock('prose', poemLines, currentTopicTitle, currentTopicId, reliablePages));
      continue;
    }

    // 3. Exercise / Activity section (keep instruction + numbered blanks/questions together)
    if (isChunkExerciseHeader(curr.text) || inExerciseSection) {
      if (isChunkExerciseHeader(curr.text)) {
        inExerciseSection = true;
      }
      const exLines: TrackedLine[] = [...leadingLines, curr];
      i++;
      while (i < lines.length) {
        const peek = lines[i];
        if (isChapterHeading(peek.text) || POEM_START_RE.test(peek.text) || POEM_STANZA_MARKER_RE.test(peek.text)) {
          inExerciseSection = false;
          break;
        }
        // Exit exercise mode on genuine pedagogical/teaching section headings or topic transitions
        if (
          !NUMBERED_STEP_RE.test(peek.text) &&
          !isChunkExerciseHeader(peek.text) &&
          (TEACHING_SECTION_BREAK_RE.test(peek.text) ||
            detectKnownTopicLine(peek.text, segment.topics, chapterTitle, lines[i - 1].text, Boolean(peek.hasColumnSpacing)))
        ) {
          inExerciseSection = false;
          break;
        }
        // Never break out of an exercise block mid-sentence when the previous line ended incomplete
        const prevEndsIncomplete =
          /\b(?:to|of|for|in|at|on|with|from|the|a|an|and|or)\s*$/i.test(lines[i - 1].text.trim()) ||
          !/[.!?:"'”)]$/.test(lines[i - 1].text.trim());
        // Exit exercise mode when a distinct explanatory/definition/narrative passage starts after a break
        const isTeachingBreak =
          !prevEndsIncomplete &&
          !isChunkExerciseHeader(peek.text) &&
          !isExerciseQuestion(peek.text) &&
          !NUMBERED_STEP_RE.test(peek.text) &&
          !/^[•\-*]\s/.test(peek.text) &&
          !/__{2,}/.test(peek.text) &&
          !WORKBOOK_TASK_VERB_RE.test(peek.text) &&
          (isDefinitionLine(peek.text) ||
            (peek.rawBlankBefore &&
              (/^(?:this is called|these are|this process of|due to the heat|by re-cycling)\b/i.test(peek.text) ||
                (/^[A-Z][a-z]+(?:\s+(?:and\s+)?[A-Z][a-z]+){0,2}\s*:\s+[A-Z"“]/.test(peek.text) &&
                  !/\?$/.test(peek.text)) ||
                /^[\u0083\u0192]\s*[A-Z]/.test(peek.text))));
        if (isTeachingBreak) {
          inExerciseSection = false;
          break;
        }
        // Split very large exercise blocks cleanly before a new numbered question or sub-exercise header
        const candidateTokens = estimateTokenCount(exLines.map((l) => l.text).join('\n') + '\n' + peek.text);
        if (
          candidateTokens > 550 &&
          (isExerciseQuestion(peek.text) || isChunkExerciseHeader(peek.text) || NUMBERED_STEP_RE.test(peek.text))
        ) {
          break;
        }
        exLines.push(peek);
        i++;
      }
      blocks.push(makeBlock('exercise', exLines, currentTopicTitle, currentTopicId, reliablePages));
      continue;
    }

    // 4. Tables (pipe-delimited or columnar)
    if (isPipeTableRow(curr.text) || (isColumnarTableRow(curr.text) && i + 1 < lines.length && isColumnarTableRow(lines[i + 1].text))) {
      const tableLines: TrackedLine[] = [...leadingLines];
      // Pull a preceding short table title line out of the previous tiny prose block if applicable
      if (
        tableLines.length === 0 &&
        blocks.length > 0 &&
        blocks[blocks.length - 1].type === 'prose' &&
        blocks[blocks.length - 1].lines.length === 1 &&
        TABLE_HEADER_LABEL_RE.test(blocks[blocks.length - 1].text)
      ) {
        const prev = blocks.pop()!;
        tableLines.push(...prev.lines);
      }

      const isPipe = isPipeTableRow(curr.text);
      while (i < lines.length) {
        const row = lines[i];
        if (isPipe ? isPipeTableRow(row.text) : isColumnarTableRow(row.text)) {
          tableLines.push(row);
          i++;
        } else {
          break;
        }
      }
      blocks.push(makeBlock('table', tableLines, currentTopicTitle, currentTopicId, reliablePages, true));
      continue;
    }

    // 5. Numbered process / sequential steps (2+ contiguous non-blank numbered items, optionally with a lead-in line)
    const startsWithProcessLeadIn =
      (PROCESS_LEADIN_RE.test(curr.text) || LIST_PROMPT_RE.test(curr.text)) &&
      i + 1 < lines.length &&
      NUMBERED_STEP_RE.test(lines[i + 1].text) &&
      !NUMBERED_BLANK_SLOT_RE.test(lines[i + 1].text);
    const startsWithTwoSteps =
      NUMBERED_STEP_RE.test(curr.text) &&
      !NUMBERED_BLANK_SLOT_RE.test(curr.text) &&
      i + 1 < lines.length &&
      NUMBERED_STEP_RE.test(lines[i + 1].text) &&
      !NUMBERED_BLANK_SLOT_RE.test(lines[i + 1].text);

    if (startsWithProcessLeadIn || startsWithTwoSteps) {
      const procLines: TrackedLine[] = [...leadingLines, curr];
      i++;
      while (i < lines.length) {
        const peek = lines[i];
        if (isChapterHeading(peek.text) || isChunkExerciseHeader(peek.text)) {
          break;
        }
        if (NUMBERED_STEP_RE.test(peek.text)) {
          procLines.push(peek);
          i++;
          continue;
        }
        if (detectKnownTopicLine(peek.text, segment.topics, chapterTitle, lines[i - 1].text, Boolean(peek.hasColumnSpacing))) {
          break;
        }
        // Allow 1 continuation line belonging to the current step when not separated by blank line
        if (!peek.rawBlankBefore && !isDefinitionLine(peek.text) && peek.text.length < 180) {
          procLines.push(peek);
          i++;
          continue;
        }
        break;
      }
      blocks.push(makeBlock('process', procLines, currentTopicTitle, currentTopicId, reliablePages, true));
      continue;
    }

    // 6. Definition + immediately adjacent explanation / example
    if (isDefinitionLine(curr.text)) {
      const defLines: TrackedLine[] = [...leadingLines, curr];
      i++;
      while (i < lines.length) {
        const peek = lines[i];
        if (
          isChapterHeading(peek.text) ||
          detectKnownTopicLine(peek.text, segment.topics, chapterTitle, lines[i - 1].text, Boolean(peek.hasColumnSpacing)) ||
          isChunkExerciseHeader(peek.text)
        ) {
          break;
        }
        const isNewSpeakerTurn = /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s*:\s+[A-Z"“]/.test(peek.text);
        const prevEndedMidSentence = !/[.!?:"'”)]$/.test(lines[i - 1].text.trim());
        if (
          isExampleLine(peek.text) ||
          (!peek.rawBlankBefore &&
            !isDefinitionLine(peek.text) &&
            !NUMBERED_STEP_RE.test(peek.text) &&
            !isNewSpeakerTurn &&
            (defLines.length < 5 || prevEndedMidSentence))
        ) {
          defLines.push(peek);
          i++;
          if (isExampleLine(peek.text)) continue;
        } else {
          break;
        }
      }
      blocks.push(makeBlock('definition', defLines, currentTopicTitle, currentTopicId, reliablePages, true));
      continue;
    }

    // 7. Hands-on learning activity instruction (outside formal exercise block)
    if (isHandsOnActivityInstruction(curr.text)) {
      const actLines: TrackedLine[] = [...leadingLines, curr];
      i++;
      while (
        i < lines.length &&
        !lines[i].rawBlankBefore &&
        !detectKnownTopicLine(lines[i].text, segment.topics, chapterTitle, lines[i - 1].text, Boolean(lines[i].hasColumnSpacing))
      ) {
        actLines.push(lines[i]);
        i++;
      }
      blocks.push(makeBlock('exercise', actLines, currentTopicTitle, currentTopicId, reliablePages));
      continue;
    }

    // 8. Standard prose paragraph (keep diagram captions attached to surrounding prose)
    const proseLines: TrackedLine[] = [...leadingLines, curr];
    i++;
    while (i < lines.length) {
      const peek = lines[i];
      if (isChapterHeading(peek.text)) break;
      if (detectKnownTopicLine(peek.text, segment.topics, chapterTitle, lines[i - 1].text, Boolean(peek.hasColumnSpacing))) break;
      if (isChunkExerciseHeader(peek.text)) break;
      if (isPipeTableRow(peek.text)) break;
      if (isDefinitionLine(peek.text)) break;
      if (NUMBERED_STEP_RE.test(peek.text) && i + 1 < lines.length && NUMBERED_STEP_RE.test(lines[i + 1].text)) break;

      const wasCaptionOnly = proseLines.length === 1 && Boolean(isImageCaptionLine(proseLines[0].text));
      if (peek.rawBlankBefore && !wasCaptionOnly) break;

      proseLines.push(peek);
      i++;
    }
    blocks.push(makeBlock('prose', proseLines, currentTopicTitle, currentTopicId, reliablePages));
  }

  return blocks;
}

function splitIntoSentences(text: string): string[] {
  const clean = normalizeChunkContent(text);
  if (!clean) return [];
  const raw = clean.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(\[])|(?:\n+)/).map((s) => s.trim()).filter(Boolean);
  return raw.length > 0 ? raw : [clean];
}

function takeTrailingOverlap(sentences: string[], overlapTargetTokens: number): string[] {
  if (overlapTargetTokens <= 0 || sentences.length === 0) return [];
  const selected: string[] = [];
  let tokens = 0;
  for (let idx = sentences.length - 1; idx >= 0; idx--) {
    const s = sentences[idx];
    const st = estimateTokenCount(s);
    if (selected.length > 0 && tokens + st > overlapTargetTokens) break;
    selected.unshift(s);
    tokens += st;
    if (tokens >= overlapTargetTokens) break;
  }
  // Avoid overlapping the entire previous chunk if it only had 1 sentence
  return selected.length < sentences.length ? selected : [];
}

function splitOversizedTableBlock(block: SemanticBlock, hardMaxTokens: number, reliablePages: boolean): SemanticBlock[] {
  if (block.tokenCount <= hardMaxTokens || block.lines.length <= 3) {
    return [block];
  }
  const hasTitlePrefix = !isPipeTableRow(block.lines[0].text) && !isColumnarTableRow(block.lines[0].text);
  const headerStart = hasTitlePrefix ? 1 : 0;
  const headerLines = block.lines.slice(0, headerStart + 1);
  const dataLines = block.lines.slice(headerStart + 1);

  const chunks: SemanticBlock[] = [];
  let currentRows: TrackedLine[] = [...headerLines];

  for (const row of dataLines) {
    const candidate = [...currentRows, row];
    const candidateTokens = estimateTokenCount(candidate.map((l) => l.text).join('\n'));
    if (currentRows.length > headerLines.length && candidateTokens > hardMaxTokens) {
      chunks.push(makeBlock('table', currentRows, block.topicTitle, block.topicId, reliablePages, true));
      currentRows = [...headerLines, row];
    } else {
      currentRows = candidate;
    }
  }

  if (currentRows.length > headerLines.length || chunks.length === 0) {
    chunks.push(makeBlock('table', currentRows, block.topicTitle, block.topicId, reliablePages, true));
  }
  return chunks;
}

function splitLongProseBlock(
  block: SemanticBlock,
  targetMaxTokens: number,
  overlapTokens: number,
  reliablePages: boolean
): SemanticBlock[] {
  if (block.tokenCount <= targetMaxTokens) return [block];

  const sentences = splitIntoSentences(block.text);
  if (sentences.length <= 1) {
    // Single giant sentence fallback: split by words safely
    const words = block.text.split(/\s+/);
    const out: SemanticBlock[] = [];
    let currentWords: string[] = [];
    for (const w of words) {
      const nextText = [...currentWords, w].join(' ');
      if (currentWords.length > 0 && estimateTokenCount(nextText) > targetMaxTokens) {
        const body = currentWords.join(' ');
        out.push({
          ...block,
          text: body,
          tokenCount: estimateTokenCount(body),
        });
        const overlapWordCount = Math.min(currentWords.length, Math.max(10, Math.floor(overlapTokens * 0.75)));
        currentWords = [...currentWords.slice(-overlapWordCount), w];
      } else {
        currentWords.push(w);
      }
    }
    if (currentWords.length > 0) {
      const body = currentWords.join(' ');
      out.push({ ...block, text: body, tokenCount: estimateTokenCount(body) });
    }
    return out;
  }

  const out: SemanticBlock[] = [];
  let currentSentences: string[] = [];

  for (const sentence of sentences) {
    const candidate = [...currentSentences, sentence].join(' ');
    if (currentSentences.length > 0 && estimateTokenCount(candidate) > targetMaxTokens) {
      const body = currentSentences.join(' ');
      out.push({
        type: block.type,
        topicTitle: block.topicTitle,
        topicId: block.topicId,
        lines: block.lines,
        text: body,
        tokenCount: estimateTokenCount(body),
        startPage: reliablePages ? block.startPage : null,
        endPage: reliablePages ? block.endPage : null,
      });
      const overlap = takeTrailingOverlap(currentSentences, overlapTokens);
      currentSentences = [...overlap, sentence];
    } else {
      currentSentences.push(sentence);
    }
  }

  if (currentSentences.length > 0) {
    const body = currentSentences.join(' ');
    out.push({
      type: block.type,
      topicTitle: block.topicTitle,
      topicId: block.topicId,
      lines: block.lines,
      text: body,
      tokenCount: estimateTokenCount(body),
      startPage: reliablePages ? block.startPage : null,
      endPage: reliablePages ? block.endPage : null,
    });
  }

  return out;
}

function resolveCombinedChunkType(blocks: SemanticBlock[]): ChunkType {
  if (blocks.length === 1) return blocks[0].type;
  const types = new Set(blocks.map((b) => b.type));
  if (types.size === 1) return blocks[0].type;

  const tokensByType = new Map<ChunkType, number>();
  for (const b of blocks) {
    tokensByType.set(b.type, (tokensByType.get(b.type) || 0) + b.tokenCount);
  }
  const proseTokens = tokensByType.get('prose') || 0;

  if (types.has('table') && (!types.has('prose') || proseTokens <= 60)) return 'table';
  if (types.has('process') && (!types.has('prose') || proseTokens <= 60)) return 'process';
  if (types.has('definition') && (!types.has('prose') || proseTokens <= 60)) return 'definition';
  return 'prose';
}

function mergeCrossPageBrokenSentences(blocks: SemanticBlock[], reliablePages: boolean): SemanticBlock[] {
  const merged: SemanticBlock[] = [];
  for (const blk of blocks) {
    if (merged.length === 0) {
      merged.push(blk);
      continue;
    }
    const prev = merged[merged.length - 1];
    const sameTopic = (prev.topicTitle || '') === (blk.topicTitle || '');
    const bothProse = prev.type === 'prose' && blk.type === 'prose';
    const prevEndsIncomplete = !/[.!?:"'”)]$/.test(prev.text.trim());
    const currStartsLower = /^[a-z]/.test(blk.text.trim());

    if (sameTopic && bothProse && prevEndsIncomplete && currStartsLower) {
      const combinedText = normalizeChunkContent(`${prev.text} ${blk.text}`);
      const allLines = [...prev.lines, ...blk.lines];
      const { startPage, endPage } = computePageSpan(allLines, reliablePages);
      merged[merged.length - 1] = {
        ...prev,
        lines: allLines,
        text: combinedText,
        tokenCount: estimateTokenCount(combinedText),
        startPage,
        endPage,
      };
    } else {
      merged.push(blk);
    }
  }
  return merged;
}

function mergeExerciseLeadInsAndNormalize(blocks: SemanticBlock[], reliablePages: boolean): SemanticBlock[] {
  const step0 = mergeCrossPageBrokenSentences(blocks, reliablePages);
  const out: SemanticBlock[] = [];

  for (let idx = 0; idx < step0.length; idx++) {
    const blk = step0[idx];
    // Attach tiny prose activity lead-ins ending in "Do this." directly to the following exercise block
    const isActivityLeadIn =
      blk.type === 'prose' &&
      blk.tokenCount <= 80 &&
      idx + 1 < step0.length &&
      step0[idx + 1].type === 'exercise' &&
      (blk.topicTitle || '') === (step0[idx + 1].topicTitle || '') &&
      /(?:^|\n)(?:[A-Za-z\s]+:\s*)?do this\s*[:.]?\s*$/i.test(blk.text);

    if (isActivityLeadIn) {
      const next = step0[idx + 1];
      const mergedLines = [...blk.lines, ...next.lines];
      const mergedText = normalizeChunkContent(`${blk.text}\n${next.text}`);
      const { startPage, endPage } = computePageSpan(mergedLines, reliablePages);
      step0[idx + 1] = {
        ...next,
        lines: mergedLines,
        text: mergedText,
        tokenCount: estimateTokenCount(mergedText),
        startPage,
        endPage,
      };
      continue;
    }
    out.push(blk);
  }
  return out;
}

function packChapterBlocksIntoChunks(
  segment: ChapterSegment,
  rawBlocks: SemanticBlock[],
  opts: Required<ChunkingOptions>,
  reliablePages: boolean
): Omit<GeneratedTextbookChunk, 'chunkIndex'>[] {
  // 1. Heal mid-sentence page breaks and attach tiny activity lead-ins to their following exercise block
  const healedBlocks = mergeExerciseLeadInsAndNormalize(rawBlocks, reliablePages);

  // 2. Absorb tiny leading chapter-banner stubs (e.g. "_ ROOTS -") into the immediately following block
  const normalizedBlocks: SemanticBlock[] = [];
  for (let idx = 0; idx < healedBlocks.length; idx++) {
    const blk = healedBlocks[idx];
    const isTinyBannerStub =
      blk.topicTitle === null &&
      blk.tokenCount < 20 &&
      idx + 1 < healedBlocks.length &&
      healedBlocks[idx + 1].type !== 'exercise';
    if (isTinyBannerStub) {
      const next = healedBlocks[idx + 1];
      const mergedLines = [...blk.lines, ...next.lines];
      const mergedText = normalizeChunkContent(`${blk.text}\n${next.text}`);
      const { startPage, endPage } = computePageSpan(mergedLines, reliablePages);
      healedBlocks[idx + 1] = {
        ...next,
        lines: mergedLines,
        text: mergedText,
        tokenCount: estimateTokenCount(mergedText),
        startPage,
        endPage,
      };
      continue;
    }
    normalizedBlocks.push(blk);
  }

  // 3. Expand any oversized prose or table blocks before packing
  const expandedBlocks: SemanticBlock[] = [];
  for (const blk of normalizedBlocks) {
    if (blk.type === 'table' && blk.tokenCount > opts.hardMaxTokens) {
      expandedBlocks.push(...splitOversizedTableBlock(blk, opts.hardMaxTokens, reliablePages));
    } else if ((blk.type === 'prose' || blk.type === 'exercise') && blk.tokenCount > opts.targetMaxTokens) {
      expandedBlocks.push(...splitLongProseBlock(blk, opts.targetMaxTokens, opts.overlapTokens, reliablePages));
    } else {
      expandedBlocks.push(blk);
    }
  }

  const packed: Omit<GeneratedTextbookChunk, 'chunkIndex'>[] = [];
  let buffer: SemanticBlock[] = [];
  let bufferTokens = 0;

  const flush = (): { content: string; topicTitle: string | null; chunkType: ChunkType } | null => {
    if (buffer.length === 0) return null;
    const content = normalizeChunkContent(buffer.map((b) => b.text).join('\n\n'));
    if (!content) {
      buffer = [];
      bufferTokens = 0;
      return null;
    }
    const pages = buffer
      .flatMap((b) => [b.startPage, b.endPage])
      .filter((p): p is number => reliablePages && p !== null);
    const topicTitle = buffer[0].topicTitle;
    const chunkType = resolveCombinedChunkType(buffer);

    packed.push({
      textbookId: '', // filled by caller
      chapterId: segment.chapterId,
      topicId: buffer[0].topicId,
      chapterNumber: segment.chapterNumber,
      chapterTitle: segment.chapterTitle,
      topicTitle,
      chunkType,
      startPage: reliablePages && pages.length > 0 ? Math.min(...pages) : null,
      endPage: reliablePages && pages.length > 0 ? Math.max(...pages) : null,
      content,
      contentHash: computeContentHash(content),
      tokenCount: estimateTokenCount(content),
    });
    buffer = [];
    bufferTokens = 0;
    return { content, topicTitle, chunkType };
  };

  for (const block of expandedBlocks) {
    if (!block.text) continue;

    if (buffer.length === 0) {
      buffer.push(block);
      bufferTokens = block.tokenCount;
      continue;
    }

    const prev = buffer[buffer.length - 1];
    const sameTopic = (prev.topicTitle || '') === (block.topicTitle || '');
    const sameExerciseBucket = (prev.type === 'exercise') === (block.type === 'exercise');
    const combinedTokens = bufferTokens + block.tokenCount;

    // Never merge across topic boundaries or mix exercises with conceptual content
    if (!sameTopic || !sameExerciseBucket) {
      flush();
      buffer.push(block);
      bufferTokens = block.tokenCount;
      continue;
    }

    if (combinedTokens <= opts.targetMaxTokens) {
      buffer.push(block);
      bufferTokens = combinedTokens;
    } else {
      const flushed = flush();
      // Carry trailing sentence overlap across flushed prose chunks inside the same chapter & topic
      if (
        flushed &&
        flushed.chunkType === 'prose' &&
        block.type === 'prose' &&
        (flushed.topicTitle || '') === (block.topicTitle || '')
      ) {
        const overlapSentences = takeTrailingOverlap(splitIntoSentences(flushed.content), opts.overlapTokens);
        const overlapText = overlapSentences.join(' ').trim();
        if (overlapText && !block.text.startsWith(overlapText)) {
          const overlapToks = estimateTokenCount(overlapText);
          if (overlapToks + block.tokenCount <= opts.hardMaxTokens) {
            const withOverlap = normalizeChunkContent(`${overlapText}\n\n${block.text}`);
            const seededBlock: SemanticBlock = {
              ...block,
              text: withOverlap,
              tokenCount: estimateTokenCount(withOverlap),
            };
            buffer.push(seededBlock);
            bufferTokens = seededBlock.tokenCount;
            continue;
          }
        }
      }
      buffer.push(block);
      bufferTokens = block.tokenCount;
    }
  }

  flush();
  return packed;
}

/**
 * Validates chunk quality, metadata integrity, boundary isolation, and deterministic indexing.
 */
export function validateTextbookChunks(
  chunks: GeneratedTextbookChunk[],
  input: ChunkingTextbookInput,
  hasReliablePageMarkers: boolean,
  hardMaxTokens = DEFAULT_OPTIONS.hardMaxTokens
): { isValid: boolean; issues: ChunkValidationIssue[] } {
  const issues: ChunkValidationIssue[] = [];
  const seenDedupKeys = new Set<string>();

  const chapterMap = new Map<string, ChunkingChapterInput>();
  const topicMap = new Map<string, { chapterId: string; topic: ChunkingTopicInput }>();
  for (const ch of input.chapters || []) {
    chapterMap.set(ch.id, ch);
    for (const t of ch.topics || []) {
      topicMap.set(t.id, { chapterId: ch.id, topic: t });
    }
  }

  let prevChapterKey: string | null = null;
  const closedChapters = new Set<string>();

  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];

    if (!c.textbookId || c.textbookId !== input.id) {
      issues.push({
        code: 'MISSING_TEXTBOOK_ID',
        chunkIndex: c.chunkIndex,
        message: `Chunk ${c.chunkIndex} has missing or mismatched textbookId.`,
      });
    }

    if (c.chunkIndex !== i) {
      issues.push({
        code: 'NON_DETERMINISTIC_INDEX',
        chunkIndex: c.chunkIndex,
        message: `Expected chunkIndex ${i}, found ${c.chunkIndex}.`,
      });
    }

    if (!c.content || !c.content.trim() || c.tokenCount <= 0) {
      issues.push({
        code: 'EMPTY_CHUNK',
        chunkIndex: c.chunkIndex,
        message: `Chunk ${c.chunkIndex} is empty or has zero tokens.`,
      });
    }

    const dedupKey = buildChunkDeduplicationKey(c);
    if (seenDedupKeys.has(dedupKey)) {
      issues.push({
        code: 'DUPLICATE_CHUNK',
        chunkIndex: c.chunkIndex,
        message: `Chunk ${c.chunkIndex} duplicates earlier chunk in same chapter/topic/type (hash ${c.contentHash.slice(0, 12)}).`,
      });
    } else {
      seenDedupKeys.add(dedupKey);
    }

    if (c.chapterId !== null) {
      const ch = chapterMap.get(c.chapterId);
      if (!ch) {
        issues.push({
          code: 'INVALID_CHAPTER_ASSOCIATION',
          chunkIndex: c.chunkIndex,
          message: `Chunk ${c.chunkIndex} references unknown chapterId "${c.chapterId}".`,
        });
      }
    }

    if (c.topicId !== null) {
      const entry = topicMap.get(c.topicId);
      if (!entry || (c.chapterId !== null && entry.chapterId !== c.chapterId)) {
        issues.push({
          code: 'INVALID_TOPIC_ASSOCIATION',
          chunkIndex: c.chunkIndex,
          message: `Chunk ${c.chunkIndex} has invalid or cross-chapter topicId "${c.topicId}".`,
        });
      }
    }

    if (c.tokenCount > hardMaxTokens) {
      issues.push({
        code: 'EXCEEDS_MAX_TOKENS',
        chunkIndex: c.chunkIndex,
        message: `Chunk ${c.chunkIndex} has ${c.tokenCount} tokens, exceeding hardMaxTokens (${hardMaxTokens}).`,
      });
    }

    if (!hasReliablePageMarkers && (c.startPage !== null || c.endPage !== null)) {
      issues.push({
        code: 'UNRELIABLE_PAGE_METADATA',
        chunkIndex: c.chunkIndex,
        message: `Chunk ${c.chunkIndex} sets page metadata (${c.startPage}–${c.endPage}) despite absent physical page markers.`,
      });
    }
    if (c.startPage !== null && (c.startPage < 1 || (c.endPage !== null && c.endPage < c.startPage))) {
      issues.push({
        code: 'UNRELIABLE_PAGE_METADATA',
        chunkIndex: c.chunkIndex,
        message: `Chunk ${c.chunkIndex} has invalid page range (${c.startPage}–${c.endPage}).`,
      });
    }
    if (input.pageCount && c.endPage !== null && c.endPage > input.pageCount) {
      issues.push({
        code: 'UNRELIABLE_PAGE_METADATA',
        chunkIndex: c.chunkIndex,
        message: `Chunk ${c.chunkIndex} endPage (${c.endPage}) exceeds textbook pageCount (${input.pageCount}).`,
      });
    }

    const chapterKey = `${c.chapterId ?? ''}::${c.chapterNumber ?? ''}::${c.chapterTitle ?? ''}`;
    if (prevChapterKey !== null && chapterKey !== prevChapterKey) {
      closedChapters.add(prevChapterKey);
      if (closedChapters.has(chapterKey)) {
        issues.push({
          code: 'CROSS_CHAPTER_BOUNDARY',
          chunkIndex: c.chunkIndex,
          message: `Chunk ${c.chunkIndex} interleaves previously closed chapter "${chapterKey}".`,
        });
      }
    }
    prevChapterKey = chapterKey;
  }

  return {
    isValid: issues.length === 0,
    issues,
  };
}

export class TextbookChunkingService {
  /**
   * Converts extracted textbook text and metadata into deterministic, semantically coherent chunks
   * ready for PostgreSQL storage and embedding generation. Does NOT call Ollama or write to PostgreSQL.
   */
  public static chunkTextbook(input: ChunkingTextbookInput, options: ChunkingOptions = {}): ChunkingResult {
    const opts: Required<ChunkingOptions> = {
      targetMinTokens: options.targetMinTokens ?? DEFAULT_OPTIONS.targetMinTokens,
      targetMaxTokens: options.targetMaxTokens ?? DEFAULT_OPTIONS.targetMaxTokens,
      hardMaxTokens: options.hardMaxTokens ?? DEFAULT_OPTIONS.hardMaxTokens,
      overlapTokens: options.overlapTokens ?? DEFAULT_OPTIONS.overlapTokens,
    };

    const warnings: string[] = [];
    if (!input.id || !input.id.trim()) {
      return {
        textbookId: input.id || '',
        hasReliablePageMarkers: false,
        totalTokens: 0,
        chunks: [],
        warnings: ['Missing textbookId.'],
        validation: {
          isValid: false,
          issues: [{ code: 'MISSING_TEXTBOOK_ID', message: 'Textbook id is required.' }],
        },
      };
    }

    const rawText = (input.extractedRawText || '').replace(/\u0000/g, '').trim();
    if (!rawText) {
      warnings.push(`Textbook "${input.id}" has no extractedRawText; produced 0 chunks.`);
      return {
        textbookId: input.id,
        hasReliablePageMarkers: false,
        totalTokens: 0,
        chunks: [],
        warnings,
        validation: { isValid: true, issues: [] },
      };
    }

    const hasReliablePageMarkers = PAGE_MARKER_TEST_RE.test(rawText);
    if (!hasReliablePageMarkers) {
      warnings.push('No physical [PAGE n] markers found in extractedRawText; startPage and endPage kept null.');
    }

    const allLines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !PAGE_MARKER_TEST_RE.test(l));
    const repeatedNoise = detectRepeatedHeadersAndFooters(allLines);

    const chapterSegments = hasReliablePageMarkers
      ? segmentChaptersFromMarkedPages(parsePagesFromMarkedText(rawText), input, repeatedNoise)
      : segmentChaptersFromUnmarkedText(rawText, input, repeatedNoise);

    const rawChunks: Omit<GeneratedTextbookChunk, 'chunkIndex'>[] = [];
    const seenDedupKeys = new Set<string>();

    for (const segment of chapterSegments) {
      const blocks = segmentChapterIntoBlocks(segment, hasReliablePageMarkers);
      const packed = packChapterBlocksIntoChunks(segment, blocks, opts, hasReliablePageMarkers);
      for (const chunk of packed) {
        const dedupKey = buildChunkDeduplicationKey(chunk);
        if (seenDedupKeys.has(dedupKey)) {
          warnings.push(
            `Skipped duplicate chunk in textbook "${input.id}" (chapter=${chunk.chapterId ?? 'null'}, topic=${chunk.topicId ?? 'null'}, type=${chunk.chunkType}, hash=${chunk.contentHash.slice(0, 10)}).`
          );
          continue;
        }
        seenDedupKeys.add(dedupKey);
        rawChunks.push({
          ...chunk,
          textbookId: input.id,
        });
      }
    }

    const chunks: GeneratedTextbookChunk[] = rawChunks.map((c, idx) => ({
      ...c,
      chunkIndex: idx,
    }));

    const totalTokens = chunks.reduce((sum, c) => sum + c.tokenCount, 0);
    const validation = validateTextbookChunks(chunks, input, hasReliablePageMarkers, opts.hardMaxTokens);

    return {
      textbookId: input.id,
      hasReliablePageMarkers,
      totalTokens,
      chunks,
      warnings,
      validation,
    };
  }
}
