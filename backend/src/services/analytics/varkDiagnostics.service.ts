import {
  AssessmentTaskKind,
  CohortCorrelationMatrix,
  CrossModalCorrelationReport,
  CrossModalDifferentialFinding,
  ModalityDiagnosticItem,
  ModalityKey,
  QuestionTelemetry,
  VarkDiagnosticReport,
} from '../../../../shared/types';
import { calculateCombinedModalityPerformance } from '../../../../shared/utils/performanceScoring';

export interface ModalityInputStats {
  modality: ModalityKey;
  correctCount: number;
  wrongCount: number;
  unansweredCount?: number;
  totalCount: number;
  expectedTimeSec?: number;
  actualTimeSec?: number;
  questionTelemetry: QuestionTelemetry[];
  subject?: string;
}

const ALL_MODALITIES: ModalityKey[] = ['visual', 'auditory', 'read_write', 'kinesthetic'];

const MODALITY_LABELS: Record<ModalityKey, string> = {
  visual: 'Visual',
  auditory: 'Auditory',
  read_write: 'Read/Write',
  kinesthetic: 'Kinesthetic',
};

const RUSHED_THRESHOLD_SECONDS = 4;

export interface ScoredQuestionItem {
  questionId: string;
  modality: ModalityKey;
  isCorrect: boolean;
  telemetry?: QuestionTelemetry;
}

function pct(correct: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((correct / total) * 100);
}

/**
 * Exact Pearson correlation coefficient (-1..1). Returns null if length < 2 or zero variance.
 */
export function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 2) return null;
  const n = xs.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  if (den === 0) return null;
  return Math.round((num / den) * 100) / 100;
}

export function diagnoseModalityPerformance(stats: ModalityInputStats): ModalityDiagnosticItem {
  const { modality, correctCount, wrongCount, totalCount, questionTelemetry } = stats;
  const unansweredCount =
    typeof stats.unansweredCount === 'number'
      ? Math.max(0, stats.unansweredCount)
      : Math.max(0, totalCount - correctCount - wrongCount);
  const accuracyPercent = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  const hasTiming =
    typeof stats.expectedTimeSec === 'number' &&
    stats.expectedTimeSec > 0 &&
    typeof stats.actualTimeSec === 'number' &&
    stats.actualTimeSec >= 0;

  const combinedCalc = hasTiming
    ? calculateCombinedModalityPerformance({
        correctCount,
        wrongCount,
        unansweredCount,
        totalCount,
        expectedTimeSec: stats.expectedTimeSec!,
        actualTimeSec: stats.actualTimeSec!,
      })
    : null;

  // Use Combined Performance (70% Accuracy + 30% Time Efficiency) whenever timing data is supplied,
  // preserving pure accuracy for legacy callers/unit tests without timing parameters.
  const scorePercent = combinedCalc ? combinedCalc.combinedScorePercent : accuracyPercent;

  const times = questionTelemetry
    .map((t) => Number(t.timeSpentSec || 0))
    .filter((n) => Number.isFinite(n) && n >= 0);
  const avgTimeSec = times.length > 0 ? Math.round((times.reduce((a, b) => a + b, 0) / times.length) * 10) / 10 : 0;
  const rushedCount = times.filter((t) => t > 0 && t < RUSHED_THRESHOLD_SECONDS).length;

  let audioPlayedRatio: number | undefined;
  let skippedAudioCount = 0;
  if (modality === 'auditory' && questionTelemetry.length > 0) {
    const playedCount = questionTelemetry.filter((t) => Boolean(t.audioPlayed)).length;
    skippedAudioCount = questionTelemetry.length - playedCount;
    audioPlayedRatio = Math.round((playedCount / questionTelemetry.length) * 100) / 100;
  }

  const status: 'strong' | 'moderate' | 'weak' =
    totalCount === 0 ? 'moderate' : scorePercent >= 75 ? 'strong' : scorePercent >= 50 ? 'moderate' : 'weak';

  const flags: string[] = [];
  let coachingRecommendation = '';

  if (modality === 'visual') {
    if (wrongCount > 0 && status === 'weak') {
      flags.push('VISUAL_PATTERN_GAP');
      coachingRecommendation =
        `${wrongCount} of ${totalCount} visual question${totalCount === 1 ? '' : 's'} answered wrong. ` +
        `Practice pattern matching, inspect diagram labels closely, and understand what the picture shows before choosing an answer.`;
    } else if (status === 'moderate') {
      coachingRecommendation =
        `Moderate visual accuracy (${correctCount}/${totalCount}). Spend extra time comparing shapes, labels, and relationships in diagrams.`;
    } else if (status === 'strong') {
      coachingRecommendation =
        `Strong visual comprehension (${correctCount}/${totalCount}). Use diagrams and color-coded maps to reinforce harder concepts.`;
    }
    if (rushedCount > 0) {
      flags.push('RUSHED_RESPONSE');
      coachingRecommendation += ` (${rushedCount} visual item${rushedCount === 1 ? ' was' : 's were'} answered in under ${RUSHED_THRESHOLD_SECONDS}s — slow down and look closely first.)`;
    }
  } else if (modality === 'auditory') {
    if (skippedAudioCount > 0 && (status !== 'strong' || rushedCount > 0)) {
      flags.push('SKIPPED_AUDIO');
      coachingRecommendation =
        `${skippedAudioCount} auditory question${skippedAudioCount === 1 ? ' was' : 's were'} answered without playing the audio. ` +
        `Give more attention to listening fully and understanding the spoken explanation before selecting an answer.`;
    } else if (rushedCount > 0 && status !== 'strong') {
      flags.push('RUSHED_NO_AUDIO');
      coachingRecommendation =
        `Auditory answers were submitted too quickly without careful listening. Replay key audio segments and summarize what you heard first.`;
    } else if (status === 'weak') {
      flags.push('AUDITORY_COMPREHENSION_GAP');
      coachingRecommendation =
        `${wrongCount} of ${totalCount} auditory question${totalCount === 1 ? '' : 's'} answered wrong. ` +
        `Practice active listening: pause after each audio segment and identify the main clue before answering.`;
    } else if (status === 'moderate') {
      coachingRecommendation =
        `Moderate auditory accuracy (${correctCount}/${totalCount}). Replay tricky spoken parts to confirm key terms and numbers.`;
    } else if (status === 'strong') {
      coachingRecommendation =
        `Strong auditory understanding (${correctCount}/${totalCount}). Spoken storytelling and audio recaps work well here.`;
    }
  } else if (modality === 'read_write') {
    if (status === 'weak') {
      flags.push('READ_WRITE_COMPREHENSION_GAP');
      coachingRecommendation =
        `${wrongCount} of ${totalCount} read/write question${totalCount === 1 ? '' : 's'} answered wrong. ` +
        `Read key definitions slowly, underline important vocabulary clues, and write a short one-line note in your own words.`;
    } else if (status === 'moderate') {
      coachingRecommendation =
        `Moderate reading/writing accuracy (${correctCount}/${totalCount}). Review vocabulary terms and practice short fill-in-the-blank summaries.`;
    } else if (status === 'strong') {
      coachingRecommendation =
        `Strong read/write comprehension (${correctCount}/${totalCount}). Structured notes, checklists, and written recaps are effective.`;
    }
    if (rushedCount > 0) {
      flags.push('RUSHED_RESPONSE');
      coachingRecommendation += ` (${rushedCount} item${rushedCount === 1 ? ' was' : 's were'} answered very quickly — read the full sentence before picking.)`;
    }
  } else if (modality === 'kinesthetic') {
    if (status === 'weak') {
      flags.push('KINESTHETIC_APPLICATION_GAP');
      coachingRecommendation =
        `${wrongCount} of ${totalCount} hands-on/applied question${totalCount === 1 ? '' : 's'} answered wrong. ` +
        `Work through real-world examples step by step using paper folding, drawing, or physical objects before answering.`;
    } else if (status === 'moderate') {
      coachingRecommendation =
        `Moderate hands-on application (${correctCount}/${totalCount}). Practice ordering steps carefully in real-world scenarios.`;
    } else if (status === 'strong') {
      coachingRecommendation =
        `Strong hands-on reasoning (${correctCount}/${totalCount}). Interactive step-by-step challenges keep engagement high.`;
    }
    if (rushedCount > 0) {
      flags.push('RUSHED_RESPONSE');
      coachingRecommendation += ` (${rushedCount} item${rushedCount === 1 ? '' : 's'} answered too quickly — trace each step in order.)`;
    }
  }

  return {
    modality,
    scorePercent,
    correctCount,
    wrongCount,
    unansweredCount,
    totalCount,
    accuracyPercent,
    expectedTimeSec: combinedCalc?.expectedTimeSec,
    actualTimeSec: combinedCalc?.actualTimeSec,
    timeEfficiencyPercent: combinedCalc?.timeEfficiencyPercent,
    combinedScorePercent: combinedCalc?.combinedScorePercent ?? accuracyPercent,
    avgTimeSec,
    rushedCount,
    audioPlayedRatio,
    status,
    flags,
    coachingRecommendation:
      coachingRecommendation.trim() || `Complete more ${MODALITY_LABELS[modality]} items to generate tailored coaching.`,
  };
}

/**
 * Computes Cross-Modal Transfer Bridges, Visual Memory Curve (4/8/12 cards),
 * Recognition vs Written Production Gap, Hands-On Mastery, and Differential Findings.
 */
export function buildCrossModalReport(
  byModality: Record<ModalityKey, ModalityDiagnosticItem>,
  scoredItems: ScoredQuestionItem[] = []
): CrossModalCorrelationReport {
  const tally = (filterFn: (it: ScoredQuestionItem) => boolean) => {
    const subset = scoredItems.filter(filterFn);
    const correct = subset.filter((i) => i.isCorrect).length;
    return { subset, correct, total: subset.length, pct: pct(correct, subset.length) };
  };

  const visualDiagram = tally((i) => i.modality === 'visual' && i.telemetry?.taskKind !== 'visual_card_jumble');
  const visualMem = tally((i) => i.telemetry?.taskKind === 'visual_card_jumble');
  const mem4 = tally((i) => i.telemetry?.taskKind === 'visual_card_jumble' && i.telemetry?.gridSize === 4);
  const mem8 = tally((i) => i.telemetry?.taskKind === 'visual_card_jumble' && i.telemetry?.gridSize === 8);
  const mem12 = tally((i) => i.telemetry?.taskKind === 'visual_card_jumble' && i.telemetry?.gridSize === 12);

  const audioMcq = tally((i) => i.modality === 'auditory' && i.telemetry?.taskKind !== 'audio_to_visual_match');
  const audioToVis = tally(
    (i) => i.telemetry?.taskKind === 'audio_to_visual_match' || i.telemetry?.crossModalPair === 'auditory->visual'
  );

  const readMcq = tally(
    (i) => i.modality === 'read_write' && (!i.telemetry?.taskKind || i.telemetry.taskKind === 'read_write_mcq')
  );
  const readClozeSeq = tally(
    (i) => i.telemetry?.taskKind === 'read_write_cloze' || i.telemetry?.taskKind === 'read_write_sequence'
  );
  const writeItems = scoredItems.filter(
    (i) => i.telemetry?.taskKind === 'read_write_short_answer' && typeof i.telemetry?.rubricScore === 'number'
  );
  const writeRubricPercent =
    writeItems.length > 0
      ? Math.round(writeItems.reduce((s, i) => s + Number(i.telemetry?.rubricScore || 0), 0) / writeItems.length)
      : null;

  const kinItems = scoredItems.filter((i) => i.modality === 'kinesthetic');
  const kinCompleted = kinItems.filter((i) => i.isCorrect).length;
  const kinFirstTry = kinItems.filter((i) => i.telemetry?.firstTryCorrect === true).length;
  const kinAvgErrors =
    kinItems.length > 0
      ? Math.round((kinItems.reduce((s, i) => s + Number(i.telemetry?.kinestheticErrors || 0), 0) / kinItems.length) * 10) / 10
      : 0;

  // Audio->Visual listen telemetry
  const avgAudioListen =
    audioMcq.subset.length + audioToVis.subset.length > 0
      ? [...audioMcq.subset, ...audioToVis.subset].reduce(
          (s, i) => s + (i.telemetry?.audioPlayed ? Number(i.telemetry?.audioListenPercent ?? 100) : 0),
          0
        ) /
        (audioMcq.subset.length + audioToVis.subset.length)
      : null;

  const aMcqPct = audioMcq.pct ?? (byModality.auditory.totalCount > 0 && audioToVis.total === 0 ? byModality.auditory.scorePercent : null);
  const a2vPct = audioToVis.pct;

  let a2vInterpretation = 'Include an Audio → Visual diagram match item to assess auditory-to-visual transfer.';
  if (a2vPct !== null) {
    if (a2vPct >= 75 && (aMcqPct === null || aMcqPct >= 75)) {
      a2vInterpretation = 'Strong listening comprehension and visual transfer — student accurately mapped spoken facts onto the right diagram.';
    } else if (aMcqPct !== null && aMcqPct >= 75 && a2vPct < 55) {
      a2vInterpretation = 'Strong auditory recall but weaker visual mapping — understood what was heard, needs practice reading diagram labels/arrows.';
    } else if (avgAudioListen !== null && avgAudioListen < 75) {
      a2vInterpretation = 'Low score likely linked to partial/skipped listening rather than weak hearing — encourage full playback before choosing.';
    } else {
      a2vInterpretation = 'Needs combined audio + visual scaffolding: replay short spoken steps alongside a clearly labeled diagram.';
    }
  }

  // Visual working-memory load threshold
  let loadThreshold: 4 | 8 | 12 | null = null;
  if (mem4.pct !== null && mem4.pct >= 75 && mem8.pct !== null && mem8.pct < 50) {
    loadThreshold = 8;
  } else if (
    (mem4.pct !== null && mem4.pct >= 75 || (mem8.pct !== null && mem8.pct >= 75)) &&
    mem12.pct !== null &&
    mem12.pct < 50
  ) {
    loadThreshold = 12;
  } else if (mem4.pct !== null && mem4.pct < 50) {
    loadThreshold = 4;
  }

  const findings: CrossModalDifferentialFinding[] = [];

  if (aMcqPct !== null && a2vPct !== null) {
    if (aMcqPct >= 75 && a2vPct >= 75) {
      findings.push({
        code: 'STRONG_AUDIO_TRANSFER',
        severity: 'strength',
        headline: 'Strong Auditory Comprehension & Transfer',
        detail: `Scored ${aMcqPct}% on Audio→MCQ and ${a2vPct}% on Audio→Visual matching.`,
        practiceAction: 'Continue using spoken concept explainers and audio recaps to introduce new chapters.',
      });
    } else if (aMcqPct >= 75 && a2vPct < 55) {
      findings.push({
        code: 'AUDIO_OK_VISUAL_DECODING_GAP',
        severity: 'watch',
        headline: 'Hearing Strong — Visual Diagram Mapping Needs Practice',
        detail: `Understood spoken facts (${aMcqPct}% Audio→MCQ) but scored ${a2vPct}% matching audio to diagrams.`,
        practiceAction: 'Pair short spoken narrations with simple labeled diagrams and ask the student to trace each arrow.',
      });
    }
  }

  if ((aMcqPct !== null && aMcqPct < 55) || (a2vPct !== null && a2vPct < 55)) {
    if (avgAudioListen !== null && avgAudioListen < 75) {
      findings.push({
        code: 'SKIPPED_AUDIO_ATTENTION',
        severity: 'watch',
        headline: 'Audio Focus / Skipped Playback Detected',
        detail: `Average audio listened was ${Math.round(avgAudioListen)}% — score reflects attention/pacing rather than hearing ability.`,
        practiceAction: 'Encourage finishing the full audio clip before revealing choices.',
      });
    } else if (avgAudioListen !== null && avgAudioListen >= 90) {
      findings.push({
        code: 'GENUINE_AUDITORY_NEED',
        severity: 'priority',
        headline: 'Needs Extra Auditory Processing Support',
        detail: `Listened attentively (${Math.round(avgAudioListen)}%) yet still missed listening questions.`,
        practiceAction: 'Slow narration to 0.85x, split explanations into smaller steps, and reinforce with visuals or notes.',
      });
    }
  }

  if (loadThreshold !== null) {
    findings.push({
      code: 'VISUAL_WORKING_MEMORY_LIMIT',
      severity: loadThreshold === 4 ? 'priority' : 'watch',
      headline: `Visual Memory Load Limit Around ${loadThreshold} Cards`,
      detail: `Accuracy dropped when tracking ${loadThreshold} shuffled cards at once.`,
      practiceAction: `Keep visual diagrams uncluttered and group facts into chunks of ${loadThreshold === 12 ? 6 : 4} items.`,
    });
  }

  const rMcq = readMcq.pct;
  if (rMcq !== null && writeRubricPercent !== null && rMcq >= 75 && writeRubricPercent < 55) {
    findings.push({
      code: 'RECOGNITION_STRONGER_THAN_RECALL',
      severity: 'watch',
      headline: 'Reading Recognition Stronger Than Written Recall',
      detail: `Scored ${rMcq}% on Reading MCQ vs ${writeRubricPercent}% on short written explanations.`,
      practiceAction: 'Practice 1–2 sentence written summaries and cloze vocabulary blanks using a word bank.',
    });
  }

  if (kinItems.length > 0 && pct(kinCompleted, kinItems.length) === 100 && kinAvgErrors >= 2) {
    findings.push({
      code: 'TRIAL_AND_ERROR_HANDS_ON',
      severity: 'watch',
      headline: 'Learns Through Trial-and-Error Doing',
      detail: `Completed all hands-on activities with an average of ${kinAvgErrors} retries per task.`,
      practiceAction: 'Add a quick pause-and-predict question before starting each interactive activity.',
    });
  }

  if (findings.length === 0) {
    const testedMods = ALL_MODALITIES.filter((m) => byModality[m].totalCount > 0);
    if (testedMods.length > 0) {
      findings.push({
        code: 'BALANCED_MULTIMODAL',
        severity: 'strength',
        headline: 'Balanced Multimodal Engagement',
        detail: 'Performance is steady across tested modalities with no sharp cross-modal gap detected.',
        practiceAction: 'Gradually step up difficulty levels (e.g., 8→12 visual cards, harder hands-on portions).',
      });
    }
  }

  // Adaptive next difficulty recommendations
  let visualCardGrid: 4 | 8 | 12 = 4;
  if ((mem8.pct !== null && mem8.pct >= 80) || (mem12.pct !== null && mem12.pct >= 70)) {
    visualCardGrid = 12;
  } else if ((mem4.pct !== null && mem4.pct >= 75) || (visualMem.total === 0 && byModality.visual.scorePercent >= 75)) {
    visualCardGrid = 8;
  } else {
    visualCardGrid = 4;
  }

  const testedSorted = ALL_MODALITIES
    .filter((m) => byModality[m].totalCount > 0)
    .sort((a, b) => byModality[b].scorePercent - byModality[a].scorePercent);
  const practiceFocus = ALL_MODALITIES.filter(
    (m) => byModality[m].totalCount > 0 && byModality[m].scorePercent < 65
  );

  return {
    directScores: {
      visualDiagramPercent: visualDiagram.pct,
      visualMemoryPercent: visualMem.pct,
      auditoryMcqPercent: audioMcq.pct,
      readMcqPercent: readMcq.pct,
      readClozeSeqPercent: readClozeSeq.pct,
      writeRubricPercent,
      kinestheticLabPercent: pct(kinCompleted, kinItems.length),
    },
    transferBridges: {
      audioToVisual: {
        scorePercent: a2vPct,
        correctCount: audioToVis.correct,
        totalCount: audioToVis.total,
        interpretation: a2vInterpretation,
      },
      visualMemoryCurve: {
        level4: { correct: mem4.correct, total: mem4.total, accuracyPercent: mem4.pct },
        level8: { correct: mem8.correct, total: mem8.total, accuracyPercent: mem8.pct },
        level12: { correct: mem12.correct, total: mem12.total, accuracyPercent: mem12.pct },
        loadThreshold,
      },
      recognitionVsProduction: {
        readMcqPercent: rMcq,
        writeScorePercent: writeRubricPercent,
        gap: rMcq !== null && writeRubricPercent !== null ? rMcq - writeRubricPercent : null,
      },
      handsOnMastery: {
        completionPercent: pct(kinCompleted, kinItems.length),
        firstTryPercent: pct(kinFirstTry, kinItems.length),
        avgErrors: kinAvgErrors,
        totalCount: kinItems.length,
      },
    },
    differentialFindings: findings,
    adaptiveNextLevels: {
      visualCardGrid,
      recommendedPrimaryMode: testedSorted[0] ?? null,
      practiceFocus,
    },
  };
}

/**
 * Computes a cohort 5×5 Pearson correlation matrix across V, A, R, K, and Audio->Visual.
 * Guarded by `MIN_COHORT_SAMPLE = 8` so small classroom quizzes never display misleading correlations.
 */
export function computeCohortCorrelationMatrix(
  reports: VarkDiagnosticReport[],
  minSample = 8
): CohortCorrelationMatrix {
  const dimensions: CohortCorrelationMatrix['dimensions'] = [
    'visual',
    'auditory',
    'read_write',
    'kinesthetic',
    'audio_to_visual',
  ];

  if (reports.length < minSample) {
    return {
      sampleSize: reports.length,
      insufficientSample: true,
      minRequiredSample: minSample,
      dimensions,
      matrix: dimensions.map(() => dimensions.map(() => null)),
      strongestPair: null,
      takeaway: `Need ${minSample - reports.length} more completed student submission${minSample - reports.length === 1 ? '' : 's'} (min ${minSample}) before showing cohort correlations.`,
    };
  }

  const getDimValue = (r: VarkDiagnosticReport, d: (typeof dimensions)[number]): number | null => {
    if (d === 'audio_to_visual') {
      return r.crossModal?.transferBridges.audioToVisual.scorePercent ?? null;
    }
    return r.modalities[d].totalCount > 0 ? r.modalities[d].scorePercent : null;
  };

  let strongestPair: CohortCorrelationMatrix['strongestPair'] = null;
  const matrix = dimensions.map((dA, i) =>
    dimensions.map((dB, j) => {
      if (i === j) return 1;
      const pairs: Array<[number, number]> = [];
      for (const r of reports) {
        const a = getDimValue(r, dA);
        const b = getDimValue(r, dB);
        if (a !== null && b !== null) pairs.push([a, b]);
      }
      if (pairs.length < minSample) return null;
      const rVal = pearsonCorrelation(
        pairs.map((p) => p[0]),
        pairs.map((p) => p[1])
      );
      if (rVal !== null && j > i && (!strongestPair || Math.abs(rVal) > Math.abs(strongestPair.r))) {
        const pretty = (k: string) => k.replace(/_/g, ' ');
        strongestPair = {
          a: pretty(dA),
          b: pretty(dB),
          r: rVal,
          interpretation:
            Math.abs(rVal) >= 0.6
              ? rVal > 0
                ? `Strong positive link between ${pretty(dA)} and ${pretty(dB)} (r=${rVal}).`
                : `Strong inverse pattern between ${pretty(dA)} and ${pretty(dB)} (r=${rVal}).`
              : `Moderate relationship between ${pretty(dA)} and ${pretty(dB)} (r=${rVal}).`,
        };
      }
      return rVal;
    })
  );

  return {
    sampleSize: reports.length,
    insufficientSample: false,
    minRequiredSample: minSample,
    dimensions,
    matrix,
    strongestPair,
    takeaway: strongestPair
      ? (strongestPair as { interpretation: string }).interpretation
      : `Analyzed ${reports.length} students across tested modalities.`,
  };
}

export function buildVarkDiagnosticReport(
  inputs: ModalityInputStats[],
  subject?: string,
  scoredItems?: ScoredQuestionItem[],
  timingMeta?: { expectedTimeSeconds?: number; actualTimeSeconds?: number; timedOut?: boolean }
): VarkDiagnosticReport {
  const byModality = {} as Record<ModalityKey, ModalityDiagnosticItem>;

  for (const mod of ALL_MODALITIES) {
    const found = inputs.find((i) => i.modality === mod) || {
      modality: mod,
      correctCount: 0,
      wrongCount: 0,
      totalCount: 0,
      questionTelemetry: [],
      subject,
    };
    byModality[mod] = diagnoseModalityPerformance(found);
  }

  const tested = ALL_MODALITIES.map((m) => byModality[m]).filter((d) => d.totalCount > 0);
  const sortedDesc = [...tested].sort((a, b) => b.scorePercent - a.scorePercent);
  const strongestModality = sortedDesc[0]?.modality ?? null;
  const weakestModalities = tested
    .filter((d) => d.status === 'weak' || d.flags.includes('SKIPPED_AUDIO'))
    .sort((a, b) => a.scorePercent - b.scorePercent)
    .map((d) => d.modality);

  const attentionAlerts: string[] = [];
  const actionPlan: string[] = [];

  for (const mod of ALL_MODALITIES) {
    const item = byModality[mod];
    if (item.flags.includes('SKIPPED_AUDIO')) {
      attentionAlerts.push(`Auditory: Answered without playing audio (${item.totalCount - Math.round((item.audioPlayedRatio ?? 0) * item.totalCount)} item(s)).`);
    } else if (item.flags.includes('RUSHED_NO_AUDIO')) {
      attentionAlerts.push(`Auditory: Answered rapidly without attentive listening.`);
    }
    if (item.flags.includes('VISUAL_PATTERN_GAP')) {
      attentionAlerts.push(`Visual: ${item.wrongCount}/${item.totalCount} missed — pattern matching & close observation needed.`);
    }
    if (item.flags.includes('RUSHED_RESPONSE') && !item.flags.includes('SKIPPED_AUDIO')) {
      attentionAlerts.push(`${MODALITY_LABELS[mod]}: ${item.rushedCount} rushed response(s) under ${RUSHED_THRESHOLD_SECONDS}s.`);
    }
    if (item.status === 'weak' || item.flags.length > 0) {
      actionPlan.push(`${MODALITY_LABELS[mod]}: ${item.coachingRecommendation}`);
    }
  }

  const totalQuestions = tested.reduce((s, d) => s + d.totalCount, 0);
  const totalCorrect = tested.reduce((s, d) => s + d.correctCount, 0);
  const totalWrong = tested.reduce((s, d) => s + d.wrongCount, 0);
  const totalUnanswered = tested.reduce((s, d) => s + (d.unansweredCount || 0), 0);

  let overallSummary = 'No quiz answers recorded yet.';
  if (totalQuestions > 0) {
    const subjectLabel = subject ? ` in ${subject}` : '';
    const unansweredNote = totalUnanswered > 0 ? `, ${totalUnanswered} unanswered` : '';
    const timeoutNote = timingMeta?.timedOut ? ' [Auto-submitted when timer expired]' : '';
    if (weakestModalities.length === 0) {
      overallSummary = `Balanced performance${subjectLabel}: ${totalCorrect}/${totalQuestions} correct (${totalWrong} wrong${unansweredNote}) across all tested modalities.${timeoutNote}`;
    } else {
      const weakNames = weakestModalities.map((m) => MODALITY_LABELS[m]).join(', ');
      overallSummary =
        `${totalCorrect}/${totalQuestions} correct (${totalWrong} wrong${unansweredNote})${subjectLabel}. ` +
        `Needs focused attention in: ${weakNames}.${timeoutNote}`;
    }
  }

  const crossModal = scoredItems && scoredItems.length > 0 ? buildCrossModalReport(byModality, scoredItems) : undefined;

  return {
    overallSummary,
    strongestModality,
    weakestModalities,
    totalQuestions,
    totalCorrect,
    totalWrong,
    totalUnanswered,
    expectedTimeSeconds: timingMeta?.expectedTimeSeconds,
    actualTimeSeconds: timingMeta?.actualTimeSeconds,
    timedOut: timingMeta?.timedOut,
    subject,
    modalities: byModality,
    attentionAlerts,
    actionPlan,
    ...(crossModal ? { crossModal } : {}),
  };
}

/**
 * Aggregates multiple student diagnostic reports into a Class/Section, Standard/Grade,
 * or School-wide summary including Cohort Cross-Modal Correlation Matrix (guarded at N >= 8).
 */
export function aggregateDiagnosticReports(reports: VarkDiagnosticReport[]): {
  modalityAverages: Record<ModalityKey, number>;
  modalityWrongTotals: Record<ModalityKey, { wrong: number; total: number }>;
  weakModalityStudentCounts: Record<ModalityKey, number>;
  commonAlerts: string[];
  cohortSummary: string;
  correlationMatrix: CohortCorrelationMatrix;
} {
  const averages: Record<ModalityKey, number> = { visual: 0, auditory: 0, read_write: 0, kinesthetic: 0 };
  const wrongTotals: Record<ModalityKey, { wrong: number; total: number }> = {
    visual: { wrong: 0, total: 0 },
    auditory: { wrong: 0, total: 0 },
    read_write: { wrong: 0, total: 0 },
    kinesthetic: { wrong: 0, total: 0 },
  };
  const weakCounts: Record<ModalityKey, number> = { visual: 0, auditory: 0, read_write: 0, kinesthetic: 0 };
  const alertCounts = new Map<string, number>();

  for (const r of reports) {
    for (const mod of ALL_MODALITIES) {
      const m = r.modalities[mod];
      wrongTotals[mod].wrong += m.wrongCount;
      wrongTotals[mod].total += m.totalCount;
      if (m.status === 'weak' || r.weakestModalities.includes(mod)) {
        weakCounts[mod] += 1;
      }
    }
    for (const alert of r.attentionAlerts) {
      const key =
        alert.split(':')[0] +
        ': ' +
        (alert.includes('audio') || alert.includes('listening')
          ? 'Listen carefully before answering'
          : alert.includes('pattern')
            ? 'Visual pattern matching & observation needed'
            : 'Rushed responses detected');
      alertCounts.set(key, (alertCounts.get(key) || 0) + 1);
    }
  }

  for (const mod of ALL_MODALITIES) {
    const scored = reports.filter((r) => r.modalities[mod].totalCount > 0);
    if (scored.length > 0) {
      averages[mod] = Math.round(scored.reduce((s, r) => s + r.modalities[mod].scorePercent, 0) / scored.length);
    }
  }

  const commonAlerts = Array.from(alertCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([msg, count]) => `${msg} (${count} student${count === 1 ? '' : 's'})`);

  const topWeak = ALL_MODALITIES
    .map((m) => ({ mod: m, avg: averages[m], weakStudents: weakCounts[m], tested: wrongTotals[m].total > 0 }))
    .filter((x) => x.tested)
    .sort((a, b) => a.avg - b.avg)[0];

  const cohortSummary =
    reports.length === 0
      ? 'No completed quiz submissions in this selection yet.'
      : topWeak
        ? `Across ${reports.length} completed assessment${reports.length === 1 ? '' : 's'}, ${MODALITY_LABELS[topWeak.mod]} has the lowest average (${topWeak.avg}%, ${topWeak.weakStudents} student${topWeak.weakStudents === 1 ? '' : 's'} needing support).`
        : `${reports.length} completed assessment${reports.length === 1 ? '' : 's'} recorded.`;

  return {
    modalityAverages: averages,
    modalityWrongTotals: wrongTotals,
    weakModalityStudentCounts: weakCounts,
    commonAlerts,
    cohortSummary,
    correlationMatrix: computeCohortCorrelationMatrix(reports),
  };
}
