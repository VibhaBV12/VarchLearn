export type ModalityKey = 'visual' | 'auditory' | 'read_write' | 'kinesthetic';

export type ActivityCategory = 'games_puzzles' | 'question_sets';

export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard';

export type ApprovalStatus = 'Approved' | 'Pending Review' | 'Rejected' | 'Archived';

export type ScoringMethod = 'time_and_correctness' | 'correctness_only';

export type MascotId = 'vee' | 'pixie' | 'echo' | 'winky' | 'bouncy';

export type MascotExpression =
  | 'happy'
  | 'excited'
  | 'curious'
  | 'thinking'
  | 'surprised'
  | 'encouraging'
  | 'celebrating';

export type UserRole = 'student' | 'admin';

export interface ClassGroup {
  id: string;
  name: string; // e.g. "Class 5"
  section: string; // e.g. "A"
  gradeLevel: number; // e.g. 5
  studentCount: number;
  subjects: string[];
  createdAt: string;
}

export interface ModalityScores {
  visual: number; // 0-100
  auditory: number; // 0-100
  read_write: number; // 0-100
  kinesthetic: number; // 0-100
}

export interface AssessmentResultRecord {
  id: string;
  assessmentId: string;
  assessmentName: string;
  studentId: string;
  completedAt: string;
  scores: ModalityScores;
  totalTimeSeconds: number;
  scoringMethodUsed: ScoringMethod;
}

export interface DifficultyAdjustmentRecord {
  id: string;
  date: string;
  modality: ModalityKey;
  fromDifficulty: DifficultyLevel;
  toDifficulty: DifficultyLevel;
  reason: string;
}

export interface Student {
  id: string;
  name: string;
  username: string;
  classId: string;
  className: string;
  passwordHash: string; // Simulated frontend-only mock
  recoveryPin: string; // Simulated 4-digit PIN
  avatarMascot: MascotId;
  status: 'Active' | 'Inactive';
  registrationDate: string;
  stars: number;
  completedActivitiesCount: number;
  badges: string[];
  latestAssessmentResult: AssessmentResultRecord | null;
  assessmentHistory: AssessmentResultRecord[];
  currentAdaptedDifficulty: Record<ModalityKey, DifficultyLevel>;
  difficultyHistory: DifficultyAdjustmentRecord[];
}

export interface QuestionItem {
  id: string;
  type: 'academic' | 'general';
  prompt: string;
  options: string[];
  correctIndex: number;
  hint?: string;
  explanation?: string;
}

export interface VisualDiagramNode {
  id: string;
  label: string;
  role: string;
  description: string;
  x: number; // 0..100 %
  y: number; // 0..100 %
  color?: string;
  icon?: string;
  imageUrl?: string;
  category?: string;
}

export interface VisualDiagramConnection {
  from: string;
  to: string;
  label?: string;
  style?: 'solid' | 'dashed';
}

export interface VisualLearningData {
  visualType: 'annotated_diagram' | 'process_flow' | 'concept_map' | 'comparison_chart' | 'cycle_diagram' | 'cause_and_effect' | 'classification_tree';
  title: string;
  description: string;
  visualExplanation?: string;
  imagePrompt?: string;
  imageUrl?: string;
  nodes: VisualDiagramNode[];
  connections: VisualDiagramConnection[];
  instructions: string;
  inspectionTasks: string[];
  challenge?: {
    prompt: string;
    targetNodeId: string;
    options: { id: string; label: string }[];
  };
}

export interface AuditoryAudioSegment {
  index: number;
  title: string;
  transcriptSnippet: string;
  soundCue?: string;
  listenTarget: string;
  durationSec: number;
}

export interface AuditoryListeningExercise {
  id: string;
  prompt: string;
  requiredSegmentIndex?: number;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface AuditoryLearningData {
  audioTitle: string;
  narrationScript: string;
  speakerInstructions?: string;
  segments: AuditoryAudioSegment[];
  listeningExercises: AuditoryListeningExercise[];
  recapScript?: string;
}

export interface ReadWriteVocabularyNote {
  term: string;
  definition: string;
  contextSentence: string;
}

export interface ReadWriteFillInBlank {
  sentenceWithBlank: string;
  blankAnswer: string;
  options: string[];
  explanation: string;
}

export interface ReadWriteTermPair {
  term: string;
  definition: string;
}

export interface ReadWriteLearningData {
  passageTitle: string;
  structuredPassage: string;
  analysisFocus: string;
  vocabularyNotes: ReadWriteVocabularyNote[];
  fillInBlanks: ReadWriteFillInBlank[];
  termPairs: ReadWriteTermPair[];
  sentenceBuilder?: {
    targetSentence: string[];
    scrambledWords: string[];
    contextHint?: string;
  };
}

export interface KinestheticProcessStep {
  id: string;
  stepNumber: number; // 1-based correct order
  label: string;
  description: string;
}

export interface KinestheticComponent {
  id: string;
  name: string;
  description: string;
}

export interface KinestheticSlot {
  id: string;
  label: string;
  expectedComponentId: string;
  feedbackOnMatch: string;
}

export interface KinestheticSortingBucket {
  id: string;
  name: string;
  description: string;
}

export interface KinestheticSortingItem {
  id: string;
  text: string;
  bucketId: string;
}

export interface KinestheticSimulationVariable {
  name: string;
  label: string;
  min: number;
  max: number;
  initial: number;
  optimalValue: number;
  unit?: string;
  explanation: string;
}

export interface KinestheticLearningData {
  kinestheticType: 'process_sequencing' | 'model_assembly' | 'category_sorting' | 'variable_simulation';
  scenario: string;
  instructions: string;
  processSteps?: KinestheticProcessStep[];
  modelComponents?: KinestheticComponent[];
  workbenchSlots?: KinestheticSlot[];
  sortingBuckets?: KinestheticSortingBucket[];
  sortingItems?: KinestheticSortingItem[];
  simulationVariables?: KinestheticSimulationVariable[];
  goalMessage: string;
  completionFeedback: string;
}

export type SupportedActivityType =
  // Visual
  | 'diagram_labelling'
  | 'diagram_completion'
  | 'visual_matching'
  | 'concept_map_completion'
  | 'flowchart_construction'
  // Auditory
  | 'listen_and_identify'
  | 'listen_and_sequence'
  | 'listen_and_complete'
  | 'spoken_explanation'
  // Read/Write
  | 'reading_comprehension'
  | 'fill_missing_info'
  | 'vocabulary_matching'
  | 'sentence_building'
  | 'note_completion'
  // Kinesthetic
  | 'drag_and_drop_assembly'
  | 'process_sequencing'
  | 'sorting_categorisation'
  | 'variable_simulation';

export type ActivityRendererType =
  | 'DiagramLabelRenderer'
  | 'VisualMatchingRenderer'
  | 'AudioSequenceRenderer'
  | 'ListeningComprehensionRenderer'
  | 'ReadingChallengeRenderer'
  | 'FillBlankRenderer'
  | 'DragDropRenderer'
  | 'SequenceBuilderRenderer'
  | 'SortingRenderer'
  | 'VariableSimulationRenderer';

export interface ActivitySpecification {
  schemaVersion: '2.0.0';
  id: string;
  title: string;
  description: string;
  subject: string;
  grade: string;
  topic: string;
  conceptId?: string;
  modality: ModalityKey;
  activityType: SupportedActivityType;
  rendererType: ActivityRendererType;
  difficulty: DifficultyLevel;
  learningObjective: string;
  studentInstructions: string;
  teacherPrompt?: string;
  estimatedDurationMinutes: number;
  starReward: number;
  requiredMaterials?: string[];
  expectedOutcome?: string;
  assessmentCriteria?: string;
  sourceReferences?: string[];
  alternativeResolved?: {
    originalRequest: string;
    resolvedType: SupportedActivityType;
    reason: string;
  };
  learningContent: {
    overview: string;
    demonstration?: {
      type: 'diagram_inspection' | 'audio_narration' | 'reading_notes' | 'simulation_preview';
      data: any;
    };
    keyTakeaway: string;
  };
  interactionData: {
    availableElements: Array<{
      id: string;
      label: string;
      description?: string;
      assetKey?: string;
      color?: string;
      data?: any;
    }>;
    targetZones?: Array<{
      id: string;
      label: string;
      expectedElementId?: string;
      category?: string;
      orderIndex?: number;
      feedbackOnMatch?: string;
    }>;
    correctSolution: {
      type: 'ordered_sequence' | 'element_mapping' | 'category_bins' | 'variable_state' | 'text_fill';
      expectedSequence?: string[];
      expectedPairs?: Array<{ elementId: string; zoneId: string }>;
      expectedCategories?: Record<string, string[]>;
      expectedVariables?: Record<string, number>;
      expectedFills?: Record<string, string>;
    };
    validationRules: {
      allowPartialCredit: boolean;
      maxAttempts?: number;
      immediateFeedback: boolean;
    };
  };
  hints: string[];
  feedback: {
    correct: string;
    incorrect: string;
    partial?: string;
  };
  completionCriteria: {
    minimumCorrectPercent: number;
    requiredInteractionsCount?: number;
  };
  embeddedQuestions?: Array<{
    id: string;
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
}

export type MultimodalLearningExperience =
  | { modality: 'visual'; data: VisualLearningData }
  | { modality: 'auditory'; data: AuditoryLearningData }
  | { modality: 'read_write'; data: ReadWriteLearningData }
  | { modality: 'kinesthetic'; data: KinestheticLearningData };

export interface ActivityCustomization {
  gameTheme: string;
  backgroundStyle: string;
  objects: string[];
  visualsDescription: string;
  illustrationUrl?: string;
  mission: string;
  instructions: string;
  vocabulary: string[];
  scenario: string;
  rewardSteps: string[];
  progressStages: string[];
  activitySpec?: ActivitySpecification;
  learningExperience?:
    | VisualLearningData
    | AuditoryLearningData
    | ReadWriteLearningData
    | KinestheticLearningData
    | Record<string, any>;
  learningInput?: {
    diagramTitle?: string;
    diagramParts?: { id: string; label: string; description: string; x?: number; y?: number; emoji?: string }[];
    connections?: { from: string; to: string; label?: string }[];
    /** Picture cards for Visual games (memory match, picture sequence, maze collectibles). */
    visualItems?: { id?: string; label: string; emoji?: string; caption?: string }[];
    /** true when visualItems are in a real-world order (life cycle, process, timeline). */
    isSequence?: boolean;
    audioTranscript?: string;
    readingPassage?: string;
    interactiveModelParts?: string[];
    sentenceBuilderTarget?: string[];
    sentenceBuilderScrambled?: string[];
    [key: string]: any;
  };
}

export interface ActivityItem {
  id: string;
  name: string;
  modality: ModalityKey;
  category: ActivityCategory;
  gameType: string; // One of the 24 specific activity types or 'Question Set'
  className: string;
  subject: string;
  chapter: string;
  topic: string;
  subtopic?: string;
  originalDifficulty: DifficultyLevel;
  difficulty: DifficultyLevel;
  targetAbility: string;
  scoringMethod: ScoringMethod;
  approvalStatus: ApprovalStatus;
  textbookSource?: string;
  aiGenerated: boolean;
  estimatedMinutes: number;
  starReward: number;
  customization: ActivityCustomization;
  questions?: QuestionItem[]; // Used when category === 'question_sets' or quiz-based
  createdAt: string;
}

export interface DailyPathNode {
  id: string;
  activityId: string;
  activity: ActivityItem;
  assignedDate: string; // YYYY-MM-DD — preserved on carry-forward!
  isCarriedForward: boolean;
  status: 'completed' | 'current' | 'available' | 'locked';
  completedAt?: string;
  earnedStars?: number;
  orderIndex: number;
}

export interface AssessmentActivityConfig {
  activityId: string;
  activity: ActivityItem;
  order: number;
  scoringMethod: ScoringMethod;
}

export interface Assessment {
  id: string;
  name: string;
  description: string;
  targetClassIds: string[];
  targetClassNames: string[];
  activities: AssessmentActivityConfig[];
  status: 'Draft' | 'Published';
  publishedAt?: string;
  createdAt: string;
  allowRetake: boolean;
  retakeCondition: string;
}

export interface StudentAssessmentProgress {
  assessmentId: string;
  studentId: string;
  status: 'not_started' | 'in_progress' | 'paused' | 'completed';
  currentActivityIndex: number;
  completedActivityIds: string[];
  activityResults: Record<
    string,
    {
      questionType?: string;
      correctCount: number;
      wrongCount?: number;
      unansweredCount?: number;
      totalCount: number;
      expectedTimeSeconds?: number;
      timeTakenSeconds: number;
      scorePercent: number;
      accuracyPercent?: number;
      timeEfficiencyPercent?: number;
      combinedScorePercent?: number;
      timedOut?: boolean;
    }
  >;
  startedAt?: string;
  lastSavedAt?: string;
  completedAt?: string;
}

export interface ExtractedTable {
  title?: string;
  headers: string[];
  rows: string[][];
}

export interface TextbookChapter {
  id: string;
  number: number;
  title: string;
  startPage?: number;
  endPage?: number;
  uncertainBoundary?: boolean;
  reviewWarning?: string;
  topics: {
    id: string;
    title: string;
    startPage?: number;
    endPage?: number;
    subtopics: string[];
    extractedConcepts: string[];
    extractedDiagrams: string[];
    definitions?: string[];
    examples?: string[];
    activities?: string[];
    questions?: string[];
    tables?: ExtractedTable[];
    summary?: string;
  }[];
}

export interface TextbookMock {
  id: string;
  fileName: string;
  className: string;
  subject: string;
  pageCount: number;
  chapters: TextbookChapter[];
  isScanned?: boolean;
  ocrReadinessWarning?: string;
  detectedMetadata?: {
    detectedGrade?: string;
    detectedSubject?: string;
  };
  qualityMetrics?: {
    totalChars: number;
    pageCount: number;
    avgCharsPerPage: number;
    emptyOrLowTextPages: number;
    isScanned: boolean;
    ocrReadinessWarning?: string;
  };
}

export interface AllocationProposal {
  studentId: string;
  weakestModalities: ModalityKey[];
  carriedForwardNodes: DailyPathNode[];
  proposedNewActivities: ActivityItem[];
  totalCount: number;
  maxLimit: number; // 12
  wasTruncated: boolean;
  truncationReason?: string;
  breakdownByModality: Record<
    ModalityKey,
    {
      isWeakest: boolean;
      gamesCount: number;
      questionSetsCount: number;
      questionsPerSet: number;
    }
  >;
}

export interface AdminSettings {
  adminProfile: {
    name: string;
    email: string;
    roleTitle: string;
    institution: string;
  };
  assessmentSettings: {
    showResultsToStudents: boolean;
    showModalityPercentages: boolean;
    allowRetakes: boolean;
    retakeCondition: string;
    publishingFrequency: 'Monthly' | 'Quarterly' | 'Term-wise' | 'On-demand';
  };
  scoringConfig: {
    defaultScoringMethod: ScoringMethod;
    allowPerActivityOverride: boolean;
    speedNeverOverridesAccuracy: boolean;
  };
  activitySettings: {
    maxDailyActivities: number; // 12
    enableCarryForward: boolean;
    enableAdaptiveDifficulty: boolean;
  };
  aiSettings: {
    requireAdminApprovalBeforeBank: boolean;
    defaultDifficultyByClass: boolean;
    simulationMode: boolean;
  };
  generalSettings: {
    appName: string;
    supportMessage: string;
    academicYear: string;
  };
}

// =========================================================================
// VARK Diagnostic & Guided Learning Space Types
// =========================================================================

export interface QuestionTelemetry {
  questionId: string;
  timeSpentSec: number;
  audioPlayed?: boolean;
  audioListenPercent?: number;
  replayCount?: number;
  audioPausedCount?: number;
  answeredBeforeAudioEnd?: boolean;
  /** True when the student correctly completed the interactive kinesthetic activity for this question. */
  kinestheticCompleted?: boolean;
  /** True when an interactive kinesthetic activity replaced A/B/C/D options so skipped tasks count as wrong. */
  kinestheticAttempted?: boolean;
  kinestheticErrors?: number;
  kinestheticHintUsed?: boolean;
  firstTryCorrect?: boolean;
  /** Multimodal engine extensions (all optional for full backward compatibility). */
  taskKind?: AssessmentTaskKind;
  crossModalPair?: CrossModalPair;
  gridSize?: 4 | 8 | 12;
  peekDurationSec?: number;
  shuffleCompleted?: boolean;
  selectedCardId?: string;
  selectedOptionId?: string;
  readingTimeSec?: number;
  writtenWordCount?: number;
  writtenAnswer?: string;
  rubricScore?: number;
}

export interface ModalityDiagnosticItem {
  modality: ModalityKey;
  scorePercent: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount?: number;
  totalCount: number;
  accuracyPercent?: number;
  expectedTimeSec?: number;
  actualTimeSec?: number;
  timeEfficiencyPercent?: number;
  combinedScorePercent?: number;
  avgTimeSec: number;
  rushedCount: number;
  audioPlayedRatio?: number;
  status: 'strong' | 'moderate' | 'weak';
  flags: string[];
  coachingRecommendation: string;
}

export interface VarkDiagnosticReport {
  overallSummary: string;
  strongestModality: ModalityKey | null;
  weakestModalities: ModalityKey[];
  totalQuestions: number;
  totalCorrect: number;
  totalWrong: number;
  totalUnanswered?: number;
  expectedTimeSeconds?: number;
  actualTimeSeconds?: number;
  timedOut?: boolean;
  subject?: string;
  modalities: Record<ModalityKey, ModalityDiagnosticItem>;
  attentionAlerts: string[];
  actionPlan: string[];
  crossModal?: CrossModalCorrelationReport;
}

// =========================================================================
// Multimodal VARK Assessment Engines (Card-Jumble, Audio->Visual, R/W, Corr)
// =========================================================================

export type AssessmentTaskKind =
  | 'visual_diagram_mcq'
  | 'visual_card_jumble'
  | 'visual_spot_correct'
  | 'audio_mcq'
  | 'audio_to_visual_match'
  | 'read_write_mcq'
  | 'read_write_cloze'
  | 'read_write_sequence'
  | 'read_write_short_answer'
  | 'kinesthetic_interactive';

export type CrossModalPair =
  | 'auditory->visual'
  | 'visual->recall'
  | 'read->write'
  | 'kinesthetic->apply';

export interface VisualCardItem {
  id: string;
  label: string;
  shortHint?: string;
  svgMarkup?: string;
  imageUrl?: string;
  distractorGroup?: string;
}

export interface VisualCardJumbleSpec {
  level: 1 | 2 | 3;
  gridSize: 4 | 8 | 12;
  peekDurationSec: number;
  showLabelsDuringRecall: boolean;
  targetCardId: string;
  cards: VisualCardItem[];
  prompt: string;
  explanation: string;
  /** Optional decks for teacher preview switching between 4 / 8 / 12 cards. */
  topicPool?: VisualCardItem[];
}

export interface VisualDiagramOption {
  id: string;
  label: string;
  svgMarkup?: string;
  imageUrl?: string;
  altText: string;
  /** Teacher-only audit note describing the single factual change on a distractor. */
  factualMutation?: string;
}

export interface VisualPairChoiceSpec {
  prompt: string;
  options: VisualDiagramOption[];
  correctOptionId: string;
  explanation: string;
}

export interface GeneratedAudioMeta {
  audioUrl?: string;
  provider: 'groq_orpheus' | 'openai_tts' | 'browser_tts_fallback';
  model: string;
  voice: string;
  durationSec: number;
  byteSize: number;
  sha256: string;
  cached: boolean;
  fallbackReason?: string;
}

export interface AudioAssessmentSpec {
  mode: 'audio_mcq' | 'audio_to_visual_match';
  title: string;
  narrationScript?: string;
  hideTranscriptDuringTest: boolean;
  audioMeta?: GeneratedAudioMeta;
  minListenPercentForFullCredit?: number;
  visualMatch?: VisualPairChoiceSpec;
}

export interface ReadWriteTaskSpec {
  mode: 'mcq' | 'cloze' | 'sequence' | 'short_answer';
  title?: string;
  passage: string;
  vocabularyTerms?: Array<{ term: string; definition: string }>;
  cloze?: {
    textBefore: string;
    textAfter: string;
    answer: string;
    pool: string[];
  };
  sequence?: {
    prompt: string;
    orderedSentences: string[];
  };
  shortAnswer?: {
    prompt: string;
    referenceAnswer: string;
    rubricCriteria: string[];
    maxPoints: number;
    minWords: number;
  };
}

export interface CrossModalDifferentialFinding {
  code:
    | 'STRONG_AUDIO_TRANSFER'
    | 'AUDIO_OK_VISUAL_DECODING_GAP'
    | 'SKIPPED_AUDIO_ATTENTION'
    | 'GENUINE_AUDITORY_NEED'
    | 'VISUAL_WORKING_MEMORY_LIMIT'
    | 'RECOGNITION_STRONGER_THAN_RECALL'
    | 'TRIAL_AND_ERROR_HANDS_ON'
    | 'BALANCED_MULTIMODAL';
  severity: 'strength' | 'watch' | 'priority';
  headline: string;
  detail: string;
  practiceAction: string;
}

export interface CohortCorrelationMatrix {
  sampleSize: number;
  insufficientSample: boolean;
  minRequiredSample: number;
  dimensions: Array<'visual' | 'auditory' | 'read_write' | 'kinesthetic' | 'audio_to_visual'>;
  /** Symmetric Pearson r matrix (-1..1). null when variance is 0 or insufficientSample. */
  matrix: Array<Array<number | null>>;
  strongestPair?: {
    a: string;
    b: string;
    r: number;
    interpretation: string;
  } | null;
  takeaway: string;
}

export interface CrossModalCorrelationReport {
  directScores: {
    visualDiagramPercent: number | null;
    visualMemoryPercent: number | null;
    auditoryMcqPercent: number | null;
    readMcqPercent: number | null;
    readClozeSeqPercent: number | null;
    writeRubricPercent: number | null;
    kinestheticLabPercent: number | null;
  };
  transferBridges: {
    audioToVisual: {
      scorePercent: number | null;
      correctCount: number;
      totalCount: number;
      interpretation: string;
    };
    visualMemoryCurve: {
      level4: { correct: number; total: number; accuracyPercent: number | null };
      level8: { correct: number; total: number; accuracyPercent: number | null };
      level12: { correct: number; total: number; accuracyPercent: number | null };
      loadThreshold: 4 | 8 | 12 | null;
    };
    recognitionVsProduction: {
      readMcqPercent: number | null;
      writeScorePercent: number | null;
      gap: number | null;
    };
    handsOnMastery: {
      completionPercent: number | null;
      firstTryPercent: number | null;
      avgErrors: number;
      totalCount: number;
    };
  };
  differentialFindings: CrossModalDifferentialFinding[];
  adaptiveNextLevels: {
    visualCardGrid: 4 | 8 | 12;
    recommendedPrimaryMode: ModalityKey | null;
    practiceFocus: ModalityKey[];
  };
}

// =========================================================================
// Structured Visual Question Diagrams (2x2 Flow Options, Fractions, Shapes)
// =========================================================================

export interface VisualOptionDiagram {
  label: string; // e.g. "A", "B", "C", "D"
  steps: string[]; // e.g. ["CO2 (Carbon Dioxide)", "Plant", "O2 (Oxygen)"]
  iconHint?: string; // e.g. "plant", "sun", "water", "cloud", "fraction", "circle", "rectangle", "matter"
  fraction?: { numerator: number; denominator: number };
}

export interface QuestionVisualDiagram {
  kind:
    | 'flow_options'
    | 'labeled_diagram'
    | 'fraction_compare'
    | 'fraction_bar'
    | 'geometry_shape'
    | 'process_flow'
    | 'comparison_cards'
    | 'dot_groups'
    | 'array_grid'
    | 'place_value'
    | 'custom_svg';
  caption?: string;
  altText?: string;
  /** Safe, sanitized inline SVG markup (generated for ANY topic, subject, or class). */
  svgMarkup?: string;
  optionDiagrams?: VisualOptionDiagram[];
  nodes?: Array<{ id: string; label: string; role?: string; color?: string }>;
  connections?: Array<{ from: string; to: string; label?: string }>;
  fractions?: Array<{ label: string; numerator: number; denominator: number; highlight?: boolean }>;
  fractionBar?: {
    totalParts: number;
    shadedParts: number;
    shape?: 'rectangle' | 'circle';
    label?: string;
    hideLabel?: boolean;
  };
  dotGroups?: {
    groups: number;
    perGroup: number;
    itemLabel?: string;
    hideCount?: boolean;
  };
  arrayGrid?: {
    rows: number;
    cols: number;
    label?: string;
  };
  placeValue?: {
    thousands?: number;
    hundreds?: number;
    tens?: number;
    ones?: number;
    equation?: string;
    hidePlace?: 'thousands' | 'hundreds' | 'tens' | 'ones';
  };
  shape?: {
    type: 'circle' | 'rectangle' | 'square' | 'triangle';
    labels?: Record<string, string>;
  };
}

// =========================================================================
// Topic-Specific Interactive Kinesthetic Activity Contract
// =========================================================================

export type KinestheticMathLabType =
  | 'fraction_tiles'
  | 'array_builder'
  | 'virtual_money'
  | 'area_perimeter'
  | 'number_line'
  | 'balance_scale'
  | 'plant_label';

export type KinestheticSimulationVisualKind =
  | 'particles_solid'
  | 'particles_liquid'
  | 'particles_gas'
  | 'thermometer'
  | 'bar'
  | 'plant_growth'
  | 'circuit'
  | 'depth_scale'
  | 'growth_bar'
  | 'level_gauge'
  | 'temperature_gauge';

export type SemanticDiagramArchetype =
  | 'layered_cross_section'
  | 'callout_identify'
  | 'dual_comparison'
  | 'process_cycle';

export type SemanticDiagramSceneTheme =
  | 'plant_soil'
  | 'seed_depth'
  | 'earth_layers'
  | 'water_cycle'
  | 'circuit_board'
  | 'generic_labeled';

export interface SemanticDiagramPart {
  id: string;
  label: string;
  zone: 'above' | 'boundary' | 'below';
  role?: string;
  calloutLetter?: string;
}

export interface SemanticDiagramSpec {
  archetype: SemanticDiagramArchetype;
  sceneTheme: SemanticDiagramSceneTheme;
  title?: string;
  caption?: string;
  boundaryLabel?: string;
  /** Renders an intentional misconception faithfully (e.g., roots drawn above soil for T/F). */
  anomaly?: {
    partId: string;
    placement: 'above_boundary' | 'below_boundary' | 'reversed_flow';
    description?: string;
  };
  parts: SemanticDiagramPart[];
  /** MUST be false on callout_identify and drag_drop_diagram before submission. */
  showPartLabels: boolean;
}

export interface ComparisonSimSpec {
  variableLabel: string;
  unit: string;
  min: number;
  max: number;
  outcomeLabel: string;
  outcomeUnit: string;
  visualScene: 'seed_depth' | 'plant_sunlight' | 'bar_compare' | 'ramp_speed' | 'thermal_compare';
  entityA: { id: 'A'; label: string; initialValue: number; locked?: boolean };
  entityB: { id: 'B'; label: string; initialValue: number; locked?: boolean };
  outcomeCurve: {
    optimalValue: number;
    maxOutcome: number;
    minOutcome: number;
    spread: number;
  };
  question: string;
  correctEntityId: 'A' | 'B' | 'equal';
  explanation: string;
}

export interface DragDropDiagramSpec {
  diagram: SemanticDiagramSpec;
  labels: Array<{ id: string; text: string }>;
  targets: Array<{ id: string; partId: string; expectedLabelId: string }>;
  hideMcqOptions: true;
}

export interface KinestheticActivitySpec {
  kind:
    | 'sorting_bins'
    | 'sequence_steps'
    | 'match_pairs'
    | 'drag_fill'
    | 'simulation_slider'
    | 'comparison_sim'
    | 'drag_drop_diagram'
    | 'math_lab';
  title: string;
  instruction: string;
  hideMcqOptions?: boolean;
  sortingBins?: {
    bins: Array<{ id: string; label: string }>;
    items: Array<{ id: string; label: string; binId: string }>;
  };
  sequenceSteps?: {
    steps: string[];
  };
  matchPairs?: {
    pairs: Array<{ left: string; right: string }>;
  };
  dragFill?: {
    sentenceBefore: string;
    sentenceAfter: string;
    answer: string;
    pool: string[];
  };
  simulationSlider?: {
    variableLabel: string;
    unit: string;
    min: number;
    max: number;
    initial: number;
    states: Array<{
      maxVal: number;
      label: string;
      visualKind: KinestheticSimulationVisualKind;
      description: string;
    }>;
  };
  comparisonSim?: ComparisonSimSpec;
  dragDropDiagram?: DragDropDiagramSpec;
  mathLab?: {
    labType: KinestheticMathLabType;
    targetValue?: number;
    targetFraction?: string;
  };
}

export interface UnifiedActivitySpec {
  learningObjective: string;
  questionPrompt: string;
  activityKind: KinestheticActivitySpec['kind'];
  diagramSpec?: SemanticDiagramSpec;
  interactionSpec: KinestheticActivitySpec;
  studentInstructions: string;
  hideMcqOptions: boolean;
  expectedAnswer: string;
}
