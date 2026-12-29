import { z } from 'zod';
import { ModalityKey, ActivityCategory, DifficultyLevel, ScoringMethod } from '../../../../shared/types';

// ==========================================
// 1. CONCEPT MAP & CONCEPT EXTRACTION SCHEMAS
// ==========================================

export const conceptMapSchema = z.object({
  topicTitle: z.string().min(2),
  gradeLevel: z.string().min(2),
  subject: z.string().min(2),
  mainConcepts: z.array(z.string()).min(1),
  supportingConcepts: z.array(z.string()).default([]),
  definitions: z.array(z.object({
    term: z.string().min(1),
    definition: z.string().min(5),
    example: z.string().optional(),
  })).min(1),
  keyTerminology: z.array(z.string()).min(2),
  processesAndMechanisms: z.array(z.object({
    name: z.string().min(2),
    steps: z.array(z.string()).min(1),
    significance: z.string().optional(),
  })).default([]),
  causeAndEffect: z.array(z.object({
    cause: z.string().min(2),
    effect: z.string().min(2),
  })).default([]),
  sequencesAndStages: z.array(z.object({
    sequenceName: z.string().min(2),
    orderedStages: z.array(z.string()).min(2),
  })).default([]),
  comparisons: z.array(z.object({
    itemA: z.string().min(1),
    itemB: z.string().min(1),
    differenceOrRelation: z.string().min(5),
  })).default([]),
  realWorldApplications: z.array(z.string()).min(1),
  importantFacts: z.array(z.string()).min(1),
  misconceptions: z.array(z.object({
    misconception: z.string().min(3),
    correction: z.string().min(5),
  })).default([]),
  learningObjectives: z.array(z.string()).min(1),
  recommendedDiagrams: z.array(z.string()).default([]),
  prerequisiteKnowledge: z.array(z.string()).default([]),
  sourceReferences: z.array(z.string()).default([]),
});

export type ConceptMapPayload = z.infer<typeof conceptMapSchema>;

// ==========================================
// 2. CONCEPT EXPLANATION SCHEMA
// ==========================================

export const conceptExplanationSchema = z.object({
  title: z.string().min(3),
  gradeLevel: z.string().min(2),
  targetAudience: z.string(),
  summary: z.string().min(20),
  sections: z.array(z.object({
    heading: z.string().min(2),
    content: z.string().min(20),
    realWorldConnection: z.string().optional(),
    keyTakeaway: z.string().min(5),
  })).min(1),
  vocabularyHighlights: z.array(z.object({
    term: z.string(),
    meaning: z.string(),
  })).min(1),
  reviewCheckpoints: z.array(z.string()).default([]),
});

export type ConceptExplanationPayload = z.infer<typeof conceptExplanationSchema>;

// ==========================================
// 3. FOUR MODALITY REPRESENTATIONS SCHEMA
// ==========================================

export const visualRepresentationSchema = z.object({
  title: z.string().min(2),
  diagramType: z.enum([
    'concept_map',
    'flowchart',
    'annotated_diagram',
    'comparison_matrix',
    'process_timeline',
    'process_flow',
    'comparison_chart',
    'step_sequence',
    'cycle_diagram',
    'cause_and_effect',
    'hierarchy_tree',
    'structure_function',
  ]).default('annotated_diagram'),
  description: z.string().min(10),
  visualExplanation: z.string().optional(),
  imagePrompt: z.string().optional(),
  imageUrl: z.string().optional(),
  elements: z.array(z.object({
    id: z.string(),
    label: z.string(),
    description: z.string(),
    x: z.number().min(0).max(100),
    y: z.number().min(0).max(100),
    role: z.string().optional(),
    imageUrl: z.string().optional(),
  })).min(2),
  connections: z.array(z.object({
    from: z.string(),
    to: z.string(),
    label: z.string().optional(),
  })).default([]),
  svgSpecification: z.object({
    viewBox: z.string().default('0 0 100 100'),
    themeColor: z.string().default('#7041C6'),
    instructions: z.string().default('Inspect the visual diagram components.'),
  }).optional(),
});

export const auditoryRepresentationSchema = z.object({
  title: z.string().min(2),
  narrationScript: z.string().min(30),
  speakerInstructions: z.string().default('Speak clearly at an engaging, moderate tempo suitable for the grade level.'),
  audioSegments: z.array(z.object({
    index: z.number().int().min(1),
    title: z.string(),
    transcriptSnippet: z.string().min(10),
    soundCue: z.string().optional(),
    keyListenFor: z.string(),
    learningObjective: z.string().optional(),
  })).min(1),
  listeningQuestions: z.array(z.object({
    prompt: z.string().min(5),
    options: z.array(z.string()).min(2).max(4),
    correctIndex: z.number().int().min(0),
    hint: z.string().optional(),
    explanation: z.string(),
  })).min(1),
});

export const readWriteRepresentationSchema = z.object({
  title: z.string().min(2),
  readingPassage: z.string().min(40),
  analysisFocus: z.string().min(5),
  evidenceQuestions: z.array(z.object({
    prompt: z.string().min(5),
    evidenceSentenceInPassage: z.string().min(5),
    options: z.array(z.string()).min(2).max(4),
    correctIndex: z.number().int().min(0),
    explanation: z.string(),
  })).min(1),
  sentenceBuilderTarget: z.array(z.string()).min(3),
  sentenceBuilderScrambled: z.array(z.string()).min(3),
  fillInTheBlanks: z.array(z.object({
    sentenceWithBlank: z.string().min(5),
    blankAnswer: z.string().min(1),
    options: z.array(z.string()).min(2).max(4),
    explanation: z.string(),
  })).default([]),
});

export const kinestheticRepresentationSchema = z.object({
  title: z.string().min(2),
  activityFormat: z.enum(['model_assembly', 'virtual_experiment', 'process_sequencing', 'cause_and_effect_sandbox', 'sorting_challenge']),
  scenario: z.string().min(15),
  interactiveComponents: z.array(z.object({
    id: z.string(),
    name: z.string(),
    categoryOrSlot: z.string(),
    description: z.string(),
    behaviorOnInteract: z.string().optional(),
  })).min(2),
  slotsOrZones: z.array(z.object({
    id: z.string(),
    label: z.string(),
    expectedComponentId: z.string(),
    feedbackOnMatch: z.string(),
  })).default([]),
  simulationVariables: z.array(z.object({
    name: z.string(),
    label: z.string(),
    min: z.number().default(1),
    max: z.number().default(3),
    initial: z.number().default(1),
    optimalValue: z.number().default(2),
    unit: z.string().optional(),
    explanation: z.string(),
  })).default([]),
  challengeTasks: z.array(z.object({
    taskPrompt: z.string().min(5),
    targetState: z.string().min(3),
    successMessage: z.string().min(5),
  })).min(1),
});

export const consistencyMetricsSchema = z.object({
  consistencyScore: z.number().min(0).max(100).default(100),
  centralConcept: z.string(),
  learningObjectivesAlignment: z.array(z.string()).default([]),
  isConsistent: z.boolean().default(true),
  reviewWarnings: z.array(z.string()).default([]),
});

export type ConsistencyMetricsPayload = z.infer<typeof consistencyMetricsSchema>;

export const allModalitiesRepresentationSchema = z.object({
  topicTitle: z.string(),
  gradeLevel: z.string(),
  visual: visualRepresentationSchema,
  auditory: auditoryRepresentationSchema,
  readWrite: readWriteRepresentationSchema,
  kinesthetic: kinestheticRepresentationSchema,
  consistencyMetrics: consistencyMetricsSchema.optional(),
});

export type AllModalitiesPayload = z.infer<typeof allModalitiesRepresentationSchema>;

// ==========================================
// 4. ACTIVITY GENERATION SCHEMAS
// ==========================================

export const visualLearningDataSchema = z.object({
  visualType: z.enum(['annotated_diagram', 'process_flow', 'concept_map', 'comparison_chart']).default('annotated_diagram'),
  title: z.string().min(2),
  description: z.string().min(5),
  nodes: z.array(z.object({
    id: z.string(),
    label: z.string(),
    role: z.string().default(''),
    description: z.string(),
    x: z.number().min(0).max(100),
    y: z.number().min(0).max(100),
    color: z.string().optional(),
    icon: z.string().optional(),
  })).min(2),
  connections: z.array(z.object({
    from: z.string(),
    to: z.string(),
    label: z.string().optional(),
    style: z.enum(['solid', 'dashed']).default('solid'),
  })).default([]),
  instructions: z.string().default('Tap each interactive component on the diagram to inspect its structure and role.'),
  inspectionTasks: z.array(z.string()).default([]),
  challenge: z.object({
    prompt: z.string(),
    targetNodeId: z.string(),
    options: z.array(z.object({ id: z.string(), label: z.string() })),
  }).optional(),
});

export const auditoryLearningDataSchema = z.object({
  audioTitle: z.string().min(2),
  narrationScript: z.string().min(20),
  speakerInstructions: z.string().optional(),
  segments: z.array(z.object({
    index: z.number().int().min(1),
    title: z.string(),
    transcriptSnippet: z.string(),
    soundCue: z.string().optional(),
    listenTarget: z.string(),
    durationSec: z.number().default(5),
  })).min(1),
  listeningExercises: z.array(z.object({
    id: z.string(),
    prompt: z.string(),
    requiredSegmentIndex: z.number().optional(),
    options: z.array(z.string()).min(2),
    correctIndex: z.number().int().min(0),
    explanation: z.string(),
  })).min(1),
  recapScript: z.string().optional(),
});

export const readWriteLearningDataSchema = z.object({
  passageTitle: z.string().min(2),
  structuredPassage: z.string().min(20),
  analysisFocus: z.string().default('Close reading and evidence synthesis'),
  vocabularyNotes: z.array(z.object({
    term: z.string(),
    definition: z.string(),
    contextSentence: z.string().default(''),
  })).default([]),
  fillInBlanks: z.array(z.object({
    sentenceWithBlank: z.string(),
    blankAnswer: z.string(),
    options: z.array(z.string()).min(2),
    explanation: z.string().default(''),
  })).default([]),
  termPairs: z.array(z.object({
    term: z.string(),
    definition: z.string(),
  })).default([]),
  sentenceBuilder: z.object({
    targetSentence: z.array(z.string()),
    scrambledWords: z.array(z.string()),
    contextHint: z.string().optional(),
  }).optional(),
});

export const kinestheticLearningDataSchema = z.object({
  kinestheticType: z.enum(['process_sequencing', 'model_assembly', 'category_sorting', 'variable_simulation']),
  scenario: z.string().min(5),
  instructions: z.string().min(5),
  processSteps: z.array(z.object({
    id: z.string(),
    stepNumber: z.number().int().min(1),
    label: z.string(),
    description: z.string(),
  })).optional(),
  modelComponents: z.array(z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
  })).optional(),
  workbenchSlots: z.array(z.object({
    id: z.string(),
    label: z.string(),
    expectedComponentId: z.string(),
    feedbackOnMatch: z.string(),
  })).optional(),
  sortingBuckets: z.array(z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
  })).optional(),
  sortingItems: z.array(z.object({
    id: z.string(),
    text: z.string(),
    bucketId: z.string(),
  })).optional(),
  simulationVariables: z.array(z.object({
    name: z.string(),
    label: z.string(),
    min: z.number().default(1),
    max: z.number().default(3),
    initial: z.number().default(1),
    optimalValue: z.number().default(2),
    unit: z.string().optional(),
    explanation: z.string(),
  })).optional(),
  goalMessage: z.string().default('Harmonize and balance the interactive system.'),
  completionFeedback: z.string().default('System successfully completed and balanced!'),
});

export const activityQuestionSchema = z.object({
  type: z.enum(['academic', 'general']).default('academic'),
  prompt: z.string().min(5),
  options: z.array(z.string().min(1)).min(2).max(5),
  correctIndex: z.number().int().min(0),
  hint: z.string().optional(),
  explanation: z.string().optional(),
}).refine((q) => q.correctIndex < q.options.length, {
  message: 'correctIndex must be within options bounds',
});

export const activityCustomizationSchema = z.object({
  gameTheme: z.string().min(2),
  backgroundStyle: z.string().min(2),
  objects: z.array(z.string()).min(1),
  visualsDescription: z.string().min(2),
  mission: z.string().min(2),
  instructions: z.string().min(5),
  vocabulary: z.array(z.string()).min(1),
  scenario: z.string().min(3),
  rewardSteps: z.array(z.string()).min(1),
  progressStages: z.array(z.string()).min(1),
  learningExperience: z.union([
    visualLearningDataSchema,
    auditoryLearningDataSchema,
    readWriteLearningDataSchema,
    kinestheticLearningDataSchema,
    z.record(z.any()),
  ]).optional(),
  learningInput: z.object({
    diagramTitle: z.string().optional(),
    diagramParts: z.array(z.object({
      id: z.string(),
      label: z.string(),
      description: z.string(),
      // Coordinates are optional: the visual engine auto-lays-out missing or colliding positions.
      x: z.number().optional(),
      y: z.number().optional(),
      emoji: z.string().optional(),
    })).optional(),
    connections: z.array(z.object({
      from: z.string(),
      to: z.string(),
      label: z.string().optional(),
    })).optional(),
    /** Picture cards for Visual games: memory match, picture sequence, maze collectibles, jigsaw captions. */
    visualItems: z.array(z.object({
      id: z.string().optional(),
      label: z.string().min(1),
      emoji: z.string().optional(),
      caption: z.string().optional(),
    })).optional(),
    soundSequence: z.object({ transcript: z.string(), cues: z.array(z.string()), target: z.array(z.string()) }).optional(),
    termPairs: z.array(z.object({ term: z.string(), definition: z.string() })).optional(),
    crossword: z.array(z.object({ clue: z.string(), answer: z.string() })).optional(),
    fillInBlanks: z.array(z.object({ sentenceWithBlank: z.string(), blankAnswer: z.string(), options: z.array(z.string()) })).optional(),
    wordSearch: z.object({ words: z.array(z.string()) }).optional(),
    sorting: z.object({ buckets: z.array(z.string()), items: z.array(z.object({ text: z.string(), bucket: z.string() })) }).optional(),
    /** true when visualItems are in a real-world order (life cycle, process, timeline) */
    isSequence: z.boolean().optional(),
    audioTranscript: z.string().optional(),
    audioSegments: z.array(z.any()).optional(),
    readingPassage: z.string().optional(),
    sentenceBuilderTarget: z.array(z.string()).optional(),
    sentenceBuilderScrambled: z.array(z.string()).optional(),
    interactiveModelParts: z.array(z.string()).optional(),
    interactiveComponents: z.array(z.any()).optional(),
    slots: z.array(z.any()).optional(),
    simulationVariables: z.array(z.any()).optional(),
    experimentGoal: z.string().optional(),
  }).optional(),
});

export const generatedActivitySchema = z.object({
  name: z.string().min(3),
  gameType: z.string().min(2),
  targetAbility: z.string().min(3),
  estimatedMinutes: z.number().int().min(1).max(30).default(5),
  starReward: z.number().int().min(5).max(50).default(15),
  customization: activityCustomizationSchema,
  questions: z.array(activityQuestionSchema).min(1),
});

export type GeneratedActivityData = z.infer<typeof generatedActivitySchema>;

// ==========================================
// 5. ASSESSMENT GENERATION SCHEMAS
// ==========================================

export const visualOptionDiagramSchema = z.object({
  label: z.string(),
  steps: z.array(z.string()).min(1).max(4),
  iconHint: z.string().optional(),
  fraction: z.object({
    numerator: z.number().int().min(0),
    denominator: z.number().int().min(1),
  }).optional(),
});

export const questionVisualDiagramSchema = z.object({
  kind: z.enum([
    'flow_options',
    'labeled_diagram',
    'fraction_compare',
    'fraction_bar',
    'geometry_shape',
    'process_flow',
    'comparison_cards',
    'dot_groups',
    'array_grid',
    'place_value',
    'custom_svg',
  ]),
  caption: z.string().optional(),
  altText: z.string().optional(),
  svgMarkup: z.string().optional(),
  optionDiagrams: z.array(visualOptionDiagramSchema).optional(),
  nodes: z.array(z.object({
    id: z.string(),
    label: z.string(),
    role: z.string().optional(),
    color: z.string().optional(),
  })).optional(),
  connections: z.array(z.object({
    from: z.string(),
    to: z.string(),
    label: z.string().optional(),
  })).optional(),
  fractions: z.array(z.object({
    label: z.string(),
    numerator: z.number().int().min(0),
    denominator: z.number().int().min(1),
    highlight: z.boolean().optional(),
  })).optional(),
  fractionBar: z.object({
    totalParts: z.number().int().min(2).max(24),
    shadedParts: z.number().int().min(0).max(24),
    shape: z.enum(['rectangle', 'circle']).optional(),
    label: z.string().optional(),
    hideLabel: z.boolean().optional(),
  }).optional(),
  dotGroups: z.object({
    groups: z.number().int().min(1).max(12),
    perGroup: z.number().int().min(1).max(20),
    itemLabel: z.string().optional(),
    hideCount: z.boolean().optional(),
  }).optional(),
  arrayGrid: z.object({
    rows: z.number().int().min(1).max(12),
    cols: z.number().int().min(1).max(12),
    label: z.string().optional(),
  }).optional(),
  placeValue: z.object({
    thousands: z.number().int().min(0).max(9).optional(),
    hundreds: z.number().int().min(0).max(9).optional(),
    tens: z.number().int().min(0).max(9).optional(),
    ones: z.number().int().min(0).max(9).optional(),
    equation: z.string().optional(),
    hidePlace: z.enum(['thousands', 'hundreds', 'tens', 'ones']).optional(),
  }).optional(),
  shape: z.object({
    type: z.enum(['circle', 'rectangle', 'square', 'triangle']),
    labels: z.record(z.string()).optional(),
  }).optional(),
}).superRefine((d, ctx) => {
  switch (d.kind) {
    case 'flow_options':
      if (!d.optionDiagrams || d.optionDiagrams.length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'flow_options requires at least 2 optionDiagrams' });
      }
      break;
    case 'labeled_diagram':
    case 'process_flow':
    case 'comparison_cards':
      if (!d.nodes || d.nodes.length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${d.kind} requires at least 2 nodes` });
      }
      break;
    case 'fraction_compare': {
      const hasFracs = Array.isArray(d.fractions) && d.fractions.length >= 1;
      const hasOptFracs = Array.isArray(d.optionDiagrams) && d.optionDiagrams.some((o) => Boolean(o.fraction));
      if (!hasFracs && !hasOptFracs) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'fraction_compare requires fractions or optionDiagrams with fraction' });
      }
      break;
    }
    case 'fraction_bar':
      if (!d.fractionBar || d.fractionBar.totalParts < 2 || d.fractionBar.shadedParts > d.fractionBar.totalParts) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'fraction_bar requires valid fractionBar with shadedParts <= totalParts' });
      }
      break;
    case 'geometry_shape':
      if (!d.shape || !d.shape.type) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'geometry_shape requires shape.type' });
      }
      break;
    case 'dot_groups':
      if (!d.dotGroups || d.dotGroups.groups < 1 || d.dotGroups.perGroup < 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'dot_groups requires groups >= 1 and perGroup >= 1' });
      }
      break;
    case 'array_grid':
      if (!d.arrayGrid || d.arrayGrid.rows < 1 || d.arrayGrid.cols < 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'array_grid requires rows >= 1 and cols >= 1' });
      }
      break;
    case 'place_value': {
      const pv = d.placeValue;
      const total = (pv?.thousands || 0) + (pv?.hundreds || 0) + (pv?.tens || 0) + (pv?.ones || 0);
      if (!pv || total < 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'place_value requires at least one non-zero block count' });
      }
      break;
    }
    case 'custom_svg':
      if (!d.svgMarkup || !/<svg\b/i.test(d.svgMarkup) || !/<\/svg>/i.test(d.svgMarkup)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'custom_svg requires valid <svg>...</svg> markup' });
      }
      break;
  }
});

export const semanticDiagramSchema = z.object({
  archetype: z.enum(['layered_cross_section', 'callout_identify', 'dual_comparison', 'process_cycle']),
  sceneTheme: z.enum(['plant_soil', 'seed_depth', 'earth_layers', 'water_cycle', 'circuit_board', 'generic_labeled']),
  title: z.string().optional(),
  caption: z.string().optional(),
  boundaryLabel: z.string().optional(),
  anomaly: z.object({
    partId: z.string().min(1),
    placement: z.enum(['above_boundary', 'below_boundary', 'reversed_flow']),
    description: z.string().optional(),
  }).optional(),
  parts: z.array(z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    zone: z.enum(['above', 'boundary', 'below']),
    role: z.string().optional(),
    calloutLetter: z.string().optional(),
  })).min(2),
  showPartLabels: z.boolean(),
});

export const comparisonSimSchema = z.object({
  variableLabel: z.string().min(1),
  unit: z.string().default(''),
  min: z.number(),
  max: z.number(),
  outcomeLabel: z.string().min(1),
  outcomeUnit: z.string().default(''),
  visualScene: z.enum(['seed_depth', 'plant_sunlight', 'bar_compare', 'ramp_speed', 'thermal_compare']),
  entityA: z.object({ id: z.literal('A'), label: z.string().min(1), initialValue: z.number(), locked: z.boolean().optional() }),
  entityB: z.object({ id: z.literal('B'), label: z.string().min(1), initialValue: z.number(), locked: z.boolean().optional() }),
  outcomeCurve: z.object({
    optimalValue: z.number(),
    maxOutcome: z.number(),
    minOutcome: z.number(),
    spread: z.number().positive(),
  }),
  question: z.string().min(5),
  correctEntityId: z.enum(['A', 'B', 'equal']),
  explanation: z.string().min(5),
});

export const dragDropDiagramSchema = z.object({
  diagram: semanticDiagramSchema,
  labels: z.array(z.object({ id: z.string().min(1), text: z.string().min(1) })).min(2),
  targets: z.array(z.object({ id: z.string().min(1), partId: z.string().min(1), expectedLabelId: z.string().min(1) })).min(2),
  hideMcqOptions: z.literal(true).default(true),
}).superRefine((d, ctx) => {
  if (d.diagram.showPartLabels) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'dragDropDiagram.diagram.showPartLabels must be false before submission' });
  }
  if (d.labels.length !== d.targets.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'labels and targets must have a 1:1 count' });
  }
  const partIds = new Set(d.diagram.parts.map((p) => p.id));
  const labelIds = new Set(d.labels.map((l) => l.id));
  for (const t of d.targets) {
    if (!partIds.has(t.partId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `target references unknown partId "${t.partId}"` });
    }
    if (!labelIds.has(t.expectedLabelId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `target references unknown expectedLabelId "${t.expectedLabelId}"` });
    }
  }
});

export const kinestheticActivitySchema = z.object({
  kind: z.enum([
    'sorting_bins',
    'sequence_steps',
    'match_pairs',
    'drag_fill',
    'simulation_slider',
    'comparison_sim',
    'drag_drop_diagram',
    'math_lab',
  ]),
  title: z.string().min(2).max(120),
  instruction: z.string().min(5).max(240),
  hideMcqOptions: z.boolean().optional(),
  sortingBins: z.object({
    bins: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) })).min(2).max(4),
    items: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), binId: z.string().min(1) })).min(3).max(9),
  }).optional(),
  sequenceSteps: z.object({
    steps: z.array(z.string().min(1)).min(3).max(6),
  }).optional(),
  matchPairs: z.object({
    pairs: z.array(z.object({ left: z.string().min(1), right: z.string().min(1) })).min(3).max(6),
  }).optional(),
  dragFill: z.object({
    sentenceBefore: z.string(),
    sentenceAfter: z.string(),
    answer: z.string().min(1),
    pool: z.array(z.string().min(1)).min(3).max(6),
  }).optional(),
  simulationSlider: z.object({
    variableLabel: z.string().min(1),
    unit: z.string().default(''),
    min: z.number(),
    max: z.number(),
    initial: z.number(),
    states: z.array(z.object({
      maxVal: z.number(),
      label: z.string().min(1),
      visualKind: z.enum([
        'particles_solid',
        'particles_liquid',
        'particles_gas',
        'thermometer',
        'bar',
        'plant_growth',
        'circuit',
        'depth_scale',
        'growth_bar',
        'level_gauge',
        'temperature_gauge',
      ]),
      description: z.string().min(2),
    })).min(2).max(5),
  }).optional(),
  comparisonSim: comparisonSimSchema.optional(),
  dragDropDiagram: dragDropDiagramSchema.optional(),
  mathLab: z.object({
    labType: z.enum([
      'fraction_tiles',
      'array_builder',
      'virtual_money',
      'area_perimeter',
      'number_line',
      'balance_scale',
      'plant_label',
    ]),
    targetValue: z.number().optional(),
    targetFraction: z.string().optional(),
  }).optional(),
}).superRefine((s, ctx) => {
  switch (s.kind) {
    case 'sorting_bins': {
      if (!s.sortingBins) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'sorting_bins requires sortingBins' });
        return;
      }
      const binIds = new Set(s.sortingBins.bins.map((b) => b.id));
      if (!s.sortingBins.items.every((it) => binIds.has(it.binId))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'every sortingBins item must reference an existing binId' });
      }
      break;
    }
    case 'sequence_steps':
      if (!s.sequenceSteps || s.sequenceSteps.steps.length < 3) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'sequence_steps requires at least 3 steps' });
      }
      break;
    case 'match_pairs':
      if (!s.matchPairs || s.matchPairs.pairs.length < 3) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'match_pairs requires at least 3 pairs' });
      }
      break;
    case 'drag_fill':
      if (!s.dragFill || !s.dragFill.pool.includes(s.dragFill.answer)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'drag_fill requires pool to include exact answer' });
      }
      break;
    case 'simulation_slider':
      if (!s.simulationSlider || s.simulationSlider.max <= s.simulationSlider.min || s.simulationSlider.states.length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'simulation_slider requires max > min and at least 2 states' });
      }
      break;
    case 'comparison_sim':
      if (!s.comparisonSim || s.comparisonSim.max <= s.comparisonSim.min) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'comparison_sim requires valid comparisonSim with max > min' });
      }
      break;
    case 'drag_drop_diagram':
      if (!s.dragDropDiagram) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'drag_drop_diagram requires dragDropDiagram' });
      }
      break;
    case 'math_lab':
      if (!s.mathLab) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'math_lab requires mathLab' });
      }
      break;
  }
});

export const assessmentQuestionSchema = z.object({
  id: z.string().optional(),
  questionType: z.enum([
    'multiple_choice',
    'multiple_select',
    'true_false_justification',
    'fill_in_the_blank',
    'ordering_sequence',
    'matching_classification',
    'assertion_reasoning',
    'diagram_interpretation',
    'short_answer_rubric',
  ]),
  modality: z.enum(['visual', 'auditory', 'read_write', 'kinesthetic']),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']),
  marks: z.number().int().min(1).max(10).default(1),
  prompt: z.string().min(5),
  contextSnippet: z.string().optional(),
  visualDiagram: questionVisualDiagramSchema.optional(),
  kinestheticActivity: kinestheticActivitySchema.optional(),
  options: z.array(z.string()).optional(),
  correctAnswer: z.union([z.string(), z.number(), z.array(z.string()), z.array(z.number())]),
  correctIndex: z.number().int().min(0).optional(),
  hint: z.string().optional(),
  explanation: z.string().min(5),
  conceptTested: z.string().min(2),
  learningObjective: z.string().min(2),
  rubric: z.object({
    criteria: z.string(),
    fullMarksCondition: z.string(),
    partialMarksCondition: z.string().optional(),
    zeroMarksCondition: z.string().optional(),
  }).optional(),
});

export type AssessmentQuestionPayload = z.infer<typeof assessmentQuestionSchema>;

export const generatedAssessmentSchema = z.object({
  name: z.string().min(3),
  description: z.string().min(10),
  className: z.string(),
  subject: z.string(),
  chapter: z.string(),
  topic: z.string(),
  totalQuestions: z.number().int().min(1),
  totalMarks: z.number().int().min(1),
  estimatedMinutes: z.number().int().min(5).max(120).default(20),
  modalityCoverage: z.object({
    visual: z.number().int().min(0),
    auditory: z.number().int().min(0),
    read_write: z.number().int().min(0),
    kinesthetic: z.number().int().min(0),
  }),
  questions: z.array(assessmentQuestionSchema).min(4),
});

export type GeneratedAssessmentPayload = z.infer<typeof generatedAssessmentSchema>;
