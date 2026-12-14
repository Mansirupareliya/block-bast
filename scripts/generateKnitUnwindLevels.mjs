// Generates utils/knitUnwindLevels.js — the 80 Knit Unwind (Thread Matcher)
// levels.
//
//   node scripts/generateKnitUnwindLevels.mjs
//
// Levels 1–3 are the original hand-made levels and are kept as they are.
// Each later level:
//   1. Gets its own plate-and-panel arrangement, built fresh for it
//      (scripts/knitUnwindLayouts.mjs), sized by its difficulty tier: more
//      pegs, more panels and deeper layers as levels go on. No two levels
//      share an arrangement.
//   2. Gets a picture design with that many colour roles. A design's first
//      appearance uses its own colours; later appearances get new ones.
//   3. Gets spools per colour in proportion to how much of the picture that
//      colour covers (every colour at least one spool).
//   4. Tries random spool orders and peg colourings until one is both
//      winnable (a solver finds a full solution with the 5-thread rod) and
//      about as hard as its tier asks: the share of casual play-throughs that
//      win must fall in the tier's band (see scripts/knitUnwindSolver.mjs).
// Seeded RNG, so re-running produces the same levels.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DESIGNS, renderPicture } from '../utils/knitUnwindPictures.js';
import { expandLevel, validateLevel, encodeLayout, CODE_OF, COLORS } from '../utils/knitUnwind.js';
import { LEVEL_DATA } from '../utils/knitUnwindLevels.js';
import { buildModel, solve, winRate, mulberry32 } from './knitUnwindSolver.mjs';
import { buildLayout } from './knitUnwindLayouts.mjs';

const TOTAL = 80;
const KEEP = LEVEL_DATA.filter((l) => l.id <= 3); // hand-made levels

// [up to level, layout size, colour counts (cycled), win-rate band]
const TIERS = [
  [6, { minPegs: 12, maxPegs: 12, maxPanels: 0, maxLayer: 1 }, [2], [0.8, 1]],
  [10, { minPegs: 18, maxPegs: 24, maxPanels: 1, maxLayer: 1 }, [2, 3], [0.7, 1]],
  [16, { minPegs: 21, maxPegs: 27, maxPanels: 2, maxLayer: 1 }, [3], [0.6, 0.9]],
  [26, { minPegs: 30, maxPegs: 36, maxPanels: 3, maxLayer: 1 }, [3], [0.5, 0.75]],
  [40, { minPegs: 36, maxPegs: 42, maxPanels: 3, maxLayer: 2 }, [3, 4], [0.4, 0.62]],
  [55, { minPegs: 42, maxPegs: 48, maxPanels: 4, maxLayer: 2 }, [4, 3, 3], [0.3, 0.52]],
  [70, { minPegs: 45, maxPegs: 51, maxPanels: 4, maxLayer: 3 }, [3, 4, 3], [0.22, 0.42]],
  [80, { minPegs: 48, maxPegs: 54, maxPanels: 5, maxLayer: 3 }, [4, 3, 5, 3], [0.15, 0.35]],
];

const rng = mulberry32(20261214);
const shuffle = (a, r = rng) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Designs grouped by how many colours they use, in a fixed shuffled order.
const byRoles = {};
Object.keys(DESIGNS).forEach((name) => { (byRoles[DESIGNS[name].roles.length] ||= []).push(name); });
Object.values(byRoles).forEach((list) => shuffle(list));
const nextOf = {};
const usedDesign = new Set(KEEP.map((l) => l.picture));
let lastDesign = KEEP[KEEP.length - 1].picture;

function pickDesign(k) {
  const list = byRoles[k];
  for (let tries = 0; tries < list.length; tries++) {
    const name = list[(nextOf[k] = ((nextOf[k] ?? -1) + 1) % list.length)];
    if (name !== lastDesign) return name;
  }
  return list[0];
}

function pickPalette(name) {
  const roles = DESIGNS[name].roles;
  if (!usedDesign.has(name)) return roles;
  // A fresh colour scheme: shuffle the thread colours, keep them distinct.
  return shuffle(Object.keys(COLORS)).slice(0, roles.length);
}

// Spools per colour, in proportion to the square root of each colour's
// picture area (largest remainder): big regions get more spools, but no one
// colour swamps the level.
function spoolCounts(grid, palette, total) {
  const area = palette.map((c) => Math.sqrt(grid.flat().filter((x) => x === c).length));
  const sum = area.reduce((a, b) => a + b, 0);
  const counts = palette.map(() => 1);
  let left = total - palette.length;
  const want = area.map((a) => (a / sum) * left);
  want.forEach((w, i) => { counts[i] += Math.floor(w); });
  left -= want.reduce((a, w) => a + Math.floor(w), 0);
  want.map((w, i) => [w - Math.floor(w), i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => { counts[i]++; });
  return counts;
}

const levels = [...KEEP];
const usedLayouts = new Set(KEEP.map((l) => l.layout));
const report = [];
for (let n = KEEP.length + 1; n <= TOTAL; n++) {
  const tier = TIERS.find(([upTo]) => n <= upTo);
  const [, size, ks, band] = tier;
  const k = ks[n % ks.length];
  const design = pickDesign(k);
  const palette = pickPalette(design);
  usedDesign.add(design);
  lastDesign = design;
  const grid = renderPicture(design, palette);

  let best = null;
  let [lo, hi] = band;
  let layout = null, pegCount = 0, counts = null, pattern = '';
  for (let attempt = 1; !best; attempt++) {
    if (attempt % 600 === 0) { lo -= 0.05; hi += 0.05; } // widen slowly if the band is hard to hit
    // A new arrangement every 40 colourings, in case this one can't hit the band.
    if (attempt % 40 === 1) {
      let built;
      do { built = buildLayout(rng, size); } while (!built || usedLayouts.has(encodeLayout(built.pieces)));
      layout = encodeLayout(built.pieces);
      pattern = `${built.pattern}+${built.pieces.filter((p) => p.type === 'panel').length}p`;
      pegCount = built.pieces.reduce((a, p) => a + (p.type === 'teardrop' ? 2 : p.cols * p.rows), 0);
      counts = spoolCounts(grid, palette, pegCount / 3);
    }
    const spools = shuffle(palette.flatMap((c, i) => Array(counts[i]).fill(c)));
    const pegs = shuffle(spools.flatMap((c) => [c, c, c]));
    const compact = {
      id: n, picture: design, palette: palette.map((c) => CODE_OF[c]).join(''), layout,
      queue: spools.map((c) => CODE_OF[c]).join(''), pegs: pegs.map((c) => CODE_OF[c]).join(''),
    };
    const def = expandLevel(compact);
    const m = buildModel(def);
    const rate = winRate(m, mulberry32(n * 1000 + attempt), 240);
    if (rate < lo || rate > hi) continue;
    if (!solve(m)) continue;
    const errs = validateLevel(def);
    if (errs.length) throw new Error(`level ${n}: ${errs.join('; ')}`);
    best = { compact, rate, attempt };
  }
  levels.push(best.compact);
  usedLayouts.add(best.compact.layout);
  report.push(`${String(n).padStart(2)} ${design.padEnd(10)} ${pattern.padEnd(11)} pegs ${String(pegCount).padStart(2)} colours ${k}  win ${(best.rate * 100).toFixed(0).padStart(3)}%  (try ${best.attempt})`);
  console.log(report[report.length - 1]);
}

const q = (v) => `'${v}'`;
const body = levels.map((l) => `  { id: ${l.id}, picture: ${q(l.picture)}, palette: ${q(l.palette)}, layout: ${q(l.layout)}, queue: ${q(l.queue)}, pegs: ${q(l.pegs)} },`).join('\n');
const out = `// Generated by scripts/generateKnitUnwindLevels.mjs — do not edit by hand.
// Levels 1–3 are the original hand-made levels; the rest are generated.
// Format: see expandLevel() in utils/knitUnwind.js.
export const LEVEL_DATA = [
${body}
];
`;
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'utils', 'knitUnwindLevels.js');
writeFileSync(file, out);
console.log(`\nWrote ${levels.length} levels to ${file}`);
