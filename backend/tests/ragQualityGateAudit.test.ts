import { describe, it } from 'node:test';
import assert from 'node:assert';
import { ContextQualityGateService } from '../src/services/rag/contextQualityGate.service';
import { PreparedQuery } from '../src/services/rag/queryPreparation.service';
import { HybridRetrievedChunk } from '../src/services/rag/retrieval.service';

describe('Phase 6C: Context Quality Gate Audit Tests', () => {
  const dummyQuery: PreparedQuery = {
    originalQuery: 'What is the formula for perimeter of a rectangle?',
    sanitizedQuestion: 'What is the formula for perimeter of a rectangle?',
    searchQuery: 'perimeter rectangle formula',
    keywords: ['perimeter', 'rectangle', 'formula'],
    gradeScope: 'Class 4',
    subjectScope: 'Mathematics',
  };

  const createDummyChunk = (content: string, id: string = 'chk-1'): HybridRetrievedChunk => ({
    id,
    textbookId: 'tb-math-4',
    chapterNumber: 1,
    chapterTitle: 'Perimeter and Area',
    topicTitle: 'Perimeter',
    startPage: 10,
    endPage: 11,
    content,
    rrfScore: 0.033,
    vectorRank: 1,
    ftsRank: 1,
  });

  it('passes standard substantive textbook passages (>= 80 chars)', () => {
    const chunk = createDummyChunk(
      'To find the perimeter of a rectangle, add the lengths of all four sides. Perimeter = length + breadth + length + breadth = 2 × (length + breadth).'
    );
    const result = ContextQualityGateService.evaluate({
      chunks: [chunk],
      hasIndexedChunks: true,
      query: dummyQuery,
    });

    assert.strictEqual(result.isSufficient, true);
    assert.strictEqual(result.status, 'SUFFICIENT');
    assert.strictEqual(result.suggestedAction, 'PROCEED');
  });

  it('passes concise mathematical formulas (>= 25 chars) that would otherwise be rejected', () => {
    const formulaChunk = createDummyChunk('Perimeter = 2 × (l + b)'); // 23-25 chars
    const result = ContextQualityGateService.evaluate({
      chunks: [formulaChunk],
      hasIndexedChunks: true,
      query: dummyQuery,
    });

    assert.strictEqual(result.isSufficient, true);
    assert.strictEqual(result.status, 'SUFFICIENT');
  });

  it('passes concise definitions with copula (>= 30 chars)', () => {
    const defQuery: PreparedQuery = {
      originalQuery: 'What is a circle?',
      sanitizedQuestion: 'What is a circle?',
      searchQuery: 'circle definition',
      keywords: ['circle'],
      gradeScope: 'Class 4',
      subjectScope: 'Mathematics',
    };
    const defChunk = createDummyChunk('A circle is a closed plane curve with no corners.'); // 49 chars
    const result = ContextQualityGateService.evaluate({
      chunks: [defChunk],
      hasIndexedChunks: true,
      query: defQuery,
    });

    assert.strictEqual(result.isSufficient, true);
    assert.strictEqual(result.status, 'SUFFICIENT');
  });

  it('passes concise diagram-dependent text when verified visual metadata is present', () => {
    const visualChunk = createDummyChunk('Diameter = 2 × Radius'); // 21 chars
    const result = ContextQualityGateService.evaluate({
      chunks: [visualChunk],
      hasIndexedChunks: true,
      query: {
        originalQuery: 'radius and diameter',
        sanitizedQuestion: 'radius and diameter',
        searchQuery: 'radius diameter',
        keywords: ['radius', 'diameter'],
        gradeScope: 'Class 4',
        subjectScope: 'Mathematics',
      },
      hasVisualMetadata: true,
    });

    assert.strictEqual(result.isSufficient, true);
    assert.strictEqual(result.status, 'SUFFICIENT');
  });

  it('rejects extremely brief OCR noise or uninformative fragments (< 25 chars)', () => {
    const junkChunk = createDummyChunk('Page 42');
    const result = ContextQualityGateService.evaluate({
      chunks: [junkChunk],
      hasIndexedChunks: true,
      query: dummyQuery,
    });

    assert.strictEqual(result.isSufficient, false);
    assert.strictEqual(result.status, 'INSUFFICIENT_CONTENT');
    assert.strictEqual(result.suggestedAction, 'REQUEST_CLARIFICATION');
  });

  it('rejects grade mismatch when query grade does not match textbook metadata', () => {
    const chunk = createDummyChunk('Fractions with the same denominator are like fractions.');
    const result = ContextQualityGateService.evaluate({
      chunks: [chunk],
      hasIndexedChunks: true,
      query: { ...dummyQuery, gradeScope: 'Class 6' },
      textbookMeta: { className: 'Class 4', subject: 'Mathematics' },
    });

    assert.strictEqual(result.isSufficient, false);
    assert.strictEqual(result.status, 'GRADE_MISMATCH');
    assert.strictEqual(result.suggestedAction, 'REJECT');
  });

  it('rejects empty chunks list with NO_CHUNKS', () => {
    const result = ContextQualityGateService.evaluate({
      chunks: [],
      hasIndexedChunks: true,
      query: dummyQuery,
    });

    assert.strictEqual(result.isSufficient, false);
    assert.strictEqual(result.status, 'NO_CHUNKS');
  });

  it('rejects unindexed textbooks with TEXTBOOK_NOT_INDEXED', () => {
    const result = ContextQualityGateService.evaluate({
      chunks: [],
      hasIndexedChunks: false,
      query: dummyQuery,
    });

    assert.strictEqual(result.isSufficient, false);
    assert.strictEqual(result.status, 'TEXTBOOK_NOT_INDEXED');
  });

  it('rejects completely off-topic chunks lacking conceptual keywords', () => {
    const offTopicChunk = createDummyChunk(
      'Plants require abundant sunlight, water, rich soil nutrients, and carbon dioxide from the surrounding air to perform photosynthesis and produce healthy green leaves, flowers, and sweet fruits in every agricultural season.'
    );
    const result = ContextQualityGateService.evaluate({
      chunks: [offTopicChunk],
      hasIndexedChunks: true,
      query: dummyQuery, // query is about perimeter rectangle formula
    });

    assert.strictEqual(result.isSufficient, false);
    assert.strictEqual(result.status, 'OFF_TOPIC');
  });
});
