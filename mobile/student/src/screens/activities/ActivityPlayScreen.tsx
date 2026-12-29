import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MODALITY_META, VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';
import { calculateExpectedTimeSeconds, formatCountdownMMSS } from '../../../../../shared/utils/performanceScoring';
import { useStudentData } from '../../context/StudentDataContext';
import { MascotAvatar } from '../../components/MascotAvatar';
import { QuestionSetRunner } from '../../components/games/QuestionSetRunner';
import { ActivityRendererDispatcher } from '../../components/renderers/ActivityRendererRegistry';
import { VisualGameRouter } from '../../components/games/VisualGames';
import { AuditoryGameRouter } from '../../components/games/AuditoryGames';
import { ReadWriteGameRouter } from '../../components/games/ReadWriteGames';
import { KinestheticGameRouter } from '../../components/games/KinestheticGames';
import { RootStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'ActivityPlay'>;

export const ActivityPlayScreen: React.FC<Props> = ({ route, navigation }) => {
  const { activity, pathNodeId } = route.params;
  const { completeNode } = useStudentData();
  const meta = MODALITY_META[activity.modality];

  const totalQuestions = Math.max(1, activity.questions?.length || 1);
  const expectedTimeSec = useMemo(
    () => calculateExpectedTimeSeconds(totalQuestions, activity.estimatedMinutes),
    [totalQuestions, activity.estimatedMinutes]
  );
  const [remainingSeconds, setRemainingSeconds] = useState(expectedTimeSec);
  const startTimeRef = useRef<number>(Date.now());
  const finishedRef = useRef<boolean>(false);

  const handleComplete = async (correctCount: number, totalCount: number) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const earnedStars = activity.starReward;
    if (pathNodeId) {
      await completeNode(pathNodeId, earnedStars);
    }
    navigation.replace('ActivityComplete', {
      activity,
      correctCount,
      totalCount: Math.max(totalCount, activity.questions?.length || totalCount),
      earnedStars,
      pathNodeId,
    });
  };

  useEffect(() => {
    startTimeRef.current = Date.now();
    finishedRef.current = false;
    setRemainingSeconds(expectedTimeSec);
  }, [activity.id, expectedTimeSec]);

  useEffect(() => {
    if (finishedRef.current) return;
    if (remainingSeconds <= 0) {
      handleComplete(0, totalQuestions);
      return;
    }
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSeconds]);

  const renderInteractive = () => {
    if (activity.customization?.activitySpec) {
      return <ActivityRendererDispatcher activity={activity} onComplete={handleComplete} />;
    }
    if (activity.category === 'question_sets' && activity.questions) {
      return <QuestionSetRunner activity={activity} questions={activity.questions} onComplete={handleComplete} />;
    }
    switch (activity.modality) {
      case 'visual':
        return <VisualGameRouter activity={activity} onComplete={handleComplete} />;
      case 'auditory':
        return <AuditoryGameRouter activity={activity} onComplete={handleComplete} />;
      case 'read_write':
        return <ReadWriteGameRouter activity={activity} onComplete={handleComplete} />;
      case 'kinesthetic':
        return <KinestheticGameRouter activity={activity} onComplete={handleComplete} />;
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="close" size={22} color={VARCHLEARN_COLORS.darkPurple} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {activity.name}
        </Text>
        <View
          style={[
            styles.timerBadge,
            remainingSeconds <= 30 && styles.timerBadgeUrgent,
          ]}
        >
          <Ionicons
            name="time-outline"
            size={14}
            color={remainingSeconds <= 30 ? '#B91C1C' : VARCHLEARN_COLORS.primary}
          />
          <Text
            style={[
              styles.timerText,
              remainingSeconds <= 30 && { color: '#B91C1C' },
            ]}
          >
            {formatCountdownMMSS(remainingSeconds)}
          </Text>
        </View>
        <MascotAvatar mascotId={meta.mascotId} expression="curious" size={40} />
      </View>

      {renderInteractive()}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: VARCHLEARN_COLORS.lavenderTint },
  content: { padding: 18, paddingTop: 48, paddingBottom: 36, gap: 16 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: 16.5,
    fontWeight: '800',
    color: VARCHLEARN_COLORS.darkPurple,
    textAlign: 'center',
  },
  timerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: VARCHLEARN_COLORS.borderLavender,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
  },
  timerBadgeUrgent: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  timerText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: VARCHLEARN_COLORS.primary,
  },
});
