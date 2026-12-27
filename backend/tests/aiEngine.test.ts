import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DifficultyAdaptationService,
  QualityValidationService,
  AiProviderService,
  ActivityRequestInterpreter,
  ActivityPlanner,
  ActivityRendererResolver,
  ActivitySchemaValidator,
} from '../src/services/ai';
import { ENV } from '../src/config/env';

const LESSON = `Water is always moving. The water cycle is the path water takes as it moves around the Earth. Evaporation is the process where the Sun heats water and turns it into water vapour. Condensation is the process where water vapour cools and turns into tiny droplets that form clouds. Precipitation is water that falls from clouds as rain, snow or hail. Collection is the stage where fallen water gathers in rivers, lakes and oceans. When the Sun heats the ocean, evaporation lifts water into the air. When vapour rises high it cools, and condensation forms clouds. When clouds become heavy with droplets, precipitation falls to the ground. Runoff is water that flows over land back to the sea. Without the Sun, the water cycle would stop because evaporation needs heat.`;

test('Difficulty & Grade Adaptation: Adapts vocabulary, cognitive depth, and timing between Easy, Medium, and Hard', () => {
  const easyClass5 = DifficultyAdaptationService.getAdaptationProfile('Class 5', 'Easy');
  const hardClass9 = DifficultyAdaptationService.getAdaptationProfile('Class 9', 'Hard');

  assert.equal(easyClass5.vocabularyLevel, 'foundational');
  assert.equal(easyClass5.cognitiveDepth, 'recall_guided');
  assert.equal(easyClass5.guidanceLevel, 'explicit_step_by_step');
  assert.equal(easyClass5.starReward, 10);

  assert.equal(hardClass9.vocabularyLevel, 'advanced_rigorous');
  assert.equal(hardClass9.cognitiveDepth, 'analysis_synthesis_inference');
  assert.equal(hardClass9.guidanceLevel, 'minimal_independent');
  assert.equal(hardClass9.starReward, 20);
  assert.ok(hardClass9.estimatedMinutes > easyClass5.estimatedMinutes);
});

test('Quality Validation: drops untrustworthy questions instead of guessing an answer key', () => {
  const base = {
    name: 'Test Activity',
    gameType: 'Question Set',
    targetAbility: 'Understanding',
    estimatedMinutes: -1,
    starReward: 0,
    customization: {
      gameTheme: 'Theme', backgroundStyle: 'Style', objects: ['Obj'], visualsDescription: 'Desc', mission: 'Mission',
      instructions: 'Do this now', vocabulary: ['Term'], scenario: 'Scenario', rewardSteps: ['Step'], progressStages: ['Stage'],
    },
  };
  const good = (n: number) => ({
    prompt: `Which part of the plant takes in water number ${n}?`,
    options: ['Roots', 'Leaves', 'Petals', 'Stem'],
    correctIndex: 0,
    explanation: 'Roots take in water from the soil.',
  });
  const questions = [
    good(1), good(2), good(3),
    { prompt: 'Which is correct here?', options: ['A one', 'B two'], correctIndex: 99 }, // out of range: dropped, NOT reset to 0
    { prompt: 'Which one is the right pick?', options: ['Same', 'same', 'Other'], correctIndex: 0 }, // duplicates leave <3 options
    { prompt: 'Pick the best answer below', options: ['Option A', 'Option B', 'Option C'], correctIndex: 0 }, // placeholders
  ];
  const res = QualityValidationService.validateAndRepairActivity({ ...base, questions });
  assert.equal(res.isValid, true);
  assert.equal(res.activity.questions.length, 3);
  for (const q of res.activity.questions) {
    assert.equal(q.options[q.correctIndex], 'Roots', 'answer key must follow the shuffled option');
  }
  assert.ok(res.activity.estimatedMinutes >= 1);
  assert.ok(res.activity.starReward >= 5);

  // too few trustworthy questions for a question set -> invalid so the caller regenerates / falls back
  const thin = QualityValidationService.validateAndRepairActivity({ ...base, questions: [good(1)] });
  assert.equal(thin.isValid, false);
});

test('Token Optimization & Caching: Cache statistics and clearing function properly', () => {
  AiProviderService.clearCache();
  const initialStats = AiProviderService.getCacheStats();
  assert.equal(initialStats.size, 0);
});

test('Groq API Provider: Gracefully reports missing GROQ_API_KEY and enforces secure configuration', async () => {
  const originalKey = ENV.groqApiKey;
  const originalProvider = ENV.aiProvider;
  try {
    ENV.groqApiKey = '';
    ENV.aiProvider = 'groq';
    // If GROQ_API_KEY is empty, generateJson throws clear AppError
    await assert.rejects(
      async () => {
        await AiProviderService.generateJson('Test prompt', { useCache: false });
      },
      /GROQ_API_KEY is not configured/
    );
  } finally {
    ENV.groqApiKey = originalKey;
    ENV.aiProvider = originalProvider;
  }
});

test('Dedicated Activity Engine: Interprets teacher free-text prompts and resolves to supported renderer', () => {
  // Test Case 1: Kinesthetic process sequencing
  const prompt1 = 'Create an interactive water-cycle activity in which students drag the stages of evaporation, condensation and precipitation into the correct order. Include visual representations and immediate feedback.';
  const res1 = ActivityRequestInterpreter.interpret({
    teacherPrompt: prompt1,
    topic: 'Water Cycle',
    className: 'Class 6',
    subject: 'Science',
  });

  assert.equal(res1.targetModality, 'kinesthetic');
  assert.equal(res1.resolvedActivityType, 'process_sequencing');
  assert.ok(res1.identifiedItems.length >= 2);
  assert.equal(res1.requiresImmediateFeedback, true);

  // Test Case 2: Visual diagram labelling
  const prompt2 = 'Label the anatomical parts of a flowering plant including flower, stem, leaves and roots on an interactive diagram.';
  const res2 = ActivityRequestInterpreter.interpret({
    teacherPrompt: prompt2,
    topic: 'Parts of a Plant',
    className: 'Class 6',
    subject: 'Science',
  });

  assert.equal(res2.targetModality, 'visual');
  assert.equal(res2.resolvedActivityType, 'diagram_labelling');
  assert.ok(res2.identifiedItems.length >= 3);
});

test('Dedicated Activity Engine: rejects specs whose interaction was not written by the AI (no invented content)', () => {
  const base: any = {
    title: 'Water cycle order',
    modality: 'kinesthetic',
    activityType: 'process_sequencing',
    topic: 'Water Cycle',
    subject: 'Science',
    grade: 'Class 6',
    learningContent: { overview: 'Water moves in a cycle driven by the Sun.', keyTakeaway: 'The Sun powers the water cycle.' },
    hints: ['Think about what the Sun does first.'],
    feedback: { correct: 'Great ordering!', incorrect: 'Try again.' },
  };

  // missing / too few elements -> invalid, never auto-filled with placeholder components
  assert.equal(ActivitySchemaValidator.validateAndRepair({ ...base, interactionData: null }).isValid, false);
  assert.equal(
    ActivitySchemaValidator.validateAndRepair({ ...base, interactionData: { availableElements: [{ label: 'Only one' }] } }).isValid,
    false
  );
  // missing answer key -> invalid
  assert.equal(
    ActivitySchemaValidator.validateAndRepair({
      ...base,
      interactionData: { availableElements: [{ id: 'a', label: 'Evaporation' }, { id: 'b', label: 'Condensation' }] },
    }).isValid,
    false
  );

  const good = ActivitySchemaValidator.validateAndRepair({
    ...base,
    activityType: 'unsupported_3d_vr_flying',
    interactionData: {
      availableElements: [{ label: 'Evaporation' }, { label: 'Condensation' }],
      correctSolution: { type: 'ordered_sequence', expectedSequence: ['elem_1', 'elem_2'] },
      validationRules: { allowPartialCredit: true, immediateFeedback: true },
    },
    embeddedQuestions: [
      { id: 'x', prompt: 'What does the Sun do to ocean water?', options: ['Heats it', 'Freezes it', 'Colours it', 'None of the above'], correctIndex: 0, explanation: 'Heat makes water evaporate.' },
      { id: 'y', prompt: 'Bad one', options: ['Option A', 'Option B'], correctIndex: 5 },
    ],
  });
  assert.equal(good.isValid, true);
  assert.ok(good.specification!.interactionData.availableElements[0].id.length > 0);
  assert.ok(good.specification!.alternativeResolved, 'unsupported activity types are resolved to a supported renderer');
  assert.equal(good.specification!.embeddedQuestions!.length, 1, 'only the trustworthy embedded question survives');
  assert.ok(!good.specification!.embeddedQuestions![0].options.some((o) => /none of the above/i.test(o)));
});
