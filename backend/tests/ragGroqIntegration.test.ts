import test from 'node:test';
import assert from 'node:assert/strict';
import { RagVarkGenerationService, RagVarkGenerationInput } from '../src/services/rag/ragVarkGeneration.service';
import { AiProviderService } from '../src/services/ai/aiProvider.service';
import { ENV } from '../src/config/env';
import { AppError } from '../src/middleware/errorHandler';

const sampleValidGroqOutput = {
  conceptTitle: 'Equivalent Fractions',
  gradeLevel: 'Class 4',
  subject: 'Mathematics',
  conceptExplanation:
    'Equivalent fractions are fractions that represent the same value even though they are written with different numbers. For example, 2/3 and 4/6 are equivalent.',
  pedagogicalSequence: ['Concept Intro', 'Visual Models', 'Auditory Hook', 'Hands-on Activity'],
  modalities: {
    visual: {
      modality: 'visual',
      title: 'Equivalent Fraction Visualizer',
      diagramType: 'sector_model',
      description: 'Circle divided into 3 equal parts with 2 shaded, alongside a circle divided into 6 equal parts with 4 shaded.',
      visualExplanation: 'Both circles have the exact same total shaded area, showing 2/3 = 4/6.',
      elements: [
        { id: 'v1', label: '2/3 circle', description: '2 out of 3 parts shaded', x: 25, y: 50 },
        { id: 'v2', label: '4/6 circle', description: '4 out of 6 parts shaded', x: 75, y: 50 },
      ],
      connections: [{ from: 'v1', to: 'v2', label: 'equivalent to' }],
    },
    auditory: {
      modality: 'auditory',
      title: 'Audio Walkthrough on Fractions',
      narrationScript:
        'Welcome students! Today we are learning about equivalent fractions. When you multiply the top number and the bottom number by the same value, like 2, you get an equivalent fraction: 2 times 2 is 4, and 3 times 2 is 6. So 2/3 equals 4/6!',
      soundCues: ['bell', 'chime'],
      audioSegments: [
        { title: 'The Multiplier Rule', snippet: 'Multiply top and bottom by 2...', listenFor: 'same number' },
      ],
      comprehensionCheck: {
        question: 'What rule keeps fractions equivalent?',
        answer: 'Multiply or divide numerator and denominator by the same number.',
      },
    },
    readWrite: {
      modality: 'read_write',
      title: 'Reading and Vocabulary',
      readingPassage:
        'Equivalent fractions have equal values. The numerator is the top number and the denominator is the bottom number. 2/3 = 4/6.',
      vocabulary: [{ term: 'Numerator', definition: 'The number above the line in a fraction' }],
      fillInTheBlank: {
        sentence: 'Fractions that have the same value are called ____ fractions.',
        answer: 'equivalent',
      },
    },
    kinesthetic: {
      modality: 'kinesthetic',
      title: 'Fraction Paper Strip Folding',
      activityFormat: 'manipulative_task',
      materialsNeeded: ['2 strips of paper', 'Color marker'],
      stepByStepInstructions: [
        'Fold strip 1 into 3 equal thirds. Color 2 thirds.',
        'Fold strip 2 into 6 equal sixths. Color 4 sixths.',
        'Compare the colored sections: they match perfectly!',
      ],
      activeChallenge: 'Verify physically that 2/3 equals 4/6.',
      expectedOutcome: 'Direct visual-tactile confirmation of equivalence.',
    },
  },
  practiceQuestions: [
    {
      prompt: 'What is an equivalent fraction for 2/3?',
      options: ['4/6', '3/5', '1/3', '2/6'],
      correctIndex: 0,
      hint: 'Multiply numerator and denominator by 2.',
      explanation: '(2 × 2)/(3 × 2) = 4/6.',
    },
  ],
  weakerModalityReinforcement: {
    targetedModality: 'Kinesthetic',
    rationale: 'Physical folding makes abstract fraction equivalence tangible.',
    scaffoldedStep: 'Fold paper strips before computing algebraic equations.',
  },
};

type ReplyFn = (prompt: string, callCount: number) => unknown | Response;

async function withMockGroq<T>(reply: ReplyFn, fn: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  const savedKey = ENV.groqApiKey;
  const savedProvider = ENV.aiProvider;
  let callCount = 0;

  globalThis.fetch = (async (_url: any, init: any) => {
    callCount++;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
    const prompt = body?.messages?.[1]?.content || '';
    const result = reply(prompt, callCount);

    if (result instanceof Response) return result;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(result) }, finish_reason: 'stop' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as any;

  ENV.groqApiKey = 'gsk_test_mock';
  ENV.aiProvider = 'groq';
  AiProviderService.clearCache();

  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
    ENV.groqApiKey = savedKey;
    ENV.aiProvider = savedProvider;
    AiProviderService.clearCache();
  }
}

const mockGroundedContext = async () => ({
  query: { rawQuestion: '', sanitizedQuestion: '', searchQuery: 'Equivalent Fractions', keywords: ['equivalent', 'fractions'] },
  textbookId: 'cmwwaq89n0001ovn3goxjvspb',
  chapterTitle: 'Fractions',
  topicTitle: 'Equivalent Fractions',
  qualityGate: {
    isSufficient: true,
    status: 'SUFFICIENT' as const,
    metrics: { chunkCount: 1, totalChars: 300, substantiveWordCount: 45, topScore: 0.033, relevantKeywordMatches: ['equivalent', 'fractions'], gradeMatched: true, subjectMatched: true },
  },
  chunks: [],
  visualMetadata: [],
  formattedContext: 'Fractions that have the same value are called equivalent fractions: 2/3 = 4/6.',
  formattedVisualContext: '',
  sourceReferences: [{ chunkId: 'c86', chapterNumber: 9, chapterTitle: 'Fractions', topicTitle: 'Equivalent Fractions', startPage: 160, endPage: 160, rrfScore: 0.033, vectorRank: 1, ftsRank: 1 }],
  diagnostics: { retrievalTimeMs: 12, totalChars: 300, deduplicatedCount: 1, candidateCounts: { vectorCount: 5, ftsCount: 5 } },
});

test('1. Groq Integration: successfully parses and validates complete 4-modality output', async () => {
  await withMockGroq(
    () => sampleValidGroqOutput,
    async () => {
      const result = await RagVarkGenerationService.generate(
        {
          className: 'Class 4',
          subject: 'Mathematics',
          textbookId: 'cmwwaq89n0001ovn3goxjvspb',
          chapter: 'Fractions',
          topic: 'Equivalent Fractions',
        },
        { assembleContext: mockGroundedContext as any }
      );

      assert.equal(result.success, true);
      assert.equal(result.isSufficient, true);
      assert.ok(result.modalities?.visual);
      assert.ok(result.modalities?.auditory);
      assert.ok(result.modalities?.readWrite);
      assert.ok(result.modalities?.kinesthetic);
      assert.equal(result.practiceQuestions?.length, 1);
    }
  );
});

test('2. Groq Integration: detects and repairs JSON with markdown wrappers', async () => {
  await withMockGroq(
    () => new Response(
      JSON.stringify({
        choices: [{
          message: { content: '```json\n' + JSON.stringify(sampleValidGroqOutput) + '\n```' },
          finish_reason: 'stop',
        }],
      }),
      { status: 200 }
    ),
    async () => {
      const result = await RagVarkGenerationService.generate(
        {
          className: 'Class 4',
          subject: 'Mathematics',
          textbookId: 'cmwwaq89n0001ovn3goxjvspb',
          chapter: 'Fractions',
          topic: 'Equivalent Fractions',
        },
        { assembleContext: mockGroundedContext as any }
      );

      assert.equal(result.success, true);
      assert.equal(result.conceptTitle, 'Equivalent Fractions');
    }
  );
});

test('3. Groq Integration: rejects malformed output missing required fields and raises error', async () => {
  await withMockGroq(
    () => ({ incomplete: 'Missing everything' }),
    async () => {
      await assert.rejects(
        async () => {
          await RagVarkGenerationService.generate(
            {
              className: 'Class 4',
              subject: 'Mathematics',
              textbookId: 'cmwwaq89n0001ovn3goxjvspb',
              chapter: 'Fractions',
              topic: 'Equivalent Fractions',
            },
            { assembleContext: mockGroundedContext as any }
          );
        },
        (err: any) => {
          return err instanceof AppError && (err.statusCode === 502 || /quality checks/i.test(err.message));
        }
      );
    }
  );
});

test('4. Groq Integration: short-circuits when Quality Gate detects insufficient context', async () => {
  let groqCalled = false;
  await withMockGroq(
    () => {
      groqCalled = true;
      return sampleValidGroqOutput;
    },
    async () => {
      const insufficientContext = async () => ({
        query: { rawQuestion: '', sanitizedQuestion: '', searchQuery: 'Unknown topic', keywords: [] },
        textbookId: 'cmwwaq89n0001ovn3goxjvspb',
        qualityGate: {
          isSufficient: false,
          status: 'NO_CHUNKS' as const,
          insufficientContextMessage: 'No textbook material exists for this query.',
          metrics: { chunkCount: 0, totalChars: 0, substantiveWordCount: 0, topScore: 0, relevantKeywordMatches: [], gradeMatched: true, subjectMatched: true },
        },
        chunks: [],
        visualMetadata: [],
        formattedContext: '',
        formattedVisualContext: '',
        sourceReferences: [],
        diagnostics: { retrievalTimeMs: 5, totalChars: 0, deduplicatedCount: 0, candidateCounts: { vectorCount: 0, ftsCount: 0 } },
      });

      const result = await RagVarkGenerationService.generate(
        {
          className: 'Class 4',
          subject: 'Mathematics',
          textbookId: 'cmwwaq89n0001ovn3goxjvspb',
          chapter: 'Nonexistent',
          topic: 'Nonexistent',
        },
        { assembleContext: insufficientContext as any }
      );

      assert.equal(result.success, false);
      assert.equal(result.isSufficient, false);
      assert.equal(result.sufficiencyStatus, 'NO_CHUNKS');
      assert.equal(groqCalled, false, 'Groq must NOT be invoked when Quality Gate fails');
    }
  );
});

test('5. Groq Integration: safely handles Groq API error propagation (401 / 403 / 502)', async () => {
  await withMockGroq(
    () => new Response(JSON.stringify({ error: { message: 'Invalid API key provided' } }), { status: 401 }),
    async () => {
      await assert.rejects(
        async () => {
          await RagVarkGenerationService.generate(
            {
              className: 'Class 4',
              subject: 'Mathematics',
              textbookId: 'cmwwaq89n0001ovn3goxjvspb',
              chapter: 'Fractions',
              topic: 'Equivalent Fractions',
            },
            { assembleContext: mockGroundedContext as any }
          );
        },
        (err: any) => {
          return err instanceof AppError;
        }
      );
    }
  );
});

test('6. Groq Integration: safely propagates provider timeout and rate limit errors', async () => {
  // Test rate limit error propagation via dependency injection
  await assert.rejects(
    async () => {
      await RagVarkGenerationService.generate(
        {
          className: 'Class 4',
          subject: 'Mathematics',
          textbookId: 'cmwwaq89n0001ovn3goxjvspb',
          chapter: 'Fractions',
          topic: 'Equivalent Fractions',
        },
        {
          assembleContext: mockGroundedContext as any,
          generateJson: async () => {
            throw new AppError('Groq API rate limit exceeded.', 429);
          },
        }
      );
    },
    (err: any) => {
      return err instanceof AppError && err.statusCode === 429;
    }
  );

  // Test timeout error propagation via dependency injection
  await assert.rejects(
    async () => {
      await RagVarkGenerationService.generate(
        {
          className: 'Class 4',
          subject: 'Mathematics',
          textbookId: 'cmwwaq89n0001ovn3goxjvspb',
          chapter: 'Fractions',
          topic: 'Equivalent Fractions',
        },
        {
          assembleContext: mockGroundedContext as any,
          generateJson: async () => {
            throw new AppError('Groq API request timed out.', 504);
          },
        }
      );
    },
    (err: any) => {
      return err instanceof AppError && err.statusCode === 504;
    }
  );
});
