export const DEFAULT_EXPECTED_SECONDS_PER_QUESTION = 45;

export interface CombinedPerformanceInput {
  correctCount: number;
  wrongCount: number;
  unansweredCount?: number;
  totalCount: number;
  expectedTimeSec: number;
  actualTimeSec: number;
}

export interface CombinedPerformanceResult {
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  totalCount: number;
  accuracyPercent: number;
  expectedTimeSec: number;
  actualTimeSec: number;
  timeEfficiencyPercent: number;
  combinedScorePercent: number;
}

export function calculateExpectedTimeSeconds(totalQuestions: number, estimatedMinutes?: number): number {
  if (typeof estimatedMinutes === 'number' && Number.isFinite(estimatedMinutes) && estimatedMinutes > 0) {
    return Math.max(30, Math.round(estimatedMinutes * 60));
  }
  const qCount = Math.max(1, Math.floor(totalQuestions || 1));
  return Math.max(60, qCount * DEFAULT_EXPECTED_SECONDS_PER_QUESTION);
}

/**
 * Exact VarchLearn Combined Performance Formula:
 *   Accuracy = (Correct Answers / Total Questions) * 100
 *   Time Efficiency = min(100, (Expected Time / Actual Time) * 100)
 *   Combined Performance = (Accuracy * 0.70) + (Time Efficiency * 0.30)
 *
 * Safeguard: if zero questions were answered (all unanswered), Time Efficiency and Combined
 * score are 0 so submitting blank instantly cannot earn free speed points.
 */
export function calculateCombinedModalityPerformance(
  input: CombinedPerformanceInput
): CombinedPerformanceResult {
  const totalCount = Math.max(0, Math.floor(input.totalCount || 0));
  const correctCount = Math.max(0, Math.min(totalCount, Math.floor(input.correctCount || 0)));
  const wrongCount = Math.max(0, Math.min(totalCount - correctCount, Math.floor(input.wrongCount || 0)));
  const unansweredCount =
    typeof input.unansweredCount === 'number'
      ? Math.max(0, Math.min(totalCount - correctCount - wrongCount, Math.floor(input.unansweredCount)))
      : Math.max(0, totalCount - correctCount - wrongCount);

  const answeredCount = correctCount + wrongCount;
  const expectedTimeSec = Math.max(0, Math.round((Number(input.expectedTimeSec) || 0) * 10) / 10);
  const actualTimeSec = Math.max(0, Math.round((Number(input.actualTimeSec) || 0) * 10) / 10);

  const accuracyRaw = totalCount > 0 ? (correctCount / totalCount) * 100 : 0;
  const accuracyPercent = Math.max(0, Math.min(100, Math.round(accuracyRaw * 10) / 10));

  let timeEfficiencyRaw = 0;
  if (totalCount > 0 && answeredCount > 0 && expectedTimeSec > 0 && actualTimeSec > 0) {
    timeEfficiencyRaw = Math.min(100, (expectedTimeSec / Math.max(1, actualTimeSec)) * 100);
  }
  const timeEfficiencyPercent = Math.max(0, Math.min(100, Math.round(timeEfficiencyRaw * 10) / 10));

  const combinedRaw =
    totalCount > 0 && answeredCount > 0 ? accuracyRaw * 0.7 + timeEfficiencyRaw * 0.3 : 0;
  const combinedScorePercent = Math.max(0, Math.min(100, Math.round(combinedRaw)));

  return {
    correctCount,
    wrongCount,
    unansweredCount,
    totalCount,
    accuracyPercent: Math.round(accuracyPercent),
    expectedTimeSec,
    actualTimeSec,
    timeEfficiencyPercent: Math.round(timeEfficiencyPercent),
    combinedScorePercent,
  };
}

export function formatCountdownMMSS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
