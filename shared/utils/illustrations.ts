import { DiagramEdgeInput, DiagramNodeInput, DiagramLayout, layoutDiagram, NODE_COLORS } from './visualEngine';

/**
 * VarchLearn illustration library.
 *
 * Hand-built vector scenes (plain SVG strings, no CSS, filters or scripts) that render identically in the student
 * app (react-native-svg `SvgXml`) and the admin portal (inline `<svg>`). Each scene declares "hotspots": named
 * anchor points in a 0..100 space where interactive labels sit on the artwork.
 */

export interface IllustrationHotspot {
  key: string;
  /** matches a diagram part label (case-insensitive) */
  match: RegExp;
  x: number;
  y: number;
  /** emoji used when the part has no icon of its own */
  emoji: string;
}

export interface Illustration {
  id: string;
  /** topic / title words that suggest this scene */
  topic: RegExp;
  svg: string;
  hotspots: IllustrationHotspot[];
}

const petals = Array.from({ length: 10 }, (_, i) => {
  const a = i * 36;
  return `<g transform="rotate(${a} 50 25)"><ellipse cx="50" cy="17.2" rx="4.3" ry="8.2" fill="url(#pl-petal)"/><path d="M50 10.5 L50 22" stroke="#FF9CBB" stroke-width="0.35" opacity="0.7"/></g>`;
}).join('');

const grass = Array.from({ length: 22 }, (_, i) => {
  const x = 2 + i * 4.6;
  const h = 2.4 + ((i * 7) % 5) * 0.6;
  return `<path d="M${x} 61 Q${x + 0.6} ${61 - h} ${x + 1.6} ${61 - h - 0.8} Q${x + 1.4} ${61 - h / 2} ${x + 2.4} 61 Z" fill="${i % 2 ? '#4CAF50' : '#3E9B45'}"/>`;
}).join('');

const stones = [
  [14, 72, 2.4, 1.5], [82, 69, 2.8, 1.7], [24, 86, 2, 1.3], [74, 84, 2.6, 1.6], [88, 90, 2, 1.2], [10, 92, 2.2, 1.3], [60, 93, 2, 1.2],
]
  .map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#A8845C" opacity="0.65"/><ellipse cx="${x - 0.5}" cy="${y - 0.4}" rx="${rx * 0.55}" ry="${ry * 0.5}" fill="#D2B48C" opacity="0.5"/>`)
  .join('');

const rootHairs = [
  [46, 70, 43, 72], [44, 74, 41, 75], [38, 80, 35, 79], [35, 76, 32, 77], [54, 72, 57, 74], [57, 76, 60, 77], [64, 82, 67, 82], [62, 86, 65, 88], [42, 86, 39, 88], [49, 84, 46, 86], [51, 88, 54, 90],
]
  .map(([x1, y1, x2, y2]) => `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="#F1DDB8" stroke-width="0.45" stroke-linecap="round"/>`)
  .join('');

const PLANT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs>
<linearGradient id="pl-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8FD3FF"/><stop offset="0.65" stop-color="#D9F1FF"/><stop offset="1" stop-color="#F2FBFF"/></linearGradient>
<linearGradient id="pl-soil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8A5A31"/><stop offset="0.5" stop-color="#6E4524"/><stop offset="1" stop-color="#4E2F17"/></linearGradient>
<radialGradient id="pl-sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFF6B8"/><stop offset="0.45" stop-color="#FFD93D"/><stop offset="1" stop-color="#FFB000"/></radialGradient>
<radialGradient id="pl-glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFF3A0" stop-opacity="0.8"/><stop offset="1" stop-color="#FFF3A0" stop-opacity="0"/></radialGradient>
<linearGradient id="pl-stem" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2F8F3F"/><stop offset="0.5" stop-color="#5CC15A"/><stop offset="1" stop-color="#2F8F3F"/></linearGradient>
<linearGradient id="pl-leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7FDB6A"/><stop offset="1" stop-color="#2E9B47"/></linearGradient>
<linearGradient id="pl-petal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB3CC"/><stop offset="1" stop-color="#F0508A"/></linearGradient>
<radialGradient id="pl-core" cx="0.4" cy="0.35" r="0.7"><stop offset="0" stop-color="#FFE680"/><stop offset="1" stop-color="#F59E0B"/></radialGradient>
<linearGradient id="pl-root" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6E3BF"/><stop offset="1" stop-color="#DDB886"/></linearGradient>
</defs>
<rect width="100" height="61" fill="url(#pl-sky)"/>
<circle cx="14" cy="14" r="15" fill="url(#pl-glow)"/>
<g stroke="#FFC933" stroke-width="1.1" stroke-linecap="round" opacity="0.9"><path d="M14 2.5 V5.5"/><path d="M14 22.5 V25.5"/><path d="M2.5 14 H5.5"/><path d="M22.5 14 H25.5"/><path d="M6 6 L8 8"/><path d="M20 20 L22 22"/><path d="M22 6 L20 8"/><path d="M6 22 L8 20"/></g>
<circle cx="14" cy="14" r="6.8" fill="url(#pl-sun)"/>
<g fill="#FFFFFF" opacity="0.95"><ellipse cx="76" cy="14" rx="9" ry="3.6"/><ellipse cx="82" cy="11.4" rx="6.4" ry="3.6"/><ellipse cx="70" cy="12.4" rx="5.4" ry="3"/></g>
<g fill="#FFFFFF" opacity="0.8"><ellipse cx="38" cy="9" rx="6.4" ry="2.4"/><ellipse cx="42" cy="7.4" rx="4" ry="2.2"/></g>
<path d="M0 54 Q18 47 36 54 T72 53 T100 52 V62 H0 Z" fill="#B9E4A3"/>
<rect y="60" width="100" height="40" fill="url(#pl-soil)"/>
<path d="M0 60.5 H100" stroke="#3E9B45" stroke-width="2.4"/>
${grass}
<path d="M0 70 Q25 67 50 71 T100 69" stroke="#5E3A1D" stroke-width="0.5" fill="none" opacity="0.6"/>
<path d="M0 82 Q30 79 55 83 T100 81" stroke="#43280F" stroke-width="0.5" fill="none" opacity="0.6"/>
${stones}
<g fill="none" stroke="url(#pl-root)" stroke-linecap="round">
<path d="M50 61 C50.4 70 49.4 79 50 92" stroke-width="2.1"/>
<path d="M50 65 C44 68 38 70 32 79" stroke-width="1.4"/>
<path d="M50 67 C56 70 62 73 68 82" stroke-width="1.4"/>
<path d="M50 74 C46 78 42 84 38 91" stroke-width="1.1"/>
<path d="M50 77 C54 81 58 86 62 92" stroke-width="1.1"/>
<path d="M44 68.5 C41 71 39 72 36 73" stroke-width="0.8"/>
<path d="M57 71 C60 73 62 75 65 76" stroke-width="0.8"/>
</g>
${rootHairs}
<path d="M48.7 61 C49 52 49.4 43 49.2 31 L51.2 31 C51.4 43 51.4 52 51.7 61 Z" fill="url(#pl-stem)"/>
<path d="M50 61 C50.1 50 50.2 42 50.1 32" stroke="#8EE389" stroke-width="0.35" fill="none" opacity="0.7"/>
<path d="M50.2 52 C44 46.5 34 45 26.5 48.5 C32 56 43 57 50.2 52 Z" fill="url(#pl-leaf)"/>
<path d="M50 52 C43 50 35 49.5 28 48.8" stroke="#2A7F3B" stroke-width="0.5" fill="none"/>
<path d="M44 50.6 L40 54 M38.6 50 L35 53 M33.5 49.4 L30.5 51.6" stroke="#2A7F3B" stroke-width="0.35" opacity="0.8"/>
<path d="M50.4 44.5 C56 37.5 66 35 74 38 C69 46.5 58 48.5 50.4 44.5 Z" fill="url(#pl-leaf)"/>
<path d="M50.6 44.4 C57 41.5 65 38.8 73 38.2" stroke="#2A7F3B" stroke-width="0.5" fill="none"/>
<path d="M56 42.4 L58.5 38.6 M61 40.4 L63.5 36.6 M66 39 L68 36" stroke="#2A7F3B" stroke-width="0.35" opacity="0.8"/>
<path d="M47 30.5 C48.5 33.5 51.5 33.5 53 30.5 C52 32 48 32 47 30.5 Z" fill="#2F8F3F" stroke="#2F8F3F" stroke-width="0.6"/>
${petals}
<circle cx="50" cy="25" r="5.2" fill="url(#pl-core)"/>
<g fill="#C77700" opacity="0.8"><circle cx="48.6" cy="23.8" r="0.5"/><circle cx="51.2" cy="24.2" r="0.5"/><circle cx="49.8" cy="26.4" r="0.5"/><circle cx="52" cy="26.2" r="0.45"/><circle cx="48" cy="26" r="0.45"/></g>
<g transform="translate(70 24)"><ellipse cx="0" cy="0" rx="2.8" ry="2.1" fill="#FFCB2E"/><path d="M-1 -2 V2 M0.8 -2.1 V2.1" stroke="#3B2A12" stroke-width="0.8"/><ellipse cx="-1.4" cy="-2.6" rx="1.7" ry="1.1" fill="#E6F6FF" opacity="0.9"/><ellipse cx="0.8" cy="-2.8" rx="1.7" ry="1.1" fill="#E6F6FF" opacity="0.9"/><circle cx="2.4" cy="-0.2" r="0.35" fill="#3B2A12"/></g>
</svg>`;

const SPARKS = Array.from({ length: 5 }, (_, i) => `<path d="M${60 + i * 5} ${60 - (i % 2) * 2} q2 -4 0 -8 q-2 -4 0 -8" stroke="#FFFFFF" stroke-width="0.9" stroke-linecap="round" fill="none" opacity="0.85"/>`).join('');
const WAVES = Array.from({ length: 6 }, (_, i) => `<path d="M${-4 + i * 20} ${74 + (i % 2) * 5} q5 -3 10 0 t10 0" stroke="#FFFFFF" stroke-width="0.7" fill="none" opacity="0.55"/>`).join('');
const RAIN = Array.from({ length: 6 }, (_, i) => `<path d="M${13 + i * 4.6} ${31 + (i % 3) * 3} l-1.2 4" stroke="#4FB4FF" stroke-width="1" stroke-linecap="round"/>`).join('');

const WATER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs>
<linearGradient id="wc-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6EC6FF"/><stop offset="1" stop-color="#E4F6FF"/></linearGradient>
<linearGradient id="wc-sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2D9CDB"/><stop offset="1" stop-color="#0B5FA5"/></linearGradient>
<linearGradient id="wc-mtn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9AA5B8"/><stop offset="1" stop-color="#5D6B82"/></linearGradient>
<radialGradient id="wc-sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFF6B8"/><stop offset="0.5" stop-color="#FFD93D"/><stop offset="1" stop-color="#FFB000"/></radialGradient>
<radialGradient id="wc-glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFF3A0" stop-opacity="0.85"/><stop offset="1" stop-color="#FFF3A0" stop-opacity="0"/></radialGradient>
<linearGradient id="wc-cloud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#C9D6E8"/></linearGradient>
</defs>
<rect width="100" height="100" fill="url(#wc-sky)"/>
<circle cx="86" cy="13" r="15" fill="url(#wc-glow)"/>
<circle cx="86" cy="13" r="6.6" fill="url(#wc-sun)"/>
<g stroke="#FFC933" stroke-width="1" stroke-linecap="round"><path d="M86 2.6 V5"/><path d="M75.6 13 H78"/><path d="M78.6 5.6 L80.2 7.2"/><path d="M94 7.2 L92.4 8.8"/></g>
<path d="M0 68 L13 48 L24 60 L40 40 L56 68 Z" fill="url(#wc-mtn)"/>
<path d="M40 40 L36 46 L39.4 44.6 L41.4 47 L43.6 44.2 L46 46 Z" fill="#FFFFFF" opacity="0.95"/>
<path d="M13 48 L10.4 52.6 L13 51.8 L15 53.4 Z" fill="#FFFFFF" opacity="0.9"/>
<path d="M40 48 C42 56 38 62 43 69" stroke="#69C7FF" stroke-width="1.5" fill="none" stroke-linecap="round" opacity="0.9"/>
<path d="M0 66 Q25 62 50 66 T100 64 V100 H0 Z" fill="url(#wc-sea)"/>
${WAVES}
${SPARKS}
<g fill="url(#wc-cloud)"><ellipse cx="22" cy="22" rx="13" ry="5.6"/><ellipse cx="29" cy="18.6" rx="8.6" ry="5.4"/><ellipse cx="15" cy="19.6" rx="7.4" ry="4.4"/></g>
<g fill="#B8C6DC" opacity="0.85"><ellipse cx="22" cy="25" rx="11" ry="2.2"/></g>
${RAIN}
<g fill="url(#wc-cloud)" opacity="0.95"><ellipse cx="62" cy="38" rx="9" ry="3.6"/><ellipse cx="67" cy="35.6" rx="6" ry="3.6"/></g>
<g stroke="#FFFFFF" stroke-width="1.3" stroke-linecap="round" fill="none"><path d="M72 62 V50"/><path d="M69.6 53 L72 49.6 L74.4 53"/><path d="M82 61 V52"/><path d="M79.8 54.6 L82 51.6 L84.2 54.6"/></g>
</svg>`;

export const ILLUSTRATIONS: Illustration[] = [
  {
    id: 'plant',
    topic: /plant|flower|root|leaf|leaves|stem|seed|germinat|photosynth|garden|botan/i,
    svg: PLANT_SVG,
    hotspots: [
      { key: 'flower', match: /flower|bloom|petal|blossom/i, x: 50, y: 24, emoji: '🌸' },
      { key: 'leaf', match: /leaf|leaves|foliage/i, x: 64, y: 41, emoji: '🍃' },
      { key: 'stem', match: /stem|trunk|stalk/i, x: 50, y: 55, emoji: '🌿' },
      { key: 'roots', match: /root/i, x: 50, y: 82, emoji: '🌱' },
    ],
  },
  {
    id: 'water-cycle',
    topic: /water cycle|evaporat|condens|precipit|rain|cloud|hydrolog/i,
    svg: WATER_SVG,
    hotspots: [
      { key: 'sun', match: /\bsun\b|solar|sunlight|heat energy/i, x: 86, y: 13, emoji: '☀️' },
      { key: 'condensation', match: /condens|cloud/i, x: 22, y: 21, emoji: '☁️' },
      { key: 'precipitation', match: /precipit|rain|snow/i, x: 22, y: 42, emoji: '🌧️' },
      { key: 'collection', match: /collect|runoff|river|ocean|\bsea\b|lake/i, x: 50, y: 85, emoji: '🌊' },
      { key: 'evaporation', match: /evaporat|vapou?r/i, x: 76, y: 54, emoji: '♨️' },
    ],
  },
];

export interface IllustrationMatch<T> {
  illustration: Illustration;
  /** items that landed on a hotspot, with the point they sit on */
  placed: Array<{ item: T; hotspot: IllustrationHotspot }>;
}

/**
 * Finds an illustration whose artwork can show these diagram parts. At least `min` parts must land on distinct
 * hotspots, and the topic text must suggest the same subject, so unrelated diagrams never get the wrong picture.
 */
export function matchIllustration<T extends { label?: string }>(
  topicText: string,
  items: T[],
  min = 3
): IllustrationMatch<T> | null {
  for (const illustration of ILLUSTRATIONS) {
    if (!illustration.topic.test(topicText) && !items.some((i) => illustration.hotspots.some((h) => h.match.test(i.label || '')))) continue;
    const used = new Set<string>();
    const placed: IllustrationMatch<T>['placed'] = [];
    for (const item of items) {
      const hotspot = illustration.hotspots.find((h) => !used.has(h.key) && h.match.test(item.label || ''));
      if (hotspot) {
        used.add(hotspot.key);
        placed.push({ item, hotspot });
      }
    }
    if (placed.length >= Math.min(min, items.length) && placed.length >= 2) return { illustration, placed };
  }
  return null;
}

/** Illustration for a whole topic (used where no individual parts are needed, e.g. jigsaw pictures). */
export function illustrationForTopic(topicText: string): Illustration | null {
  return ILLUSTRATIONS.find((i) => i.topic.test(topicText)) ?? null;
}


export interface ResolvedDiagram extends DiagramLayout {
  /** when set, draw this artwork behind the hotspots (edges are omitted: the artwork shows the relationships) */
  illustration: Illustration | null;
}

/**
 * One call for every diagram: if a professional illustration fits the parts, hotspots sit on the artwork;
 * otherwise the parts are auto-laid-out as an emoji diagram. Never throws and never returns overlapping nodes.
 */
export function resolveDiagram(
  topicText: string,
  rawNodes: DiagramNodeInput[] | undefined,
  rawEdges: DiagramEdgeInput[] | undefined
): ResolvedDiagram {
  const nodes = (rawNodes || []).filter((n) => n && (n.label || n.id));
  const match = matchIllustration(topicText, nodes);
  if (match) {
    const laid = match.placed.map(({ item, hotspot }, i) => ({
      id: String(item.id || `node_${i + 1}`),
      label: String(item.label || hotspot.key),
      description: String(item.description || item.role || '').trim(),
      x: hotspot.x,
      y: hotspot.y,
      emoji: item.emoji || item.icon || hotspot.emoji,
      color: item.color && /^#[0-9a-f]{3,8}$/i.test(item.color) ? item.color : NODE_COLORS[i % NODE_COLORS.length],
      index: i,
    }));
    return { nodes: laid, edges: [], strategy: 'provided', illustration: match.illustration };
  }
  return { ...layoutDiagram(nodes, rawEdges), illustration: null };
}
