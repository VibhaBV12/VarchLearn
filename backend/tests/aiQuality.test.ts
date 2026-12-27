import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanQuestion, cleanQuestions } from '../src/services/ai/questionQuality';
import { overlapWithSource } from '../src/services/ai/excerptKnowledge';
import { AiProviderService } from '../src/services/ai';
import { PROMPTS } from '../src/services/ai/promptTemplates';
import { ENV } from '../src/config/env';

const LESSON = `The water cycle is the path water takes as it moves around the Earth. Evaporation is the process where the Sun heats water and turns it into water vapour. Condensation is the process where water vapour cools and turns into tiny droplets that form clouds. Precipitation is water that falls from clouds as rain, snow or hail. Collection is the stage where fallen water gathers in rivers, lakes and oceans. When the Sun heats the ocean, evaporation lifts water into the air. When vapour rises high it cools, and condensation forms clouds.`;

test('Question quality: correct answer key survives shuffling and catch-all options are removed', () => {
  const q = cleanQuestion({
    prompt: 'What do roots do for a plant?',
    options: ['Absorb water', 'Make seeds', 'Attract bees', 'All of the above'],
    correctIndex: 0,
    explanation: 'Roots take in water.',
  });
  assert.ok(q);
  assert.equal(q!.options.length, 3);
  assert.equal(q!.options[q!.correctIndex], 'Absorb water');
  assert.ok(!q!.options.some((o) => /above/i.test(o)));
});

test('Question quality: answer given only as text is matched exactly; ambiguous keys are rejected', () => {
  const ok = cleanQuestion({
    prompt: 'Which gas do plants take in?',
    options: ['Oxygen', 'Carbon dioxide', 'Helium'],
    correctAnswer: 'carbon dioxide',
  });
  assert.equal(ok!.options[ok!.correctIndex], 'Carbon dioxide');

  assert.equal(
    cleanQuestion({ prompt: 'Which gas do plants take in?', options: ['Oxygen', 'Carbon dioxide', 'Helium'], correctAnswer: 'nitrogen' }),
    null
  );
  assert.equal(cleanQuestion({ prompt: 'Which gas do plants take in?', options: ['Oxygen', 'Carbon dioxide', 'Helium'], correctIndex: -1 }), null);
});

test('Question quality: placeholder prompts and duplicate questions are removed', () => {
  const out = cleanQuestions([
    { prompt: 'Question 1', options: ['a1', 'b2', 'c3'], correctIndex: 0 },
    { prompt: 'Why do leaves look green?', options: ['Chlorophyll', 'Soil', 'Rain'], correctIndex: 0 },
    { prompt: 'Why do leaves look green?', options: ['Chlorophyll', 'Soil', 'Rain'], correctIndex: 0 },
  ]);
  assert.equal(out.length, 1);
});

test('Question quality: correct answers are not all in the first position after shuffling', () => {
  const qs = cleanQuestions(
    Array.from({ length: 24 }, (_, i) => ({
      prompt: `Which of these is true about topic number ${i}?`,
      options: [`right ${i}`, `wrong a ${i}`, `wrong b ${i}`, `wrong c ${i}`],
      correctIndex: 0,
    }))
  );
  assert.equal(qs.length, 24);
  const positions = new Set(qs.map((q) => q.correctIndex));
  assert.ok(positions.size >= 3, 'answer position should vary');
});

test('Grounding check: on-topic text overlaps the lesson, off-topic text does not', () => {
  assert.ok(overlapWithSource('Evaporation heats water into vapour that forms clouds', LESSON) > 0.5);
  assert.ok(overlapWithSource('Saturn has rings made of ice and rock around its equator', LESSON) < 0.25);
  assert.equal(overlapWithSource('anything at all', ''), 1);
});

test('Prompts: encode age, grounding and distractor rules and ask for visual data without coordinates', () => {
  const p = PROMPTS.modalityActivity({
    className: 'Class 5', subject: 'Science', chapter: 'Plants', topic: 'Parts of a Plant',
    modality: 'visual', category: 'question_sets', difficulty: 'Medium', excerptOrConcept: LESSON,
  });
  assert.match(p, /10-11 years old/);
  assert.match(p, /ONLY facts/);
  assert.match(p, /misconceptions/);
  assert.match(p, /visualItems/);
  assert.match(p, /Do NOT include x\/y coordinates/);
  assert.ok(!/never childish|rigorous/i.test(p), 'must not demand adult tone from young students');

  const a = PROMPTS.assessmentGeneration({ className: 'Class 5', subject: 'Science', chapter: 'c', topic: 't', conceptMap: {}, questionCount: 8 });
  assert.match(a, /multiple_choice/);
  assert.ok(!/ordering_sequence|short_answer_rubric|matching_classification/.test(a), 'assessment prompt must not request unplayable formats');
});

// ---- Groq provider behaviour with a stubbed network ----

type FetchStub = (url: any, init?: any) => Promise<Response>;
async function withFetch<T>(stub: FetchStub, fn: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const key = ENV.groqApiKey;
  const provider = ENV.aiProvider;
  globalThis.fetch = stub as any;
  ENV.groqApiKey = 'gsk_test';
  ENV.aiProvider = 'groq';
  AiProviderService.clearCache();
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
    ENV.groqApiKey = key;
    ENV.aiProvider = provider;
  }
}
const groqReply = (content: string, finish = 'stop', status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }), { status, headers });

test('Groq provider: retries truncated and malformed responses, then succeeds', async () => {
  let calls = 0;
  const res = await withFetch(
    async () => {
      calls++;
      if (calls === 1) return groqReply('{"a": [1, 2', 'length');
      if (calls === 2) return groqReply('Sure! here you go: {not json}');
      return groqReply('```json\n{"ok": true}\n```');
    },
    () => AiProviderService.generateJson<{ ok: boolean }>('prompt-retry', { useCache: false })
  );
  assert.equal(calls, 3);
  assert.deepEqual(res.data, { ok: true });
});

test('Groq provider: rate limit is retried; auth failure is not', async () => {
  let calls = 0;
  const ok = await withFetch(
    async () => {
      calls++;
      return calls === 1 ? groqReply('', 'stop', 429, { 'retry-after': '0' }) : groqReply('{"v":1}');
    },
    () => AiProviderService.generateJson<{ v: number }>('prompt-429', { useCache: false })
  );
  assert.equal(calls, 2);
  assert.equal(ok.data.v, 1);

  let authCalls = 0;
  await withFetch(
    async () => {
      authCalls++;
      return groqReply('', 'stop', 401);
    },
    async () => {
      await assert.rejects(() => AiProviderService.generateJson('prompt-401', { useCache: false }), /GROQ_API_KEY/);
    }
  );
  assert.equal(authCalls, 1);
});

test('Groq provider: asks for a generous token budget and caches successful responses', async () => {
  let body: any;
  let calls = 0;
  await withFetch(
    async (_url, init) => {
      calls++;
      body = JSON.parse(init.body);
      return groqReply('{"x":1}');
    },
    async () => {
      const first = await AiProviderService.generateJson('prompt-cache');
      const second = await AiProviderService.generateJson('prompt-cache');
      assert.equal(first.isCached, false);
      assert.equal(second.isCached, true);
      AiProviderService.invalidate('prompt-cache');
      const third = await AiProviderService.generateJson('prompt-cache');
      assert.equal(third.isCached, false);
    }
  );
  assert.equal(calls, 2);
  assert.ok(body.max_completion_tokens >= 6000);
});

import { checkGameContract } from '../src/services/ai/gameContracts';
import { SEED_ACTIVITY_BANK } from '../../shared/mock-data/seedData';

test('Game contracts: each game type is rejected without its content and accepted with it', () => {
  const bad: Record<string, any> = {
    'Word Search': { wordSearch: { words: ['ab'] } },
    'Crossword Challenge': { crossword: [{ clue: 'x', answer: 'A1' }] },
    'Word Connect': { termPairs: [{ term: 'a', definition: 'b' }] },
    'Missing Word': { fillInBlanks: [{ sentenceWithBlank: 'no blank here', blankAnswer: 'x', options: ['x', 'y'] }] },
    'Sentence Builder': { sentenceBuilderTarget: ['a', 'b', 'c'], sentenceBuilderScrambled: ['a', 'b', 'z'] },
    'Sound Sequence': { soundSequence: { transcript: 't', cues: ['Low', 'High'], target: ['Mid', 'High'] } },
    'Object Sorting': { sorting: { buckets: ['A', 'B'], items: [{ text: 'x', bucket: 'C' }] } },
    'Virtual Experiment': { simulationVariables: [{ label: 'x', min: 1, max: 3, optimalValue: 9 }] },
    'Model Builder': { interactiveComponents: [{ name: 'a', description: 'b' }] },
    'Picture Sequence Challenge': { visualItems: [{ label: 'a' }, { label: 'b' }, { label: 'c' }], isSequence: false },
    'Diagram Detective': { diagramParts: [{ label: 'a', description: '' }] },
    'Audio Quiz': { audioTranscript: 'too short' },
  };
  for (const [type, input] of Object.entries(bad)) assert.ok(checkGameContract(type, input, 1), `${type} should be rejected`);

  const good = {
    audioTranscript: 'x'.repeat(60),
    soundSequence: { transcript: 't', cues: ['Low', 'Mid', 'High'], target: ['Low', 'High'] },
    sentenceBuilderTarget: ['Green', 'leaves', 'make', 'food'], sentenceBuilderScrambled: ['make', 'Green', 'food', 'leaves'],
    termPairs: [1, 2, 3].map((i) => ({ term: `t${i}`, definition: `d${i}` })),
    crossword: [{ clue: 'Holds the plant up', answer: 'STEM' }, { clue: 'Makes seeds', answer: 'flower' }],
    fillInBlanks: [{ sentenceWithBlank: 'A ____ grows', blankAnswer: 'seed', options: ['seed', 'rock'] }],
    wordSearch: { words: ['LEAF', 'ROOT', 'SUN'] },
    interactiveComponents: [1, 2, 3].map((i) => ({ name: `n${i}`, description: `d${i}` })),
    sorting: { buckets: ['A', 'B'], items: ['a', 'b', 'c', 'd'].map((t, i) => ({ text: t, bucket: i % 2 ? 'A' : 'B' })) },
    simulationVariables: [{ label: 'Water', min: 1, max: 3, optimalValue: 2 }],
    visualItems: [{ label: 'a' }, { label: 'b' }, { label: 'c' }], isSequence: true,
    diagramParts: [1, 2, 3].map((i) => ({ label: `p${i}`, description: `d${i}` })),
    readingPassage: 'x'.repeat(80),
  };
  for (const type of Object.keys(bad)) assert.equal(checkGameContract(type, good, 3), null, `${type} should pass`);
  assert.equal(checkGameContract('Question Set', {}, 6), null);
});

test('Seed data: every seeded non-visual game carries the content its game reads', () => {
  const skip = new Set(['Question Set', 'Pattern Recognition', 'Picture Memory Match', 'Picture Sequence Challenge', 'Visual Maze', 'Jigsaw Puzzle']);
  for (const a of SEED_ACTIVITY_BANK) {
    if (skip.has(a.gameType)) continue;
    const problem = checkGameContract(a.gameType, a.customization.learningInput, a.questions?.length ?? 0);
    assert.equal(problem, null, `${a.id} (${a.gameType}): ${problem}`);
  }
});
