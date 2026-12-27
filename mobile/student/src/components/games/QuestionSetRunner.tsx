import React, { useMemo, useState } from 'react';
import { Animated, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActivityItem, QuestionItem } from '../../../../../shared/types';
import { MODALITY_META, VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';
import { pickEmoji } from '../../../../../shared/utils/visualEngine';
import { resolveDiagram } from '../../../../../shared/utils/illustrations';
import { PrimaryButton } from '../PrimaryButton';
import { AudioPlayerBar } from './AudioPlayerBar';
import { Card, Entrance, FeedbackPanel, StepProgress, Tappable, useShake } from '../ui/GameKit';
import { DiagramCanvas } from '../visual/DiagramCanvas';
import { getVisualData } from '../visual/visualData';

interface QuestionSetRunnerProps {
  activity?: ActivityItem;
  questions: QuestionItem[];
  onComplete: (correctCount: number, totalCount: number) => void;
  /** show the modality's study material (diagram / audio / passage) above the questions */
  showContext?: boolean;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

/**
 * Assessment questions may carry a context paragraph (narration, passage or picture description) stored ahead of
 * the question and separated by a blank line.
 */
function splitPrompt(prompt: string): { context?: string; question: string } {
  const parts = prompt.split(/\n\s*\n/);
  if (parts.length > 1) return { context: parts.slice(0, -1).join('\n\n').trim(), question: parts[parts.length - 1].trim() };
  return { question: prompt };
}

export const QuestionSetRunner: React.FC<QuestionSetRunnerProps> = ({ activity, questions, onComplete, showContext = true }) => {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const { width } = useWindowDimensions();
  const { style: shakeStyle, shake } = useShake();

  const q = questions[index];
  const meta = activity ? MODALITY_META[activity.modality] : undefined;
  const accent = meta?.color ?? VARCHLEARN_COLORS.primary;
  const { context, question } = useMemo(() => splitPrompt(q?.prompt ?? ''), [q?.prompt]);
  if (!q) return null;

  const exp = activity?.customization?.learningExperience as any;
  const learningInput = activity?.customization?.learningInput;
  const isCorrect = selected === q.correctIndex;

  const handleCheck = () => {
    if (selected === null) return;
    setChecked(true);
    if (isCorrect) {
      setCorrectCount((c) => c + 1);
      setStreak((s) => s + 1);
    } else {
      setStreak(0);
      shake();
    }
  };

  const handleNext = () => {
    if (index + 1 < questions.length) {
      setIndex(index + 1);
      setSelected(null);
      setChecked(false);
    } else {
      onComplete(correctCount, questions.length);
    }
  };

  const renderStudyMaterial = () => {
    if (!activity || !showContext) return null;

    if (activity.modality === 'auditory') {
      const script = exp?.narrationScript || learningInput?.audioTranscript;
      if (!script) return null;
      const segments = exp?.segments || learningInput?.audioSegments || [];
      return (
        <Card style={{ borderColor: accent + '55', backgroundColor: meta?.bgColor }}>
          <AudioPlayerBar transcript={script} label={`${activity.topic} audio`} segments={segments} />
        </Card>
      );
    }

    if (activity.modality === 'visual') {
      const data = getVisualData(activity);
      const nodes = data.parts.length >= 2 ? data.parts : data.items.map((i) => ({ id: i.id, label: i.label, description: i.caption || '', emoji: i.emoji }));
      if (nodes.length >= 2 && (data.parts.length >= 2 || resolveDiagram(`${activity.topic} ${data.title}`, nodes, []).illustration)) {
        const size = Math.min(width - 68, 330);
        return (
          <Entrance>
            <Card style={{ alignItems: 'center', gap: 8 }}>
              <Text style={styles.materialTitle}>{data.title}</Text>
              <DiagramCanvas nodes={nodes} edges={data.edges} topic={`${activity.topic} ${data.title}`} size={size} />
            </Card>
          </Entrance>
        );
      }
      if (data.items.length >= 2) {
        return (
          <Card>
            <Text style={styles.materialTitle}>Picture clues</Text>
            <View style={styles.clueRow}>
              {data.items.slice(0, 5).map((it) => (
                <View key={it.id} style={styles.clueChip}>
                  <Text style={styles.clueEmoji}>{it.emoji}</Text>
                  <Text style={styles.clueLabel} numberOfLines={1}>{it.label}</Text>
                </View>
              ))}
            </View>
          </Card>
        );
      }
      return null;
    }

    if (activity.modality === 'read_write') {
      const passage = exp?.structuredPassage || learningInput?.readingPassage;
      if (!passage) return null;
      return (
        <Card style={{ borderColor: accent + '55' }}>
          <View style={styles.materialHead}>
            <Ionicons name="book" size={16} color={accent} />
            <Text style={[styles.materialTitle, { color: accent }]}>{exp?.passageTitle || 'Read first'}</Text>
          </View>
          <Text style={styles.passage}>{passage}</Text>
        </Card>
      );
    }

    if (activity.modality === 'kinesthetic') {
      const steps = exp?.processSteps || [];
      const parts: string[] = learningInput?.interactiveModelParts || [];
      if (steps.length === 0 && parts.length === 0) return null;
      return (
        <Card style={{ borderColor: accent + '55' }}>
          <View style={styles.materialHead}>
            <Ionicons name="construct" size={16} color={accent} />
            <Text style={[styles.materialTitle, { color: accent }]}>{exp?.scenario ? 'The setup' : 'What you are working with'}</Text>
          </View>
          {exp?.scenario ? <Text style={styles.passage}>{exp.scenario}</Text> : null}
          <View style={styles.clueRow}>
            {(steps.length ? steps.map((s: any) => s.label) : parts).map((label: string, i: number) => (
              <View key={i} style={styles.clueChip}>
                <Text style={styles.clueEmoji}>{pickEmoji(label, undefined, i)}</Text>
                <Text style={styles.clueLabel} numberOfLines={1}>{label}</Text>
              </View>
            ))}
          </View>
        </Card>
      );
    }
    return null;
  };

  return (
    <View style={styles.container}>
      {index === 0 ? renderStudyMaterial() : null}

      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <StepProgress current={index + (checked ? 1 : 0)} total={questions.length} color={accent} label={`Question ${index + 1} of ${questions.length}`} />
        </View>
        {streak >= 2 ? (
          <Entrance key={streak}>
            <View style={styles.streak}>
              <Text style={styles.streakText}>🔥 {streak}</Text>
            </View>
          </Entrance>
        ) : null}
      </View>

      <Entrance key={`q-${index}`}>
        <Animated.View style={shakeStyle}>
          <Card style={{ gap: 10 }}>
            {context ? (
              <View style={[styles.contextBox, { borderLeftColor: accent, backgroundColor: (meta?.bgColor ?? '#F3EEFC') }]}>
                <Text style={styles.contextText}>{context}</Text>
              </View>
            ) : null}
            <Text style={styles.prompt}>{question}</Text>
            {q.hint && !checked ? (
              <View style={styles.hintRow}>
                <Ionicons name="bulb-outline" size={15} color={VARCHLEARN_COLORS.primary} />
                <Text style={styles.hint}>{q.hint}</Text>
              </View>
            ) : null}
          </Card>
        </Animated.View>
      </Entrance>

      <View style={styles.options}>
        {q.options.map((opt, i) => {
          const isSelected = selected === i;
          const right = checked && i === q.correctIndex;
          const wrong = checked && isSelected && i !== q.correctIndex;
          return (
            <Tappable
              key={`${index}-${i}`}
              disabled={checked}
              onPress={() => setSelected(i)}
              label={`Answer ${LETTERS[i]}: ${opt}`}
              style={[styles.optionBtn, isSelected && { borderColor: accent, backgroundColor: accent + '14' }, right && styles.optionCorrect, wrong && styles.optionWrong, checked && !right && !wrong && { opacity: 0.55 }]}
            >
              <View style={[styles.letter, isSelected && { backgroundColor: accent }, right && { backgroundColor: '#16A34A' }, wrong && { backgroundColor: '#DC2626' }]}>
                {right ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : wrong ? <Ionicons name="close" size={16} color="#FFFFFF" /> : <Text style={[styles.letterText, isSelected && { color: '#FFFFFF' }]}>{LETTERS[i]}</Text>}
              </View>
              <Text style={styles.optionText}>{opt}</Text>
            </Tappable>
          );
        })}
      </View>

      {checked ? (
        <FeedbackPanel
          kind={isCorrect ? 'correct' : 'wrong'}
          title={isCorrect ? (streak >= 3 ? `Brilliant! ${streak} in a row` : 'Correct!') : 'Not quite'}
          text={q.explanation || (isCorrect ? undefined : `The answer is "${q.options[q.correctIndex]}".`)}
          actionLabel={index + 1 < questions.length ? 'Next question' : 'See my result'}
          onAction={handleNext}
        />
      ) : (
        <PrimaryButton title="Check answer" disabled={selected === null} onPress={handleCheck} />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { gap: 14 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  streak: { backgroundColor: '#FFF1E0', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  streakText: { fontSize: 14, fontWeight: '800', color: '#C2410C' },
  materialHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  materialTitle: { fontSize: 14.5, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple },
  passage: { fontSize: 15, lineHeight: 23, color: VARCHLEARN_COLORS.textPrimary },
  clueRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  clueChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F6F1FF', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  clueEmoji: { fontSize: 18 },
  clueLabel: { fontSize: 13, fontWeight: '700', color: VARCHLEARN_COLORS.darkPurple, maxWidth: 120 },
  contextBox: { borderLeftWidth: 4, borderRadius: 10, padding: 10 },
  contextText: { fontSize: 14.5, lineHeight: 21, color: VARCHLEARN_COLORS.textPrimary, fontStyle: 'italic' },
  prompt: { fontSize: 18, fontWeight: '800', color: VARCHLEARN_COLORS.textPrimary, lineHeight: 26 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hint: { flex: 1, fontSize: 13.5, color: VARCHLEARN_COLORS.primary, fontWeight: '600' },
  options: { gap: 10 },
  optionBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 2, borderColor: VARCHLEARN_COLORS.borderLavender, paddingVertical: 12, paddingHorizontal: 12 },
  optionCorrect: { borderColor: '#16A34A', backgroundColor: '#F0FDF4' },
  optionWrong: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  letter: { width: 30, height: 30, borderRadius: 15, backgroundColor: VARCHLEARN_COLORS.lightLavender, alignItems: 'center', justifyContent: 'center' },
  letterText: { fontSize: 14, fontWeight: '800', color: VARCHLEARN_COLORS.primary },
  optionText: { flex: 1, fontSize: 16, fontWeight: '600', color: VARCHLEARN_COLORS.textPrimary, lineHeight: 22 },
});
