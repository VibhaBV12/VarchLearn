import React, { useMemo } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { VARCHLEARN_COLORS } from '../../../../../shared/constants/theme';
import { DiagramEdgeInput, DiagramNodeInput, LaidOutNode } from '../../../../../shared/utils/visualEngine';
import { resolveDiagram } from '../../../../../shared/utils/illustrations';
import { Tappable, usePulse } from '../ui/GameKit';
import { IllustrationView } from './IllustrationView';

interface DiagramCanvasProps {
  nodes: DiagramNodeInput[];
  edges?: DiagramEdgeInput[];
  /** topic / title words, used to pick matching artwork */
  topic?: string;
  /** square size in px */
  size: number;
  selectedId?: string | null;
  /** ids already inspected (shown with a green tick) */
  visited?: string[];
  /** id to highlight in green (correct answer) / red (wrong pick) */
  correctId?: string | null;
  wrongId?: string | null;
  onSelect?: (node: LaidOutNode) => void;
  /** show node names under the bubbles (false hides them for "find the part" quizzes) */
  showLabels?: boolean;
  /** pulse the bubbles that have not been inspected yet */
  pulseUnvisited?: boolean;
  /** draw the connection arrows */
  showEdges?: boolean;
}

const NodeBubble: React.FC<{
  node: LaidOutNode;
  size: number;
  bubble: number;
  selected: boolean;
  visited: boolean;
  correct: boolean;
  wrong: boolean;
  showLabel: boolean;
  pulse: boolean;
  art?: boolean;
  onPress?: () => void;
}> = ({ node, size, bubble, selected, visited, correct, wrong, showLabel, pulse, art, onPress }) => {
  const pulseV = usePulse(pulse);
  const ring = correct ? '#16A34A' : wrong ? '#DC2626' : selected ? VARCHLEARN_COLORS.primary : node.color;
  const left = (node.x / 100) * size - bubble / 2;
  const top = (node.y / 100) * size - bubble / 2;

  return (
    <View style={{ position: 'absolute', left, top, width: bubble, height: bubble }}>
      {pulse ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.halo,
            {
              borderColor: node.color,
              borderRadius: bubble,
              opacity: pulseV.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
              transform: [{ scale: pulseV.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }],
            },
          ]}
        />
      ) : null}
      <Tappable
        onPress={onPress}
        disabled={!onPress}
        label={node.label}
        style={[
          styles.bubble,
          {
            width: bubble,
            height: bubble,
            borderRadius: bubble / 2,
            borderColor: art ? '#FFFFFF' : ring,
            backgroundColor: art ? (correct ? '#16A34A' : wrong ? '#DC2626' : selected ? VARCHLEARN_COLORS.primary : 'rgba(112,65,198,0.92)') : correct ? '#DCFCE7' : wrong ? '#FEE2E2' : selected ? '#FFFFFF' : node.color + '1F',
            borderWidth: selected || correct || wrong ? 3.5 : 2.5,
            shadowColor: ring,
            shadowOpacity: selected ? 0.4 : 0.15,
          },
        ]}
      >
        {art ? (
          <Text style={styles.marker}>{correct ? '✓' : wrong ? '✕' : node.index + 1}</Text>
        ) : (
          <Text style={{ fontSize: bubble * 0.5 }}>{node.emoji}</Text>
        )}
      </Tappable>
      {visited && !correct && !wrong ? (
        <View style={styles.tick}>
          <Ionicons name="checkmark" size={11} color="#FFFFFF" />
        </View>
      ) : null}
      {showLabel ? (
        <View pointerEvents="none" style={[styles.labelBox, { top: bubble - 4, left: -34, right: -34 }]}>
          <View style={[styles.pill, selected && { borderColor: VARCHLEARN_COLORS.primary }]}>
            <Text style={[styles.label, selected && { color: VARCHLEARN_COLORS.primary }]} numberOfLines={1}>
              {node.label}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
};

/**
 * Renders a labelled diagram from loosely specified nodes/edges. Positions the AI supplied are used when they
 * are sound; otherwise the engine lays the nodes out as a flow or ring so nothing ever overlaps or goes missing.
 */
export const DiagramCanvas: React.FC<DiagramCanvasProps> = ({
  nodes,
  edges,
  topic = '',
  size,
  selectedId,
  visited = [],
  correctId,
  wrongId,
  onSelect,
  showLabels = true,
  pulseUnvisited = false,
  showEdges = true,
}) => {
  const layout = useMemo(() => resolveDiagram(topic, nodes, edges), [topic, nodes, edges]);
  const count = layout.nodes.length;
  const art = layout.illustration;
  const bubble = Math.round(size * (art ? 0.085 : count <= 4 ? 0.2 : count <= 6 ? 0.17 : 0.15));
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));

  return (
    <View style={[styles.canvas, { width: size, height: size }]}>
      {art ? <IllustrationView svg={art.svg} size={size} style={StyleSheet.absoluteFill} /> : null}
      {showEdges && !art ? (
        <Svg width={size} height={size} style={StyleSheet.absoluteFill} pointerEvents="none">
          {layout.edges.map((e, i) => {
            const a = byId.get(e.from);
            const b = byId.get(e.to);
            if (!a || !b) return null;
            const ax = (a.x / 100) * size;
            const ay = (a.y / 100) * size;
            const bx = (b.x / 100) * size;
            const by = (b.y / 100) * size;
            const len = Math.hypot(bx - ax, by - ay) || 1;
            const ux = (bx - ax) / len;
            const uy = (by - ay) / len;
            const gap = bubble / 2 + 4;
            const x1 = ax + ux * gap;
            const y1 = ay + uy * gap;
            const x2 = bx - ux * (gap + 6);
            const y2 = by - uy * (gap + 6);
            const tipX = bx - ux * gap;
            const tipY = by - uy * gap;
            const px = -uy;
            const py = ux;
            const arrow = `${tipX},${tipY} ${x2 + px * 5},${y2 + py * 5} ${x2 - px * 5},${y2 - py * 5}`;
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            const labelW = e.label ? Math.min(e.label.length * 5.2 + 10, 110) : 0;
            return (
              <React.Fragment key={`${e.from}-${e.to}-${i}`}>
                <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#B9A5E6" strokeWidth={2.5} strokeLinecap="round" />
                <Polygon points={arrow} fill="#B9A5E6" />
                {e.label && len > bubble * 2.2 ? (
                  <>
                    <Rect x={mx - labelW / 2} y={my - 9} width={labelW} height={18} rx={9} fill="#FFFFFF" stroke="#E2D6F8" />
                    <SvgText x={mx} y={my + 4} fontSize={10} fontWeight="600" fill="#64587A" textAnchor="middle">
                      {e.label.length > 20 ? `${e.label.slice(0, 19)}…` : e.label}
                    </SvgText>
                  </>
                ) : null}
              </React.Fragment>
            );
          })}
        </Svg>
      ) : null}

      {layout.nodes.map((n) => (
        <NodeBubble
          key={n.id}
          node={n}
          size={size}
          bubble={bubble}
          selected={selectedId === n.id}
          visited={visited.includes(n.id)}
          correct={correctId === n.id}
          wrong={wrongId === n.id}
          showLabel={showLabels || correctId === n.id}
          art={!!art}
          pulse={pulseUnvisited && !visited.includes(n.id) && selectedId !== n.id}
          onPress={onSelect ? () => onSelect(n) : undefined}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  canvas: {
    backgroundColor: '#FBF9FF',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: VARCHLEARN_COLORS.borderLavender,
    overflow: 'hidden',
  },
  bubble: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  marker: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
  halo: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 3 },
  tick: {
    position: 'absolute',
    right: -2,
    top: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  labelBox: { position: 'absolute', alignItems: 'center' },
  pill: { backgroundColor: '#FFFFFF', borderRadius: 11, borderWidth: 1.5, borderColor: VARCHLEARN_COLORS.borderLavender, paddingHorizontal: 8, paddingVertical: 2, maxWidth: '100%' },
  label: { fontSize: 11.5, fontWeight: '800', color: VARCHLEARN_COLORS.textPrimary, textAlign: 'center' },
});
