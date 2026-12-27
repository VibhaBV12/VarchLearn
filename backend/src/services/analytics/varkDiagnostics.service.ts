/**
 * VARK Diagnostic & Coaching Engine
 * Converts per-modality accuracy AND behavioral quiz telemetry (response speed,
 * audio listening ratio, skipped audio) into plain-English modality predictions
 * and actionable coaching recommendations for students, classes/sections, and standards.
 */

import {
  ModalityDiagnosticItem,
  ModalityKey,
  QuestionTelemetry,
  VarkDiagnosticReport,
} from '../../../../shared/types';

export interface ModalityInputStats {
  modality: ModalityKey;
  correctCount: number;
  wrongCount: number;
  totalCount: number;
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

export function diagnoseModalityPerformance(stats: ModalityInputStats): ModalityDiagnosticItem {
  const { modality, correctCount, wrongCount, totalCount, questionTelemetry } = stats;
  const scorePercent = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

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
      coachingRecommendation += ` (${rushedCount} item${rushedCount === 1 ? '' : 's'} answered very quickly — read the full sentence before picking.)`;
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
    totalCount,
    avgTimeSec,
    rushedCount,
    audioPlayedRatio,
    status,
    flags,
    coachingRecommendation:
      coachingRecommendation.trim() || `Complete more ${MODALITY_LABELS[modality]} items to generate tailored coaching.`,
  };
}

export function buildVarkDiagnosticReport(inputs: ModalityInputStats[], subject?: string): VarkDiagnosticReport {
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

  let overallSummary = 'No quiz answers recorded yet.';
  if (totalQuestions > 0) {
    const subjectLabel = subject ? ` in ${subject}` : '';
    if (weakestModalities.length === 0) {
      overallSummary = `Balanced performance${subjectLabel}: ${totalCorrect}/${totalQuestions} correct across all tested modalities.`;
    } else {
      const weakNames = weakestModalities.map((m) => MODALITY_LABELS[m]).join(', ');
      overallSummary =
        `${totalCorrect}/${totalQuestions} correct (${totalWrong} wrong)${subjectLabel}. ` +
        `Needs focused attention in: ${weakNames}.`;
    }
  }

  return {
    overallSummary,
    strongestModality,
    weakestModalities,
    totalQuestions,
    totalCorrect,
    totalWrong,
    subject,
    modalities: byModality,
    attentionAlerts,
    actionPlan,
  };
}

/**
 * Aggregates multiple student diagnostic reports into a Class/Section, Standard/Grade,
 * or School-wide summary without inventing synthetic scores.
 */
export function aggregateDiagnosticReports(reports: VarkDiagnosticReport[]): {
  modalityAverages: Record<ModalityKey, number>;
  modalityWrongTotals: Record<ModalityKey, { wrong: number; total: number }>;
  weakModalityStudentCounts: Record<ModalityKey, number>;
  commonAlerts: string[];
  cohortSummary: string;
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
      const key = alert.split(':')[0] + ': ' + (alert.includes('audio') || alert.includes('listening') ? 'Listen carefully before answering' : alert.includes('pattern') ? 'Visual pattern matching & observation needed' : 'Rushed responses detected');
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
  };
}
