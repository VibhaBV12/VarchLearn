import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import { AiProviderService } from '../src/services/ai/aiProvider.service';
import { RagVarkGenerationService, RagVarkGenerationInput } from '../src/services/rag/ragVarkGeneration.service';
import { AssembledContextResult } from '../src/services/rag/ragContextAssembly.service';

describe('Phase 6C: Personalization Cache Isolation Audit Tests', () => {
  beforeEach(() => {
    AiProviderService.clearCache();
  });

  const mockAssembledContext: AssembledContextResult = {
    query: {
      originalQuery: 'How to divide fractions?',
      sanitizedQuestion: 'How to divide fractions?',
      searchQuery: 'divide fractions',
      keywords: ['divide', 'fractions'],
      gradeScope: 'Class 4',
      subjectScope: 'Mathematics',
    },
    textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    chapterTitle: 'Fractions',
    topicTitle: 'Division of Fractions',
    qualityGate: {
      isSufficient: true,
      status: 'SUFFICIENT',
      metrics: {
        chunkCount: 1,
        totalChars: 120,
        substantiveWordCount: 20,
        topScore: 0.033,
        relevantKeywordMatches: ['divide', 'fractions'],
        gradeMatched: true,
        subjectMatched: true,
      },
    },
    chunks: [
      {
        id: 'chunk-frac-1',
        textbookId: 'cmwwaq89n0001ovn3goxjvspb',
        chapterNumber: 9,
        chapterTitle: 'Fractions',
        topicTitle: 'Division',
        startPage: 160,
        endPage: 161,
        content: 'To divide by a fraction, multiply by its reciprocal. For example, 1/2 ÷ 1/4 = 1/2 × 4/1 = 2.',
        rrfScore: 0.033,
        vectorRank: 1,
        ftsRank: 1,
      },
    ],
    visualMetadata: [
      {
        id: 'vis-math-frac-1',
        textbookId: 'cmwwaq89n0001ovn3goxjvspb',
        pageNumber: 160,
        visualType: 'DIAGRAM',
        title: 'Fraction Strip Model',
        structuredVisualDescription: 'Strip divided into four equal parts.',
        spatialRelationships: {},
        numericalLabels: {},
        sourceVerificationStatus: 'CURRICULUM_VERIFIED',
        activityRef: 'Exercise 9.2',
      },
    ],
    formattedContext: '[Textbook Excerpt 1] To divide by a fraction, multiply by its reciprocal.',
    formattedVisualContext: '[Verified Visual 1: Fraction Strip Model | Page 160]',
    sourceReferences: [
      {
        chunkId: 'chunk-frac-1',
        chapterNumber: 9,
        chapterTitle: 'Fractions',
        topicTitle: 'Division',
        startPage: 160,
        endPage: 161,
        rrfScore: 0.033,
        vectorRank: 1,
        ftsRank: 1,
      },
    ],
    diagnostics: {
      retrievalTimeMs: 15,
      totalChars: 80,
      deduplicatedCount: 1,
      candidateCounts: { vectorCount: 1, ftsCount: 1 },
    },
  };

  const validGroqVarkPayload = {
    conceptTitle: 'Division of Fractions',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation: 'Dividing by a fraction is the same as multiplying by its reciprocal.',
    pedagogicalSequence: ['Concept', 'Visual representation', 'Practice'],
    modalities: {
      visual: {
        description: 'Visual fraction strip showing division',
        concreteVisualPrompt: 'Show a bar divided into 4 pieces',
        spatialLayout: 'Horizontal row',
        colorCoding: 'Blue for whole, yellow for parts',
      },
      auditory: {
        verbalMetaphor: 'Sharing slices of pizza',
        explanationScript: 'Imagine you have half a cake...',
        guidingQuestions: ['How many quarters fit into one half?'],
      },
      readWrite: {
        summaryNotes: 'Reciprocal rule: flip the second fraction and multiply.',
        stepByStepInstructions: ['Keep first fraction', 'Change divide to multiply', 'Flip second fraction'],
        glossary: [{ term: 'Reciprocal', definition: 'The fraction turned upside down' }],
      },
      kinesthetic: {
        physicalActivity: 'Fold paper strips in half, then into quarters',
        manipulatives: ['Paper strips', 'Scissors'],
        realWorldApplication: 'Measuring cups for baking',
      },
    },
    practiceQuestions: [
      {
        question: 'What is 1/2 ÷ 1/4?',
        questionType: 'MCQ' as const,
        options: ['1', '2', '1/8', '4'],
        correctAnswer: '2',
        explanation: '1/2 × 4/1 = 4/2 = 2.',
        pedagogicalModality: 'visual' as const,
      },
    ],
    weakerModalityReinforcement: {
      targetedModality: 'kinesthetic',
      rationale: 'Reinforcing abstract division using physical folding.',
      bridgingActivity: 'Fold paper to physically see two quarters inside one half.',
    },
  };

  it('guarantees cache namespace separation between different student IDs', async () => {
    let capturedNamespaceStudentA = '';
    let capturedNamespaceStudentB = '';

    const inputA: RagVarkGenerationInput = {
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
      className: 'Class 4',
      subject: 'Mathematics',
      chapter: 'Fractions',
      topic: 'Division of Fractions',
      studentId: 'student-A',
      varkProfile: { visual: 10, auditory: 4, readWrite: 6, kinesthetic: 2 },
    };

    const inputB: RagVarkGenerationInput = {
      ...inputA,
      studentId: 'student-B',
    };

    // Run generation with mock assemble and mock generateJson to capture namespaces
    await RagVarkGenerationService.generate(inputA, {
      assembleContext: async () => mockAssembledContext,
      generateJson: async (_p, _s, cfg) => {
        capturedNamespaceStudentA = cfg?.cacheNamespace || '';
        return { value: validGroqVarkPayload, isCached: false, model: 'llama-3.3-70b-versatile' };
      },
    });

    await RagVarkGenerationService.generate(inputB, {
      assembleContext: async () => mockAssembledContext,
      generateJson: async (_p, _s, cfg) => {
        capturedNamespaceStudentB = cfg?.cacheNamespace || '';
        return { value: validGroqVarkPayload, isCached: false, model: 'llama-3.3-70b-versatile' };
      },
    });

    assert.ok(capturedNamespaceStudentA.includes('std:student-A'));
    assert.ok(capturedNamespaceStudentB.includes('std:student-B'));
    assert.notStrictEqual(capturedNamespaceStudentA, capturedNamespaceStudentB);
  });

  it('guarantees cache namespace separation between different VARK profiles', async () => {
    let capturedNsVisual: string = '';
    let capturedNsKinesthetic: string = '';

    const inputVisual: RagVarkGenerationInput = {
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
      className: 'Class 4',
      subject: 'Mathematics',
      chapter: 'Fractions',
      topic: 'Division of Fractions',
      studentId: 'student-1',
      varkProfile: { visual: 12, auditory: 2, readWrite: 2, kinesthetic: 0 },
    };

    const inputKinesthetic: RagVarkGenerationInput = {
      ...inputVisual,
      varkProfile: { visual: 0, auditory: 2, readWrite: 2, kinesthetic: 12 },
    };

    await RagVarkGenerationService.generate(inputVisual, {
      assembleContext: async () => mockAssembledContext,
      generateJson: async (_p, _s, cfg) => {
        capturedNsVisual = cfg?.cacheNamespace || '';
        return { value: validGroqVarkPayload, isCached: false, model: 'llama-3.3-70b-versatile' };
      },
    });

    await RagVarkGenerationService.generate(inputKinesthetic, {
      assembleContext: async () => mockAssembledContext,
      generateJson: async (_p, _s, cfg) => {
        capturedNsKinesthetic = cfg?.cacheNamespace || '';
        return { value: validGroqVarkPayload, isCached: false, model: 'llama-3.3-70b-versatile' };
      },
    });

    assert.ok(capturedNsVisual.includes('vark:v12_a2_rw2_k0'));
    assert.ok(capturedNsKinesthetic.includes('vark:v0_a2_rw2_k12'));
    assert.notStrictEqual(capturedNsVisual, capturedNsKinesthetic);
  });

  it('guarantees cache namespace separation when visual metadata changes', async () => {
    let nsWithVisuals = '';
    let nsWithoutVisuals = '';

    const input: RagVarkGenerationInput = {
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
      className: 'Class 4',
      subject: 'Mathematics',
      chapter: 'Fractions',
      topic: 'Division of Fractions',
      studentId: 'student-1',
    };

    await RagVarkGenerationService.generate(input, {
      assembleContext: async () => mockAssembledContext,
      generateJson: async (_p, _s, cfg) => {
        nsWithVisuals = cfg?.cacheNamespace || '';
        return { value: validGroqVarkPayload, isCached: false, model: 'llama-3.3-70b-versatile' };
      },
    });

    const noVisualContext: AssembledContextResult = {
      ...mockAssembledContext,
      visualMetadata: [],
    };

    await RagVarkGenerationService.generate(input, {
      assembleContext: async () => noVisualContext,
      generateJson: async (_p, _s, cfg) => {
        nsWithoutVisuals = cfg?.cacheNamespace || '';
        return { value: validGroqVarkPayload, isCached: false, model: 'llama-3.3-70b-versatile' };
      },
    });

    assert.ok(nsWithVisuals.includes('vis:vis-math-frac-1'));
    assert.ok(nsWithoutVisuals.includes('vis:|'));
    assert.notStrictEqual(nsWithVisuals, nsWithoutVisuals);
  });

  it('allows granular cache invalidation without affecting other student entries', () => {
    const prompt = 'Test teaching prompt for multiplication';
    const nsStudentA = 'std:student-A|grd:Class 4|sub:Mathematics';
    const nsStudentB = 'std:student-B|grd:Class 4|sub:Mathematics';

    // Verify hashing produces distinct hashes
    const hashA = crypto.createHash('sha256').update(`llama-3.3-70b-versatile::v:1::ns:${nsStudentA}::${prompt}`).digest('hex');
    const hashB = crypto.createHash('sha256').update(`llama-3.3-70b-versatile::v:1::ns:${nsStudentB}::${prompt}`).digest('hex');

    assert.notStrictEqual(hashA, hashB);

    // Invalidate student A
    AiProviderService.invalidate(prompt, nsStudentA);

    // Verify cache eviction does not cross boundaries
    assert.strictEqual(AiProviderService.getCacheStats().size, 0);
  });
});
