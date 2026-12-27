import React, { useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActivityItem } from '../../../../../shared/types';
import { MODALITY_META, VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';
import { AudioPlayerBar } from './AudioPlayerBar';
import { QuestionSetRunner } from './QuestionSetRunner';
import { readSoundSequence, readTranscript } from './gameData';
import { Card, Coach, FeedbackPanel, MissingContent, StepProgress, Tappable, useShake } from '../ui/GameKit';

interface GameProps {
  activity: ActivityItem;
  onComplete: (correct: number, total: number) => void;
}

const ACCENT = MODALITY_META.auditory.color;
const PAD_COLORS = ['#3B82F6', '#8B5CF6', '#EC4899', '#14B8A6', '#F59E0B'];

/** Sound Sequence & Rhythm Detective: listen, then tap the sounds back in the same order. */
const SoundSequenceGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const data = readSoundSequence(activity);
  const [tapped, setTapped] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [firstScore, setFirstScore] = useState<number | null>(null);
  const [result, setResult] = useState<'idle' | 'wrong' | 'right'>('idle');
  const { style: shakeStyle, shake } = useShake();
  if (!data) return <MissingContent what="sounds" />;
  const isRhythm = activity.gameType === 'Rhythm Detective';
  const n = data.target.length;

  const tap = (cue: string) => {
    if (result === 'right' || tapped.length >= n) return;
    const next = [...tapped, cue];
    setTapped(next);
    if (next.length === n) {
      const right = next.filter((v, i) => v === data.target[i]).length;
      if (firstScore === null) setFirstScore(right);
      if (right === n) setResult('right');
      else {
        setResult('wrong');
        shake();
      }
    }
  };
  const retry = () => {
    setTapped([]);
    setResult('idle');
    setAttempt((a) => a + 1);
  };

  return (
    <View style={styles.box}>
      <Coach icon="headset" tint={ACCENT} text={isRhythm ? 'Listen to the beat, then tap it back.' : 'Listen to the tones, then tap them in order.'} />
      <AudioPlayerBar transcript={data.transcript} label={isRhythm ? 'Hear the rhythm' : 'Hear the tones'} />
      <StepProgress current={tapped.length} total={n} color={ACCENT} label={`${tapped.length} of ${n} tapped`} />
      <Animated.View style={[styles.slots, shakeStyle]}>
        {data.target.map((_, i) => {
          const val = tapped[i];
          const ok = result !== 'idle' && val === data.target[i];
          const bad = result === "wrong" && !!val && val !== data.target[i];
          return (
            <View key={i} style={[styles.slot, !!val && styles.slotFilled, ok && styles.slotOk, bad && styles.slotBad]}>
              <Text style={styles.slotText}>{val ?? i + 1}</Text>
            </View>
          );
        })}
      </Animated.View>
      <View style={styles.pads}>
        {data.cues.map((cue, i) => (
          <Tappable key={cue} onPress={() => tap(cue)} disabled={result !== 'idle'} style={[styles.pad, { backgroundColor: PAD_COLORS[i % PAD_COLORS.length] }]} label={`Tap ${cue}`}>
            <Ionicons name={isRhythm ? 'musical-notes' : 'volume-high'} size={22} color="#FFFFFF" />
            <Text style={styles.padText}>{cue}</Text>
          </Tappable>
        ))}
      </View>
      {result === 'wrong' ? (
        <FeedbackPanel kind="wrong" title="Not quite" text="Listen once more, then try again." actionLabel="Try again" onAction={retry} />
      ) : null}
      {result === 'right' ? (
        <FeedbackPanel kind="correct" title="You heard it perfectly!" text={data.target.join('  →  ')} actionLabel="Continue" onAction={() => onComplete(attempt === 0 ? n : firstScore ?? 0, n)} />
      ) : null}
    </View>
  );
};

/** Audio Quiz, Sound Detective, Listen and Recall, Story Explorer: listen, then answer. */
const ListeningQuizGame: React.FC<GameProps> = ({ activity, onComplete }) => {
  const transcript = readTranscript(activity);
  const questions = activity.questions || [];
  if (!transcript || questions.length === 0) return <MissingContent what="audio or questions" />;
  return (
    <View style={styles.box}>
      <Coach icon="ear" tint={ACCENT} text="Press play and listen closely. Then answer." />
      <QuestionSetRunner activity={activity} questions={questions} onComplete={onComplete} />
    </View>
  );
};

export const AuditoryGameRouter: React.FC<GameProps> = (props) => {
  if (props.activity.gameType === 'Sound Sequence' || props.activity.gameType === 'Rhythm Detective') {
    return <SoundSequenceGame {...props} />;
  }
  return <ListeningQuizGame {...props} />;
};

const styles = StyleSheet.create({
  box: { gap: 14 },
  slots: { flexDirection: 'row', gap: 8, justifyContent: 'center' },
  slot: { flex: 1, maxWidth: 80, height: 56, borderRadius: 16, borderWidth: 2, borderStyle: 'dashed', borderColor: '#BFD6FB', alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4F8FF' },
  slotFilled: { borderStyle: 'solid', backgroundColor: '#FFFFFF', borderColor: ACCENT },
  slotOk: { borderColor: '#16A34A', backgroundColor: '#F0FDF4' },
  slotBad: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  slotText: { fontSize: 15, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple },
  pads: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  pad: { minWidth: 96, paddingVertical: 18, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', gap: 6, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  padText: { color: '#FFFFFF', fontWeight: '800', fontSize: 16 },
});
