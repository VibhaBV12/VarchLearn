import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCombinedModalityPerformance,
  calculateExpectedTimeSeconds,
  formatCountdownMMSS,
} from '../../shared/utils/performanceScoring';
import { buildVarkDiagnosticReport } from '../src/services/analytics/varkDiagnostics.service';

describe('Timer-Based Assessment & Combined Performance Scoring', () => {
  it('computes expected time accurately and formats MM:SS countdown cleanly', () => {
    assert.equal(calculateExpectedTimeSeconds(2), 90);
    assert.equal(calculateExpectedTimeSeconds(1), 60);
    assert.equal(calculateExpectedTimeSeconds(8), 360);
    assert.equal(calculateExpectedTimeSeconds(4, 5), 300);

    assert.equal(formatCountdownMMSS(360), '06:00');
    assert.equal(formatCountdownMMSS(65), '01:05');
    assert.equal(formatCountdownMMSS(0), '00:00');
    assert.equal(formatCountdownMMSS(-5), '00:00');
  });

  it('matches exact formula: Accuracy 70% + Time Efficiency 30% (capped at 100%)', () => {
    // 3/4 correct (75%), actual 60s <= expected 120s -> time efficiency capped at 100%
    // Combined = 75 * 0.70 + 100 * 0.30 = 52.5 + 30 = 82.5 -> 83
    const fast = calculateCombinedModalityPerformance({
      correctCount: 3,
      wrongCount: 1,
      unansweredCount: 0,
      totalCount: 4,
      expectedTimeSec: 120,
      actualTimeSec: 60,
    });
    assert.equal(fast.accuracyPercent, 75);
    assert.equal(fast.timeEfficiencyPercent, 100);
    assert.equal(fast.combinedScorePercent, 83);

    // 2/4 correct (50%), actual 200s vs expected 100s -> time efficiency = 50%
    // Combined = 50 * 0.70 + 50 * 0.30 = 50
    const slow = calculateCombinedModalityPerformance({
      correctCount: 2,
      wrongCount: 1,
      unansweredCount: 1,
      totalCount: 4,
      expectedTimeSec: 100,
      actualTimeSec: 200,
    });
    assert.equal(slow.accuracyPercent, 50);
    assert.equal(slow.unansweredCount, 1);
    assert.equal(slow.timeEfficiencyPercent, 50);
    assert.equal(slow.combinedScorePercent, 50);
  });

  it('gives 0 time bonus when zero questions were answered (all unanswered on timeout)', () => {
    const blank = calculateCombinedModalityPerformance({
      correctCount: 0,
      wrongCount: 0,
      unansweredCount: 4,
      totalCount: 4,
      expectedTimeSec: 180,
      actualTimeSec: 10,
    });
    assert.equal(blank.accuracyPercent, 0);
    assert.equal(blank.timeEfficiencyPercent, 0);
    assert.equal(blank.combinedScorePercent, 0);
    assert.equal(blank.unansweredCount, 4);
  });

  it('buildVarkDiagnosticReport propagates combined scores, unanswered counts, and timeout metadata', () => {
    const report = buildVarkDiagnosticReport(
      [
        {
          modality: 'visual',
          correctCount: 2,
          wrongCount: 0,
          unansweredCount: 0,
          totalCount: 2,
          expectedTimeSec: 90,
          actualTimeSec: 45,
          questionTelemetry: [],
        },
        {
          modality: 'auditory',
          correctCount: 1,
          wrongCount: 0,
          unansweredCount: 1,
          totalCount: 2,
          expectedTimeSec: 90,
          actualTimeSec: 90,
          questionTelemetry: [{ questionId: 'a1', timeSpentSec: 90, audioPlayed: true }],
        },
        {
          modality: 'read_write',
          correctCount: 1,
          wrongCount: 1,
          unansweredCount: 0,
          totalCount: 2,
          expectedTimeSec: 90,
          actualTimeSec: 180,
          questionTelemetry: [],
        },
        {
          modality: 'kinesthetic',
          correctCount: 0,
          wrongCount: 0,
          unansweredCount: 2,
          totalCount: 2,
          expectedTimeSec: 90,
          actualTimeSec: 0,
          questionTelemetry: [],
        },
      ],
      'Science',
      undefined,
      { expectedTimeSeconds: 360, actualTimeSeconds: 360, timedOut: true }
    );

    assert.equal(report.timedOut, true);
    assert.equal(report.totalQuestions, 8);
    assert.equal(report.totalCorrect, 4);
    assert.equal(report.totalWrong, 1);
    assert.equal(report.totalUnanswered, 3);
    assert.equal(report.modalities.visual.accuracyPercent, 100);
    assert.equal(report.modalities.visual.timeEfficiencyPercent, 100);
    assert.equal(report.modalities.visual.combinedScorePercent, 100);
    // auditory: 1/2 = 50% acc, 90/90 = 100% eff -> 35 + 30 = 65
    assert.equal(report.modalities.auditory.combinedScorePercent, 65);
    // read_write: 1/2 = 50% acc, 90/180 = 50% eff -> 35 + 15 = 50
    assert.equal(report.modalities.read_write.combinedScorePercent, 50);
    // kinesthetic: all unanswered -> 0
    assert.equal(report.modalities.kinesthetic.combinedScorePercent, 0);
    assert.match(report.overallSummary, /unanswered/i);
    assert.match(report.overallSummary, /timer expired/i);
  });
});
