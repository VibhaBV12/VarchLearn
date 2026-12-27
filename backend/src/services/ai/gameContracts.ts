/**
 * Content contracts for each game type. The student app's games are purely data-driven, so an AI-generated
 * activity is only valid if it carries the content its game needs. Mirrors mobile/student/.../gameData.ts.
 */

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

export function checkGameContract(gameType: string, input: any, questionCount: number): string | null {
  const li = input || {};
  switch (gameType) {
    case 'Diagram Detective': {
      const parts = arr(li.diagramParts).filter((p) => str(p?.label) && str(p?.description));
      return parts.length >= 3 ? null : 'Diagram Detective needs at least 3 diagramParts with label and description';
    }
    case 'Picture Memory Match':
    case 'Picture Sequence Challenge':
    case 'Visual Maze':
    case 'Jigsaw Puzzle': {
      const items = arr(li.visualItems).filter((p) => str(p?.label));
      if (items.length < 3) return `${gameType} needs at least 3 visualItems`;
      if (gameType === 'Picture Sequence Challenge' && li.isSequence !== true) return 'Picture Sequence Challenge needs isSequence=true with items in true order';
      return null;
    }
    case 'Audio Quiz':
    case 'Sound Detective':
    case 'Listen and Recall':
    case 'Story Explorer':
      return str(li.audioTranscript).length >= 40 && questionCount >= 2 ? null : `${gameType} needs an audioTranscript (40+ chars) and at least 2 questions`;
    case 'Sound Sequence':
    case 'Rhythm Detective': {
      const d = li.soundSequence || {};
      const cues = arr(d.cues).map(str).filter(Boolean);
      const target = arr(d.target).map(str);
      return cues.length >= 2 && target.length >= 2 && target.every((t) => cues.includes(t)) && str(d.transcript) ? null : `${gameType} needs soundSequence {transcript, cues, target} with target made of cues`;
    }
    case 'Sentence Builder': {
      const t = arr(li.sentenceBuilderTarget).map(str).filter(Boolean);
      const b = arr(li.sentenceBuilderScrambled).map(str).filter(Boolean);
      return t.length >= 3 && [...t].sort().join('|') === [...b].sort().join('|') ? null : 'Sentence Builder needs sentenceBuilderTarget and the same words in sentenceBuilderScrambled';
    }
    case 'Word Connect':
      return arr(li.termPairs).filter((p) => str(p?.term) && str(p?.definition)).length >= 3 ? null : 'Word Connect needs at least 3 termPairs';
    case 'Crossword Challenge':
      return arr(li.crossword).filter((c) => str(c?.clue) && /^[A-Za-z]{3,10}$/.test(str(c?.answer))).length >= 2 ? null : 'Crossword Challenge needs at least 2 crossword {clue, answer (3-10 letters)}';
    case 'Missing Word':
      return arr(li.fillInBlanks).filter((b) => /_{2,}/.test(str(b?.sentenceWithBlank)) && str(b?.blankAnswer) && arr(b?.options).length >= 2).length >= 1 ? null : 'Missing Word needs fillInBlanks with a ____ blank, blankAnswer and options';
    case 'Word Search':
      return arr(li.wordSearch?.words).map(str).filter((w) => /^[A-Za-z]{3,9}$/.test(w)).length >= 3 ? null : 'Word Search needs wordSearch.words with at least 3 words of 3-9 letters';
    case 'Reading Detective':
      return str(li.readingPassage).length >= 60 && questionCount >= 2 ? null : 'Reading Detective needs a readingPassage (60+ chars) and at least 2 questions';
    case 'Model Builder':
      return arr(li.interactiveComponents).filter((c) => str(c?.name) && str(c?.description)).length >= 3 ? null : 'Model Builder needs at least 3 interactiveComponents {name, description}';
    case 'Drag-and-Drop Challenge':
    case 'Object Sorting': {
      const d = li.sorting || {};
      const buckets = arr(d.buckets).map(str);
      const items = arr(d.items).filter((i) => str(i?.text) && buckets.includes(str(i?.bucket)));
      return buckets.length >= 2 && items.length >= 4 ? null : `${gameType} needs sorting {buckets (2+), items (4+ with a valid bucket)}`;
    }
    case 'Virtual Experiment':
    case 'Mechanism Challenge': {
      const vars = arr(li.simulationVariables).filter((v) => str(v?.label) && Number.isFinite(v?.min) && Number.isFinite(v?.max) && v.max > v.min && Number.isFinite(v?.optimalValue) && v.optimalValue >= v.min && v.optimalValue <= v.max);
      return vars.length >= 1 ? null : `${gameType} needs simulationVariables with min, max and optimalValue in range`;
    }
    case 'Build in Order': {
      const items = arr(li.visualItems).filter((p) => str(p?.label));
      return items.length >= 3 ? null : 'Build in Order needs at least 3 visualItems in true order';
    }
    default:
      return null; // Question Set and Pattern Recognition carry their own content
  }
}
