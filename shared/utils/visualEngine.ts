/**
 * VarchLearn Visual Engine — pure, framework-free logic shared by the student app and the admin portal.
 *
 * Everything here is deterministic for a given seed, tolerant of malformed AI output
 * (missing / overlapping / out-of-range coordinates, missing icons), and has no UI dependencies.
 */

// ---------------------------------------------------------------------------
// Seeded randomness (so a given activity always produces the same puzzle)
// ---------------------------------------------------------------------------

export function hashSeed(input: string | number): number {
  const str = String(input);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 */
export function seededRng(seed: string | number): () => number {
  let a = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Shuffle but guarantee the result differs from the input order (needed for ordering puzzles). */
export function shuffledDifferent<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  if (items.length < 2) return [...items];
  for (let attempt = 0; attempt < 12; attempt++) {
    const out = shuffled(items, rng);
    if (out.some((v, i) => v !== items[i])) return out;
  }
  return [...items.slice(1), items[0]];
}

// ---------------------------------------------------------------------------
// Icons: map a concept label to a friendly emoji when the AI did not supply one
// ---------------------------------------------------------------------------

const LEXICON: Array<[RegExp, string]> = [
  [/\broot/i, '🌱'], [/\bseed/i, '🌰'], [/sprout|seedling|germinat/i, '🌱'], [/sapling/i, '🌿'],
  [/\bleaf|leaves|foliage/i, '🍃'], [/\bstem|trunk/i, '🌿'], [/flower|petal|bloom|blossom/i, '🌸'],
  [/\bfruit/i, '🍎'], [/\btree/i, '🌳'], [/plant/i, '🪴'], [/pollen|pollinat|\bbee\b/i, '🐝'],
  [/sun|solar|sunlight/i, '☀️'], [/water|rain|precipitat/i, '💧'], [/evaporat|vapou?r|steam/i, '♨️'],
  [/condens|cloud/i, '☁️'], [/collect|ocean|sea\b|lake|river/i, '🌊'], [/snow|ice|freez/i, '❄️'],
  [/wind|air|breath/i, '💨'], [/soil|earth|ground|mud/i, '🟤'], [/rock|stone|mineral/i, '🪨'],
  [/volcan|lava|magma/i, '🌋'], [/moon/i, '🌙'], [/star\b|stars\b/i, '⭐'], [/planet|orbit|solar system/i, '🪐'],
  [/\bearth\b/i, '🌍'], [/heart|pulse|blood/i, '❤️'], [/lung/i, '🫁'], [/brain|nerve|think/i, '🧠'],
  [/bone|skelet/i, '🦴'], [/muscle/i, '💪'], [/eye|sight|vision/i, '👁️'], [/ear\b|hearing|sound|vibrat/i, '👂'],
  [/nose|smell/i, '👃'], [/tongue|taste/i, '👅'], [/tooth|teeth|digest|stomach|food|nutri/i, '🍽️'],
  [/energy|power|electric|current|battery/i, '⚡'], [/light|bulb|lamp/i, '💡'], [/magnet/i, '🧲'],
  [/force|push|pull|motion/i, '🏃'], [/heat|hot|temperature|thermo/i, '🔥'], [/circuit|wire/i, '🔌'],
  [/animal|mammal|bird|fish|insect/i, '🐾'], [/habitat|forest|jungle/i, '🌲'], [/desert|cactus/i, '🏜️'],
  [/ocean|marine/i, '🐋'], [/farm|crop|agricult/i, '🌾'], [/bridge|build|construct/i, '🏗️'],
  [/map|direction|compass|north/i, '🧭'], [/book|read|story|text/i, '📖'], [/number|count|add|sum|math/i, '🔢'],
  [/triangle/i, '🔺'], [/circle|round/i, '⚪'], [/square|rectangle/i, '🟦'], [/clock|time/i, '⏰'],
  [/coin|money|price|cost/i, '🪙'], [/recycle|waste|trash/i, '♻️'], [/pump|valve|pipe/i, '🔧'],
  [/butterfl/i, '🦋'], [/elephant/i, '🐘'], [/apple/i, '🍎'], [/canopy|treetop/i, '🌳'], [/wildlife|creature/i, '🐾'], [/hedge|bush|shrub/i, '🌿'],
  [/hexagon/i, '⬢'], [/nectar|honey/i, '🍯'], [/gear|machine|engine/i, '⚙️'], [/lever|pulley|wheel/i, '🛞'], [/boat|float|sink/i, '⛵'],
];

const FALLBACK_EMOJI = ['🔷', '🔶', '🟣', '🟢', '🟠', '🔵', '🟡', '🔴'];

export function pickEmoji(label: string, given?: string, index = 0): string {
  const g = (given || '').trim();
  // Accept anything that is short and not plain ASCII letters (i.e. an actual emoji / symbol)
  if (g && g.length <= 8 && /[^\x00-\x7F]/.test(g)) return g;
  for (const [re, emoji] of LEXICON) if (re.test(label)) return emoji;
  return FALLBACK_EMOJI[index % FALLBACK_EMOJI.length];
}

export const NODE_COLORS = ['#7041C6', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#14B8A6', '#6366F1'];

// ---------------------------------------------------------------------------
// Diagram layout
// ---------------------------------------------------------------------------

export interface DiagramNodeInput {
  id?: string;
  label?: string;
  description?: string;
  x?: number;
  y?: number;
  emoji?: string;
  icon?: string;
  color?: string;
  role?: string;
}

export interface DiagramEdgeInput {
  from?: string;
  to?: string;
  fromId?: string;
  toId?: string;
  label?: string;
}

export interface LaidOutNode {
  id: string;
  label: string;
  description: string;
  /** 0..100, centre of the node */
  x: number;
  y: number;
  emoji: string;
  color: string;
  index: number;
}

export interface LaidOutEdge {
  from: string;
  to: string;
  label?: string;
}

export interface DiagramLayout {
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
  /** which strategy produced the positions */
  strategy: 'provided' | 'flow' | 'ring' | 'single';
}

const NODE_GAP_X = 24; // in the 0..100 space; a bubble plus its name pill is about this wide
const NODE_GAP_Y = 24;

function isFiniteIn(n: unknown, lo: number, hi: number): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function layoutDiagram(
  rawNodes: DiagramNodeInput[] | undefined,
  rawEdges: DiagramEdgeInput[] | undefined,
  options: { maxNodes?: number; forceAuto?: boolean } = {}
): DiagramLayout {
  const maxNodes = options.maxNodes ?? 8;
  const seen = new Set<string>();
  const base = (rawNodes || [])
    .filter((n) => n && (n.label || n.id))
    .slice(0, maxNodes)
    .map((n, i) => {
      let id = String(n.id || `node_${i + 1}`);
      if (seen.has(id)) id = `${id}_${i + 1}`;
      seen.add(id);
      const label = String(n.label || n.id || `Part ${i + 1}`).trim();
      return {
        id,
        label,
        description: String(n.description || n.role || '').trim(),
        x: n.x,
        y: n.y,
        emoji: pickEmoji(label, n.emoji || n.icon, i),
        color: n.color && /^#[0-9a-f]{3,8}$/i.test(n.color) ? n.color : NODE_COLORS[i % NODE_COLORS.length],
        index: i,
      };
    });

  const ids = new Set(base.map((n) => n.id));
  const edges: LaidOutEdge[] = (rawEdges || [])
    .map((e) => ({ from: String(e.from ?? e.fromId ?? ''), to: String(e.to ?? e.toId ?? ''), label: e.label }))
    .filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);

  if (base.length === 0) return { nodes: [], edges: [], strategy: 'single' };
  if (base.length === 1) {
    return { nodes: [{ ...base[0], x: 50, y: 50 }], edges: [], strategy: 'single' };
  }

  // 1) Trust provided coordinates only if they are all valid and the nodes don't collide.
  const providedOk =
    !options.forceAuto &&
    base.every((n) => isFiniteIn(n.x, 0, 100) && isFiniteIn(n.y, 0, 100)) &&
    base.every((a, i) =>
      base.every(
        (b, j) =>
          j <= i ||
          // nodes (bubble + name pill) must not share a rectangle of roughly NODE_GAP_X by NODE_GAP_Y
          Math.abs((a.x as number) - (b.x as number)) >= NODE_GAP_X || Math.abs((a.y as number) - (b.y as number)) >= NODE_GAP_Y
      )
    );
  if (providedOk) {
    return {
      nodes: base.map((n) => ({ ...n, x: clamp(n.x as number, 14, 86), y: clamp(n.y as number, 14, 86) })),
      edges,
      strategy: 'provided',
    };
  }

  // 2) Chains / processes read best as a top-to-bottom zig-zag flow.
  const degree = new Map<string, number>();
  edges.forEach((e) => {
    degree.set(e.from, (degree.get(e.from) || 0) + 1);
    degree.set(e.to, (degree.get(e.to) || 0) + 1);
  });
  const isChain = edges.length >= base.length - 1 && base.every((n) => (degree.get(n.id) || 0) <= 2);
  const isProcessLike = base.length >= 4 && (edges.length === 0 || isChain);
  if (isProcessLike || (isChain && edges.length > 0)) {
    const order = chainOrder(base.map((n) => n.id), edges);
    const byId = new Map(base.map((n) => [n.id, n]));
    const count = order.length;
    const nodes = order.map((id, i) => {
      const n = byId.get(id)!;
      const y = count === 1 ? 50 : 14 + (72 * i) / (count - 1);
      const x = count <= 2 ? 50 : i % 2 === 0 ? 30 : 70;
      return { ...n, x, y };
    });
    const autoEdges =
      edges.length > 0 ? edges : order.slice(1).map((id, i) => ({ from: order[i], to: id } as LaidOutEdge));
    return { nodes, edges: autoEdges, strategy: 'flow' };
  }

  // 3) Everything else: a ring starting at the top.
  const count = base.length;
  const radius = count <= 3 ? 28 : 34;
  const nodes = base.map((n, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
    return { ...n, x: 50 + radius * Math.cos(angle), y: 50 + radius * Math.sin(angle) };
  });
  return { nodes, edges, strategy: 'ring' };
}

function chainOrder(ids: string[], edges: LaidOutEdge[]): string[] {
  if (edges.length === 0) return ids;
  const next = new Map<string, string>();
  const hasIncoming = new Set<string>();
  edges.forEach((e) => {
    if (!next.has(e.from)) next.set(e.from, e.to);
    hasIncoming.add(e.to);
  });
  const start = ids.find((id) => !hasIncoming.has(id)) ?? ids[0];
  const out: string[] = [];
  const guard = new Set<string>();
  let cur: string | undefined = start;
  while (cur && !guard.has(cur)) {
    out.push(cur);
    guard.add(cur);
    cur = next.get(cur);
  }
  ids.forEach((id) => {
    if (!guard.has(id)) out.push(id);
  });
  return out;
}

// ---------------------------------------------------------------------------
// Maze generation (recursive backtracker) with collectibles along the solution
// ---------------------------------------------------------------------------

export interface MazeCell {
  /** true = wall present on that side */
  t: boolean;
  r: boolean;
  b: boolean;
  l: boolean;
}

export interface Maze {
  rows: number;
  cols: number;
  cells: MazeCell[][];
  start: { r: number; c: number };
  goal: { r: number; c: number };
  solution: Array<{ r: number; c: number }>;
  /** cells (on the solution path, excluding start/goal) where collectibles sit */
  gems: Array<{ r: number; c: number }>;
}

export function makeMaze(rows: number, cols: number, seed: string | number, gemCount = 3): Maze {
  const rng = seededRng(seed);
  const cells: MazeCell[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ t: true, r: true, b: true, l: true }))
  );
  const visited = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const stack: Array<[number, number]> = [[0, 0]];
  visited[0][0] = true;
  const dirs = [
    { dr: -1, dc: 0, a: 't', b: 'b' },
    { dr: 0, dc: 1, a: 'r', b: 'l' },
    { dr: 1, dc: 0, a: 'b', b: 't' },
    { dr: 0, dc: -1, a: 'l', b: 'r' },
  ] as const;

  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const options = shuffled(dirs, rng).filter((d) => {
      const nr = r + d.dr;
      const nc = c + d.dc;
      return nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr][nc];
    });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const d = options[0];
    const nr = r + d.dr;
    const nc = c + d.dc;
    cells[r][c][d.a] = false;
    cells[nr][nc][d.b] = false;
    visited[nr][nc] = true;
    stack.push([nr, nc]);
  }

  const start = { r: 0, c: 0 };
  const goal = { r: rows - 1, c: cols - 1 };
  const solution = solveMaze(cells, rows, cols, start, goal);
  const inner = solution.slice(1, -1);
  const gems: Array<{ r: number; c: number }> = [];
  const wanted = Math.min(gemCount, inner.length);
  for (let i = 0; i < wanted; i++) gems.push(inner[Math.floor(((i + 1) * inner.length) / (wanted + 1))]);
  return { rows, cols, cells, start, goal, solution, gems };
}

function solveMaze(
  cells: MazeCell[][],
  rows: number,
  cols: number,
  start: { r: number; c: number },
  goal: { r: number; c: number }
): Array<{ r: number; c: number }> {
  const key = (r: number, c: number) => r * cols + c;
  const prev = new Map<number, number>();
  const queue: Array<[number, number]> = [[start.r, start.c]];
  prev.set(key(start.r, start.c), -1);
  while (queue.length) {
    const [r, c] = queue.shift()!;
    if (r === goal.r && c === goal.c) break;
    const cell = cells[r][c];
    const moves: Array<[boolean, number, number]> = [
      [!cell.t, r - 1, c],
      [!cell.r, r, c + 1],
      [!cell.b, r + 1, c],
      [!cell.l, r, c - 1],
    ];
    for (const [open, nr, nc] of moves) {
      if (open && nr >= 0 && nr < rows && nc >= 0 && nc < cols && !prev.has(key(nr, nc))) {
        prev.set(key(nr, nc), key(r, c));
        queue.push([nr, nc]);
      }
    }
  }
  const path: Array<{ r: number; c: number }> = [];
  let cur: number | undefined = key(goal.r, goal.c);
  while (cur !== undefined && cur !== -1) {
    path.push({ r: Math.floor(cur / cols), c: cur % cols });
    cur = prev.get(cur);
  }
  return path.reverse();
}

/** Can the player step from (r,c) in direction (dr,dc)? */
export function canMove(maze: Maze, r: number, c: number, dr: number, dc: number): boolean {
  const nr = r + dr;
  const nc = c + dc;
  if (nr < 0 || nr >= maze.rows || nc < 0 || nc >= maze.cols) return false;
  const cell = maze.cells[r][c];
  if (dr === -1) return !cell.t;
  if (dr === 1) return !cell.b;
  if (dc === 1) return !cell.r;
  return !cell.l;
}

// ---------------------------------------------------------------------------
// Pattern rounds
// ---------------------------------------------------------------------------

export type PatternShape = 'circle' | 'square' | 'triangle' | 'star' | 'diamond';

export interface PatternToken {
  shape: PatternShape;
  color: string;
}

export interface PatternRound {
  /** visible cells; the final cell is hidden and equals `answer` */
  cells: PatternToken[];
  answer: PatternToken;
  options: PatternToken[];
  /** kid-friendly explanation of the rule, shown after answering */
  rule: string;
}

const SHAPES: PatternShape[] = ['circle', 'square', 'triangle', 'star', 'diamond'];
const SHAPE_NAME: Record<PatternShape, string> = {
  circle: 'circle', square: 'square', triangle: 'triangle', star: 'star', diamond: 'diamond',
};
const PATTERN_COLORS = [
  { hex: '#7041C6', name: 'purple' },
  { hex: '#0EA5E9', name: 'blue' },
  { hex: '#10B981', name: 'green' },
  { hex: '#F59E0B', name: 'orange' },
  { hex: '#EF4444', name: 'red' },
  { hex: '#EC4899', name: 'pink' },
];
const colorName = (hex: string) => PATTERN_COLORS.find((c) => c.hex === hex)?.name ?? 'colour';
export const tokensEqual = (a: PatternToken, b: PatternToken) => a.shape === b.shape && a.color === b.color;

export function makePatternRounds(
  count: number,
  level: 'Easy' | 'Medium' | 'Hard',
  seed: string | number
): PatternRound[] {
  const rng = seededRng(seed);
  const rounds: PatternRound[] = [];
  for (let i = 0; i < count; i++) {
    const shapes = shuffled(SHAPES, rng);
    const colors = shuffled(PATTERN_COLORS, rng).map((c) => c.hex);
    const kind = level === 'Easy' ? i % 2 : level === 'Medium' ? 1 + (i % 3) : 2 + (i % 3);
    let cells: PatternToken[];
    let rule: string;
    const t = (s: number, c: number): PatternToken => ({ shape: shapes[s], color: colors[c] });

    if (kind === 0) {
      // A B A B A ?
      cells = [t(0, 0), t(1, 1), t(0, 0), t(1, 1), t(0, 0), t(1, 1)];
      rule = `It goes ${colorName(colors[0])} ${SHAPE_NAME[shapes[0]]}, ${colorName(colors[1])} ${SHAPE_NAME[shapes[1]]}, again and again.`;
    } else if (kind === 1) {
      // A A B A A ?
      cells = [t(0, 0), t(0, 0), t(1, 1), t(0, 0), t(0, 0), t(1, 1)];
      rule = `Two ${colorName(colors[0])} ${SHAPE_NAME[shapes[0]]}s, then one ${colorName(colors[1])} ${SHAPE_NAME[shapes[1]]}. Repeat!`;
    } else if (kind === 2) {
      // A B C A B ?
      cells = [t(0, 0), t(1, 1), t(2, 2), t(0, 0), t(1, 1), t(2, 2)];
      rule = `Three shapes take turns: ${SHAPE_NAME[shapes[0]]}, ${SHAPE_NAME[shapes[1]]}, ${SHAPE_NAME[shapes[2]]}.`;
    } else if (kind === 3) {
      // same shape, colours cycle
      cells = [t(0, 0), t(0, 1), t(0, 2), t(0, 0), t(0, 1), t(0, 2)];
      rule = `The shape stays the same. Only the colour changes: ${colorName(colors[0])}, ${colorName(colors[1])}, ${colorName(colors[2])}.`;
    } else {
      // shape period 2, colour period 3 -> both change on their own rhythm
      cells = Array.from({ length: 6 }, (_, p) => t(p % 2, p % 3));
      rule = 'Look at shapes and colours separately — shapes swap every step, colours repeat every three steps.';
    }

    const answer = cells[5];
    const visible = cells.slice(0, 5);
    const distractors: PatternToken[] = [];
    const push = (tok: PatternToken) => {
      if (!tokensEqual(tok, answer) && !distractors.some((d) => tokensEqual(d, tok))) distractors.push(tok);
    };
    push({ shape: answer.shape, color: colors[(colors.indexOf(answer.color) + 1 + colors.length) % colors.length] });
    push({ shape: shapes[(shapes.indexOf(answer.shape) + 1) % shapes.length], color: answer.color });
    push({ shape: shapes[(shapes.indexOf(answer.shape) + 2) % shapes.length], color: colors[4] });
    const options = shuffled([answer, ...distractors.slice(0, level === 'Easy' ? 2 : 3)], rng);
    rounds.push({ cells: visible, answer, options, rule });
  }
  return rounds;
}

// ---------------------------------------------------------------------------
// Word search
// ---------------------------------------------------------------------------

export interface WordSearchPlacement {
  word: string;
  cells: Array<{ r: number; c: number }>;
}

export interface WordSearch {
  size: number;
  grid: string[][];
  placements: WordSearchPlacement[];
}

/**
 * Builds a word search where every word is truly hidden in a straight line (right, down or diagonal).
 * Deterministic for a seed; grows the grid if the words do not fit.
 */
export function makeWordSearch(rawWords: string[], seed: string | number, level: 'Easy' | 'Medium' | 'Hard' = 'Easy'): WordSearch {
  const words = Array.from(new Set(rawWords.map((w) => w.toUpperCase().replace(/[^A-Z]/g, '')).filter((w) => w.length >= 2))).sort((a, b) => b.length - a.length);
  const longest = words[0]?.length ?? 4;
  const dirs: Array<[number, number]> = level === 'Easy' ? [[0, 1], [1, 0]] : [[0, 1], [1, 0], [1, 1]];
  for (let size = Math.max(6, longest + 1); size <= 10; size++) {
    const rng = seededRng(`${seed}:${size}`);
    const grid: string[][] = Array.from({ length: size }, () => Array<string>(size).fill(''));
    const placements: WordSearchPlacement[] = [];
    let ok = true;
    for (const word of words) {
      let placed = false;
      for (let attempt = 0; attempt < 120 && !placed; attempt++) {
        const [dr, dc] = dirs[Math.floor(rng() * dirs.length)];
        const r0 = Math.floor(rng() * size);
        const c0 = Math.floor(rng() * size);
        const rEnd = r0 + dr * (word.length - 1);
        const cEnd = c0 + dc * (word.length - 1);
        if (rEnd >= size || cEnd >= size) continue;
        const cells = Array.from({ length: word.length }, (_, i) => ({ r: r0 + dr * i, c: c0 + dc * i }));
        if (cells.every((cell, i) => grid[cell.r][cell.c] === '' || grid[cell.r][cell.c] === word[i])) {
          cells.forEach((cell, i) => (grid[cell.r][cell.c] = word[i]));
          placements.push({ word, cells });
          placed = true;
        }
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok) {
      const alphabet = 'ABCDEFGHIJKLMNOPRSTUW';
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!grid[r][c]) grid[r][c] = alphabet[Math.floor(rng() * alphabet.length)];
      return { size, grid, placements };
    }
  }
  throw new Error('Word search: words do not fit in a 10x10 grid');
}
