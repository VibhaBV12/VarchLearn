import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AiProviderService,
  ConceptExtractionService,
  ConceptGenerationService,
  ModalityGenerationService,
  ActivityGenerationService,
  AssessmentGenerationService,
  ModalityActivityGenerator,
} from '../src/services/ai';
import { ENV } from '../src/config/env';

/**
 * These tests run the real generation services against a stubbed Groq endpoint.
 * They prove two things: good model output flows through the quality gates intact, and bad model output
 * is regenerated and then reported as an error. There is no template content to fall back to.
 */

const LESSON = `Water is always moving. The water cycle is the path water takes as it moves around the Earth. Evaporation is the process where the Sun heats water and turns it into water vapour. Condensation is the process where water vapour cools and turns into tiny droplets that form clouds. Precipitation is water that falls from clouds as rain, snow or hail. Collection is the stage where fallen water gathers in rivers, lakes and oceans. When the Sun heats the ocean, evaporation lifts water into the air. When vapour rises high it cools, and condensation forms clouds. When clouds become heavy with droplets, precipitation falls to the ground. Runoff is water that flows over land back to the sea.`;

const conceptMap = {
  topicTitle: 'The Water Cycle', gradeLevel: 'Class 5', subject: 'Science',
  mainConcepts: ['Water cycle'], supportingConcepts: [],
  definitions: [
    { term: 'Evaporation', definition: 'The Sun heats water and turns it into water vapour.' },
    { term: 'Condensation', definition: 'Water vapour cools and turns into tiny droplets that form clouds.' },
    { term: 'Precipitation', definition: 'Water that falls from clouds as rain, snow or hail.' },
  ],
  keyTerminology: ['evaporation', 'condensation', 'precipitation'],
  processesAndMechanisms: [], causeAndEffect: [], sequencesAndStages: [], comparisons: [],
  realWorldApplications: ['Rain fills rivers and lakes.'], importantFacts: ['Water is always moving.'],
  misconceptions: [], learningObjectives: ['Explain how water moves around the Earth.'], recommendedDiagrams: [],
};

const q = (prompt: string, right: string, wrong: string[], at = 1) => {
  const options = [...wrong]; options.splice(at, 0, right);
  return { type: 'academic', prompt, options, correctIndex: at, hint: 'Think about the Sun.', explanation: `${right} fits the lesson on the water cycle.` };
};

const goodQuestions = [
  q('What does the Sun do to ocean water in evaporation?', 'Heats it into water vapour', ['Freezes it into ice', 'Turns it into rock', 'Makes it fall as rain'], 1),
  q('What forms when water vapour cools in condensation?', 'Tiny droplets that make clouds', ['Large rivers and lakes', 'Hot dry sand', 'New oceans'], 0),
  q('Which stage lets water fall from clouds as rain or snow?', 'Precipitation', ['Evaporation', 'Condensation', 'Runoff'], 2),
  q('Where does fallen water gather during collection?', 'Rivers, lakes and oceans', ['Inside clouds', 'In the Sun', 'In the air only'], 3),
  q('Why would the water cycle slow down on a very cold day?', 'The Sun gives less heat for evaporation', ['Clouds stop existing', 'Rivers run uphill', 'Oceans become empty'], 0),
  q('What is runoff in the water cycle?', 'Water flowing over land back to the sea', ['Water vapour rising up', 'Droplets forming clouds', 'Rain turning to snow'], 2),
];

const goodActivity = (modality: 'visual' | 'auditory' | 'read_write' | 'kinesthetic') => ({
  name: 'Follow the Water Cycle',
  gameType: 'Question Set',
  targetAbility: 'Explaining the water cycle',
  customization: {
    gameTheme: 'Water cycle', backgroundStyle: 'Sky and sea', objects: ['Sun', 'Cloud', 'Rain'],
    visualsDescription: 'A sunny sea with clouds', mission: 'Show how water travels around the Earth!',
    instructions: 'Read each question and pick the best answer.', vocabulary: ['evaporation', 'condensation'],
    scenario: 'Mia watches puddles dry in the Sun.', rewardSteps: ['Answer', 'Earn stars'], progressStages: ['Explore', 'Practice', 'Mastered'],
    learningInput: modality === 'visual'
      ? {
          diagramTitle: 'The Water Cycle',
          diagramParts: [
            { id: 'p1', label: 'Evaporation', description: 'The Sun turns water into vapour.', emoji: '♨️' },
            { id: 'p2', label: 'Condensation', description: 'Vapour cools into clouds.', emoji: '☁️' },
            { id: 'p3', label: 'Precipitation', description: 'Water falls as rain.', emoji: '🌧️' },
          ],
          connections: [{ from: 'p1', to: 'p2', label: 'rises to form' }, { from: 'p2', to: 'p3', label: 'releases' }],
          visualItems: [{ label: 'Evaporation', emoji: '♨️' }, { label: 'Condensation', emoji: '☁️' }, { label: 'Precipitation', emoji: '🌧️' }],
          isSequence: true,
        }
      : {},
  },
  questions: goodQuestions,
});

type Reply = (prompt: string, call: number) => unknown | Response;

async function withGroq<T>(reply: Reply, fn: (calls: { n: number; prompts: string[] }) => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const saved = { key: ENV.groqApiKey, provider: ENV.aiProvider };
  const calls = { n: 0, prompts: [] as string[] };
  globalThis.fetch = (async (_url: any, init: any) => {
    calls.n++;
    const prompt = JSON.parse(init.body).messages[1].content as string;
    calls.prompts.push(prompt);
    const out = reply(prompt, calls.n);
    if (out instanceof Response) return out;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }] }), { status: 200 });
  }) as any;
  ENV.groqApiKey = 'gsk_test';
  ENV.aiProvider = 'groq';
  AiProviderService.clearCache();
  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = original;
    ENV.groqApiKey = saved.key;
    ENV.aiProvider = saved.provider;
  }
}

const baseInput = { className: 'Class 5', subject: 'Science', chapter: 'Water', topic: 'The Water Cycle' };

test('Pipeline: concept extraction and explanation use Groq output that passes the schema', async () => {
  await withGroq(
    (p) => (p.includes('Concept Knowledge Map') ? conceptMap : {
      title: 'The Water Cycle', gradeLevel: 'Class 5', targetAudience: 'Class 5',
      summary: 'Water travels from the sea to the sky and back again.',
      sections: [{ heading: 'Up it goes', content: 'The Sun heats the ocean and the water rises as vapour.', keyTakeaway: 'Heat lifts water.' }],
      vocabularyHighlights: [{ term: 'vapour', meaning: 'water as a gas' }], reviewCheckpoints: [],
    }),
    async () => {
      const c = await ConceptExtractionService.extractConcepts({ ...baseInput, excerpt: LESSON });
      assert.equal(c.conceptMap.definitions.length, 3);
      assert.match(c.source, /^groq/);
      const e = await ConceptGenerationService.generateExplanation({ ...baseInput, conceptMap: c.conceptMap });
      assert.match(e.explanation.summary, /Water travels/);
    }
  );
});

test('Pipeline: an activity passes through the quality gate with a valid, varied answer key', async () => {
  await withGroq(
    () => goodActivity('visual'),
    async (calls) => {
      const r = await ActivityGenerationService.generateActivity({
        ...baseInput, modality: 'visual', category: 'question_sets', difficulty: 'Medium', chapterContext: LESSON,
      });
      assert.equal(calls.n, 1);
      assert.equal(r.activity.questions.length, 6);
      for (const question of r.activity.questions) {
        assert.ok(question.options.length >= 3);
        assert.ok(question.correctIndex < question.options.length);
      }
      assert.ok(r.activity.customization.learningInput!.diagramParts![0].emoji, 'visual data survives validation');
      assert.ok(new Set(r.activity.questions.map((x) => x.correctIndex)).size >= 2, 'correct answers are not all in one position');
      assert.match(calls.prompts[0], /10-11 years old/);
    }
  );
});

test('Pipeline: a bad first answer is regenerated; a bad second answer is an error, never a template', async () => {
  const bad = { ...goodActivity('visual'), questions: [{ prompt: 'Question 1', options: ['Option A', 'Option B'], correctIndex: 9 }] };

  await withGroq(
    (_p, n) => (n === 1 ? bad : goodActivity('visual')),
    async (calls) => {
      const r = await ActivityGenerationService.generateActivity({
        ...baseInput, modality: 'visual', category: 'question_sets', difficulty: 'Medium', chapterContext: LESSON,
      });
      assert.equal(calls.n, 2, 'regenerated once');
      assert.equal(r.activity.questions.length, 6);
    }
  );

  await withGroq(
    () => bad,
    async (calls) => {
      await assert.rejects(
        () => ActivityGenerationService.generateActivity({
          ...baseInput, modality: 'visual', category: 'question_sets', difficulty: 'Medium', chapterContext: LESSON,
        }),
        (err: any) => err.statusCode === 502 && /quality checks/.test(err.message)
      );
      assert.equal(calls.n, 2);
    }
  );
});

test('Pipeline: an off-topic activity is rejected even if it is well-formed', async () => {
  const offTopic = {
    ...goodActivity('visual'),
    questions: Array.from({ length: 6 }, (_, i) =>
      q(`Which planet number ${i} has rings around it according to astronomers?`, 'Saturn', ['Mercury', 'Venus', 'Mars'], i % 3)
    ),
  };
  await withGroq(
    () => offTopic,
    async () => {
      await assert.rejects(
        () => ActivityGenerationService.generateActivity({
          ...baseInput, modality: 'visual', category: 'question_sets', difficulty: 'Medium', chapterContext: LESSON,
        }),
        /did not match the lesson/
      );
    }
  );
});

test('Pipeline: assessment keeps playable questions, drops unplayable formats, recomputes coverage', async () => {
  const mk = (modality: string, question: any, questionType = 'multiple_choice') => ({
    questionType, modality, difficulty: 'Medium', marks: 1, ...question,
    correctAnswer: question.options?.[question.correctIndex], conceptTested: 'water cycle', learningObjective: 'explain',
  });
  const reply = {
    name: 'Water Cycle Quiz', description: 'Checks how well you know the water cycle.', className: 'Class 5', subject: 'Science',
    chapter: 'Water', topic: 'The Water Cycle', totalQuestions: 9, totalMarks: 9, estimatedMinutes: 12,
    modalityCoverage: { visual: 9, auditory: 0, read_write: 0, kinesthetic: 0 },
    questions: [
      mk('visual', goodQuestions[0]), mk('auditory', goodQuestions[1]), mk('read_write', goodQuestions[2]), mk('kinesthetic', goodQuestions[4]),
      mk('read_write', goodQuestions[3], 'multiple_choice'),
      { questionType: 'short_answer_rubric', modality: 'read_write', difficulty: 'Medium', marks: 3, prompt: 'Explain the whole water cycle in detail.', correctAnswer: 'x', explanation: 'rubric', conceptTested: 'c', learningObjective: 'l' },
      { questionType: 'ordering_sequence', modality: 'kinesthetic', difficulty: 'Medium', marks: 1, prompt: 'Order the stages of the water cycle.', correctAnswer: 'x', explanation: 'order', conceptTested: 'c', learningObjective: 'l' },
      { questionType: 'true_false_justification', modality: 'auditory', difficulty: 'Medium', marks: 1, prompt: 'Precipitation means water rising into the sky.', correctAnswer: 'False', explanation: 'Precipitation is water falling from clouds.', conceptTested: 'c', learningObjective: 'l' },
      mk('visual', { prompt: 'Broken key', options: ['One', 'Two', 'Three'], correctIndex: 7, explanation: 'bad key here' }),
    ],
  };
  await withGroq(
    () => reply,
    async () => {
      const r = await AssessmentGenerationService.generateAssessment({ ...baseInput, conceptMap: conceptMap as any, questionCount: 8 });
      const qs = r.assessment.questions;
      assert.equal(qs.length, 6, 'rubric, ordering and broken-key questions are dropped');
      for (const x of qs) {
        assert.ok(x.options && x.options.length >= 2);
        assert.equal(x.options![x.correctIndex!], x.correctAnswer);
      }
      const tf = qs.find((x) => x.questionType === 'true_false_justification')!;
      assert.deepEqual([...tf.options!].sort(), ['False', 'True']);
      assert.equal(tf.options![tf.correctIndex!], 'False');
      const cov = r.assessment.modalityCoverage;
      assert.equal(cov.visual + cov.auditory + cov.read_write + cov.kinesthetic, qs.length);
      assert.equal(r.assessment.totalQuestions, qs.length);
    }
  );
});

test('Pipeline: assessment with too few playable questions is an error', async () => {
  await withGroq(
    () => ({
      name: 'Water Cycle Quiz', description: 'Checks how well you know the water cycle.', className: 'c', subject: 's', chapter: 'c', topic: 't',
      totalQuestions: 4, totalMarks: 4, estimatedMinutes: 6, modalityCoverage: { visual: 4, auditory: 0, read_write: 0, kinesthetic: 0 },
      questions: Array.from({ length: 4 }, () => ({ questionType: 'matching_classification', modality: 'visual', difficulty: 'Medium', marks: 1, prompt: 'Match the stages to their meanings please.', correctAnswer: 'x', explanation: 'match it up', conceptTested: 'c', learningObjective: 'l' })),
    }),
    async () => {
      await assert.rejects(() => AssessmentGenerationService.generateAssessment({ ...baseInput, conceptMap: conceptMap as any }), /quality checks/);
    }
  );
});

test('Pipeline: modalities and dedicated activity specs are validated Groq output', async () => {
  const modalities = {
    topicTitle: 'The Water Cycle', gradeLevel: 'Class 5',
    visual: { title: 'Water cycle picture', diagramType: 'annotated_diagram', description: 'How water moves between sea, sky and land.',
      elements: [{ id: 'a', label: 'Sea', description: 'Water starts here.', x: 20, y: 80 }, { id: 'b', label: 'Cloud', description: 'Vapour gathers here.', x: 60, y: 20 }],
      connections: [{ from: 'a', to: 'b', label: 'rises' }] },
    auditory: { title: 'Listen: the water cycle', narrationScript: 'Water rises from the sea, forms clouds and falls again as rain, over and over.',
      audioSegments: [{ index: 1, title: 'Rising', transcriptSnippet: 'Water rises from the sea.', keyListenFor: 'what the Sun does' }],
      listeningQuestions: [{ prompt: 'What does water do first?', options: ['Rises', 'Falls', 'Freezes'], correctIndex: 0, explanation: 'It rises first.' }] },
    readWrite: { title: 'Read: the water cycle', readingPassage: 'The Sun heats the sea and water rises as vapour. High up it cools and forms clouds, which later drop rain.',
      analysisFocus: 'Order of events', evidenceQuestions: [{ prompt: 'What heats the sea?', evidenceSentenceInPassage: 'The Sun heats the sea', options: ['The Sun', 'The Moon', 'Wind'], correctIndex: 0, explanation: 'The passage says the Sun.' }],
      sentenceBuilderTarget: ['The', 'Sun', 'heats', 'water'], sentenceBuilderScrambled: ['water', 'The', 'heats', 'Sun'], fillInTheBlanks: [] },
    kinesthetic: { title: 'Build the cycle', activityFormat: 'process_sequencing', scenario: 'Put the stages of the water cycle in order.',
      interactiveComponents: [{ id: 'c1', name: 'Evaporation', categoryOrSlot: 's1', description: 'Water rises.' }, { id: 'c2', name: 'Condensation', categoryOrSlot: 's2', description: 'Clouds form.' }],
      slotsOrZones: [], simulationVariables: [], challengeTasks: [{ taskPrompt: 'Order the stages.', targetState: 'Ordered', successMessage: 'You did it!' }] },
  };
  const spec = {
    title: 'Order the water cycle', description: 'Drag the stages into order.', subject: 'Science', grade: 'Class 5', topic: 'The Water Cycle',
    modality: 'kinesthetic', activityType: 'process_sequencing', difficulty: 'Medium', learningObjective: 'Order the stages of the water cycle.',
    studentInstructions: 'Tap the stages in order.', estimatedDurationMinutes: 5, starReward: 15,
    learningContent: { overview: 'Water moves from the sea to the sky and back.', keyTakeaway: 'The Sun powers the cycle.' },
    interactionData: {
      availableElements: [{ id: 'e1', label: 'Evaporation' }, { id: 'e2', label: 'Condensation' }, { id: 'e3', label: 'Precipitation' }],
      targetZones: [], correctSolution: { type: 'ordered_sequence', expectedSequence: ['e1', 'e2', 'e3'] },
      validationRules: { allowPartialCredit: true, immediateFeedback: true },
    },
    hints: ['Start with the Sun.'], feedback: { correct: 'Great!', incorrect: 'Try again.' }, completionCriteria: { minimumCorrectPercent: 70 },
    embeddedQuestions: [{ id: 'q1', prompt: 'What starts the water cycle?', options: ['The Sun heating water', 'Snow falling', 'Wind stopping'], correctIndex: 0, explanation: 'Heat lifts water.' }],
  };
  await withGroq(
    (p) => (p.includes('Multimodal Learning Experience Designer') ? modalities : spec),
    async () => {
      const m = await ModalityGenerationService.generateAllModalities({ ...baseInput, conceptMap: conceptMap as any });
      assert.equal(m.modalities.visual.elements.length, 2);
      const s = await ModalityActivityGenerator.generateActivitySpecification({
        ...baseInput, modality: 'kinesthetic', teacherInstruction: 'Order the stages of the water cycle.', sourceContext: LESSON,
      });
      assert.equal(s.specification.interactionData.correctSolution.type, 'ordered_sequence');
      assert.equal(s.specification.subject, 'Science');
    }
  );
});

test('Pipeline: without a Groq key every generator fails loudly instead of inventing content', async () => {
  const saved = { key: ENV.groqApiKey, provider: ENV.aiProvider };
  ENV.groqApiKey = '';
  ENV.aiProvider = 'groq';
  AiProviderService.clearCache();
  try {
    await assert.rejects(() => ConceptExtractionService.extractConcepts({ ...baseInput, excerpt: LESSON }), /GROQ_API_KEY/);
    await assert.rejects(
      () => ActivityGenerationService.generateActivity({ ...baseInput, modality: 'visual', category: 'question_sets', difficulty: 'Easy', chapterContext: LESSON }),
      /GROQ_API_KEY/
    );
    await assert.rejects(() => AssessmentGenerationService.generateAssessment({ ...baseInput, conceptMap: conceptMap as any }), /GROQ_API_KEY/);
    ENV.aiProvider = 'fallback';
    await assert.rejects(() => AssessmentGenerationService.generateAssessment({ ...baseInput, conceptMap: conceptMap as any }), /not supported/);
  } finally {
    ENV.groqApiKey = saved.key;
    ENV.aiProvider = saved.provider;
  }
});
