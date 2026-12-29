import { ENV } from '../../config/env';
import { MediaStorageService, detectMagicMime } from '../media/mediaStorage.service';
import { resolveRasterImageProvider } from './imageProvider.interface';
import {
  EducationalImageSpecification,
  ImageRelevanceValidationResult,
  ImageSpecificationService,
} from './imageSpecification.service';

export type ImageEngineProvider =
  | 'gemini'
  | 'openai'
  | 'huggingface'
  | 'wikimedia_encyclopedia'
  | 'pollinations_ai'
  | 'none';

export type ImageEngineMode = 'auto' | 'ai_only' | 'real_photo';

export interface GenerateTopicImageInput {
  query: string;
  subject?: string;
  topic?: string;
  className?: string;
  questionPrompt?: string;
  contextSnippet?: string | null;
  options?: string[];
  correctAnswer?: string;
  suppressLabels?: boolean;
  /** Optional pre-built LLM specification (skips an extra LLM call when already planned). */
  specification?: EducationalImageSpecification;
  mode?: ImageEngineMode;
  width?: number;
  height?: number;
  forceRefresh?: boolean;
  maxAttempts?: number;
}

export interface GeneratedTopicImageResult {
  status: 'generated' | 'not_required' | 'disabled';
  imageUrl: string;
  provider: ImageEngineProvider;
  model: string;
  sourceTitle: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  cached: boolean;
  attempts?: number;
  specification?: EducationalImageSpecification;
  validation?: ImageRelevanceValidationResult;
}

const GENERIC_WORDS = new Set([
  'white', 'black', 'red', 'blue', 'yellow', 'green', 'pink', 'orange', 'purple', 'brown', 'dark', 'light',
  'big', 'small', 'large', 'tiny', 'tall', 'short', 'long', 'simple', 'picture', 'image', 'photo', 'diagram',
  'illustration', 'drawing', 'show', 'showing', 'shows', 'flower', 'plant', 'the', 'and', 'for', 'with', 'from',
  'that', 'this', 'what', 'which', 'of', 'in', 'on', 'a', 'an', 'process', 'cycle', 'concept', 'lesson', 'quiz',
]);

/**
 * Generates clean progressive title candidates for encyclopedia lookup.
 * Example: "White jasmine flower" -> ["White jasmine flower", "White jasmine", "Jasmine"]
 */
export function buildEncyclopediaCandidates(rawQuery: string): string[] {
  const cleaned = String(rawQuery || '')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const candidates: string[] = [cleaned];
  const words = cleaned.split(' ').filter(Boolean);

  const noTrailingGeneric = cleaned.replace(/\s+(?:flower|diagram|illustration|photo|image|picture|process|concept|chart|model)$/i, '').trim();
  if (noTrailingGeneric && noTrailingGeneric.toLowerCase() !== cleaned.toLowerCase()) {
    candidates.push(noTrailingGeneric);
  }

  const noLeadingAdj = noTrailingGeneric
    .replace(/^(?:white|black|red|blue|yellow|green|pink|orange|purple|brown|golden|bright|dark|light|wild|common|small|large|big|tiny)\s+/i, '')
    .trim();
  if (noLeadingAdj && noLeadingAdj.length >= 3) {
    candidates.push(noLeadingAdj);
  }

  const strongWords = words
    .filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  for (const w of strongWords.slice(0, 2)) {
    candidates.push(w[0].toUpperCase() + w.slice(1).toLowerCase());
  }

  const seen = new Set<string>();
  return candidates.filter((c) => {
    const k = c.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function isValidRasterBuffer(buf: Buffer, minBytes = 2500): boolean {
  if (!buf || buf.length < minBytes) return false;
  const det = detectMagicMime(buf);
  return Boolean(det && det.mime.startsWith('image/'));
}

export class UniversalImageEngineService {
  private static readonly USER_AGENT = 'VarchLearnEduApp/1.0 (https://varchlearn.local)';

  /**
   * Spec-Driven Educational Image Generation Pipeline:
   *  1. Respects ENV.aiImageGenerationEnabled (default: true).
   *  2. LLM builds a structured EducationalImageSpecification (deciding necessity, main subject,
   *     required objects, relationships, composition, labels, grade level, visual style & avoidItems).
   *  3. Skips generation entirely when spec.isImageNecessary === false.
   *  4. Passes spec.compiledPrompt (or spec.encyclopediaQueries) to the provider cascade:
   *     Tier 1: Keyed AI Raster (Gemini / OpenAI / Hugging Face)
   *     Tier 2: Wikimedia / Wikipedia Encyclopedia (validated against title + extract!)
   *     Tier 3: Pollinations AI Raster (prompt-conditioned directly from spec.compiledPrompt)
   *  5. Validates relevance via ImageSpecificationService.validateImageRelevance().
   *     If validation fails, refines the specification and regenerates cleanly!
   */
  public static async generateTopicImage(
    input: GenerateTopicImageInput,
    options?: {
      fetchImpl?: typeof fetch;
      timeoutMs?: number;
      llmGenerate?: (prompt: string) => Promise<{ data: unknown }>;
    }
  ): Promise<GeneratedTopicImageResult> {
    const cleanQuery = String(input.query || input.topic || '').trim();
    if (!cleanQuery) {
      throw new Error('query or topic is required to generate an image.');
    }

    if (!ENV.aiImageGenerationEnabled) {
      return {
        status: 'disabled',
        imageUrl: '',
        provider: 'none',
        model: 'disabled',
        sourceTitle: cleanQuery,
        mimeType: '',
        byteSize: 0,
        sha256: '',
        cached: false,
      };
    }

    const fetchFn = options?.fetchImpl || fetch;
    const timeoutMs = options?.timeoutMs || 18000;
    const mode: ImageEngineMode = input.mode || 'auto';
    const w = Math.max(256, Math.min(1024, input.width || 512));
    const h = Math.max(256, Math.min(1024, input.height || 512));
    const maxAttempts = Math.max(1, Math.min(3, input.maxAttempts ?? 2));

    // Step 1: Understand content & produce detailed EducationalImageSpecification BEFORE calling image engine
    let spec: EducationalImageSpecification =
      input.specification ||
      (await ImageSpecificationService.createSpecification(
        {
          query: cleanQuery,
          topic: input.topic,
          subject: input.subject,
          className: input.className,
          questionPrompt: input.questionPrompt,
          contextSnippet: input.contextSnippet,
          options: input.options,
          correctAnswer: input.correctAnswer,
          suppressLabels: input.suppressLabels,
        },
        options?.llmGenerate ? { llmGenerate: options.llmGenerate } : undefined
      ));

    // Step 2: Do NOT generate images when unnecessary for understanding the concept
    if (!spec.isImageNecessary) {
      return {
        status: 'not_required',
        imageUrl: '',
        provider: 'none',
        model: 'spec-gate',
        sourceTitle: spec.mainSubject,
        mimeType: '',
        byteSize: 0,
        sha256: '',
        cached: false,
        attempts: 0,
        specification: spec,
      };
    }

    // Content-addressed cache key incorporates mode + structured spec subject + dimensions + label suppression
    const cacheKey = MediaStorageService.computeKeyHash([
      'universal_img_v2',
      mode,
      spec.mainSubject.toLowerCase(),
      spec.visualStyle.toLowerCase(),
      spec.labels.join(',').toLowerCase(),
      input.subject || '',
      w,
      h,
    ]);

    if (!input.forceRefresh) {
      for (const ext of ['.jpg', '.png', '.webp'] as const) {
        const hit = MediaStorageService.findCachedByKey('visual', cacheKey, ext);
        if (hit) {
          return {
            status: 'generated',
            imageUrl: hit.publicUrl,
            provider: 'wikimedia_encyclopedia',
            model: 'disk-cache',
            sourceTitle: spec.mainSubject,
            mimeType: hit.mimeType,
            byteSize: hit.byteSize,
            sha256: hit.sha256,
            cached: true,
            attempts: 0,
            specification: spec,
            validation: {
              isValid: true,
              score: 100,
              reasons: [],
              validatedVia: 'binary_plus_metadata_spec',
            },
          };
        }
      }
    }

    let lastValidation: ImageRelevanceValidationResult | undefined;
    let attempts = 0;

    // Step 3–5: Generate from spec -> validate relevance -> refine spec & regenerate on mismatch
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      attempts = attempt;
      const attemptCacheKey =
        attempt === 1
          ? cacheKey
          : MediaStorageService.computeKeyHash([cacheKey, 'retry', attempt, spec.compiledPrompt.slice(0, 80)]);

      // Tier 1: Keyed AI Raster Provider (Gemini / OpenAI / Hugging Face) using spec.compiledPrompt
      const keyedProvider = resolveRasterImageProvider();
      if (keyedProvider && mode !== 'real_photo') {
        try {
          const res = await keyedProvider.generateImage(
            { prompt: spec.compiledPrompt, aspectRatio: '4:3' },
            timeoutMs
          );
          const validation = ImageSpecificationService.validateImageRelevance({
            buffer: res.buffer,
            spec,
            provider: res.provider,
            minBytes: 2000,
          });
          lastValidation = validation;
          if (validation.isValid) {
            const saved = MediaStorageService.saveBuffer('visual', res.buffer, attemptCacheKey);
            return {
              status: 'generated',
              imageUrl: saved.publicUrl,
              provider: res.provider,
              model: res.model,
              sourceTitle: spec.mainSubject,
              mimeType: saved.mimeType,
              byteSize: saved.byteSize,
              sha256: saved.sha256,
              cached: saved.cached,
              attempts,
              specification: spec,
              validation,
            };
          }
        } catch (err: any) {
          console.warn(`[UniversalImageEngine] Keyed provider (${keyedProvider.name}) failed:`, err?.message || err);
          if (mode === 'ai_only') throw err;
        }
      }

      // Tier 2: Wikimedia / Wikipedia Encyclopedia (uses spec.encyclopediaQueries; validates title + extract + color!)
      if (mode !== 'ai_only' && (spec.preferRealEncyclopedia || mode === 'real_photo')) {
        const wikiCandidate = await this.tryWikipediaImage(spec, cleanQuery, fetchFn, timeoutMs);
        if (wikiCandidate) {
          const validation = ImageSpecificationService.validateImageRelevance({
            buffer: wikiCandidate.buffer,
            spec,
            provider: 'wikimedia_encyclopedia',
            sourceTitle: wikiCandidate.sourceTitle,
            sourceDescription: wikiCandidate.sourceDescription,
          });
          lastValidation = validation;
          if (validation.isValid) {
            const saved = MediaStorageService.saveBuffer('visual', wikiCandidate.buffer, attemptCacheKey);
            return {
              status: 'generated',
              imageUrl: saved.publicUrl,
              provider: 'wikimedia_encyclopedia',
              model: 'wikipedia-rest-v1',
              sourceTitle: wikiCandidate.sourceTitle,
              mimeType: saved.mimeType,
              byteSize: saved.byteSize,
              sha256: saved.sha256,
              cached: saved.cached,
              attempts,
              specification: spec,
              validation,
            };
          }
          // Relevance failed (e.g. wrong color or unrelated article) — refine spec before retrying!
          if (mode === 'real_photo') {
            spec = ImageSpecificationService.refineSpecificationAfterFailure(spec, validation.reasons);
            continue;
          }
          spec = ImageSpecificationService.refineSpecificationAfterFailure(spec, validation.reasons);
        }
      }

      // Tier 3: Zero-key AI Raster Generation via Pollinations driven directly by spec.compiledPrompt
      if (mode !== 'real_photo') {
        const pollCandidate = await this.tryPollinationsAi(spec, w, h, fetchFn, timeoutMs);
        if (pollCandidate) {
          const validation = ImageSpecificationService.validateImageRelevance({
            buffer: pollCandidate.buffer,
            spec,
            provider: 'pollinations_ai',
            minBytes: 4000,
          });
          lastValidation = validation;
          if (validation.isValid) {
            const saved = MediaStorageService.saveBuffer('visual', pollCandidate.buffer, attemptCacheKey);
            return {
              status: 'generated',
              imageUrl: saved.publicUrl,
              provider: 'pollinations_ai',
              model: 'pollinations-flux',
              sourceTitle: spec.mainSubject,
              mimeType: saved.mimeType,
              byteSize: saved.byteSize,
              sha256: saved.sha256,
              cached: saved.cached,
              attempts,
              specification: spec,
              validation,
            };
          }
        }
      }

      // Refine spec for next retry attempt if we failed validation or got no usable image
      if (attempt < maxAttempts) {
        spec = ImageSpecificationService.refineSpecificationAfterFailure(
          spec,
          lastValidation?.reasons?.length ? lastValidation.reasons : ['No relevant image returned on previous attempt.']
        );
      }
    }

    const reasonText = lastValidation?.reasons?.length ? ` (${lastValidation.reasons.join('; ')})` : '';
    throw new Error(`Could not generate or validate a relevant image for "${spec.mainSubject}"${reasonText}.`);
  }

  /**
   * Generates a 2x2 grid of real, spec-validated, label-free images for picture-identification questions.
   * Preserves exact option ordering so A/B/C/D index scoring stays 100% accurate.
   */
  public static async generateChoiceImageGrid(
    options: string[],
    meta?: {
      subject?: string;
      className?: string;
      topic?: string;
      questionPrompt?: string;
      contextSnippet?: string | null;
      forceRefresh?: boolean;
    },
    deps?: {
      fetchImpl?: typeof fetch;
      timeoutMs?: number;
      llmGenerate?: (prompt: string) => Promise<{ data: unknown }>;
    }
  ): Promise<
    Array<{
      label: string;
      imageUrl: string;
      altText: string;
      provider: ImageEngineProvider;
      cached: boolean;
      specification?: EducationalImageSpecification;
      validation?: ImageRelevanceValidationResult;
    }>
  > {
    const cleanOpts = (options || []).slice(0, 4).map((o) => String(o || '').trim()).filter(Boolean);
    const results = await Promise.all(
      cleanOpts.map(async (opt, idx) => {
        const letter = String.fromCharCode(65 + idx);
        const query = /flower|jasmine|dahlia|hibiscus|chrysanthemum|rose|lotus|lily|tulip|daisy|marigold|sunflower/i.test(opt)
          ? opt
          : `${opt}${meta?.topic ? ` ${meta.topic}` : ''}`;

        const img = await this.generateTopicImage(
          {
            query,
            subject: meta?.subject,
            className: meta?.className,
            topic: meta?.topic,
            questionPrompt: meta?.questionPrompt,
            contextSnippet: meta?.contextSnippet,
            suppressLabels: true, // NEVER leak answer names inside A/B/C/D pictures!
            mode: 'auto',
            width: 512,
            height: 512,
            forceRefresh: meta?.forceRefresh,
          },
          deps
        );
        return {
          label: letter,
          imageUrl: img.imageUrl,
          altText: `Picture option ${letter}`, // Neutral alt text so DOM does not spoil the answer
          provider: img.provider,
          cached: img.cached,
          specification: img.specification,
          validation: img.validation,
        };
      })
    );
    return results;
  }

  private static async tryWikipediaImage(
    spec: EducationalImageSpecification,
    rawQuery: string,
    fetchFn: typeof fetch,
    timeoutMs: number
  ): Promise<{ buffer: Buffer; sourceTitle: string; sourceDescription: string } | null> {
    // Prefer LLM-curated exact article titles; fall back to clean candidate builder only when empty
    const queryList =
      spec.encyclopediaQueries.length > 0
        ? spec.encyclopediaQueries
        : buildEncyclopediaCandidates(spec.mainSubject || rawQuery);

    for (const candidate of queryList) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 10000));
      try {
        const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate)}`;
        const r = await fetchFn(summaryUrl, {
          headers: { 'User-Agent': this.USER_AGENT },
          signal: controller.signal,
        });
        if (!r.ok) continue;
        const data = (await r.json()) as any;
        if (data?.type === 'disambiguation') continue;
        const thumbUrl: string | undefined = data?.thumbnail?.source || data?.originalimage?.source;
        if (!thumbUrl || !/^https?:\/\//i.test(thumbUrl)) continue;

        const betterUrl = thumbUrl.replace(/\/\d+px-/, '/500px-');
        const imgRes = await fetchFn(betterUrl, {
          headers: { 'User-Agent': this.USER_AGENT },
          signal: controller.signal,
        });
        const finalRes = imgRes.ok
          ? imgRes
          : await fetchFn(thumbUrl, {
              headers: { 'User-Agent': this.USER_AGENT },
              signal: controller.signal,
            });
        if (!finalRes.ok) continue;
        const buf = Buffer.from(await finalRes.arrayBuffer());
        if (!isValidRasterBuffer(buf, 2500)) continue;

        return {
          buffer: buf,
          sourceTitle: String(data?.title || candidate),
          sourceDescription: String(data?.description || data?.extract || '').slice(0, 300),
        };
      } catch {
        continue;
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }

  private static async tryPollinationsAi(
    spec: EducationalImageSpecification,
    width: number,
    height: number,
    fetchFn: typeof fetch,
    timeoutMs: number
  ): Promise<{ buffer: Buffer } | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const promptText = spec.compiledPrompt;
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(promptText)}?width=${width}&height=${height}&nologo=true`;
      const res = await fetchFn(url, {
        headers: { 'User-Agent': this.USER_AGENT },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!isValidRasterBuffer(buf, 4000)) return null;
      return { buffer: buf };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
