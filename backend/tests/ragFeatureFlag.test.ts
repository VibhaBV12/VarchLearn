import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { ENV } from '../src/config/env';
import { aiController } from '../src/controllers/aiController';
import { resolveTextbookContext } from '../src/services/rag/context.service';

test('1. Feature Flag Invariant: ENV.ragEnabled is false by default in production configuration', () => {
  // Check runtime configuration
  assert.equal(ENV.ragEnabled, false, 'ENV.ragEnabled MUST be false');

  // Check actual .env file on disk
  const envPath = path.resolve(__dirname, '../.env');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    const match = raw.match(/RAG_ENABLED\s*=\s*(.*)/i);
    if (match) {
      const val = match[1].trim().toLowerCase();
      assert.equal(val, 'false', 'backend/.env MUST have RAG_ENABLED=false');
    }
  }
});

test('2. Feature Flag: resolveTextbookContext uses heuristic extraction when ragEnabled is false with zero SQL vector calls', async () => {
  let hybridRetrieverCalled = false;
  const mockRetrieveChunks = async () => {
    hybridRetrieverCalled = true;
    return {
      textbookId: 'tb_1',
      chapterId: null,
      query: '',
      tsQuery: '',
      topK: 5,
      hasIndexedChunks: true,
      chunks: [],
      candidates: { vectorCount: 0, ftsCount: 0 },
    };
  };

  const rawText = 'Chapter 9: Fractions\nEquivalent Fractions\nFractions that have the same value are equivalent.';
  const result = await resolveTextbookContext(
    {
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
      rawText,
      chapterTitle: 'Fractions',
      topicTitle: 'Equivalent Fractions',
    },
    {
      ragEnabled: false, // Explicitly testing disabled state
      retrieveChunks: mockRetrieveChunks,
    }
  );

  assert.equal(result.retrievalMode, 'heuristic');
  assert.equal(hybridRetrieverCalled, false, 'retrieveHybridChunks MUST NOT be called when RAG is disabled');
  assert.ok(result.context.length > 0);
});

test('3. Feature Flag: HTTP endpoint /ai/rag/generate blocks requests when RAG_ENABLED is false without testModeBypass', async () => {
  let statusCode: number | null = null;
  let jsonOutput: any = null;

  const req: any = {
    user: { userId: 'student_1', role: 'student' },
    body: {
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
      chapter: 'Fractions',
      topic: 'Equivalent Fractions',
      // testModeBypass is omitted -> production path
    },
  };

  const res: any = {
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (data: any) => {
      jsonOutput = data;
      return res;
    },
  };

  const next = (err: any) => {
    if (err) throw err;
  };

  // Ensure ENV.ragEnabled is false
  assert.equal(ENV.ragEnabled, false);

  await aiController.generateRagVarkContent(req, res, next);

  assert.equal(statusCode, 403, 'Must return HTTP 403 Forbidden when RAG is disabled');
  assert.equal(jsonOutput?.success, false);
  assert.equal(jsonOutput?.ragEnabled, false);
  assert.ok(jsonOutput?.message?.includes('RAG_ENABLED=false'));
});

test('4. Feature Flag: internal integration tests can invoke pipeline via test injection without modifying production config', async () => {
  let statusCode: number | null = null;
  let jsonOutput: any = null;

  const req: any = {
    user: { userId: 'test_admin_1', role: 'admin' },
    body: {
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
      chapter: 'Fractions',
      topic: 'Nonexistent Chapter to Trigger Quality Gate Rejection Safely',
    },
  };

  const res: any = {
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (data: any) => {
      jsonOutput = data;
      return res;
    },
  };

  const next = (err: any) => {
    if (err) throw err;
  };

  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';

  const { PilotAccessControlService } = await import('../src/services/rag/pilotAccessControl.service');
  const { PILOT_CONFIG } = await import('../src/config/pilotConfig');
  PilotAccessControlService.setConfigForTest({
    ...PILOT_CONFIG,
    overrideRagEnabledForTesting: true,
  });

  try {
    await aiController.generateRagVarkContent(req, res, next);
    // It passes the feature-flag check and successfully generates or validates through the pipeline
    assert.ok(statusCode === 200 || statusCode === 422);
    assert.ok(jsonOutput !== null);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    PilotAccessControlService.resetConfig();
  }
});
