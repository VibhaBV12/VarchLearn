/**
 * RAG Context Assembly Service
 * Coordinates query preparation, hybrid retrieval, quality gate evaluation,
 * and visual metadata selection into a clean, bounded prompt context.
 */

import { prisma } from '../../config/prisma';
import { QueryPreparationService, PrepareQueryInput, PreparedQuery } from './queryPreparation.service';
import { ContextQualityGateService, QualityGateResult } from './contextQualityGate.service';
import {
  retrieveHybridChunks,
  HybridRetrievalInput,
  HybridRetrievedChunk,
} from './retrieval.service';
import { VisualMetadataService } from '../visualMetadataService';
import { VisualMetadataRecord } from '../../data/visualMetadata';

export interface AssembleContextInput extends PrepareQueryInput {
  topK?: number;
  maxChars?: number;
  candidatePool?: number;
  chapterId?: string;
}

export interface AssembledContextResult {
  query: PreparedQuery;
  textbookId: string;
  chapterTitle?: string;
  topicTitle?: string;
  qualityGate: QualityGateResult;
  chunks: HybridRetrievedChunk[];
  visualMetadata: VisualMetadataRecord[];
  formattedContext: string;
  formattedVisualContext: string;
  sourceReferences: {
    chunkId: string;
    chapterNumber: number | null;
    chapterTitle: string | null;
    topicTitle: string | null;
    startPage: number | null;
    endPage: number | null;
    rrfScore: number;
    vectorRank: number | null;
    ftsRank: number | null;
  }[];
  diagnostics: {
    retrievalTimeMs: number;
    totalChars: number;
    deduplicatedCount: number;
    candidateCounts: {
      vectorCount: number;
      ftsCount: number;
    };
  };
}

export interface ContextAssemblyDependencies {
  retrieveChunks?: typeof retrieveHybridChunks;
  findTextbook?: (id: string) => Promise<{ id: string; className: string; subject: string; originalName: string } | null>;
}

export class RagContextAssemblyService {
  /**
   * Deduplicates retrieved chunks by chunkId and contentHash.
   */
  public static deduplicateChunks(chunks: HybridRetrievedChunk[]): HybridRetrievedChunk[] {
    const seen = new Set<string>();
    const deduplicated: HybridRetrievedChunk[] = [];

    for (const chunk of chunks) {
      const key = `${chunk.id}::${chunk.content.slice(0, 80)}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(chunk);
      }
    }

    return deduplicated;
  }

  /**
   * Selects relevant visual metadata from VisualMetadataService for the pages
   * covered by the retrieved chunks.
   */
  public static selectVisualMetadata(
    textbookId: string,
    chunks: HybridRetrievedChunk[]
  ): VisualMetadataRecord[] {
    const pages = new Set<number>();
    for (const c of chunks) {
      if (c.startPage !== null) pages.add(c.startPage);
      if (c.endPage !== null) pages.add(c.endPage);
    }

    const visuals: VisualMetadataRecord[] = [];
    const seenIds = new Set<string>();

    for (const page of pages) {
      const records = VisualMetadataService.getByPage(textbookId, page);
      for (const rec of records) {
        if (!seenIds.has(rec.id)) {
          seenIds.add(rec.id);
          visuals.push(rec);
        }
      }
    }

    return visuals;
  }

  /**
   * Formats retrieved chunks into bounded, numbered textbook excerpt sections.
   */
  public static formatTextbookExcerpts(
    chunks: HybridRetrievedChunk[],
    maxChars: number = 6000
  ): string {
    if (chunks.length === 0) return '';

    const sections: string[] = [];
    let currentLen = 0;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const pageInfo =
        chunk.startPage !== null
          ? chunk.endPage !== null && chunk.endPage !== chunk.startPage
            ? `p.${chunk.startPage}-${chunk.endPage}`
            : `p.${chunk.startPage}`
          : 'p.N/A';

      const chTitle = chunk.chapterTitle || 'Chapter';
      const topTitle = chunk.topicTitle ? ` | Topic: ${chunk.topicTitle}` : '';
      const header = `[Excerpt ${i + 1} | ${pageInfo} | ${chTitle}${topTitle} | ID: ${chunk.id}]`;
      const body = chunk.content.trim();
      const entry = `${header}\n${body}`;

      if (currentLen + entry.length + 2 <= maxChars) {
        sections.push(entry);
        currentLen += entry.length + 2;
      } else if (sections.length === 0) {
        sections.push(entry.slice(0, maxChars));
        break;
      } else {
        break;
      }
    }

    return sections.join('\n\n');
  }

  /**
   * Formats visual metadata records into structured context for pedagogical diagram guidance.
   */
  public static formatVisualGuidance(visuals: VisualMetadataRecord[]): string {
    if (visuals.length === 0) return '';

    const parts = visuals.map((v, idx) => {
      let block = `[Verified Visual ${idx + 1}: ${v.title} | Page ${v.pageNumber} | Type: ${v.visualType}]\n`;
      block += `Description: ${v.structuredVisualDescription}\n`;
      if (v.spatialRelationships && Object.keys(v.spatialRelationships).length > 0) {
        block += `Spatial Structure: ${JSON.stringify(v.spatialRelationships)}\n`;
      }
      if (v.numericalLabels && Object.keys(v.numericalLabels).length > 0) {
        block += `Verified Values: ${JSON.stringify(v.numericalLabels)}\n`;
      }
      block += `Verification Status: ${v.sourceVerificationStatus} | Activity Ref: ${v.activityRef}\n`;
      return block.trim();
    });

    return parts.join('\n\n');
  }

  /**
   * End-to-end assembly: Query Preparation -> Hybrid Retrieval -> Deduplication ->
   * Quality Gate -> Visual Metadata -> Formatted Context.
   */
  public static async assemble(
    input: AssembleContextInput,
    deps: ContextAssemblyDependencies = {}
  ): Promise<AssembledContextResult> {
    const t0 = Date.now();
    const query = QueryPreparationService.prepareQuery(input);
    const textbookId = input.textbookId || '';

    // Fetch textbook metadata if available
    const findTextbook =
      deps.findTextbook ??
      (async (id: string) => {
        if (!id) return null;
        return prisma.textbook.findUnique({
          where: { id },
          select: { id: true, className: true, subject: true, originalName: true },
        });
      });

    const textbookMeta = textbookId ? await findTextbook(textbookId) : null;

    // Execute hybrid retrieval
    const retrieve = deps.retrieveChunks ?? retrieveHybridChunks;
    const retrievalParams: HybridRetrievalInput = {
      query: query.searchQuery,
      textbookId,
      chapterId: input.chapterId,
      topK: input.topK ?? 5,
      candidatePool: input.candidatePool ?? 20,
    };

    const retrievalResult = await retrieve(retrievalParams);
    const rawChunks = retrievalResult.chunks || [];
    const deduplicated = RagContextAssemblyService.deduplicateChunks(rawChunks);

    // Select visual metadata for the retrieved chunks
    const visualMetadata = RagContextAssemblyService.selectVisualMetadata(textbookId, deduplicated);

    // Evaluate Quality Gate with visual awareness
    const qualityGate = ContextQualityGateService.evaluate({
      chunks: deduplicated,
      hasIndexedChunks: retrievalResult.hasIndexedChunks,
      query,
      textbookMeta: textbookMeta || undefined,
      hasVisualMetadata: visualMetadata.length > 0,
    });

    // Format contexts
    const maxChars = input.maxChars ?? 6000;
    const formattedContext = RagContextAssemblyService.formatTextbookExcerpts(deduplicated, maxChars);
    const formattedVisualContext = RagContextAssemblyService.formatVisualGuidance(visualMetadata);

    const sourceReferences = deduplicated.map((c) => ({
      chunkId: c.id,
      chapterNumber: c.chapterNumber,
      chapterTitle: c.chapterTitle,
      topicTitle: c.topicTitle,
      startPage: c.startPage,
      endPage: c.endPage,
      rrfScore: c.rrfScore,
      vectorRank: c.vectorRank,
      ftsRank: c.ftsRank,
    }));

    const retrievalTimeMs = Date.now() - t0;

    return {
      query,
      textbookId,
      chapterTitle: input.chapter,
      topicTitle: input.topic,
      qualityGate,
      chunks: deduplicated,
      visualMetadata,
      formattedContext,
      formattedVisualContext,
      sourceReferences,
      diagnostics: {
        retrievalTimeMs,
        totalChars: formattedContext.length,
        deduplicatedCount: deduplicated.length,
        candidateCounts: retrievalResult.candidates,
      },
    };
  }
}
