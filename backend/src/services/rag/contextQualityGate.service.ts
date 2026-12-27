/**
 * Context Quality Gate Service for RAG Generation
 * Evaluates retrieved textbook chunks for sufficiency, curriculum alignment,
 * topic relevance, and factual grounding prior to LLM invocation.
 */

import { HybridRetrievedChunk } from './retrieval.service';
import { PreparedQuery } from './queryPreparation.service';

export type ContextSufficiencyStatus =
  | 'SUFFICIENT'
  | 'INSUFFICIENT_CONTENT'
  | 'NO_CHUNKS'
  | 'OFF_TOPIC'
  | 'GRADE_MISMATCH'
  | 'TEXTBOOK_NOT_INDEXED';

export interface QualityGateInput {
  chunks: HybridRetrievedChunk[];
  hasIndexedChunks: boolean;
  query: PreparedQuery;
  textbookMeta?: {
    className?: string;
    subject?: string;
    originalName?: string;
  };
  minCharacters?: number;
  minSubstantiveTokens?: number;
  hasVisualMetadata?: boolean;
  allowConciseDefinitions?: boolean;
}

export interface QualityGateResult {
  isSufficient: boolean;
  status: ContextSufficiencyStatus;
  reason?: string;
  suggestedAction?: 'PROCEED' | 'REQUEST_CLARIFICATION' | 'FALLBACK_HEURISTIC' | 'REJECT';
  metrics: {
    chunkCount: number;
    totalChars: number;
    substantiveWordCount: number;
    topScore: number;
    relevantKeywordMatches: string[];
    gradeMatched: boolean;
    subjectMatched: boolean;
  };
  insufficientContextMessage?: string;
}

export class ContextQualityGateService {
  /**
   * Evaluates retrieved textbook context against strict grounding, sufficiency,
   * and curriculum boundaries.
   */
  public static evaluate(input: QualityGateInput): QualityGateResult {
    const minChars = input.minCharacters ?? 80;
    const minTokens = input.minSubstantiveTokens ?? 20;
    const { chunks, hasIndexedChunks, query, textbookMeta } = input;

    // 1. Check if textbook has any indexed chunks
    if (!hasIndexedChunks) {
      return {
        isSufficient: false,
        status: 'TEXTBOOK_NOT_INDEXED',
        reason: 'Selected textbook does not have indexed chunks in the database.',
        suggestedAction: 'FALLBACK_HEURISTIC',
        metrics: {
          chunkCount: 0,
          totalChars: 0,
          substantiveWordCount: 0,
          topScore: 0,
          relevantKeywordMatches: [],
          gradeMatched: true,
          subjectMatched: true,
        },
        insufficientContextMessage:
          'Textbook content for this lesson is currently not indexed for semantic retrieval. Please refer to standard curriculum materials or upload an indexed textbook edition.',
      };
    }

    // 2. Check if retrieval returned any chunks
    if (!chunks || chunks.length === 0) {
      return {
        isSufficient: false,
        status: 'NO_CHUNKS',
        reason: 'No matching chunks were found for the requested query.',
        suggestedAction: 'REQUEST_CLARIFICATION',
        metrics: {
          chunkCount: 0,
          totalChars: 0,
          substantiveWordCount: 0,
          topScore: 0,
          relevantKeywordMatches: [],
          gradeMatched: true,
          subjectMatched: true,
        },
        insufficientContextMessage: `The available textbook material does not contain direct information matching "${query.sanitizedQuestion || query.searchQuery}". Please specify a related chapter or topic from the syllabus.`,
      };
    }

    // 3. Grade & Subject verification (if textbook metadata is provided)
    let gradeMatched = true;
    let subjectMatched = true;
    if (textbookMeta && query.gradeScope) {
      const gNumQuery = query.gradeScope.match(/\d+/)?.[0];
      const gNumMeta = (textbookMeta.className || textbookMeta.originalName || '').match(/\d+/)?.[0];
      if (gNumQuery && gNumMeta && gNumQuery !== gNumMeta) {
        gradeMatched = false;
        return {
          isSufficient: false,
          status: 'GRADE_MISMATCH',
          reason: `Target grade (${query.gradeScope}) does not match textbook grade (${textbookMeta.className || 'Unknown'}).`,
          suggestedAction: 'REJECT',
          metrics: {
            chunkCount: chunks.length,
            totalChars: chunks.reduce((s, c) => s + c.content.length, 0),
            substantiveWordCount: 0,
            topScore: chunks[0]?.rrfScore || 0,
            relevantKeywordMatches: [],
            gradeMatched: false,
            subjectMatched: true,
          },
          insufficientContextMessage: `The selected textbook is intended for Class ${gNumMeta}, which differs from the student's registered grade (${query.gradeScope}). Cross-grade retrieval is restricted to ensure age-appropriate pedagogy.`,
        };
      }
    }

    if (textbookMeta && query.subjectScope && textbookMeta.subject) {
      const qSubj = query.subjectScope.toLowerCase();
      const metaSubj = textbookMeta.subject.toLowerCase();
      if (!metaSubj.includes(qSubj) && !qSubj.includes(metaSubj)) {
        subjectMatched = false;
      }
    }

    // 4. Content length and substantive vocabulary check
    const combinedContent = chunks.map((c) => c.content).join('\n\n');
    const totalChars = combinedContent.trim().length;
    // Mathematical formula detection (e.g. "Perimeter = 2 × (l + b)" or "3/8 = 6/16")
    const hasFormula = /[\w\d\(\)]+\s*=\s*[\w\d\s\+\-\*\/×÷\(\)]+/.test(combinedContent);
    // Definitional copula detection (e.g. "is called", "is defined as", "means")
    const hasDefinitionCopula = /\b(?:is called|means|is defined as|is a closed|is the|are called|refers to)\b/i.test(combinedContent);
    // Diagram-dependent concise text when visual metadata is verified
    const hasVisual = !!input.hasVisualMetadata;

    const words = combinedContent
      .toLowerCase()
      .replace(/[^a-z0-9\s/+-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 || /^\d+$/.test(w) || (hasFormula && w.length >= 1));
    const substantiveWordCount = words.length;

    let effectiveMinChars = minChars;
    let effectiveMinTokens = minTokens;

    if (input.allowConciseDefinitions !== false) {
      if (hasFormula || hasVisual) {
        effectiveMinChars = Math.min(minChars, 20);
        effectiveMinTokens = Math.min(minTokens, 2);
      } else if (hasDefinitionCopula) {
        effectiveMinChars = Math.min(minChars, 30);
        effectiveMinTokens = Math.min(minTokens, 4);
      }
    }

    if (totalChars < effectiveMinChars || substantiveWordCount < effectiveMinTokens) {
      return {
        isSufficient: false,
        status: 'INSUFFICIENT_CONTENT',
        reason: `Retrieved context length (${totalChars} chars, ${substantiveWordCount} substantive words) is below the grounding threshold (${effectiveMinChars} chars, ${effectiveMinTokens} words).`,
        suggestedAction: 'REQUEST_CLARIFICATION',
        metrics: {
          chunkCount: chunks.length,
          totalChars,
          substantiveWordCount,
          topScore: chunks[0]?.rrfScore || 0,
          relevantKeywordMatches: [],
          gradeMatched,
          subjectMatched,
        },
        insufficientContextMessage:
          'The available textbook passage for this topic is too brief to provide a fully grounded explanation without speculating. Please consult the complete textbook chapter or a teacher.',
      };
    }

    // 5. Keyword & topic relevance verification
    const matchedKeywords: string[] = [];
    const lowerContent = combinedContent.toLowerCase();

    for (const kw of query.keywords) {
      if (kw.length >= 3 && lowerContent.includes(kw.toLowerCase())) {
        matchedKeywords.push(kw);
      }
    }

    // If query had multiple specific keywords, check that at least one key concept was matched
    if (query.keywords.length >= 2 && matchedKeywords.length === 0) {
      return {
        isSufficient: false,
        status: 'OFF_TOPIC',
        reason: 'Retrieved chunks do not contain the key conceptual terms from the query.',
        suggestedAction: 'REQUEST_CLARIFICATION',
        metrics: {
          chunkCount: chunks.length,
          totalChars,
          substantiveWordCount,
          topScore: chunks[0]?.rrfScore || 0,
          relevantKeywordMatches: [],
          gradeMatched,
          subjectMatched,
        },
        insufficientContextMessage: `The textbook retrieved nearby material, but did not directly cover "${query.keywords.slice(0, 3).join(', ')}". Please refine your question or select the exact chapter topic.`,
      };
    }

    // Context satisfies all quality gates
    return {
      isSufficient: true,
      status: 'SUFFICIENT',
      suggestedAction: 'PROCEED',
      metrics: {
        chunkCount: chunks.length,
        totalChars,
        substantiveWordCount,
        topScore: chunks[0]?.rrfScore || 0,
        relevantKeywordMatches: matchedKeywords,
        gradeMatched,
        subjectMatched,
      },
    };
  }
}
