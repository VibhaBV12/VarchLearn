import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AudioGenerationService } from '../src/services/audio/audioGeneration.service';
import { MediaStorageService, detectMagicMime } from '../src/services/media/mediaStorage.service';
import {
  VisualCardDeckService,
  resolveCardLevelConfig,
} from '../src/services/visual/visualCardDeck.service';
import { VisualPairGeneratorService } from '../src/services/visual/visualPairGenerator.service';
import { ReadWriteTaskGeneratorService } from '../src/services/readWrite/readWriteTaskGenerator.service';
import {
  buildVarkDiagnosticReport,
  computeCohortCorrelationMatrix,
  pearsonCorrelation,
} from '../src/services/analytics/varkDiagnostics.service';
import { sanitizeSvgMarkup } from '../src/services/ai/svgSanitizer';

function makeMinimalWavBuffer(size = 128): Buffer {
  const buf = Buffer.alloc(size);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(size - 8, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  return buf;
}

describe('Multimodal VARK Assessment Engines', () => {
  it('MediaStorageService detects magic bytes and stores/caches content-addressed WAV files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-media-'));
    const prev = process.env.AUDIO_STORAGE_DIR;
    process.env.AUDIO_STORAGE_DIR = tmpDir;
    try {
      const wav = makeMinimalWavBuffer(256);
      assert.equal(detectMagicMime(wav)?.mime, 'audio/wav');
      assert.equal(detectMagicMime(Buffer.from('not a media file at all 12345')), null);

      const key = MediaStorageService.computeKeyHash(['test', 'photosynthesis']);
      const saved1 = MediaStorageService.saveBuffer('audio', wav, key);
      assert.equal(saved1.cached, false);
      assert.ok(saved1.publicUrl.startsWith('/api/v1/audio-assets/'));

      const saved2 = MediaStorageService.findCachedByKey('audio', key, '.wav');
      assert.ok(saved2);
      assert.equal(saved2.cached, true);
      assert.equal(saved2.sha256, saved1.sha256);
    } finally {
      process.env.AUDIO_STORAGE_DIR = prev;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('AudioGenerationService caches Groq Orpheus WAV and gracefully falls back on model_terms_required', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-audio-'));
    const prevDir = process.env.AUDIO_STORAGE_DIR;
    const prevKey = process.env.GROQ_API_KEY;
    process.env.AUDIO_STORAGE_DIR = tmpDir;
    process.env.GROQ_API_KEY = 'test-dummy-key';
    try {
      // 1. Terms required fallback
      const termsRes = await AudioGenerationService.synthesizeSpeech(
        { text: 'Plants absorb carbon dioxide and release oxygen.', voice: 'autumn' },
        {
          fetchImpl: async () =>
            new Response(
              JSON.stringify({ error: { code: 'model_terms_required', message: 'requires terms acceptance' } }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            ),
        }
      );
      assert.equal(termsRes.provider, 'browser_tts_fallback');
      assert.match(termsRes.fallbackReason || '', /terms acceptance/i);

      // 2. Successful synthesis + immediate cache hit on second call
      let calls = 0;
      const mockFetch = async () => {
        calls++;
        return new Response(makeMinimalWavBuffer(256), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
      };
      const first = await AudioGenerationService.synthesizeSpeech(
        { text: 'Water evaporates from lakes into clouds.', voice: 'autumn' },
        { fetchImpl: mockFetch }
      );
      assert.equal(first.provider, 'groq_orpheus');
      assert.equal(first.cached, false);
      assert.equal(calls, 1);

      const second = await AudioGenerationService.synthesizeSpeech(
        { text: 'Water evaporates from lakes into clouds.', voice: 'autumn' },
        { fetchImpl: mockFetch }
      );
      assert.equal(second.provider, 'groq_orpheus');
      assert.equal(second.cached, true);
      assert.equal(calls, 1); // Zero extra network call!
    } finally {
      process.env.AUDIO_STORAGE_DIR = prevDir;
      process.env.GROQ_API_KEY = prevKey;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('VisualCardDeckService scales 4 -> 8 -> 12 unique cards and adapts peek time by class standard', async () => {
    const c4Easy = resolveCardLevelConfig('Class 4', 1);
    const c4Hard = resolveCardLevelConfig('Class 4', 3);
    const c7Hard = resolveCardLevelConfig('Class 7', 3);

    assert.equal(c4Easy.gridSize, 4);
    assert.equal(c4Hard.gridSize, 12);
    assert.ok(c4Easy.peekDurationSec > c4Hard.peekDurationSec);
    assert.ok(c4Hard.peekDurationSec >= c7Hard.peekDurationSec);
    assert.equal(c7Hard.showLabelsDuringRecall, false);

    for (const lv of [1, 2, 3] as const) {
      const deck = await VisualCardDeckService.generateCardDeck({
        className: 'Class 4',
        subject: 'Science',
        topic: 'Photosynthesis',
        level: lv,
        seed: `fixed-${lv}`,
      });
      const expected = lv === 1 ? 4 : lv === 2 ? 8 : 12;
      assert.equal(deck.cards.length, expected);
      assert.equal(new Set(deck.cards.map((c) => c.id)).size, expected);
      assert.ok(deck.cards.some((c) => c.id === deck.targetCardId));
      for (const c of deck.cards) {
        assert.ok(c.svgMarkup && sanitizeSvgMarkup(c.svgMarkup), `Invalid SVG on card ${c.id}`);
      }
    }

    const fracDeck = await VisualCardDeckService.generateCardDeck({
      className: 'Class 4',
      subject: 'Mathematics',
      topic: 'Fractions',
      level: 2,
      seed: 'frac-seed',
    });
    assert.equal(fracDeck.cards.length, 8);
    assert.ok(fracDeck.cards.every((c) => /\//.test(c.label)));
  });

  it('VisualPairGeneratorService creates paired accurate vs mutated diagrams for Photosynthesis and Fractions', async () => {
    const psPair = await VisualPairGeneratorService.generateVisualPair({
      className: 'Class 4',
      subject: 'Science',
      topic: 'Photosynthesis',
      mode: 'audio_to_visual_match',
    });
    assert.equal(psPair.options.length, 2);
    const correct = psPair.options.find((o) => o.id === psPair.correctOptionId);
    const wrong = psPair.options.find((o) => o.id !== psPair.correctOptionId);
    assert.ok(correct?.svgMarkup && sanitizeSvgMarkup(correct.svgMarkup));
    assert.ok(wrong?.svgMarkup && sanitizeSvgMarkup(wrong.svgMarkup));
    assert.ok(wrong?.factualMutation && wrong.factualMutation.length > 5);

    const fracPair = await VisualPairGeneratorService.generateVisualPair({
      className: 'Class 4',
      subject: 'Mathematics',
      topic: 'Show 3/4 on a fraction bar',
      mode: 'visual_spot_correct',
    });
    assert.equal(fracPair.options.length, 2);
    assert.ok(fracPair.options.some((o) => o.factualMutation));
  });

  it('ReadWriteTaskGeneratorService picks appropriate task modes across grades', () => {
    assert.equal(ReadWriteTaskGeneratorService.resolveModeForLevel('Class 3', 'Hard'), 'cloze');
    assert.equal(ReadWriteTaskGeneratorService.resolveModeForLevel('Class 4', 'Medium'), 'sequence');
    assert.equal(ReadWriteTaskGeneratorService.resolveModeForLevel('Class 5', 'Hard'), 'short_answer');
  });

  it('Cross-Modal Correlation Engine flags A->MCQ↑ / A->V↓ gap, memory threshold, and guards Pearson r at N >= 8', () => {
    const report = buildVarkDiagnosticReport(
      [
        { modality: 'visual', correctCount: 1, wrongCount: 1, totalCount: 2, questionTelemetry: [] },
        {
          modality: 'auditory',
          correctCount: 1,
          wrongCount: 1,
          totalCount: 2,
          questionTelemetry: [
            { questionId: 'a1', timeSpentSec: 12, audioPlayed: true, audioListenPercent: 100 },
            { questionId: 'a2', timeSpentSec: 10, audioPlayed: true, audioListenPercent: 100 },
          ],
        },
        { modality: 'read_write', correctCount: 2, wrongCount: 0, totalCount: 2, questionTelemetry: [] },
        { modality: 'kinesthetic', correctCount: 1, wrongCount: 0, totalCount: 1, questionTelemetry: [] },
      ],
      'Science',
      [
        {
          questionId: 'v1',
          modality: 'visual',
          isCorrect: true,
          telemetry: { questionId: 'v1', timeSpentSec: 4, taskKind: 'visual_card_jumble', gridSize: 4 },
        },
        {
          questionId: 'v2',
          modality: 'visual',
          isCorrect: false,
          telemetry: { questionId: 'v2', timeSpentSec: 5, taskKind: 'visual_card_jumble', gridSize: 8 },
        },
        {
          questionId: 'a1',
          modality: 'auditory',
          isCorrect: true,
          telemetry: { questionId: 'a1', timeSpentSec: 12, audioPlayed: true, audioListenPercent: 100, taskKind: 'audio_mcq' },
        },
        {
          questionId: 'a2',
          modality: 'auditory',
          isCorrect: false,
          telemetry: {
            questionId: 'a2',
            timeSpentSec: 10,
            audioPlayed: true,
            audioListenPercent: 100,
            taskKind: 'audio_to_visual_match',
            crossModalPair: 'auditory->visual',
          },
        },
        {
          questionId: 'r1',
          modality: 'read_write',
          isCorrect: true,
          telemetry: { questionId: 'r1', timeSpentSec: 8, taskKind: 'read_write_mcq' },
        },
        {
          questionId: 'r2',
          modality: 'read_write',
          isCorrect: false,
          telemetry: { questionId: 'r2', timeSpentSec: 15, taskKind: 'read_write_short_answer', rubricScore: 40 },
        },
        {
          questionId: 'k1',
          modality: 'kinesthetic',
          isCorrect: true,
          telemetry: { questionId: 'k1', timeSpentSec: 14, kinestheticCompleted: true, kinestheticErrors: 3 },
        },
      ]
    );

    assert.ok(report.crossModal);
    const codes = report.crossModal.differentialFindings.map((f) => f.code);
    assert.ok(codes.includes('AUDIO_OK_VISUAL_DECODING_GAP'));
    assert.ok(codes.includes('VISUAL_WORKING_MEMORY_LIMIT'));
    assert.ok(codes.includes('RECOGNITION_STRONGER_THAN_RECALL'));
    assert.ok(codes.includes('TRIAL_AND_ERROR_HANDS_ON'));
    assert.equal(report.crossModal.transferBridges.visualMemoryCurve.loadThreshold, 8);

    // Exact Pearson r check
    assert.equal(pearsonCorrelation([10, 20, 30, 40], [20, 40, 60, 80]), 1);
    assert.equal(pearsonCorrelation([10, 20, 30, 40], [80, 60, 40, 20]), -1);

    // Cohort sample-size guard (N < 8 -> insufficientSample)
    const small = computeCohortCorrelationMatrix([report, report]);
    assert.equal(small.insufficientSample, true);
    assert.equal(small.sampleSize, 2);

    const enough = computeCohortCorrelationMatrix(
      Array.from({ length: 8 }, (_, idx) =>
        buildVarkDiagnosticReport([
          { modality: 'visual', correctCount: idx % 4, wrongCount: 4 - (idx % 4), totalCount: 4, questionTelemetry: [] },
          { modality: 'auditory', correctCount: idx % 4, wrongCount: 4 - (idx % 4), totalCount: 4, questionTelemetry: [] },
          { modality: 'read_write', correctCount: 3, wrongCount: 1, totalCount: 4, questionTelemetry: [] },
          { modality: 'kinesthetic', correctCount: 2, wrongCount: 2, totalCount: 4, questionTelemetry: [] },
        ])
      )
    );
    assert.equal(enough.insufficientSample, false);
    assert.equal(enough.matrix[0][1], 1); // visual & auditory move identically
  });
});
