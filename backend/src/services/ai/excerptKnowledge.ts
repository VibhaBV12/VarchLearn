/**
 * Grounding check: is generated text about the lesson it claims to be about?
 * Used as a quality gate on Groq output so an off-topic answer is regenerated instead of shown to students.
 */

const STOP = new Set(
  (
    'the a an and or but if then than that this these those with without from into onto over under about after before ' +
    'while when where which what who whom whose why how are was were been being have has had having does did doing ' +
    'can could should would will shall may might must not nor its their there here also very more most some such each ' +
    'other another many much only just like because so as at by for in of on to up out is it be we you they he she them ' +
    'our your his her chapter page figure activity example question lesson unit section topic'
  ).split(' ')
);

const wordsOf = (s: string) => (s.toLowerCase().match(/[a-z][a-z'-]{2,}/g) || []).filter((w) => !STOP.has(w));

/** Share (0..1) of the generated text's content words that also appear in the source text. */
export function overlapWithSource(generated: string, source: string): number {
  const src = new Set(wordsOf(source).filter((w) => w.length >= 4));
  if (src.size === 0) return 1;
  const gen = [...new Set(wordsOf(generated).filter((w) => w.length >= 4))];
  if (gen.length === 0) return 0;
  return gen.filter((w) => src.has(w)).length / gen.length;
}
