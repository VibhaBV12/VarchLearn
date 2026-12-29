/**
 * High-clarity, botanically recognizable vector illustrations for primary/middle school
 * flower & plant identification questions (ZERO answer labels inside pictures!).
 */

function parseFlowerColor(text: string, fallback: string): { petal: string; petalDark: string; center: string } {
  const t = text.toLowerCase();
  if (/\bwhite\b/.test(t)) return { petal: '#FFFFFF', petalDark: '#CBD5E1', center: '#FBBF24' };
  if (/\byellow|gold/.test(t)) return { petal: '#FACC15', petalDark: '#D97706', center: '#92400E' };
  if (/\bred|crimson|scarlet/.test(t)) return { petal: '#EF4444', petalDark: '#991B1B', center: '#FDE047' };
  if (/\bblue|indigo|violet/.test(t)) return { petal: '#3B82F6', petalDark: '#1E3A8A', center: '#FDE047' };
  if (/\bpink|magenta|rose/.test(t)) return { petal: '#F472B6', petalDark: '#BE185D', center: '#FDE047' };
  if (/\borange|marigold/.test(t)) return { petal: '#FB923C', petalDark: '#C2410C', center: '#78350F' };
  if (/\bpurple|lavender/.test(t)) return { petal: '#A855F7', petalDark: '#6B21A8', center: '#FDE047' };
  return { petal: fallback, petalDark: '#64748B', center: '#FBBF24' };
}

function drawLeavesAndStem(cx: number, cy: number): string {
  return `<path d="M${cx},${cy + 14} Q${cx - 3},${cy + 36} ${cx},${cy + 56}" stroke="#15803D" stroke-width="4.5" stroke-linecap="round" fill="none"/>` +
    `<path d="M${cx - 2},${cy + 40} Q${cx - 28},${cy + 26} ${cx - 34},${cy + 46} Q${cx - 16},${cy + 52} ${cx - 2},${cy + 40} Z" fill="#22C55E" stroke="#15803D" stroke-width="1.8"/>` +
    `<path d="M${cx + 2},${cy + 36} Q${cx + 28},${cy + 22} ${cx + 34},${cy + 42} Q${cx + 16},${cy + 48} ${cx + 2},${cy + 36} Z" fill="#16A34A" stroke="#15803D" stroke-width="1.8"/>`;
}

function renderSingleFlower(optionText: string, cx: number, cy: number): string {
  const t = optionText.toLowerCase();

  // Jasmine: delicate 6-pointed star white petals, golden tiny center, dark glossy leaves
  if (/jasmine/.test(t)) {
    const c = parseFlowerColor(t, '#FFFFFF');
    let petals = '';
    for (let i = 0; i < 6; i++) {
      const a = (i * 60 - 90);
      petals += `<g transform="translate(${cx},${cy}) rotate(${a})"><path d="M0,0 C-9,-12 -8,-28 0,-38 C8,-28 9,-12 0,0 Z" fill="${c.petal}" stroke="${c.petalDark}" stroke-width="1.8"/></g>`;
    }
    return drawLeavesAndStem(cx, cy) + petals +
      `<circle cx="${cx}" cy="${cy}" r="6.5" fill="${c.center}" stroke="#D97706" stroke-width="1.5"/>` +
      `<circle cx="${cx}" cy="${cy}" r="2.2" fill="#FEF3C7"/>`;
  }

  // Dahlia: dense 3-ring layered pointed petals
  if (/dahlia/.test(t)) {
    const c = parseFlowerColor(t, '#EF4444');
    let petals = '';
    for (let i = 0; i < 12; i++) {
      petals += `<g transform="translate(${cx},${cy}) rotate(${i * 30})"><path d="M0,0 C-8,-12 -7,-30 0,-40 C7,-30 8,-12 0,0 Z" fill="${c.petalDark}" stroke="#7F1D1D" stroke-width="0.9"/></g>`;
    }
    for (let i = 0; i < 12; i++) {
      petals += `<g transform="translate(${cx},${cy}) rotate(${i * 30 + 15})"><path d="M0,0 C-7,-10 -6,-24 0,-31 C6,-24 7,-10 0,0 Z" fill="${c.petal}" stroke="#FCA5A5" stroke-width="0.8"/></g>`;
    }
    for (let i = 0; i < 8; i++) {
      petals += `<g transform="translate(${cx},${cy}) rotate(${i * 45})"><path d="M0,0 C-5,-8 -4,-16 0,-20 C4,-16 5,-8 0,0 Z" fill="#FCA5A5"/></g>`;
    }
    return drawLeavesAndStem(cx, cy) + petals + `<circle cx="${cx}" cy="${cy}" r="7" fill="${c.center}"/>`;
  }

  // Chrysanthemum / Marigold: dense slender radial rays
  if (/chrysanthemum|marigold|daisy/.test(t)) {
    const isDaisy = /daisy/.test(t);
    const c = parseFlowerColor(t, isDaisy ? '#FFFFFF' : '#FACC15');
    const count = isDaisy ? 12 : 18;
    let petals = '';
    for (let i = 0; i < count; i++) {
      const len = isDaisy ? 38 : i % 2 === 0 ? 39 : 33;
      petals += `<g transform="translate(${cx},${cy}) rotate(${(i * 360) / count})"><ellipse cx="0" cy="${-len / 2 - 4}" rx="5" ry="${len / 2}" fill="${i % 2 === 0 ? c.petal : c.petalDark}" stroke="${c.petalDark}" stroke-width="0.8"/></g>`;
    }
    return drawLeavesAndStem(cx, cy) + petals +
      `<circle cx="${cx}" cy="${cy}" r="11" fill="${c.center}" stroke="#78350F" stroke-width="1.2"/>` +
      `<circle cx="${cx - 3}" cy="${cy - 2}" r="1.4" fill="#FDE047"/><circle cx="${cx + 3}" cy="${cy + 1}" r="1.4" fill="#FDE047"/><circle cx="${cx}" cy="${cy + 4}" r="1.4" fill="#FDE047"/>`;
  }

  // Hibiscus: 5 wide ruffled rounded petals + long central stamen column
  if (/hibiscus/.test(t)) {
    const c = parseFlowerColor(t, '#3B82F6');
    let petals = '';
    for (let i = 0; i < 5; i++) {
      const a = i * 72 - 90;
      petals += `<g transform="translate(${cx},${cy}) rotate(${a})"><path d="M0,0 C-18,-10 -22,-32 -10,-39 C-2,-42 2,-42 10,-39 C22,-32 18,-10 0,0 Z" fill="${c.petal}" stroke="${c.petalDark}" stroke-width="1.6"/></g>`;
    }
    return drawLeavesAndStem(cx, cy) + petals +
      `<circle cx="${cx}" cy="${cy}" r="9" fill="${c.petalDark}" fill-opacity="0.55"/>` +
      `<line x1="${cx}" y1="${cy}" x2="${cx + 12}" y2="${cy - 26}" stroke="#FDE047" stroke-width="3.2" stroke-linecap="round"/>` +
      `<circle cx="${cx + 12}" cy="${cy - 27}" r="3.5" fill="#EF4444"/><circle cx="${cx + 7}" cy="${cy - 22}" r="2.2" fill="#FEF08A"/><circle cx="${cx + 15}" cy="${cy - 20}" r="2.2" fill="#FEF08A"/>`;
  }

  // Sunflower
  if (/sunflower/.test(t)) {
    let petals = '';
    for (let i = 0; i < 16; i++) {
      petals += `<g transform="translate(${cx},${cy}) rotate(${i * 22.5})"><path d="M0,-8 C-6,-20 -5,-34 0,-42 C5,-34 6,-20 0,-8 Z" fill="#FACC15" stroke="#CA8A04" stroke-width="1"/></g>`;
    }
    return drawLeavesAndStem(cx, cy) + petals +
      `<circle cx="${cx}" cy="${cy}" r="16" fill="#78350F" stroke="#451A03" stroke-width="2"/>` +
      `<circle cx="${cx - 5}" cy="${cy - 5}" r="2" fill="#92400E"/><circle cx="${cx + 4}" cy="${cy - 4}" r="2" fill="#92400E"/><circle cx="${cx}" cy="${cy + 5}" r="2" fill="#92400E"/>`;
  }

  // Rose / Lotus / Tulip / Lily / Generic 6-petal flower
  const c = parseFlowerColor(t, '#F472B6');
  let petals = '';
  for (let i = 0; i < 5; i++) {
    petals += `<g transform="translate(${cx},${cy}) rotate(${i * 72 - 90})"><path d="M0,0 C-14,-12 -15,-30 0,-38 C15,-30 14,-12 0,0 Z" fill="${c.petal}" stroke="${c.petalDark}" stroke-width="1.6"/></g>`;
  }
  return drawLeavesAndStem(cx, cy) + petals + `<circle cx="${cx}" cy="${cy}" r="9" fill="${c.center}" stroke="#B45309" stroke-width="1.2"/>`;
}

const FLOWER_RE = /\b(jasmine|dahlia|chrysanthemum|hibiscus|rose|lotus|sunflower|marigold|lily|tulip|daisy)\b/i;

export function isFlowerChoiceQuestion(prompt: string, options: string[]): boolean {
  if (!options || options.length < 2) return false;
  const flowerOptCount = options.filter((o) => FLOWER_RE.test(String(o || ''))).length;
  return flowerOptCount >= 2 || (FLOWER_RE.test(prompt) && flowerOptCount >= 1);
}

/**
 * Generates a crisp, centered 2x2 botanical flower identification SVG grid
 * with ZERO flower names printed inside the cards (only neutral A/B/C/D badges!).
 */
export function buildFlowerChoiceGridSvg(options: string[]): string {
  const cards = options.slice(0, 4);
  const positions = [
    { x: 10, y: 10, cx: 142, cy: 76 },
    { x: 286, y: 10, cx: 418, cy: 76 },
    { x: 10, y: 166, cx: 142, cy: 232 },
    { x: 286, y: 166, cx: 418, cy: 232 },
  ];
  const cardEls = cards
    .map((opt, idx) => {
      const p = positions[idx];
      const letter = String.fromCharCode(65 + idx);
      return `<rect x="${p.x}" y="${p.y}" width="264" height="144" rx="16" fill="#FFFFFF" stroke="#D8C7F7" stroke-width="2.5"/>` +
        `<rect x="${p.x + 10}" y="${p.y + 10}" width="28" height="28" rx="8" fill="#5B21B6"/>` +
        `<text x="${p.x + 24}" y="${p.y + 29}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="14" fill="#FFFFFF">${letter}</text>` +
        renderSingleFlower(opt, p.cx, p.cy);
    })
    .join('');

  return `<svg viewBox="0 0 560 320" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet"><rect x="0" y="0" width="560" height="320" rx="20" fill="#F8F6FC"/>${cardEls}</svg>`;
}
