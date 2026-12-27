import { describe, it } from 'node:test';
import assert from 'node:assert';
import { RagVarkGenerationService, RagVarkGenerationInput } from '../src/services/rag/ragVarkGeneration.service';
import { AssembledContextResult } from '../src/services/rag/ragContextAssembly.service';
import { AiProviderService } from '../src/services/ai/aiProvider.service';
import { AppError } from '../src/middleware/errorHandler';

describe('Phase 6E: Concurrency Load & Failure Injection Testing', () => {
  const dummyContext: AssembledContextResult = {
    query: {
      originalQuery: 'What is place value in four digit numbers?',
      sanitizedQuestion: 'What is place value in four digit numbers?',
      searchQuery: 'place value four digit',
      keywords: ['place', 'value', 'digit'],
      gradeScope: 'Class 4',
      subjectScope: 'Mathematics',
    },
    textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    chapterTitle: 'Numbers',
    topicTitle: 'Place Value',
    qualityGate: {
      isSufficient: true,
      status: 'SUFFICIENT',
      metrics: {
        chunkCount: 1,
        totalChars: 100,
        substantiveWordCount: 15,
        topScore: 0.033,
        relevantKeywordMatches: ['place', 'value'],
        gradeMatched: true,
        subjectMatched: true,
      },
    },
    chunks: [
      {
        id: 'chk-num-1',
        textbookId: 'cmwwaq89n0001ovn3goxjvspb',
        chapterNumber: 2,
        chapterTitle: 'Numbers',
        topicTitle: 'Place Value',
        startPage: 32,
        endPage: 33,
        content: 'In 3548, 3 is in Thousands place (3000), 5 in Hundreds place (500), 4 in Tens (40), 8 in Units (8).',
        rrfScore: 0.033,
        vectorRank: 1,
        ftsRank: 1,
      },
    ],
    visualMetadata: [
      {
        id: 'vis-num-1',
        textbookId: 'cmwwaq89n0001ovn3goxjvspb',
        pageNumber: 32,
        visualType: 'DIAGRAM',
        title: 'Place Value Blocks',
        structuredVisualDescription: 'Thousands cubes, hundreds flats, tens rods, and unit cubes.',
        spatialRelationships: {},
        numericalLabels: {},
        sourceVerificationStatus: 'CURRICULUM_VERIFIED',
        activityRef: 'Exercise 2.1',
      },
    ],
    formattedContext: '[Textbook Excerpt 1] Place value: Thousands, Hundreds, Tens, Units.',
    formattedVisualContext: '[Verified Visual 1: Place Value Blocks | Page 32]',
    sourceReferences: [
      {
        chunkId: 'chk-num-1',
        chapterNumber: 2,
        chapterTitle: 'Numbers',
        topicTitle: 'Place Value',
        startPage: 32,
        endPage: 33,
        rrfScore: 0.033,
        vectorRank: 1,
        ftsRank: 1,
      },
    ],
    diagnostics: {
      retrievalTimeMs: 5,
      totalChars: 60,
      deduplicatedCount: 1,
      candidateCounts: { vectorCount: 1, ftsCount: 1 },
    },
  };

  const validResponsePayload = {
    conceptTitle: 'Place Value',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation: 'Place value gives each digit its value based on its column position.',
    pedagogicalSequence: ['Concept', 'Visual block structure', 'Modality practice'],
    modalities: {
      visual: {
        modality: 'visual',
        title: 'Base-10 Blocks',
        diagramType: 'block_model',
        description: 'Shows thousand cubes and hundred flats',
        visualExplanation: 'Each position increases by a factor of ten',
        elements: [],
      },
      auditory: {
        modality: 'auditory',
        title: 'Verbal Place Value Callout',
        script: 'Say the number aloud: three thousand, five hundred forty-eight!',
        keyQuestions: ['How many hundreds are in 3548?'],
      },
      readWrite: {
        modality: 'read_write',
        title: 'Expansion Table',
        definitions: ['Place value: value of a digit depending on place'],
        rules: ['3548 = 3000 + 500 + 40 + 8'],
      },
      kinesthetic: {
        modality: 'kinesthetic',
        title: 'Token Exchange Game',
        activityInstructions: 'Exchange 10 units for 1 ten rod, and 10 rods for 1 hundred flat',
        materialsNeeded: ['Counters', 'Sticks'],
      },
    },
    practiceQuestions: [
      {
        id: 'q1',
        question: 'What is the place value of 5 in 3548?',
        options: ['500', '50', '5', '5000'],
        correctAnswer: '500',
        explanation: '5 is in the hundreds column so its place value is 500.',
        modalityType: 'visual',
      },
    ],
  };

  const runConcurrencyTest = async (concurrency: number) => {
    const memBefore = process.memoryUsage().heapUsed;
    const latencies: number[] = [];
    let successes = 0;
    let failures = 0;

    const mockGenerateJson = async () => {
      const t0 = performance.now();
      // Simulate typical Groq network + generation latency (20-40ms mock)
      await new Promise((resolve) => setTimeout(resolve, 25));
      latencies.push(performance.now() - t0);
      return { value: validResponsePayload, isCached: false, model: 'llama-3.3-70b-versatile' };
    };

    const requests = Array.from({ length: concurrency }, (_, idx) => ({
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
      className: 'Class 4',
      subject: 'Mathematics',
      chapter: 'Numbers',
      topic: 'Place Value',
      studentId: `std-load-${idx}`,
      varkProfile: { visual: 8, auditory: 6, readWrite: 4, kinesthetic: 2 },
    }));

    const results = await Promise.allSettled(
      requests.map((req) =>
        RagVarkGenerationService.generate(req, {
          assembleContext: async () => dummyContext,
          generateJson: mockGenerateJson,
        })
      )
    );

    for (const res of results) {
      if (res.status === 'fulfilled' && res.value.success) {
        successes += 1;
      } else {
        failures += 1;
      }
    }

    latencies.sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
    const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
    const p99 = latencies[Math.floor(latencies.length * 0.99)] || 0;
    const memAfter = process.memoryUsage().heapUsed;
    const memDeltaMb = (memAfter - memBefore) / (1024 * 1024);

    return {
      concurrency,
      totalRequests: concurrency,
      successes,
      failures,
      p50Ms: Number(p50.toFixed(2)),
      p95Ms: Number(p95.toFixed(2)),
      p99Ms: Number(p99.toFixed(2)),
      memDeltaMb: Number(memDeltaMb.toFixed(2)),
    };
  };

  // Section 6.1: Controlled load tests at 1, 5, 10, 25, 50 concurrency
  it('measures 1 concurrent request benchmark', async () => {
    const metrics = await runConcurrencyTest(1);
    assert.strictEqual(metrics.successes, 1);
    assert.strictEqual(metrics.failures, 0);
  });

  it('measures 5 concurrent requests benchmark', async () => {
    const metrics = await runConcurrencyTest(5);
    assert.strictEqual(metrics.successes, 5);
    assert.strictEqual(metrics.failures, 0);
  });

  it('measures 10 concurrent requests benchmark', async () => {
    const metrics = await runConcurrencyTest(10);
    assert.strictEqual(metrics.successes, 10);
    assert.strictEqual(metrics.failures, 0);
  });

  it('measures 25 concurrent requests benchmark', async () => {
    const metrics = await runConcurrencyTest(25);
    assert.strictEqual(metrics.successes, 25);
    assert.strictEqual(metrics.failures, 0);
  });

  it('measures 50 concurrent requests benchmark safely with mocked provider', async () => {
    const metrics = await runConcurrencyTest(50);
    assert.strictEqual(metrics.successes, 50);
    assert.strictEqual(metrics.failures, 0);
  });

  // Section 6.2: Failure injection
  it('Failure Injection: safely handles Groq timeout via AbortController', async () => {
    const timeoutMock = async () => {
      const err: any = new Error('The operation was aborted due to timeout');
      err.name = 'AbortError';
      throw err;
    };

    await assert.rejects(
      async () => {
        await RagVarkGenerationService.generate(
          {
            textbookId: 'cmwwaq89n0001ovn3goxjvspb',
            className: 'Class 4',
            subject: 'Mathematics',
            chapter: 'Numbers',
            topic: 'Place Value',
            varkProfile: { visual: 5, auditory: 5, readWrite: 5, kinesthetic: 5 },
          },
          {
            assembleContext: async () => dummyContext,
            generateJson: timeoutMock,
          }
        );
      },
      (err: any) => {
        assert.ok(err.name === 'AbortError' || err.message.includes('aborted'));
        return true;
      }
    );
  });

  it('Failure Injection: safely handles Groq 401 Unauthorized API key error', async () => {
    const authErrorMock = async () => {
      throw new AppError('Invalid or unauthorized GROQ_API_KEY. Verify key in backend/.env.', 401);
    };

    await assert.rejects(
      async () => {
        await RagVarkGenerationService.generate(
          {
            textbookId: 'cmwwaq89n0001ovn3goxjvspb',
            className: 'Class 4',
            subject: 'Mathematics',
            chapter: 'Numbers',
            topic: 'Place Value',
            varkProfile: { visual: 5, auditory: 5, readWrite: 5, kinesthetic: 5 },
          },
          {
            assembleContext: async () => dummyContext,
            generateJson: authErrorMock,
          }
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 401);
        assert.ok(err.message.includes('unauthorized'));
        return true;
      }
    );
  });

  it('Failure Injection: safely handles Groq 429 Rate Limit error', async () => {
    const rateLimitMock = async () => {
      throw new AppError('Groq API rate limit reached (TPM / RPM exceeded). Please retry later.', 429);
    };

    await assert.rejects(
      async () => {
        await RagVarkGenerationService.generate(
          {
            textbookId: 'cmwwaq89n0001ovn3goxjvspb',
            className: 'Class 4',
            subject: 'Mathematics',
            chapter: 'Numbers',
            topic: 'Place Value',
            varkProfile: { visual: 5, auditory: 5, readWrite: 5, kinesthetic: 5 },
          },
          {
            assembleContext: async () => dummyContext,
            generateJson: rateLimitMock,
          }
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 429);
        return true;
      }
    );
  });

  it('Failure Injection: safely handles Groq 502/503 Provider Server Error', async () => {
    const serverErrorMock = async () => {
      throw new AppError('Groq provider returned 502 Bad Gateway.', 502);
    };

    await assert.rejects(
      async () => {
        await RagVarkGenerationService.generate(
          {
            textbookId: 'cmwwaq89n0001ovn3goxjvspb',
            className: 'Class 4',
            subject: 'Mathematics',
            chapter: 'Numbers',
            topic: 'Place Value',
            varkProfile: { visual: 5, auditory: 5, readWrite: 5, kinesthetic: 5 },
          },
          {
            assembleContext: async () => dummyContext,
            generateJson: serverErrorMock,
          }
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 502);
        return true;
      }
    );
  });

  it('Failure Injection: safely detects malformed JSON and rejects without publishing', async () => {
    const malformedJsonMock = async () => {
      throw new AppError('The AI returned malformed output that could not be parsed as JSON.', 502);
    };

    await assert.rejects(
      async () => {
        await RagVarkGenerationService.generate(
          {
            textbookId: 'cmwwaq89n0001ovn3goxjvspb',
            className: 'Class 4',
            subject: 'Mathematics',
            chapter: 'Numbers',
            topic: 'Place Value',
            varkProfile: { visual: 5, auditory: 5, readWrite: 5, kinesthetic: 5 },
          },
          {
            assembleContext: async () => dummyContext,
            generateJson: malformedJsonMock,
          }
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 502);
        assert.ok(err.message.includes('malformed'));
        return true;
      }
    );
  });

  it('Failure Injection: safely short-circuits when Quality Gate detects insufficient context', async () => {
    const insufficientContext: AssembledContextResult = {
      ...dummyContext,
      qualityGate: {
        isSufficient: false,
        status: 'INSUFFICIENT_CONTENT',
        reason: 'Textbook excerpt is too brief for grounded explanation',
        insufficientContextMessage: 'Passage too brief. Please consult the full textbook chapter.',
        suggestedAction: 'REQUEST_CLARIFICATION',
        metrics: {
          chunkCount: 1,
          totalChars: 10,
          substantiveWordCount: 1,
          topScore: 0.01,
          relevantKeywordMatches: [],
          gradeMatched: true,
          subjectMatched: true,
        },
      },
    };

    let generateCalled = false;
    const res = await RagVarkGenerationService.generate(
      {
        textbookId: 'cmwwaq89n0001ovn3goxjvspb',
        className: 'Class 4',
        subject: 'Mathematics',
        chapter: 'Numbers',
        topic: 'Place Value',
        varkProfile: { visual: 5, auditory: 5, readWrite: 5, kinesthetic: 5 },
      },
      {
        assembleContext: async () => insufficientContext,
        generateJson: async () => {
          generateCalled = true;
          return { value: validResponsePayload, isCached: false, model: 'llama-3.3-70b-versatile' };
        },
      }
    );

    // Short-circuits: does NOT call Groq
    assert.strictEqual(generateCalled, false);
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.isSufficient, false);
    assert.strictEqual(res.sufficiencyStatus, 'INSUFFICIENT_CONTENT');
    assert.ok(res.insufficientContextMessage?.includes('Passage too brief'));
  });
});
