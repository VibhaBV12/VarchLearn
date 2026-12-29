import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AssessmentGenerationService,
  computeModalityTargets,
} from '../src/services/ai/assessmentGeneration.service';
import { AiProviderService } from '../src/services/ai/aiProvider.service';
import { PROMPTS } from '../src/services/ai/promptTemplates';
import { ENV } from '../src/config/env';

const conceptMap: any = {
  topicTitle: 'The Water Cycle',
  gradeLevel: 'Class 4',
  subject: 'Science',
  mainConcepts: ['Evaporation', 'Condensation', 'Precipitation'],
  definitions: [{ term: 'Evaporation', definition: 'Liquid water changing into vapour.' }],
  keyTerminology: ['evaporation', 'condensation', 'precipitation', 'vapour'],
  realWorldApplications: ['Rain filling rivers'],
  importantFacts: ['The Sun drives evaporation.'],
  learningObjectives: ['Explain the stages of the water cycle'],
};

function makeQuestion(modality: 'visual' | 'auditory' | 'read_write' | 'kinesthetic', idx: number, diff = 'Easy') {
  return {
    questionType: 'multiple_choice',
    modality,
    difficulty: diff,
    marks: 1,
    prompt: `Unique ${modality} question number ${idx} about evaporation and the water cycle?`,
    contextSnippet: `Water warms under the Sun and rises as vapour in example ${idx}.`,
    options: ['Evaporation', 'Condensation', 'Freezing', 'Melting'],
    correctIndex: idx % 4,
    correctAnswer: ['Evaporation', 'Condensation', 'Freezing', 'Melting'][idx % 4],
    hint: 'Think about heat from the Sun.',
    explanation: 'Sunlight warms water so it evaporates into vapour.',
    conceptTested: 'Evaporation',
    learningObjective: 'Understand evaporation',
  };
}

describe('Exact Question Count & Difficulty Enforcement', () => {
  it('computeModalityTargets splits counts accurately across all 4 modalities', () => {
    assert.deepEqual(computeModalityTargets(4), { visual: 1, auditory: 1, read_write: 1, kinesthetic: 1 });
    assert.deepEqual(computeModalityTargets(8), { visual: 2, auditory: 2, read_write: 2, kinesthetic: 2 });
    assert.deepEqual(computeModalityTargets(10), { visual: 3, auditory: 3, read_write: 2, kinesthetic: 2 });
    assert.deepEqual(computeModalityTargets(12), { visual: 3, auditory: 3, read_write: 3, kinesthetic: 3 });
    assert.deepEqual(computeModalityTargets(16), { visual: 4, auditory: 4, read_write: 4, kinesthetic: 4 });
  });

  it('PROMPTS.assessmentGeneration encodes explicit Easy, Medium, and Hard difficulty rules and avoidPrompts', () => {
    const hard = PROMPTS.assessmentGeneration({
      className: 'Class 4',
      subject: 'Science',
      chapter: 'Water',
      topic: 'Water Cycle',
      conceptMap,
      questionCount: 12,
      difficulty: 'Hard',
      avoidPrompts: ['Already asked question 1?'],
    });
    assert.match(hard, /EXACTLY 12 playable questions/);
    assert.match(hard, /3 visual, 3 auditory, 3 read_write, and 3 kinesthetic/);
    assert.match(hard, /DIFFICULTY LEVEL: HARD/);
    assert.match(hard, /Already asked question 1\?/);

    const easy = PROMPTS.assessmentGeneration({
      className: 'Class 4',
      subject: 'Science',
      chapter: 'Water',
      topic: 'Water Cycle',
      conceptMap,
      questionCount: 8,
      difficulty: 'Easy',
    });
    assert.match(easy, /DIFFICULTY LEVEL: EASY/);
  });

  it('tops up 8 returned questions to EXACTLY 12 (3 per modality) and enforces Hard difficulty on all 12', async () => {
    const origFetch = globalThis.fetch;
    const savedKey = ENV.groqApiKey;
    const savedProvider = ENV.aiProvider;
    const calls: string[] = [];

    globalThis.fetch = (async (_url: any, init: any) => {
      const prompt = JSON.parse(init.body).messages[1].content as string;
      calls.push(prompt);
      const isTopUp = prompt.includes('DO NOT REPEAT');
      const payload = isTopUp
        ? {
            name: 'Water Cycle Top-Up',
            description: 'Extra questions to reach 12.',
            className: 'Class 4',
            subject: 'Science',
            chapter: 'Water',
            topic: 'The Water Cycle',
            totalQuestions: 4,
            totalMarks: 4,
            estimatedMinutes: 6,
            modalityCoverage: { visual: 1, auditory: 1, read_write: 1, kinesthetic: 1 },
            questions: [
              makeQuestion('visual', 3, 'Medium'),
              makeQuestion('auditory', 3, 'Easy'),
              makeQuestion('read_write', 3, 'Medium'),
              makeQuestion('kinesthetic', 3, 'Easy'),
            ],
          }
        : {
            name: 'Water Cycle Quiz',
            description: 'Initial 8 questions only.',
            className: 'Class 4',
            subject: 'Science',
            chapter: 'Water',
            topic: 'The Water Cycle',
            totalQuestions: 8,
            totalMarks: 8,
            estimatedMinutes: 12,
            modalityCoverage: { visual: 2, auditory: 2, read_write: 2, kinesthetic: 2 },
            questions: [
              makeQuestion('visual', 1, 'Easy'),
              makeQuestion('visual', 2, 'Medium'),
              makeQuestion('auditory', 1, 'Easy'),
              makeQuestion('auditory', 2, 'Easy'),
              makeQuestion('read_write', 1, 'Medium'),
              makeQuestion('read_write', 2, 'Easy'),
              makeQuestion('kinesthetic', 1, 'Easy'),
              makeQuestion('kinesthetic', 2, 'Medium'),
            ],
          };
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) }, finish_reason: 'stop' }] }),
        { status: 200 }
      );
    }) as any;

    ENV.groqApiKey = 'gsk_test';
    ENV.aiProvider = 'groq';
    AiProviderService.clearCache();

    try {
      const res = await AssessmentGenerationService.generateAssessment({
        className: 'Class 4',
        subject: 'Science',
        chapter: 'Water',
        topic: 'The Water Cycle',
        conceptMap,
        questionCount: 12,
        difficulty: 'Hard',
      });

      assert.equal(res.assessment.totalQuestions, 12);
      assert.equal(res.assessment.questions.length, 12);
      assert.deepEqual(res.assessment.modalityCoverage, {
        visual: 3,
        auditory: 3,
        read_write: 3,
        kinesthetic: 3,
      });
      assert.ok(
        res.assessment.questions.every((q) => q.difficulty === 'Hard'),
        'Every question must match requested Hard difficulty'
      );
      assert.ok(calls.some((p) => p.includes('DO NOT REPEAT')), 'Top-up prompt must list already-generated questions');
    } finally {
      globalThis.fetch = origFetch;
      ENV.groqApiKey = savedKey;
      ENV.aiProvider = savedProvider;
    }
  });
});
