import React, { useMemo, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActivityItem } from '../../../../../shared/types';
import { MODALITY_META, VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';
import { hashSeed, pickEmoji, seededRng, shuffled, shuffledDifferent } from '../../../../../shared/utils/visualEngine';
import { PrimaryButton } from '../PrimaryButton';
import { Card, Coach, Entrance, FeedbackPanel, MissingContent, StepProgress, Tappable, useShake } from '../ui/GameKit';
import { OrderingBoard } from './OrderingBoard';
import { readExperiment, readModelParts, readSorting } from './gameData';
import { getVisualData } from '../visual/visualData';

interface GameProps {
  activity: ActivityItem;
  onComplete: (correct: number, total: number) => void;
}

const ACCENT = MODALITY_META.kinesthetic.color;
const BUCKET_COLORS = ['#0EA5E9', '#F59E0B', '#10B981', '#EC4899', '#8B5CF6'];

// ---------------------------------------------------------------------------
// Model Builder: attach each part to the job it does
// ---------------------------------------------------------------------------

const ModelBuilderGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const parts = readModelParts(activity);
  const [selected, setSelected] = useState<string | null>(null);
  const [placed, setPlaced] = useState<string[]>([]);
  const [misses, setMisses] = useState(0);
  const [wrongSlot, setWrongSlot] = useState<string | null>(null);
  const { style: shakeStyle, shake } = useShake();
  const tray = useMemo(() => (parts ? shuffledDifferent(parts.map((p) => p.name), seededRng(hashSeed(activity.id))) : []), [parts, activity.id]);
  if (!parts) return <MissingContent what="model parts" />;

  const tapSlot = (name: string) => {
    if (placed.includes(name) || !selected) return;
    if (selected === name) {
      setPlaced([...placed, name]);
      setWrongSlot(null);
    } else {
      setMisses((m) => m + 1);
      setWrongSlot(name);
      shake();
    }
    setSelected(null);
  };
  const all = placed.length === parts.length;
  return (
    <View style={styles.box}>
      <Coach icon="construct" tint={ACCENT} text="Tap a part, then tap the job it does." />
      <StepProgress current={placed.length} total={parts.length} color={ACCENT} label={`${placed.length} of ${parts.length} built`} />
      <Animated.View style={[styles.bench, shakeStyle]}>
        {parts.map((p) => {
          const done = placed.includes(p.name);
          return (
            <Tappable key={p.name} onPress={() => tapSlot(p.name)} disabled={done} label={`Job: ${p.description}`} style={[styles.slot, !!selected && !done && styles.slotReady, done && styles.slotDone, wrongSlot === p.name && styles.slotWrong]}>
              {done ? <Text style={styles.slotEmoji}>{pickEmoji(p.name)}</Text> : <Ionicons name="ellipse-outline" size={26} color="#7CC7D6" />}
              <View style={{ flex: 1 }}>
                {done ? <Text style={styles.slotName}>{p.name}</Text> : null}
                <Text style={styles.slotDesc}>{p.description}</Text>
              </View>
              {done ? <Ionicons name="checkmark-circle" size={22} color="#16A34A" /> : null}
            </Tappable>
          );
        })}
      </Animated.View>
      <View style={styles.tray}>
        {tray.map((name) => (
          <Tappable key={name} disabled={placed.includes(name)} onPress={() => { setSelected(name); setWrongSlot(null); }} style={[styles.chip, selected === name && { borderColor: ACCENT, backgroundColor: ACCENT + '1A' }, placed.includes(name) && { opacity: 0.25 }]}>
            <Text style={styles.chipEmoji}>{pickEmoji(name)}</Text>
            <Text style={styles.chipText}>{name}</Text>
          </Tappable>
        ))}
      </View>
      {wrongSlot ? <FeedbackPanel kind="wrong" title="Not that one" text="Read the job again and pick another part." /> : null}
      {all ? <FeedbackPanel kind="correct" title="Model complete!" text={misses === 0 ? 'Every part fit the first time.' : `Built with ${misses} swap${misses > 1 ? 's' : ''}.`} actionLabel="Continue" onAction={() => onComplete(Math.max(0, parts.length - misses), parts.length)} /> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Object Sorting / Drag-and-Drop: sort each item into the right group
// ---------------------------------------------------------------------------

const SortingGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const data = readSorting(activity);
  const items = useMemo(() => (data ? shuffled(data.items, seededRng(hashSeed(activity.id))) : []), [data, activity.id]);
  const [i, setI] = useState(0);
  const [score, setScore] = useState(0);
  const [pick, setPick] = useState<string | null>(null);
  const { style: shakeStyle, shake } = useShake();
  if (!data) return <MissingContent what="items to sort" />;
  const item = items[i];
  const solved = pick === item.bucket;
  const choose = (b: string) => {
    if (solved) return;
    setPick(b);
    if (b === item.bucket) {
      if (!pick) setScore((s) => s + 1);
    } else shake();
  };
  const next = () => {
    if (i + 1 >= items.length) return onComplete(score, items.length);
    setI(i + 1);
    setPick(null);
  };
  return (
    <View style={styles.box}>
      <StepProgress current={i + (solved ? 1 : 0)} total={items.length} color={ACCENT} label={`Item ${i + 1} of ${items.length}`} />
      <Coach icon="funnel" tint={ACCENT} text="Which group does this belong to?" />
      <Animated.View style={shakeStyle}>
        <Entrance key={i}>
          <Card style={styles.itemCard}>
            <Text style={styles.itemText}>{item.text}</Text>
          </Card>
        </Entrance>
      </Animated.View>
      <View style={styles.buckets}>
        {data.buckets.map((b, k) => {
          const wrong = pick === b && b !== item.bucket;
          const right = solved && b === item.bucket;
          const color = BUCKET_COLORS[k % BUCKET_COLORS.length];
          return (
            <Tappable key={b} onPress={() => choose(b)} disabled={solved} style={[styles.bucket, { borderColor: color, backgroundColor: color + '18' }, wrong && { borderColor: '#DC2626', backgroundColor: '#FEF2F2' }, right && { borderColor: '#16A34A', backgroundColor: '#F0FDF4' }]}>
              <Text style={[styles.bucketText, { color: right ? '#15803D' : VARCHLEARN_COLORS.darkPurple }]}>{b}</Text>
            </Tappable>
          );
        })}
      </View>
      {pick && !solved ? <FeedbackPanel kind="wrong" title="Try another group" /> : null}
      {solved ? <FeedbackPanel kind="correct" title="Right group!" actionLabel={i + 1 >= items.length ? 'Finish' : 'Next item'} onAction={next} /> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Virtual Experiment / Mechanism Challenge: tune the controls, run the test
// ---------------------------------------------------------------------------

const ControlPanelGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const exp = readExperiment(activity);
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries((exp?.vars ?? []).map((v) => [v.name, v.initial])));
  const [runs, setRuns] = useState(0);
  const [ran, setRan] = useState(false);
  const { style: shakeStyle, shake } = useShake();
  if (!exp) return <MissingContent what="experiment controls" />;
  const balanced = exp.vars.every((v) => values[v.name] === v.optimal);
  const run = () => {
    setRan(true);
    setRuns((r) => r + 1);
    if (!balanced) shake();
  };
  const set = (name: string, v: number) => {
    setValues({ ...values, [name]: v });
    setRan(false);
  };
  return (
    <View style={styles.box}>
      <Coach icon="flask" tint={ACCENT} text={exp.goal || 'Adjust the controls, then run the test.'} />
      <Animated.View style={shakeStyle}>
        <Card style={styles.lab}>
          <Text style={styles.labEmoji}>{!ran ? '🧪' : balanced ? '🌟' : '⚠️'}</Text>
          <Text style={styles.labText}>{!ran ? 'Ready to test' : balanced ? 'Perfectly balanced!' : 'Not balanced yet'}</Text>
        </Card>
      </Animated.View>
      {exp.vars.map((v) => {
        const cur = values[v.name];
        const status = !ran ? null : cur === v.optimal ? 'ok' : cur < v.optimal ? 'low' : 'high';
        return (
          <Card key={v.name} style={{ gap: 8 }}>
            <View style={styles.varHead}>
              <Text style={styles.varLabel}>{v.label}</Text>
              <Text style={styles.varValue}>{cur}{v.unit ? ` ${v.unit}` : ''}</Text>
            </View>
            <View style={styles.stepper}>
              <Tappable disabled={cur <= v.min} onPress={() => set(v.name, cur - 1)} style={[styles.stepBtn, cur <= v.min && { opacity: 0.3 }]} label={`Decrease ${v.label}`}>
                <Ionicons name="remove" size={22} color={VARCHLEARN_COLORS.primary} />
              </Tappable>
              <View style={styles.dots}>
                {Array.from({ length: v.max - v.min + 1 }, (_, k) => v.min + k).map((n) => (
                  <View key={n} style={[styles.dot, n <= cur && { backgroundColor: ACCENT }]} />
                ))}
              </View>
              <Tappable disabled={cur >= v.max} onPress={() => set(v.name, cur + 1)} style={[styles.stepBtn, cur >= v.max && { opacity: 0.3 }]} label={`Increase ${v.label}`}>
                <Ionicons name="add" size={22} color={VARCHLEARN_COLORS.primary} />
              </Tappable>
            </View>
            {status ? (
              <Text style={[styles.varNote, { color: status === 'ok' ? '#15803D' : '#B45309' }]}>
                {status === 'ok' ? '✓ Just right.' : status === 'low' ? '↑ Too low.' : '↓ Too high.'} {v.explanation}
              </Text>
            ) : null}
          </Card>
        );
      })}
      {ran && balanced ? (
        <FeedbackPanel kind="correct" title="Experiment complete!" text={runs === 1 ? 'You got it on the first run.' : `You found the right settings in ${runs} runs.`} actionLabel="Continue" onAction={() => onComplete(1, 1)} />
      ) : (
        <PrimaryButton title="Run the test" onPress={run} />
      )}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Build in Order
// ---------------------------------------------------------------------------

const BuildInOrderGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const data = useMemo(() => getVisualData(activity), [activity]);
  if (data.items.length < 3) return <MissingContent what="steps" />;
  return <OrderingBoard items={data.items} seed={activity.id} accent={ACCENT} coach="Put the steps in the order they happen." onComplete={onComplete} />;
};

/** Routes by the content the activity carries first, then by its game type. */
export const KinestheticGameRouter: React.FC<GameProps> = (props) => {
  const a = props.activity;
  const li: any = a.customization?.learningInput || {};
  if (a.gameType === 'Build in Order') return <BuildInOrderGame {...props} />;
  if (a.gameType === 'Virtual Experiment' || a.gameType === 'Mechanism Challenge') return <ControlPanelGame {...props} />;
  if (a.gameType === 'Object Sorting' || (a.gameType === 'Drag-and-Drop Challenge' && li.sorting)) return <SortingGame {...props} />;
  return <ModelBuilderGame {...props} />;
};

const styles = StyleSheet.create({
  box: { gap: 14 },
  bench: { gap: 10 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, borderWidth: 2, borderStyle: 'dashed', borderColor: '#A7E3F0', backgroundColor: '#F2FBFD', padding: 12, minHeight: 64 },
  slotReady: { borderColor: ACCENT },
  slotDone: { borderStyle: 'solid', borderColor: '#16A34A', backgroundColor: '#F0FDF4' },
  slotWrong: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  slotEmoji: { fontSize: 28 },
  slotName: { fontSize: 15.5, fontWeight: '900', color: VARCHLEARN_COLORS.darkPurple },
  slotDesc: { fontSize: 14.5, fontWeight: '600', color: VARCHLEARN_COLORS.textPrimary, lineHeight: 20 },
  tray: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: VARCHLEARN_COLORS.borderLavender },
  chipEmoji: { fontSize: 20 },
  chipText: { fontSize: 15.5, fontWeight: '800', color: VARCHLEARN_COLORS.textPrimary },
  itemCard: { alignItems: 'center', paddingVertical: 30 },
  itemText: { fontSize: 26, fontWeight: '900', color: VARCHLEARN_COLORS.darkPurple, textAlign: 'center' },
  buckets: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  bucket: { flexGrow: 1, flexBasis: '30%', minHeight: 64, borderRadius: 20, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  bucketText: { fontSize: 17, fontWeight: '900' },
  lab: { alignItems: 'center', paddingVertical: 18 },
  labEmoji: { fontSize: 44 },
  labText: { fontSize: 16, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, marginTop: 4 },
  varHead: { flexDirection: 'row', justifyContent: 'space-between' },
  varLabel: { fontSize: 16, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple },
  varValue: { fontSize: 16, fontWeight: '900', color: ACCENT },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepBtn: { width: 46, height: 46, borderRadius: 16, backgroundColor: VARCHLEARN_COLORS.lightLavender, alignItems: 'center', justifyContent: 'center' },
  dots: { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 8 },
  dot: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#E5E7EB' },
  varNote: { fontSize: 13.5, fontWeight: '700', lineHeight: 19 },
});
