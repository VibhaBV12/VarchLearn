import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  UniversalImageEngineService,
  buildEncyclopediaCandidates,
} from '../src/services/visual/universalImageEngine.service';

function makeFakeJpeg(size = 5000): Buffer {
  const buf = Buffer.alloc(size, 0x41);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  return buf;
}

describe('Universal Topic Image Engine', () => {
  it('buildEncyclopediaCandidates strips generic words and color adjectives cleanly', () => {
    const cands = buildEncyclopediaCandidates('White jasmine flower');
    assert.ok(cands.includes('White jasmine flower'));
    assert.ok(cands.some((c) => /^jasmine$/i.test(c)));

    const cands2 = buildEncyclopediaCandidates('Water cycle diagram');
    assert.ok(cands2.some((c) => /^water cycle$/i.test(c)));
  });

  it('caches verified Wikipedia image locally and rejects invalid/non-image payloads', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-uimg-'));
    const prevDir = process.env.IMAGE_STORAGE_DIR;
    process.env.IMAGE_STORAGE_DIR = tmpDir;
    try {
      let calls = 0;
      const mockFetch = async (url: string | URL | Request) => {
        calls++;
        const u = String(url);
        if (u.includes('en.wikipedia.org/api/rest_v1/page/summary/')) {
          return new Response(
            JSON.stringify({
              title: 'Jasmine',
              type: 'standard',
              thumbnail: { source: 'https://thumb.wikimedia.org/jasmine/330px-Jasmine.jpg' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(makeFakeJpeg(6000), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
      };

      const mockSpec = {
        data: {
          isImageNecessary: true,
          mainSubject: 'White jasmine flower',
          requiredObjects: ['white star-shaped petals'],
          relationships: ['petals surround golden center'],
          composition: 'centered close-up',
          labels: [],
          gradeLevel: 'Class 4',
          visualStyle: 'natural botanical photo',
          avoidItems: ['watermarks'],
          encyclopediaQueries: ['Jasmine'],
          preferRealEncyclopedia: true,
        },
      };

      const r1 = await UniversalImageEngineService.generateTopicImage(
        { query: 'White jasmine flower', mode: 'real_photo' },
        { fetchImpl: mockFetch, llmGenerate: async () => mockSpec }
      );
      assert.equal(r1.provider, 'wikimedia_encyclopedia');
      assert.equal(r1.cached, false);
      assert.ok(r1.imageUrl.startsWith('/api/v1/visual-assets/'));
      assert.equal(calls, 2);

      // Second call must hit local disk cache (zero extra HTTP calls!)
      const r2 = await UniversalImageEngineService.generateTopicImage(
        { query: 'White jasmine flower', mode: 'real_photo' },
        { fetchImpl: mockFetch, llmGenerate: async () => mockSpec }
      );
      assert.equal(r2.cached, true);
      assert.equal(r2.imageUrl, r1.imageUrl);
      assert.equal(calls, 2);

      // Reject non-image corrupt payload
      await assert.rejects(() =>
        UniversalImageEngineService.generateTopicImage(
          { query: 'Corrupt topic xyz', mode: 'auto', forceRefresh: true },
          {
            llmGenerate: async () => mockSpec,
            fetchImpl: async () =>
              new Response('<html>error page</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
          }
        )
      );
    } finally {
      process.env.IMAGE_STORAGE_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('generateChoiceImageGrid preserves A/B/C/D order with neutral non-spoiler altText', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-grid-'));
    const prevDir = process.env.IMAGE_STORAGE_DIR;
    process.env.IMAGE_STORAGE_DIR = tmpDir;
    try {
      const imgs = await UniversalImageEngineService.generateChoiceImageGrid(
        ['White jasmine', 'Red dahlia', 'Yellow chrysanthemum', 'Blue hibiscus'],
        { subject: 'Science' },
        {
          fetchImpl: async () => new Response(makeFakeJpeg(6000), { status: 200, headers: { 'Content-Type': 'image/jpeg' } }),
          llmGenerate: async () => ({
            data: {
              isImageNecessary: true,
              mainSubject: 'Flower bloom',
              requiredObjects: ['petals'],
              relationships: [],
              composition: 'centered close-up',
              labels: [],
              gradeLevel: 'Class 4',
              visualStyle: 'botanical photo',
              avoidItems: ['labels'],
              encyclopediaQueries: [],
              preferRealEncyclopedia: false,
            },
          }),
        }
      );
      assert.equal(imgs.length, 4);
      assert.deepEqual(imgs.map((i) => i.label), ['A', 'B', 'C', 'D']);
      for (const i of imgs) {
        assert.doesNotMatch(i.altText, /jasmine|dahlia|chrysanthemum|hibiscus/i);
        assert.ok(i.imageUrl.startsWith('/api/v1/visual-assets/'));
      }
    } finally {
      process.env.IMAGE_STORAGE_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
