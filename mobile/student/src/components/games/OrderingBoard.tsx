import React, { useMemo, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';
import { hashSeed, seededRng, shuffledDifferent } from '../../../../../shared/utils/visualEngine';
import { Coach, FeedbackPanel, StepProgress, Tappable, useShake } from '../ui/GameKit';

export interface OrderingItem {
  id: string;
  label: string;
  emoji: string;
  caption?: string;
}

/**
 * Put the cards in the right order. Used for picture sequences and "build in order" processes.
 * Scoring: the number of steps that were right the first time every card was placed.
 */
export const OrderingBoard: React.FC<{
  /** items in their TRUE order */
  items: OrderingItem[];
  coach: string;
  seed: string;
  accent: string;
  onComplete: (correct: number, total: number) => void;
}> = ({ items, coach, seed, accent, onComplete }) => {
  const truth = items.slice(0, 6);
  const pool = useMemo(() => shuffledDifferent(truth.map((t) => t.id), seededRng(hashSeed(seed))), [truth, seed]);
  const [placed, setPlaced] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [firstScore, setFirstScore] = useState<number | null>(null);
  const { style: shakeStyle, shake } = useShake();

  const byId = new Map(truth.map((t) => [t.id, t]));
  const n = truth.length;
  const correctAt = (i: number) => placed[i] === truth[i].id;
  const solved = checked && truth.every((_, i) => correctAt(i));

  const place = (id: string) => {
    if (solved || placed.includes(id)) return;
    const next = [...placed, id];
    setPlaced(next);
    setChecked(false);
    if (next.length === n) {
      const right = next.filter((p, i) => p === truth[i].id).length;
      setChecked(true);
      setAttempts((a) => a + 1);
      if (firstScore === null) setFirstScore(right);
      if (right !== n) shake();
    }
  };
  const remove = (index: number) => {
    if (solved) return;
    setPlaced(placed.filter((_, i) => i !== index));
    setChecked(false);
  };

  return (
    <View style={styles.box}>
      <Coach icon="git-compare" tint={accent} text={coach} />
      <StepProgress current={placed.length} total={n} color={accent} label={`${placed.length} of ${n} placed`} />
      <Animated.View style={[styles.timeline, shakeStyle]}>
        {truth.map((_, i) => {
          const item = placed[i] ? byId.get(placed[i]) : undefined;
          const wrong = checked && !!item && !correctAt(i);
          const right = checked && !!item && correctAt(i);
          return (
            <Tappable key={i} onPress={() => (item ? remove(i) : undefined)} disabled={!item || solved} style={[styles.slot, item && styles.slotFilled, wrong && styles.slotWrong, right && styles.slotRight]} label={item ? `Step ${i + 1}: ${item.label}` : `Empty step ${i + 1}`}>
              <View style={[styles.slotNum, right && { backgroundColor: '#16A34A' }, wrong && { backgroundColor: '#DC2626' }]}>
                <Text style={styles.slotNumText}>{i + 1}</Text>
              </View>
              {item ? (
                <>
                  <Text style={styles.slotEmoji}>{item.emoji}</Text>
                  <Text style={styles.slotLabel} numberOfLines={1}>{item.label}</Text>
                  {!solved ? <Ionicons name="close-circle" size={18} color="#B9A5E6" /> : null}
                </>
              ) : (
                <Text style={styles.slotEmpty}>Step {i + 1}</Text>
              )}
            </Tappable>
          );
        })}
      </Animated.View>

      <View style={styles.pool}>
        {pool.map((id) => {
          const item = byId.get(id)!;
          const used = placed.includes(id);
          return (
            <Tappable key={id} onPress={() => place(id)} disabled={used || solved} style={[styles.poolCard, used && { opacity: 0.25 }]} label={item.label}>
              <Text style={styles.poolEmoji}>{item.emoji}</Text>
              <Text style={styles.poolLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{item.label}</Text>
              {item.caption ? <Text style={styles.poolCaption} numberOfLines={2}>{item.caption}</Text> : null}
            </Tappable>
          );
        })}
      </View>

      {checked && !solved ? <FeedbackPanel kind="wrong" title="Almost!" text="Tap a red step to take it back, then try a different order." /> : null}
      {solved ? (
        <FeedbackPanel
          kind="correct"
          title="Perfect order!"
          text={truth.map((t) => t.label).join('  →  ')}
          actionLabel="Continue"
          onAction={() => onComplete(attempts <= 1 ? n : firstScore ?? 0, n)}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  box: { gap: 14 },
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
  poolCard: { width: 108, alignItems: 'center', gap: 2, backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1.5, borderColor: VARCHLEARN_COLORS.borderLavender, paddingVertical: 10, paddingHorizontal: 6 },
  poolEmoji: { fontSize: 34 },
  poolLabel: { fontSize: 13.5, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, textAlign: 'center' },
  poolCaption: { fontSize: 11, color: VARCHLEARN_COLORS.textSecondary, textAlign: 'center' },
});
