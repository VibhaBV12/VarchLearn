import React, { useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActivityItem } from '../../../../../shared/types';
import { MODALITY_META, VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';
import { hashSeed, makeWordSearch, seededRng, shuffled, shuffledDifferent } from '../../../../../shared/utils/visualEngine';
import { PrimaryButton } from '../PrimaryButton';
import { Card, Coach, FeedbackPanel, MissingContent, StepProgress, Tappable, useShake } from '../ui/GameKit';
import { QuestionSetRunner } from './QuestionSetRunner';
import { readBlanks, readCrossword, readSentence, readTermPairs, readWordSearchWords } from './gameData';

interface GameProps {
  activity: ActivityItem;
  onComplete: (correct: number, total: number) => void;
}

const ACCENT = MODALITY_META.read_write.color;

// ---------------------------------------------------------------------------
// Sentence Builder
// ---------------------------------------------------------------------------

const SentenceBuilderGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const data = readSentence(activity);
  const [placed, setPlaced] = useState<number[]>([]); // indices into bank
  const [tries, setTries] = useState(0);
  const [done, setDone] = useState<'right' | 'revealed' | null>(null);
  const { style: shakeStyle, shake } = useShake();
  if (!data) return <MissingContent what="sentence" />;
  const words = placed.map((i) => data.bank[i]);
  const full = placed.length === data.target.length;
  const check = () => {
    if (words.join(' ') === data.target.join(' ')) return setDone('right');
    shake();
    if (tries >= 1) return setDone('revealed');
    setTries(1);
    setPlaced([]);
  };
  return (
    <View style={styles.box}>
      {data.passage ? (
        <Card style={{ borderColor: ACCENT + '66' }}>
          <View style={styles.row}>
            <Ionicons name="book" size={16} color={ACCENT} />
            <Text style={[styles.cardTitle, { color: ACCENT }]}>Read first</Text>
          </View>
          <Text style={styles.passage}>{data.passage}</Text>
        </Card>
      ) : null}
      <Coach icon="create" tint={ACCENT} text="Tap the words in order to build a true sentence." />
      <Animated.View style={[styles.slots, shakeStyle]}>
        {data.target.map((_, i) => (
          <Tappable key={i} disabled={!placed[i] && placed[i] !== 0 || done !== null} onPress={() => setPlaced(placed.filter((_, k) => k !== i))} style={[styles.slot, placed[i] !== undefined && styles.slotFilled]}>
            <Text style={styles.slotText}>{placed[i] !== undefined ? data.bank[placed[i]] : ''}</Text>
          </Tappable>
        ))}
      </Animated.View>
      <View style={styles.tiles}>
        {data.bank.map((w, i) => (
          <Tappable key={`${w}-${i}`} disabled={placed.includes(i) || done !== null} onPress={() => setPlaced([...placed, i])} style={[styles.tile, placed.includes(i) && { opacity: 0.25 }]}>
            <Text style={styles.tileText}>{w}</Text>
          </Tappable>
        ))}
      </View>
      {tries === 1 && !done ? <FeedbackPanel kind="wrong" title="Not quite" text="Read the sentence out loud. Does it make sense? Try once more." /> : null}
      {done ? (
        <FeedbackPanel kind={done === 'right' ? 'correct' : 'info'} title={done === 'right' ? 'That reads perfectly!' : 'Here is the sentence'} text={data.target.join(' ')} actionLabel="Continue" onAction={() => onComplete(done === 'right' && tries === 0 ? 1 : 0, 1)} />
      ) : (
        <PrimaryButton title="Check sentence" disabled={!full} onPress={check} />
      )}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Word Connect
// ---------------------------------------------------------------------------

const WordConnectGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const pairs = readTermPairs(activity);
  const defs = useMemo(() => (pairs ? shuffledDifferent(pairs.map((p) => p.term), seededRng(hashSeed(activity.id + 'd'))) : []), [pairs, activity.id]);
  const [selected, setSelected] = useState<string | null>(null);
  const [matched, setMatched] = useState<string[]>([]);
  const [misses, setMisses] = useState(0);
  const [wrongTerm, setWrongTerm] = useState<string | null>(null);
  const { style: shakeStyle, shake } = useShake();
  if (!pairs) return <MissingContent what="word pairs" />;
  const byTerm = new Map(pairs.map((p) => [p.term, p]));
  const pickDef = (term: string) => {
    if (!selected || matched.includes(term)) return;
    if (selected === term) {
      const next = [...matched, term];
      setMatched(next);
      setSelected(null);
      setWrongTerm(null);
    } else {
      setMisses((m) => m + 1);
      setWrongTerm(term);
      shake();
      setSelected(null);
    }
  };
  const all = matched.length === pairs.length;
  return (
    <View style={styles.box}>
      <Coach icon="link" tint={ACCENT} text="Tap a word, then tap its meaning." />
      <StepProgress current={matched.length} total={pairs.length} color={ACCENT} label={`${matched.length} of ${pairs.length} matched`} />
      <Animated.View style={[styles.cols, shakeStyle]}>
        <View style={styles.col}>
          {pairs.map((p) => (
            <Tappable key={p.term} disabled={matched.includes(p.term)} onPress={() => { setSelected(p.term); setWrongTerm(null); }} style={[styles.connect, selected === p.term && { borderColor: ACCENT, backgroundColor: ACCENT + '18' }, matched.includes(p.term) && styles.connectDone]}>
              <Text style={styles.connectTerm}>{p.term}</Text>
            </Tappable>
          ))}
        </View>
        <View style={styles.col}>
          {defs.map((term) => (
            <Tappable key={term} disabled={matched.includes(term)} onPress={() => pickDef(term)} style={[styles.connect, matched.includes(term) && styles.connectDone, wrongTerm === term && { borderColor: '#DC2626', backgroundColor: '#FEF2F2' }]}>
              <Text style={styles.connectDef}>{byTerm.get(term)!.definition}</Text>
            </Tappable>
          ))}
        </View>
      </Animated.View>
      {all ? <FeedbackPanel kind="correct" title="All matched!" text={misses === 0 ? 'Not a single slip.' : `You matched them all with ${misses} slip${misses > 1 ? 's' : ''}.`} actionLabel="Continue" onAction={() => onComplete(Math.max(0, pairs.length - misses), pairs.length)} /> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Crossword Challenge: clue + letter boxes
// ---------------------------------------------------------------------------

const CrosswordGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const clues = readCrossword(activity);
  const [i, setI] = useState(0);
  const [text, setText] = useState('');
  const [tries, setTries] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const [state, setState] = useState<'idle' | 'right' | 'shown'>('idle');
  const [score, setScore] = useState(0);
  const input = useRef<TextInput>(null);
  const { style: shakeStyle, shake } = useShake();
  if (!clues) return <MissingContent what="clues" />;
  const c = clues[i];
  const letters = c.answer.split('');
  const shown = letters.map((l, k) => (k < revealed ? l : text[k] ?? ''));

  const check = () => {
    if (text.toUpperCase() === c.answer) {
      if (tries === 0 && revealed === 0) setScore((s) => s + 1);
      setState('right');
    } else {
      shake();
      if (tries >= 1) setState('shown');
      setTries((t) => t + 1);
    }
  };
  const next = () => {
    if (i + 1 >= clues.length) return onComplete(score, clues.length);
    setI(i + 1);
    setText('');
    setTries(0);
    setRevealed(0);
    setState('idle');
  };
  return (
    <View style={styles.box}>
      <StepProgress current={i + (state !== 'idle' ? 1 : 0)} total={clues.length} color={ACCENT} label={`Clue ${i + 1} of ${clues.length}`} />
      <Card style={{ borderColor: ACCENT + '66' }}>
        <Text style={styles.clueTag}>{letters.length} LETTERS</Text>
        <Text style={styles.clueText}>{c.clue}</Text>
      </Card>
      <Animated.View style={shakeStyle}>
        <Tappable onPress={() => input.current?.focus()} style={styles.boxes}>
          {letters.map((l, k) => (
            <View key={k} style={[styles.letterBox, !!shown[k] && styles.letterFilled, state === 'right' && styles.letterOk, state === 'shown' && styles.letterShown]}>
              <Text style={styles.letterText}>{state === 'shown' ? l : shown[k]}</Text>
            </View>
          ))}
        </Tappable>
      </Animated.View>
      <TextInput
        ref={input}
        style={styles.hiddenInput}
        value={text}
        onChangeText={(t) => setText(t.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, letters.length))}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={letters.length}
        editable={state === 'idle'}
        placeholder="Tap the boxes, then type your answer"
        placeholderTextColor={VARCHLEARN_COLORS.textMuted}
      />
      {state === 'idle' ? (
        <View style={styles.row2}>
          <PrimaryButton title="Check" disabled={text.length < letters.length} onPress={check} style={{ flex: 1 }} />
          <PrimaryButton title="Hint" variant="secondary" disabled={revealed >= letters.length - 1} onPress={() => setRevealed((r) => r + 1)} style={{ paddingHorizontal: 18 }} />
        </View>
      ) : (
        <FeedbackPanel kind={state === 'right' ? 'correct' : 'info'} title={state === 'right' ? 'Yes!' : `The answer is ${c.answer}`} actionLabel={i + 1 >= clues.length ? 'Finish' : 'Next clue'} onAction={next} />
      )}
      {tries === 1 && state === 'idle' ? <FeedbackPanel kind="wrong" title="Not quite" text="Check each letter, or tap Hint for a free letter." /> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Missing Word
// ---------------------------------------------------------------------------

const MissingWordGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const items = readBlanks(activity);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [score, setScore] = useState(0);
  const { style: shakeStyle, shake } = useShake();
  const opts = useMemo(() => (items ? shuffled(items[i].options, seededRng(hashSeed(activity.id + i))) : []), [items, i, activity.id]);
  if (!items) return <MissingContent what="sentences" />;
  const it = items[i];
  const right = picked?.toLowerCase() === it.answer.toLowerCase();
  const [before, after] = it.sentence.split(/_{2,}/);
  const check = () => {
    setChecked(true);
    if (right) setScore((s) => s + 1);
    else shake();
  };
  const next = () => {
    if (i + 1 >= items.length) return onComplete(score, items.length);
    setI(i + 1);
    setPicked(null);
    setChecked(false);
  };
  return (
    <View style={styles.box}>
      <StepProgress current={i + (checked ? 1 : 0)} total={items.length} color={ACCENT} label={`Sentence ${i + 1} of ${items.length}`} />
      <Coach icon="text" tint={ACCENT} text="Pick the word that fits best." />
      <Animated.View style={shakeStyle}>
        <Card>
          <Text style={styles.sentence}>
            {before}
            <Text style={[styles.gap, checked && { color: right ? '#16A34A' : '#DC2626' }]}>{checked ? it.answer : picked ?? '_____'}</Text>
            {after}
          </Text>
        </Card>
      </Animated.View>
      <View style={styles.tiles}>
        {opts.map((o) => (
          <Tappable key={o} disabled={checked} onPress={() => setPicked(o)} style={[styles.tile, picked === o && { borderColor: ACCENT, backgroundColor: ACCENT + '18' }, checked && o === it.answer && styles.connectDone, checked && picked === o && o !== it.answer && { borderColor: '#DC2626', backgroundColor: '#FEF2F2' }]}>
            <Text style={styles.tileText}>{o}</Text>
          </Tappable>
        ))}
      </View>
      {checked ? (
        <FeedbackPanel kind={right ? 'correct' : 'wrong'} title={right ? 'Correct!' : 'Not quite'} text={`${before}${it.answer}${after}`} actionLabel={i + 1 >= items.length ? 'Finish' : 'Next sentence'} onAction={next} />
      ) : (
        <PrimaryButton title="Check" disabled={!picked} onPress={check} />
      )}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Word Search: a real, procedurally generated grid
// ---------------------------------------------------------------------------

const WordSearchGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const words = readWordSearchWords(activity);
  const ws = useMemo(() => (words ? makeWordSearch(words, activity.id, activity.difficulty) : null), [words, activity.id, activity.difficulty]);
  const [start, setStart] = useState<{ r: number; c: number } | null>(null);
  const [found, setFound] = useState<string[]>([]);
  const { style: shakeStyle, shake } = useShake();
  if (!ws) return <MissingContent what="words" />;
  const foundCells = new Set(ws.placements.filter((p) => found.includes(p.word)).flatMap((p) => p.cells.map((c) => `${c.r},${c.c}`)));
  const cell = Math.min(46, Math.floor(330 / ws.size));

  const tap = (r: number, c: number) => {
    if (!start) return setStart({ r, c });
    if (start.r === r && start.c === c) return setStart(null);
    const hit = ws.placements.find((p) => {
      const a = p.cells[0];
      const z = p.cells[p.cells.length - 1];
      return (a.r === start.r && a.c === start.c && z.r === r && z.c === c) || (z.r === start.r && z.c === start.c && a.r === r && a.c === c);
    });
    setStart(null);
    if (hit && !found.includes(hit.word)) {
      const next = [...found, hit.word];
      setFound(next);
    } else if (!hit) shake();
  };
  const all = found.length === ws.placements.length;
  return (
    <View style={styles.box}>
      <Coach icon="search" tint={ACCENT} text="Tap the first and last letter of each hidden word." />
      <View style={styles.wordList}>
        {ws.placements.map((p) => (
          <View key={p.word} style={[styles.wordChip, found.includes(p.word) && styles.wordChipDone]}>
            <Text style={[styles.wordChipText, found.includes(p.word) && { textDecorationLine: 'line-through', color: '#15803D' }]}>{p.word}</Text>
          </View>
        ))}
      </View>
      <Animated.View style={[styles.grid, shakeStyle]}>
        {ws.grid.map((row, r) => (
          <View key={r} style={{ flexDirection: 'row' }}>
            {row.map((ch, c) => {
              const isFound = foundCells.has(`${r},${c}`);
              const isStart = start?.r === r && start?.c === c;
              return (
                <Tappable key={c} onPress={() => tap(r, c)} disabled={all} label={`Letter ${ch}, row ${r + 1} column ${c + 1}`} style={[{ width: cell, height: cell }, styles.cell, isFound && styles.cellFound, isStart && styles.cellStart]}>
                  <Text style={[styles.cellText, isFound && { color: '#FFFFFF' }, isStart && { color: '#FFFFFF' }]}>{ch}</Text>
                </Tappable>
              );
            })}
          </View>
        ))}
      </Animated.View>
      <StepProgress current={found.length} total={ws.placements.length} color={ACCENT} label={`${found.length} of ${ws.placements.length} found`} />
      {all ? <FeedbackPanel kind="correct" title="You found every word!" actionLabel="Continue" onAction={() => onComplete(ws.placements.length, ws.placements.length)} /> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Reading Detective: read, then answer
// ---------------------------------------------------------------------------

const ReadingDetectiveGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const passage = activity.customization?.learningInput?.readingPassage;
  const questions = activity.questions || [];
  if (!passage || questions.length === 0) return <MissingContent what="passage or questions" />;
  return (
    <View style={styles.box}>
      <Coach icon="glasses" tint={ACCENT} text="Read carefully. The clues are in the text." />
      <QuestionSetRunner activity={activity} questions={questions} onComplete={onComplete} />
    </View>
  );
};

export const ReadWriteGameRouter: React.FC<GameProps> = (props) => {
  switch (props.activity.gameType) {
    case 'Sentence Builder':
      return <SentenceBuilderGame {...props} />;
    case 'Word Connect':
      return <WordConnectGame {...props} />;
    case 'Crossword Challenge':
      return <CrosswordGame {...props} />;
    case 'Missing Word':
      return <MissingWordGame {...props} />;
    case 'Word Search':
      return <WordSearchGame {...props} />;
    default:
      return <ReadingDetectiveGame {...props} />;
  }
};

const styles = StyleSheet.create({
  box: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  row2: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  cardTitle: { fontSize: 14.5, fontWeight: '800' },
  passage: { fontSize: 15, lineHeight: 23, color: VARCHLEARN_COLORS.textPrimary },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  slot: { minWidth: 70, height: 48, paddingHorizontal: 10, borderRadius: 14, borderWidth: 2, borderStyle: 'dashed', borderColor: '#BFE8CC', alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4FCF7' },
  slotFilled: { borderStyle: 'solid', borderColor: ACCENT, backgroundColor: '#FFFFFF' },
  slotText: { fontSize: 16, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  tile: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: VARCHLEARN_COLORS.borderLavender },
  tileText: { fontSize: 16, fontWeight: '800', color: VARCHLEARN_COLORS.textPrimary },
  cols: { flexDirection: 'row', gap: 10 },
  col: { flex: 1, gap: 10 },
  connect: { minHeight: 56, borderRadius: 16, borderWidth: 2, borderColor: VARCHLEARN_COLORS.borderLavender, backgroundColor: '#FFFFFF', paddingHorizontal: 10, paddingVertical: 10, justifyContent: 'center' },
  connectDone: { borderColor: '#16A34A', backgroundColor: '#F0FDF4', opacity: 0.8 },
  connectTerm: { fontSize: 16, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, textAlign: 'center' },
  connectDef: { fontSize: 13.5, fontWeight: '600', color: VARCHLEARN_COLORS.textPrimary, textAlign: 'center' },
  clueTag: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8, color: ACCENT },
  clueText: { fontSize: 18, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, marginTop: 4, lineHeight: 25 },
  boxes: { flexDirection: 'row', gap: 8, justifyContent: 'center', flexWrap: 'wrap' },
  letterBox: { width: 42, height: 52, borderRadius: 12, borderWidth: 2, borderColor: '#BFE8CC', backgroundColor: '#F4FCF7', alignItems: 'center', justifyContent: 'center' },
  letterFilled: { borderColor: ACCENT, backgroundColor: '#FFFFFF' },
  letterOk: { borderColor: '#16A34A', backgroundColor: '#F0FDF4' },
  letterShown: { borderColor: '#3B82F6', backgroundColor: '#EFF6FF' },
  letterText: { fontSize: 22, fontWeight: '900', color: VARCHLEARN_COLORS.darkPurple },
  hiddenInput: { height: 44, borderRadius: 14, borderWidth: 1.5, borderColor: VARCHLEARN_COLORS.borderLavender, backgroundColor: '#FFFFFF', paddingHorizontal: 14, fontSize: 15, fontWeight: '700', color: VARCHLEARN_COLORS.textPrimary, textAlign: 'center' },
  sentence: { fontSize: 19, lineHeight: 30, fontWeight: '700', color: VARCHLEARN_COLORS.textPrimary },
  gap: { fontWeight: '900', color: VARCHLEARN_COLORS.primary },
  wordList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  wordChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: VARCHLEARN_COLORS.borderLavender },
  wordChipDone: { backgroundColor: '#F0FDF4', borderColor: '#16A34A' },
  wordChipText: { fontSize: 13.5, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, letterSpacing: 1 },
  grid: { alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: 18, padding: 6, borderWidth: 1.5, borderColor: VARCHLEARN_COLORS.borderLavender },
  cell: { alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  cellFound: { backgroundColor: '#16A34A' },
  cellStart: { backgroundColor: VARCHLEARN_COLORS.primary },
  cellText: { fontSize: 18, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple },
});
