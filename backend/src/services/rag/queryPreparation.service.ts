/**
 * Query Preparation Service for RAG Textbook Retrieval
 * Sanitizes and prepares curriculum-bounded queries for Vector + FTS hybrid retrieval.
 */

export interface PrepareQueryInput {
  className?: string;
  subject?: string;
  textbookId?: string;
  chapter?: string;
  topic?: string;
  studentQuestion?: string;
  learningContext?: string;
}

export interface PreparedQuery {
  rawQuestion: string;
  sanitizedQuestion: string;
  searchQuery: string;
  normalizedChapter?: string;
  normalizedTopic?: string;
  gradeScope?: string;
  subjectScope?: string;
  textbookId?: string;
  keywords: string[];
}

/**
 * Strips potential prompt-injection / SQL artifacts and extraneous characters
 * while preserving mathematical symbols and normal curriculum phrasing.
 */
export function sanitizeSearchText(text: string): string {
  if (!text) return '';
  const bounded = text.length > 500 ? text.slice(0, 500) : text;
  return bounded
    .replace(/[<>{}[\]\\]/g, ' ') // strip code/markup brackets
    .replace(/['";`]/g, ' ')       // strip quoting that could break SQL/tsquery
    .replace(/\s+/g, ' ')          // normalize multiple spaces
    .trim();
}

/**
 * Normalizes chapter labels: removes prefixes like "Chapter 9:", dot leaders, and extra formatting.
 */
export function normalizeChapterText(chapter: string): string {
  if (!chapter) return '';
  return chapter
    .replace(/^(?:chapter|unit|lesson|module)\s*[ivxlcdm\d]+[:.\-\s]*/i, '')
    .replace(/\.{2,}\s*\d*\s*[-–—]*\s*$/g, '')
    .replace(/[^a-zA-Z0-9\s/+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts key domain terms, filtering out generic conversational fillers
 * while strictly preserving legitimate mathematical and curriculum terms.
 */
export function extractQueryKeywords(query: string): string[] {
  const conversationalStopwords = new Set([
    'can', 'you', 'please', 'help', 'me', 'with', 'explain', 'tell', 'about',
    'what', 'is', 'how', 'to', 'do', 'i', 'want', 'know', 'the', 'a', 'an',
    'in', 'of', 'for', 'on', 'at', 'this', 'that', 'my', 'teacher', 'asked',
  ]);

  const clean = sanitizeSearchText(query).toLowerCase();
  const tokens = clean.split(/\s+/).map((t) => t.trim()).filter((t) => t.length > 1);

  const keywords: string[] = [];
  for (const token of tokens) {
    if (!conversationalStopwords.has(token) && !keywords.includes(token)) {
      keywords.push(token);
    }
  }

  return keywords;
}

export class QueryPreparationService {
  /**
   * Prepares a structured, curriculum-scoped query for hybrid vector and FTS retrieval.
   * Preserves the student's original question while constructing an optimal search string.
   */
  public static prepareQuery(input: PrepareQueryInput): PreparedQuery {
    const rawQuestion = (input.studentQuestion || '').trim();
    const sanitizedQuestion = sanitizeSearchText(rawQuestion);

    const normChapter = input.chapter ? normalizeChapterText(input.chapter) : undefined;
    const normTopic = input.topic ? sanitizeSearchText(input.topic) : undefined;
    const cleanContext = input.learningContext ? sanitizeSearchText(input.learningContext) : undefined;

    // Assemble search query components in hierarchical order
    const queryParts: string[] = [];

    // 1. Core topic / concept is primary
    if (normTopic) {
      queryParts.push(normTopic);
    }

    // 2. Learning context / exercise reference (e.g. "Exercise 9.2")
    if (cleanContext && (!normTopic || !cleanContext.toLowerCase().includes(normTopic.toLowerCase()))) {
      queryParts.push(cleanContext);
    }

    // 3. Extracted student question content or keywords
    if (sanitizedQuestion) {
      const qKeywords = extractQueryKeywords(sanitizedQuestion);
      const usefulKeywords = qKeywords.filter((kw) =>
        !queryParts.some((part) => part.toLowerCase().includes(kw))
      );
      if (usefulKeywords.length > 0) {
        queryParts.push(usefulKeywords.join(' '));
      }
    }

    // 4. Chapter context as discriminator if not already subsumed
    if (normChapter && !queryParts.some((part) => part.toLowerCase().includes(normChapter.toLowerCase()))) {
      queryParts.push(normChapter);
    }

    // Fallback: If nothing was assembled, use sanitized question or raw topic
    let finalSearchQuery = queryParts.join(' ').trim();
    if (!finalSearchQuery) {
      finalSearchQuery = sanitizedQuestion || normTopic || normChapter || 'general curriculum';
    }

    const allKeywords = extractQueryKeywords(finalSearchQuery);

    return {
      rawQuestion,
      sanitizedQuestion,
      searchQuery: finalSearchQuery,
      normalizedChapter: normChapter,
      normalizedTopic: normTopic,
      gradeScope: input.className?.trim(),
      subjectScope: input.subject?.trim(),
      textbookId: input.textbookId?.trim(),
      keywords: allKeywords,
    };
  }
}
