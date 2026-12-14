// ── Knit Unwind engine ───────────────────────────────────────────────────
// The game state machine (PLAYING / WIN / LOSE), the matter-js physics and
// the rules for threads, spools, the holding rod and knitting. No React: the
// screen drives it with step(G, dt) once per frame and reads G to draw, and
// scripts/testKnitUnwind.mjs plays levels through it in Node.
//
// All timing runs on one game clock (G.now, ms) advanced by step(), so a
// restart simply drops the old game object. G.fx holds the sound / popup
// hooks the rules call (tap, knit, fail, lose, win).
import Matter from 'matter-js';
import {
  WORLD_H, LAYOUT, TAP_R, LEVELS, bufferSlotX,
  makeLevel, pictureParts, pegWorld, isPegCovered,
} from './knitUnwind.js';

const { Engine, Bodies, Body, Composite, Constraint } = Matter;

// ── Config ───────────────────────────────────────────────────────────────
export const UNWIND_MS = 460;        // peg tap -> thread fully on its spool
export const TRANSFER_MS = 380;      // holding rod -> new spool
export const EXTEND = 0.36;          // share of a thread's time spent stretching out
const KNIT_DELAY = 220;       // full spool -> knitting starts
export const KNIT_MS = 1300;         // knitting one part of the picture
export const SPOOL_POP_MS = 340;
export const SPOOL_FLY_MS = 450;     // a full spool flies into the picture, then the next one pops in
export const WOBBLE_MS = 460;
export const COILS_PER_THREAD = 3;
const OFFSCREEN_Y = WORLD_H + 30;

export const easeOutBack = (k) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2;


// ── Game state ───────────────────────────────────────────────────────────
function newSpool(color, now) {
  return { color, n: 0, reserved: 0, state: 'filling', appearT0: now, wobbleT0: 0 };
}

// Where a full spool is `k` (0..1) of the way along its flight into the frame.
export function flyPose(slot, k) {
  const { spoolXs, spoolY, frame } = LAYOUT;
  const e = 1 - (1 - k) ** 2;
  const tx = frame.x + frame.size / 2, ty = frame.y + frame.size - 10;
  return { x: spoolXs[slot] + (tx - spoolXs[slot]) * e, y: spoolY + (ty - spoolY) * e - Math.sin(k * Math.PI) * 24, scale: 1 - 0.75 * e };
}

export function createGame(levelIdx) {
  const lv = makeLevel(LEVELS[levelIdx]);
  const engine = Engine.create();
  engine.gravity.y = 1;
  const poses = {};
  lv.pieces.forEach((p) => {
    p.mode = 'static'; // static -> hinge (1 peg) -> falling (0 pegs) -> removed
    p.pose = { x: p.x, y: p.y, angle: (p.rot * Math.PI) / 180 };
    p.opacity = 1;
    p.ver = 0;
    p.shakeT0 = 0;
    p.body = null;
    p.hinge = null;
    poses[p.id] = p.pose;
  });
  const queue = [...lv.spoolQueue];
  const slots = [0, 1, 2].map(() => (queue.length ? newSpool(queue.shift(), -1e9) : null));
  return {
    levelIdx,
    lv,
    engine,
    poses,
    queue,
    slots,
    parts: pictureParts(lv.grid, lv.spoolQueue),
    partNext: {},
    buffer: [],          // threads waiting on the rod: { id, color, x, t0, scale }
    bufferInFlight: 0,   // threads on their way to the rod
    threads: [],         // threads being animated
    flying: [],          // (unused: spools now knit from their own pipe)
    flashes: [],         // parts just finished, glowing briefly: { cells, color, t0 }
    knits: [],           // picture parts being knitted
    doneCells: [],       // knitted cells [cx, cy, color]
    events: [],          // { at, fn } run by the frame loop
    status: 'PLAYING',   // PLAYING | WIN | LOSE
    now: 0,
    animUntil: 0,
    bufShakeT0: 0,
    pressed: null,
    nextId: 1,
  };
}

export const isGone = (p) => p.mode === 'falling' || p.mode === 'removed';
const after = (G, ms, fn) => G.events.push({ at: G.now + ms, fn });
export const animFor = (G, ms) => { G.animUntil = Math.max(G.animUntil, G.now + ms); };

// ── Physics ──────────────────────────────────────────────────────────────
// A piece pinned by 2+ pegs stays put (not in the physics world at all).
// With 1 peg left it gets a body hung from that peg by a pin constraint and
// swings; with none left the pin goes and it falls. Pieces never collide.
function updatePins(G, piece) {
  const pins = piece.pegs.filter((g) => g.state !== 'gone');
  if (pins.length >= 2 || isGone(piece)) return;
  const world = G.engine.world;
  if (!piece.body) {
    const w = piece.type === 'teardrop' ? 68 : piece.w;
    const h = piece.type === 'teardrop' ? 92 : piece.h;
    piece.body = Bodies.rectangle(piece.pose.x, piece.pose.y, w, h, {
      angle: piece.pose.angle,
      frictionAir: 0.014,
      collisionFilter: { group: -1, mask: 0 },
    });
    Composite.add(world, piece.body);
  }
  if (pins.length === 1 && piece.mode === 'static') {
    const [px, py] = pegWorld(piece.pose, pins[0]);
    piece.hinge = Constraint.create({
      pointA: { x: px, y: py },
      bodyB: piece.body,
      pointB: { x: px - piece.pose.x, y: py - piece.pose.y },
      length: 0,
      stiffness: 1,
    });
    Composite.add(world, piece.hinge);
    // Held by its centre nut (odd x odd panels) a piece is balanced and
    // stays as it is; otherwise give it a small nudge so it starts to swing.
    const offCentre = Math.hypot(pins[0].dx, pins[0].dy) > 1;
    Body.setAngularVelocity(piece.body, offCentre ? (Math.random() - 0.5) * 0.05 : 0);
    // A hanging piece swings a few times and settles within a few seconds,
    // instead of swaying for ages over the nuts below it.
    piece.body.frictionAir = 0.045;
    piece.mode = 'hinge';
  } else if (pins.length === 0) {
    if (piece.hinge) Composite.remove(world, piece.hinge);
    piece.hinge = null;
    Body.setAngularVelocity(piece.body, piece.body.angularVelocity + (Math.random() < 0.5 ? -1 : 1) * (0.02 + Math.random() * 0.03));
    piece.body.frictionAir = 0.014; // falls freely
    piece.mode = 'falling';
  }
  piece.ver++;
}

function stepPhysics(G, dt) {
  const moving = G.lv.pieces.filter((p) => p.mode === 'hinge' || p.mode === 'falling');
  if (!moving.length) return false;
  Engine.update(G.engine, Math.min(dt, 33));
  let active = false;
  moving.forEach((p) => {
    const b = p.body;
    p.pose.x = b.position.x;
    p.pose.y = b.position.y;
    p.pose.angle = b.angle;
    if (p.mode === 'falling') {
      active = true;
      p.opacity = Math.max(0, Math.min(1, 1 - (p.pose.y - OFFSCREEN_Y) / 160));
      if (p.pose.y > OFFSCREEN_Y + 200) {
        Composite.remove(G.engine.world, b);
        p.mode = 'removed';
        p.ver++;
        checkWin(G);
      }
    } else if (b.speed > 0.02 || b.angularSpeed > 0.0008) {
      active = true;
    }
  });
  return active;
}

// ── Rules: unwinding, spools, the rod, knitting ──────────────────────────
function freeSpool(G, color) {
  const cap = G.lv.spoolCapacity;
  return G.slots.findIndex((s) => s && s.state === 'filling' && s.color === color && s.reserved < cap);
}

export function tapPeg(G, piece, peg, fx) {
  const slot = freeSpool(G, peg.color);
  if (slot < 0 && G.buffer.length + G.bufferInFlight >= G.lv.bufferCapacity) {
    lose(G, fx);
    return;
  }
  const thread = {
    id: G.nextId++, color: peg.color, t0: G.now, dur: UNWIND_MS,
    from: () => pegWorld(piece.pose, peg),
    to: slot >= 0 ? { kind: 'spool', slot } : { kind: 'buffer' },
  };
  if (slot >= 0) G.slots[slot].reserved++;
  else G.bufferInFlight++;
  peg.state = 'unwinding';
  peg.t0 = G.now;
  piece.ver++;
  G.threads.push(thread);
  fx.tap();
  after(G, UNWIND_MS, () => {
    peg.state = 'gone';
    piece.ver++;
    updatePins(G, piece);
    arrive(G, thread);
  });
}

function arrive(G, thread) {
  G.threads = G.threads.filter((t) => t !== thread);
  if (thread.to.kind === 'spool') {
    const s = G.slots[thread.to.slot];
    s.n++;
    s.wobbleT0 = G.now;
    if (G.fx.wind) G.fx.wind(s.n);
    animFor(G, WOBBLE_MS);
    if (s.n >= G.lv.spoolCapacity) after(G, KNIT_DELAY, () => startKnit(G, thread.to.slot));
  } else {
    G.bufferInFlight--;
    const i = G.buffer.length;
    G.buffer.push({ id: thread.id, color: thread.color, x: bufferSlotX(i, G.lv.bufferCapacity), t0: G.now, scale: 0 });
    if (G.fx.rod) G.fx.rod(G.buffer.length >= G.lv.bufferCapacity - 1);
    animFor(G, 250);
    transferFromBuffer(G);
  }
  checkWin(G);
}

// Any thread on the rod whose colour now has a spool with room moves over.
function transferFromBuffer(G) {
  const cap = G.lv.spoolCapacity;
  G.slots.forEach((s, slot) => {
    if (!s || s.state !== 'filling') return;
    while (s.reserved < cap) {
      const i = G.buffer.findIndex((it) => it.color === s.color);
      if (i < 0) break;
      const [it] = G.buffer.splice(i, 1);
      s.reserved++;
      const from = [it.x, LAYOUT.buffer.y + LAYOUT.buffer.h / 2];
      const thread = { id: G.nextId++, color: it.color, t0: G.now, dur: TRANSFER_MS, from: () => from, to: { kind: 'spool', slot } };
      G.threads.push(thread);
      after(G, TRANSFER_MS, () => arrive(G, thread));
    }
  });
}

// A full spool knits the next part of its colour into the picture: outline
// dots appear first (random order), then the cells fill in a scanning stitch.
function startKnit(G, slotIdx) {
  const s = G.slots[slotIdx];
  const k = G.partNext[s.color] || 0;
  G.partNext[s.color] = k + 1;
  const cells = (G.parts[s.color] && G.parts[s.color][k]) || [];
  const t0 = G.now;
  // Knit like a machine: row by row from the top, each row worked from one
  // side to the other and the next row back again, stitch after stitch at
  // an even pace. No random dots, so the part grows as clean rows.
  const byRow = new Map();
  cells.forEach(([x, y]) => { if (!byRow.has(y)) byRow.set(y, []); byRow.get(y).push(x); });
  const order = [];
  [...byRow.keys()].sort((a, b) => a - b).forEach((y, r) => {
    const xs = byRow.get(y).sort((a, b) => a - b);
    if (r % 2) xs.reverse();
    xs.forEach((x) => order.push([x, y]));
  });
  const start = t0 + 140; // the thread reaches up to the canvas first
  const span = KNIT_MS * 0.92 - 140;
  const items = order.map(([cx, cy], i) => ({
    cx, cy, color: s.color, dot: null,
    fill: start + (i / Math.max(1, order.length)) * span,
  }));
  // The spool stays on its pipe and unwinds there while its thread runs up
  // into the picture to the stitch being made. When it is empty, the next
  // spool pops into the slot.
  s.state = 'knitting';
  const knit = { id: G.nextId++, slot: slotIdx, color: s.color, items, cells, t0 };
  G.knits.push(knit);
  G.fx.knit();
  after(G, KNIT_MS + 40, () => finishKnit(G, knit));
}

function finishKnit(G, knit) {
  G.knits = G.knits.filter((x) => x !== knit);
  G.doneCells = G.doneCells.concat(knit.cells.map(([cx, cy]) => [cx, cy, knit.color]));
  // the finished part glows for a moment
  G.flashes = G.flashes.filter((f) => G.now - f.t0 < 600).concat([{ cells: knit.cells, color: knit.color, t0: G.now }]);
  animFor(G, 520);
  // the empty spool is done: the next one pops into its slot
  G.slots[knit.slot] = G.queue.length ? newSpool(G.queue.shift(), G.now) : null;
  animFor(G, SPOOL_POP_MS);
  transferFromBuffer(G);
  checkWin(G);
}

function checkWin(G) {
  if (G.status !== 'PLAYING') return;
  const pegsLeft = G.lv.pieces.some((p) => p.pegs.some((g) => g.state !== 'gone'));
  if (pegsLeft || G.threads.length || G.knits.length || G.flying.length || G.queue.length || G.buffer.length || G.bufferInFlight) return;
  if (G.slots.some(Boolean)) return;
  G.status = 'WIN';
  after(G, 650, () => G.fx.win());
}

function lose(G, fx) {
  G.status = 'LOSE';
  G.bufShakeT0 = G.now;
  animFor(G, 500);
  fx.fail();
  after(G, 900, () => fx.lose());
}

// One frame: run due events, physics, and ease the rod's items.
export function step(G, dt) {
  G.now += dt;
  const due = G.events.filter((e) => e.at <= G.now).sort((a, b) => a.at - b.at);
  if (due.length) {
    G.events = G.events.filter((e) => e.at > G.now);
    due.forEach((e) => e.fn());
  }
  const physicsActive = stepPhysics(G, dt);
  let rodMoving = false;
  G.buffer.forEach((it, i) => {
    const tx = bufferSlotX(i, G.lv.bufferCapacity);
    if (Math.abs(tx - it.x) > 0.3) { it.x += (tx - it.x) * Math.min(1, dt * 0.014); rodMoving = true; }
    const k = Math.min(1, (G.now - it.t0) / 220);
    it.scale = k < 1 ? easeOutBack(k) : 1;
  });
  return physicsActive || rodMoving || G.threads.length > 0 || G.knits.length > 0 || G.now < G.animUntil;
}

// ── Input ────────────────────────────────────────────────────────────────
export function hitButton(wx, wy) {
  const { settings, restart } = LAYOUT;
  if (Math.hypot(wx - settings.x, wy - settings.y) < settings.r + 8) return 'settings';
  if (Math.hypot(wx - restart.x, wy - restart.y) < restart.r + 8) return 'restart';
  return null;
}

// Nearest tappable peg, preferring ones that are free.
export function pickPeg(G, wx, wy) {
  const found = [];
  G.lv.pieces.forEach((piece) => {
    if (isGone(piece)) return;
    piece.pegs.forEach((peg) => {
      if (peg.state !== 'on') return;
      const [px, py] = pegWorld(piece.pose, peg);
      const d = Math.hypot(px - wx, py - wy);
      if (d > TAP_R) return;
      const covered = isPegCovered(G.lv.pieces, G.poses, piece, peg, isGone);
      found.push({ piece, peg, d, covered });
    });
  });
  found.sort((a, b) => (a.covered - b.covered) || (b.piece.layer - a.piece.layer) || (a.d - b.d));
  return found[0] || null;
}
