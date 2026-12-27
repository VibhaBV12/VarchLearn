import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QueryPreparationService,
  extractQueryKeywords,
  normalizeChapterText,
  sanitizeSearchText,
} from '../src/services/rag/queryPreparation.service';
import {
  ContextQualityGateService,
} from '../src/services/rag/contextQualityGate.service';
import {
  RagContextAssemblyService,
} from '../src/services/rag/ragContextAssembly.service';
import {
  RagVarkPrompts,
} from '../src/services/rag/ragVarkPrompts';
import {
  ragVarkOutputSchema,
} from '../src/services/rag/ragVarkGeneration.service';
import { HybridRetrievedChunk } from '../src/services/rag/retrieval.service';

test('1. QueryPreparation: sanitizes and extracts search keywords without filler words', () => {
  const prepared = QueryPreparationService.prepareQuery({
    className: 'Class 4',
    subject: 'Mathematics',
    chapter: 'Chapter 9: Fractions',
    topic: 'Equivalent Fractions',
    studentQuestion: 'Can you please help me understand how to find 2/3 equivalent fractions?',
  });

  assert.equal(prepared.gradeScope, 'Class 4');
  assert.equal(prepared.subjectScope, 'Mathematics');
  assert.equal(prepared.normalizedChapter, 'Fractions');
  assert.equal(prepared.normalizedTopic, 'Equivalent Fractions');
  assert.ok(prepared.searchQuery.includes('Equivalent Fractions'));
  assert.ok(prepared.searchQuery.includes('2/3'));
  assert.ok(!prepared.keywords.includes('please'));
  assert.ok(!prepared.keywords.includes('help'));
});

test('2. QueryPreparation: preserves original student question verbatim', () => {
  const original = 'Why is radius half of the diameter in a circle?';
  const prepared = QueryPreparationService.prepareQuery({
    topic: 'Circle',
    studentQuestion: original,
  });

  assert.equal(prepared.rawQuestion, original);
  assert.ok(prepared.sanitizedQuestion.includes('radius half of the diameter'));
});

test('3. Chunk Deduplication: eliminates identical chunks while preserving order', () => {
  const mockChunk = (id: string, content: string, rrf: number): HybridRetrievedChunk => ({
    id,
    textbookId: 'tb_1',
    chapterId: 'ch_1',
    topicId: 'top_1',
    chapterNumber: 9,
    chapterTitle: 'Fractions',
    topicTitle: 'Equivalent Fractions',
    chunkType: 'prose',
    startPage: 160,
    endPage: 160,
    chunkIndex: 86,
    content,
    tokenCount: 120,
    rrfScore: rrf,
    vectorRank: 1,
    vectorSimilarity: 0.85,
    ftsRank: 1,
    ftsScore: 0.75,
  });

  const rawChunks = [
    mockChunk('c1', 'Content A', 0.033),
    mockChunk('c2', 'Content B', 0.030),
    mockChunk('c1', 'Content A', 0.025), // duplicate ID and content
    mockChunk('c3', 'Content C', 0.020),
  ];

  const deduped = RagContextAssemblyService.deduplicateChunks(rawChunks);
  assert.equal(deduped.length, 3);
  assert.equal(deduped[0].id, 'c1');
  assert.equal(deduped[1].id, 'c2');
  assert.equal(deduped[2].id, 'c3');
});

test('4. QualityGate: rejects empty chunk results with clear diagnostic status', () => {
  const query = QueryPreparationService.prepareQuery({
    topic: 'Quantum Mechanics',
    studentQuestion: 'Explain quantum entanglement',
  });

  const evaluation = ContextQualityGateService.evaluate({
    chunks: [],
    hasIndexedChunks: true,
    query,
  });

  assert.equal(evaluation.isSufficient, false);
  assert.equal(evaluation.status, 'NO_CHUNKS');
  assert.ok(evaluation.insufficientContextMessage?.includes('does not contain direct information'));
});

test('5. QualityGate: rejects unindexed textbook with fallback notice', () => {
  const query = QueryPreparationService.prepareQuery({ topic: 'Fractions' });

  const evaluation = ContextQualityGateService.evaluate({
    chunks: [],
    hasIndexedChunks: false,
    query,
  });

  assert.equal(evaluation.isSufficient, false);
  assert.equal(evaluation.status, 'TEXTBOOK_NOT_INDEXED');
});

test('6. QualityGate: catches grade mismatch to prevent curriculum leakage', () => {
  const query = QueryPreparationService.prepareQuery({
    className: 'Class 4',
    topic: 'Fractions',
  });

  const mockChunk: HybridRetrievedChunk = {
    id: 'c1',
    textbookId: 'tb_high',
    chapterId: 'ch_1',
    topicId: 'top_1',
    chapterNumber: 1,
    chapterTitle: 'Fractions',
    topicTitle: 'Fractions',
    chunkType: 'prose',
    startPage: 10,
    endPage: 12,
    chunkIndex: 0,
    content: 'Advanced algebraic fraction decomposition and rational functions.',
    tokenCount: 50,
    rrfScore: 0.03,
    vectorRank: 1,
    vectorSimilarity: 0.8,
    ftsRank: 1,
    ftsScore: 0.7,
  };

  const evaluation = ContextQualityGateService.evaluate({
    chunks: [mockChunk],
    hasIndexedChunks: true,
    query,
    textbookMeta: { className: 'Class 10', subject: 'Mathematics' },
  });

  assert.equal(evaluation.isSufficient, false);
  assert.equal(evaluation.status, 'GRADE_MISMATCH');
  assert.ok(evaluation.insufficientContextMessage?.includes('Class 10'));
});

test('7. QualityGate: accepts sufficient grounded context with matching keywords', () => {
  const query = QueryPreparationService.prepareQuery({
    className: 'Class 4',
    topic: 'Equivalent Fractions',
    studentQuestion: 'What are equivalent fractions?',
  });

  const mockChunk: HybridRetrievedChunk = {
    id: 'c1',
    textbookId: 'tb_math',
    chapterId: 'ch_9',
    topicId: 'top_9',
    chapterNumber: 9,
    chapterTitle: 'Fractions',
    topicTitle: 'Equivalent Fractions',
    chunkType: 'prose',
    startPage: 160,
    endPage: 160,
    chunkIndex: 86,
    content:
      'Fractions that have the same value are called equivalent fractions. For example, 2/3 = 4/6 = 6/9. When we multiply both numerator and denominator by the same number, the fraction remains equivalent.',
    tokenCount: 60,
    rrfScore: 0.033,
    vectorRank: 1,
    vectorSimilarity: 0.9,
    ftsRank: 1,
    ftsScore: 0.85,
  };

  const evaluation = ContextQualityGateService.evaluate({
    chunks: [mockChunk],
    hasIndexedChunks: true,
    query,
    textbookMeta: { className: 'Class 4', subject: 'Mathematics' },
  });

  assert.equal(evaluation.isSufficient, true);
  assert.equal(evaluation.status, 'SUFFICIENT');
  assert.ok(evaluation.metrics.relevantKeywordMatches.length >= 1);
});

test('8. VARK Prompt Builder: analyzes modality targets and identifies weaker modalities', () => {
  const analysis = RagVarkPrompts.analyzeModalityTargets({
    visual: 8,
    auditory: 4,
    readWrite: 7,
    kinesthetic: 2,
  });

  assert.equal(analysis.dominant, 'Visual');
  assert.equal(analysis.weaker, 'Kinesthetic');
  assert.ok(analysis.guidance.includes('empowering, highly concrete practice in Kinesthetic'));
});

test('9. VARK Prompt Builder: provides balanced default when VARK profile is absent', () => {
  const analysis = RagVarkPrompts.analyzeModalityTargets(undefined);
  assert.equal(analysis.dominant, 'balanced');
  assert.equal(analysis.weaker, 'balanced');
});

test('10. Runtime Schema Validation: validates compliant four-modality RAG output', () => {
  const sampleValidOutput = {
    conceptTitle: 'Equivalent Fractions',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation:
      'Equivalent fractions represent the same portion of a whole even though they use different numerators and denominators.',
    pedagogicalSequence: ['Intro', 'Visual', 'Hands-on', 'Practice'],
    modalities: {
      visual: {
        modality: 'visual',
        title: 'Fraction Strip Visualizer',
        diagramType: 'sector_model',
        description: 'Circular diagrams showing 1/2, 2/4, and 4/8 with equal shaded areas.',
        visualExplanation: 'The shaded sector is identical in size across all three circles.',
        elements: [{ id: 'v1', label: '1/2 circle', description: 'Half shaded', x: 25, y: 50 }],
        connections: [],
      },
      auditory: {
        modality: 'auditory',
        title: 'Equivalent Fractions Radio Lesson',
        narrationScript:
          'Hello mathematicians! Imagine you and your friend have two identical pizzas. You cut yours into 2 big slices and eat 1. Your friend cuts theirs into 4 smaller slices and eats 2. Did you eat the same amount? Yes! 1 out of 2 is the exact same amount of pizza as 2 out of 4. That is what we call equivalent fractions.',
        soundCues: ['pizza bell', 'chime'],
        audioSegments: [
          { title: 'Pizza Analogy', snippet: 'Imagine two identical pizzas...', listenFor: 'same amount' },
        ],
        comprehensionCheck: {
          question: 'If you eat 2 out of 4 slices, how much pizza did you eat?',
          answer: 'Half the pizza (1/2)',
        },
      },
      readWrite: {
        modality: 'read_write',
        title: 'Vocabulary & Fraction Rules',
        readingPassage:
          'Equivalent fractions are fractions that express the same portion. Rule: If we multiply or divide both the numerator and the denominator by the same non-zero number, the value does not change.',
        vocabulary: [{ term: 'Equivalent', definition: 'Equal in value or amount' }],
        fillInTheBlank: {
          sentence: 'Multiplying both numerator and denominator by 2 gives an ____ fraction.',
          answer: 'equivalent',
        },
      },
      kinesthetic: {
        modality: 'kinesthetic',
        title: 'Paper Strip Fraction Folding',
        activityFormat: 'manipulative_task',
        materialsNeeded: ['3 strips of identical paper', 'Crayon'],
        stepByStepInstructions: [
          'Fold strip 1 in half. Shade 1 part.',
          'Fold strip 2 in half, then half again (4 parts). Shade 2 parts.',
          'Line strip 1 and strip 2 side by side. Notice the shaded lengths are identical!',
        ],
        activeChallenge: 'Prove that 1/2 equals 2/4 using paper strip alignment.',
        expectedOutcome: 'Direct tactile verification that 1/2 and 2/4 occupy equal length.',
      },
    },
    practiceQuestions: [
      {
        prompt: 'Which fraction is equivalent to 1/3?',
        options: ['2/6', '2/5', '3/8', '1/6'],
        correctIndex: 0,
        hint: 'Multiply numerator and denominator by 2.',
        explanation: '(1 × 2)/(3 × 2) = 2/6.',
      },
    ],
    weakerModalityReinforcement: {
      targetedModality: 'Kinesthetic',
      rationale: 'Paper folding provides tactile physical confirmation.',
      scaffoldedStep: 'Use tactile folding before writing numerical equations.',
    },
  };

  const result = ragVarkOutputSchema.safeParse(sampleValidOutput);
  assert.equal(result.success, true);
});

test('11. Runtime Schema Validation: rejects malformed output missing required modalities', () => {
  const invalidOutput = {
    conceptTitle: 'Incomplete Lesson',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation: 'Missing modalities...',
    modalities: {
      visual: {
        modality: 'visual',
        description: 'Only visual provided',
        visualExplanation: 'Explanation',
      },
      // missing auditory, readWrite, kinesthetic
    },
    practiceQuestions: [],
  };

  const result = ragVarkOutputSchema.safeParse(invalidOutput);
  assert.equal(result.success, false);
});
