import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';

const native = Platform.OS !== 'web';

/** Fades and lifts its children in on mount. */
export const Entrance: React.FC<{ delay?: number; style?: StyleProp<ViewStyle>; children: React.ReactNode }> = ({
  delay = 0,
  style,
  children,
}) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 320, delay, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [delay, v]);
  return (
    <Animated.View
      style={[
        style,
        { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
};

const LAYOUT_KEYS = new Set([
  'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
  'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical', 'position', 'left', 'right', 'top', 'bottom',
]);

/** Pressable with a springy press-down. Layout styles go on the pressable itself so it sizes correctly in rows and grids. */
export const Tappable: React.FC<{
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  label?: string;
  /** let the pressable share a row equally (flex: 1) */
  flex?: boolean;
}> = ({ onPress, disabled, style, children, label, flex }) => {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (value: number) =>
    Animated.spring(scale, { toValue: value, speed: 40, bounciness: 6, useNativeDriver: native }).start();
  const flat = (StyleSheet.flatten(style) || {}) as Record<string, unknown>;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = {};
  Object.keys(flat).forEach((k) => (LAYOUT_KEYS.has(k) ? (outer[k] = flat[k]) : (inner[k] = flat[k])));
  return (
    <Pressable
      style={[outer as ViewStyle, flex ? { flex: 1, maxWidth: 88 } : null]}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => to(0.96)}
      onPressOut={() => to(1)}
    >
      <Animated.View style={[inner as ViewStyle, { flexGrow: 1, transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
};

/** Returns an animated style and a trigger for a quick "no" shake. */
export function useShake() {
  const x = useRef(new Animated.Value(0)).current;
  const shake = () => {
    x.setValue(0);
    Animated.sequence([
      Animated.timing(x, { toValue: 8, duration: 60, useNativeDriver: native }),
      Animated.timing(x, { toValue: -8, duration: 60, useNativeDriver: native }),
      Animated.timing(x, { toValue: 5, duration: 50, useNativeDriver: native }),
      Animated.timing(x, { toValue: 0, duration: 50, useNativeDriver: native }),
    ]).start();
  };
  return { style: { transform: [{ translateX: x }] }, shake };
}

/** Looping soft pulse, used to draw the eye to what can be tapped. */
export function usePulse(active = true) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      v.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
        Animated.timing(v, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, v]);
  return v;
}

/** Slim progress bar with a "2 of 5" label. */
export const StepProgress: React.FC<{ current: number; total: number; color?: string; label?: string }> = ({
  current,
  total,
  color = VARCHLEARN_COLORS.primary,
  label,
}) => {
  const pct = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
  const w = useRef(new Animated.Value(pct)).current;
  useEffect(() => {
    Animated.timing(w, { toValue: pct, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [pct, w]);
  return (
    <View style={kit.progressWrap}>
      <View style={kit.progressTrack}>
        <Animated.View
          style={[kit.progressFill, { backgroundColor: color, width: w.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
        />
      </View>
      <Text style={kit.progressLabel}>{label ?? `${Math.min(current, total)} of ${total}`}</Text>
    </View>
  );
};

/** One-line coaching message shown above a game. */
export const Coach: React.FC<{ text: string; icon?: keyof typeof Ionicons.glyphMap; tint?: string }> = ({
  text,
  icon = 'bulb',
  tint = VARCHLEARN_COLORS.primary,
}) => (
  <View style={[kit.coach, { borderColor: tint + '55', backgroundColor: tint + '14' }]}>
    <Ionicons name={icon} size={18} color={tint} />
    <Text style={[kit.coachText, { color: VARCHLEARN_COLORS.textPrimary }]}>{text}</Text>
  </View>
);

/** Feedback card that slides in after an answer. */
export const FeedbackPanel: React.FC<{
  kind: 'correct' | 'wrong' | 'info';
  title: string;
  text?: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ kind, title, text, actionLabel, onAction }) => {
  const palette =
    kind === 'correct'
      ? { bg: VARCHLEARN_COLORS.successBg, fg: '#15803D', icon: 'checkmark-circle' as const }
      : kind === 'wrong'
      ? { bg: VARCHLEARN_COLORS.dangerBg, fg: '#B91C1C', icon: 'close-circle' as const }
      : { bg: VARCHLEARN_COLORS.infoBg, fg: '#1D4ED8', icon: 'information-circle' as const };
  return (
    <Entrance>
      <View style={[kit.feedback, { backgroundColor: palette.bg, borderColor: palette.fg + '44' }]}>
        <View style={kit.feedbackHead}>
          <Ionicons name={palette.icon} size={24} color={palette.fg} />
          <Text style={[kit.feedbackTitle, { color: palette.fg }]}>{title}</Text>
        </View>
        {text ? <Text style={kit.feedbackText}>{text}</Text> : null}
        {actionLabel && onAction ? (
          <Tappable onPress={onAction} style={[kit.feedbackBtn, { backgroundColor: palette.fg }]}>
            <Text style={kit.feedbackBtnText}>{actionLabel}</Text>
          </Tappable>
        ) : null}
      </View>
    </Entrance>
  );
};

/** Shown when an activity lacks the content its game needs. Games never invent lesson content. */
export const MissingContent: React.FC<{ what?: string }> = ({ what = 'content' }) => (
  <View style={kit.card}>
    <Text style={{ fontSize: 16, fontWeight: '800', color: VARCHLEARN_COLORS.darkPurple, textAlign: 'center' }}>This activity is missing its {what}</Text>
    <Text style={{ fontSize: 13.5, color: VARCHLEARN_COLORS.textSecondary, textAlign: 'center', marginTop: 6 }}>
      Please tell your teacher, and try another activity for now.
    </Text>
  </View>
);

export const Card: React.FC<{ style?: StyleProp<ViewStyle>; children: React.ReactNode }> = ({ style, children }) => (
  <View style={[kit.card, style]}>{children}</View>
);

export const kit = StyleSheet.create({
  progressWrap: { gap: 6 },
  progressTrack: { height: 10, borderRadius: 6, backgroundColor: VARCHLEARN_COLORS.lightLavender, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 6 },
  progressLabel: { fontSize: 12, fontWeight: '700', color: VARCHLEARN_COLORS.textSecondary, textAlign: 'right' },
  coach: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: 1.5, paddingVertical: 10, paddingHorizontal: 14 },
  coachText: { flex: 1, fontSize: 14.5, fontWeight: '700', lineHeight: 20 },
  feedback: { borderRadius: 18, borderWidth: 1.5, padding: 14, gap: 8 },
  feedbackHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  feedbackTitle: { fontSize: 17, fontWeight: '800' },
  feedbackText: { fontSize: 14.5, lineHeight: 21, color: VARCHLEARN_COLORS.textPrimary },
  feedbackBtn: { borderRadius: 24, paddingVertical: 12, alignItems: 'center', marginTop: 2 },
  feedbackBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15.5 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1.5,
    borderColor: VARCHLEARN_COLORS.borderLavender,
    shadowColor: VARCHLEARN_COLORS.darkPurple,
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
});
