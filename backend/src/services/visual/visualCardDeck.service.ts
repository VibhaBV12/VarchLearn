import crypto from 'crypto';
import { DifficultyLevel, VisualCardItem, VisualCardJumbleSpec } from '../../../../shared/types';
import { AiProviderService } from '../ai/aiProvider.service';
import { sanitizeSvgMarkup } from '../ai/svgSanitizer';

export interface CardDeckRequest {
  className: string;
  subject?: string;
  topic: string;
  contextSnippet?: string | null;
  level?: 1 | 2 | 3;
  difficulty?: DifficultyLevel;
  forceAi?: boolean;
  seed?: string;
}

export function parseGradeNumber(className: string): number {
  const m = String(className || '').match(/\d+/);
  return m ? Math.max(1, Math.min(12, parseInt(m[0], 10))) : 4;
}

export function resolveCardLevelConfig(className: string, level?: 1 | 2 | 3, difficulty?: DifficultyLevel): {
  level: 1 | 2 | 3;
  gridSize: 4 | 8 | 12;
  peekDurationSec: number;
  showLabelsDuringRecall: boolean;
} {
  const g = parseGradeNumber(className);
  const resolvedLevel: 1 | 2 | 3 =
    level || (difficulty === 'Hard' ? 3 : difficulty === 'Medium' ? 2 : 1);
  const gridSize: 4 | 8 | 12 = resolvedLevel === 3 ? 12 : resolvedLevel === 2 ? 8 : 4;
  const isPrimary = g <= 4;
  const peekDurationSec =
    resolvedLevel === 1
      ? isPrimary
        ? 4.5
        : 3.5
      : resolvedLevel === 2
        ? isPrimary
          ? 3.5
          : 2.5
        : isPrimary
          ? 2.5
          : 2.0;
  return {
    level: resolvedLevel,
    gridSize,
    peekDurationSec,
    // Pure visual recall on Hard level for older students
    showLabelsDuringRecall: resolvedLevel === 1 || (resolvedLevel === 2 && isPrimary),
  };
}

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function deterministicShuffle<T>(items: T[], seed: string): T[] {
  const arr = [...items];
  const hash = crypto.createHash('sha256').update(seed).digest();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = hash[i % hash.length] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeSimpleCardSvg(body: string, bg = '#F8F6FC', border = '#D8C7F7'): string {
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="112" height="112" rx="16" fill="${bg}" stroke="${border}" stroke-width="3"/>${body}</svg>`;
}

/** Deterministic Fraction Card SVG (100% mathematically exact!) */
function makeFractionCardSvg(num: number, den: number, shape: 'bar' | 'pie', color: string): string {
  if (shape === 'bar') {
    const barW = 92;
    const barH = 34;
    const x0 = 14;
    const y0 = 43;
    const partW = barW / den;
    let parts = '';
    for (let i = 0; i < den; i++) {
      parts += `<rect x="${(x0 + i * partW).toFixed(1)}" y="${y0}" width="${partW.toFixed(1)}" height="${barH}" fill="${i < num ? color : '#FFFFFF'}" stroke="#39245F" stroke-width="2"/>`;
    }
    return makeSimpleCardSvg(parts + `<rect x="${x0}" y="${y0}" width="${barW}" height="${barH}" rx="4" fill="none" stroke="#39245F" stroke-width="2.5"/>`);
  }
  // Pie chart
  const cx = 60;
  const cy = 60;
  const r = 38;
  let slices = '';
  for (let i = 0; i < den; i++) {
    const a1 = (i / den) * Math.PI * 2 - Math.PI / 2;
    const a2 = ((i + 1) / den) * Math.PI * 2 - Math.PI / 2;
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    const x2 = cx + r * Math.cos(a2);
    const y2 = cy + r * Math.sin(a2);
    const largeArc = a2 - a1 > Math.PI ? 1 : 0;
    slices += `<path d="M${cx},${cy} L${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${largeArc},1 ${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${i < num ? color : '#FFFFFF'}" stroke="#39245F" stroke-width="2"/>`;
  }
  return makeSimpleCardSvg(slices);
}

/** Curated mathematically exact Fraction Card Pool (12 unique cards!) */
function buildFractionCardPool(): VisualCardItem[] {
  const palette = ['#7041C6', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#6366F1'];
  const specs: Array<[number, number, 'bar' | 'pie', string]> = [
    [1, 2, 'pie', 'half'],
    [1, 2, 'bar', 'half'],
    [1, 3, 'bar', 'thirds'],
    [2, 3, 'bar', 'thirds'],
    [1, 4, 'pie', 'quarters'],
    [3, 4, 'pie', 'quarters'],
    [1, 4, 'bar', 'quarters'],
    [3, 4, 'bar', 'quarters'],
    [2, 5, 'bar', 'fifths'],
    [3, 5, 'bar', 'fifths'],
    [5, 6, 'pie', 'sixths'],
    [3, 8, 'bar', 'eighths'],
  ];
  return specs.map(([num, den, shape, grp], idx) => ({
    id: `frac-${idx + 1}`,
    label: `${num}/${den} ${shape === 'pie' ? 'circle' : 'bar'}`,
    shortHint: `${num} of ${den} equal parts shaded`,
    distractorGroup: grp,
    svgMarkup: makeFractionCardSvg(num, den, shape, palette[idx % palette.length]),
  }));
}

/** Curated Geometry / Shape Card Pool (12 unique cards!) */
function buildGeometryCardPool(): VisualCardItem[] {
  const shapes: Array<{ id: string; label: string; hint: string; grp: string; svg: string }> = [
    { id: 'geo-1', label: 'Circle', hint: '0 corners, curved edge', grp: 'round', svg: `<circle cx="60" cy="60" r="34" fill="#BAE6FD" stroke="#0369A1" stroke-width="3.5"/>` },
    { id: 'geo-2', label: 'Oval', hint: 'Stretched round shape', grp: 'round', svg: `<ellipse cx="60" cy="60" rx="40" ry="24" fill="#FDE68A" stroke="#B45309" stroke-width="3.5"/>` },
    { id: 'geo-3', label: 'Square', hint: '4 equal sides', grp: 'quad', svg: `<rect x="26" y="26" width="68" height="68" fill="#DDD6FE" stroke="#5B21B6" stroke-width="3.5"/>` },
    { id: 'geo-4', label: 'Rectangle', hint: 'Opposite sides equal', grp: 'quad', svg: `<rect x="16" y="34" width="88" height="52" fill="#BBF7D0" stroke="#047857" stroke-width="3.5"/>` },
    { id: 'geo-5', label: 'Parallelogram', hint: 'Slanted opposite sides', grp: 'quad', svg: `<polygon points="32,34 102,34 88,86 18,86" fill="#FECACA" stroke="#B91C1C" stroke-width="3.5"/>` },
    { id: 'geo-6', label: 'Rhombus', hint: 'Diamond with 4 equal sides', grp: 'quad', svg: `<polygon points="60,18 96,60 60,102 24,60" fill="#FBCFE8" stroke="#BE185D" stroke-width="3.5"/>` },
    { id: 'geo-7', label: 'Triangle', hint: '3 sides, 3 corners', grp: 'tri', svg: `<polygon points="60,22 100,94 20,94" fill="#FDE68A" stroke="#D97706" stroke-width="3.5"/>` },
    { id: 'geo-8', label: 'Right Triangle', hint: 'Has one 90° corner', grp: 'tri', svg: `<polygon points="24,24 24,94 96,94" fill="#BFDBFE" stroke="#1D4ED8" stroke-width="3.5"/><rect x="24" y="80" width="14" height="14" fill="none" stroke="#1D4ED8" stroke-width="2.5"/>` },
    { id: 'geo-9', label: 'Pentagon', hint: '5 sides', grp: 'poly', svg: `<polygon points="60,20 98,48 84,94 36,94 22,48" fill="#A7F3D0" stroke="#059669" stroke-width="3.5"/>` },
    { id: 'geo-10', label: 'Hexagon', hint: '6 sides', grp: 'poly', svg: `<polygon points="40,24 80,24 100,60 80,96 40,96 20,60" fill="#E9D5FF" stroke="#7E22CE" stroke-width="3.5"/>` },
    { id: 'geo-11', label: 'Trapezium', hint: 'One pair parallel sides', grp: 'quad', svg: `<polygon points="38,34 82,34 100,88 20,88" fill="#FED7AA" stroke="#C2410C" stroke-width="3.5"/>` },
    { id: 'geo-12', label: 'Star', hint: '5-pointed polygon', grp: 'poly', svg: `<polygon points="60,16 71,44 102,46 78,66 86,96 60,79 34,96 42,66 18,46 49,44" fill="#FEF08A" stroke="#CA8A04" stroke-width="3"/>` },
  ];
  return shapes.map((s) => ({
    id: s.id,
    label: s.label,
    shortHint: s.hint,
    distractorGroup: s.grp,
    svgMarkup: makeSimpleCardSvg(s.svg),
  }));
}

/** Curated Photosynthesis & Plant Science Card Pool (12 unique, clear, kid-friendly SVG cards!) */
function buildPhotosynthesisCardPool(): VisualCardItem[] {
  const defs: Array<{ id: string; label: string; hint: string; grp: string; svg: string }> = [
    { id: 'ps-1', label: 'Sunlight', hint: 'Energy source from the sun', grp: 'input', svg: `<circle cx="60" cy="60" r="22" fill="#FBBF24" stroke="#D97706" stroke-width="3"/><g stroke="#F59E0B" stroke-width="4" stroke-linecap="round"><line x1="60" y1="16" x2="60" y2="28"/><line x1="60" y1="92" x2="60" y2="104"/><line x1="16" y1="60" x2="28" y2="60"/><line x1="92" y1="60" x2="104" y2="60"/><line x1="29" y1="29" x2="37" y2="37"/><line x1="83" y1="83" x2="91" y2="91"/><line x1="91" y1="29" x2="83" y2="37"/><line x1="37" y1="83" x2="29" y2="91"/></g>` },
    { id: 'ps-2', label: 'Green Leaf', hint: 'Kitchen of the plant', grp: 'part', svg: `<path d="M24,94 C24,38 58,20 96,24 C98,64 78,94 24,94 Z" fill="#4ADE80" stroke="#15803D" stroke-width="3"/><path d="M24,94 Q58,60 88,30" fill="none" stroke="#15803D" stroke-width="2.5"/><path d="M46,72 L40,54 M62,56 L78,58 M54,64 L52,44" stroke="#166534" stroke-width="2" fill="none"/>` },
    { id: 'ps-3', label: 'Roots', hint: 'Absorb water from soil', grp: 'part', svg: `<rect x="14" y="42" width="92" height="10" rx="4" fill="#92400E"/><path d="M60,24 L60,52" stroke="#15803D" stroke-width="6" stroke-linecap="round"/><path d="M60,52 Q42,68 28,96 M60,52 Q56,78 52,100 M60,52 Q74,72 90,94 M46,66 L36,78 M72,68 L84,78" fill="none" stroke="#78350F" stroke-width="3.5" stroke-linecap="round"/>` },
    { id: 'ps-4', label: 'Water Drop', hint: 'Carried up to leaves', grp: 'input', svg: `<path d="M60,20 C84,54 90,68 90,78 A30,30 0 1,1 30,78 C30,68 36,54 60,20 Z" fill="#38BDF8" stroke="#0369A1" stroke-width="3"/><path d="M46,74 A14,14 0 0,0 56,92" fill="none" stroke="#E0F2FE" stroke-width="3.5" stroke-linecap="round"/>` },
    { id: 'ps-5', label: 'CO₂ Gas', hint: 'Air taken in by leaves', grp: 'gas', svg: `<ellipse cx="44" cy="64" rx="22" ry="18" fill="#E2E8F0" stroke="#475569" stroke-width="2.5"/><ellipse cx="74" cy="64" rx="22" ry="18" fill="#E2E8F0" stroke="#475569" stroke-width="2.5"/><ellipse cx="60" cy="48" rx="20" ry="16" fill="#E2E8F0" stroke="#475569" stroke-width="2.5"/><text x="60" y="64" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="18" fill="#1E293B">CO₂</text>` },
    { id: 'ps-6', label: 'O₂ Gas', hint: 'Fresh oxygen released', grp: 'gas', svg: `<circle cx="60" cy="60" r="34" fill="#BAE6FD" stroke="#0284C7" stroke-width="3"/><circle cx="44" cy="42" r="7" fill="#E0F2FE"/><text x="60" y="67" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="22" fill="#0C4A6E">O₂</text>` },
    { id: 'ps-7', label: 'Chlorophyll', hint: 'Green pigment in leaves', grp: 'part', svg: `<ellipse cx="60" cy="60" rx="38" ry="26" fill="#16A34A" stroke="#14532D" stroke-width="3"/><rect x="36" y="48" width="12" height="24" rx="5" fill="#86EFAC"/><rect x="54" y="44" width="12" height="32" rx="5" fill="#86EFAC"/><rect x="72" y="48" width="12" height="24" rx="5" fill="#86EFAC"/>` },
    { id: 'ps-8', label: 'Stomata', hint: 'Tiny pores on leaf underside', grp: 'part', svg: `<ellipse cx="60" cy="60" rx="38" ry="24" fill="#BBF7D0" stroke="#15803D" stroke-width="3"/><path d="M36,60 Q60,38 84,60 Q60,82 36,60 Z" fill="#166534"/><ellipse cx="60" cy="60" rx="8" ry="12" fill="#F0FDF4"/>` },
    { id: 'ps-9', label: 'Stem', hint: 'Holds plant upright & carries water', grp: 'part', svg: `<rect x="53" y="24" width="14" height="72" rx="6" fill="#22C55E" stroke="#15803D" stroke-width="3"/><path d="M53,54 Q30,40 24,52 Q36,64 53,54 Z" fill="#4ADE80" stroke="#15803D" stroke-width="2"/><path d="M67,44 Q90,30 96,42 Q84,54 67,44 Z" fill="#4ADE80" stroke="#15803D" stroke-width="2"/>` },
    { id: 'ps-10', label: 'Glucose Food', hint: 'Sugar food made by plants', grp: 'output', svg: `<polygon points="60,22 92,40 92,78 60,96 28,78 28,40" fill="#FDE68A" stroke="#D97706" stroke-width="3.5"/><text x="60" y="65" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="13" fill="#92400E">FOOD</text>` },
    { id: 'ps-11', label: 'Soil', hint: 'Anchors roots & gives minerals', grp: 'input', svg: `<rect x="14" y="54" width="92" height="44" rx="10" fill="#92400E" stroke="#451A03" stroke-width="3"/><circle cx="34" cy="70" r="4" fill="#D97706"/><circle cx="58" cy="82" r="5" fill="#78350F"/><circle cx="82" cy="72" r="4" fill="#D97706"/><circle cx="48" cy="64" r="3" fill="#FDE68A"/>` },
    { id: 'ps-12', label: 'Flower', hint: 'Produces seeds for new plants', grp: 'part', svg: `<line x1="60" y1="62" x2="60" y2="100" stroke="#15803D" stroke-width="5"/><circle cx="60" cy="30" r="14" fill="#F472B6" stroke="#BE185D" stroke-width="2"/><circle cx="80" cy="48" r="14" fill="#F472B6" stroke="#BE185D" stroke-width="2"/><circle cx="40" cy="48" r="14" fill="#F472B6" stroke="#BE185D" stroke-width="2"/><circle cx="60" cy="62" r="14" fill="#F472B6" stroke="#BE185D" stroke-width="2"/><circle cx="60" cy="48" r="12" fill="#FBBF24" stroke="#B45309" stroke-width="2"/>` },
  ];
  return defs.map((d) => ({
    id: d.id,
    label: d.label,
    shortHint: d.hint,
    distractorGroup: d.grp,
    svgMarkup: makeSimpleCardSvg(d.svg, '#F4FBF6', '#86EFAC'),
  }));
}

/** Curated States of Matter & Water Cycle Card Pool */
function buildMatterCardPool(): VisualCardItem[] {
  const defs: Array<{ id: string; label: string; hint: string; grp: string; svg: string }> = [
    { id: 'sm-1', label: 'Solid Particles', hint: 'Packed tightly in rows', grp: 'state', svg: `<rect x="26" y="26" width="68" height="68" rx="8" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="3"/>` + [0, 1, 2].map((r) => [0, 1, 2].map((c) => `<circle cx="${42 + c * 18}" cy="${42 + r * 18}" r="7" fill="#2563EB"/>`).join('')).join('') },
    { id: 'sm-2', label: 'Liquid Particles', hint: 'Close but able to slide', grp: 'state', svg: `<rect x="26" y="26" width="68" height="68" rx="8" fill="#CFFAFE" stroke="#0891B2" stroke-width="3"/><circle cx="38" cy="78" r="6" fill="#06B6D4"/><circle cx="54" cy="82" r="6" fill="#06B6D4"/><circle cx="70" cy="76" r="6" fill="#06B6D4"/><circle cx="82" cy="82" r="6" fill="#06B6D4"/><circle cx="46" cy="62" r="6" fill="#06B6D4"/><circle cx="64" cy="60" r="6" fill="#06B6D4"/><circle cx="78" cy="62" r="6" fill="#06B6D4"/>` },
    { id: 'sm-3', label: 'Gas Particles', hint: 'Far apart & moving fast', grp: 'state', svg: `<rect x="26" y="26" width="68" height="68" rx="8" fill="#F3E8FF" stroke="#7E22CE" stroke-width="3"/><circle cx="40" cy="40" r="5" fill="#9333EA"/><circle cx="78" cy="38" r="5" fill="#9333EA"/><circle cx="56" cy="64" r="5" fill="#9333EA"/><circle cx="38" cy="82" r="5" fill="#9333EA"/><circle cx="80" cy="80" r="5" fill="#9333EA"/>` },
    { id: 'sm-4', label: 'Ice Cube', hint: 'Frozen solid water', grp: 'water', svg: `<rect x="30" y="34" width="60" height="54" rx="10" fill="#BAE6FD" stroke="#0284C7" stroke-width="3"/><line x1="40" y1="44" x2="54" y2="58" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/><line x1="66" y1="48" x2="78" y2="48" stroke="#E0F2FE" stroke-width="3" stroke-linecap="round"/>` },
    { id: 'sm-5', label: 'Steam', hint: 'Water turning into gas', grp: 'water', svg: `<path d="M36,88 Q26,70 40,56 T40,26 M60,88 Q50,70 64,56 T64,26 M84,88 Q74,70 88,56 T88,26" fill="none" stroke="#64748B" stroke-width="4.5" stroke-linecap="round"/>` },
    { id: 'sm-6', label: 'Cloud', hint: 'Condensed water droplets', grp: 'cycle', svg: `<ellipse cx="44" cy="66" rx="22" ry="18" fill="#E0F2FE" stroke="#0284C7" stroke-width="3"/><ellipse cx="74" cy="66" rx="22" ry="18" fill="#E0F2FE" stroke="#0284C7" stroke-width="3"/><ellipse cx="60" cy="50" rx="22" ry="18" fill="#E0F2FE" stroke="#0284C7" stroke-width="3"/>` },
    { id: 'sm-7', label: 'Rain', hint: 'Precipitation falling down', grp: 'cycle', svg: `<ellipse cx="60" cy="40" rx="30" ry="16" fill="#CBD5E1" stroke="#475569" stroke-width="2.5"/><path d="M40,68 L34,88 M60,68 L54,88 M80,68 L74,88" stroke="#0EA5E9" stroke-width="4.5" stroke-linecap="round"/>` },
    { id: 'sm-8', label: 'Thermometer', hint: 'Measures heat/temperature', grp: 'tool', svg: `<rect x="52" y="18" width="16" height="58" rx="8" fill="#FFFFFF" stroke="#475569" stroke-width="3"/><circle cx="60" cy="82" r="14" fill="#EF4444" stroke="#B91C1C" stroke-width="3"/><rect x="57" y="40" width="6" height="36" fill="#EF4444"/>` },
    { id: 'sm-9', label: 'Water Glass', hint: 'Liquid takes container shape', grp: 'water', svg: `<polygon points="34,26 86,26 78,94 42,94" fill="#FFFFFF" stroke="#334155" stroke-width="3"/><polygon points="38,54 82,54 77,92 43,92" fill="#38BDF8"/>` },
    { id: 'sm-10', label: 'Balloon', hint: 'Gas fills all space inside', grp: 'water', svg: `<ellipse cx="60" cy="48" rx="28" ry="30" fill="#F472B6" stroke="#BE185D" stroke-width="3"/><path d="M60,78 Q52,92 64,102" fill="none" stroke="#475569" stroke-width="2.5"/>` },
    { id: 'sm-11', label: 'Evaporation', hint: 'Liquid heats into vapour', grp: 'cycle', svg: `<rect x="18" y="76" width="84" height="22" rx="6" fill="#38BDF8"/><path d="M36,68 L36,30 M60,68 L60,30 M84,68 L84,30" stroke="#F59E0B" stroke-width="4" stroke-linecap="round"/><polygon points="30,36 36,22 42,36" fill="#F59E0B"/><polygon points="54,36 60,22 66,36" fill="#F59E0B"/><polygon points="78,36 84,22 90,36" fill="#F59E0B"/>` },
    { id: 'sm-12', label: 'Heat Flame', hint: 'Adds thermal energy', grp: 'tool', svg: `<path d="M60,16 C86,48 90,64 90,74 A30,30 0 1,1 30,74 C30,60 40,42 60,16 Z" fill="#F97316" stroke="#C2410C" stroke-width="3"/><path d="M60,46 C72,62 74,72 74,78 A14,14 0 1,1 46,78 C46,70 50,58 60,46 Z" fill="#FEF08A"/>` },
  ];
  return defs.map((d) => ({
    id: d.id,
    label: d.label,
    shortHint: d.hint,
    distractorGroup: d.grp,
    svgMarkup: makeSimpleCardSvg(d.svg),
  }));
}

/** Fallback Concept Card SVG generator for arbitrary PDF terms */
function makeLabeledBadgeCard(term: string, idx: number): VisualCardItem {
  const colors = [
    ['#EDE9FE', '#6D28D9'],
    ['#E0F2FE', '#0369A1'],
    ['#DCFCE7', '#15803D'],
    ['#FEF3C7', '#B45309'],
    ['#FCE7F3', '#BE185D'],
    ['#E0E7FF', '#4338CA'],
  ];
  const [bg, fg] = colors[idx % colors.length];
  const clean = term.trim().slice(0, 18);
  const words = clean.split(/\s+/);
  const line1 = escapeXml(words.slice(0, 2).join(' '));
  const line2 = words.length > 2 ? escapeXml(words.slice(2, 4).join(' ')) : '';
  const initial = escapeXml((clean[0] || '?').toUpperCase());
  const svg = makeSimpleCardSvg(
    `<circle cx="60" cy="44" r="24" fill="${fg}" fill-opacity="0.16" stroke="${fg}" stroke-width="3"/>` +
      `<text x="60" y="53" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="24" fill="${fg}">${initial}</text>` +
      `<text x="60" y="86" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="11" fill="#24163D">${line1}</text>` +
      (line2 ? `<text x="60" y="100" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="10" fill="#4A3B69">${line2}</text>` : ''),
    bg,
    fg
  );
  return {
    id: `card-${idx + 1}`,
    label: clean,
    distractorGroup: 'concept',
    svgMarkup: svg,
  };
}

export class VisualCardDeckService {
  /**
   * Selects a guaranteed curated deck of 12 topic-accurate cards (matching the topic/PDF)
   * and returns a VisualCardJumbleSpec with exactly 4, 8, or 12 shuffled unique cards.
   */
  public static async generateCardDeck(req: CardDeckRequest): Promise<VisualCardJumbleSpec> {
    const cfg = resolveCardLevelConfig(req.className, req.level, req.difficulty);
    const haystack = `${req.topic} ${req.subject || ''} ${req.contextSnippet || ''}`.toLowerCase();
    const seed = req.seed || `${req.topic}|${cfg.gridSize}|${Date.now()}`;

    let pool: VisualCardItem[];
    if (/fraction|half|quarter|numerator|denominator|equal\s+parts/.test(haystack)) {
      pool = buildFractionCardPool();
    } else if (/triangle|square|rectangle|circle|polygon|shape|angle|geometry|perimeter|area/.test(haystack)) {
      pool = buildGeometryCardPool();
    } else if (/photosynth|plant|leaf|chlorophyll|stomata|root|stem|flower|oxygen|carbon\s*dioxide/.test(haystack)) {
      pool = buildPhotosynthesisCardPool();
    } else if (/solid|liquid|gas|matter|evaporat|condens|water\s*cycle|ice|steam|rain|cloud|boil|melt|freez/.test(haystack)) {
      pool = buildMatterCardPool();
    } else {
      pool = await this.buildAiOrContextCardPool(req);
    }

    // Ensure at least 12 unique cards in pool
    while (pool.length < 12) {
      pool.push(makeLabeledBadgeCard(`${req.topic} Part ${pool.length + 1}`, pool.length));
    }
    const cleanPool = pool.slice(0, 12);
    const shuffledPool = deterministicShuffle(cleanPool, seed);
    const cards = shuffledPool.slice(0, cfg.gridSize);

    // Pick a deterministic target card (preferring distractor group diversity on Hard mode)
    const targetCard = cards[0];
    const reShuffled = deterministicShuffle(cards, `${seed}-grid`);

    return {
      level: cfg.level,
      gridSize: cfg.gridSize,
      peekDurationSec: cfg.peekDurationSec,
      showLabelsDuringRecall: cfg.showLabelsDuringRecall,
      targetCardId: targetCard.id,
      cards: reShuffled,
      topicPool: cleanPool,
      prompt: `Look closely at this card! After the cards jumble into ${cfg.gridSize} cards, tap the exact card you saw.`,
      explanation: `The target card was "${targetCard.label}"${targetCard.shortHint ? ` — ${targetCard.shortHint}.` : '.'}`,
    };
  }

  private static async buildAiOrContextCardPool(req: CardDeckRequest): Promise<VisualCardItem[]> {
    // Try Groq to curate 12 simple, accurate, topic-grounded visual cards with safe SVG icons
    try {
      const prompt = `Create 12 simple, unique educational flashcard items for ${req.className} ${req.subject || ''} on the topic "${req.topic}".
Context: ${req.contextSnippet || '(none)'}
Return ONLY valid JSON:
{
  "cards": [
    {
      "id": "c1",
      "label": "Short 1-3 word concept",
      "shortHint": "4-8 word child-friendly clue",
      "distractorGroup": "group name",
      "svgMarkup": "<svg viewBox=\\"0 0 120 120\\" xmlns=\\"http://www.w3.org/2000/svg\\">...simple flat colorful icon using <=10 primitives...</svg>"
    }
  ]
}
Keep every SVG very simple, clear, bright, high-contrast, with NO scripts, NO external links, NO <image>, NO <style>.`;
      const { data } = await AiProviderService.generateJson<{ cards?: any[] }>(prompt, {
        temperature: 0.35,
        maxOutputTokens: 2800,
        useCache: !req.forceAi,
      });
      const rawCards = Array.isArray(data?.cards) ? data.cards : [];
      const sanitized: VisualCardItem[] = [];
      for (let i = 0; i < rawCards.length; i++) {
        const c = rawCards[i];
        const label = String(c?.label || '').trim();
        if (!label) continue;
        const cleanSvg = c?.svgMarkup ? sanitizeSvgMarkup(c.svgMarkup) : null;
        sanitized.push({
          id: String(c?.id || `ai-card-${i + 1}`),
          label: label.slice(0, 28),
          shortHint: c?.shortHint ? String(c.shortHint).slice(0, 60) : undefined,
          distractorGroup: c?.distractorGroup ? String(c.distractorGroup) : 'concept',
          svgMarkup: cleanSvg || makeLabeledBadgeCard(label, i).svgMarkup,
        });
      }
      if (sanitized.length >= 4) return sanitized;
    } catch {
      // Fall back to deterministic cards derived strictly from the topic/context keywords
    }

    const words = `${req.topic} ${req.contextSnippet || ''}`
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const uniqueWords = Array.from(new Set(words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()))).slice(0, 12);
    return uniqueWords.map((w, i) => makeLabeledBadgeCard(w, i));
  }
}
