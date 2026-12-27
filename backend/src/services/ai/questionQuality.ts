import { seededRng, shuffled, hashSeed } from '../../../../shared/utils/visualEngine';

/**
 * Quality gate for AI-generated multiple-choice questions.
 *
 * Philosophy: never "repair" a question into something that might be wrong.
 * A question that cannot be trusted (ambiguous answer key, placeholder text, duplicate options)
 * is dropped, so a student never sees a broken item or gets graded against a guessed answer.
 */

export interface RawQuestion {
  type?: string;
  prompt?: unknown;
  options?: unknown;
  correctIndex?: unknown;
  correctAnswer?: unknown;
  hint?: unknown;
  explanation?: unknown;
  [key: string]: unknown;
}

export interface CleanQuestion {
  type: 'academic' | 'general';
  prompt: string;
  options: string[];
  correctIndex: number;
  hint?: string;
  explanation: string;
}

const PLACEHOLDER_OPTION =
  /^(option\s*[a-d1-4]|answer\s*[a-d1-4]?|additional option|alternative option|correct answer|wrong answer|incorrect answer|choice\s*[a-d1-4]|distractor.*|\.{2,}|n\/?a|tbd)$/i;
const PLACEHOLDER_PROMPT =
  /^(question\s*\d*|rigorous question prompt|question text\.*|assessment item \d+|what is the primary focus of.*)$/i;
const CATCH_ALL_OPTION =
  /^(all|none|both|neither)\s+of\s+(the\s+)?(above|these|them)\.?$|^(a|b|c|d)\s+(and|&)\s+(a|b|c|d)$|^(all|none) of the above/i;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export interface CleanOptions {
  /** minimum options a question must end up with (true/false style questions can use 2) */
  minOptions?: number;
  maxOptions?: number;
  /** shuffle options (deterministically per prompt) to counter the LLM bias towards option A */
  shuffleOptions?: boolean;
}

export function cleanQuestion(raw: RawQuestion, opts: CleanOptions = {}): CleanQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const minOptions = opts.minOptions ?? 3;
  const maxOptions = opts.maxOptions ?? 4;

  const prompt = typeof raw.prompt === 'string' ? raw.prompt.replace(/\s+/g, ' ').trim() : '';
  if (prompt.length < 8 || prompt.length > 320 || PLACEHOLDER_PROMPT.test(prompt)) return null;

  if (!Array.isArray(raw.options)) return null;
  const originalOptions = raw.options.map((o) => (typeof o === 'string' || typeof o === 'number' ? String(o).replace(/\s+/g, ' ').trim() : ''));

  // Work out which ORIGINAL option is correct before touching the list.
  let correctOriginal = -1;
  if (typeof raw.correctIndex === 'number' && Number.isInteger(raw.correctIndex)) {
    correctOriginal = raw.correctIndex;
  }
  if (correctOriginal < 0 || correctOriginal >= originalOptions.length) {
    // Accept an answer key given as text when it exactly matches one option; never guess otherwise.
    const answerText = typeof raw.correctAnswer === 'string' ? norm(raw.correctAnswer) : '';
    correctOriginal = answerText ? originalOptions.findIndex((o) => norm(o) === answerText) : -1;
  }
  if (correctOriginal < 0 || correctOriginal >= originalOptions.length) return null;
  const correctText = originalOptions[correctOriginal];
  if (!correctText || PLACEHOLDER_OPTION.test(correctText) || CATCH_ALL_OPTION.test(correctText)) return null;

  // Drop junk distractors and duplicates, keeping the correct one.
  const kept: string[] = [];
  const seen = new Set<string>();
  originalOptions.forEach((opt, i) => {
    if (!opt || opt.length > 140) return;
    if (i !== correctOriginal && (PLACEHOLDER_OPTION.test(opt) || CATCH_ALL_OPTION.test(opt))) return;
    const key = norm(opt);
    if (!key || seen.has(key)) return;
    seen.add(key);
    kept.push(opt);
  });
  if (kept.length < minOptions) return null;

  let options = kept.slice(0, maxOptions);
  if (!options.includes(correctText)) options = [...options.slice(0, maxOptions - 1), correctText];

  if (opts.shuffleOptions !== false) {
    options = shuffled(options, seededRng(hashSeed(prompt)));
  }
  const correctIndex = options.indexOf(correctText);
  if (correctIndex < 0) return null;

  const hint = typeof raw.hint === 'string' && raw.hint.trim().length >= 3 ? raw.hint.trim() : undefined;
  const explanationRaw = typeof raw.explanation === 'string' ? raw.explanation.trim() : '';
  const explanation = explanationRaw.length >= 8 ? explanationRaw : `The correct answer is "${correctText}".`;

  return {
    type: raw.type === 'general' ? 'general' : 'academic',
    prompt,
    options,
    correctIndex,
    hint,
    explanation,
  };
}

/** Cleans a list, removing invalid items and near-duplicate prompts. */
export function cleanQuestions(raws: unknown, opts: CleanOptions = {}): CleanQuestion[] {
  if (!Array.isArray(raws)) return [];
  const out: CleanQuestion[] = [];
  const seenPrompts = new Set<string>();
  for (const raw of raws) {
    const q = cleanQuestion(raw as RawQuestion, opts);
    if (!q) continue;
    const key = norm(q.prompt);
    if (seenPrompts.has(key)) continue;
    seenPrompts.add(key);
    out.push(q);
  }
  return out;
}
