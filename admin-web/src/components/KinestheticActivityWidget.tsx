import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Move,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  KinestheticActivitySpec,
  KinestheticMathLabType,
  KinestheticSimulationVisualKind,
} from '../../../shared/types';
import { ComparisonSimulatorLab } from './ComparisonSimulatorLab';
import { GenericDragDropDiagramLab } from './GenericDragDropDiagramLab';

export interface KinestheticActivityWidgetProps {
  /** AI-generated, topic-exact interactive specification. When present, takes top priority. */
  spec?: KinestheticActivitySpec | null;
  topic: string;
  subject?: string;
  className?: string;
  title?: string;
  instructions?: string;
  steps?: string[];
  vocabulary?: Array<{ term: string; definition: string }>;
  loading?: boolean;
  onRegenerate?: () => void;
  showRegenerate?: boolean;
  /** 0 for first kinesthetic question, 1 for second question (same activity, different portion!). */
  portionIndex?: number;
  /** Called whenever the student correctly completes (or resets) the hands-on activity. */
  onComplete?: (completed: boolean) => void;
}

// =========================================================================
// STRICT TOPIC-SPECIFIC FALLBACK (Zero Cross-Subject Pollution!)
// Fixes "changes" -> Virtual Money bug permanently.
// =========================================================================
function buildStrictFallbackSpec(
  topic: string,
  subject = '',
  steps: string[] = [],
  vocabulary: Array<{ term: string; definition: string }> = [],
  portionIndex = 0
): KinestheticActivitySpec | null {
  const t = `${topic} ${subject}`.toLowerCase();
  const isMath = /\bmath|mathematics|arithmetic|geometry|algebra\b/i.test(subject);

  const MATTER_RE =
    /\b(state.*matter|solid|liquid|\bgas\b|steam|vapou?r|melt|boil|freeze|evaporat|condens|particle|atom|molecule|perfume|stove)\b/;
  const TWO_SEED_DEPTH_RE =
    /\btwo\s+seeds?\b|\bplanting\s+depth\b|\bshallow\b.*\bdeep\b|\bdeep\b.*\bshallow\b|\bseed\b.*\b(depth|deeper|shallow|taller)\b/;

  // 0. Two-Entity Comparison Simulators (NEVER hijack with plant_label or liquid particles!)
  if (TWO_SEED_DEPTH_RE.test(t)) {
    return {
      kind: 'comparison_sim',
      title: 'Compare Two Seeds: Shallow vs Deep',
      instruction: 'Move both depth sliders to compare how each seed grows, then pick your prediction and click Check Answer.',
      hideMcqOptions: true,
      comparisonSim: {
        variableLabel: 'Planting Depth',
        unit: ' cm',
        min: 1,
        max: 10,
        outcomeLabel: 'Plant Height',
        outcomeUnit: 'cm',
        visualScene: 'seed_depth',
        entityA: { id: 'A', label: 'Seed A (Shallow)', initialValue: 2 },
        entityB: { id: 'B', label: 'Seed B (Deep)', initialValue: 8 },
        outcomeCurve: { optimalValue: 2.5, maxOutcome: 24, minOutcome: 4, spread: 3.5 },
        question: 'When one seed is planted shallow and one is planted deep, which plant will likely grow taller?',
        correctEntityId: 'A',
        explanation: 'Seeds planted at a moderate shallow depth reach air and sunlight faster, while deeply buried seeds use up energy before emerging.',
      },
    };
  }
  if (/\bramp\b|\bslope\b|\bsteep\b.*\bgentle\b|\bgentle\b.*\bsteep\b/.test(t)) {
    return {
      kind: 'comparison_sim',
      title: 'Compare Two Ramps: Gentle vs Steep',
      instruction: 'Adjust both ramp angles to compare ball speed, then choose which rolls faster!',
      hideMcqOptions: true,
      comparisonSim: {
        variableLabel: 'Ramp Angle',
        unit: '°',
        min: 5,
        max: 60,
        outcomeLabel: 'Speed',
        outcomeUnit: 'm/s',
        visualScene: 'ramp_speed',
        entityA: { id: 'A', label: 'Ramp A (Gentle)', initialValue: 15 },
        entityB: { id: 'B', label: 'Ramp B (Steep)', initialValue: 45 },
        outcomeCurve: { optimalValue: 60, maxOutcome: 12, minOutcome: 2, spread: 32 },
        question: 'Which ramp gives the ball a faster speed at the bottom?',
        correctEntityId: 'B',
        explanation: 'A steeper ramp lets gravity accelerate the ball more strongly along the slope.',
      },
    };
  }
  if (/\bplant\b.*\b(sunlight|shade)\b|\btwo\s+plants?\b/.test(t)) {
    return {
      kind: 'comparison_sim',
      title: 'Compare Two Plants: Sunlight vs Shade',
      instruction: 'Compare sunlight exposure for both plants, then predict which grows healthier and taller.',
      hideMcqOptions: true,
      comparisonSim: {
        variableLabel: 'Sunlight',
        unit: ' hrs',
        min: 0,
        max: 12,
        outcomeLabel: 'Growth',
        outcomeUnit: 'cm',
        visualScene: 'plant_sunlight',
        entityA: { id: 'A', label: 'Plant A (Shady)', initialValue: 1 },
        entityB: { id: 'B', label: 'Plant B (Sunny)', initialValue: 7 },
        outcomeCurve: { optimalValue: 7.5, maxOutcome: 26, minOutcome: 5, spread: 4 },
        question: 'Which plant receives better conditions to grow taller?',
        correctEntityId: 'B',
        explanation: 'Balanced daily sunlight helps leaves perform photosynthesis and produce food for steady growth.',
      },
    };
  }

  // 1. States of Matter / Heating / Melting / Evaporation / Steam / Particles (Science)
  if (MATTER_RE.test(t)) {
    const isSecond = portionIndex % 2 === 1;
    return {
      kind: 'simulation_slider',
      title: isSecond ? 'Heating Explorer: Liquid → Steam' : 'Cooling Explorer: Ice → Liquid',
      instruction: isSecond
        ? 'Slide the temperature up past 100°C to watch liquid water turn into fast-moving steam!'
        : 'Slide the temperature down below 0°C and up to 25°C to compare solid ice and liquid water!',
      simulationSlider: {
        variableLabel: 'Temperature',
        unit: '°C',
        min: -10,
        max: 120,
        initial: isSecond ? 60 : -5,
        states: [
          {
            maxVal: 0,
            label: 'Solid (Ice)',
            visualKind: 'particles_solid',
            description: 'Particles stay tightly packed in a fixed shape and only vibrate in place.',
          },
          {
            maxVal: 99,
            label: 'Liquid (Water)',
            visualKind: 'particles_liquid',
            description: 'Particles have some space, slide past each other, and take the container shape.',
          },
          {
            maxVal: 120,
            label: 'Gas (Steam / Vapour)',
            visualKind: 'particles_gas',
            description: 'Particles spread widely apart and zoom freely in every direction.',
          },
        ],
      },
    };
  }

  // 2. Plant Parts Labeling (ONLY for actual plant-part identification/labeling — NEVER depth/growth/comparison!)
  if (
    /\b(parts?\s+of\s+a?\s*plant|label\s+(?:the\s+)?plant|flower.*leaf.*stem|root.*stem.*leaf)\b|\b(plant|flower|leaf|leaves|roots?|stem)\b/.test(t) &&
    !/\b(depth|two\s+seeds?|shallow|deep|germinat|taller|sunlight|shade|grow\s+faster|grow\s+slower)\b/.test(t)
  ) {
    return {
      kind: 'drag_drop_diagram',
      title: 'Label the Plant Parts',
      instruction: 'Drag (or tap) each unplaced label onto its matching spot, then click Check Placement.',
      hideMcqOptions: true,
      dragDropDiagram: {
        diagram: {
          archetype: 'layered_cross_section',
          sceneTheme: 'plant_soil',
          title: 'Plant Parts',
          boundaryLabel: 'Soil Surface',
          parts: [
            { id: 'flower', label: 'Flower', zone: 'above' },
            { id: 'leaf', label: 'Leaf', zone: 'above' },
            { id: 'stem', label: 'Stem', zone: 'above' },
            { id: 'roots', label: 'Roots', zone: 'below' },
          ],
          showPartLabels: false,
        },
        labels: [
          { id: 'l_flower', text: 'Flower' },
          { id: 'l_leaf', text: 'Leaf' },
          { id: 'l_stem', text: 'Stem' },
          { id: 'l_roots', text: 'Roots' },
        ],
        targets: [
          { id: 't_flower', partId: 'flower', expectedLabelId: 'l_flower' },
          { id: 't_leaf', partId: 'leaf', expectedLabelId: 'l_leaf' },
          { id: 't_stem', partId: 'stem', expectedLabelId: 'l_stem' },
          { id: 't_roots', partId: 'roots', expectedLabelId: 'l_roots' },
        ],
        hideMcqOptions: true,
      },
    };
  }

  // 3. Water Cycle / Butterfly Life Cycle (Science / EVS)
  if (/water\s+cycle/.test(t)) {
    return {
      kind: 'sequence_steps',
      title: 'Order the Water Cycle',
      instruction: 'Arrange the four stages of the water cycle in the exact order they happen.',
      sequenceSteps: {
        steps: [
          'Evaporation (Sun heats water into vapour)',
          'Condensation (Vapour cools into clouds)',
          'Precipitation (Rain falls from clouds)',
          'Collection (Water gathers in rivers & seas)',
        ],
      },
    };
  }
  if (/butterfly/.test(t)) {
    return {
      kind: 'sequence_steps',
      title: 'Order the Butterfly Life Cycle',
      instruction: 'Put the four stages of a butterfly’s life cycle in order.',
      sequenceSteps: {
        steps: ['Eggs on a leaf', 'Caterpillar (Larva)', 'Chrysalis (Pupa)', 'Adult Butterfly'],
      },
    };
  }

  // 4. Math-specific manipulatives (ONLY when subject is Maths or clearly math topic!)
  if (isMath || /\bfractions?\b|\bnumerator\b|\bdenominator\b|\bperimeter\b|\barea\b|\bmultipl|\brupees?\b/.test(t)) {
    if (/\bfractions?\b|\bnumerator\b|\bdenominator\b|\bhalf\b|\bquarter\b|\bthird\b/.test(t)) {
      const detected = extractFractionFromText(topic);
      const targetFrac: string = detected || (portionIndex % 2 === 1 ? '3/4' : '1/2');
      return {
        kind: 'math_lab',
        title: `Fraction Tiles: Build ${targetFrac}`,
        instruction: `Tap colored fraction tiles to build exactly ${targetFrac} of a whole bar.`,
        mathLab: { labType: 'fraction_tiles', targetFraction: targetFrac },
      };
    }
    if (/\bmultipl|\barray\b|\btimes\s+table\b|\bproduct\b/.test(t)) {
      const targetVal = portionIndex % 2 === 1 ? 16 : 12;
      return {
        kind: 'math_lab',
        title: `Multiplication Array: Build ${targetVal}`,
        instruction: `Adjust Rows and Columns to build exactly ${targetVal} blocks.`,
        mathLab: { labType: 'array_builder', targetValue: targetVal },
      };
    }
    // Strict word boundaries so "changes" in Science NEVER triggers virtual money!
    if (/\bmoney\b|\brupees?\b|\bcoins?\b|\bcurrency\b|\bshopping\b|\bmake\s+change\b|₹/.test(t)) {
      const targetMoney = portionIndex % 2 === 1 ? 136 : 75;
      return {
        kind: 'math_lab',
        title: `Virtual Money: Pay ₹${targetMoney}`,
        instruction: `Tap notes and coins to pay exactly ₹${targetMoney}.`,
        mathLab: { labType: 'virtual_money', targetValue: targetMoney },
      };
    }
    if (/\bperimeter\b|\barea\b|\brectangle\b|\bsquare\b/.test(t)) {
      return {
        kind: 'math_lab',
        title: 'Live Area & Perimeter Lab',
        instruction: 'Slide Length and Width to see how Area and Perimeter respond.',
        mathLab: { labType: 'area_perimeter' },
      };
    }
    if (/\bnumber\s*line\b|\binteger\b|\bnegative\b/.test(t)) {
      return {
        kind: 'math_lab',
        title: 'Interactive Number Line',
        instruction: 'Use the jump buttons to hop left and right along the number line.',
        mathLab: { labType: 'number_line' },
      };
    }
    if (/\bbalance\b|\balgebra\b|\bweight\b/.test(t)) {
      return {
        kind: 'math_lab',
        title: 'Virtual Balance Scale',
        instruction: 'Add weights until both sides of the balance beam sit level.',
        mathLab: { labType: 'balance_scale' },
      };
    }
    if (/\bdivision\b|\bdivide\b|\bgrouping\b/.test(t)) {
      return {
        kind: 'sequence_steps',
        title: 'Order the Equal Grouping Steps',
        instruction: 'Put the steps of dividing by equal grouping in order.',
        sequenceSteps: {
          steps: [
            'Gather all objects together',
            'Give one object to each group repeatedly',
            'Stop when no objects remain',
            'Count objects in one group',
          ],
        },
      };
    }
    if (/\baddition\b|\bcarry\b|\bregroup\b|\bsubtraction\b|\bborrow\b/.test(t)) {
      const isSecond = portionIndex % 2 === 1;
      return {
        kind: 'drag_fill',
        title: isSecond ? 'Complete the Borrowing Equation' : 'Complete the Addition Equation',
        instruction: 'Drag (or tap) the missing number to make the equation true.',
        dragFill: isSecond
          ? { sentenceBefore: '830 − ', sentenceAfter: ' = 467', answer: '363', pool: ['363', '353', '463', '373'] }
          : { sentenceBefore: '547 + ', sentenceAfter: ' = 815', answer: '268', pool: ['268', '258', '315', '198'] },
      };
    }
  }

  // Festival / Daily Food Sorting (EVS / Science)
  if (/festival.*food|food.*festival/.test(t)) {
    return {
      kind: 'sorting_bins',
      title: 'Sort Daily vs Festival Foods',
      instruction: 'Sort each food item into the right group.',
      sortingBins: {
        bins: [
          { id: 'daily', label: 'Daily Meals' },
          { id: 'festival', label: 'Festival Specials' },
        ],
        items: [
          { id: 'f1', label: 'Rice & Dal', binId: 'daily' },
          { id: 'f2', label: 'Special Sweet Cake', binId: 'festival' },
          { id: 'f3', label: 'Roti & Sabzi', binId: 'daily' },
          { id: 'f4', label: 'Festive Dumplings', binId: 'festival' },
        ],
      },
    };
  }

  // 5. Real textbook-supplied steps or vocabulary (always 100% on-topic!)
  if (steps.length >= 3) {
    return {
      kind: 'sequence_steps',
      title: `Sequence: ${topic}`,
      instruction: 'Put the steps from this lesson in the exact right order.',
      sequenceSteps: { steps: steps.slice(0, 5) },
    };
  }
  if (vocabulary.length >= 3) {
    return {
      kind: 'match_pairs',
      title: `Match Key Concepts: ${topic}`,
      instruction: 'Tap a term on the left, then its matching meaning on the right.',
      matchPairs: { pairs: vocabulary.slice(0, 4).map((v) => ({ left: v.term, right: v.definition })) },
    };
  }

  // Otherwise return null so the caller triggers AI generation instead of showing an unrelated subject!
  return null;
}

// =========================================================================
// LIVE SIMULATION VISUAL SVG (Particles, Thermometer, Plant, Circuit, Bar)
// =========================================================================
const SimulationVisualSvg: React.FC<{
  kind: KinestheticSimulationVisualKind;
  ratio: number; // 0..1 across slider range
  value: number;
  unit: string;
}> = ({ kind, ratio, value, unit }) => {
  if (kind === 'particles_solid') {
    return (
      <svg viewBox="0 0 260 150" className="w-full max-w-[300px] h-auto mx-auto">
        <rect x="45" y="14" width="170" height="122" rx="16" fill="#EDE9FE" stroke="#6D28D9" strokeWidth="3" />
        {[38, 66, 94, 118].slice(0, 3).map((cy) =>
          [82, 114, 146, 178].map((cx) => (
            <g key={`${cx}-${cy}`}>
              <circle cx={cx} cy={cy + 8} r="11" fill="#7041C6" />
              <circle cx={cx - 3.2} cy={cy + 4.8} r="3" fill="#FFFFFF" opacity="0.6" />
            </g>
          ))
        )}
        <text x="130" y="128" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#4C1D95">
          Tightly Packed · Fixed Shape
        </text>
      </svg>
    );
  }
  if (kind === 'particles_liquid') {
    const pts = [
      [78, 96], [108, 102], [138, 98], [168, 102], [190, 92],
      [72, 72], [104, 74], [134, 68], [164, 74], [186, 66],
      [92, 48], [126, 46], [158, 50],
    ];
    return (
      <svg viewBox="0 0 260 150" className="w-full max-w-[300px] h-auto mx-auto">
        <rect x="45" y="14" width="170" height="122" rx="16" fill="#E0F2FE" stroke="#0284C7" strokeWidth="3" />
        <path d="M47 46 Q85 36 130 46 T213 44 V134 H47 Z" fill="#BAE6FD" opacity="0.55" />
        {pts.map(([cx, cy], i) => (
          <g key={i}>
            <circle cx={cx} cy={cy} r="9.5" fill="#0EA5E9" />
            <circle cx={cx - 2.8} cy={cy - 2.8} r="2.6" fill="#FFFFFF" opacity="0.65" />
          </g>
        ))}
        <text x="130" y="128" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#075985">
          Some Space · Flows Freely
        </text>
      </svg>
    );
  }
  if (kind === 'particles_gas') {
    const pts = [[74, 38], [184, 34], [128, 62], [78, 96], [176, 92], [134, 32]];
    return (
      <svg viewBox="0 0 260 150" className="w-full max-w-[300px] h-auto mx-auto">
        <rect x="45" y="14" width="170" height="122" rx="16" fill="#ECFDF5" stroke="#059669" strokeWidth="3" strokeDasharray="6 4" />
        {pts.map(([cx, cy], i) => (
          <g key={i}>
            <circle cx={cx} cy={cy} r="8" fill="#10B981" />
            <line x1={cx + 10} y1={cy - 4} x2={cx + 18} y2={cy - 8} stroke="#059669" strokeWidth="2" strokeLinecap="round" />
            <line x1={cx + 11} y1={cy + 2} x2={cx + 17} y2={cy + 3} stroke="#34D399" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        ))}
        <text x="130" y="128" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#065F46">
          Widely Spread · Moves Fast
        </text>
      </svg>
    );
  }
  if (kind === 'plant_growth') {
    const stemH = Math.round(24 + ratio * 58);
    return (
      <svg viewBox="0 0 260 140" className="w-full max-w-[280px] h-auto mx-auto">
        <rect x="10" y="8" width="240" height="124" rx="14" fill="#F0FDF4" stroke="#86EFAC" strokeWidth="2" />
        <ellipse cx="130" cy="112" rx="64" ry="12" fill="#8A5A31" />
        <line x1="130" y1="108" x2="130" y2={108 - stemH} stroke="#16A34A" strokeWidth="5" strokeLinecap="round" />
        <ellipse cx="114" cy={108 - stemH * 0.5} rx="14" ry="7" fill="#4ADE80" transform={`rotate(-25 114 ${108 - stemH * 0.5})`} />
        <ellipse cx="146" cy={108 - stemH * 0.65} rx="14" ry="7" fill="#22C55E" transform={`rotate(25 146 ${108 - stemH * 0.65})`} />
        <circle cx="130" cy={108 - stemH} r={6 + ratio * 6} fill="#F472B6" />
        <circle cx="130" cy={108 - stemH} r={3 + ratio * 2.5} fill="#FACC15" />
      </svg>
    );
  }
  if (kind === 'circuit') {
    const bright = Math.max(0.15, ratio);
    return (
      <svg viewBox="0 0 260 130" className="w-full max-w-[280px] h-auto mx-auto">
        <rect x="10" y="8" width="240" height="114" rx="14" fill="#FEFCE8" stroke="#FDE047" strokeWidth="2" />
        <rect x="44" y="46" width="38" height="44" rx="6" fill="#334155" />
        <text x="63" y="72" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="bold">BAT</text>
        <path d="M82 54 H176 V50 M82 82 H176 V84" stroke="#64748B" strokeWidth="3.5" fill="none" />
        <circle cx="192" cy="67" r={20 + bright * 10} fill="#FACC15" opacity={bright * 0.5} />
        <circle cx="192" cy="67" r="16" fill={ratio > 0.2 ? '#FEF08A' : '#E2E8F0'} stroke="#B45309" strokeWidth="2.5" />
      </svg>
    );
  }
  if (kind === 'depth_scale') {
    const soilY = 42;
    const seedY = soilY + 12 + ratio * 66;
    return (
      <svg viewBox="0 0 260 136" className="w-full max-w-[300px] h-auto mx-auto">
        <rect x="10" y="8" width="240" height={soilY - 8} rx="12" fill="#E0F2FE" />
        <rect x="10" y={soilY} width="240" height="86" rx="10" fill="#92400E" />
        <line x1="10" y1={soilY} x2="250" y2={soilY} stroke="#15803D" strokeWidth="5" />
        <line x1="76" y1={soilY} x2="76" y2={seedY} stroke="#FDE68A" strokeWidth="2.5" strokeDasharray="4,2" />
        <ellipse cx="130" cy={seedY} rx="12" ry="8" fill="#FDE68A" stroke="#B45309" strokeWidth="2" />
        <text x="86" y={(soilY + seedY) / 2 + 4} fontSize="11" fontWeight="bold" fill="#FDE68A">
          {value}{unit}
        </text>
      </svg>
    );
  }
  if (kind === 'growth_bar') {
    const h = Math.max(12, Math.round(ratio * 84));
    return (
      <svg viewBox="0 0 260 126" className="w-full max-w-[300px] h-auto mx-auto">
        <rect x="10" y="8" width="240" height="110" rx="14" fill="#F0FDF4" stroke="#86EFAC" strokeWidth="2" />
        <rect x="102" y={100 - h} width="56" height={h} rx="10" fill="#16A34A" />
        <text x="130" y="113" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#14532D">
          {value}{unit}
        </text>
      </svg>
    );
  }
  if (kind === 'level_gauge') {
    const h = Math.max(12, Math.round(ratio * 84));
    return (
      <svg viewBox="0 0 260 126" className="w-full max-w-[300px] h-auto mx-auto">
        <rect x="10" y="8" width="240" height="110" rx="14" fill="#F0F9FF" stroke="#BAE6FD" strokeWidth="2" />
        <rect x="104" y="18" width="52" height="82" rx="10" fill="#E2E8F0" />
        <rect x="104" y={100 - h} width="52" height={h} rx="10" fill="#0EA5E9" />
        <text x="130" y="113" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#075985">
          {value}{unit}
        </text>
      </svg>
    );
  }
  if (kind === 'temperature_gauge' || kind === 'thermometer') {
    const h = Math.max(10, Math.round(ratio * 72));
    const hot = ratio > 0.55;
    return (
      <svg viewBox="0 0 260 126" className="w-full max-w-[300px] h-auto mx-auto">
        <rect x="10" y="8" width="240" height="110" rx="14" fill="#FAF8FF" stroke="#DDD0F5" strokeWidth="2" />
        <rect x="118" y="18" width="24" height="76" rx="12" fill="#E2E8F0" stroke="#475569" strokeWidth="2" />
        <rect x="122" y={90 - h} width="16" height={h} rx="8" fill={hot ? '#EF4444' : '#0EA5E9'} />
        <circle cx="130" cy="96" r="15" fill={hot ? '#EF4444' : '#0EA5E9'} stroke="#475569" strokeWidth="2" />
        <text x="176" y="64" fontSize="14" fontWeight="bold" fill="#39245F">
          {value}{unit}
        </text>
      </svg>
    );
  }
  // Generic proportional bar
  return (
    <svg viewBox="0 0 260 110" className="w-full max-w-[280px] h-auto mx-auto">
      <rect x="10" y="10" width="240" height="90" rx="14" fill="#FAF8FF" stroke="#DDD0F5" strokeWidth="2" />
      <rect x="34" y="42" width="192" height="24" rx="12" fill="#E2E8F0" />
      <rect x="34" y="42" width={Math.max(12, Math.round(192 * ratio))} height="24" rx="12" fill="#7041C6" />
      <text x="130" y="86" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#39245F">
        {value}{unit}
      </text>
    </svg>
  );
};

// =========================================================================
// 1. DATA-DRIVEN SIMULATION SLIDER
// =========================================================================
const SimulationSliderLab: React.FC<{
  sim: NonNullable<KinestheticActivitySpec['simulationSlider']>;
  isMatterTopic: boolean;
  onDone?: (ok: boolean) => void;
}> = ({ sim, isMatterTopic, onDone }) => {
  const [val, setVal] = useState(sim.initial);
  const sortedStates = useMemo(() => [...sim.states].sort((a, b) => a.maxVal - b.maxVal), [sim.states]);
  const activeState = sortedStates.find((s) => val <= s.maxVal) || sortedStates[sortedStates.length - 1];
  const [visitedStates, setVisitedStates] = useState<string[]>([activeState.label]);
  const ratio = Math.max(0, Math.min(1, (val - sim.min) / Math.max(1, sim.max - sim.min)));

  // Domain guard: never render solid/liquid/gas bouncing particles on non-matter topics!
  const safeVisualKind: KinestheticSimulationVisualKind =
    /^particles_(solid|liquid|gas)$/.test(activeState.visualKind) && !isMatterTopic
      ? /depth/i.test(sim.variableLabel)
        ? 'depth_scale'
        : /temp|heat/i.test(sim.variableLabel)
          ? 'temperature_gauge'
          : 'growth_bar'
      : activeState.visualKind;

  const handleSlide = (nextVal: number) => {
    setVal(nextVal);
    const nextState = sortedStates.find((s) => nextVal <= s.maxVal) || sortedStates[sortedStates.length - 1];
    if (!visitedStates.includes(nextState.label)) {
      const updated = [...visitedStates, nextState.label];
      setVisitedStates(updated);
      if (updated.length >= 2) {
        onDone?.(true);
      }
    }
  };

  return (
    <div className="space-y-3">
      <div className="p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] flex flex-col items-center gap-2">
        <span className="px-3 py-1 rounded-full bg-white border border-[#D9C7F7] text-xs font-extrabold text-[#5B21B6]">
          {activeState.label}
        </span>
        <SimulationVisualSvg kind={safeVisualKind} ratio={ratio} value={val} unit={sim.unit} />
        <p className="text-xs text-[#4A3B69] text-center max-w-md leading-relaxed">{activeState.description}</p>
      </div>

      <div className="px-2 space-y-1">
        <div className="flex justify-between text-xs font-extrabold text-[#39245F]">
          <span>{sim.variableLabel}:</span>
          <span className="text-[#7041C6]">{val}{sim.unit}</span>
        </div>
        <input
          type="range"
          min={sim.min}
          max={sim.max}
          value={val}
          onChange={(e) => handleSlide(Number(e.target.value))}
          className="w-full accent-emerald-600 cursor-pointer"
        />
        <div className="flex justify-between text-[10px] font-bold text-[#8F84A6]">
          <span>{sim.min}{sim.unit}</span>
          <span>{sim.max}{sim.unit}</span>
        </div>
      </div>
    </div>
  );
};

// =========================================================================
// 2. DATA-DRIVEN SORTING BINS
// =========================================================================
const SortingBinsLab: React.FC<{
  data: NonNullable<KinestheticActivitySpec['sortingBins']>;
  onDone?: (ok: boolean) => void;
}> = ({ data, onDone }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [placed, setPlaced] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);

  const assign = (itemId: string, binId: string) => {
    setPlaced((prev) => ({ ...prev, [itemId]: binId }));
    setSelectedId(null);
    setChecked(false);
    onDone?.(false);
  };

  const unplaced = data.items.filter((it) => !placed[it.id]);
  const allPlaced = unplaced.length === 0;
  const allRight = data.items.every((it) => placed[it.id] === it.binId);

  const handleCheck = () => {
    setChecked(true);
    onDone?.(allRight);
  };

  return (
    <div className="space-y-3">
      {/* Item bank */}
      <div className="flex flex-wrap gap-2 min-h-[38px]">
        {unplaced.length === 0 ? (
          <span className="text-xs font-bold text-emerald-700">All items sorted! Click Check Groups below.</span>
        ) : (
          unplaced.map((item) => (
            <button
              key={item.id}
              type="button"
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/plain', item.id)}
              onClick={() => setSelectedId(selectedId === item.id ? null : item.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border-2 cursor-grab transition-all ${
                selectedId === item.id
                  ? 'bg-[#7041C6] text-white border-[#7041C6] scale-105'
                  : 'bg-white text-[#39245F] border-[#D9C7F7]'
              }`}
            >
              {item.label}
            </button>
          ))
        )}
      </div>

      {/* Category Bins */}
      <div className={`grid gap-3 ${data.bins.length === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'}`}>
        {data.bins.map((bin) => {
          const binItems = data.items.filter((it) => placed[it.id] === bin.id);
          return (
            <div
              key={bin.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain');
                if (id) assign(id, bin.id);
              }}
              onClick={() => {
                if (selectedId) assign(selectedId, bin.id);
              }}
              className={`p-3 rounded-2xl border-2 border-dashed min-h-[96px] space-y-2 transition-all cursor-pointer ${
                selectedId ? 'bg-amber-50 border-amber-400' : 'bg-[#FAF8FF] border-[#C8B2F2]'
              }`}
            >
              <div className="text-xs font-extrabold text-[#5B21B6] text-center">{bin.label}</div>
              <div className="flex flex-wrap gap-1.5 justify-center">
                {binItems.map((it) => {
                  const ok = checked && it.binId === bin.id;
                  const bad = checked && it.binId !== bin.id;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPlaced((prev) => {
                          const next = { ...prev };
                          delete next[it.id];
                          return next;
                        });
                        setChecked(false);
                      }}
                      title="Tap to return"
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                        ok
                          ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                          : bad
                            ? 'bg-rose-100 border-rose-400 text-rose-900'
                            : 'bg-white border-[#D9C7F7] text-[#39245F]'
                      }`}
                    >
                      {it.label} ×
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!allPlaced}
          onClick={handleCheck}
          className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold disabled:opacity-40"
        >
          Check Groups
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaced({});
            setChecked(false);
            onDone?.(false);
          }}
          className="px-3 py-2 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold text-[#64587A]"
        >
          Reset
        </button>
        {checked && allRight && (
          <span className="text-xs font-extrabold text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-4 h-4" /> Every item is in the right group!
          </span>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 3. DATA-DRIVEN SEQUENCE & ORDERING
// =========================================================================
const SequenceOrderLab: React.FC<{ steps: string[]; onDone?: (ok: boolean) => void }> = ({ steps, onDone }) => {
  const initialShuffled = useMemo(() => {
    const copy = [...steps];
    if (copy.length >= 2) [copy[0], copy[copy.length - 1]] = [copy[copy.length - 1], copy[0]];
    if (copy.length >= 4) [copy[1], copy[2]] = [copy[2], copy[1]];
    return copy;
  }, [steps]);

  const [items, setItems] = useState<string[]>(initialShuffled);
  const [checked, setChecked] = useState(false);

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[idx], next[target]] = [next[target], next[idx]];
    setItems(next);
    setChecked(false);
    onDone?.(false);
  };

  const allRight = items.every((val, i) => val === steps[i]);

  const handleCheck = () => {
    setChecked(true);
    onDone?.(allRight);
  };

  return (
    <div className="space-y-2.5">
      <div className="space-y-2">
        {items.map((item, idx) => {
          const ok = checked && item === steps[idx];
          const bad = checked && item !== steps[idx];
          return (
            <div
              key={`${item}-${idx}`}
              className={`p-3 rounded-xl border-2 flex items-center justify-between gap-2 text-xs font-bold transition-all ${
                ok
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                  : bad
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-white border-[#E2D6F8] text-[#39245F]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#F3EEFC] text-[#5B21B6] font-extrabold flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <span>{item}</span>
              </div>
              <div className="flex gap-1 shrink-0">
                <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} className="p-1.5 rounded-lg bg-[#FAF8FF] border border-[#E2D6F8] disabled:opacity-30">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => move(idx, 1)} disabled={idx === items.length - 1} className="p-1.5 rounded-lg bg-[#FAF8FF] border border-[#E2D6F8] disabled:opacity-30">
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={handleCheck} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold">
          Check Order
        </button>
        {checked && allRight && (
          <span className="text-xs font-extrabold text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-4 h-4" /> Perfect sequence!
          </span>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 4. DATA-DRIVEN MATCH PAIRS
// =========================================================================
const MatchingPairsLab: React.FC<{
  pairs: Array<{ left: string; right: string }>;
  onDone?: (ok: boolean) => void;
}> = ({ pairs, onDone }) => {
  const rightShuffled = useMemo(() => [...pairs].reverse().map((p) => p.right), [pairs]);
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [matched, setMatched] = useState<Record<string, string>>({});
  const [wrongMsg, setWrongMsg] = useState('');

  const handleRightClick = (rightText: string) => {
    if (!selectedLeft) return;
    const correct = pairs.find((p) => p.left === selectedLeft)?.right === rightText;
    if (correct) {
      const nextMatched = { ...matched, [selectedLeft]: rightText };
      setMatched(nextMatched);
      setWrongMsg('');
      if (pairs.every((p) => nextMatched[p.left] === p.right)) {
        onDone?.(true);
      }
    } else {
      setWrongMsg('Not a match yet — try pairing again!');
    }
    setSelectedLeft(null);
  };

  const done = pairs.every((p) => matched[p.left] === p.right);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="space-y-2">
          {pairs.map((p) => {
            const isMatched = Boolean(matched[p.left]);
            return (
              <button
                key={p.left}
                type="button"
                disabled={isMatched}
                onClick={() => setSelectedLeft(p.left)}
                className={`w-full p-2.5 rounded-xl border-2 text-left font-extrabold transition-all ${
                  isMatched
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                    : selectedLeft === p.left
                      ? 'bg-[#7041C6] border-[#7041C6] text-white'
                      : 'bg-white border-[#D9C7F7] text-[#39245F]'
                }`}
              >
                {p.left} {isMatched ? '✓' : ''}
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          {rightShuffled.map((rText) => {
            const isMatched = Object.values(matched).includes(rText);
            return (
              <button
                key={rText}
                type="button"
                disabled={isMatched || !selectedLeft}
                onClick={() => handleRightClick(rText)}
                className={`w-full p-2.5 rounded-xl border-2 text-left font-semibold transition-all ${
                  isMatched
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                    : selectedLeft
                      ? 'bg-[#FAF8FF] border-[#7041C6] text-[#39245F] hover:bg-[#F3EEFC]'
                      : 'bg-[#FAF8FF] border-[#E2D6F8] text-[#64587A]'
                }`}
              >
                {rText}
              </button>
            );
          })}
        </div>
      </div>
      {wrongMsg && <p className="text-xs font-bold text-rose-600">{wrongMsg}</p>}
      {done && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> All pairs matched!
        </div>
      )}
    </div>
  );
};

// =========================================================================
// 5. DATA-DRIVEN DRAG-FILL BLANK
// =========================================================================
const DragFillLab: React.FC<{
  data: NonNullable<KinestheticActivitySpec['dragFill']>;
  onDone?: (ok: boolean) => void;
}> = ({ data, onDone }) => {
  const [chosen, setChosen] = useState<string | null>(null);
  const isRight = chosen === data.answer;

  const pick = (tile: string) => {
    setChosen(tile);
    onDone?.(tile === data.answer);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-center gap-2 p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] text-sm font-extrabold text-[#39245F]">
        {data.sentenceBefore && <span>{data.sentenceBefore}</span>}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const v = e.dataTransfer.getData('text/plain');
            if (v) pick(v);
          }}
          className={`min-w-[84px] h-10 px-3 rounded-xl border-2 border-dashed flex items-center justify-center text-sm transition-all ${
            chosen === null
              ? 'bg-amber-50 border-amber-400 text-amber-700'
              : isRight
                ? 'bg-emerald-50 border-emerald-500 text-emerald-700 border-solid'
                : 'bg-rose-50 border-rose-400 text-rose-700 border-solid'
          }`}
        >
          {chosen ?? '?'}
        </div>
        {data.sentenceAfter && <span>{data.sentenceAfter}</span>}
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {data.pool.map((tile) => (
          <button
            key={tile}
            type="button"
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/plain', tile)}
            onClick={() => pick(tile)}
            className="px-4 py-2 rounded-xl bg-white border-2 border-[#D9C7F7] hover:border-[#7041C6] text-[#39245F] text-xs font-extrabold cursor-grab shadow-xs"
          >
            {tile}
          </button>
        ))}
      </div>

      {isRight && (
        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> Correct!
        </div>
      )}
    </div>
  );
};

// =========================================================================
// 6. SPECIALIZED MATH / PLANT MANIPULATIVES (ONLY When Topic Matches!)
// =========================================================================
const FRACTION_TILES = [
  { id: '1/2', num: 1, den: 2, label: '1/2', color: '#7041C6' },
  { id: '1/3', num: 1, den: 3, label: '1/3', color: '#0EA5E9' },
  { id: '1/4', num: 1, den: 4, label: '1/4', color: '#10B981' },
  { id: '1/6', num: 1, den: 6, label: '1/6', color: '#F59E0B' },
  { id: '1/8', num: 1, den: 8, label: '1/8', color: '#EC4899' },
];

function parseFractionString(raw?: string): { num: number; den: number; label: string } {
  const s = String(raw || '1').trim();
  const m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (m) {
    const num = Number(m[1]);
    const den = Number(m[2]);
    if (den > 0 && num > 0 && num <= den) return { num, den, label: `${num}/${den}` };
  }
  return { num: 1, den: 1, label: '1' };
}

function extractFractionFromText(text: string): string | null {
  const m = text.match(/\b([1-9])\s*\/\s*(2|3|4|6|8)\b/);
  if (m && Number(m[1]) <= Number(m[2])) {
    return `${m[1]}/${m[2]}`;
  }
  if (/three[- ]?quarters?|three\s+out\s+of\s+four/i.test(text)) return '3/4';
  if (/two[- ]?thirds?|two\s+out\s+of\s+three/i.test(text)) return '2/3';
  if (/one[- ]?third|a\s+third/i.test(text)) return '1/3';
  if (/one[- ]?quarter|a\s+quarter|one\s+out\s+of\s+four/i.test(text)) return '1/4';
  if (/one[- ]?half|a\s+half|one\s+out\s+of\s+two/i.test(text)) return '1/2';
  return null;
}

export function hasInteractiveKinestheticSpec(
  spec: KinestheticActivitySpec | null | undefined,
  topic: string,
  subject = '',
  steps: string[] = [],
  vocabulary: Array<{ term: string; definition: string }> = [],
  portionIndex = 0
): boolean {
  return Boolean(spec || buildStrictFallbackSpec(topic, subject, steps, vocabulary, portionIndex));
}

export function shouldHideMcqOptions(
  spec: KinestheticActivitySpec | null | undefined,
  topic: string,
  subject = '',
  steps: string[] = [],
  vocabulary: Array<{ term: string; definition: string }> = [],
  portionIndex = 0
): boolean {
  const eff = spec || buildStrictFallbackSpec(topic, subject, steps, vocabulary, portionIndex);
  if (!eff) return false;
  if (eff.hideMcqOptions) return true;
  if (eff.kind === 'drag_drop_diagram' || eff.kind === 'comparison_sim') return true;
  if (eff.kind === 'math_lab' && eff.mathLab?.labType === 'plant_label') return true;
  return true;
}

const FractionTilesLab: React.FC<{ initialTarget?: string; onDone?: (ok: boolean) => void }> = ({
  initialTarget = '1',
  onDone,
}) => {
  const parsedTarget = useMemo(() => parseFractionString(initialTarget), [initialTarget]);
  const [placed, setPlaced] = useState<typeof FRACTION_TILES>([]);
  const targetVal = parsedTarget.num / parsedTarget.den;
  const totalVal = placed.reduce((s, t) => s + t.num / t.den, 0);
  const isComplete = Math.abs(totalVal - targetVal) < 0.001;
  const isOver = totalVal > targetVal + 0.001;

  const updatePlaced = (next: typeof FRACTION_TILES) => {
    setPlaced(next);
    const nextSum = next.reduce((s, t) => s + t.num / t.den, 0);
    onDone?.(Math.abs(nextSum - targetVal) < 0.001);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs font-extrabold text-[#39245F]">
        <span>
          Build exactly <span className="px-2 py-0.5 rounded-lg bg-[#7041C6] text-white">{parsedTarget.label}</span> of a whole bar:
        </span>
        <span className={isComplete ? 'text-emerald-700' : isOver ? 'text-rose-600' : 'text-[#64587A]'}>
          Filled: {Math.round(totalVal * 100)}% / {Math.round(targetVal * 100)}%
        </span>
      </div>
      <div className="w-full h-12 rounded-xl bg-[#F3EEFC] border-2 border-[#39245F] overflow-hidden relative flex">
        {targetVal < 0.999 && (
          <div
            className="absolute top-0 bottom-0 border-r-4 border-dashed border-amber-500 z-10 pointer-events-none"
            style={{ left: `${targetVal * 100}%` }}
          />
        )}
        {placed.map((tile, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => updatePlaced(placed.filter((_, i) => i !== idx))}
            title="Tap to remove"
            style={{ width: `${(tile.num / tile.den) * 100}%`, backgroundColor: tile.color }}
            className="h-full border-r-2 border-white text-white font-extrabold text-xs shrink-0 hover:opacity-85"
          >
            {tile.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {FRACTION_TILES.map((tile) => (
          <button
            key={tile.id}
            type="button"
            onClick={() => {
              if (totalVal < 1.25) updatePlaced([...placed, tile]);
            }}
            style={{ backgroundColor: tile.color }}
            className="px-3.5 py-2 rounded-xl text-white font-extrabold text-xs shadow-xs hover:scale-105 transition-transform"
          >
            + {tile.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => updatePlaced([])}
          className="px-3 py-2 rounded-xl bg-white border border-[#E2D6F8] text-[#64587A] font-bold text-xs flex items-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Clear
        </button>
      </div>
      {isComplete && (
        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold">
          ✓ Exact match for {parsedTarget.label}!
        </div>
      )}
      {isOver && (
        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
          Too big — tap a tile inside the bar to remove it.
        </div>
      )}
    </div>
  );
};

const ArrayBuilderLab: React.FC<{ initialTarget?: number; onDone?: (ok: boolean) => void }> = ({
  initialTarget = 12,
  onDone,
}) => {
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(3);
  const product = rows * cols;
  const update = (r: number, c: number) => {
    setRows(r);
    setCols(c);
    onDone?.(r * c === initialTarget);
  };
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
      <div className="space-y-2.5 text-xs font-bold text-[#39245F]">
        <div>Rows: <span className="text-[#7041C6] font-extrabold">{rows}</span><input type="range" min={1} max={8} value={rows} onChange={(e) => update(Number(e.target.value), cols)} className="w-full accent-[#7041C6]" /></div>
        <div>Columns: <span className="text-[#0EA5E9] font-extrabold">{cols}</span><input type="range" min={1} max={8} value={cols} onChange={(e) => update(rows, Number(e.target.value))} className="w-full accent-[#0EA5E9]" /></div>
        <div className={`p-2.5 rounded-xl border-2 text-center font-extrabold ${product === initialTarget ? 'bg-emerald-50 border-emerald-400 text-emerald-800' : 'bg-[#FAF8FF] border-[#E2D6F8]'}`}>
          {rows} × {cols} = {product} {product === initialTarget ? '✓ Target Hit!' : `(Target: ${initialTarget})`}
        </div>
      </div>
      <div className="flex flex-col items-center gap-1 p-3 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8]">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex gap-1.5">
            {Array.from({ length: cols }, (_, c) => (
              <div key={c} className="w-5 h-5 rounded-md" style={{ backgroundColor: r % 2 === 0 ? '#7041C6' : '#0EA5E9' }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

const DENOMS = [
  { val: 100, label: '₹100', bg: '#7C3AED' },
  { val: 50, label: '₹50', bg: '#0EA5E9' },
  { val: 20, label: '₹20', bg: '#10B981' },
  { val: 10, label: '₹10', bg: '#F59E0B' },
  { val: 5, label: '₹5', bg: '#EC4899' },
  { val: 2, label: '₹2', bg: '#64748B' },
  { val: 1, label: '₹1', bg: '#94A3B8' },
];

const VirtualMoneyLab: React.FC<{ initialTarget?: number; onDone?: (ok: boolean) => void }> = ({
  initialTarget = 75,
  onDone,
}) => {
  const [tray, setTray] = useState<number[]>([]);
  const total = tray.reduce((s, v) => s + v, 0);
  const update = (next: number[]) => {
    setTray(next);
    onDone?.(next.reduce((s, v) => s + v, 0) === initialTarget);
  };
  return (
    <div className="space-y-3">
      <div className="text-xs font-bold text-[#39245F]">Target amount: <strong className="text-emerald-700">₹{initialTarget}</strong> · Current: <strong>₹{total}</strong></div>
      <div className="flex flex-wrap gap-2">
        {DENOMS.map((d) => (
          <button key={d.val} type="button" onClick={() => update([...tray, d.val])} style={{ backgroundColor: d.bg }} className={`px-3 py-1.5 text-white font-extrabold text-xs ${d.val <= 5 ? 'rounded-full w-10 h-10 flex items-center justify-center' : 'rounded-lg'}`}>
            {d.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-[#FAF8FF] border border-dashed border-[#C8B2F2] min-h-[44px]">
        {tray.map((v, i) => (
          <button key={i} type="button" onClick={() => update(tray.filter((_, idx) => idx !== i))} className="px-2 py-0.5 rounded bg-white border text-[11px] font-bold">₹{v} ×</button>
        ))}
      </div>
      {total === initialTarget && <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold">✓ Paid ₹{initialTarget} exactly!</div>}
    </div>
  );
};

const PlantLabelLab: React.FC<{ onDone?: (ok: boolean) => void }> = ({ onDone }) => (
  <GenericDragDropDiagramLab
    onComplete={onDone}
    spec={{
      diagram: {
        archetype: 'layered_cross_section',
        sceneTheme: 'plant_soil',
        title: 'Plant Parts',
        boundaryLabel: 'Soil Surface',
        parts: [
          { id: 'flower', label: 'Flower', zone: 'above' },
          { id: 'leaf', label: 'Leaf', zone: 'above' },
          { id: 'stem', label: 'Stem', zone: 'above' },
          { id: 'roots', label: 'Roots', zone: 'below' },
        ],
        showPartLabels: false,
      },
      labels: [
        { id: 'l_flower', text: 'Flower' },
        { id: 'l_leaf', text: 'Leaf' },
        { id: 'l_stem', text: 'Stem' },
        { id: 'l_roots', text: 'Roots' },
      ],
      targets: [
        { id: 't_flower', partId: 'flower', expectedLabelId: 'l_flower' },
        { id: 't_leaf', partId: 'leaf', expectedLabelId: 'l_leaf' },
        { id: 't_stem', partId: 'stem', expectedLabelId: 'l_stem' },
        { id: 't_roots', partId: 'roots', expectedLabelId: 'l_roots' },
      ],
      hideMcqOptions: true,
    }}
  />
);

const AreaPerimeterLab: React.FC<{ onDone?: (ok: boolean) => void }> = ({ onDone }) => {
  const [len, setLen] = useState(6);
  const [wid, setWid] = useState(4);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
      <div className="space-y-2.5 text-xs font-bold text-[#39245F]">
        <div>Length: <strong className="text-[#7041C6]">{len} cm</strong><input type="range" min={1} max={10} value={len} onChange={(e) => { setLen(Number(e.target.value)); onDone?.(true); }} className="w-full accent-[#7041C6]" /></div>
        <div>Width: <strong className="text-[#0EA5E9]">{wid} cm</strong><input type="range" min={1} max={8} value={wid} onChange={(e) => { setWid(Number(e.target.value)); onDone?.(true); }} className="w-full accent-[#0EA5E9]" /></div>
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="p-2 rounded-xl bg-purple-50 border border-purple-200">Area: <strong>{len * wid}</strong></div>
          <div className="p-2 rounded-xl bg-sky-50 border border-sky-200">Perimeter: <strong>{2 * (len + wid)}</strong></div>
        </div>
      </div>
      <div className="flex items-center justify-center p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] min-h-[140px]">
        <div className="rounded-lg border-4 border-[#7041C6] bg-[#EDE9FE] flex items-center justify-center text-xs font-extrabold text-[#39245F]" style={{ width: `${len * 18}px`, height: `${wid * 14}px` }}>
          {len}×{wid}
        </div>
      </div>
    </div>
  );
};

const NumberLineLab: React.FC<{ onDone?: (ok: boolean) => void }> = ({ onDone }) => {
  const [pos, setPos] = useState(0);
  const [hops, setHops] = useState(0);
  return (
    <div className="space-y-3">
      <div className="relative py-5 px-2">
        <div className="h-1.5 bg-[#D9C7F7] rounded-full w-full" />
        <div className="flex justify-between mt-1.5 text-[10px] font-bold text-[#64587A]">{[-10, -5, 0, 5, 10].map((v) => <span key={v}>{v}</span>)}</div>
        <div className="absolute top-1.5 -translate-x-1/2 w-7 h-7 rounded-full bg-[#7041C6] text-white text-xs font-extrabold flex items-center justify-center" style={{ left: `${((pos + 10) / 20) * 100}%` }}>{pos}</div>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {[-5, -1, 1, 5].map((s) => (
          <button key={s} type="button" onClick={() => { setPos((p) => Math.max(-10, Math.min(10, p + s))); const nextH = hops + 1; setHops(nextH); if (nextH >= 2) onDone?.(true); }} className={`px-3 py-1 rounded-xl text-xs font-extrabold text-white ${s < 0 ? 'bg-rose-500' : 'bg-emerald-600'}`}>{s > 0 ? `+${s}` : s}</button>
        ))}
      </div>
    </div>
  );
};

const BalanceScaleLab: React.FC<{ initialTarget?: number; onDone?: (ok: boolean) => void }> = ({
  initialTarget = 8,
  onDone,
}) => {
  const [right, setRight] = useState(3);
  const angle = Math.max(-14, Math.min(14, (right - initialTarget) * 2.5));
  const update = (next: number) => {
    setRight(next);
    onDone?.(next === initialTarget);
  };
  return (
    <div className="space-y-3">
      <svg viewBox="0 0 360 120" className="w-full max-w-[340px] mx-auto h-auto">
        <polygon points="180,70 162,110 198,110" fill="#5B21B6" />
        <g transform={`rotate(${angle} 180 68)`}>
          <rect x="60" y="64" width="240" height="8" rx="4" fill="#7041C6" />
          <rect x="52" y="38" width="52" height="26" rx="6" fill="#0EA5E9" />
          <text x="78" y="56" textAnchor="middle" fill="#FFF" fontSize="14" fontWeight="bold">{initialTarget}</text>
          <rect x="256" y="38" width="52" height="26" rx="6" fill={right === initialTarget ? '#10B981' : '#F59E0B'} />
          <text x="282" y="56" textAnchor="middle" fill="#FFF" fontSize="14" fontWeight="bold">{right}</text>
        </g>
      </svg>
      <div className="flex flex-wrap justify-center gap-2">
        {[1, 2, 5].map((w) => <button key={w} type="button" onClick={() => update(Math.min(20, right + w))} className="px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-extrabold">+ {w}</button>)}
        <button type="button" onClick={() => update(0)} className="px-3 py-1.5 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold">Reset</button>
      </div>
    </div>
  );
};

const MathLabRenderer: React.FC<{
  labType: KinestheticMathLabType;
  targetValue?: number;
  targetFraction?: string;
  onDone?: (ok: boolean) => void;
}> = ({ labType, targetValue, targetFraction, onDone }) => {
  switch (labType) {
    case 'fraction_tiles': return <FractionTilesLab initialTarget={targetFraction} onDone={onDone} />;
    case 'array_builder': return <ArrayBuilderLab initialTarget={targetValue} onDone={onDone} />;
    case 'virtual_money': return <VirtualMoneyLab initialTarget={targetValue} onDone={onDone} />;
    case 'plant_label': return <PlantLabelLab onDone={onDone} />;
    case 'area_perimeter': return <AreaPerimeterLab onDone={onDone} />;
    case 'number_line': return <NumberLineLab onDone={onDone} />;
    case 'balance_scale': return <BalanceScaleLab initialTarget={targetValue} onDone={onDone} />;
  }
};

// =========================================================================
// MAIN SINGLE-ACTIVITY TOPIC-SPECIFIC KINESTHETIC WIDGET
// ZERO unrelated cross-subject tabs!
// =========================================================================
export const KinestheticActivityWidget: React.FC<KinestheticActivityWidgetProps> = ({
  spec,
  topic,
  subject = '',
  className = 'Class 4',
  title,
  instructions,
  steps = [],
  vocabulary = [],
  loading = false,
  onRegenerate,
  showRegenerate = false,
  portionIndex = 0,
  onComplete,
}) => {
  const [earned, setEarned] = useState(false);
  const combinedTopic = `${topic} ${subject}`.toLowerCase();
  const isMatterTopic = /\b(matter|solid|liquid|gas|particle|particles|atom|atoms|molecule|molecules|evaporat|condens|freeze|freezing|melt|melting|boil|boiling|steam|vapou?r)\b/i.test(
    combinedTopic
  );

  // Auto-heal legacy saved specs that picked liquid particles or plant_label for two-seed/depth comparisons
  const effectiveSpec = useMemo(() => {
    const isComparisonPrompt = /\btwo\s+seeds?\b|\bplanting\s+depth\b|\bshallow\b.*\bdeep\b|\bdeep\b.*\bshallow\b/i.test(combinedTopic);
    if (spec && isComparisonPrompt) {
      const wrongParticles =
        spec.kind === 'simulation_slider' &&
        Boolean(spec.simulationSlider?.states.some((s) => /^particles_(solid|liquid|gas)$/.test(s.visualKind)));
      const wrongPlantLabel = spec.kind === 'math_lab' && spec.mathLab?.labType === 'plant_label';
      if (wrongParticles || wrongPlantLabel) {
        return buildStrictFallbackSpec(topic, subject, steps, vocabulary, portionIndex);
      }
    }
    return spec || buildStrictFallbackSpec(topic, subject, steps, vocabulary, portionIndex);
  }, [spec, topic, subject, steps, vocabulary, portionIndex, combinedTopic]);

  const handleDone = (ok: boolean) => {
    setEarned(ok);
    onComplete?.(ok);
  };

  if (loading && !effectiveSpec) {
    return (
      <div className="p-5 rounded-2xl bg-emerald-50/70 border-2 border-dashed border-emerald-300 text-center text-xs font-bold text-emerald-800 animate-pulse">
        Building a hands-on activity for <strong>{topic}</strong>...
      </div>
    );
  }

  if (!effectiveSpec) {
    return (
      <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-emerald-900 font-semibold">
          Hands-on activity ready to generate for <strong>{topic}</strong>.
        </div>
        {onRegenerate && (
          <button
            type="button"
            onClick={onRegenerate}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" /> Generate Hands-On Activity
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white border-2 border-emerald-200 overflow-hidden shadow-xs">
      <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Move className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-extrabold text-emerald-900 uppercase tracking-wide flex items-center gap-1.5">
              {effectiveSpec.title || title || 'Hands-On Activity'}
              <span className="px-2 py-0.5 rounded-full bg-white text-emerald-700 text-[10px] border border-emerald-200">
                <Sparkles className="w-2.5 h-2.5 inline mr-0.5" /> {className}
              </span>
              {earned && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold shadow-xs">
                  ✓ +1 Point Earned!
                </span>
              )}
            </div>
            <div className="text-[11px] text-emerald-800/85 font-semibold">
              {effectiveSpec.instruction || instructions}
            </div>
          </div>
        </div>
        {showRegenerate && onRegenerate && (
          <button
            type="button"
            disabled={loading}
            onClick={onRegenerate}
            className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold flex items-center gap-1 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Updating...' : 'Regenerate Activity'}
          </button>
        )}
      </div>

      <div className="p-4">
        {effectiveSpec.kind === 'comparison_sim' && effectiveSpec.comparisonSim && (
          <ComparisonSimulatorLab spec={effectiveSpec.comparisonSim} onComplete={handleDone} />
        )}
        {effectiveSpec.kind === 'drag_drop_diagram' && effectiveSpec.dragDropDiagram && (
          <GenericDragDropDiagramLab spec={effectiveSpec.dragDropDiagram} onComplete={handleDone} />
        )}
        {effectiveSpec.kind === 'simulation_slider' && effectiveSpec.simulationSlider && (
          <SimulationSliderLab sim={effectiveSpec.simulationSlider} isMatterTopic={isMatterTopic} onDone={handleDone} />
        )}
        {effectiveSpec.kind === 'sorting_bins' && effectiveSpec.sortingBins && (
          <SortingBinsLab data={effectiveSpec.sortingBins} onDone={handleDone} />
        )}
        {effectiveSpec.kind === 'sequence_steps' && effectiveSpec.sequenceSteps && (
          <SequenceOrderLab steps={effectiveSpec.sequenceSteps.steps} onDone={handleDone} />
        )}
        {effectiveSpec.kind === 'match_pairs' && effectiveSpec.matchPairs && (
          <MatchingPairsLab pairs={effectiveSpec.matchPairs.pairs} onDone={handleDone} />
        )}
        {effectiveSpec.kind === 'drag_fill' && effectiveSpec.dragFill && (
          <DragFillLab data={effectiveSpec.dragFill} onDone={handleDone} />
        )}
        {effectiveSpec.kind === 'math_lab' && effectiveSpec.mathLab && (
          <MathLabRenderer
            labType={effectiveSpec.mathLab.labType}
            targetValue={effectiveSpec.mathLab.targetValue}
            targetFraction={effectiveSpec.mathLab.targetFraction}
            onDone={handleDone}
          />
        )}
      </div>
    </div>
  );
};
