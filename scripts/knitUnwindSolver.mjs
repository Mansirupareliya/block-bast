// Fast model of a Knit Unwind level for the level generator and tests.
//
// It follows the game's rules (utils/knitUnwindEngine.js) without animation
// or physics: a tapped thread goes straight to a matching spool with room,
// otherwise onto the holding rod (losing if the rod is full); a full spool is
// replaced at once by the next in the queue, which pulls its colour off the
// rod. Pieces pinned by 2+ pegs stay put; a piece with 1 peg left is treated
// as hanging at rest from it (centre straight below the pin), which is where
// the physics settles it; with no pegs it is gone.
import { makeLevel, pegWorld, pieceCoversPoint } from '../utils/knitUnwind.js';

export function buildModel(def) {
  const lv = makeLevel(def);
  const poses = {};
  lv.pieces.forEach((p) => { poses[p.id] = { x: p.x, y: p.y, angle: (p.rot * Math.PI) / 180 }; });
  const pegs = [];
  lv.pieces.forEach((p) => p.pegs.forEach((g) => pegs.push({ piece: p.id, color: g.color, peg: g })));
  const pegIds = lv.pieces.map((p) => p.pegs.map((g) => pegs.findIndex((x) => x.peg === g)));
  const hangPose = (o, k) => {
    const g = o.pegs[k];
    const [px, py] = pegWorld(poses[o.id], g);
    // Pinned at its centre it is balanced and doesn't move.
    if (Math.hypot(g.dx, g.dy) <= 1) return poses[o.id];
    return { x: px, y: py + Math.hypot(g.dx, g.dy), angle: -Math.PI / 2 - Math.atan2(g.dy, g.dx) };
  };
  // cover[i][o]: does piece o cover peg i — { stat, hang: [per remaining peg k] }
  const cover = pegs.map(({ piece, peg }) => {
    const p = lv.pieces[piece];
    const [px, py] = pegWorld(poses[piece], peg);
    return lv.pieces.map((o) => (o.layer <= p.layer ? null : {
      stat: pieceCoversPoint(o, poses[o.id], px, py),
      hang: o.pegs.map((_, k) => pieceCoversPoint(o, hangPose(o, k), px, py)),
    }));
  });
  return { lv, pegs, pegIds, cover, cap: def.spoolCapacity, bufCap: def.bufferCapacity };
}

export function initState(m) {
  const q = [...m.lv.spoolQueue];
  return {
    removed: new Set(),
    rem: m.lv.pieces.map((p) => p.pegs.length),
    slots: [0, 1, 2].map(() => (q.length ? { c: q.shift(), n: 0 } : null)),
    q,
    buf: [],
  };
}

const clone = (s) => ({ removed: new Set(s.removed), rem: [...s.rem], slots: s.slots.map((x) => x && { ...x }), q: [...s.q], buf: [...s.buf] });

export function freePegs(m, s) {
  const out = [];
  for (let i = 0; i < m.pegs.length; i++) {
    if (s.removed.has(i)) continue;
    const cv = m.cover[i];
    let blocked = false;
    for (let o = 0; o < cv.length && !blocked; o++) {
      const c = cv[o];
      if (!c) continue;
      if (s.rem[o] >= 2) blocked = c.stat;
      else if (s.rem[o] === 1) blocked = c.hang[m.pegIds[o].findIndex((pi) => !s.removed.has(pi))];
    }
    if (!blocked) out.push(i);
  }
  return out;
}

// Tap peg i. Returns the new state, or null if the thread had nowhere to go.
export function apply(m, s0, i) {
  const s = clone(s0);
  const { piece, color } = m.pegs[i];
  s.removed.add(i);
  s.rem[piece]--;
  const slot = s.slots.find((x) => x && x.c === color && x.n < m.cap);
  if (slot) slot.n++;
  else {
    if (s.buf.length >= m.bufCap) return null;
    s.buf.push(color);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (let k = 0; k < 3; k++) {
      if (s.slots[k] && s.slots[k].n >= m.cap) { s.slots[k] = s.q.length ? { c: s.q.shift(), n: 0 } : null; changed = true; }
      const ns = s.slots[k];
      while (ns && ns.n < m.cap) {
        const bi = s.buf.indexOf(ns.c);
        if (bi < 0) break;
        s.buf.splice(bi, 1);
        ns.n++;
        changed = true;
      }
    }
  }
  return s;
}

const fitsSpool = (m, s, i) => s.slots.some((x) => x && x.c === m.pegs[i].color && x.n < m.cap);

// Depth-first search for a winning tap order (pegs that go straight onto a
// spool are tried first). Returns the order, or null if none was found
// within `limit` states.
export function solve(m, limit = 250000) {
  const seen = new Set();
  let nodes = 0;
  const go = (s, path) => {
    if (s.removed.size === m.pegs.length) return path;
    if (++nodes > limit) return null;
    const key = `${[...s.removed].sort((a, b) => a - b).join(',')}|${[...s.buf].sort().join('')}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const fr = freePegs(m, s).sort((a, b) => fitsSpool(m, s, b) - fitsSpool(m, s, a));
    for (const i of fr) {
      const n = apply(m, s, i);
      if (n) {
        const r = go(n, [...path, i]);
        if (r) return r;
      }
    }
    return null;
  };
  return go(initState(m), []);
}

// A casual player: usually taps a free peg that fits a spool, sometimes any
// free peg. Used to measure difficulty (share of such plays that win).
export function randomPlay(m, rng, smart = 0.75) {
  let s = initState(m);
  while (s.removed.size < m.pegs.length) {
    const fr = freePegs(m, s);
    if (!fr.length) return false;
    const good = fr.filter((i) => fitsSpool(m, s, i));
    const pool = good.length && rng() < smart ? good : fr;
    s = apply(m, s, pool[Math.floor(rng() * pool.length)]);
    if (!s) return false;
  }
  return true;
}

export function winRate(m, rng, runs = 300) {
  let wins = 0;
  for (let t = 0; t < runs; t++) if (randomPlay(m, rng)) wins++;
  return wins / runs;
}

// Seeded RNG so generated levels are reproducible.
export const mulberry32 = (a) => () => {
  a |= 0; a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
