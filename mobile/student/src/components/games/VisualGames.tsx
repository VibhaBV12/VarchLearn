import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Rect } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { ActivityItem } from '../../../../../shared/types';
import { VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';
import {
  canMove,
  hashSeed,
  layoutDiagram,
  makeMaze,
  makePatternRounds,
  PatternShape,
  PatternToken,
  pickEmoji,
  seededRng,
  shuffled,
  shuffledDifferent,
  tokensEqual,
} from '../../../../../shared/utils/visualEngine';
import { illustrationForTopic, resolveDiagram } from '../../../../../shared/utils/illustrations';
import { PrimaryButton } from '../PrimaryButton';
import { Card, Coach, Entrance, FeedbackPanel, MissingContent, StepProgress, Tappable, useShake, usePulse } from '../ui/GameKit';
import { OrderingBoard } from './OrderingBoard';
import { DiagramCanvas } from '../visual/DiagramCanvas';
import { IllustrationView } from '../visual/IllustrationView';
import { getVisualData, parseGrid, VisualItem } from '../visual/visualData';
import { QuestionSetRunner } from './QuestionSetRunner';

interface GameProps {
  activity: ActivityItem;
  onComplete: (correct: number, total: number) => void;
}

const ACCENT = '#F59E0B';

function useBoardSize(max = 380) {
  const { width } = useWindowDimensions();
  return Math.min(width - 36, max);
}

// ---------------------------------------------------------------------------
// 1. Diagram Detective — explore a labelled diagram, then find each part by its job
// ---------------------------------------------------------------------------

const DiagramDetectiveGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const data = useMemo(() => getVisualData(activity), [activity]);
  const size = useBoardSize();
  const nodes = data.parts.length >= 2 ? data.parts : data.items.map((i) => ({ id: i.id, label: i.label, description: i.caption || '', emoji: i.emoji }));
  const topicText = `${activity.topic} ${data.title} ${activity.name}`;
  const layout = useMemo(() => resolveDiagram(topicText, nodes, data.edges), [topicText, nodes, data.edges]);

  const [phase, setPhase] = useState<'explore' | 'quiz'>('explore');
  const [selected, setSelected] = useState<string | null>(null);
  const [visited, setVisited] = useState<string[]>([]);

  const quizOrder = useMemo(
    () => shuffled(layout.nodes.filter((n) => n.description).map((n) => n.id), seededRng(hashSeed(activity.id))).slice(0, 5),
    [layout, activity.id]
  );
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  const [wrongId, setWrongId] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [solved, setSolved] = useState(false);
  const { style: shakeStyle, shake } = useShake();

  if (layout.nodes.length < 2) return <MissingContent what="pictures" />;
  const selectedNode = layout.nodes.find((n) => n.id === selected);

  if (phase === 'explore') {
    const needed = layout.nodes.length;
    const done = visited.length >= needed;
    return (
      <View style={styles.box}>
        <Coach icon="search" tint={ACCENT} text={done ? 'You found them all! Ready for the quiz?' : 'Tap each part to learn what it does.'} />
        <DiagramCanvas
          nodes={nodes}
          edges={data.edges}
          topic={topicText}
          size={size}
          selectedId={selected}
          visited={visited}
          pulseUnvisited
          onSelect={(n) => {
            setSelected(n.id);
            setVisited((v) => (v.includes(n.id) ? v : [...v, n.id]));
          }}
        />
        <Card style={styles.infoCard}>
          {selectedNode ? (
            <Entrance key={selectedNode.id}>
              <View style={styles.infoRow}>
                <Text style={styles.infoEmoji}>{selectedNode.emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.infoTitle}>{selectedNode.label}</Text>
                  <Text style={styles.infoText}>{selectedNode.description || 'One of the key parts.'}</Text>
                </View>
              </View>
            </Entrance>
          ) : (
            <Text style={styles.infoHint}>Pick a glowing part to begin</Text>
          )}
        </Card>
        <StepProgress current={visited.length} total={needed} color={ACCENT} label={`${visited.length} of ${needed} explored`} />
        <PrimaryButton
          title={quizOrder.length === 0 ? 'Finish' : 'Start the quiz'}
          disabled={!done}
          onPress={() => {
            // Parts without descriptions cannot be quizzed, so exploring every part completes the activity.
            if (quizOrder.length === 0) return onComplete(needed, needed);
            setSelected(null);
            setPhase('quiz');
          }}
        />
      </View>
    );
  }

  const targetId = quizOrder[round];
  const target = layout.nodes.find((n) => n.id === targetId)!;
  const answer = (id: string) => {
    if (solved) return;
    if (id === targetId) {
      if (tries === 0) setScore((s) => s + 1);
      setSolved(true);
      setWrongId(null);
    } else {
      setWrongId(id);
      shake();
      setTries((t) => t + 1);
      if (tries >= 1) setSolved(true); // second miss reveals the answer
    }
  };
  const next = () => {
    if (round + 1 >= quizOrder.length) {
      onComplete(score, quizOrder.length);
      return;
    }
    setRound(round + 1);
    setTries(0);
    setSolved(false);
    setWrongId(null);
  };
  const firstTry = tries === 0;
  return (
    <View style={styles.box}>
      <StepProgress current={round + (solved ? 1 : 0)} total={quizOrder.length} color={ACCENT} label={`Clue ${round + 1} of ${quizOrder.length}`} />
      <Animated.View style={shakeStyle}>
        <Card style={{ borderColor: ACCENT + '66' }}>
          <Text style={styles.clueLabel}>FIND THE PART THAT…</Text>
          <Text style={styles.clueText}>{target.description}</Text>
        </Card>
      </Animated.View>
      <DiagramCanvas
        nodes={nodes}
        edges={data.edges}
        topic={topicText}
        size={size}
        showLabels={false}
        showEdges={false}
        correctId={solved ? targetId : null}
        wrongId={wrongId}
        onSelect={(n) => answer(n.id)}
      />
      {solved ? (
        <FeedbackPanel
          kind={firstTry ? 'correct' : 'info'}
          title={firstTry ? 'Spot on!' : `It was the ${target.label}`}
          text={`${target.emoji} ${target.label}: ${target.description}`}
          actionLabel={round + 1 >= quizOrder.length ? 'Finish' : 'Next clue'}
          onAction={next}
        />
      ) : wrongId ? (
        <FeedbackPanel kind="wrong" title="Not quite" text="Look at the clue again and try another part." />
      ) : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// 2. Picture Memory Match — match each picture with its name
// ---------------------------------------------------------------------------

interface MemoryCardData {
  key: string;
  pairId: string;
  kind: 'picture' | 'word';
  item: VisualItem;
}

const MemoryCard: React.FC<{ card: MemoryCardData; size: number; open: boolean; matched: boolean; onPress: () => void }> = ({
  card,
  size,
  open,
  matched,
  onPress,
}) => {
  const flip = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(flip, { toValue: open || matched ? 1 : 0, speed: 14, bounciness: 6, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [open, matched, flip]);
  const front = { transform: [{ perspective: 800 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] };
  const back = { transform: [{ perspective: 800 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] }) }] };
  return (
    <Tappable onPress={onPress} disabled={open || matched} style={{ width: size, height: size * 1.1 }} label={open || matched ? card.item.label : 'Hidden card'}>
      <Animated.View style={[styles.memFace, styles.memHidden, front]}>
        <Ionicons name="sparkles" size={size * 0.34} color="#FFFFFF" />
      </Animated.View>
      <Animated.View
        style={[
          styles.memFace,
          styles.memShown,
          back,
          { borderColor: matched ? '#16A34A' : card.kind === 'picture' ? '#F59E0B' : VARCHLEARN_COLORS.primary, backgroundColor: matched ? '#DCFCE7' : '#FFFFFF' },
        ]}
      >
        {card.kind === 'picture' ? (
          <Text style={{ fontSize: size * 0.5 }}>{card.item.emoji}</Text>
        ) : (
          <Text style={[styles.memWord, { fontSize: card.item.label.length > 9 ? 11.5 : 13.5 }]} numberOfLines={2} adjustsFontSizeToFit>
            {card.item.label}
          </Text>
        )}
      </Animated.View>
    </Tappable>
  );
};

const PictureMemoryMatchGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const { width } = useWindowDimensions();
  const data = useMemo(() => getVisualData(activity), [activity]);
  const pairs = data.items.slice(0, 6);
  const cards = useMemo<MemoryCardData[]>(() => {
    const all = pairs.flatMap((item) => [
      { key: `${item.id}-p`, pairId: item.id, kind: 'picture' as const, item },
      { key: `${item.id}-w`, pairId: item.id, kind: 'word' as const, item },
    ]);
    return shuffledDifferent(all, seededRng(hashSeed(activity.id)));
  }, [pairs, activity.id]);

  const [open, setOpen] = useState<string[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [moves, setMoves] = useState(0);
  const lock = useRef(false);

  if (pairs.length < 3) return <MissingContent what="pictures" />;
  const cols = 4;
  const gap = 10;
  const cardSize = Math.floor((Math.min(width - 36, 420) - gap * (cols - 1)) / cols);
  const foundPairs = matched.length / 2;

  const press = (card: MemoryCardData) => {
    if (lock.current || open.includes(card.key) || matched.includes(card.key)) return;
    const nextOpen = [...open, card.key];
    setOpen(nextOpen);
    if (nextOpen.length < 2) return;
    setMoves((m) => m + 1);
    const a = cards.find((c) => c.key === nextOpen[0])!;
    const b = card;
    if (a.pairId === b.pairId) {
      const nowMatched = [...matched, a.key, b.key];
      setTimeout(() => {
        setMatched(nowMatched);
        setOpen([]);
        if (nowMatched.length === cards.length) setTimeout(() => onComplete(pairs.length, pairs.length), 900);
      }, 350);
    } else {
      lock.current = true;
      setTimeout(() => {
        setOpen([]);
        lock.current = false;
      }, 850);
    }
  };

  return (
    <View style={styles.box}>
      <Coach icon="images" tint={ACCENT} text="Flip two cards. Match each picture with its name." />
      <View style={styles.statRow}>
        <View style={styles.statPill}>
          <Ionicons name="heart" size={14} color="#EF4444" />
          <Text style={styles.statText}>{foundPairs} of {pairs.length} pairs</Text>
        </View>
        <View style={styles.statPill}>
          <Ionicons name="swap-horizontal" size={14} color={VARCHLEARN_COLORS.primary} />
          <Text style={styles.statText}>{moves} moves</Text>
        </View>
      </View>
      <View style={[styles.memGrid, { gap }]}>
        {cards.map((c) => (
          <MemoryCard key={c.key} card={c} size={cardSize} open={open.includes(c.key)} matched={matched.includes(c.key)} onPress={() => press(c)} />
        ))}
      </View>
      {matched.length === cards.length ? <FeedbackPanel kind="correct" title="All matched!" text={`You did it in ${moves} moves.`} /> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// 3. Picture Sequence — put the pictures in order
// ---------------------------------------------------------------------------

const PictureSequenceGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const data = useMemo(() => getVisualData(activity), [activity]);
  if (data.items.length < 3) return <MissingContent what="pictures" />;
  return (
    <OrderingBoard
      items={data.items}
      seed={activity.id}
      accent={ACCENT}
      coach={data.isSequence ? 'What happens first? Tap the pictures in order.' : 'Tap the pictures in the right order.'}
      onComplete={onComplete}
    />
  );
};

// ---------------------------------------------------------------------------
// 4. Pattern Recognition — procedural shape rules
// ---------------------------------------------------------------------------

export const ShapeToken: React.FC<{ token: PatternToken; size: number; faded?: boolean }> = ({ token, size, faded }) => {
  const c = token.color;
  const s = size;
  const shape: Record<PatternShape, React.ReactNode> = {
    circle: <Circle cx={s / 2} cy={s / 2} r={s * 0.38} fill={c} />,
    square: <Rect x={s * 0.14} y={s * 0.14} width={s * 0.72} height={s * 0.72} rx={s * 0.12} fill={c} />,
    triangle: <Polygon points={`${s / 2},${s * 0.12} ${s * 0.9},${s * 0.86} ${s * 0.1},${s * 0.86}`} fill={c} />,
    diamond: <Polygon points={`${s / 2},${s * 0.06} ${s * 0.92},${s / 2} ${s / 2},${s * 0.94} ${s * 0.08},${s / 2}`} fill={c} />,
    star: (
      <Polygon
        points={Array.from({ length: 10 }, (_, i) => {
          const r = i % 2 === 0 ? s * 0.44 : s * 0.19;
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          return `${s / 2 + r * Math.cos(a)},${s / 2 + r * Math.sin(a)}`;
        }).join(' ')}
        fill={c}
      />
    ),
  };
  return (
    <Svg width={s} height={s} opacity={faded ? 0.35 : 1}>
      {shape[token.shape]}
    </Svg>
  );
};

const PatternRecognitionGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const rounds = useMemo(() => makePatternRounds(3, activity.difficulty, activity.id), [activity.id, activity.difficulty]);
  const { width } = useWindowDimensions();
  const [i, setI] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<PatternToken | null>(null);
  const [tries, setTries] = useState(0);
  const [solved, setSolved] = useState(false);
  const { style: shakeStyle, shake } = useShake();
  const pulse = usePulse(!solved);
  const r = rounds[i];
  const cell = Math.min(52, Math.floor((width - 36 - 5 * 8 - 28) / 6));

  const choose = (opt: PatternToken) => {
    if (solved) return;
    setPicked(opt);
    if (tokensEqual(opt, r.answer)) {
      if (tries === 0) setScore((s) => s + 1);
      setSolved(true);
    } else {
      shake();
      setTries((t) => t + 1);
    }
  };
  const next = () => {
    if (i + 1 >= rounds.length) return onComplete(score, rounds.length);
    setI(i + 1);
    setPicked(null);
    setTries(0);
    setSolved(false);
  };

  return (
    <View style={styles.box}>
      <StepProgress current={i + (solved ? 1 : 0)} total={rounds.length} color={ACCENT} label={`Pattern ${i + 1} of ${rounds.length}`} />
      <Coach icon="shapes" tint={ACCENT} text="Find the rule. What comes next?" />
      <Animated.View style={shakeStyle}>
        <Card style={styles.patternRow}>
          {r.cells.map((t, k) => (
            <View key={k} style={[styles.patternCell, { width: cell + 4, height: cell + 4 }]}>
              <ShapeToken token={t} size={cell} />
            </View>
          ))}
          <Animated.View
            style={[
              styles.patternCell,
              styles.patternGap,
              { width: cell + 4, height: cell + 4, borderColor: solved ? '#16A34A' : ACCENT, transform: [{ scale: solved ? 1 : pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] },
            ]}
          >
            {solved ? <ShapeToken token={r.answer} size={cell} /> : <Text style={styles.patternQ}>?</Text>}
          </Animated.View>
        </Card>
      </Animated.View>
      <View style={styles.optionRow}>
        {r.options.map((o, k) => {
          const isPick = picked && tokensEqual(picked, o);
          const wrong = isPick && !tokensEqual(o, r.answer);
          const right = solved && tokensEqual(o, r.answer);
          return (
            <Tappable key={k} onPress={() => choose(o)} disabled={solved} flex style={[styles.optionBtn, wrong && styles.slotWrong, right && styles.slotRight]} label={`${o.shape} option`}>
              <ShapeToken token={o} size={46} />
            </Tappable>
          );
        })}
      </View>
      {tries > 0 && !solved ? <FeedbackPanel kind="wrong" title="Not quite" text="Look at how the row repeats, then try again." /> : null}
      {solved ? (
        <FeedbackPanel kind="correct" title={tries === 0 ? 'You cracked it!' : 'Got it!'} text={r.rule} actionLabel={i + 1 >= rounds.length ? 'Finish' : 'Next pattern'} onAction={next} />
      ) : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// 5. Jigsaw — restore the scene by swapping tiles
// ---------------------------------------------------------------------------

const SCENE_PALETTES: Array<[string, string, string]> = [
  ['#DBEAFE', '#E0F2FE', '#BBF7D0'],
  ['#FEF3C7', '#FDE68A', '#FED7AA'],
  ['#EDE9FE', '#DDD6FE', '#FBCFE8'],
  ['#DCFCE7', '#BBF7D0', '#A7F3D0'],
];

const SceneArt: React.FC<{ size: number; items: VisualItem[]; title: string; seed: string }> = ({ size, items, title, seed }) => {
  const art = illustrationForTopic(`${title} ${items.map((i) => i.label).join(' ')}`);
  if (art) return <IllustrationView svg={art.svg} size={size} />;
  const pal = SCENE_PALETTES[hashSeed(seed) % SCENE_PALETTES.length];
  const ring = layoutDiagram(items.map((i) => ({ id: i.id, label: i.label, emoji: i.emoji })), [], { forceAuto: true }).nodes;
  return (
    <View style={{ width: size, height: size }}>
      <LinearGradient colors={[pal[0], pal[1], pal[2]]} style={StyleSheet.absoluteFill} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} />
      <View style={{ position: 'absolute', left: -size * 0.1, right: -size * 0.1, bottom: -size * 0.28, height: size * 0.55, borderRadius: size, backgroundColor: pal[2], opacity: 0.8 }} />
      <Text style={{ position: 'absolute', left: size * 0.5 - size * 0.17, top: size * 0.5 - size * 0.2, fontSize: size * 0.34 }}>{pickEmoji(title)}</Text>
      {ring.map((n, i) => (
        <Text key={n.id} style={{ position: 'absolute', left: (n.x / 100) * size - size * 0.08, top: (n.y / 100) * size - size * 0.1, fontSize: size * (i % 2 ? 0.15 : 0.19) }}>
          {n.emoji}
        </Text>
      ))}
    </View>
  );
};

const JigsawPuzzleGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const data = useMemo(() => getVisualData(activity), [activity]);
  const board = useBoardSize(360);
  const grid = Math.min(4, Math.max(2, parseGrid(activity.customization?.visualsDescription || activity.customization?.objects?.join(' '))?.a ?? 3));
  const count = grid * grid;
  const tile = board / grid;
  const [tiles, setTiles] = useState<number[]>(() => shuffledDifferent(Array.from({ length: count }, (_, i) => i), seededRng(hashSeed(activity.id))));
  const [selected, setSelected] = useState<number | null>(null);
  const [peek, setPeek] = useState(false);
  const solved = tiles.every((t, i) => t === i);

  if (data.items.length < 3) return <MissingContent what="pictures" />;
  const inPlace = tiles.filter((t, i) => t === i).length;

  const tap = (pos: number) => {
    if (solved || tiles[pos] === pos) return;
    if (selected === null) return setSelected(pos);
    if (selected === pos) return setSelected(null);
    const copy = [...tiles];
    [copy[selected], copy[pos]] = [copy[pos], copy[selected]];
    setTiles(copy);
    setSelected(null);
  };

  return (
    <View style={styles.box}>
      <Coach icon="extension-puzzle" tint={ACCENT} text="Tap two tiles to swap them. Rebuild the picture." />
      <View style={styles.statRow}>
        <View style={styles.statPill}>
          <Ionicons name="checkmark-circle" size={14} color="#16A34A" />
          <Text style={styles.statText}>{inPlace} of {count} in place</Text>
        </View>
        <Tappable onPress={() => setPeek((p) => !p)} style={styles.statPill}>
          <Ionicons name={peek ? 'eye-off' : 'eye'} size={14} color={VARCHLEARN_COLORS.primary} />
          <Text style={styles.statText}>{peek ? 'Hide' : 'Peek'}</Text>
        </Tappable>
      </View>
      <View style={[styles.board, { width: board, height: board }]}>
        {peek || solved ? (
          <SceneArt size={board} items={data.items} title={data.title} seed={activity.id} />
        ) : (
          tiles.map((src, pos) => {
            const r = Math.floor(pos / grid);
            const c = pos % grid;
            const sr = Math.floor(src / grid);
            const sc = src % grid;
            const ok = src === pos;
            return (
              <View key={pos} style={{ position: 'absolute', left: c * tile, top: r * tile, width: tile, height: tile }}>
                <Tappable onPress={() => tap(pos)} disabled={ok} label={`Puzzle tile ${pos + 1}${ok ? ', in place' : ''}`}>
                  <View style={[styles.tile, { width: tile, height: tile }, selected === pos && styles.tileSelected, ok && styles.tileOk]}>
                    <View style={{ position: 'absolute', left: -sc * tile, top: -sr * tile }}>
                      <SceneArt size={board} items={data.items} title={data.title} seed={activity.id} />
                    </View>
                  </View>
                </Tappable>
              </View>
            );
          })
        )}
      </View>
      {solved ? <FeedbackPanel kind="correct" title="Picture restored!" text="Every tile is in place." actionLabel="Continue" onAction={() => onComplete(1, 1)} /> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// 6. Visual Maze — walls, collectibles and a goal
// ---------------------------------------------------------------------------

const VisualMazeGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const data = useMemo(() => getVisualData(activity), [activity]);
  const board = useBoardSize(360);
  const n = Math.min(7, Math.max(4, parseGrid(activity.customization?.visualsDescription)?.a ?? (activity.difficulty === 'Easy' ? 5 : activity.difficulty === 'Medium' ? 6 : 7)));
  const maze = useMemo(() => makeMaze(n, n, activity.id, 3), [n, activity.id]);
  const cell = board / n;
  const player = data.items[0]?.emoji ?? '🦋';
  const goal = (data.items.length <= 3 ? data.items[1] : data.items[data.items.length - 1])?.emoji ?? '🏁';

  const [pos, setPos] = useState(maze.start);
  const [trail, setTrail] = useState<string[]>([`${maze.start.r},${maze.start.c}`]);
  const [gems, setGems] = useState<string[]>([]);
  const [steps, setSteps] = useState(0);
  const [bump, setBump] = useState(0);
  const anim = useRef(new Animated.ValueXY({ x: maze.start.c * cell, y: maze.start.r * cell })).current;
  const done = pos.r === maze.goal.r && pos.c === maze.goal.c;
  const { style: shakeStyle, shake } = useShake();

  const move = (dr: number, dc: number) => {
    if (done) return;
    if (!canMove(maze, pos.r, pos.c, dr, dc)) {
      setBump((b) => b + 1);
      shake();
      return;
    }
    const next = { r: pos.r + dr, c: pos.c + dc };
    setPos(next);
    setSteps((s) => s + 1);
    setTrail((t) => [...t, `${next.r},${next.c}`]);
    const gemKey = maze.gems.find((g) => g.r === next.r && g.c === next.c);
    if (gemKey) setGems((g) => (g.includes(`${next.r},${next.c}`) ? g : [...g, `${next.r},${next.c}`]));
    Animated.spring(anim, { toValue: { x: next.c * cell, y: next.r * cell }, speed: 22, bounciness: 4, useNativeDriver: false }).start();
  };

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      const map: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      const m = map[e.key];
      if (m) {
        e.preventDefault();
        move(m[0], m[1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const wall = '#7041C6';
  const lines: React.ReactNode[] = [];
  maze.cells.forEach((row, r) =>
    row.forEach((c, col) => {
      const x = col * cell;
      const y = r * cell;
      if (c.t) lines.push(<Line key={`t${r}-${col}`} x1={x} y1={y} x2={x + cell} y2={y} stroke={wall} strokeWidth={4} strokeLinecap="round" />);
      if (c.l) lines.push(<Line key={`l${r}-${col}`} x1={x} y1={y} x2={x} y2={y + cell} stroke={wall} strokeWidth={4} strokeLinecap="round" />);
      if (r === n - 1 && c.b) lines.push(<Line key={`b${r}-${col}`} x1={x} y1={y + cell} x2={x + cell} y2={y + cell} stroke={wall} strokeWidth={4} strokeLinecap="round" />);
      if (col === n - 1 && c.r) lines.push(<Line key={`r${r}-${col}`} x1={x + cell} y1={y} x2={x + cell} y2={y + cell} stroke={wall} strokeWidth={4} strokeLinecap="round" />);
    })
  );

  const pad = (icon: keyof typeof Ionicons.glyphMap, dr: number, dc: number, label: string) => (
    <Tappable onPress={() => move(dr, dc)} style={styles.dpadBtn} label={label}>
      <Ionicons name={icon} size={28} color={VARCHLEARN_COLORS.primary} />
    </Tappable>
  );

  return (
    <View style={styles.box}>
      <Coach icon="navigate" tint={ACCENT} text="Find the path to the goal. Collect the stars on the way." />
      <View style={styles.statRow}>
        <View style={styles.statPill}>
          <Text style={{ fontSize: 13 }}>⭐</Text>
          <Text style={styles.statText}>{gems.length} of {maze.gems.length}</Text>
        </View>
        <View style={styles.statPill}>
          <Ionicons name="footsteps" size={14} color={VARCHLEARN_COLORS.primary} />
          <Text style={styles.statText}>{steps} steps</Text>
        </View>
      </View>
      <Animated.View style={shakeStyle}>
        <View style={[styles.mazeBoard, { width: board, height: board }]}>
          {trail.map((k) => {
            const [r, c] = k.split(',').map(Number);
            return <View key={k} style={{ position: 'absolute', left: c * cell, top: r * cell, width: cell, height: cell, backgroundColor: '#EDE9FE' }} />;
          })}
          <Text style={{ position: 'absolute', left: maze.goal.c * cell, top: maze.goal.r * cell, width: cell, height: cell, textAlign: 'center', textAlignVertical: 'center', lineHeight: cell, fontSize: cell * 0.62 }}>{goal}</Text>
          {maze.gems.map((g) =>
            gems.includes(`${g.r},${g.c}`) ? null : (
              <Text key={`${g.r}-${g.c}`} style={{ position: 'absolute', left: g.c * cell, top: g.r * cell, width: cell, height: cell, textAlign: 'center', lineHeight: cell, fontSize: cell * 0.42 }}>⭐</Text>
            )
          )}
          <Svg width={board} height={board} style={StyleSheet.absoluteFill} pointerEvents="none">
            {lines}
          </Svg>
          <Animated.View style={{ position: 'absolute', width: cell, height: cell, alignItems: 'center', justifyContent: 'center', transform: anim.getTranslateTransform() }} pointerEvents="none">
            <Text style={{ fontSize: cell * 0.6 }}>{player}</Text>
          </Animated.View>
        </View>
      </Animated.View>
      {!done ? (
        <View style={styles.dpad}>
          <View style={styles.dpadRow}>{pad('chevron-up', -1, 0, 'Move up')}</View>
          <View style={styles.dpadRow}>
            {pad('chevron-back', 0, -1, 'Move left')}
            <View style={{ width: 56 }} />
            {pad('chevron-forward', 0, 1, 'Move right')}
          </View>
          <View style={styles.dpadRow}>{pad('chevron-down', 1, 0, 'Move down')}</View>
        </View>
      ) : (
        <FeedbackPanel kind="correct" title="You made it!" text={`${gems.length} of ${maze.gems.length} stars in ${steps} steps.`} actionLabel="Continue" onAction={() => onComplete(1, 1)} />
      )}
      {bump > 2 && !done ? <Text style={styles.missingText}>Walls block the way. Try another direction.</Text> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Router: every game can be followed by the activity's own questions
// ---------------------------------------------------------------------------

const GAMES: Record<string, React.FC<GameProps>> = {
  'Diagram Detective': DiagramDetectiveGame,
  'Picture Memory Match': PictureMemoryMatchGame,
  'Pattern Recognition': PatternRecognitionGame,
  'Jigsaw Puzzle': JigsawPuzzleGame,
  'Visual Maze': VisualMazeGame,
  'Picture Sequence Challenge': PictureSequenceGame,
};

export const VisualGameRouter: React.FC<GameProps> = ({ activity, onComplete }) => {
  const Game = GAMES[activity.gameType] ?? PictureSequenceGame;
  const questions = activity.questions || [];
  const [stage, setStage] = useState<'game' | 'questions'>('game');
  const result = useRef({ c: 0, t: 0 });

  if (stage === 'game') {
    return (
      <Game
        activity={activity}
        onComplete={(c, t) => {
          if (questions.length === 0) return onComplete(c, t);
          result.current = { c, t };
          setStage('questions');
        }}
      />
    );
  }
  return (
    <View style={styles.box}>
      <Coach icon="help-circle" tint={VARCHLEARN_COLORS.primary} text="Great exploring! Now a quick check." />
      <QuestionSetRunner
        activity={activity}
        questions={questions}
        showContext={false}
        onComplete={(c, t) => onComplete(result.current.c + c, result.current.t + t)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  box: { gap: 14 },
  missingTitle: { fontSize: 16, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, textAlign: 'center' },
  missingText: { fontSize: 13.5, color: VARCHLEARN_COLORS.textSecondary, textAlign: 'center', marginTop: 4 },
  infoCard: { minHeight: 84, justifyContent: 'center' },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  infoEmoji: { fontSize: 38 },
  infoTitle: { fontSize: 17, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple },
  infoText: { fontSize: 14.5, lineHeight: 20, color: VARCHLEARN_COLORS.textPrimary, marginTop: 2 },
  infoHint: { textAlign: 'center', color: VARCHLEARN_COLORS.textMuted, fontWeight: '700' },
  clueLabel: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8, color: ACCENT },
  clueText: { fontSize: 18, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, marginTop: 4, lineHeight: 25 },
  statRow: { flexDirection: 'row', justifyContent: 'space-between' },
  statPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFFFFF', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1.5, borderColor: VARCHLEARN_COLORS.borderLavender },
  statText: { fontSize: 13, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple },
  memGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  memFace: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backfaceVisibility: 'hidden' },
  memHidden: { backgroundColor: VARCHLEARN_COLORS.primary, shadowColor: VARCHLEARN_COLORS.darkPurple, shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } },
  memShown: { borderWidth: 2.5, paddingHorizontal: 4 },
  memWord: { fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, textAlign: 'center' },
  timeline: { gap: 8 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: 2, borderStyle: 'dashed', borderColor: '#D8CCF2', backgroundColor: '#FBF9FF', paddingVertical: 8, paddingHorizontal: 10, minHeight: 52 },
  slotFilled: { borderStyle: 'solid', backgroundColor: '#FFFFFF', borderColor: VARCHLEARN_COLORS.borderLavender },
  slotWrong: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  slotRight: { borderColor: '#16A34A', backgroundColor: '#F0FDF4' },
  slotNum: { width: 26, height: 26, borderRadius: 13, backgroundColor: VARCHLEARN_COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  slotNumText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  slotEmoji: { fontSize: 26 },
  slotLabel: { flex: 1, fontSize: 15, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple },
  slotEmpty: { color: VARCHLEARN_COLORS.textMuted, fontWeight: '700' },
  pool: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  poolCard: { width: 104, alignItems: 'center', gap: 2, backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1.5, borderColor: VARCHLEARN_COLORS.borderLavender, paddingVertical: 10, paddingHorizontal: 6 },
  poolEmoji: { fontSize: 34 },
  poolLabel: { fontSize: 13.5, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, textAlign: 'center' },
  poolCaption: { fontSize: 11, color: VARCHLEARN_COLORS.textSecondary, textAlign: 'center' },
  patternRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 18 },
  patternCell: { alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#FBF9FF' },
  patternGap: { borderWidth: 2.5, borderStyle: 'dashed' },
  patternQ: { fontSize: 26, fontWeight: '900', color: ACCENT },
  optionRow: { flexDirection: 'row', gap: 12, justifyContent: 'center' },
  optionBtn: { flex: 1, maxWidth: 88, height: 84, borderRadius: 22, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: VARCHLEARN_COLORS.borderLavender },
  board: { alignSelf: 'center', borderRadius: 18, overflow: 'hidden', borderWidth: 2, borderColor: VARCHLEARN_COLORS.borderLavender, backgroundColor: '#FFFFFF' },
  tile: { overflow: 'hidden', borderWidth: 1.5, borderColor: '#FFFFFF' },
  tileSelected: { borderColor: VARCHLEARN_COLORS.primary, borderWidth: 4 },
  tileOk: { borderColor: '#16A34A', borderWidth: 2.5 },
  mazeBoard: { alignSelf: 'center', backgroundColor: '#FBF9FF', borderRadius: 6, overflow: 'visible' },
  dpad: { alignItems: 'center', gap: 6 },
  dpadRow: { flexDirection: 'row', gap: 6 },
  dpadBtn: { width: 62, height: 62, borderRadius: 20, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: VARCHLEARN_COLORS.borderLavender },
});
