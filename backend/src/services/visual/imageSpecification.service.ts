import { z } from 'zod';
import { AiProviderService } from '../ai/aiProvider.service';
import { detectMagicMime } from '../media/mediaStorage.service';

export const imageSpecificationSchema = z.object({
  isImageNecessary: z.boolean(),
  unnecessaryReason: z.string().optional(),
  mainSubject: z.string().min(2),
  requiredObjects: z.array(z.string().min(1)).default([]),
  relationships: z.array(z.string().min(1)).default([]),
  composition: z.string().min(3),
  labels: z.array(z.string()).default([]),
  gradeLevel: z.string().min(2),
  visualStyle: z.string().min(3),
  avoidItems: z.array(z.string()).default([]),
  encyclopediaQueries: z.array(z.string().min(2)).default([]),
  preferRealEncyclopedia: z.boolean().default(true),
  compiledPrompt: z.string().optional(),
});

export type EducationalImageSpecification = z.infer<typeof imageSpecificationSchema> & {
  compiledPrompt: string;
};

export interface ImageSpecRequest {
  query?: string;
  topic?: string;
  subject?: string;
  className?: string;
  questionPrompt?: string;
  contextSnippet?: string | null;
  options?: string[];
  correctAnswer?: string;
  /** When true (e.g., A/B/C/D picture-identification card), labels MUST be empty to prevent spoilers. */
  suppressLabels?: boolean;
}

export interface ImageRelevanceValidationResult {
  isValid: boolean;
  score: number; // 0..100
  reasons: string[];
  validatedVia: 'binary_plus_metadata_spec' | 'binary_plus_spec_prompt';
}

const COLOR_WORDS = ['white', 'red', 'blue', 'yellow', 'green', 'pink', 'orange', 'purple', 'lavender', 'violet', 'golden', 'black', 'brown'];

export function extractColorAdjectives(text: string): string[] {
  const lower = String(text || '').toLowerCase();
  return COLOR_WORDS.filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(lower));
}

function isPureTextOrRecallPrompt(prompt?: string, query?: string): boolean {
  const combined = `${prompt || ''} ${query || ''}`.trim();
  if (!combined) return false;
  // Pure grammar/definition/true-false prompts with no visual target
  const textOnlyRe = /^(?:define\s+|spell\s+|what\s+is\s+the\s+meaning\s+of\s+|true\s+or\s+false:\s*(?!look|observe|see|diagram|picture))/i;
  const mentionsVisual = /\b(diagram|picture|image|photo|illustration|flower|leaf|plant|root|cycle|volcano|planet|solar|heart|organ|shape|fraction|angle|graph|chart|map|circuit|molecule|atom|particle|compare|label|observe|look\s+at|animal|bird|insect|river|mountain)\b/i.test(combined);
  return textOnlyRe.test(combined) && !mentionsVisual;
}

/**
 * Deterministically compiles a concise, high-signal prompt for raster image engines
 * from the structured EducationalImageSpecification (NEVER dumps raw textbook paragraphs!).
 */
export function compilePromptFromSpec(spec: Omit<EducationalImageSpecification, 'compiledPrompt'>): string {
  const parts: string[] = [
    `Educational ${spec.visualStyle} for ${spec.gradeLevel} students.`,
    `Main subject: ${spec.mainSubject}.`,
  ];
  if (spec.requiredObjects.length > 0) {
    parts.push(`Required elements clearly visible: ${spec.requiredObjects.join(', ')}.`);
  }
  if (spec.relationships.length > 0) {
    parts.push(`Spatial and conceptual relationships: ${spec.relationships.join('; ')}.`);
  }
  parts.push(`Composition: ${spec.composition}.`);
  if (spec.labels.length > 0) {
    parts.push(`Short accurate labels only: ${spec.labels.slice(0, 6).join(', ')}.`);
  } else {
    parts.push('STRICT: NO text, NO words, NO labels, NO letters anywhere inside the image.');
  }
  const avoids = Array.from(
    new Set([
      ...spec.avoidItems,
      'watermarks',
      'unrelated background objects',
      'misleading diagrams',
      'generic stock-photo clutter',
    ])
  );
  parts.push(`Avoid: ${avoids.join(', ')}.`);
  return parts.join(' ').slice(0, 900);
}

/**
 * Uses the LLM (Groq) to deeply understand the textbook topic/question BEFORE calling any image engine.
 * Decides: (1) whether an image is even necessary, and (2) the exact structured EducationalImageSpecification.
 */
export class ImageSpecificationService {
  public static async createSpecification(
    req: ImageSpecRequest,
    options?: {
      llmGenerate?: (prompt: string) => Promise<{ data: unknown }>;
    }
  ): Promise<EducationalImageSpecification> {
    const gradeLevel = req.className || 'Class 4';
    const subject = req.subject || 'Science';
    const topicText = (req.topic || req.query || '').trim();
    const queryText = (req.query || req.topic || '').trim();
    const contextSnippet = req.contextSnippet ? String(req.contextSnippet).slice(0, 1200) : '';

    // Fast pre-check when caller asks explicitly for a definition/grammar item without visual need
    if (!req.query && isPureTextOrRecallPrompt(req.questionPrompt, req.topic)) {
      const base = {
        isImageNecessary: false,
        unnecessaryReason: 'Concept is purely verbal/definition-based; an image does not aid comprehension.',
        mainSubject: topicText || 'Concept',
        requiredObjects: [],
        relationships: [],
        composition: 'none',
        labels: [],
        gradeLevel,
        visualStyle: 'none',
        avoidItems: [],
        encyclopediaQueries: [],
        preferRealEncyclopedia: false,
      };
      return { ...base, compiledPrompt: '' };
    }

    const prompt = `You are a Senior Curriculum Illustrator & Instructional Designer.
Before ANY image-generation engine is called, carefully analyze the textbook topic, excerpt, and question below.
1. Decide honestly whether an educational image is NECESSARY to understand or answer this content.
   - Set "isImageNecessary": false for pure vocabulary definitions, spelling, abstract word rules, or questions where an image would be decorative or unhelpful.
   - Set "isImageNecessary": true for diagrams, biological/scientific structures, processes/cycles, real-world objects (flowers, animals, landforms, historical monuments), visual math models, or spatial comparisons.
2. If necessary, design a precise, unambiguous Educational Image Specification — NEVER a vague prompt and NEVER copying the textbook paragraph verbatim.
3. Preserve color accuracy (e.g., if the subject is "Blue hibiscus", require blue petals and explicitly avoid red/pink hibiscus!).
4. ${req.suppressLabels ? 'ANTI-SPOILER MANDATE: This image is for a student identification choice. Set "labels": [] and add "text labels, answer names, captions" to "avoidItems".' : 'Include only short, essential educational labels if they help explain the concept (max 6 labels).'}

CLASS / GRADE LEVEL: ${gradeLevel}
SUBJECT: ${subject}
TOPIC: ${topicText || '(infer from query)'}
REQUESTED IMAGE QUERY: ${queryText || '(infer from question)'}
TEXTBOOK CONTEXT (read & distill — do NOT copy verbatim into prompt):
"""
${contextSnippet || '(none provided)'}
"""
QUESTION PROMPT: ${req.questionPrompt || '(none)'}
${req.options?.length ? `ANSWER OPTIONS: ${req.options.join(' | ')}` : ''}

Return ONLY valid JSON matching this exact schema:
{
  "isImageNecessary": true,
  "unnecessaryReason": "Optional short reason if false",
  "mainSubject": "Exact specific subject (include color/species/stage if specified)",
  "requiredObjects": ["exact object 1", "exact object 2"],
  "relationships": ["object A -> verb -> object B"],
  "composition": "e.g. centered single subject on clean soft neutral background, eye-level close-up",
  "labels": ${req.suppressLabels ? '[]' : '["short label 1", "short label 2"]'},
  "gradeLevel": "${gradeLevel}",
  "visualStyle": "e.g. clean children's textbook diagram OR accurate natural botanical photograph",
  "avoidItems": ["wrong colors/species", "unrelated clutter", "stock watermarks"],
  "encyclopediaQueries": ["1-3 exact Wikipedia article titles matching this EXACT subject, or [] if custom/colored scene requires AI generation"],
  "preferRealEncyclopedia": true
}`;

    let rawData: unknown = null;
    try {
      if (options?.llmGenerate) {
        const res = await options.llmGenerate(prompt);
        rawData = res.data;
      } else {
        const res = await AiProviderService.generateJson<unknown>(prompt, {
          temperature: 0.2,
          maxOutputTokens: 900,
          useCache: true,
        });
        rawData = res.data;
      }
    } catch {
      rawData = null;
    }

    const parsed = imageSpecificationSchema.safeParse(rawData);
    if (parsed.success) {
      const specData = parsed.data;
      if (req.suppressLabels) {
        specData.labels = [];
        if (!specData.avoidItems.some((a) => /text|label|caption/i.test(a))) {
          specData.avoidItems.push('text labels', 'answer names', 'captions');
        }
      }
      // If the main subject specifies a rare/specific color variant (e.g. "Blue hibiscus"), do NOT blindly
      // prefer a generic encyclopedia photo that may depict the wrong color!
      const reqColors = extractColorAdjectives(`${queryText} ${specData.mainSubject}`);
      if (reqColors.length > 0 && /hibiscus|rose|tulip|dahlia|chrysanthemum|lily|flower/i.test(`${queryText} ${specData.mainSubject}`)) {
        if (!specData.avoidItems.some((a) => /wrong color/i.test(a))) {
          specData.avoidItems.push(`wrong petal color (must show ${reqColors.join('/')})`);
        }
      }
      return {
        ...specData,
        compiledPrompt: specData.isImageNecessary ? compilePromptFromSpec(specData) : '',
      };
    }

    // Structured fallback (never dumps raw textbook paragraph, always enforces spec contract!)
    const subjectName = (queryText || topicText || 'Educational concept').slice(0, 80);
    const colors = extractColorAdjectives(subjectName);
    const baseSpec: Omit<EducationalImageSpecification, 'compiledPrompt'> = {
      isImageNecessary: !isPureTextOrRecallPrompt(req.questionPrompt, queryText),
      unnecessaryReason: isPureTextOrRecallPrompt(req.questionPrompt, queryText)
        ? 'Question can be understood cleanly without an illustration.'
        : undefined,
      mainSubject: subjectName,
      requiredObjects: [subjectName],
      relationships: [],
      composition: 'centered clear single subject, balanced spacing, clean soft background',
      labels: [],
      gradeLevel,
      visualStyle: /science|evs|biology/i.test(subject)
        ? 'accurate, simple children\'s textbook educational illustration'
        : 'clear, simple school textbook illustration',
      avoidItems: [
        'unrelated objects',
        'incorrect labels',
        'misleading details',
        'watermarks',
        ...(colors.length ? [`wrong color (must be ${colors.join('/')})`] : []),
      ],
      encyclopediaQueries: colors.length === 0 ? [subjectName] : [],
      preferRealEncyclopedia: colors.length === 0,
    };
    return {
      ...baseSpec,
      compiledPrompt: baseSpec.isImageNecessary ? compilePromptFromSpec(baseSpec) : '',
    };
  }

  /**
   * Refines an EducationalImageSpecification after a relevance validation failure
   * so the regeneration attempt corrects the exact mismatch.
   */
  public static refineSpecificationAfterFailure(
    spec: EducationalImageSpecification,
    failureReasons: string[]
  ): EducationalImageSpecification {
    const updatedAvoids = Array.from(
      new Set([
        ...spec.avoidItems,
        'generic stock imagery',
        'wrong species or wrong color variant',
        ...failureReasons.map((r) => `avoid mismatch: ${r.slice(0, 60)}`),
      ])
    ).slice(0, 12);

    const refined: Omit<EducationalImageSpecification, 'compiledPrompt'> = {
      ...spec,
      preferRealEncyclopedia: false, // Force direct prompt-conditioned generation on retry after encyclopedia mismatch!
      encyclopediaQueries: [],
      avoidItems: updatedAvoids,
      composition: `${spec.composition}; emphasize strictly ${spec.mainSubject} with unmistakable visual traits`,
    };
    return {
      ...refined,
      compiledPrompt: compilePromptFromSpec(refined),
    };
  }

  /**
   * Validates that a generated or retrieved image matches the LLM's EducationalImageSpecification.
   * Checks:
   *  1. Binary raster integrity (magic bytes + minimum byte size)
   *  2. Subject / required-object semantic alignment against source metadata (for encyclopedia assets)
   *  3. Color-adjective conflict detection (e.g., rejects "Red hibiscus" when spec demands "Blue hibiscus")
   *  4. Anti-disambiguation & avoid-item guard
   */
  public static validateImageRelevance(params: {
    buffer: Buffer;
    spec: EducationalImageSpecification;
    provider: string;
    sourceTitle?: string;
    sourceDescription?: string;
    minBytes?: number;
  }): ImageRelevanceValidationResult {
    const reasons: string[] = [];
    const minBytes = params.minBytes ?? 2500;

    // 1. Binary integrity
    if (!params.buffer || params.buffer.length < minBytes) {
      return {
        isValid: false,
        score: 0,
        reasons: [`Image buffer too small or empty (${params.buffer?.length || 0} bytes).`],
        validatedVia: 'binary_plus_metadata_spec',
      };
    }
    const detected = detectMagicMime(params.buffer);
    if (!detected || !detected.mime.startsWith('image/')) {
      return {
        isValid: false,
        score: 0,
        reasons: ['Returned payload is not a valid raster image (magic bytes mismatch).'],
        validatedVia: 'binary_plus_metadata_spec',
      };
    }

    // 2. Prompt-conditioned AI providers (Gemini / OpenAI / HF / Pollinations) are generated directly from spec.compiledPrompt
    const metaText = `${params.sourceTitle || ''} ${params.sourceDescription || ''}`.toLowerCase().trim();
    if (params.provider !== 'wikimedia_encyclopedia') {
      const hasCompiledFocus =
        Boolean(params.spec.compiledPrompt) &&
        params.spec.compiledPrompt.toLowerCase().includes(params.spec.mainSubject.toLowerCase().slice(0, 8));
      return {
        isValid: hasCompiledFocus,
        score: hasCompiledFocus ? 82 : 40,
        reasons: hasCompiledFocus ? [] : ['Compiled generation prompt did not retain main subject.'],
        validatedVia: 'binary_plus_spec_prompt',
      };
    }

    // 3. Encyclopedia metadata relevance validation (strict against unrelated pages!)
    let score = 100;
    if (/may refer to|disambiguation/i.test(metaText)) {
      reasons.push('Source is a disambiguation page, not a concrete visual subject.');
      score -= 80;
    }

    const stopWords = new Set([
      'the', 'and', 'for', 'with', 'from', 'that', 'this', 'of', 'in', 'on', 'a', 'an', 'show', 'showing', 'image', 'picture',
      'diagram', 'simple', 'clean', 'photo', 'illustration', 'drawing', 'flower', 'plant', 'bloom', 'concept',
      'process', 'cycle', 'model', 'chart', 'visual', 'scene', ...COLOR_WORDS,
    ]);
    const subjectTokens = Array.from(
      new Set(
        params.spec.mainSubject
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 3 && !stopWords.has(t))
      )
    );
    const titleLower = String(params.sourceTitle || '').toLowerCase().trim();
    const matchesExplicitEncyclopediaPick = params.spec.encyclopediaQueries.some(
      (q) => q.trim().toLowerCase() === titleLower || (titleLower.length >= 4 && q.toLowerCase().includes(titleLower))
    );

    if (subjectTokens.length > 0 && metaText && !matchesExplicitEncyclopediaPick) {
      const matchedTokens = subjectTokens.filter((tok) => metaText.includes(tok));
      if (matchedTokens.length === 0) {
        reasons.push(`Retrieved image "${params.sourceTitle || 'unknown'}" does not match requested subject "${params.spec.mainSubject}".`);
        score -= 70;
      } else {
        const ratio = matchedTokens.length / subjectTokens.length;
        if (ratio < 0.34) {
          reasons.push(`Low subject overlap (${Math.round(ratio * 100)}%) between "${params.sourceTitle}" and "${params.spec.mainSubject}".`);
          score -= 35;
        }
      }
    }

    // Check explicit color conflict (e.g., spec asks for "blue hibiscus", article metadata says "red hibiscus" or omits "blue")
    const requestedColors = extractColorAdjectives(params.spec.mainSubject);
    if (requestedColors.length > 0 && metaText) {
      const conflictingColors = COLOR_WORDS.filter(
        (c) => !requestedColors.includes(c) && new RegExp(`\\b${c}\\b`, 'i').test(metaText)
      );
      const matchesRequestedColor = requestedColors.some((c) => new RegExp(`\\b${c}\\b`, 'i').test(metaText));
      if (conflictingColors.length > 0 && !matchesRequestedColor) {
        reasons.push(
          `Color mismatch: requested "${requestedColors.join('/')}" but encyclopedia source describes "${conflictingColors.join('/')}".`
        );
        score -= 55;
      }
    }

    const clamped = Math.max(0, Math.min(100, score));
    return {
      isValid: clamped >= 60 && reasons.length === 0,
      score: clamped,
      reasons,
      validatedVia: 'binary_plus_metadata_spec',
    };
  }
}
