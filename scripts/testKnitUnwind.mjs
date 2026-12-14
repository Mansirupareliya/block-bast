// Checks every Knit Unwind (Thread Matcher) level.
//
//   node scripts/testKnitUnwind.mjs          all levels
//   node scripts/testKnitUnwind.mjs 12 40    only levels 12 and 40
//
// For each level: the data is valid (peg colours match spools x 3, the
// picture uses exactly the spool colours), the solver finds a winning tap
// order, and replaying that order through the real game engine — physics,
// timing and all — ends in a WIN with every picture cell knitted.
import { LEVELS, validateLevel, isPegCovered } from '../utils/knitUnwind.js';
import { createGame, step, tapPeg, isGone } from '../utils/knitUnwindEngine.js';
import { buildModel, solve } from './knitUnwindSolver.mjs';

const only = process.argv.slice(2).map(Number);
let failures = 0;

function replay(levelIdx, order, model) {
  const G = createGame(levelIdx);
  let won = false, lost = false;
  G.fx = { tap() {}, knit() {}, fail() {}, lose() { lost = true; }, win() { won = true; } };
  let mi = 0, frames = 0, waited = 0;
  const idle = () => !G.threads.length && !G.flying.length && G.events.length === 0;
  while (!won && !lost && frames < 60 * 600) {
    frames++;
    step(G, 1000 / 60);
    if (mi >= order.length || !idle()) continue;
    const ref = model.pegs[order[mi]].peg;
    const piece = G.lv.pieces[model.pegs[order[mi]].piece];
    const peg = piece.pegs.find((g) => g.dx === ref.dx && g.dy === ref.dy);
    // A piece still swinging may cover the peg for a moment: wait for it.
    if (isPegCovered(G.lv.pieces, G.poses, piece, peg, isGone)) {
      if (++waited > 60 * 20) return `peg ${peg.id} stayed covered`;
      continue;
    }
    tapPeg(G, piece, peg, G.fx);
    mi++;
  }
  if (lost) return 'lost';
  if (!won) return 'did not finish';
  const cells = G.lv.grid.flat().filter(Boolean).length;
  if (G.doneCells.length !== cells) return `knitted ${G.doneCells.length}/${cells} cells`;
  return null;
}

LEVELS.forEach((def, i) => {
  if (only.length && !only.includes(i + 1)) return;
  const problems = validateLevel(def);
  if (def.id !== i + 1) problems.push(`id ${def.id} at position ${i + 1}`);
  const model = buildModel(def);
  const order = problems.length ? null : solve(model, 400000);
  if (!problems.length && !order) problems.push('solver found no win');
  if (order) {
    const r = replay(i, order, model);
    if (r) problems.push(`engine replay: ${r}`);
  }
  if (problems.length) failures++;
  console.log(`${problems.length ? 'FAIL' : '  ok'} level ${String(i + 1).padStart(2)} ${def.picture.padEnd(10)} ${String(def.pieces.length).padStart(2)} pieces ${String(def.pegCount).padStart(2)} pegs${problems.length ? '  ' + problems.join('; ') : ''}`);
});

console.log(failures ? `\n${failures} level(s) failed` : '\nAll levels passed');
process.exit(failures ? 1 : 0);
