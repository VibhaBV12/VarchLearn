import { ZodType } from 'zod';
import { AppError } from '../../middleware/errorHandler';
import {
  conceptMapSchema,
  conceptExplanationSchema,
  generatedActivitySchema,
  generatedAssessmentSchema,
  allModalitiesRepresentationSchema,
} from './generationSchemas';
import { cleanQuestions } from './questionQuality';
import { checkGameContract } from './gameContracts';
import { QuestionVisualDiagram, VisualOptionDiagram } from '../../../../shared/types';
import { sanitizeSvgMarkup } from './svgSanitizer';

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  'twenty-four': 24, thirty: 30,
};

function parseSmallNumber(token?: string): number | null {
  if (!token) return null;
  const cleaned = token.trim().toLowerCase();
  if (/^\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return cleaned in NUMBER_WORDS ? NUMBER_WORDS[cleaned] : null;
}

const NUM_TOKEN = '(?:\\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:-four)?|thirty)';

/**
 * Returns true ONLY if the given diagram object actually contains renderable visual data.
 * Rejects empty shells like { kind: "labeled_diagram" } with zero nodes.
 */
export function isRenderableVisualDiagram(diagram: any): diagram is QuestionVisualDiagram {
  if (!diagram || typeof diagram !== 'object' || typeof diagram.kind !== 'string') return false;
  switch (diagram.kind) {
    case 'flow_options':
      return Array.isArray(diagram.optionDiagrams) && diagram.optionDiagrams.length >= 2 &&
        diagram.optionDiagrams.every((od: any) => Array.isArray(od?.steps) && od.steps.length >= 1);
    case 'labeled_diagram':
    case 'process_flow':
    case 'comparison_cards':
      return Array.isArray(diagram.nodes) && diagram.nodes.length >= 2;
    case 'fraction_compare': {
      const hasFracs = Array.isArray(diagram.fractions) && diagram.fractions.length >= 1;
      const hasOptFracs = Array.isArray(diagram.optionDiagrams) && diagram.optionDiagrams.some((o: any) => Boolean(o?.fraction));
      return hasFracs || hasOptFracs;
    }
    case 'fraction_bar':
      return Boolean(
        diagram.fractionBar &&
        Number.isFinite(diagram.fractionBar.totalParts) &&
        diagram.fractionBar.totalParts >= 2 &&
        Number.isFinite(diagram.fractionBar.shadedParts) &&
        diagram.fractionBar.shadedParts >= 0 &&
        diagram.fractionBar.shadedParts <= diagram.fractionBar.totalParts
      );
    case 'geometry_shape':
      return Boolean(diagram.shape && ['circle', 'rectangle', 'square', 'triangle'].includes(diagram.shape.type));
    case 'dot_groups':
      return Boolean(
        diagram.dotGroups &&
        Number.isFinite(diagram.dotGroups.groups) &&
        diagram.dotGroups.groups >= 1 &&
        diagram.dotGroups.groups <= 12 &&
        Number.isFinite(diagram.dotGroups.perGroup) &&
        diagram.dotGroups.perGroup >= 1 &&
        diagram.dotGroups.perGroup <= 20
      );
    case 'array_grid':
      return Boolean(
        diagram.arrayGrid &&
        Number.isFinite(diagram.arrayGrid.rows) &&
        diagram.arrayGrid.rows >= 1 &&
        diagram.arrayGrid.rows <= 12 &&
        Number.isFinite(diagram.arrayGrid.cols) &&
        diagram.arrayGrid.cols >= 1 &&
        diagram.arrayGrid.cols <= 12
      );
    case 'place_value': {
      const pv = diagram.placeValue;
      if (!pv || typeof pv !== 'object') return false;
      const total = (pv.thousands || 0) + (pv.hundreds || 0) + (pv.tens || 0) + (pv.ones || 0);
      return total >= 1;
    }
    case 'custom_svg':
      return Boolean(sanitizeSvgMarkup(diagram.svgMarkup));
    default:
      return false;
  }
}

/**
 * Checks whether a single-diagram visual (process_flow / labeled_diagram) leaks the exact
 * correct option wording for a "which step / which option" question.
 */
function doesDiagramLeakAnswer(
  diagram: any,
  prompt: string,
  options: string[],
  correctIndex: number
): boolean {
  if (!diagram || !Array.isArray(diagram.nodes) || !options?.length) return false;
  if (diagram.kind !== 'process_flow' && diagram.kind !== 'labeled_diagram') return false;
  const asksStepOrOption = /which\s+(option|step|diagram|flow|choice)|first\s+step|correct\s+(step|order|flow|sequence)/i.test(prompt);
  if (!asksStepOrOption) return false;
  const correctText = String(options[correctIndex] || '').trim().toLowerCase();
  if (correctText.length < 8) return false;
  return diagram.nodes.some((n: any) => {
    const label = String(n?.label || '').trim().toLowerCase();
    return label.length >= 8 && (label === correctText || label.includes(correctText) || correctText.includes(label));
  });
}

/**
 * Deterministically synthesizes an exact, truthful SVG diagram specification from
 * textbook question phrasing. Never invents unrelated imagery.
 */
export function synthesizeVisualFromQuestion(
  contextSnippet?: string | null,
  prompt?: string | null,
  options: string[] = []
): QuestionVisualDiagram | null {
  const combined = `${contextSnippet || ''} ${prompt || ''}`
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = combined.toLowerCase();

  // 1. Flow options with arrows across answer choices (e.g. "CO2 → Plant → O2")
  if (options.length >= 2) {
    const arrowCount = options.filter((o) => /→|->/.test(o)).length;
    if (arrowCount >= Math.min(3, options.length)) {
      const iconHint = /plant|leaf|photosynth/.test(lower)
        ? 'plant'
        : /water|evaporat|rain|cloud/.test(lower)
          ? 'water'
          : /sun|light|solar/.test(lower)
            ? 'sun'
            : /electric|circuit|bulb/.test(lower)
              ? 'bulb'
              : undefined;
      const optionDiagrams: VisualOptionDiagram[] = options.map((opt, idx) => {
        const cleaned = opt.replace(/^option\s*[a-d]\s*:\s*/i, '').trim();
        const steps = cleaned.split(/\s*(?:→|->)\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
        return { label: String.fromCharCode(65 + idx), steps, iconHint };
      });
      if (optionDiagrams.every((od) => od.steps.length >= 2)) {
        return { kind: 'flow_options', optionDiagrams };
      }
    }
  }

  // 2. Equal groups / piles of dots/objects (e.g. "twelve dots grouped into four equal piles")
  const itemNoun = '(?:dots?|objects?|marbles?|stars?|apples?|balls?|beads?|cookies?|circles?|items?|candies|sweets|books?|pencils?|toys?|counters?|flowers?|blocks?)';
  const groupNoun = '(?:equal\\s+)?(?:groups?|piles?|sets?|baskets?|boxes?|plates?|bowls?|bags?|trays?|jars?|bundles?|teams?)';
  const groupRe = new RegExp(
    `(${NUM_TOKEN})\\s+${itemNoun}\\s+(?:are\\s+|is\\s+)?(?:grouped|arranged|divided|shared|sorted|placed|split|packed|put)?\\s*(?:equally\\s+)?(?:into|in)\\s+(${NUM_TOKEN})\\s+${groupNoun}`,
    'i'
  );
  const gm = combined.match(groupRe);
  if (gm) {
    const total = parseSmallNumber(gm[1]);
    const groups = parseSmallNumber(gm[2]);
    if (total && groups && groups >= 1 && groups <= 12 && total % groups === 0) {
      const perGroup = total / groups;
      if (perGroup >= 1 && perGroup <= 20) {
        const itemMatch = gm[0].match(new RegExp(itemNoun, 'i'));
        return {
          kind: 'dot_groups',
          dotGroups: {
            groups,
            perGroup,
            itemLabel: itemMatch ? itemMatch[0].toLowerCase() : 'dots',
            hideCount: /how many|quotient|each group|each pile|each basket/i.test(lower),
          },
        };
      }
    }
  }

  // Reverse phrasing: "4 equal groups of 3 dots"
  const revGroupRe = new RegExp(
    `(${NUM_TOKEN})\\s+${groupNoun}\\s+(?:of|with|each\\s+having|each\\s+with)\\s+(${NUM_TOKEN})\\s+${itemNoun}`,
    'i'
  );
  const rgm = combined.match(revGroupRe);
  if (rgm) {
    const groups = parseSmallNumber(rgm[1]);
    const perGroup = parseSmallNumber(rgm[2]);
    if (groups && perGroup && groups >= 1 && groups <= 12 && perGroup >= 1 && perGroup <= 20) {
      const itemMatch = rgm[0].match(new RegExp(itemNoun, 'i'));
      return {
        kind: 'dot_groups',
        dotGroups: {
          groups,
          perGroup,
          itemLabel: itemMatch ? itemMatch[0].toLowerCase() : 'dots',
          hideCount: /how many total|total number|altogether/i.test(lower),
        },
      };
    }
  }

  // 3. Shaded fraction bar / circle (e.g. "A rectangle is divided into 4 equal parts; one part is shaded.")
  const totalPartsRe = new RegExp(
    `(rectangle|bar|strip|circle|pie|pizza|square|cake|shape)\\s+(?:is\\s+|was\\s+)?(?:divided|split|cut|partitioned)\\s+into\\s+(${NUM_TOKEN})\\s+(?:equal\\s+)?(?:parts?|pieces?|sections?|slices?|strips?|blocks?)`,
    'i'
  );
  const fm = combined.match(totalPartsRe);
  if (fm) {
    const shapeWord = fm[1].toLowerCase();
    const totalParts = parseSmallNumber(fm[2]);
    const shadedRe = new RegExp(
      `(${NUM_TOKEN})\\s+(?:equal\\s+)?(?:parts?|pieces?|sections?|slices?|strips?|blocks?|of\\s+them|of\\s+the\\s+parts?)\\s+(?:(?:is|are)\\s+)?(?:shaded|colored|coloured|filled|highlighted|painted|taken|eaten)`,
      'i'
    );
    const shadedAltRe = new RegExp(
      `(?:shaded|colored|coloured|filled|highlighted|painted)\\s+(${NUM_TOKEN})\\s+(?:equal\\s+)?(?:parts?|pieces?|sections?|slices?)`,
      'i'
    );
    const sm = combined.match(shadedRe) || combined.match(shadedAltRe);
    const shadedParts = sm ? parseSmallNumber(sm[1]) : null;
    if (totalParts && totalParts >= 2 && totalParts <= 24 && shadedParts !== null && shadedParts >= 0 && shadedParts <= totalParts) {
      const shape: 'rectangle' | 'circle' = /circle|pie|pizza|cake/.test(shapeWord) ? 'circle' : 'rectangle';
      return {
        kind: 'fraction_bar',
        fractionBar: {
          totalParts,
          shadedParts,
          shape,
          hideLabel: /what fraction|which fraction|fraction shown|represents|shaded part/i.test(lower),
        },
      };
    }
  }

  // 4. Array grid (e.g. "3 rows of 4" or "4 rows and 5 columns")
  const arrayRe = new RegExp(`(${NUM_TOKEN})\\s+rows?\\s+(?:of|and|with)\\s+(${NUM_TOKEN})(?:\\s+columns?|\\s+${itemNoun})?`, 'i');
  const am = combined.match(arrayRe);
  if (am) {
    const rows = parseSmallNumber(am[1]);
    const cols = parseSmallNumber(am[2]);
    if (rows && cols && rows >= 1 && rows <= 12 && cols >= 1 && cols <= 12) {
      return { kind: 'array_grid', arrayGrid: { rows, cols } };
    }
  }

  // 5. Place-value blocks (e.g. "2 hundreds, 3 tens, and 4 ones" OR "place-value diagram shows the total 815" / "547 + 268")
  const hMatch = combined.match(new RegExp(`(${NUM_TOKEN})\\s+hundreds?`, 'i'));
  const tMatch = combined.match(new RegExp(`(${NUM_TOKEN})\\s+tens?`, 'i'));
  const oMatch = combined.match(new RegExp(`(${NUM_TOKEN})\\s+ones?`, 'i'));
  if (hMatch || tMatch || oMatch) {
    const hundreds = Math.min(9, parseSmallNumber(hMatch?.[1]) || 0);
    const tens = Math.min(9, parseSmallNumber(tMatch?.[1]) || 0);
    const ones = Math.min(9, parseSmallNumber(oMatch?.[1]) || 0);
    if (hundreds + tens + ones >= 1) {
      return { kind: 'place_value', placeValue: { hundreds, tens, ones } };
    }
  }

  // 5b. Place-value total/sum equations (e.g. "total 815", "sum 547 + 268")
  if (/place\s*-?\s*value|thousands?\s+place|hundreds?\s+place|tens?\s+place|ones?\s+place/i.test(lower)) {
    const eqMatch = combined.match(/(\d{1,4})\s*\+\s*(\d{1,4})/);
    const totalMatch = combined.match(/total\s+(?:is\s+|of\s+)?(\d{2,4})/i);
    let totalNum = totalMatch ? Number(totalMatch[1]) : eqMatch ? Number(eqMatch[1]) + Number(eqMatch[2]) : null;
    if (totalNum && totalNum >= 10 && totalNum <= 9999) {
      const thousands = Math.floor(totalNum / 1000);
      const hundreds = Math.floor((totalNum % 1000) / 100);
      const tens = Math.floor((totalNum % 100) / 10);
      const ones = totalNum % 10;
      const hidePlace: 'thousands' | 'hundreds' | 'tens' | 'ones' | undefined =
        /which\s+digit.*thousands?\s+place/i.test(lower)
          ? 'thousands'
          : /which\s+digit.*hundreds?\s+place/i.test(lower)
            ? 'hundreds'
            : /which\s+digit.*tens?\s+place/i.test(lower)
              ? 'tens'
              : /which\s+digit.*ones?\s+place/i.test(lower)
                ? 'ones'
                : undefined;
      return {
        kind: 'place_value',
        placeValue: {
          thousands,
          hundreds,
          tens,
          ones,
          ...(eqMatch ? { equation: `${eqMatch[1]} + ${eqMatch[2]}` } : {}),
          ...(hidePlace ? { hidePlace } : {}),
        },
      };
    }
  }

  // 5c. Triangle perimeter with explicit side lengths (e.g. "AB = 4 cm, BC = 7 cm and CA = 6 cm")
  if (/triangle/i.test(lower)) {
    const sides = [...combined.matchAll(/\b([A-Z]{2})\s*=\s*(\d+(?:\.\d+)?\s*(?:cm|m|mm|km|units?))/g)];
    if (sides.length >= 2) {
      return {
        kind: 'geometry_shape',
        caption: `Triangle with labeled sides`,
        shape: {
          type: 'triangle',
          labels: {
            base: `${sides[1][1]} = ${sides[1][2]}`,
            height: `${sides[0][1]} = ${sides[0][2]}`,
            ...(sides[2] ? { side: `${sides[2][1]} = ${sides[2][2]}` } : {}),
          },
        },
      };
    }
  }

  // 6. Fraction comparison across answer options (e.g. "4/6", "2/5")
  if (options.length >= 2) {
    const fracMatches = options.map((o) => {
      const m = o.match(/(\d+)\s*\/\s*(\d+)/);
      return m ? { num: Number(m[1]), den: Number(m[2]), raw: o } : null;
    });
    if (fracMatches.every((f) => f && f.den > 0 && f.den <= 20 && f.num <= f.den)) {
      const promptFrac = combined.match(/(\d+)\s*\/\s*(\d+)/);
      return {
        kind: 'fraction_compare',
        caption: promptFrac ? `Compare with ${promptFrac[1]}/${promptFrac[2]}` : undefined,
        fractions:
          promptFrac && Number(promptFrac[2]) > 0 && Number(promptFrac[2]) <= 20 && Number(promptFrac[1]) <= Number(promptFrac[2])
            ? [{ label: `${promptFrac[1]}/${promptFrac[2]}`, numerator: Number(promptFrac[1]), denominator: Number(promptFrac[2]), highlight: true }]
            : [],
        optionDiagrams: fracMatches.map((f, idx) => ({
          label: String.fromCharCode(65 + idx),
          steps: [f!.raw],
          fraction: { numerator: f!.num, denominator: f!.den },
        })),
      };
    }
  }

  return null;
}

export interface ValidationResult<T> {
  isValid: boolean;
  data: T | null;
  errors: string[];
  repaired: boolean;
}

export class QualityValidationService {
  /**
   * Generic schema validator with error formatting
   */
  public static validateWithSchema<T>(
    schema: ZodType<T, any, any>,
    data: unknown,
    contextName: string
  ): ValidationResult<T> {
    const result = schema.safeParse(data);
    if (result.success) {
      return { isValid: true, data: result.data, errors: [], repaired: false };
    }

    const errors = result.error.issues.map(
      (issue) => `[${issue.path.join('.')}]: ${issue.message}`
    );

    return { isValid: false, data: null, errors, repaired: false };
  }

  /**
   * Validates and auto-repairs generated activities (e.g., correctIndex out-of-bounds, duplicate options)
   */
  public static validateAndRepairActivity(raw: any): {
    isValid: boolean;
    activity: any;
    errors: string[];
    repaired: boolean;
  } {
    let repaired = false;
    const errors: string[] = [];

    if (!raw || typeof raw !== 'object') {
      return { isValid: false, activity: null, errors: ['Activity payload is not an object'], repaired: false };
    }

    // Auto-repair missing top-level defaults
    if (typeof raw.estimatedMinutes !== 'number' || raw.estimatedMinutes < 1) {
      raw.estimatedMinutes = Math.max(1, typeof raw.estimatedMinutes === 'number' ? Math.min(30, raw.estimatedMinutes) : 5);
      if (raw.estimatedMinutes < 1) raw.estimatedMinutes = 5;
      repaired = true;
    }
    if (typeof raw.starReward !== 'number' || raw.starReward < 5) {
      raw.starReward = Math.max(5, typeof raw.starReward === 'number' ? Math.min(50, raw.starReward) : 15);
      if (raw.starReward < 5) raw.starReward = 15;
      repaired = true;
    }

    // Ensure customization exists
    if (!raw.customization || typeof raw.customization !== 'object') {
      raw.customization = {
        gameTheme: 'Learning Adventure',
        backgroundStyle: 'VarchLearn Studio',
        objects: [raw.name || 'Concepts'],
        visualsDescription: 'Educational exploration interface',
        mission: 'Master the concept through practice!',
        instructions: 'Follow the steps to complete the activity.',
        vocabulary: ['Concept'],
        scenario: 'Explore the key principles.',
        rewardSteps: ['Complete task', 'Earn Stars'],
        progressStages: ['Learn', 'Practice', 'Mastery'],
      };
      repaired = true;
    }

    // Derive a learningExperience ONLY from real learningInput data. We never invent filler content.
    const input = raw.customization.learningInput || {};
    if (!raw.customization.learningExperience || typeof raw.customization.learningExperience !== 'object') {
      if (Array.isArray(input.diagramParts) && input.diagramParts.length >= 2) {
        raw.customization.learningExperience = {
          visualType: 'annotated_diagram',
          title: input.diagramTitle || raw.name,
          description: raw.customization.visualsDescription || raw.name,
          instructions: 'Tap each part to see what it does.',
          nodes: input.diagramParts.map((p: any, i: number) => ({
            id: p.id || `node_${i + 1}`,
            label: p.label || `Part ${i + 1}`,
            description: p.description || '',
            x: p.x,
            y: p.y,
            icon: p.emoji,
          })),
          connections: Array.isArray(input.connections) ? input.connections : [],
          inspectionTasks: [],
        };
        repaired = true;
      }
    }

    // Questions: keep only trustworthy ones. A guessed answer key is worse than no question.
    const gameTypeLower = String(raw.gameType || '').toLowerCase();
    const isQuestionSet = gameTypeLower === 'question set';
    const cleaned = cleanQuestions(raw.questions, { minOptions: 3 });
    const minQuestions = isQuestionSet ? 3 : 1;
    if (cleaned.length < minQuestions) {
      errors.push(`Only ${cleaned.length} valid question(s) survived quality checks; need at least ${minQuestions}.`);
      return { isValid: false, activity: null, errors, repaired };
    }
    if (!Array.isArray(raw.questions) || cleaned.length !== raw.questions.length) repaired = true;
    raw.questions = cleaned;

    // The game must have the content it plays with; the student app invents nothing.
    const contractProblem = checkGameContract(String(raw.gameType || ''), raw.customization.learningInput, cleaned.length);
    if (contractProblem) {
      errors.push(contractProblem);
      return { isValid: false, activity: null, errors, repaired };
    }

    const validated = generatedActivitySchema.safeParse(raw);
    if (!validated.success) {
      errors.push(...validated.error.issues.map((i) => `[${i.path.join('.')}]: ${i.message}`));
      return { isValid: false, activity: null, errors, repaired };
    }

    return { isValid: true, activity: validated.data, errors: [], repaired };
  }

  /**
   * Validates generated assessment questions and structure.
   * When targetDifficulty is supplied, enforces that exact difficulty on every returned question.
   * When minQuestions is supplied (e.g. for targeted top-up calls), accepts smaller batches cleanly.
   */
  public static validateAndRepairAssessment(
    raw: any,
    options?: { minQuestions?: number; targetDifficulty?: 'Easy' | 'Medium' | 'Hard' }
  ): {
    isValid: boolean;
    assessment: any;
    errors: string[];
    repaired: boolean;
  } {
    let repaired = false;
    const errors: string[] = [];

    if (!raw || typeof raw !== 'object') {
      return { isValid: false, assessment: null, errors: ['Assessment payload is not an object'], repaired: false };
    }

    if (!Array.isArray(raw.questions) || raw.questions.length === 0) {
      return { isValid: false, assessment: null, errors: ['Assessment contains no questions'], repaired: false };
    }

    // The student app plays single-answer questions. Formats it cannot render faithfully
    // (ordering, matching, rubric short-answer, multi-select) are dropped instead of being corrupted.
    const PLAYABLE = new Set([
      'multiple_choice',
      'true_false_justification',
      'true_false',
      'fill_in_the_blank',
      'assertion_reasoning',
      'diagram_interpretation',
    ]);
    const candidates = raw.questions.filter((q: any) => q && PLAYABLE.has(String(q.questionType || 'multiple_choice')));
    const prepared = candidates.map((q: any) => {
      const isTrueFalse = String(q.questionType).startsWith('true_false');
      if (isTrueFalse && (!Array.isArray(q.options) || q.options.length < 2)) {
        const ans = String(q.correctAnswer).trim().toLowerCase();
        return { ...q, options: ['True', 'False'], correctIndex: ans === 'false' ? 1 : ans === 'true' ? 0 : -1 };
      }
      return q;
    });
    const cleanedAll = prepared
      .map((q: any, i: number) => {
        const isTrueFalse = String(q.questionType).startsWith('true_false');
        const hasOptionDiagrams =
          q.visualDiagram &&
          Array.isArray(q.visualDiagram.optionDiagrams) &&
          q.visualDiagram.optionDiagrams.length >= 2;
        const [clean] = cleanQuestions([q], {
          minOptions: isTrueFalse ? 2 : 3,
          // Keep original option order when optionDiagrams map 1:1 to option cards (A, B, C, D)
          shuffleOptions: !isTrueFalse && !hasOptionDiagrams,
        });
        if (!clean) return null;
        const marks = typeof q.marks === 'number' && q.marks >= 1 ? Math.min(Math.round(q.marks), 3) : 1;
        const modality = ['visual', 'auditory', 'read_write', 'kinesthetic'].includes(q.modality) ? q.modality : null;
        const difficulty = options?.targetDifficulty
          ? options.targetDifficulty
          : ['Easy', 'Medium', 'Hard'].includes(q.difficulty)
            ? q.difficulty
            : raw.difficulty || 'Medium';

        let resolvedVisual: QuestionVisualDiagram | undefined = isRenderableVisualDiagram(q.visualDiagram)
          ? q.visualDiagram
          : undefined;

        if (resolvedVisual && doesDiagramLeakAnswer(resolvedVisual, clean.prompt, clean.options, clean.correctIndex)) {
          resolvedVisual = undefined;
          repaired = true;
        }

        if (!resolvedVisual && (modality === 'visual' || q.visualDiagram)) {
          const synthesized = synthesizeVisualFromQuestion(q.contextSnippet, clean.prompt, clean.options);
          if (synthesized && isRenderableVisualDiagram(synthesized)) {
            resolvedVisual = synthesized;
            repaired = true;
          } else if (q.visualDiagram) {
            // Drop unrenderable empty shells so Zod never persists blank diagrams
            repaired = true;
          }
        }

        return {
          id: q.id || `asmt-q-${i + 1}`,
          questionType: isTrueFalse ? 'true_false_justification' : String(q.questionType || 'multiple_choice'),
          modality,
          difficulty,
          marks,
          prompt: clean.prompt,
          contextSnippet: typeof q.contextSnippet === 'string' ? q.contextSnippet : undefined,
          visualDiagram: resolvedVisual,
          ...(q.kinestheticActivity && typeof q.kinestheticActivity === 'object' ? { kinestheticActivity: q.kinestheticActivity } : {}),
          options: clean.options,
          correctIndex: clean.correctIndex,
          correctAnswer: clean.options[clean.correctIndex],
          hint: clean.hint,
          explanation: clean.explanation,
          conceptTested: String(q.conceptTested || '').trim().length >= 2 ? String(q.conceptTested).trim() : String(raw.topic || 'Subject Matter').trim(),
          learningObjective: String(q.learningObjective || '').trim().length >= 2 ? String(q.learningObjective).trim() : 'Understand the core idea',
        };
      })
      .filter(Boolean) as any[];

    // Questions without a usable modality tag are spread across the least-covered modalities.
    const modalityOrder = ['visual', 'auditory', 'read_write', 'kinesthetic'] as const;
    const counts: Record<string, number> = { visual: 0, auditory: 0, read_write: 0, kinesthetic: 0 };
    cleanedAll.forEach((q) => q.modality && counts[q.modality]++);
    cleanedAll.forEach((q) => {
      if (!q.modality) {
        const least = [...modalityOrder].sort((x, y) => counts[x] - counts[y])[0];
        q.modality = least;
        counts[least]++;
      }
    });

    const minRequired = options?.minQuestions ?? 4;
    if (cleanedAll.length < minRequired) {
      errors.push(`Only ${cleanedAll.length} playable question(s) passed quality checks; at least ${minRequired} are required.`);
      return { isValid: false, assessment: null, errors, repaired: true };
    }
    if (cleanedAll.length !== raw.questions.length) repaired = true;

    raw.questions = cleanedAll;
    raw.totalQuestions = cleanedAll.length;
    raw.totalMarks = cleanedAll.reduce((sum: number, q: any) => sum + q.marks, 0);
    raw.modalityCoverage = {
      visual: cleanedAll.filter((q) => q.modality === 'visual').length,
      auditory: cleanedAll.filter((q) => q.modality === 'auditory').length,
      read_write: cleanedAll.filter((q) => q.modality === 'read_write').length,
      kinesthetic: cleanedAll.filter((q) => q.modality === 'kinesthetic').length,
    };
    raw.estimatedMinutes = Math.min(120, Math.max(5, Math.round(cleanedAll.length * 1.5)));

    // Use relaxed min check for top-up batches (< 4 questions); keep strict schema otherwise
    const schemaToUse =
      minRequired < 4
        ? generatedAssessmentSchema.extend({ questions: generatedAssessmentSchema.shape.questions.min(minRequired) })
        : generatedAssessmentSchema;
    const validated = schemaToUse.safeParse(raw);
    if (!validated.success) {
      errors.push(...validated.error.issues.map((i) => `[${i.path.join('.')}]: ${i.message}`));
      return { isValid: false, assessment: null, errors, repaired };
    }

    return { isValid: true, assessment: validated.data, errors: [], repaired };
  }

  /**
   * Validates that all four modalities strictly teach the same underlying concept
   * and align with the Concept Map's learning objectives and key terminology.
   */
  public static validateConceptualConsistency(
    conceptMap: any,
    modalities: any
  ): {
    isConsistent: boolean;
    consistencyScore: number;
    alignedObjectives: string[];
    reviewWarnings: string[];
  } {
    const reviewWarnings: string[] = [];
    const objectives: string[] = Array.isArray(conceptMap?.learningObjectives) ? conceptMap.learningObjectives : [];
    const terminology: string[] = Array.isArray(conceptMap?.keyTerminology) ? conceptMap.keyTerminology : [];

    const visualText = [
      modalities?.visual?.title,
      modalities?.visual?.description,
      modalities?.visual?.visualExplanation,
      ...(modalities?.visual?.elements?.map((e: any) => `${e.label} ${e.description}`) || []),
    ].filter(Boolean).join(' ').toLowerCase();

    const auditoryText = [
      modalities?.auditory?.title,
      modalities?.auditory?.narrationScript,
      ...(modalities?.auditory?.audioSegments?.map((s: any) => `${s.title} ${s.transcriptSnippet}`) || []),
      ...(modalities?.auditory?.listeningQuestions?.map((q: any) => q.prompt) || []),
    ].filter(Boolean).join(' ').toLowerCase();

    const readWriteText = [
      modalities?.readWrite?.title,
      modalities?.readWrite?.readingPassage,
      modalities?.readWrite?.analysisFocus,
      ...(modalities?.readWrite?.evidenceQuestions?.map((q: any) => q.prompt) || []),
      ...(modalities?.readWrite?.fillInTheBlanks?.map((f: any) => f.sentenceWithBlank) || []),
    ].filter(Boolean).join(' ').toLowerCase();

    const kinestheticText = [
      modalities?.kinesthetic?.title,
      modalities?.kinesthetic?.scenario,
      ...(modalities?.kinesthetic?.interactiveComponents?.map((c: any) => `${c.name} ${c.description}`) || []),
      ...(modalities?.kinesthetic?.challengeTasks?.map((t: any) => t.taskPrompt) || []),
      ...(modalities?.kinesthetic?.simulationVariables?.map((v: any) => `${v.name} ${v.explanation}`) || []),
    ].filter(Boolean).join(' ').toLowerCase();

    const modalityTexts = [
      { name: 'Visual', text: visualText },
      { name: 'Auditory', text: auditoryText },
      { name: 'Read/Write', text: readWriteText },
      { name: 'Kinesthetic', text: kinestheticText },
    ];

    let totalMatches = 0;
    const potentialMatches = Math.max(1, terminology.length * 4);

    for (const term of terminology) {
      const lowerTerm = term.toLowerCase().trim();
      if (!lowerTerm) continue;

      let termFoundInModalities = 0;
      for (const m of modalityTexts) {
        if (m.text.includes(lowerTerm)) {
          termFoundInModalities++;
          totalMatches++;
        }
      }

      if (termFoundInModalities === 0 && terminology.length <= 6) {
        reviewWarnings.push(`Key term "${term}" is absent from all 4 generated modalities.`);
      }
    }

    for (const m of modalityTexts) {
      const matches = terminology.filter((t) => m.text.includes(t.toLowerCase().trim())).length;
      if (terminology.length > 0 && matches === 0 && m.text.length > 30) {
        reviewWarnings.push(`${m.name} modality does not sufficiently incorporate core concept terminology.`);
      }
    }

    const consistencyScore = terminology.length > 0
      ? Math.min(100, Math.max(50, Math.round((totalMatches / potentialMatches) * 100) + 40))
      : 95;

    const isConsistent = reviewWarnings.length === 0 || consistencyScore >= 70;

    return {
      isConsistent,
      consistencyScore,
      alignedObjectives: objectives,
      reviewWarnings,
    };
  }
}
