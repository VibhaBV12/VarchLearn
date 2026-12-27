import test from 'node:test';
import assert from 'node:assert/strict';
import {
  layoutDiagram,
  makeMaze,
  canMove,
  makePatternRounds,
  pickEmoji,
  shuffledDifferent,
  seededRng,
  tokensEqual,
} from '../../shared/utils/visualEngine';

test('Visual Engine: keeps valid, well-spaced AI coordinates', () => {
  const out = layoutDiagram(
    [
      { id: 'a', label: 'Root', x: 50, y: 85 },
      { id: 'b', label: 'Stem', x: 50, y: 50 },
      { id: 'c', label: 'Flower', x: 50, y: 15 },
    ],
    []
  );
  assert.equal(out.strategy, 'provided');
  assert.equal(out.nodes.length, 3);
});

test('Visual Engine: repairs missing, overlapping and out-of-range coordinates', () => {
  const overlapping = layoutDiagram(
    [
      { id: 'a', label: 'Sun', x: 50, y: 50 },
      { id: 'b', label: 'Rain', x: 52, y: 51 },
      { id: 'c', label: 'Soil', x: 500, y: -20 },
    ],
    []
  );
  assert.notEqual(overlapping.strategy, 'provided');
  for (const n of overlapping.nodes) {
    assert.ok(n.x >= 0 && n.x <= 100 && n.y >= 0 && n.y <= 100);
  }
  for (let i = 0; i < overlapping.nodes.length; i++)
    for (let j = i + 1; j < overlapping.nodes.length; j++) {
      const a = overlapping.nodes[i];
      const b = overlapping.nodes[j];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 20, 'auto layout must not stack nodes');
    }

  const noCoords = layoutDiagram([{ label: 'A' }, { label: 'B' }, { label: 'C' }, { label: 'D' }, { label: 'E' }], []);
  assert.equal(noCoords.nodes.length, 5);
  assert.ok(noCoords.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
});

test('Visual Engine: processes become an ordered flow and edges referencing unknown nodes are dropped', () => {
  const out = layoutDiagram(
    [
      { id: 's1', label: 'Evaporation' },
      { id: 's2', label: 'Condensation' },
      { id: 's3', label: 'Precipitation' },
      { id: 's4', label: 'Collection' },
    ],
    [
      { fromId: 's1', toId: 's2' },
      { fromId: 's2', toId: 's3' },
      { fromId: 's3', toId: 's4' },
      { fromId: 's3', toId: 'ghost' },
    ]
  );
  assert.equal(out.strategy, 'flow');
  assert.equal(out.edges.length, 3);
  assert.deepEqual(out.nodes.map((n) => n.id), ['s1', 's2', 's3', 's4']);
  assert.ok(out.nodes[0].y < out.nodes[3].y);
});

test('Visual Engine: empty / junk input never throws', () => {
  assert.equal(layoutDiagram(undefined, undefined).nodes.length, 0);
  assert.equal(layoutDiagram([{}, null as any, { label: 'Only' }], undefined).nodes.length, 1);
});

test('Visual Engine: emoji lookup uses topic words and ignores plain-text "icons"', () => {
  assert.equal(pickEmoji('Roots'), '🌱');
  assert.equal(pickEmoji('Condensation'), '☁️');
  assert.equal(pickEmoji('Zzz unknown', 'icon-name'), pickEmoji('Zzz unknown'));
  assert.equal(pickEmoji('Whatever', '🦋'), '🦋');
});

test('Visual Engine: every generated maze is solvable, deterministic and gems lie on the solution', () => {
  for (const [rows, cols] of [[4, 4], [5, 5], [6, 6], [7, 5]]) {
    for (let s = 0; s < 20; s++) {
      const m = makeMaze(rows, cols, `seed-${s}`, 3);
      assert.deepEqual(m.solution[0], m.start);
      assert.deepEqual(m.solution[m.solution.length - 1], m.goal);
      // every step of the solution is legal
      for (let i = 1; i < m.solution.length; i++) {
        const p = m.solution[i - 1];
        const q = m.solution[i];
        assert.ok(canMove(m, p.r, p.c, q.r - p.r, q.c - p.c), 'solution step must pass through an open side');
      }
      for (const g of m.gems) assert.ok(m.solution.some((p) => p.r === g.r && p.c === g.c));
    }
  }
  assert.deepEqual(makeMaze(5, 5, 'x').cells, makeMaze(5, 5, 'x').cells);
});

test('Visual Engine: pattern rounds have exactly one correct option and a rule explanation', () => {
  for (const level of ['Easy', 'Medium', 'Hard'] as const) {
    const rounds = makePatternRounds(6, level, `lvl-${level}`);
    assert.equal(rounds.length, 6);
    for (const r of rounds) {
      assert.equal(r.cells.length, 5);
      assert.equal(r.options.filter((o) => tokensEqual(o, r.answer)).length, 1);
      assert.ok(r.options.length >= 3);
      assert.ok(r.rule.length > 10);
    }
  }
});

test('Visual Engine: shuffledDifferent never returns the original order', () => {
  const rng = seededRng('abc');
  for (let i = 0; i < 50; i++) {
    const out = shuffledDifferent([1, 2, 3, 4], rng);
    assert.notDeepEqual(out, [1, 2, 3, 4]);
  }
});

import { makeWordSearch } from '../../shared/utils/visualEngine';

test('Visual Engine: word search hides every word in a straight line and is deterministic', () => {
  for (const level of ['Easy', 'Medium', 'Hard'] as const) {
    for (let s = 0; s < 25; s++) {
      const ws = makeWordSearch(['leaf', 'ROOT', 'tree', 'sun', 'flower'], `seed-${s}`, level);
      assert.equal(ws.placements.length, 5);
      for (const p of ws.placements) {
        assert.equal(p.cells.map((c) => ws.grid[c.r][c.c]).join(''), p.word);
        const dr = p.cells[1].r - p.cells[0].r;
        const dc = p.cells[1].c - p.cells[0].c;
        p.cells.forEach((c, i) => assert.ok(c.r === p.cells[0].r + dr * i && c.c === p.cells[0].c + dc * i, 'cells form a straight line'));
      }
      assert.ok(ws.grid.every((row) => row.every((ch) => /^[A-Z]$/.test(ch))));
    }
  }
  assert.deepEqual(makeWordSearch(['LEAF', 'ROOT'], 'x').grid, makeWordSearch(['LEAF', 'ROOT'], 'x').grid);
  assert.throws(() => makeWordSearch(['ABCDEFGHIJKLMNOP'], 'x'), /do not fit/);
});
