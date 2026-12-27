import { ActivityItem } from '../../../../../shared/types';

/**
 * Content contracts for the non-visual games. Each reader returns the typed content an activity carries, or null
 * when the activity does not have what its game needs. Games never invent lesson content: a null result shows
 * a "this activity is missing its content" card instead.
 */

const li = (a: ActivityItem): any => a.customization?.learningInput || {};
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

export function readTranscript(a: ActivityItem): string | null {
  return str(li(a).audioTranscript) || str((a.customization?.learningExperience as any)?.narrationScript) || null;
}

export interface SoundSequenceData {
  transcript: string;
  cues: string[];
  target: string[];
}
export function readSoundSequence(a: ActivityItem): SoundSequenceData | null {
  const d = li(a).soundSequence;
  if (!d) return null;
  const cues = strs(d.cues);
  const target = strs(d.target).filter((t) => cues.includes(t));
  const transcript = str(d.transcript);
  return cues.length >= 2 && target.length >= 2 && transcript ? { transcript, cues, target } : null;
}

export interface SentenceData {
  passage?: string;
  target: string[];
  bank: string[];
}
export function readSentence(a: ActivityItem): SentenceData | null {
  const target = strs(li(a).sentenceBuilderTarget);
  const bank = strs(li(a).sentenceBuilderScrambled);
  if (target.length < 3) return null;
  const sameWords = [...target].sort().join('|') === [...bank].sort().join('|');
  return { passage: str(li(a).readingPassage) || undefined, target, bank: sameWords ? bank : [...target].reverse() };
}

export interface TermPair {
  term: string;
  definition: string;
}
export function readTermPairs(a: ActivityItem): TermPair[] | null {
  const pairs = (Array.isArray(li(a).termPairs) ? li(a).termPairs : [])
    .map((p: any) => ({ term: str(p?.term), definition: str(p?.definition) }))
    .filter((p: TermPair) => p.term && p.definition);
  return pairs.length >= 3 ? pairs.slice(0, 6) : null;
}

export interface CrosswordClue {
  clue: string;
  answer: string;
}
export function readCrossword(a: ActivityItem): CrosswordClue[] | null {
  const items = (Array.isArray(li(a).crossword) ? li(a).crossword : [])
    .map((c: any) => ({ clue: str(c?.clue), answer: str(c?.answer).toUpperCase().replace(/[^A-Z]/g, '') }))
    .filter((c: CrosswordClue) => c.clue && c.answer.length >= 3 && c.answer.length <= 10);
  return items.length >= 2 ? items.slice(0, 6) : null;
}

export interface BlankItem {
  sentence: string;
  answer: string;
  options: string[];
}
export function readBlanks(a: ActivityItem): BlankItem[] | null {
  const items = (Array.isArray(li(a).fillInBlanks) ? li(a).fillInBlanks : [])
    .map((b: any) => {
      const answer = str(b?.blankAnswer);
      const options = Array.from(new Set([answer, ...strs(b?.options)])).filter(Boolean);
      return { sentence: str(b?.sentenceWithBlank), answer, options };
    })
    .filter((b: BlankItem) => /_{2,}/.test(b.sentence) && b.answer && b.options.length >= 2);
  return items.length >= 1 ? items : null;
}

export function readWordSearchWords(a: ActivityItem): string[] | null {
  const words = strs(li(a).wordSearch?.words).map((w) => w.toUpperCase().replace(/[^A-Z]/g, '')).filter((w) => w.length >= 3 && w.length <= 9);
  return words.length >= 3 ? Array.from(new Set(words)).slice(0, 6) : null;
}

export interface ModelPart {
  name: string;
  description: string;
}
export function readModelParts(a: ActivityItem): ModelPart[] | null {
  const comps = (Array.isArray(li(a).interactiveComponents) ? li(a).interactiveComponents : [])
    .map((c: any) => ({ name: str(c?.name), description: str(c?.description) }))
    .filter((c: ModelPart) => c.name && c.description);
  return comps.length >= 3 ? comps.slice(0, 6) : null;
}

export interface SortingData {
  buckets: string[];
  items: Array<{ text: string; bucket: string }>;
}
export function readSorting(a: ActivityItem): SortingData | null {
  const d = li(a).sorting;
  if (!d) return null;
  const buckets = strs(d.buckets);
  const items = (Array.isArray(d.items) ? d.items : [])
    .map((i: any) => ({ text: str(i?.text), bucket: str(i?.bucket) }))
    .filter((i: any) => i.text && buckets.includes(i.bucket));
  return buckets.length >= 2 && items.length >= 3 ? { buckets, items } : null;
}

export interface ExperimentVar {
  name: string;
  label: string;
  min: number;
  max: number;
  initial: number;
  optimal: number;
  unit: string;
  explanation: string;
}
export function readExperiment(a: ActivityItem): { goal: string; vars: ExperimentVar[] } | null {
  const vars = (Array.isArray(li(a).simulationVariables) ? li(a).simulationVariables : [])
    .map((v: any): ExperimentVar => {
      const min = Number.isFinite(v?.min) ? Number(v.min) : 1;
      const max = Number.isFinite(v?.max) ? Number(v.max) : 3;
      const optimal = Number.isFinite(v?.optimalValue) ? Number(v.optimalValue) : Math.round((min + max) / 2);
      return { name: str(v?.name) || str(v?.label), label: str(v?.label) || str(v?.name), min, max, initial: Number.isFinite(v?.initial) ? Number(v.initial) : min, optimal, unit: str(v?.unit), explanation: str(v?.explanation) };
    })
    .filter((v: ExperimentVar) => v.name && v.max > v.min && v.optimal >= v.min && v.optimal <= v.max && v.max - v.min <= 9);
  return vars.length >= 1 ? { goal: str(li(a).experimentGoal), vars: vars.slice(0, 4) } : null;
}

export interface OrderItem {
  id: string;
  label: string;
  emoji: string;
  caption?: string;
}
