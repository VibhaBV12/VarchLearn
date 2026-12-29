import test from 'node:test';
import assert from 'node:assert/strict';
import { questionVisualDiagramSchema, kinestheticActivitySchema } from '../src/services/ai/generationSchemas';
import {
  isRenderableVisualDiagram,
  synthesizeVisualFromQuestion,
  QualityValidationService,
} from '../src/services/ai/qualityValidation.service';
import { sanitizeSvgMarkup, stripSpoilerTextFromSvg } from '../src/services/ai/svgSanitizer';
import { buildFlowerChoiceGridSvg, isFlowerChoiceQuestion } from '../src/services/visual/botanicalSvg';
import { VisualDiagramGeneratorService } from '../src/services/ai/visualDiagramGenerator.service';
import { KinestheticActivityGeneratorService } from '../src/services/ai/kinestheticActivityGenerator.service';
import { AiProviderService } from '../src/services/ai/aiProvider.service';
import { ENV } from '../src/config/env';

test('Visual schema rejects empty labeled_diagram, process_flow, dot_groups, and fraction_bar', () => {
  assert.equal(questionVisualDiagramSchema.safeParse({ kind: 'labeled_diagram' }).success, false);
  assert.equal(questionVisualDiagramSchema.safeParse({ kind: 'process_flow', nodes: [{ id: 'a', label: 'Only one' }] }).success, false);
  assert.equal(questionVisualDiagramSchema.safeParse({ kind: 'flow_options', optionDiagrams: [] }).success, false);
  assert.equal(questionVisualDiagramSchema.safeParse({ kind: 'dot_groups' }).success, false);
  assert.equal(questionVisualDiagramSchema.safeParse({ kind: 'fraction_bar', fractionBar: { totalParts: 4, shadedParts: 5 } }).success, false);

  assert.equal(isRenderableVisualDiagram({ kind: 'labeled_diagram' }), false);
  assert.equal(isRenderableVisualDiagram(null), false);
});

test('Visual schema accepts complete dot_groups, fraction_bar, array_grid, place_value, and flow_options', () => {
  assert.equal(
    questionVisualDiagramSchema.safeParse({
      kind: 'dot_groups',
      dotGroups: { groups: 4, perGroup: 3, itemLabel: 'dots', hideCount: true },
    }).success,
    true
  );
  assert.equal(
    questionVisualDiagramSchema.safeParse({
      kind: 'fraction_bar',
      fractionBar: { totalParts: 4, shadedParts: 1, shape: 'rectangle', hideLabel: true },
    }).success,
    true
  );
  assert.equal(
    questionVisualDiagramSchema.safeParse({
      kind: 'array_grid',
      arrayGrid: { rows: 3, cols: 4 },
    }).success,
    true
  );
  assert.equal(
    questionVisualDiagramSchema.safeParse({
      kind: 'place_value',
      placeValue: { hundreds: 2, tens: 3, ones: 4 },
    }).success,
    true
  );
});

test('Deterministic synthesizer parses dot_groups from word numbers and numerals', () => {
  const d1 = synthesizeVisualFromQuestion(
    'A diagram shows twelve dots grouped into four equal piles.',
    'What is the quotient shown by the dot diagram of 12 objects arranged in 4 equal groups?',
    ['3', '2', '6', '4']
  );
  assert.ok(d1);
  assert.equal(d1.kind, 'dot_groups');
  assert.equal(d1.dotGroups?.groups, 4);
  assert.equal(d1.dotGroups?.perGroup, 3);
  assert.equal(d1.dotGroups?.hideCount, true);

  const d2 = synthesizeVisualFromQuestion(
    'Look at 5 equal groups of 4 stars.',
    'How many total stars are shown?',
    ['20', '16', '24', '9']
  );
  assert.ok(d2);
  assert.equal(d2.kind, 'dot_groups');
  assert.equal(d2.dotGroups?.groups, 5);
  assert.equal(d2.dotGroups?.perGroup, 4);
});

test('Deterministic synthesizer parses fraction_bar, array_grid, and place_value', () => {
  const fb = synthesizeVisualFromQuestion(
    'A rectangle is divided into 4 equal parts; one part is shaded.',
    'What fraction does the shaded part represent?',
    ['1/4', '1/2', '3/4', '2/4']
  );
  assert.ok(fb);
  assert.equal(fb.kind, 'fraction_bar');
  assert.equal(fb.fractionBar?.totalParts, 4);
  assert.equal(fb.fractionBar?.shadedParts, 1);
  assert.equal(fb.fractionBar?.shape, 'rectangle');
  assert.equal(fb.fractionBar?.hideLabel, true);

  const fbCircle = synthesizeVisualFromQuestion(
    'A circle is divided into 2 equal parts, one part shaded.',
    'In the picture, what fraction is shaded?',
    ['1/2', '2/2']
  );
  assert.ok(fbCircle);
  assert.equal(fbCircle.kind, 'fraction_bar');
  assert.equal(fbCircle.fractionBar?.totalParts, 2);
  assert.equal(fbCircle.fractionBar?.shadedParts, 1);
  assert.equal(fbCircle.fractionBar?.shape, 'circle');

  const arr = synthesizeVisualFromQuestion(
    'An array shows 3 rows of 4 apples.',
    'How many apples are in the array?',
    ['12', '7', '16', '9']
  );
  assert.ok(arr);
  assert.equal(arr.kind, 'array_grid');
  assert.equal(arr.arrayGrid?.rows, 3);
  assert.equal(arr.arrayGrid?.cols, 4);

  const pv = synthesizeVisualFromQuestion(
    'Blocks show 2 hundreds, 3 tens, and 4 ones.',
    'What number is represented?',
    ['234', '243', '324', '432']
  );
  assert.ok(pv);
  assert.equal(pv.kind, 'place_value');
  assert.equal(pv.placeValue?.hundreds, 2);
  assert.equal(pv.placeValue?.tens, 3);
  assert.equal(pv.placeValue?.ones, 4);
});

test('validateAndRepairAssessment repairs empty labeled_diagram, strips answer leaks, and keeps flow_options aligned', () => {
  const raw = {
    name: 'Division & Flow Visual Check',
    description: 'Verifies visual question repair and alignment.',
    className: 'Class 4',
    subject: 'Mathematics',
    chapter: 'Division',
    topic: 'Equal Grouping',
    totalQuestions: 4,
    totalMarks: 4,
    estimatedMinutes: 6,
    modalityCoverage: { visual: 3, auditory: 1, read_write: 0, kinesthetic: 0 },
    questions: [
      {
        questionType: 'multiple_choice',
        modality: 'visual',
        difficulty: 'Easy',
        marks: 1,
        prompt: 'What is the quotient shown by the dot diagram of 12 objects arranged in 4 equal groups?',
        contextSnippet: 'A diagram shows twelve dots grouped into four equal piles.',
        visualDiagram: { kind: 'labeled_diagram' },
        options: ['3', '2', '6', '4'],
        correctIndex: 0,
        explanation: '12 split into 4 equal groups gives 3 in each group.',
        conceptTested: 'Division',
        learningObjective: 'Read equal groups',
      },
      {
        questionType: 'multiple_choice',
        modality: 'visual',
        difficulty: 'Easy',
        marks: 1,
        prompt: 'Which option correctly describes the first step of grouping?',
        contextSnippet: 'Steps to group objects equally.',
        visualDiagram: {
          kind: 'process_flow',
          nodes: [
            { id: 'n1', label: 'Place the total objects in a line or pile' },
            { id: 'n2', label: 'Share one into each group' },
          ],
        },
        options: [
          'Place the total objects in a line or pile',
          'Multiply the groups together',
          'Throw extra dots away',
          'Guess the answer quickly',
        ],
        correctIndex: 0,
        explanation: 'Start with the total objects.',
        conceptTested: 'Division steps',
        learningObjective: 'Identify first step',
      },
      {
        questionType: 'multiple_choice',
        modality: 'visual',
        difficulty: 'Medium',
        marks: 1,
        prompt: 'Which option shows the correct flow during photosynthesis?',
        options: [
          'Option A: CO₂ → Plant → O₂',
          'Option B: O₂ → Plant → CO₂',
          'Option C: CO₂ → Plant → CO₂',
          'Option D: O₂ → Plant → O₂',
        ],
        correctIndex: 0,
        visualDiagram: {
          kind: 'flow_options',
          optionDiagrams: [
            { label: 'A', steps: ['CO₂', 'Plant', 'O₂'], iconHint: 'plant' },
            { label: 'B', steps: ['O₂', 'Plant', 'CO₂'], iconHint: 'plant' },
            { label: 'C', steps: ['CO₂', 'Plant', 'CO₂'], iconHint: 'plant' },
            { label: 'D', steps: ['O₂', 'Plant', 'O₂'], iconHint: 'plant' },
          ],
        },
        explanation: 'Plants take in carbon dioxide and release oxygen.',
        conceptTested: 'Photosynthesis',
        learningObjective: 'Identify gas flow',
      },
      {
        questionType: 'multiple_choice',
        modality: 'auditory',
        difficulty: 'Easy',
        marks: 1,
        prompt: 'Listen to the teacher: if 8 apples are shared by 2 friends, how many does each get?',
        options: ['4', '2', '6', '8'],
        correctIndex: 0,
        explanation: '8 divided by 2 equals 4.',
        conceptTested: 'Division',
        learningObjective: 'Solve auditory word problem',
      },
    ],
  };

  const result = QualityValidationService.validateAndRepairAssessment(raw);
  assert.equal(result.isValid, true, result.errors.join('; '));
  assert.ok(result.assessment);

  const q1 = result.assessment.questions[0];
  assert.equal(q1.visualDiagram?.kind, 'dot_groups');
  assert.equal(q1.visualDiagram?.dotGroups?.groups, 4);
  assert.equal(q1.visualDiagram?.dotGroups?.perGroup, 3);

  const q2 = result.assessment.questions[1];
  assert.equal(q2.visualDiagram, undefined, 'Answer-leaking process_flow must be stripped');

  const q3 = result.assessment.questions[2];
  assert.equal(q3.visualDiagram?.kind, 'flow_options');
  assert.equal(q3.options[0], 'Option A: CO₂ → Plant → O₂', 'flow_options must not be shuffled out of sync');
  assert.equal(q3.correctIndex, 0);
});

test('SVG sanitizer allows clean educational SVG and blocks scripts, events, external refs, and forbidden tags', () => {
  const valid = `<svg width="460" height="230" viewBox="0 0 460 230"><rect x="4" y="4" width="452" height="222" rx="16" fill="#FAF8FF"/><circle cx="230" cy="115" r="50" fill="#7041C6"/><text x="230" y="120" text-anchor="middle" fill="#fff">Sun</text></svg>`;
  const clean = sanitizeSvgMarkup(valid);
  assert.ok(clean);
  assert.match(clean, /viewBox="0 0 460 230"/);
  assert.match(clean, /role="img"/);
  assert.ok(!/\bwidth="460"/.test(clean), 'hard root width should be stripped for responsive scaling');

  const doubleEscaped = `<svg viewBox=\\"0 0 560 320\\" xmlns=\\"http://www.w3.org/2000/svg\\"><rect x=\\"4\\" y=\\"4\\" width=\\"100\\" height=\\"100\\" fill=\\"#fff\\"/><circle cx=\\"50\\" cy=\\"50\\" r=\\"20\\" fill=\\"#7041C6\\"/></svg>`;
  const unescaped = sanitizeSvgMarkup(doubleEscaped);
  assert.ok(unescaped);
  assert.ok(!unescaped.includes('\\"'), 'double-escaped quotes must be unescaped');
  assert.match(unescaped, /viewBox="0 0 560 320"/);

  assert.equal(sanitizeSvgMarkup(`<svg viewBox="0 0 100 100"><script>alert(1)</script><circle cx="50" cy="50" r="10"/><rect x="0" y="0" width="5" height="5"/></svg>`), null);
  assert.equal(sanitizeSvgMarkup(`<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="10" onclick="alert(1)"/><rect x="0" y="0" width="5" height="5"/></svg>`), null);
  assert.equal(sanitizeSvgMarkup(`<svg viewBox="0 0 100 100"><foreignObject width="50" height="50"><div>x</div></foreignObject><circle cx="50" cy="50" r="10"/></svg>`), null);
  assert.equal(sanitizeSvgMarkup(`<svg viewBox="0 0 100 100"><image href="https://evil.test/x.png"/><circle cx="50" cy="50" r="10"/></svg>`), null);
  assert.equal(sanitizeSvgMarkup(`<svg viewBox="0 0 100 100"><rect x="0" y="0" width="10" height="10" fill="url(https://evil.test/g)"/><circle cx="50" cy="50" r="10"/></svg>`), null);
  assert.equal(sanitizeSvgMarkup(`<svg viewBox="0 0 100 100"></svg>`), null);
});

test('Synthesizer parses place-value totals with non-breaking hyphens and masks asked place', () => {
  const pv = synthesizeVisualFromQuestion(
    'A place\u2011value diagram shows the total 815.',
    'Look at the place\u2011value diagram of the sum 547 + 268. Which digit appears in the tens place of the total?',
    ['8', '1', '5', '0']
  );
  assert.ok(pv);
  assert.equal(pv.kind, 'place_value');
  assert.equal(pv.placeValue?.hundreds, 8);
  assert.equal(pv.placeValue?.tens, 1);
  assert.equal(pv.placeValue?.ones, 5);
  assert.equal(pv.placeValue?.equation, '547 + 268');
  assert.equal(pv.placeValue?.hidePlace, 'tens');

  const tri = synthesizeVisualFromQuestion(
    null,
    'What is the perimeter of triangle ABC if AB = 4 cm, BC = 7 cm and CA = 6 cm?',
    ['17 cm', '11 cm', '13 cm', '18 cm']
  );
  assert.ok(tri);
  assert.equal(tri.kind, 'geometry_shape');
  assert.equal(tri.shape?.type, 'triangle');
  assert.equal(tri.shape?.labels?.base, 'BC = 7 cm');
});

test('Universal VisualDiagramGeneratorService generates sanitized custom_svg for any arbitrary topic', async () => {
  const origFetch = globalThis.fetch;
  const origKey = ENV.groqApiKey;
  const origProvider = ENV.aiProvider;
  const mockSvg = `<svg viewBox="0 0 460 230" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="452" height="222" rx="16" fill="#FAF8FF"/><circle cx="100" cy="115" r="28" fill="#FDE047"/><text x="100" y="165" text-anchor="middle">Egg</text><circle cx="230" cy="115" r="28" fill="#86EFAC"/><text x="230" y="165" text-anchor="middle">?</text><circle cx="360" cy="115" r="28" fill="#C4B5FD"/><text x="360" y="165" text-anchor="middle">Chrysalis</text></svg>`;

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                kind: 'custom_svg',
                caption: 'Butterfly life cycle stages',
                altText: 'Egg leads to missing stage then Chrysalis',
                svgMarkup: mockSvg,
              }),
            },
          },
        ],
      }),
      { status: 200 }
    )) as any;
  ENV.groqApiKey = 'gsk_test';
  ENV.aiProvider = 'groq';
  AiProviderService.clearCache();

  try {
    const asmt = {
      className: 'Class 4',
      subject: 'Science',
      topic: 'Butterfly Life Cycle',
      questions: [
        {
          modality: 'visual',
          prompt: 'Which stage appears right after the egg in a butterfly life cycle?',
          options: ['Caterpillar', 'Adult', 'Pupae', 'Seed'],
          correctAnswer: 'Caterpillar',
          visualDiagram: undefined as any,
        },
      ],
    };
    await VisualDiagramGeneratorService.ensureAssessmentVisualDiagrams(asmt);
    assert.equal(asmt.questions[0].visualDiagram?.kind, 'custom_svg');
    assert.match(asmt.questions[0].visualDiagram?.svgMarkup, /<svg/);
    assert.equal(isRenderableVisualDiagram(asmt.questions[0].visualDiagram), true);
  } finally {
    globalThis.fetch = origFetch;
    ENV.groqApiKey = origKey;
    ENV.aiProvider = origProvider;
  }
});

test('needsVisualIllustrationUpgrade flags plain text-only flow_options for Class 3-4 while preserving rich icons', () => {
  const plainBorrowFlow = {
    kind: 'flow_options',
    optionDiagrams: [
      { label: 'A', steps: ['Borrow 1 ten from tens column', 'Add 10 to units column', 'Subtract 9 from units'] },
      { label: 'B', steps: ['Subtract 9 from units directly'] },
    ],
  };
  assert.equal(VisualDiagramGeneratorService.needsVisualIllustrationUpgrade(plainBorrowFlow, 'Class 4'), true);
  assert.equal(VisualDiagramGeneratorService.needsVisualIllustrationUpgrade(plainBorrowFlow, 'Class 3'), true);
  assert.equal(VisualDiagramGeneratorService.needsVisualIllustrationUpgrade(plainBorrowFlow, 'Class 7'), false);

  const richPhotosynthesis = {
    kind: 'flow_options',
    optionDiagrams: [
      { label: 'A', steps: ['CO₂', 'Plant', 'O₂'], iconHint: 'plant' },
      { label: 'B', steps: ['O₂', 'Plant', 'CO₂'], iconHint: 'plant' },
    ],
  };
  assert.equal(VisualDiagramGeneratorService.needsVisualIllustrationUpgrade(richPhotosynthesis, 'Class 4'), false);

  // Exact States of Matter DB records MUST be flagged for real custom_svg upgrade
  const statesQ1 = {
    kind: 'labeled_diagram',
    nodes: [
      { id: 'n1', label: 'Tightly packed particles' },
      { id: 'n2', label: 'Particles with some space' },
    ],
    connections: [],
  };
  const statesQ2 = {
    kind: 'process_flow',
    nodes: [
      { id: 'n1', label: 'Ice (solid)' },
      { id: 'n2', label: 'Water (liquid)' },
    ],
    connections: [{ from: 'n1', to: 'n2', label: 'warming' }],
  };
  assert.equal(VisualDiagramGeneratorService.needsVisualIllustrationUpgrade(statesQ1, 'Class 4'), true);
  assert.equal(VisualDiagramGeneratorService.needsVisualIllustrationUpgrade(statesQ2, 'Class 4'), true);
});

test('kinestheticActivitySchema validates all 6 activity kinds and rejects invalid references', () => {
  assert.equal(
    kinestheticActivitySchema.safeParse({
      kind: 'simulation_slider',
      title: 'Temperature & Particles',
      instruction: 'Slide temperature to watch particles move.',
      simulationSlider: {
        variableLabel: 'Temperature',
        unit: '°C',
        min: 0,
        max: 120,
        initial: 20,
        states: [
          { maxVal: 0, label: 'Solid', visualKind: 'particles_solid', description: 'Tightly packed.' },
          { maxVal: 100, label: 'Liquid', visualKind: 'particles_liquid', description: 'Some space.' },
          { maxVal: 120, label: 'Gas', visualKind: 'particles_gas', description: 'Spread apart.' },
        ],
      },
    }).success,
    true
  );

  assert.equal(
    kinestheticActivitySchema.safeParse({
      kind: 'sorting_bins',
      title: 'Sort Matter',
      instruction: 'Sort into Solid or Liquid.',
      sortingBins: {
        bins: [{ id: 's', label: 'Solid' }, { id: 'l', label: 'Liquid' }],
        items: [
          { id: '1', label: 'Ice', binId: 's' },
          { id: '2', label: 'Milk', binId: 'l' },
          { id: '3', label: 'Rock', binId: 's' },
        ],
      },
    }).success,
    true
  );

  // Invalid binId must fail
  assert.equal(
    kinestheticActivitySchema.safeParse({
      kind: 'sorting_bins',
      title: 'Bad Sort',
      instruction: 'Bad bin reference.',
      sortingBins: {
        bins: [{ id: 's', label: 'Solid' }, { id: 'l', label: 'Liquid' }],
        items: [
          { id: '1', label: 'Ice', binId: 'UNKNOWN' },
          { id: '2', label: 'Milk', binId: 'l' },
          { id: '3', label: 'Rock', binId: 's' },
        ],
      },
    }).success,
    false
  );

  // drag_fill missing answer from pool must fail
  assert.equal(
    kinestheticActivitySchema.safeParse({
      kind: 'drag_fill',
      title: 'Fill Blank',
      instruction: 'Drag word.',
      dragFill: { sentenceBefore: 'A ', sentenceAfter: ' melts.', answer: 'ice', pool: ['rock', 'sand', 'wood'] },
    }).success,
    false
  );

  // sequence_steps, match_pairs, math_lab valid
  assert.equal(
    kinestheticActivitySchema.safeParse({
      kind: 'sequence_steps',
      title: 'Order Cycle',
      instruction: 'Order stages.',
      sequenceSteps: { steps: ['Egg', 'Larva', 'Pupa', 'Adult'] },
    }).success,
    true
  );
  assert.equal(
    kinestheticActivitySchema.safeParse({
      kind: 'match_pairs',
      title: 'Match States',
      instruction: 'Connect pairs.',
      matchPairs: { pairs: [{ left: 'Solid', right: 'Fixed shape' }, { left: 'Liquid', right: 'Flows' }, { left: 'Gas', right: 'Fills space' }] },
    }).success,
    true
  );
  assert.equal(
    kinestheticActivitySchema.safeParse({
      kind: 'math_lab',
      title: 'Fraction Tiles',
      instruction: 'Build 1 whole.',
      mathLab: { labType: 'fraction_tiles', targetFraction: '1' },
    }).success,
    true
  );
});

test('KinestheticActivityGeneratorService produces topic-exact spec from Groq', async () => {
  const origFetch = globalThis.fetch;
  const origKey = ENV.groqApiKey;
  const origProvider = ENV.aiProvider;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                kind: 'simulation_slider',
                title: 'Heat Water Lab',
                instruction: 'Slide the temperature to watch particles spread out.',
                simulationSlider: {
                  variableLabel: 'Temperature',
                  unit: '°C',
                  min: -10,
                  max: 120,
                  initial: 25,
                  states: [
                    { maxVal: 0, label: 'Ice (Solid)', visualKind: 'particles_solid', description: 'Tightly packed.' },
                    { maxVal: 99, label: 'Water (Liquid)', visualKind: 'particles_liquid', description: 'Flowing.' },
                    { maxVal: 120, label: 'Steam (Gas)', visualKind: 'particles_gas', description: 'Spread wide.' },
                  ],
                },
              }),
            },
          },
        ],
      }),
      { status: 200 }
    )) as any;
  ENV.groqApiKey = 'gsk_test';
  ENV.aiProvider = 'groq';
  AiProviderService.clearCache();

  try {
    const res = await KinestheticActivityGeneratorService.generateActivityForQuestion({
      className: 'Class 4',
      subject: 'Science',
      topic: 'States of Matter',
      prompt: 'You heat a pot of water until steam rises. The water changes into ____.',
      options: ['water vapour', 'ice', 'liquid water', 'sand'],
      correctAnswer: 'water vapour',
    });
    assert.equal(res.activity.kind, 'simulation_slider');
    assert.equal(res.activity.simulationSlider?.states.length, 3);
  } finally {
    globalThis.fetch = origFetch;
    ENV.groqApiKey = origKey;
    ENV.aiProvider = origProvider;
  }
});

test('stripSpoilerTextFromSvg strips leaked option names while keeping neutral A/B/C/D badges', () => {
  const dirty = `<svg viewBox="0 0 560 320" xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="260" height="140"/><text x="24" y="29">A</text><text x="142" y="138">Yellow Chrysanthemum</text><text x="300" y="29">B</text><text x="418" y="138">Red Dahlia</text><text x="24" y="185">C</text><text x="142" y="294">White Jasmine</text><text x="300" y="185">D</text><text x="418" y="294">Blue Hibiscus</text></svg>`;
  const clean = stripSpoilerTextFromSvg(
    dirty,
    ['White jasmine', 'Red dahlia', 'Yellow chrysanthemum', 'Blue hibiscus'],
    'Which picture shows a jasmine flower as described in the lesson?'
  );
  assert.doesNotMatch(clean, /Jasmine|Dahlia|Chrysanthemum|Hibiscus/i);
  assert.match(clean, />A</);
  assert.match(clean, />B</);
  assert.match(clean, />C</);
  assert.match(clean, />D</);
});

test('buildFlowerChoiceGridSvg renders recognizable multi-petal botanical flowers with zero leaked names', () => {
  const opts = ['White jasmine', 'Red dahlia', 'Yellow chrysanthemum', 'Blue hibiscus'];
  assert.equal(isFlowerChoiceQuestion('Which picture shows a jasmine flower?', opts), true);
  const raw = buildFlowerChoiceGridSvg(opts);
  const safe = sanitizeSvgMarkup(raw);
  assert.ok(safe);
  assert.doesNotMatch(safe, /jasmine|dahlia|chrysanthemum|hibiscus/i);
  assert.ok((safe.match(/<path\b/g) || []).length >= 25, 'Should render rich multi-petal botanical paths');
  assert.match(safe, />A</);
  assert.match(safe, />D</);
});

test('ensureAssessmentKinestheticActivities keeps SAME activity kind across Q1 & Q2 with DIFFERENT portions', async () => {
  const origFetch = globalThis.fetch;
  const origKey = ENV.groqApiKey;
  const origProvider = ENV.aiProvider;
  const capturedPrompts: string[] = [];
  let callNum = 0;

  globalThis.fetch = (async (_url: any, init: any) => {
    callNum++;
    const body = JSON.parse(init.body);
    capturedPrompts.push(String(body.messages?.[1]?.content || ''));
    // Call 1 (Q1): chooses sorting_bins for Solid vs Liquid
    // Call 2 (Q2): tries drifting to sequence_steps (must be rejected by lockedKind!)
    // Call 3 (Q2 retry): complies with sorting_bins using different items (Steam, Milk, Stone)
    const payload =
      callNum === 1
        ? {
            kind: 'sorting_bins',
            title: 'Sort Ice & Water',
            instruction: 'Sort into Solid or Liquid.',
            sortingBins: {
              bins: [{ id: 's', label: 'Solid' }, { id: 'l', label: 'Liquid' }],
              items: [
                { id: '1', label: 'Ice', binId: 's' },
                { id: '2', label: 'Juice', binId: 'l' },
                { id: '3', label: 'Book', binId: 's' },
              ],
            },
          }
        : callNum === 2
          ? {
              kind: 'sequence_steps',
              title: 'Wrong Drifted Kind',
              instruction: 'Should be rejected.',
              sequenceSteps: { steps: ['A', 'B', 'C'] },
            }
          : {
              kind: 'sorting_bins',
              title: 'Sort Steam, Oil & Brick',
              instruction: 'Sort into Gas, Liquid, or Solid.',
              sortingBins: {
                bins: [{ id: 'g', label: 'Gas' }, { id: 'l', label: 'Liquid' }, { id: 's', label: 'Solid' }],
                items: [
                  { id: '4', label: 'Steam', binId: 'g' },
                  { id: '5', label: 'Oil', binId: 'l' },
                  { id: '6', label: 'Brick', binId: 's' },
                ],
              },
            };

    return new Response(
      JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(payload) } }] }),
      { status: 200 }
    );
  }) as any;

  ENV.groqApiKey = 'gsk_test';
  ENV.aiProvider = 'groq';
  AiProviderService.clearCache();

  try {
    const asmt = {
      className: 'Class 4',
      subject: 'Science',
      topic: 'Magnets and Poles',
      questions: [
        { modality: 'kinesthetic', prompt: 'Sort iron nail, wood, and steel clip.', options: ['Magnetic', 'Non-magnetic'], correctAnswer: 'Magnetic' },
        { modality: 'kinesthetic', prompt: 'Sort plastic spoon, cobalt bar, and glass cup.', options: ['Magnetic', 'Non-magnetic'], correctAnswer: 'Magnetic' },
      ],
    };
    await KinestheticActivityGeneratorService.ensureAssessmentKinestheticActivities(asmt);
    assert.equal((asmt.questions[0] as any).kinestheticActivity?.kind, 'sorting_bins');
    assert.equal((asmt.questions[1] as any).kinestheticActivity?.kind, 'sorting_bins');
    assert.notEqual(
      (asmt.questions[0] as any).kinestheticActivity?.title,
      (asmt.questions[1] as any).kinestheticActivity?.title
    );
    assert.match(capturedPrompts[1], /MANDATORY CONSISTENCY RULE/);
    assert.match(capturedPrompts[1], /sorting_bins/);
    assert.match(capturedPrompts[1], /Ice, Juice, Book/);
  } finally {
    globalThis.fetch = origFetch;
    ENV.groqApiKey = origKey;
    ENV.aiProvider = origProvider;
  }
});
