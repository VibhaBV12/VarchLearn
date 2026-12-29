import React from 'react';
import { QuestionVisualDiagram, VisualOptionDiagram } from '../../../shared/types';

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  'twenty-four': 24, thirty: 30,
};

function parseSmallNumber(token?: string): number | null {
  if (!token) return null;
  const cleaned = token.trim().toLowerCase();
  if (/^\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return cleaned in NUMBER_WORDS ? NUMBER_WORDS[cleaned] : null;
}

const NUM_TOKEN = '(?:\\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:-four)?|thirty)';

/**
 * Strict client-side SVG sanitizer (defense in depth alongside backend sanitizer).
 * Rejects any script/event/external resource/non-vector tag before rendering inline SVG.
 */
const SAFE_SVG_TAGS = new Set([
  'svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path',
  'text', 'tspan', 'defs', 'lineargradient', 'radialgradient', 'stop', 'marker',
  'clippath', 'title', 'desc',
]);

export function sanitizeSvgForBrowser(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let svg = raw.trim();
  const startIdx = svg.search(/<svg\b/i);
  const endIdx = svg.toLowerCase().lastIndexOf('</svg>');
  if (startIdx < 0 || endIdx < startIdx) return null;
  svg = svg.slice(startIdx, endIdx + 6).trim();
  if (/\\"/.test(svg)) {
    svg = svg.replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\n/g, ' ').replace(/\\t/g, ' ');
  }
  if (svg.length < 40 || svg.length > 28000) return null;
  if (/\son[a-z]+\s*=/i.test(svg)) return null;
  if (/javascript\s*:|vbscript\s*:|expression\s*\(|data\s*:/i.test(svg)) return null;
  if (/url\s*\(\s*['"]?\s*(?!#)/i.test(svg)) return null;
  if (/(?:xlink:)?href\s*=\s*['"]\s*(?!#)/i.test(svg)) return null;
  const tagRe = /<\s*\/?\s*([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/g;
  let m: RegExpExecArray | null;
  let primCount = 0;
  while ((m = tagRe.exec(svg)) !== null) {
    const tag = m[1].toLowerCase();
    if (!SAFE_SVG_TAGS.has(tag)) return null;
    if (['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text'].includes(tag)) primCount++;
  }
  return primCount >= 2 ? svg : null;
}

/**
 * Defense-in-depth client-side spoiler scrubber: removes <text> elements inside SVGs
 * that leak quiz answer options on "Which picture/image/flower shows..." questions.
 */
function stripSpoilerTextFromSvg(svg: string, options: string[] = [], prompt = ''): string {
  if (!svg || !options.length) return svg;
  if (!/\bwhich\s+(?:picture|image|diagram|illustration|photo|flower|shape|animal|plant|object|card|drawing|figure|one)\b/i.test(prompt)) {
    return svg;
  }
  const generic = new Set(['white', 'black', 'red', 'blue', 'yellow', 'green', 'pink', 'orange', 'purple', 'brown', 'with', 'from', 'that', 'this', 'have', 'shows', 'option', 'image', 'picture', 'diagram', 'flower', 'plant', 'only', 'both', 'none', 'more', 'less', 'part', 'step']);
  const phrases: string[] = [];
  const tokens = new Set<string>();
  for (const opt of options) {
    const clean = String(opt || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean.length >= 4) phrases.push(clean);
    for (const w of clean.split(' ')) {
      if (w.length >= 4 && !generic.has(w)) tokens.add(w);
    }
  }
  if (!phrases.length && !tokens.size) return svg;
  return svg.replace(/<text\b[^>]*>([\s\S]*?)<\/text>/gi, (full, inner) => {
    const plain = String(inner || '').replace(/<[^>]+>/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!plain || /^[a-d1-9]$/.test(plain)) return full;
    if (phrases.some((p) => plain === p || (p.length >= 5 && plain.includes(p)))) return '';
    if (plain.split(' ').some((w) => tokens.has(w))) return '';
    return full;
  });
}

const FLOWER_WORD_RE = /\b(jasmine|dahlia|chrysanthemum|hibiscus|rose|lotus|sunflower|marigold|lily|tulip|daisy)\b/i;

export function isPictureIdentifyQuestion(prompt: string, options: string[]): boolean {
  return (
    options.length >= 2 &&
    /\bwhich\s+(?:picture|image|diagram|illustration|photo|flower|drawing|figure)\b/i.test(prompt || '') &&
    options.some((o) => FLOWER_WORD_RE.test(String(o || '')))
  );
}

function buildFlowerColor(text: string, fallback: string) {
  const t = text.toLowerCase();
  if (/\bwhite\b/.test(t)) return { petal: '#FFFFFF', petalDark: '#94A3B8', center: '#FBBF24' };
  if (/\byellow|gold/.test(t)) return { petal: '#FACC15', petalDark: '#D97706', center: '#92400E' };
  if (/\bred|crimson|scarlet/.test(t)) return { petal: '#EF4444', petalDark: '#991B1B', center: '#FDE047' };
  if (/\bblue|indigo|violet/.test(t)) return { petal: '#3B82F6', petalDark: '#1E3A8A', center: '#FDE047' };
  if (/\bpink|magenta|rose/.test(t)) return { petal: '#F472B6', petalDark: '#BE185D', center: '#FDE047' };
  if (/\borange|marigold/.test(t)) return { petal: '#FB923C', petalDark: '#C2410C', center: '#78350F' };
  if (/\bpurple|lavender/.test(t)) return { petal: '#A855F7', petalDark: '#6B21A8', center: '#FDE047' };
  return { petal: fallback, petalDark: '#64748B', center: '#FBBF24' };
}

function drawRichFlowerSvg(optionText: string, cx: number, cy: number): string {
  const t = optionText.toLowerCase();
  const leaves =
    `<path d="M${cx},${cy + 14} Q${cx - 3},${cy + 36} ${cx},${cy + 56}" stroke="#15803D" stroke-width="4.5" stroke-linecap="round" fill="none"/>` +
    `<path d="M${cx - 2},${cy + 40} Q${cx - 28},${cy + 26} ${cx - 34},${cy + 46} Q${cx - 16},${cy + 52} ${cx - 2},${cy + 40} Z" fill="#22C55E" stroke="#15803D" stroke-width="1.8"/>` +
    `<path d="M${cx + 2},${cy + 36} Q${cx + 28},${cy + 22} ${cx + 34},${cy + 42} Q${cx + 16},${cy + 48} ${cx + 2},${cy + 36} Z" fill="#16A34A" stroke="#15803D" stroke-width="1.8"/>`;

  if (/jasmine/.test(t)) {
    const c = buildFlowerColor(t, '#FFFFFF');
    let p = '';
    for (let i = 0; i < 6; i++) p += `<g transform="translate(${cx},${cy}) rotate(${i * 60 - 90})"><path d="M0,0 C-9,-12 -8,-28 0,-38 C8,-28 9,-12 0,0 Z" fill="${c.petal}" stroke="${c.petalDark}" stroke-width="1.8"/></g>`;
    return leaves + p + `<circle cx="${cx}" cy="${cy}" r="6.5" fill="${c.center}" stroke="#D97706" stroke-width="1.5"/><circle cx="${cx}" cy="${cy}" r="2.2" fill="#FEF3C7"/>`;
  }
  if (/dahlia/.test(t)) {
    const c = buildFlowerColor(t, '#EF4444');
    let p = '';
    for (let i = 0; i < 12; i++) p += `<g transform="translate(${cx},${cy}) rotate(${i * 30})"><path d="M0,0 C-8,-12 -7,-30 0,-40 C7,-30 8,-12 0,0 Z" fill="${c.petalDark}" stroke="#7F1D1D" stroke-width="0.9"/></g>`;
    for (let i = 0; i < 12; i++) p += `<g transform="translate(${cx},${cy}) rotate(${i * 30 + 15})"><path d="M0,0 C-7,-10 -6,-24 0,-31 C6,-24 7,-10 0,0 Z" fill="${c.petal}" stroke="#FCA5A5" stroke-width="0.8"/></g>`;
    for (let i = 0; i < 8; i++) p += `<g transform="translate(${cx},${cy}) rotate(${i * 45})"><path d="M0,0 C-5,-8 -4,-16 0,-20 C4,-16 5,-8 0,0 Z" fill="#FCA5A5"/></g>`;
    return leaves + p + `<circle cx="${cx}" cy="${cy}" r="7" fill="${c.center}"/>`;
  }
  if (/chrysanthemum|marigold|daisy/.test(t)) {
    const isDaisy = /daisy/.test(t);
    const c = buildFlowerColor(t, isDaisy ? '#FFFFFF' : '#FACC15');
    const n = isDaisy ? 12 : 18;
    let p = '';
    for (let i = 0; i < n; i++) {
      const len = isDaisy ? 38 : i % 2 === 0 ? 39 : 33;
      p += `<g transform="translate(${cx},${cy}) rotate(${(i * 360) / n})"><ellipse cx="0" cy="${-len / 2 - 4}" rx="5" ry="${len / 2}" fill="${i % 2 === 0 ? c.petal : c.petalDark}" stroke="${c.petalDark}" stroke-width="0.8"/></g>`;
    }
    return leaves + p + `<circle cx="${cx}" cy="${cy}" r="11" fill="${c.center}" stroke="#78350F" stroke-width="1.2"/>`;
  }
  if (/hibiscus/.test(t)) {
    const c = buildFlowerColor(t, '#3B82F6');
    let p = '';
    for (let i = 0; i < 5; i++) p += `<g transform="translate(${cx},${cy}) rotate(${i * 72 - 90})"><path d="M0,0 C-18,-10 -22,-32 -10,-39 C-2,-42 2,-42 10,-39 C22,-32 18,-10 0,0 Z" fill="${c.petal}" stroke="${c.petalDark}" stroke-width="1.6"/></g>`;
    return leaves + p + `<circle cx="${cx}" cy="${cy}" r="9" fill="${c.petalDark}" fill-opacity="0.55"/><line x1="${cx}" y1="${cy}" x2="${cx + 12}" y2="${cy - 26}" stroke="#FDE047" stroke-width="3.2" stroke-linecap="round"/><circle cx="${cx + 12}" cy="${cy - 27}" r="3.5" fill="#EF4444"/><circle cx="${cx + 7}" cy="${cy - 22}" r="2.2" fill="#FEF08A"/>`;
  }
  const c = buildFlowerColor(t, '#F472B6');
  let p = '';
  for (let i = 0; i < 5; i++) p += `<g transform="translate(${cx},${cy}) rotate(${i * 72 - 90})"><path d="M0,0 C-14,-12 -15,-30 0,-38 C15,-30 14,-12 0,0 Z" fill="${c.petal}" stroke="${c.petalDark}" stroke-width="1.6"/></g>`;
  return leaves + p + `<circle cx="${cx}" cy="${cy}" r="9" fill="${c.center}" stroke="#B45309" stroke-width="1.2"/>`;
}

function buildFlowerGridSvg(options: string[]): string {
  const pos = [
    { x: 10, y: 10, cx: 142, cy: 76 },
    { x: 286, y: 10, cx: 418, cy: 76 },
    { x: 10, y: 166, cx: 142, cy: 232 },
    { x: 286, y: 166, cx: 418, cy: 232 },
  ];
  const cards = options.slice(0, 4).map((opt, idx) => {
    const p = pos[idx];
    const letter = String.fromCharCode(65 + idx);
    return `<rect x="${p.x}" y="${p.y}" width="264" height="144" rx="16" fill="#FFFFFF" stroke="#D8C7F7" stroke-width="2.5"/>` +
      `<rect x="${p.x + 10}" y="${p.y + 10}" width="28" height="28" rx="8" fill="#5B21B6"/>` +
      `<text x="${p.x + 24}" y="${p.y + 29}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="14" fill="#FFFFFF">${letter}</text>` +
      drawRichFlowerSvg(opt, p.cx, p.cy);
  }).join('');
  return `<svg viewBox="0 0 560 320" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet"><rect x="0" y="0" width="560" height="320" rx="20" fill="#F8F6FC"/>${cards}</svg>`;
}

/**
 * Returns true ONLY if the diagram object contains actual renderable geometry/data.
 * Prevents empty AI shells like { kind: "labeled_diagram" } from short-circuiting fallback parsing.
 */
export function isRenderableDiagram(diagram: any): diagram is QuestionVisualDiagram {
  if (!diagram || typeof diagram !== 'object' || typeof diagram.kind !== 'string') return false;
  switch (diagram.kind) {
    case 'flow_options':
      return (
        Array.isArray(diagram.optionDiagrams) &&
        diagram.optionDiagrams.length >= 2 &&
        diagram.optionDiagrams.every((od: any) => Array.isArray(od?.steps) && od.steps.length >= 1)
      );
    case 'labeled_diagram':
    case 'process_flow':
    case 'comparison_cards':
      return Array.isArray(diagram.nodes) && diagram.nodes.length >= 2;
    case 'fraction_compare': {
      const hasFracs = Array.isArray(diagram.fractions) && diagram.fractions.length >= 1;
      const hasOptFracs = Array.isArray(diagram.optionDiagrams) && diagram.optionDiagrams.some((o: any) => Boolean(o?.fraction));
      return hasFracs || hasOptFracs;
    }
    case 'fraction_bar':
      return Boolean(
        diagram.fractionBar &&
          Number.isFinite(diagram.fractionBar.totalParts) &&
          diagram.fractionBar.totalParts >= 2 &&
          Number.isFinite(diagram.fractionBar.shadedParts) &&
          diagram.fractionBar.shadedParts >= 0 &&
          diagram.fractionBar.shadedParts <= diagram.fractionBar.totalParts
      );
    case 'geometry_shape':
      return Boolean(diagram.shape && ['circle', 'rectangle', 'square', 'triangle'].includes(diagram.shape.type));
    case 'dot_groups':
      return Boolean(
        diagram.dotGroups &&
          Number.isFinite(diagram.dotGroups.groups) &&
          diagram.dotGroups.groups >= 1 &&
          diagram.dotGroups.groups <= 12 &&
          Number.isFinite(diagram.dotGroups.perGroup) &&
          diagram.dotGroups.perGroup >= 1 &&
          diagram.dotGroups.perGroup <= 20
      );
    case 'array_grid':
      return Boolean(
        diagram.arrayGrid &&
          Number.isFinite(diagram.arrayGrid.rows) &&
          diagram.arrayGrid.rows >= 1 &&
          diagram.arrayGrid.rows <= 12 &&
          Number.isFinite(diagram.arrayGrid.cols) &&
          diagram.arrayGrid.cols >= 1 &&
          diagram.arrayGrid.cols <= 12
      );
    case 'place_value': {
      const pv = diagram.placeValue;
      if (!pv || typeof pv !== 'object') return false;
      return (pv.thousands || 0) + (pv.hundreds || 0) + (pv.tens || 0) + (pv.ones || 0) >= 1;
    }
    case 'custom_svg':
      return Boolean(sanitizeSvgForBrowser(diagram.svgMarkup));
    default:
      return false;
  }
}

/**
 * Clean, deterministic inline SVG icon renderer for visual option cards & flows.
 * Zero external image requests — guaranteed accurate, high-DPI, and never irrelevant.
 */
const TopicIconSvg: React.FC<{ hint: string; size?: number }> = ({ hint, size = 48 }) => {
  const h = hint.toLowerCase();

  if (/plant|leaf|leaves|tree|sprout|flower|photosynth|stem|root|seed/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Plant">
        <ellipse cx="32" cy="54" rx="22" ry="7" fill="#7C4A22" />
        <ellipse cx="26" cy="53" rx="6" ry="2.2" fill="#9D6435" opacity="0.6" />
        <ellipse cx="39" cy="55" rx="5" ry="2" fill="#593315" opacity="0.6" />
        <path d="M32 52 C32 42 32 30 32 16" stroke="#2F8F3F" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M31 41 C20 39 14 32 15 24 C23 24 30 30 31 41 Z" fill="#63C85A" stroke="#2F8F3F" strokeWidth="1.5" />
        <path d="M30 40 C24 34 20 30 17 26" stroke="#2F8F3F" strokeWidth="1" strokeLinecap="round" />
        <path d="M33 38 C44 36 50 29 49 21 C41 21 34 27 33 38 Z" fill="#7BD86E" stroke="#2F8F3F" strokeWidth="1.5" />
        <path d="M34 37 C40 31 44 27 47 23" stroke="#2F8F3F" strokeWidth="1" strokeLinecap="round" />
        <path d="M32 23 C25 18 22 11 26 6 C31 9 33 15 32 23 Z" fill="#7BD86E" stroke="#2F8F3F" strokeWidth="1.5" />
        <path d="M32 23 C39 18 42 11 38 6 C33 9 31 15 32 23 Z" fill="#51B848" stroke="#2F8F3F" strokeWidth="1.5" />
      </svg>
    );
  }

  if (/\bsun\b|light|solar|heat|energy/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Sun">
        <circle cx="32" cy="32" r="14" fill="#FFD43B" stroke="#F59F00" strokeWidth="2.5" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <line
            key={deg}
            x1="32"
            y1="8"
            x2="32"
            y2="14"
            stroke="#F59F00"
            strokeWidth="3"
            strokeLinecap="round"
            transform={`rotate(${deg} 32 32)`}
          />
        ))}
      </svg>
    );
  }

  if (/water|rain|drop|river|ocean|evaporat|liquid|condens/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Water">
        <path
          d="M32 8 C32 8 14 29 14 41 C14 51 22 57 32 57 C42 57 50 51 50 41 C50 29 32 8 32 8 Z"
          fill="#60B9FF"
          stroke="#1C7ED6"
          strokeWidth="2.5"
        />
        <path d="M23 41 C23 36 26 30 28 26" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
      </svg>
    );
  }

  if (/cloud|air|gas|steam|vapou?r/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Cloud">
        <path
          d="M18 46 H46 C52 46 56 42 56 36 C56 31 52 27 47 26 C45 19 39 14 31 14 C23 14 17 20 16 28 C11 29 8 33 8 38 C8 43 12 46 18 46 Z"
          fill="#E5E7EB"
          stroke="#9CA3AF"
          strokeWidth="2.2"
        />
      </svg>
    );
  }

  if (/bulb|electric|circuit|battery|power/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Light Bulb">
        <circle cx="32" cy="24" r="14" fill="#FFF3BF" stroke="#F59F00" strokeWidth="2.5" />
        <rect x="25" y="38" width="14" height="10" rx="3" fill="#CBD5E1" stroke="#64748B" strokeWidth="2" />
        <line x1="27" y1="51" x2="37" y2="51" stroke="#64748B" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }

  // Bulb / Electricity
  if (/bulb|electric|circuit|battery|power/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Light Bulb">
        <circle cx="32" cy="24" r="14" fill="#FFF3BF" stroke="#F59F00" strokeWidth="2.5" />
        <rect x="25" y="38" width="14" height="10" rx="3" fill="#CBD5E1" stroke="#64748B" strokeWidth="2" />
        <line x1="27" y1="51" x2="37" y2="51" stroke="#64748B" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }

  // Borrow / Regroup / Tens / Base-10 rod splitting into ones
  if (/borrow|regroup|carry|tens?\s+column|add\s*10/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Regrouping ten rod into ones">
        <rect x="6" y="12" width="13" height="40" rx="3" fill="#0EA5E9" stroke="#0369A1" strokeWidth="2" />
        {[20, 28, 36, 44].map((y) => (
          <line key={y} x1="6" y1={y} x2="19" y2={y} stroke="#BAE6FD" strokeWidth="1.2" />
        ))}
        <path d="M22 30 Q30 18 38 28" stroke="#F59E0B" strokeWidth="2.8" fill="none" strokeLinecap="round" />
        <polygon points="41,31 39,23 34,29" fill="#F59E0B" />
        {[
          [42, 16], [51, 16],
          [42, 26], [51, 26],
          [42, 36], [51, 36],
          [42, 46], [51, 46],
        ].map(([x, y], i) => (
          <rect key={i} x={x} y={y} width="7" height="7" rx="1.5" fill="#FBBF24" stroke="#B45309" strokeWidth="1.4" />
        ))}
      </svg>
    );
  }

  // Hundreds flat splitting into tens
  if (/hundreds?|add\s*100/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Hundreds flat block">
        <rect x="6" y="14" width="32" height="32" rx="4" fill="#EDE9FE" stroke="#7041C6" strokeWidth="2.2" />
        {[14, 22, 30].map((pos) => (
          <React.Fragment key={pos}>
            <line x1={pos} y1="14" x2={pos} y2="46" stroke="#A78BFA" strokeWidth="1.2" />
            <line x1="6" y1={pos + 8} x2="38" y2={pos + 8} stroke="#A78BFA" strokeWidth="1.2" />
          </React.Fragment>
        ))}
        <path d="M40 30 H49" stroke="#F59E0B" strokeWidth="2.8" strokeLinecap="round" />
        <polygon points="52,30 46,25 46,35" fill="#F59E0B" />
        <rect x="52" y="16" width="8" height="28" rx="2" fill="#0EA5E9" stroke="#0369A1" strokeWidth="1.5" />
      </svg>
    );
  }

  // Subtract / Take away / Minus
  if (/subtract|minus|take\s*away|remove/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Subtract">
        <circle cx="32" cy="32" r="22" fill="#FEE2E2" stroke="#EF4444" strokeWidth="2.5" />
        <line x1="20" y1="32" x2="44" y2="32" stroke="#B91C1C" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }

  // Add / Plus / Combine
  if (/\badd\b|plus|sum|combine/.test(h)) {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-label="Add">
        <circle cx="32" cy="32" r="22" fill="#DCFCE7" stroke="#10B981" strokeWidth="2.5" />
        <line x1="20" y1="32" x2="44" y2="32" stroke="#047857" strokeWidth="5" strokeLinecap="round" />
        <line x1="32" y1="20" x2="32" y2="44" stroke="#047857" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }

  return null;
};

/**
 * Rich, textbook-style inline SVG illustrations for primary-school step/process diagrams.
 * Specifically depicts equal-grouping / division steps, science cycles, and maths actions
 * so Class 1-5 students SEE the concept rather than reading plain rounded text pills.
 */
const StepIllustrationSvg: React.FC<{ text: string; size?: number }> = ({ text, size = 84 }) => {
  const t = text.toLowerCase();

  // Step: Place total objects in a line or pile / start / gather / collect
  if (/(place|put|start|gather|collect|total).*(line|pile|row|table|together)|total objects|line or pile/.test(t)) {
    const colors = ['#7041C6', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#6366F1'];
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Pile of objects">
        <rect x="6" y="60" width="98" height="18" rx="9" fill="#EDE4FC" stroke="#C8B2F2" strokeWidth="2" />
        {[
          { cx: 22, cy: 52, c: colors[0] },
          { cx: 40, cy: 52, c: colors[1] },
          { cx: 58, cy: 52, c: colors[2] },
          { cx: 76, cy: 52, c: colors[3] },
          { cx: 92, cy: 52, c: colors[4] },
          { cx: 31, cy: 36, c: colors[5] },
          { cx: 49, cy: 36, c: colors[0] },
          { cx: 67, cy: 36, c: colors[1] },
          { cx: 83, cy: 36, c: colors[2] },
          { cx: 40, cy: 20, c: colors[3] },
          { cx: 58, cy: 20, c: colors[4] },
          { cx: 74, cy: 20, c: colors[5] },
        ].map((b, i) => (
          <g key={i}>
            <circle cx={b.cx} cy={b.cy} r="7.2" fill={b.c} />
            <circle cx={b.cx - 2.2} cy={b.cy - 2.2} r="2" fill="#FFFFFF" opacity="0.65" />
          </g>
        ))}
        <path d="M16 70 H94" stroke="#7041C6" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.5" />
      </svg>
    );
  }

  // Step: Give one object to each group repeatedly / share / deal / distribute
  if (/(give|share|deal|distribute|pass|put)\s+one|each group repeatedly|one by one|equally into/.test(t)) {
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Sharing one object into each group">
        <circle cx="55" cy="14" r="7.5" fill="#7041C6" />
        <circle cx="52.8" cy="11.8" r="2.2" fill="#FFFFFF" opacity="0.65" />
        <path d="M47 18 Q28 24 22 40" stroke="#7041C6" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M55 23 L55 40" stroke="#0EA5E9" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M63 18 Q82 24 88 40" stroke="#10B981" strokeWidth="2.2" strokeLinecap="round" />
        <polygon points="19,43 26,39 20,35" fill="#7041C6" />
        <polygon points="55,44 51,37 59,37" fill="#0EA5E9" />
        <polygon points="91,43 90,35 84,39" fill="#10B981" />
        {[
          { x: 6, c: '#7041C6', stroke: '#A78BFA' },
          { x: 40, c: '#0EA5E9', stroke: '#7DD3FC' },
          { x: 74, c: '#10B981', stroke: '#6EE7B7' },
        ].map((box, i) => (
          <g key={i}>
            <rect x={box.x} y="47" width="30" height="30" rx="8" fill="#FFFFFF" stroke={box.stroke} strokeWidth="2.2" />
            <circle cx={box.x + 15} cy="62" r="6" fill={box.c} />
            <circle cx={box.x + 13} cy="60" r="1.8" fill="#FFFFFF" opacity="0.65" />
          </g>
        ))}
      </svg>
    );
  }

  // Step: Stop when no objects remain / empty pile / done / finished
  if (/stop|no objects remain|none left|zero left|empty|finished|all shared|done/.test(t)) {
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Equal groups with none left">
        <rect x="33" y="6" width="44" height="22" rx="7" fill="#F0FDF4" stroke="#22C55E" strokeWidth="1.8" strokeDasharray="4 3" />
        <text x="55" y="21" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#15803D">0 left ✓</text>
        {[
          { x: 6, c: '#7041C6', stroke: '#A78BFA' },
          { x: 40, c: '#0EA5E9', stroke: '#7DD3FC' },
          { x: 74, c: '#10B981', stroke: '#6EE7B7' },
        ].map((box, i) => (
          <g key={i}>
            <rect x={box.x} y="40" width="30" height="38" rx="8" fill="#FFFFFF" stroke={box.stroke} strokeWidth="2.2" />
            <circle cx={box.x + 15} cy="51" r="4.6" fill={box.c} />
            <circle cx={box.x + 9.5} cy="64" r="4.6" fill={box.c} />
            <circle cx={box.x + 20.5} cy="64" r="4.6" fill={box.c} />
          </g>
        ))}
      </svg>
    );
  }

  // Step: Count the objects in one group / magnifying glass / inspect
  if (/count|how many|one group|measure|inspect|check one|quotient/.test(t)) {
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Counting objects in one group">
        <rect x="8" y="24" width="42" height="48" rx="10" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="2.6" />
        <circle cx="29" cy="39" r="5.5" fill="#7041C6" />
        <circle cx="21" cy="56" r="5.5" fill="#7041C6" />
        <circle cx="37" cy="56" r="5.5" fill="#7041C6" />
        <rect x="64" y="30" width="38" height="40" rx="9" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="2" opacity="0.65" />
        <circle cx="83" cy="43" r="4.5" fill="#94A3B8" />
        <circle cx="76" cy="57" r="4.5" fill="#94A3B8" />
        <circle cx="90" cy="57" r="4.5" fill="#94A3B8" />
        <circle cx="48" cy="24" r="10" fill="#FFFFFF" fillOpacity="0.7" stroke="#B45309" strokeWidth="2.6" />
        <line x1="55" y1="31" x2="64" y2="40" stroke="#B45309" strokeWidth="3.2" strokeLinecap="round" />
        <text x="48" y="28" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#B45309">#</text>
      </svg>
    );
  }

  // States of Matter: Tightly packed particles (Solid)
  if (/tightly\s+packed|fixed\s+shape|solid\s+particle/.test(t)) {
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Tightly packed solid particles">
        <rect x="20" y="10" width="70" height="66" rx="12" fill="#EDE9FE" stroke="#6D28D9" strokeWidth="2.5" />
        {[28, 43, 58].map((cy) =>
          [37, 55, 73].map((cx) => (
            <g key={`${cx}-${cy}`}>
              <circle cx={cx} cy={cy} r="7.5" fill="#7041C6" />
              <circle cx={cx - 2.3} cy={cy - 2.3} r="2.2" fill="#FFFFFF" opacity="0.6" />
            </g>
          ))
        )}
      </svg>
    );
  }

  // States of Matter: Particles with some space (Liquid)
  if (/some\s+space|loose.*particle|liquid\s+particle|slide\s+past/.test(t)) {
    const pts = [
      [33, 62], [50, 65], [67, 62], [79, 58],
      [29, 46], [46, 48], [62, 44], [75, 42],
      [38, 31], [57, 30],
    ];
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Liquid particles with some space">
        <rect x="20" y="10" width="70" height="66" rx="12" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2.5" />
        <path d="M22 28 Q38 22 55 28 T88 26 V74 H22 Z" fill="#BAE6FD" opacity="0.55" />
        {pts.map(([cx, cy], i) => (
          <g key={i}>
            <circle cx={cx} cy={cy} r="6.2" fill="#0EA5E9" />
            <circle cx={cx - 2} cy={cy - 2} r="1.8" fill="#FFFFFF" opacity="0.65" />
          </g>
        ))}
      </svg>
    );
  }

  // States of Matter: Widely spread particles (Gas)
  if (/widely\s+spread|far\s+apart|gas\s+particle/.test(t)) {
    const pts = [[31, 24], [76, 22], [54, 42], [32, 62], [74, 60]];
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Widely spread gas particles">
        <rect x="20" y="10" width="70" height="66" rx="12" fill="#ECFDF5" stroke="#059669" strokeWidth="2.5" strokeDasharray="5 3" />
        {pts.map(([cx, cy], i) => (
          <g key={i}>
            <circle cx={cx} cy={cy} r="5.5" fill="#10B981" />
            <line x1={cx + 7} y1={cy - 3} x2={cx + 12} y2={cy - 5} stroke="#059669" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        ))}
      </svg>
    );
  }

  // Ice / Solid cube
  if (/\bice\b|freeze|frozen/.test(t)) {
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Ice cube">
        <polygon points="55,14 86,28 55,42 24,28" fill="#BAE6FD" stroke="#0284C7" strokeWidth="2.2" />
        <polygon points="24,28 55,42 55,72 24,58" fill="#7DD3FC" stroke="#0284C7" strokeWidth="2.2" />
        <polygon points="86,28 55,42 55,72 86,58" fill="#38BDF8" stroke="#0284C7" strokeWidth="2.2" />
        <path d="M35 28 L52 21" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" opacity="0.8" />
      </svg>
    );
  }

  // Steam / Water vapour / Evaporation
  if (/steam|vapou?r|boil|evaporat/.test(t)) {
    return (
      <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 110 86" fill="none" aria-label="Rising steam">
        <rect x="24" y="54" width="62" height="22" rx="10" fill="#7DD3FC" stroke="#0284C7" strokeWidth="2" />
        {[38, 55, 72].map((x) => (
          <path key={x} d={`M${x} 49 Q${x - 7} 36 ${x} 25 Q${x + 7} 16 ${x} 9`} stroke="#64748B" strokeWidth="3" strokeLinecap="round" fill="none" />
        ))}
      </svg>
    );
  }

  // Never render an empty spacer box when no built-in icon matches!
  if (!hasRecognizedIconHint(text)) {
    return null;
  }

  return (
    <div className="w-16 h-14 flex items-center justify-center">
      <TopicIconSvg hint={text} size={48} />
    </div>
  );
};

/**
 * Checks if a node label leaks the text of a candidate option in a "which step/option" question.
 */
function findLeakedNodeIndex(
  nodes: Array<{ id: string; label: string }>,
  prompt: string,
  options: string[]
): number {
  const asksStepOrOption = /which\s+(option|step|diagram|flow|choice)|first\s+step|second\s+step|third\s+step|last\s+step|missing\s+step|next\s+step|correct\s+(step|order|flow|sequence)/i.test(prompt);
  if (!asksStepOrOption) return -1;

  if (/first\s+step/i.test(prompt)) return 0;
  if (/second\s+step/i.test(prompt) && nodes.length >= 2) return 1;
  if (/third\s+step/i.test(prompt) && nodes.length >= 3) return 2;
  if (/last\s+step|final\s+step/i.test(prompt)) return nodes.length - 1;

  if (options.length >= 2) {
    const normalizedOpts = options.map((o) => o.trim().toLowerCase());
    return nodes.findIndex((n) => {
      const lbl = n.label.trim().toLowerCase();
      return lbl.length >= 8 && normalizedOpts.some((opt) => opt === lbl || opt.includes(lbl) || lbl.includes(opt));
    });
  }
  return -1;
}

/**
 * Checks if the options themselves are pictorial actions suitable for 2x2 illustrated choice cards.
 */
function hasPictorialStepOptions(options: string[]): boolean {
  if (!options || options.length < 2) return false;
  const matched = options.filter((o) =>
    /(place|put|start|gather|total).*(line|pile|row|objects)|give one|share|deal|distribute|stop|no objects remain|count.*group|plant|sun|water|rain|cloud|seed|root|leaf/i.test(o)
  );
  return matched.length >= Math.min(3, options.length);
}

/**
 * Exact mathematical shaded fraction circle SVG.
 */
const FractionCircleSvg: React.FC<{ numerator: number; denominator: number; size?: number; color?: string }> = ({
  numerator,
  denominator,
  size = 64,
  color = '#7041C6',
}) => {
  const safeDen = Math.max(1, Math.min(24, Math.round(denominator)));
  const safeNum = Math.max(0, Math.min(safeDen, Math.round(numerator)));
  const cx = 50;
  const cy = 50;
  const r = 44;

  const slices = Array.from({ length: safeDen }, (_, i) => {
    const startAngle = (i / safeDen) * 2 * Math.PI - Math.PI / 2;
    const endAngle = ((i + 1) / safeDen) * 2 * Math.PI - Math.PI / 2;
    const x1 = cx + r * Math.cos(startAngle);
    const y1 = cy + r * Math.sin(startAngle);
    const x2 = cx + r * Math.cos(endAngle);
    const y2 = cy + r * Math.sin(endAngle);
    const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
    const d =
      safeDen === 1
        ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
        : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
    return (
      <path
        key={i}
        d={d}
        fill={i < safeNum ? color : '#F3EEFC'}
        stroke="#FFFFFF"
        strokeWidth="2"
      />
    );
  });

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-label={`${safeNum} of ${safeDen} parts shaded`}>
      {slices}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#39245F" strokeWidth="2.5" />
    </svg>
  );
};

/**
 * Exact partitioned rectangle fraction bar SVG (ideal for Class 3-6 Maths).
 */
const FractionBarSvg: React.FC<{
  totalParts: number;
  shadedParts: number;
  color?: string;
}> = ({ totalParts, shadedParts, color = '#7041C6' }) => {
  const safeDen = Math.max(2, Math.min(24, Math.round(totalParts)));
  const safeNum = Math.max(0, Math.min(safeDen, Math.round(shadedParts)));
  const barWidth = 320;
  const barHeight = 76;
  const padX = 16;
  const padY = 16;
  const partW = barWidth / safeDen;

  return (
    <svg
      width={barWidth + padX * 2}
      height={barHeight + padY * 2}
      viewBox={`0 0 ${barWidth + padX * 2} ${barHeight + padY * 2}`}
      className="max-w-full h-auto"
      role="img"
      aria-label={`Rectangle divided into ${safeDen} equal parts with ${safeNum} shaded`}
    >
      <rect
        x={padX}
        y={padY}
        width={barWidth}
        height={barHeight}
        rx="10"
        fill="#FFFFFF"
        stroke="#39245F"
        strokeWidth="3"
      />
      {Array.from({ length: safeDen }, (_, i) => {
        const isShaded = i < safeNum;
        const x = padX + i * partW;
        return (
          <rect
            key={i}
            x={x + 1}
            y={padY + 1}
            width={Math.max(1, partW - 2)}
            height={barHeight - 2}
            rx={i === 0 || i === safeDen - 1 ? 6 : 0}
            fill={isShaded ? color : '#F3EEFC'}
            stroke="#FFFFFF"
            strokeWidth="2"
          />
        );
      })}
      {/* Crisp divider lines */}
      {Array.from({ length: safeDen - 1 }, (_, i) => {
        const x = padX + (i + 1) * partW;
        return <line key={i} x1={x} y1={padY} x2={x} y2={padY + barHeight} stroke="#39245F" strokeWidth="2.5" />;
      })}
      <rect
        x={padX}
        y={padY}
        width={barWidth}
        height={barHeight}
        rx="10"
        fill="none"
        stroke="#39245F"
        strokeWidth="3"
      />
    </svg>
  );
};

/**
 * Equal groups of dots/objects SVG (Division, Equal Sharing, Grouping).
 */
const DOT_COLORS = ['#7041C6', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#6366F1'];

const DotGroupsSvg: React.FC<{
  groups: number;
  perGroup: number;
  itemLabel?: string;
  hideCount?: boolean;
}> = ({ groups, perGroup, itemLabel = 'dots', hideCount }) => {
  const safeGroups = Math.max(1, Math.min(12, Math.round(groups)));
  const safePerGroup = Math.max(1, Math.min(20, Math.round(perGroup)));

  // Pick balanced inner grid for dots inside each tray
  const innerCols = safePerGroup <= 2 ? safePerGroup : safePerGroup <= 4 ? 2 : safePerGroup <= 9 ? 3 : 4;
  const innerRows = Math.ceil(safePerGroup / innerCols);

  const dotR = safePerGroup > 12 ? 7 : 9;
  const dotGap = safePerGroup > 12 ? 20 : 25;
  const trayW = Math.max(88, innerCols * dotGap + 24);
  const trayH = Math.max(78, innerRows * dotGap + 30);

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <div className="flex flex-wrap items-center justify-center gap-3">
        {Array.from({ length: safeGroups }, (_, gIdx) => {
          const fill = DOT_COLORS[gIdx % DOT_COLORS.length];
          return (
            <div
              key={gIdx}
              className="rounded-2xl border-2 border-[#C8B2F2] bg-white shadow-xs px-2.5 pt-2 pb-1.5 flex flex-col items-center"
              style={{ minWidth: trayW }}
            >
              <svg
                width={trayW - 20}
                height={trayH - 28}
                viewBox={`0 0 ${innerCols * dotGap + 6} ${innerRows * dotGap + 6}`}
                role="img"
                aria-label={`Group ${gIdx + 1}`}
              >
                {Array.from({ length: safePerGroup }, (_, dIdx) => {
                  const row = Math.floor(dIdx / innerCols);
                  const col = dIdx % innerCols;
                  // Center incomplete final row nicely
                  const itemsInRow = row === innerRows - 1 ? safePerGroup - row * innerCols : innerCols;
                  const rowOffset = ((innerCols - itemsInRow) * dotGap) / 2;
                  const cx = 3 + rowOffset + col * dotGap + dotGap / 2;
                  const cy = 3 + row * dotGap + dotGap / 2;
                  return (
                    <g key={dIdx}>
                      <circle cx={cx} cy={cy} r={dotR} fill={fill} opacity="0.92" />
                      <circle cx={cx - dotR * 0.28} cy={cy - dotR * 0.28} r={dotR * 0.26} fill="#FFFFFF" opacity="0.55" />
                    </g>
                  );
                })}
              </svg>
              <span className="text-[10px] font-extrabold text-[#5B21B6] mt-0.5 tracking-wide">
                Group {gIdx + 1}
              </span>
            </div>
          );
        })}
      </div>
      {!hideCount && (
        <span className="text-[11px] font-bold text-[#64587A]">
          {safeGroups} equal groups of {safePerGroup} {itemLabel}
        </span>
      )}
    </div>
  );
};

/**
 * Multiplication / Area Array Grid SVG (rows × columns).
 */
const ArrayGridSvg: React.FC<{ rows: number; cols: number; label?: string }> = ({ rows, cols, label }) => {
  const safeR = Math.max(1, Math.min(12, Math.round(rows)));
  const safeC = Math.max(1, Math.min(12, Math.round(cols)));
  const cell = Math.min(28, Math.floor(260 / Math.max(safeR, safeC)));
  const gap = 5;
  const w = safeC * (cell + gap) + 28;
  const h = safeR * (cell + gap) + 28;

  return (
    <div className="flex flex-col items-center gap-2">
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="max-w-full h-auto">
        {Array.from({ length: safeR }, (_, r) =>
          Array.from({ length: safeC }, (_, c) => (
            <rect
              key={`${r}-${c}`}
              x={20 + c * (cell + gap)}
              y={18 + r * (cell + gap)}
              width={cell}
              height={cell}
              rx={6}
              fill={r % 2 === 0 ? '#7041C6' : '#8B5CF6'}
              opacity="0.9"
            />
          ))
        )}
        <text x={20 + (safeC * (cell + gap)) / 2} y={12} textAnchor="middle" fontSize="10" fontWeight="bold" fill="#39245F">
          {safeC} cols
        </text>
        <text
          x={8}
          y={18 + (safeR * (cell + gap)) / 2}
          textAnchor="middle"
          fontSize="10"
          fontWeight="bold"
          fill="#39245F"
          transform={`rotate(-90 8 ${18 + (safeR * (cell + gap)) / 2})`}
        >
          {safeR} rows
        </text>
      </svg>
      {label && <span className="text-[11px] font-bold text-[#64587A]">{label}</span>}
    </div>
  );
};

/**
 * Base-10 Place-Value Blocks Chart (Thousands / Hundreds / Tens / Ones).
 * Supports equation header ("547 + 268") and anti-spoiler column masking ("hidePlace").
 */
const PlaceValueSvg: React.FC<{
  thousands?: number;
  hundreds?: number;
  tens?: number;
  ones?: number;
  equation?: string;
  hidePlace?: 'thousands' | 'hundreds' | 'tens' | 'ones';
}> = ({ thousands = 0, hundreds = 0, tens = 0, ones = 0, equation, hidePlace }) => {
  const columns: Array<{
    key: 'thousands' | 'hundreds' | 'tens' | 'ones';
    title: string;
    count: number;
    show: boolean;
  }> = [
    { key: 'thousands', title: 'Thousands', count: thousands, show: thousands > 0 || hidePlace === 'thousands' },
    { key: 'hundreds', title: 'Hundreds', count: hundreds, show: hundreds > 0 || thousands > 0 || hidePlace === 'hundreds' },
    { key: 'tens', title: 'Tens', count: tens, show: tens > 0 || hundreds > 0 || thousands > 0 || hidePlace === 'tens' },
    { key: 'ones', title: 'Ones', count: ones, show: true },
  ];

  const renderBlocks = (key: 'thousands' | 'hundreds' | 'tens' | 'ones', count: number) => {
    const safe = Math.min(9, Math.max(0, count));
    if (safe === 0) {
      return <span className="text-xs font-bold text-[#9CA3AF]">0</span>;
    }
    if (key === 'thousands') {
      return (
        <div className="flex flex-wrap gap-1.5 justify-center max-w-[130px]">
          {Array.from({ length: safe }, (_, i) => (
            <div key={i} className="w-9 h-9 rounded-lg bg-rose-500 border-2 border-rose-700 shadow-xs flex items-center justify-center text-[8px] font-extrabold text-white">
              1000
            </div>
          ))}
        </div>
      );
    }
    if (key === 'hundreds') {
      return (
        <div className="flex flex-wrap gap-1.5 justify-center max-w-[155px]">
          {Array.from({ length: safe }, (_, i) => (
            <div key={i} className="w-9 h-9 rounded-md bg-purple-100 border-2 border-[#7041C6] grid grid-cols-5 grid-rows-5 p-0.5 gap-[1px]">
              {Array.from({ length: 25 }, (_, c) => (
                <div key={c} className="bg-[#7041C6]/75 rounded-[1px]" />
              ))}
            </div>
          ))}
        </div>
      );
    }
    if (key === 'tens') {
      return (
        <div className="flex flex-wrap gap-1 items-end justify-center max-w-[110px]">
          {Array.from({ length: safe }, (_, i) => (
            <div key={i} className="w-3 h-11 rounded-sm bg-sky-500 border border-sky-700 flex flex-col justify-between py-[1px]">
              {Array.from({ length: 5 }, (_, k) => (
                <div key={k} className="border-t border-sky-200/70 w-full" />
              ))}
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className="flex flex-wrap gap-1 justify-center max-w-[90px]">
        {Array.from({ length: safe }, (_, i) => (
          <div key={i} className="w-3.5 h-3.5 rounded-[3px] bg-amber-400 border border-amber-600" />
        ))}
      </div>
    );
  };

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      {equation && (
        <div className="px-4 py-1.5 rounded-xl bg-white border-2 border-[#D9C7F7] text-base font-extrabold text-[#39245F] tracking-wide shadow-xs">
          {equation} = ?
        </div>
      )}
      <div className="flex flex-wrap items-stretch justify-center gap-3 w-full">
        {columns.filter((c) => c.show).map((col) => {
          const masked = hidePlace === col.key;
          return (
            <div
              key={col.key}
              className={`flex-1 min-w-[96px] max-w-[190px] rounded-2xl p-3 border-2 flex flex-col items-center justify-between gap-2 ${
                masked ? 'bg-amber-50 border-dashed border-amber-400' : 'bg-white border-[#E2D6F8]'
              }`}
            >
              <span className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                masked ? 'bg-amber-500 text-white' : 'bg-[#F3EEFC] text-[#5B21B6]'
              }`}>
                {col.title}
              </span>
              <div className="min-h-[60px] flex items-center justify-center">
                {masked ? (
                  <div className="w-12 h-12 rounded-2xl bg-amber-100 border-2 border-amber-300 flex items-center justify-center text-2xl font-extrabold text-amber-700">
                    ?
                  </div>
                ) : (
                  renderBlocks(col.key, col.count)
                )}
              </div>
              <span className={`text-sm font-extrabold ${masked ? 'text-amber-800' : 'text-[#39245F]'}`}>
                {masked ? '?' : col.count}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

function hasRecognizedIconHint(text: string): boolean {
  return /plant|leaf|leaves|tree|sprout|flower|photosynth|stem|root|seed|\bsun\b|light|solar|heat|energy|water|rain|drop|river|ocean|evaporat|liquid|condens|cloud|air|gas|steam|vapou?r|bulb|electric|circuit|battery|power|borrow|regroup|carry|tens?\s+column|add\s*10|hundreds?|add\s*100|subtract|minus|take\s*away|remove|\badd\b|plus|sum|combine/i.test(
    text
  );
}

/**
 * Crisp cloud-like pill for gas/term nodes (CO2 gray cloud vs O2 sky-blue cloud vs standard pill).
 */
const FlowStepBadge: React.FC<{ text: string }> = ({ text }) => {
  const lower = text.toLowerCase();
  const isOxygen = /\bo2\b|\bo₂\b|oxygen/.test(lower);
  const isCo2 = /\bco2\b|\bco₂\b|carbon dioxide/.test(lower);

  const bgClass = isOxygen
    ? 'bg-sky-50 border-sky-300 text-sky-950'
    : isCo2
      ? 'bg-slate-100 border-slate-300 text-slate-900'
      : 'bg-purple-50 border-purple-200 text-[#39245F]';

  const match = text.match(/^([^(]+?)\s*\(([^)]+)\)\s*$/);
  const main = match ? match[1].trim() : text.trim();
  const sub = match ? match[2].trim() : null;

  return (
    <div className={`px-2.5 py-2 rounded-2xl border-2 text-center min-w-[68px] max-w-[100px] shadow-xs ${bgClass}`}>
      <div className="text-xs font-extrabold leading-tight break-words">{main}</div>
      {sub && <div className="text-[9px] font-semibold opacity-80 leading-tight mt-0.5">({sub})</div>}
    </div>
  );
};

/**
 * Attempts to derive a crisp, strictly faithful VisualDiagram from (contextText + prompt + options).
 * Never guesses or shows unrelated stock pictures.
 */
export function deriveVisualDiagramFromText(
  prompt: string,
  options: string[] = [],
  contextText?: string | null
): QuestionVisualDiagram | null {
  const combined = `${contextText || ''} ${prompt || ''}`
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = combined.toLowerCase();

  // Case 1: Flow options with arrows (e.g. "Option A: CO₂ → Plant → O₂")
  if (options && options.length >= 2) {
    const hasArrows = options.filter((o) => /→|->/.test(o)).length >= Math.min(3, options.length);
    if (hasArrows) {
      const iconHint = /plant|leaf|photosynth/.test(lower)
        ? 'plant'
        : /water|evaporat|rain|cloud/.test(lower)
          ? 'water'
          : /sun|light|solar/.test(lower)
            ? 'sun'
            : /electric|circuit|bulb/.test(lower)
              ? 'bulb'
              : undefined;

      const optionDiagrams: VisualOptionDiagram[] = options.map((opt, idx) => {
        const cleaned = opt.replace(/^option\s*[a-d]\s*:\s*/i, '').trim();
        const steps = cleaned
          .split(/\s*(?:→|->)\s*/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 4);
        return {
          label: String.fromCharCode(65 + idx),
          steps,
          iconHint,
        };
      });
      if (optionDiagrams.every((od) => od.steps.length >= 2)) {
        return { kind: 'flow_options', optionDiagrams };
      }
    }
  }

  // Case 2: Equal groups / piles of dots/objects (e.g. "twelve dots grouped into four equal piles")
  const itemNoun = '(?:dots?|objects?|marbles?|stars?|apples?|balls?|beads?|cookies?|circles?|items?|candies|sweets|books?|pencils?|toys?|counters?|flowers?|blocks?)';
  const groupNoun = '(?:equal\\s+)?(?:groups?|piles?|sets?|baskets?|boxes?|plates?|bowls?|bags?|trays?|jars?|bundles?|teams?)';
  const groupRe = new RegExp(
    `(${NUM_TOKEN})\\s+${itemNoun}\\s+(?:are\\s+|is\\s+)?(?:grouped|arranged|divided|shared|sorted|placed|split|packed|put)?\\s*(?:equally\\s+)?(?:into|in)\\s+(${NUM_TOKEN})\\s+${groupNoun}`,
    'i'
  );
  const gm = combined.match(groupRe);
  if (gm) {
    const total = parseSmallNumber(gm[1]);
    const groups = parseSmallNumber(gm[2]);
    if (total && groups && groups >= 1 && groups <= 12 && total % groups === 0) {
      const perGroup = total / groups;
      if (perGroup >= 1 && perGroup <= 20) {
        const itemMatch = gm[0].match(new RegExp(itemNoun, 'i'));
        return {
          kind: 'dot_groups',
          dotGroups: {
            groups,
            perGroup,
            itemLabel: itemMatch ? itemMatch[0].toLowerCase() : 'dots',
            hideCount: /how many|quotient|each group|each pile|each basket/i.test(lower),
          },
        };
      }
    }
  }

  // Case 2b: Reverse phrasing ("4 equal groups of 3 dots")
  const revGroupRe = new RegExp(
    `(${NUM_TOKEN})\\s+${groupNoun}\\s+(?:of|with|each\\s+having|each\\s+with)\\s+(${NUM_TOKEN})\\s+${itemNoun}`,
    'i'
  );
  const rgm = combined.match(revGroupRe);
  if (rgm) {
    const groups = parseSmallNumber(rgm[1]);
    const perGroup = parseSmallNumber(rgm[2]);
    if (groups && perGroup && groups >= 1 && groups <= 12 && perGroup >= 1 && perGroup <= 20) {
      const itemMatch = rgm[0].match(new RegExp(itemNoun, 'i'));
      return {
        kind: 'dot_groups',
        dotGroups: {
          groups,
          perGroup,
          itemLabel: itemMatch ? itemMatch[0].toLowerCase() : 'dots',
          hideCount: /how many total|total number|altogether/i.test(lower),
        },
      };
    }
  }

  // Case 3: Shaded fraction bar / circle (e.g. "A rectangle is divided into 4 equal parts; one part is shaded.")
  const totalPartsRe = new RegExp(
    `(rectangle|bar|strip|circle|pie|pizza|square|cake|shape)\\s+(?:is\\s+|was\\s+)?(?:divided|split|cut|partitioned)\\s+into\\s+(${NUM_TOKEN})\\s+(?:equal\\s+)?(?:parts?|pieces?|sections?|slices?|strips?|blocks?)`,
    'i'
  );
  const fm = combined.match(totalPartsRe);
  if (fm) {
    const shapeWord = fm[1].toLowerCase();
    const totalParts = parseSmallNumber(fm[2]);
    const shadedRe = new RegExp(
      `(${NUM_TOKEN})\\s+(?:equal\\s+)?(?:parts?|pieces?|sections?|slices?|strips?|blocks?|of\\s+them|of\\s+the\\s+parts?)\\s+(?:(?:is|are)\\s+)?(?:shaded|colored|coloured|filled|highlighted|painted|taken|eaten)`,
      'i'
    );
    const shadedAltRe = new RegExp(
      `(?:shaded|colored|coloured|filled|highlighted|painted)\\s+(${NUM_TOKEN})\\s+(?:equal\\s+)?(?:parts?|pieces?|sections?|slices?)`,
      'i'
    );
    const sm = combined.match(shadedRe) || combined.match(shadedAltRe);
    const shadedParts = sm ? parseSmallNumber(sm[1]) : null;
    if (totalParts && totalParts >= 2 && totalParts <= 24 && shadedParts !== null && shadedParts >= 0 && shadedParts <= totalParts) {
      const shape: 'rectangle' | 'circle' = /circle|pie|pizza|cake/.test(shapeWord) ? 'circle' : 'rectangle';
      return {
        kind: 'fraction_bar',
        fractionBar: {
          totalParts,
          shadedParts,
          shape,
          hideLabel: /what fraction|which fraction|fraction shown|represents|shaded part/i.test(lower),
        },
      };
    }
  }

  // Case 4: Array grid (e.g. "3 rows of 4" or "4 rows and 5 columns")
  const arrayRe = new RegExp(`(${NUM_TOKEN})\\s+rows?\\s+(?:of|and|with)\\s+(${NUM_TOKEN})(?:\\s+columns?|\\s+${itemNoun})?`, 'i');
  const am = combined.match(arrayRe);
  if (am) {
    const rows = parseSmallNumber(am[1]);
    const cols = parseSmallNumber(am[2]);
    if (rows && cols && rows >= 1 && rows <= 12 && cols >= 1 && cols <= 12) {
      return { kind: 'array_grid', arrayGrid: { rows, cols } };
    }
  }

  // Case 5: Place-value blocks (e.g. "2 hundreds, 3 tens, and 4 ones")
  const hMatch = combined.match(new RegExp(`(${NUM_TOKEN})\\s+hundreds?`, 'i'));
  const tMatch = combined.match(new RegExp(`(${NUM_TOKEN})\\s+tens?`, 'i'));
  const oMatch = combined.match(new RegExp(`(${NUM_TOKEN})\\s+ones?`, 'i'));
  if (hMatch || tMatch || oMatch) {
    const hundreds = Math.min(9, parseSmallNumber(hMatch?.[1]) || 0);
    const tens = Math.min(9, parseSmallNumber(tMatch?.[1]) || 0);
    const ones = Math.min(9, parseSmallNumber(oMatch?.[1]) || 0);
    if (hundreds + tens + ones >= 1) {
      return { kind: 'place_value', placeValue: { hundreds, tens, ones } };
    }
  }

  // Case 5b: Place-value total/sum equations (e.g. "A place-value diagram shows the total 815. Sum 547 + 268.")
  if (/place\s*-?\s*value|thousands?\s+place|hundreds?\s+place|tens?\s+place|ones?\s+place/i.test(lower)) {
    const eqMatch = combined.match(/(\d{1,4})\s*\+\s*(\d{1,4})/);
    const totalMatch = combined.match(/total\s+(?:is\s+|of\s+)?(\d{2,4})/i);
    const totalNum = totalMatch ? Number(totalMatch[1]) : eqMatch ? Number(eqMatch[1]) + Number(eqMatch[2]) : null;
    if (totalNum && totalNum >= 10 && totalNum <= 9999) {
      const thousands = Math.floor(totalNum / 1000);
      const hundreds = Math.floor((totalNum % 1000) / 100);
      const tens = Math.floor((totalNum % 100) / 10);
      const ones = totalNum % 10;
      const hidePlace: 'thousands' | 'hundreds' | 'tens' | 'ones' | undefined =
        /which\s+digit.*thousands?\s+place/i.test(lower)
          ? 'thousands'
          : /which\s+digit.*hundreds?\s+place/i.test(lower)
            ? 'hundreds'
            : /which\s+digit.*tens?\s+place/i.test(lower)
              ? 'tens'
              : /which\s+digit.*ones?\s+place/i.test(lower)
                ? 'ones'
                : undefined;
      return {
        kind: 'place_value',
        placeValue: {
          thousands,
          hundreds,
          tens,
          ones,
          ...(eqMatch ? { equation: `${eqMatch[1]} + ${eqMatch[2]}` } : {}),
          ...(hidePlace ? { hidePlace } : {}),
        },
      };
    }
  }

  // Case 5c: Triangle perimeter with explicit side lengths (e.g. "AB = 4 cm, BC = 7 cm and CA = 6 cm")
  if (/triangle/i.test(lower)) {
    const sides = [...combined.matchAll(/\b([A-Z]{2})\s*=\s*(\d+(?:\.\d+)?\s*(?:cm|m|mm|km|units?))/g)];
    if (sides.length >= 2) {
      return {
        kind: 'geometry_shape',
        caption: 'Triangle with labeled sides',
        shape: {
          type: 'triangle',
          labels: {
            base: `${sides[1][1]} = ${sides[1][2]}`,
            height: `${sides[0][1]} = ${sides[0][2]}`,
            ...(sides[2] ? { side: `${sides[2][1]} = ${sides[2][2]}` } : {}),
          },
        },
      };
    }
  }

  // Case 6: Fraction comparison options (e.g. options are "4/6", "2/5", etc.)
  if (options && options.length >= 2) {
    const fracMatches = options.map((o) => {
      const m = o.match(/(\d+)\s*\/\s*(\d+)/);
      return m ? { num: Number(m[1]), den: Number(m[2]), raw: o } : null;
    });
    if (fracMatches.every((f) => f && f.den > 0 && f.den <= 20 && f.num <= f.den)) {
      const promptFrac = combined.match(/(\d+)\s*\/\s*(\d+)/);
      return {
        kind: 'fraction_compare',
        caption: promptFrac ? `Compare with ${promptFrac[1]}/${promptFrac[2]}` : undefined,
        fractions: [
          ...(promptFrac && Number(promptFrac[2]) > 0 && Number(promptFrac[2]) <= 20 && Number(promptFrac[1]) <= Number(promptFrac[2])
            ? [{ label: `${promptFrac[1]}/${promptFrac[2]}`, numerator: Number(promptFrac[1]), denominator: Number(promptFrac[2]), highlight: true }]
            : []),
        ],
        optionDiagrams: fracMatches.map((f, idx) => ({
          label: String.fromCharCode(65 + idx),
          steps: [f!.raw],
          fraction: { numerator: f!.num, denominator: f!.den },
        })),
      };
    }
  }

  return null;
}

export function needsVisualUpgradeForDisplay(diagram: any, gradeLevel = 4): boolean {
  if (!diagram || !isRenderableDiagram(diagram)) return true;
  if (
    diagram.kind === 'custom_svg' ||
    diagram.kind === 'dot_groups' ||
    diagram.kind === 'fraction_bar' ||
    diagram.kind === 'fraction_compare' ||
    diagram.kind === 'array_grid' ||
    diagram.kind === 'place_value' ||
    diagram.kind === 'geometry_shape'
  ) {
    return false;
  }
  if (
    diagram.kind === 'labeled_diagram' ||
    diagram.kind === 'process_flow' ||
    diagram.kind === 'comparison_cards'
  ) {
    return true;
  }
  if (gradeLevel <= 5 && diagram.kind === 'flow_options') {
    const opts = diagram.optionDiagrams || [];
    const hasFracs = opts.some((o: any) => Boolean(o?.fraction));
    const hasIcon = opts.some((o: any) => hasRecognizedIconHint(`${o?.iconHint || ''} ${(o?.steps || []).join(' ')}`));
    return !hasFracs && !hasIcon;
  }
  return false;
}

function buildSemanticPlantSoilSvg(options: {
  rootsAboveSoil?: boolean;
  calloutIdentify?: boolean;
}): string {
  const SOIL_Y = 198;
  const cx = 280;
  const { rootsAboveSoil = false, calloutIdentify = false } = options;
  const rootYTop = rootsAboveSoil ? 148 : SOIL_Y;
  const stemBaseY = rootsAboveSoil ? 148 : SOIL_Y;
  const stemTopY = rootsAboveSoil ? 66 : 82;
  const leafY = rootsAboveSoil ? 116 : 146;
  const flowerY = rootsAboveSoil ? 56 : 70;

  const drawCallout = (ax: number, ay: number, lx: number, ly: number, text: string, badgeOnly: boolean) => {
    const base =
      `<line x1="${ax}" y1="${ay}" x2="${lx}" y2="${ly}" stroke="#4C1D95" stroke-width="2" stroke-dasharray="4,2"/>` +
      `<circle cx="${ax}" cy="${ay}" r="4.5" fill="#7041C6" stroke="#FFFFFF" stroke-width="1.5"/>`;
    if (badgeOnly) {
      return (
        base +
        `<circle cx="${lx}" cy="${ly}" r="14" fill="#5B21B6" stroke="#FFFFFF" stroke-width="2.5"/>` +
        `<text x="${lx}" y="${ly + 5}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="13" fill="#FFFFFF">${text}</text>`
      );
    }
    const w = Math.max(76, text.length * 8 + 22);
    return (
      base +
      `<rect x="${lx - w / 2}" y="${ly - 13}" width="${w}" height="26" rx="13" fill="#FFFFFF" stroke="#7041C6" stroke-width="2"/>` +
      `<text x="${lx}" y="${ly + 4}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="11.5" fill="#24163D">${text}</text>`
    );
  };

  let petals = '';
  for (let i = 0; i < 6; i++) {
    petals += `<g transform="translate(${cx},${flowerY}) rotate(${i * 60})"><ellipse cx="0" cy="-20" rx="10" ry="15" fill="#F472B6" stroke="#BE185D" stroke-width="1.5"/></g>`;
  }

  const roots = rootsAboveSoil
    ? `<g stroke="#B45309" stroke-linecap="round" fill="none">
        <path d="M${cx},${rootYTop} C${cx - 24},${rootYTop + 18} ${cx - 56},${rootYTop + 26} ${cx - 72},${SOIL_Y - 4}" stroke-width="4.5"/>
        <path d="M${cx},${rootYTop} C${cx - 10},${rootYTop + 20} ${cx - 24},${rootYTop + 34} ${cx - 32},${SOIL_Y - 3}" stroke-width="4"/>
        <path d="M${cx},${rootYTop} C${cx + 12},${rootYTop + 20} ${cx + 26},${rootYTop + 34} ${cx + 36},${SOIL_Y - 3}" stroke-width="4"/>
        <path d="M${cx},${rootYTop} C${cx + 26},${rootYTop + 16} ${cx + 58},${rootYTop + 28} ${cx + 76},${SOIL_Y - 4}" stroke-width="4.5"/>
      </g>`
    : `<g stroke="#FDE68A" stroke-linecap="round" fill="none">
        <path d="M${cx},${rootYTop} Q${cx - 2},${rootYTop + 48} ${cx},${rootYTop + 92}" stroke-width="5.5"/>
        <path d="M${cx},${rootYTop + 18} Q${cx - 34},${rootYTop + 34} ${cx - 72},${rootYTop + 62}" stroke-width="3.8"/>
        <path d="M${cx},${rootYTop + 22} Q${cx + 36},${rootYTop + 38} ${cx + 74},${rootYTop + 64}" stroke-width="3.8"/>
        <path d="M${cx - 2},${rootYTop + 46} Q${cx - 38},${rootYTop + 64} ${cx - 56},${rootYTop + 88}" stroke-width="3"/>
        <path d="M${cx + 2},${rootYTop + 48} Q${cx + 36},${rootYTop + 66} ${cx + 54},${rootYTop + 90}" stroke-width="3"/>
      </g>`;

  const callouts = calloutIdentify
    ? drawCallout(cx + 18, flowerY, 432, 70, 'A', true) +
      drawCallout(cx - 44, leafY - 4, 112, 120, 'B', true) +
      drawCallout(cx + 4, Math.round((stemBaseY + stemTopY) / 2) + 8, 432, 148, 'C', true) +
      drawCallout(cx + 48, rootsAboveSoil ? 172 : SOIL_Y + 48, 432, rootsAboveSoil ? 184 : 256, 'D', true)
    : drawCallout(cx + 18, flowerY, 432, 70, 'Flower', false) +
      drawCallout(cx - 44, leafY - 4, 112, 120, 'Leaves', false) +
      drawCallout(cx + 4, Math.round((stemBaseY + stemTopY) / 2) + 8, 432, 148, 'Stem', false) +
      drawCallout(cx + 48, rootsAboveSoil ? 172 : SOIL_Y + 48, 432, rootsAboveSoil ? 184 : 256, 'Roots', false);

  return `<svg viewBox="0 0 560 320" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet">
    <defs>
      <linearGradient id="vqSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#DBEAFE"/><stop offset="100%" stop-color="#F0F9FF"/></linearGradient>
      <linearGradient id="vqSoil" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#92400E"/><stop offset="100%" stop-color="#5C2808"/></linearGradient>
    </defs>
    <rect x="0" y="0" width="560" height="320" rx="18" fill="url(#vqSky)"/>
    <circle cx="82" cy="54" r="24" fill="#FBBF24" stroke="#F59E0B" stroke-width="2"/>
    <ellipse cx="470" cy="52" rx="34" ry="15" fill="#FFFFFF" opacity="0.9"/>
    <rect x="0" y="${SOIL_Y}" width="560" height="${320 - SOIL_Y}" fill="url(#vqSoil)"/>
    <path d="M0,${SOIL_Y} Q140,${SOIL_Y - 5} 280,${SOIL_Y} T560,${SOIL_Y}" fill="none" stroke="#15803D" stroke-width="6"/>
    <text x="16" y="${SOIL_Y + 20}" font-family="system-ui,sans-serif" font-weight="700" font-size="11" fill="#FDE68A">Soil Surface</text>
    ${roots}
    <line x1="${cx}" y1="${stemBaseY}" x2="${cx}" y2="${stemTopY}" stroke="#15803D" stroke-width="7" stroke-linecap="round"/>
    <path d="M${cx - 2},${leafY} Q${cx - 46},${leafY - 26} ${cx - 64},${leafY + 4} Q${cx - 32},${leafY + 22} ${cx - 2},${leafY} Z" fill="#22C55E" stroke="#15803D" stroke-width="2"/>
    <path d="M${cx + 2},${leafY - 12} Q${cx + 46},${leafY - 38} ${cx + 64},${leafY - 8} Q${cx + 32},${leafY + 10} ${cx + 2},${leafY - 12} Z" fill="#4ADE80" stroke="#15803D" stroke-width="2"/>
    ${petals}
    <circle cx="${cx}" cy="${flowerY}" r="11" fill="#FBBF24" stroke="#B45309" stroke-width="2"/>
    ${callouts}
  </svg>`;
}

function detectSemanticDiagramUpgrade(prompt: string, contextText?: string | null): QuestionVisualDiagram | null {
  const combined = `${contextText || ''} ${prompt || ''}`.toLowerCase();
  if (/\broots?\b.{0,30}\babove\b.{0,20}\bsoil\b/i.test(combined)) {
    return {
      kind: 'custom_svg',
      caption: 'Observe carefully where the roots are drawn relative to the soil surface.',
      altText: 'Plant diagram showing roots positioned above the soil line',
      svgMarkup: buildSemanticPlantSoilSvg({ rootsAboveSoil: true, calloutIdentify: false }),
    };
  }
  if (
    /\bwhich\s+(?:part|letter|label|arrow)\b/i.test(prompt || '') &&
    /\b(root|roots|root system|stem|leaf|leaves|flower)\b/i.test(combined) &&
    !/\b(depth|two seeds|shallow|deep)\b/i.test(combined)
  ) {
    return {
      kind: 'custom_svg',
      caption: 'Look closely at each lettered part and choose the matching letter.',
      altText: 'Plant diagram with neutral letter callouts A, B, C, and D',
      svgMarkup: buildSemanticPlantSoilSvg({ rootsAboveSoil: false, calloutIdentify: true }),
    };
  }
  return null;
}

/**
 * Resolves the effective diagram AND tracks whether it was AI-authored, deterministically derived, or missing.
 */
export function resolveVisualDiagram(
  diagram: QuestionVisualDiagram | null | undefined,
  prompt: string,
  options: string[] = [],
  contextText?: string | null
): { diagram: QuestionVisualDiagram | null; source: 'ai' | 'derived' | 'none' } {
  const semanticUpgrade = detectSemanticDiagramUpgrade(prompt, contextText);
  if (semanticUpgrade) {
    return { diagram: semanticUpgrade, source: 'derived' };
  }
  if (isRenderableDiagram(diagram)) {
    return { diagram, source: 'ai' };
  }
  const derived = deriveVisualDiagramFromText(prompt, options, contextText);
  if (derived && isRenderableDiagram(derived)) {
    return { diagram: derived, source: 'derived' };
  }
  return { diagram: null, source: 'none' };
}

export interface VisualQuestionCardProps {
  diagram?: QuestionVisualDiagram | null;
  contextText?: string | null;
  prompt: string;
  options?: string[];
  selectedOptionIndex?: number;
  onSelectOption?: (idx: number) => void;
  showSourceBadge?: boolean;
  /** Grade number (e.g. 4 for Class 4). Grades 1-5 get rich illustrated SVGs; Grades 6+ get crisp schematics. */
  gradeLevel?: number;
}

export const VisualQuestionCard: React.FC<VisualQuestionCardProps> = ({
  diagram,
  contextText,
  prompt,
  options = [],
  selectedOptionIndex,
  onSelectOption,
  showSourceBadge = false,
  gradeLevel = 4,
}) => {
  const isPrimaryGrade = gradeLevel <= 5;
  const { diagram: effectiveDiagram, source } = resolveVisualDiagram(diagram, prompt, options, contextText);

  const badgeEl = showSourceBadge ? (
    <div className="flex justify-end">
      <span
        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
          source === 'ai'
            ? 'bg-emerald-100 text-emerald-800'
            : source === 'derived'
              ? 'bg-sky-100 text-sky-800'
              : 'bg-rose-100 text-rose-800'
        }`}
      >
        {source === 'ai' ? 'AI Diagram' : source === 'derived' ? 'Auto-Derived Diagram' : 'Visual Missing'}
      </span>
    </div>
  ) : null;

  if (!effectiveDiagram) {
    return showSourceBadge ? badgeEl : null;
  }

  // Instant high-clarity botanical flower upgrade (zero ugly blobs, zero leaked answer names!)
  if (isPictureIdentifyQuestion(prompt, options) && !showSourceBadge) {
    const flowerSvg = buildFlowerGridSvg(options);
    return (
      <div className="p-3 sm:p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2">
        <div
          className="w-full max-w-[560px] mx-auto rounded-xl overflow-hidden bg-white shadow-xs [&_svg]:w-full [&_svg]:h-auto [&_svg]:block"
          role="img"
          aria-label="Four flower illustrations labeled A, B, C, and D"
          dangerouslySetInnerHTML={{ __html: flowerSvg }}
        />
        <p className="text-[11px] font-bold text-[#64587A] text-center">
          Look closely at each flower picture and pick the right letter.
        </p>
      </div>
    );
  }

  // Universal Sanitized Inline SVG (works for ANY topic, ANY subject, ANY class!)
  if (effectiveDiagram.kind === 'custom_svg' && effectiveDiagram.svgMarkup) {
    const cleanRaw = sanitizeSvgForBrowser(effectiveDiagram.svgMarkup);
    if (!cleanRaw) return showSourceBadge ? badgeEl : null;
    const safeSvg = !showSourceBadge ? stripSpoilerTextFromSvg(cleanRaw, options, prompt) : cleanRaw;
    const cleanCaption =
      !showSourceBadge && effectiveDiagram.caption && isPictureIdentifyQuestion(prompt, options)
        ? 'Look closely at each picture and pick the right letter.'
        : effectiveDiagram.caption;
    return (
      <div className="p-3 sm:p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2">
        {showSourceBadge && badgeEl}
        <div
          className="w-full max-w-[560px] mx-auto rounded-xl overflow-hidden bg-white shadow-xs [&_svg]:w-full [&_svg]:h-auto [&_svg]:block"
          role="img"
          aria-label={effectiveDiagram.altText || cleanCaption || 'Question diagram'}
          dangerouslySetInnerHTML={{ __html: safeSvg }}
        />
        {cleanCaption && (
          <p className="text-[11px] font-bold text-[#64587A] text-center">{cleanCaption}</p>
        )}
      </div>
    );
  }

  // Equal Groups / Piles of Dots (Division & Equal Sharing)
  if (effectiveDiagram.kind === 'dot_groups' && effectiveDiagram.dotGroups) {
    return (
      <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2">
        {badgeEl}
        {effectiveDiagram.caption && (
          <p className="text-xs font-bold text-[#64587A] text-center">{effectiveDiagram.caption}</p>
        )}
        <DotGroupsSvg
          groups={effectiveDiagram.dotGroups.groups}
          perGroup={effectiveDiagram.dotGroups.perGroup}
          itemLabel={effectiveDiagram.dotGroups.itemLabel}
          hideCount={effectiveDiagram.dotGroups.hideCount}
        />
      </div>
    );
  }

  // Single Shaded Fraction Bar / Circle
  if (effectiveDiagram.kind === 'fraction_bar' && effectiveDiagram.fractionBar) {
    const fb = effectiveDiagram.fractionBar;
    return (
      <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] flex flex-col items-center gap-2">
        {showSourceBadge && <div className="w-full">{badgeEl}</div>}
        {fb.shape === 'circle' ? (
          <FractionCircleSvg numerator={fb.shadedParts} denominator={fb.totalParts} size={116} />
        ) : (
          <FractionBarSvg totalParts={fb.totalParts} shadedParts={fb.shadedParts} />
        )}
        {!fb.hideLabel && fb.label && (
          <span className="text-xs font-extrabold text-[#39245F]">{fb.label}</span>
        )}
      </div>
    );
  }

  // Multiplication / Area Array Grid
  if (effectiveDiagram.kind === 'array_grid' && effectiveDiagram.arrayGrid) {
    return (
      <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2">
        {badgeEl}
        <ArrayGridSvg
          rows={effectiveDiagram.arrayGrid.rows}
          cols={effectiveDiagram.arrayGrid.cols}
          label={effectiveDiagram.arrayGrid.label}
        />
      </div>
    );
  }

  // Base-10 Place Value Blocks
  if (effectiveDiagram.kind === 'place_value' && effectiveDiagram.placeValue) {
    return (
      <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2">
        {badgeEl}
        <PlaceValueSvg {...effectiveDiagram.placeValue} />
      </div>
    );
  }

  // 2×2 Clickable Visual Flow / Option Cards (Photosynthesis style!)
  if (effectiveDiagram.kind === 'flow_options' && effectiveDiagram.optionDiagrams?.length) {
    return (
      <div className="space-y-2">
        {badgeEl}
        {effectiveDiagram.caption && (
          <p className="text-xs font-bold text-[#64587A]">{effectiveDiagram.caption}</p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {effectiveDiagram.optionDiagrams.map((od, idx) => {
            const isSelected = selectedOptionIndex === idx;
            const badge = od.label || String.fromCharCode(65 + idx);
            const steps = od.steps || [];
            const centerHint = od.iconHint || steps.find((s) => /plant|leaf|sun|water|cloud|bulb/i.test(s)) || '';

            return (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectOption?.(idx)}
                className={`relative rounded-2xl p-3 pt-4 border-2 text-left transition-all flex items-center justify-center gap-1.5 min-h-[112px] ${
                  isSelected
                    ? 'border-[#7041C6] bg-[#F3EEFC] shadow-md'
                    : 'border-[#D9C7F7] bg-white hover:border-[#7041C6] shadow-xs'
                } ${onSelectOption ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <span
                  className={`absolute top-2 left-2 w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold ${
                    isSelected ? 'bg-[#7041C6] text-white' : 'bg-[#5B21B6] text-white'
                  }`}
                >
                  {badge}
                </span>

                <div className="flex items-center justify-center gap-1.5 flex-wrap pl-5">
                  {steps.map((stepText, sIdx) => {
                    const iconMatchText = hasRecognizedIconHint(stepText)
                      ? stepText
                      : steps.length === 3 && sIdx === 1 && hasRecognizedIconHint(centerHint)
                        ? centerHint
                        : '';
                    const showIcon = Boolean(iconMatchText);
                    return (
                      <React.Fragment key={sIdx}>
                        {showIcon ? (
                          <div className="flex flex-col items-center max-w-[96px] text-center">
                            <TopicIconSvg hint={iconMatchText} size={48} />
                            <span className="text-[10px] font-bold text-[#39245F] leading-tight mt-0.5">{stepText}</span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-0.5">
                            <span className="text-[9px] font-extrabold text-[#7041C6] uppercase tracking-wider">
                              {steps.length > 1 ? `Step ${sIdx + 1}` : 'Action'}
                            </span>
                            <FlowStepBadge text={stepText} />
                          </div>
                        )}
                        {sIdx < steps.length - 1 && (
                          <span className="text-base font-extrabold text-[#7041C6] select-none">→</span>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Exact Fraction Comparison Diagram (plus clickable fraction option cards)
  if (effectiveDiagram.kind === 'fraction_compare') {
    return (
      <div className="p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-4">
        {badgeEl}
        {effectiveDiagram.fractions && effectiveDiagram.fractions.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-6">
            {effectiveDiagram.fractions.map((f, idx) => (
              <div
                key={idx}
                className={`flex flex-col items-center gap-1.5 p-3 rounded-2xl border-2 bg-white ${
                  f.highlight ? 'border-[#7041C6]' : 'border-[#E2D6F8]'
                }`}
              >
                <FractionCircleSvg
                  numerator={f.numerator}
                  denominator={f.denominator}
                  size={78}
                  color={f.highlight ? '#7041C6' : '#0EA5E9'}
                />
                <span className="text-sm font-extrabold text-[#39245F]">{f.label}</span>
              </div>
            ))}
          </div>
        )}

        {effectiveDiagram.optionDiagrams && effectiveDiagram.optionDiagrams.some((o) => o.fraction) && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {effectiveDiagram.optionDiagrams.map((od, idx) => {
              const isSelected = selectedOptionIndex === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectOption?.(idx)}
                  className={`relative p-3 pt-5 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition-all ${
                    isSelected ? 'border-[#7041C6] bg-[#F3EEFC] shadow-md' : 'border-[#E2D6F8] bg-white hover:border-[#7041C6]'
                  }`}
                >
                  <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-md bg-[#5B21B6] text-white text-[10px] font-extrabold flex items-center justify-center">
                    {od.label || String.fromCharCode(65 + idx)}
                  </span>
                  {od.fraction && (
                    <FractionCircleSvg
                      numerator={od.fraction.numerator}
                      denominator={od.fraction.denominator}
                      size={58}
                      color="#0EA5E9"
                    />
                  )}
                  <span className="text-xs font-extrabold text-[#39245F]">{od.steps[0]}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Geometry Shapes (circle, rectangle, square, triangle)
  if (effectiveDiagram.kind === 'geometry_shape' && effectiveDiagram.shape) {
    const { type, labels = {} } = effectiveDiagram.shape;
    return (
      <div className="p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] flex flex-col items-center gap-2">
        {showSourceBadge && <div className="w-full">{badgeEl}</div>}
        <svg width="240" height="150" viewBox="0 0 240 150" className="bg-white rounded-xl border border-[#E2D6F8]">
          {type === 'circle' && (
            <>
              <circle cx="120" cy="75" r="52" fill="#F3EEFC" stroke="#7041C6" strokeWidth="3" />
              <circle cx="120" cy="75" r="4" fill="#39245F" />
              <line x1="120" y1="75" x2="172" y2="75" stroke="#F59E0B" strokeWidth="3" />
              <text x="146" y="68" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#B45309">
                {labels.radius || labels.diameter || 'r'}
              </text>
            </>
          )}
          {(type === 'rectangle' || type === 'square') && (
            <>
              <rect
                x={type === 'square' ? 75 : 45}
                y="32"
                width={type === 'square' ? 90 : 150}
                height={type === 'square' ? 90 : 80}
                rx="6"
                fill="#F3EEFC"
                stroke="#7041C6"
                strokeWidth="3"
              />
              <text x="120" y="24" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#39245F">
                {labels.length || labels.side || ''}
              </text>
              <text x={type === 'square' ? 176 : 206} y="76" fontSize="11" fontWeight="bold" fill="#39245F">
                {labels.width || labels.breadth || ''}
              </text>
            </>
          )}
          {type === 'triangle' && (
            <>
              <polygon points="120,24 52,126 188,126" fill="#F3EEFC" stroke="#7041C6" strokeWidth="3" />
              <text x="120" y="142" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#39245F">
                {labels.base || ''}
              </text>
              <text x="72" y="75" fontSize="11" fontWeight="bold" fill="#39245F">
                {labels.height || labels.side || ''}
              </text>
            </>
          )}
        </svg>
        {effectiveDiagram.caption && (
          <p className="text-xs font-semibold text-[#64587A]">{effectiveDiagram.caption}</p>
        )}
      </div>
    );
  }

  // Process Flow / Labeled Diagram / Comparison Cards
  if (
    (effectiveDiagram.kind === 'process_flow' ||
      effectiveDiagram.kind === 'labeled_diagram' ||
      effectiveDiagram.kind === 'comparison_cards') &&
    effectiveDiagram.nodes &&
    effectiveDiagram.nodes.length >= 2
  ) {
    const nodes = effectiveDiagram.nodes;
    const isTeacherPreview = showSourceBadge;
    const leakedIdx = !isTeacherPreview ? findLeakedNodeIndex(nodes, prompt, options) : -1;
    const showPictureChoiceCards = isPrimaryGrade && leakedIdx >= 0 && hasPictorialStepOptions(options);

    return (
      <div className="space-y-4">
        <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-[#5B21B6] uppercase tracking-wider">
              {effectiveDiagram.caption || (isPrimaryGrade ? `Step-by-Step Picture Guide (Class ${gradeLevel})` : 'Process Diagram')}
            </span>
            {badgeEl}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch justify-center gap-2 sm:gap-1.5">
            {nodes.map((node, idx) => {
              const isMasked = idx === leakedIdx;
              return (
                <React.Fragment key={node.id || idx}>
                  <div
                    className={`flex-1 min-w-0 rounded-2xl p-3 flex flex-col items-center justify-between text-center gap-1.5 border-2 transition-all ${
                      isMasked
                        ? 'bg-amber-50 border-dashed border-amber-400 shadow-xs'
                        : 'bg-white border-[#D9C7F7] shadow-xs'
                    }`}
                  >
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide ${
                        isMasked ? 'bg-amber-500 text-white' : 'bg-[#F3EEFC] text-[#5B21B6]'
                      }`}
                    >
                      Step {idx + 1}
                    </span>

                    {isMasked ? (
                      <div className="flex flex-col items-center justify-center py-3 gap-1">
                        <div className="w-12 h-12 rounded-2xl bg-amber-100 border-2 border-amber-300 flex items-center justify-center text-2xl font-extrabold text-amber-700">
                          ?
                        </div>
                        <span className="text-[11px] font-extrabold text-amber-800">
                          Which picture goes here?
                        </span>
                      </div>
                    ) : (
                      <>
                        {isPrimaryGrade && <StepIllustrationSvg text={node.label} size={102} />}
                        <div className={`font-extrabold text-[#39245F] leading-snug ${isPrimaryGrade ? 'text-xs' : 'text-[13px]'}`}>
                          {node.label}
                        </div>
                        {node.role && <div className="text-[10px] text-[#64587A]">{node.role}</div>}
                      </>
                    )}
                  </div>

                  {idx < nodes.length - 1 && (
                    <div className="flex items-center justify-center text-[#7041C6] font-extrabold text-lg shrink-0 select-none">
                      <span className="hidden sm:inline">→</span>
                      <span className="sm:hidden">↓</span>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {showPictureChoiceCards && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {options.map((opt, idx) => {
              const isSelected = selectedOptionIndex === idx;
              const badge = String.fromCharCode(65 + idx);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectOption?.(idx)}
                  className={`relative rounded-2xl p-3 pt-4 border-2 flex items-center gap-3 text-left transition-all min-h-[96px] ${
                    isSelected
                      ? 'border-[#7041C6] bg-[#F3EEFC] shadow-md'
                      : 'border-[#D9C7F7] bg-white hover:border-[#7041C6] shadow-xs'
                  } ${onSelectOption ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  <span
                    className={`absolute top-2 left-2 w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold ${
                      isSelected ? 'bg-[#7041C6] text-white' : 'bg-[#5B21B6] text-white'
                    }`}
                  >
                    {badge}
                  </span>
                  <div className="pl-5 shrink-0">
                    <StepIllustrationSvg text={opt} size={90} />
                  </div>
                  <div className="text-xs font-extrabold text-[#39245F] leading-snug pr-1">{opt}</div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return showSourceBadge ? badgeEl : null;
};
