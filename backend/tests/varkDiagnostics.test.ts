import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateDiagnosticReports,
  buildVarkDiagnosticReport,
} from '../src/services/analytics/varkDiagnostics.service';

describe('VARK Diagnostic & Coaching Engine', () => {
  it('flags visual pattern-matching gap when 3 visual questions are answered wrong', () => {
    const report = buildVarkDiagnosticReport(
      [
        {
          modality: 'visual',
          correctCount: 0,
          wrongCount: 3,
          totalCount: 3,
          questionTelemetry: [
            { questionId: 'v1', timeSpentSec: 6 },
            { questionId: 'v2', timeSpentSec: 5 },
            { questionId: 'v3', timeSpentSec: 7 },
          ],
        },
        {
          modality: 'auditory',
          correctCount: 2,
          wrongCount: 0,
          totalCount: 2,
          questionTelemetry: [
            { questionId: 'a1', timeSpentSec: 12, audioPlayed: true },
            { questionId: 'a2', timeSpentSec: 14, audioPlayed: true },
          ],
        },
        { modality: 'read_write', correctCount: 2, wrongCount: 1, totalCount: 3, questionTelemetry: [] },
        { modality: 'kinesthetic', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [] },
      ],
      'Mathematics'
    );

    assert.equal(report.totalQuestions, 10);
    assert.equal(report.totalWrong, 4);
    assert.equal(report.modalities.visual.status, 'weak');
    assert.ok(report.modalities.visual.flags.includes('VISUAL_PATTERN_GAP'));
    assert.match(report.modalities.visual.coachingRecommendation, /pattern matching/i);
    assert.ok(report.weakestModalities.includes('visual'));
    assert.equal(report.strongestModality, 'auditory');
  });

  it('flags skipped audio and fast answers on auditory questions', () => {
    const report = buildVarkDiagnosticReport(
      [
        { modality: 'visual', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [] },
        {
          modality: 'auditory',
          correctCount: 0,
          wrongCount: 2,
          totalCount: 2,
          questionTelemetry: [
            { questionId: 'a1', timeSpentSec: 2, audioPlayed: false },
            { questionId: 'a2', timeSpentSec: 1.5, audioPlayed: false },
          ],
        },
        { modality: 'read_write', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [] },
        { modality: 'kinesthetic', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [] },
      ],
      'Mathematics'
    );

    assert.ok(report.modalities.auditory.flags.includes('SKIPPED_AUDIO'));
    assert.equal(report.modalities.auditory.audioPlayedRatio, 0);
    assert.equal(report.modalities.auditory.rushedCount, 2);
    assert.match(report.modalities.auditory.coachingRecommendation, /without playing the audio/i);
    assert.ok(report.attentionAlerts.some((a) => /audio/i.test(a)));
  });

  it('aggregates multiple student reports into section/standard summary without NaN', () => {
    const r1 = buildVarkDiagnosticReport([
      { modality: 'visual', correctCount: 1, wrongCount: 2, totalCount: 3, questionTelemetry: [] },
      { modality: 'auditory', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [{ questionId: 'a1', timeSpentSec: 10, audioPlayed: true }] },
      { modality: 'read_write', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [] },
      { modality: 'kinesthetic', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [] },
    ]);
    const r2 = buildVarkDiagnosticReport([
      { modality: 'visual', correctCount: 0, wrongCount: 3, totalCount: 3, questionTelemetry: [] },
      { modality: 'auditory', correctCount: 1, wrongCount: 1, totalCount: 2, questionTelemetry: [{ questionId: 'a2', timeSpentSec: 2, audioPlayed: false }] },
      { modality: 'read_write', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [] },
      { modality: 'kinesthetic', correctCount: 1, wrongCount: 1, totalCount: 2, questionTelemetry: [] },
    ]);

    const agg = aggregateDiagnosticReports([r1, r2]);
    assert.equal(agg.modalityAverages.visual, 17); // round((33 + 0) / 2)
    assert.equal(agg.weakModalityStudentCounts.visual, 2);
    assert.equal(agg.modalityWrongTotals.visual.wrong, 5);
    assert.equal(agg.modalityWrongTotals.visual.total, 6);
    assert.ok(agg.commonAlerts.length > 0);
  });

  it('handles zero-question empty reports safely', () => {
    const report = buildVarkDiagnosticReport([]);
    assert.equal(report.totalQuestions, 0);
    assert.equal(report.strongestModality, null);
    assert.deepEqual(report.weakestModalities, []);
  });
});
