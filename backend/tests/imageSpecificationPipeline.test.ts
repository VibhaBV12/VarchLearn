import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  ImageSpecificationService,
  compilePromptFromSpec,
} from '../src/services/visual/imageSpecification.service';
import { UniversalImageEngineService } from '../src/services/visual/universalImageEngine.service';
import { ENV } from '../src/config/env';

function makeFakeJpeg(size = 5500): Buffer {
  const buf = Buffer.alloc(size, 0x33);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  return buf;
}

describe('LLM-Driven Educational Image Specification Pipeline', () => {
  it('defaults AI_IMAGE_GENERATION_ENABLED to true and respects explicit false override', async () => {
    const prev = process.env.AI_IMAGE_GENERATION_ENABLED;
    delete process.env.AI_IMAGE_GENERATION_ENABLED;
    assert.equal(ENV.aiImageGenerationEnabled, true);

    process.env.AI_IMAGE_GENERATION_ENABLED = 'false';
    try {
      const disabled = await UniversalImageEngineService.generateTopicImage({ query: 'Volcano' });
      assert.equal(disabled.status, 'disabled');
      assert.equal(disabled.imageUrl, '');
    } finally {
      if (prev === undefined) delete process.env.AI_IMAGE_GENERATION_ENABLED;
      else process.env.AI_IMAGE_GENERATION_ENABLED = prev;
    }
  });

  it('builds a full structured spec from LLM and compiles a focused prompt without raw textbook paragraph dump', async () => {
    const longParagraph =
      'Paragraph 4.2: In the morning assembly students discussed how the garden behaves in May. Plants make food during photosynthesis using roots that pull water from soil, green leaves taking carbon dioxide from the air, sunlight absorbed by chlorophyll, producing glucose and releasing oxygen.';

    const spec = await ImageSpecificationService.createSpecification(
      {
        topic: 'Photosynthesis',
        subject: 'Science',
        className: 'Class 4',
        questionPrompt: 'Which part absorbs water from the soil during photosynthesis?',
        contextSnippet: longParagraph,
      },
      {
        llmGenerate: async () => ({
          data: {
            isImageNecessary: true,
            mainSubject: 'Green plant performing photosynthesis',
            requiredObjects: ['roots in soil', 'water arrows', 'green leaves', 'sunlight rays', 'CO2 arrow', 'O2 arrow'],
            relationships: ['roots absorb water from soil', 'leaves receive sunlight and CO2', 'leaves release O2'],
            composition: 'side cross-section centered on clean light background',
            labels: ['Roots', 'Water', 'Sunlight', 'Leaf'],
            gradeLevel: 'Class 4',
            visualStyle: 'clean children science textbook diagram',
            avoidItems: ['unrelated flowers', 'human figures', 'stock watermarks'],
            encyclopediaQueries: ['Photosynthesis'],
            preferRealEncyclopedia: true,
          },
        }),
      }
    );

    assert.equal(spec.isImageNecessary, true);
    assert.equal(spec.mainSubject, 'Green plant performing photosynthesis');
    assert.ok(spec.requiredObjects.includes('roots in soil'));
    assert.ok(spec.relationships.length >= 2);
    assert.match(spec.compiledPrompt, /Green plant performing photosynthesis/);
    assert.match(spec.compiledPrompt, /roots in soil/);
    assert.match(spec.compiledPrompt, /Class 4/);
    assert.doesNotMatch(spec.compiledPrompt, /morning assembly/);
  });

  it('skips image generation completely when LLM sets isImageNecessary: false', async () => {
    let fetchCalls = 0;
    const result = await UniversalImageEngineService.generateTopicImage(
      {
        query: 'Meaning of honesty',
        topic: 'Vocabulary',
        subject: 'English',
        className: 'Class 4',
        questionPrompt: 'Define the word honesty in one sentence.',
      },
      {
        llmGenerate: async () => ({
          data: {
            isImageNecessary: false,
            unnecessaryReason: 'Abstract vocabulary definition does not need a diagram.',
            mainSubject: 'Honesty definition',
            requiredObjects: [],
            relationships: [],
            composition: 'none',
            labels: [],
            gradeLevel: 'Class 4',
            visualStyle: 'none',
            avoidItems: [],
            encyclopediaQueries: [],
            preferRealEncyclopedia: false,
          },
        }),
        fetchImpl: async () => {
          fetchCalls++;
          return new Response(makeFakeJpeg(), { status: 200 });
        },
      }
    );

    assert.equal(result.status, 'not_required');
    assert.equal(result.imageUrl, '');
    assert.equal(fetchCalls, 0);
  });

  it('forces labels: [] on anti-spoiler identification requests', async () => {
    const spec = await ImageSpecificationService.createSpecification(
      {
        query: 'White jasmine flower',
        subject: 'Science',
        className: 'Class 4',
        questionPrompt: 'Which picture shows a jasmine flower?',
        suppressLabels: true,
      },
      {
        llmGenerate: async () => ({
          data: {
            isImageNecessary: true,
            mainSubject: 'White jasmine flower',
            requiredObjects: ['star-shaped white petals', 'green leaves'],
            relationships: ['petals surround yellow center'],
            composition: 'centered close-up on soft neutral background',
            labels: ['White Jasmine'], // LLM mistakenly tried to include spoiler label!
            gradeLevel: 'Class 4',
            visualStyle: 'natural botanical photo',
            avoidItems: [],
            encyclopediaQueries: ['Jasmine'],
            preferRealEncyclopedia: true,
          },
        }),
      }
    );

    assert.deepEqual(spec.labels, []);
    assert.match(spec.compiledPrompt, /NO text, NO words, NO labels/i);
  });

  it('validates relevance, rejects wrong-color/unrelated encyclopedia images, refines spec, and regenerates', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-spec-retry-'));
    const prevDir = process.env.IMAGE_STORAGE_DIR;
    process.env.IMAGE_STORAGE_DIR = tmpDir;
    try {
      const seenUrls: string[] = [];
      const res = await UniversalImageEngineService.generateTopicImage(
        {
          query: 'Blue hibiscus flower',
          subject: 'Science',
          className: 'Class 4',
          suppressLabels: true,
          forceRefresh: true,
        },
        {
          llmGenerate: async () => ({
            data: {
              isImageNecessary: true,
              mainSubject: 'Blue hibiscus flower',
              requiredObjects: ['five blue petals', 'central stamen column'],
              relationships: ['stamen emerges from blue petal center'],
              composition: 'centered single bloom close-up',
              labels: [],
              gradeLevel: 'Class 4',
              visualStyle: 'clean realistic botanical illustration',
              avoidItems: ['red hibiscus', 'pink hibiscus'],
              encyclopediaQueries: ['Hibiscus'],
              preferRealEncyclopedia: true,
            },
          }),
          fetchImpl: async (url) => {
            const u = String(url);
            seenUrls.push(u);
            if (u.includes('en.wikipedia.org')) {
              return new Response(
                JSON.stringify({
                  title: 'Hibiscus',
                  description: 'A red flowering plant in the mallow family',
                  type: 'standard',
                  thumbnail: { source: 'https://thumb.wikimedia.org/hibiscus/330px-Red_Hibiscus.jpg' },
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              );
            }
            if (u.includes('thumb.wikimedia.org')) {
              return new Response(makeFakeJpeg(5500), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
            }
            // Pollinations prompt-conditioned call should carry the refined structured prompt!
            return new Response(makeFakeJpeg(6500), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
          },
        }
      );

      // Should have rejected red encyclopedia hibiscus and regenerated via refined prompt-conditioned AI!
      assert.equal(res.status, 'generated');
      assert.equal(res.provider, 'pollinations_ai');
      assert.ok(seenUrls.some((u) => u.includes('image.pollinations.ai')));
      const aiUrl = decodeURIComponent(seenUrls.find((u) => u.includes('image.pollinations.ai')) || '');
      assert.match(aiUrl, /Blue hibiscus flower/i);
      assert.match(aiUrl, /five blue petals/i);
      assert.match(aiUrl, /NO text, NO words, NO labels/i);
    } finally {
      process.env.IMAGE_STORAGE_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('compilePromptFromSpec guarantees clean structured prompt', () => {
    const prompt = compilePromptFromSpec({
      isImageNecessary: true,
      mainSubject: 'Water cycle',
      requiredObjects: ['sun', 'ocean', 'clouds', 'rain'],
      relationships: ['sun heats ocean', 'vapour rises to clouds', 'clouds drop rain'],
      composition: 'wide landscape cross-section',
      labels: ['Evaporation', 'Condensation', 'Rain'],
      gradeLevel: 'Class 4',
      visualStyle: 'textbook diagram',
      avoidItems: ['cars'],
      encyclopediaQueries: ['Water cycle'],
      preferRealEncyclopedia: true,
    });
    assert.match(prompt, /Main subject: Water cycle/);
    assert.match(prompt, /Evaporation, Condensation, Rain/);
    assert.match(prompt, /Avoid:.*cars/);
  });
});
