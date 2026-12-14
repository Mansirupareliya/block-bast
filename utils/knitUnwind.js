// ── Knit Unwind: rules, geometry and level layouts ──────────────────────
// Pure JavaScript (no React, no physics), so it can be unit-checked in Node.
// The screen (screens/KnitUnwindScreen.js) owns animation and physics; this
// file answers "which pegs are free?", "where does a thread go?", and "which
// picture cells does a finished spool knit?".
//
// World units: the whole game is laid out in a fixed 360 x 800 portrait
// space (9:20) that the screen scales to fit the phone.

import { DESIGNS, renderPicture } from './knitUnwindPictures.js';
import { LEVEL_DATA } from './knitUnwindLevels.js';

// ── Config ───────────────────────────────────────────────────────────────
export const WORLD_W = 360;
export const WORLD_H = 800;

export const COLORS = {
  yellow: '#E5D530',
  orange: '#F26A1B',
  green: '#4CC63A',
  grey: '#A8A8A8',
  red: '#E8384F',
  blue: '#3B8BEB',
  purple: '#9B5DE5',
  pink: '#F06BA8',
  brown: '#9A6337',
};

// Darker shade of each thread colour for coil outlines and stripes.
export const SHADES = {
  yellow: '#B3A41A',
  orange: '#B8460B',
  green: '#2F8F22',
  grey: '#767676',
  red: '#A81E33',
  blue: '#1F5FB0',
  purple: '#6A35B0',
  pink: '#B83D78',
  brown: '#65401F',
};

export const PEG_R = 11;          // visual radius of a peg
export const TAP_R = 22;          // how far from a peg a tap still counts
export { PICTURE_N } from './knitUnwindPictures.js';

// Screen layout (world units).
export const LAYOUT = {
  settings: { x: 38, y: 44, r: 22 },
  restart: { x: 322, y: 44, r: 22 },
  frame: { x: 108, y: 96, size: 144 },
  spoolY: 292,
  spoolXs: [66, 180, 294],
  spoolW: 100,
  spoolH: 46,
  buffer: { x: 44, y: 356, w: 272, h: 20 },
};

// ── Geometry ─────────────────────────────────────────────────────────────
// Teardrop, pointing up when rot = 0: a circle (radius 34, centre 12 below
// the origin) with a tip 58 above the circle centre. The outline is convex.
const TD_R = 34;
const TD_CY = 12;
const TD_TIP = 58;
function makeTeardrop() {
  const pts = [[0, TD_CY - TD_TIP]];
  const a0 = Math.acos(TD_R / TD_TIP);
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const t = a0 + ((2 * Math.PI - 2 * a0) * i) / steps;
    pts.push([TD_R * Math.sin(t), TD_CY - TD_R * Math.cos(t)]);
  }
  return pts;
}
const TEARDROP = makeTeardrop();
export const TEARDROP_PEGS = [[0, -20], [0, 18]];

// A rectangle with rounded corners: radius rTop on the two top corners and
// rBot on the bottom ones (pink panels are arched: big top, small bottom).
function makeRoundRect(w, h, rTop, rBot = rTop) {
  const pts = [];
  const corners = [
    [w / 2 - rTop, -h / 2 + rTop, -90, rTop], [w / 2 - rBot, h / 2 - rBot, 0, rBot],
    [-w / 2 + rBot, h / 2 - rBot, 90, rBot], [-w / 2 + rTop, -h / 2 + rTop, 180, rTop],
  ];
  corners.forEach(([cx, cy, start, r]) => {
    const n = r > 20 ? 8 : 4;
    for (let i = 0; i <= n; i++) {
      const a = ((start + (90 * i) / n) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  });
  return pts;
}

// A grid of pegs on a pink panel (default 3 columns x 4 rows), 34 apart
// across and 32 down, centred on the panel.
export function panelPegOffsets(cols = 3, rows = 4) {
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push([(c - (cols - 1) / 2) * 34, (r - (rows - 1) / 2) * 32]);
  return out;
}

// Local outline of a piece (before rotation).
export function pieceOutline(piece) {
  if (piece.type === 'teardrop') return TEARDROP;
  // Arched top: the top corners round off by about a third of the width.
  return makeRoundRect(piece.w, piece.h, Math.min(piece.w * 0.36, piece.h / 2), 12);
}

// SVG path for a local outline.
export function outlinePath(pts) {
  return `M${pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join('L')}Z`;
}

export const rotate = (x, y, a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
};

function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToPoly(px, py, pts) {
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[j], [bx, by] = pts[i];
    const vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
    best = Math.min(best, Math.hypot(px - (ax + t * vx), py - (ay + t * vy)));
  }
  return best;
}

// Does the piece (at pose x, y, angle) overlap a peg-sized circle at (px, py)?
export function pieceCoversPoint(piece, pose, px, py, margin = PEG_R * 0.8) {
  const [lx, ly] = rotate(px - pose.x, py - pose.y, -pose.angle);
  const pts = piece.outline;
  return pointInPoly(lx, ly, pts) || distToPoly(lx, ly, pts) < margin;
}

export function pegWorld(pose, peg) {
  const [rx, ry] = rotate(peg.dx, peg.dy, pose.angle);
  return [pose.x + rx, pose.y + ry];
}

// Split each colour's region into one part per spool of that colour; spool
// k of a colour (in queue order) knits part k. Parts run top to bottom.
export function pictureParts(grid, spoolQueue) {
  const spoolsOf = {};
  spoolQueue.forEach((c) => { spoolsOf[c] = (spoolsOf[c] || 0) + 1; });
  const parts = {};
  Object.keys(spoolsOf).forEach((color) => {
    const cells = [];
    grid.forEach((row, y) => row.forEach((c, x) => { if (c === color) cells.push([x, y]); }));
    const k = spoolsOf[color];
    parts[color] = [];
    for (let i = 0; i < k; i++) {
      parts[color].push(cells.slice(Math.round((cells.length * i) / k), Math.round((cells.length * (i + 1)) / k)));
    }
  });
  return parts;
}

// ── Level layouts ────────────────────────────────────────────────────────
// A layout is a named arrangement of plates and panels (no colours). A ":f"
// suffix flips the teardrop rows (top row points down, bottom row up), which
// changes what covers what. Teardrops hold 2 pegs; panels hold cols x rows.
const T = (x, y, rot, layer = 0) => ({ type: 'teardrop', x, y, rot, layer, pegs: TEARDROP_PEGS });
const P = (x, y, w, h, layer, cols = 3, rows = 4) => ({ type: 'panel', x, y, w, h, rot: 0, layer, pegs: panelPegOffsets(cols, rows) });
const TD3 = [75, 180, 285];
const TD4 = [54, 139, 221, 306];
const rows = (xs, yTop, yBot, flip) => [
  ...xs.map((x) => T(x, yTop, flip ? 180 : 0)),
  ...xs.map((x) => T(x, yBot, flip ? 0 : 180)),
];
const BIG = [116, 150];
export const LAYOUTS = {
  // The three original hand-made levels.
  classic1: () => [...rows(TD3, 470, 615), P(180, 540, 120, 150, 1)],
  classic2: () => [...rows(TD3, 470, 610), P(116, 535, ...BIG, 1), P(244, 535, ...BIG, 1)],
  classic3: (f) => [...rows(TD3, 465, 640, f), P(115, 505, 116, 140, 1), P(245, 505, 116, 140, 1), P(180, 600, 130, 150, 2)],
  td6: (f) => rows(TD3, 480, 625, f),                                                                   // 12 pegs
  td6p1: (f) => [...rows(TD3, 470, 615, f), P(180, 540, 120, 150, 1)],                                  // 24
  td6s2: (f) => [...rows(TD3, 470, 615, f), P(127, 542, 80, 116, 1, 2, 3), P(233, 542, 80, 116, 1, 2, 3)], // 24
  td8s1: (f) => [...rows(TD4, 470, 615, f), P(180, 542, 80, 150, 1, 2, 4)],                             // 24
  td6p2: (f) => [...rows(TD3, 470, 610, f), P(120, 535, ...BIG, 1), P(240, 535, ...BIG, 1)],            // 36
  td8p1s1: (f) => [...rows(TD4, 470, 615, f), P(130, 535, ...BIG, 1), P(235, 560, 80, 150, 2, 2, 4)],   // 36
  td6p2s1: (f) => [...rows(TD3, 470, 610, f), P(120, 535, ...BIG, 1), P(240, 535, ...BIG, 1), P(180, 560, 80, 116, 2, 2, 3)], // 42
  td6p3: (f) => LAYOUTS.classic3(f),                                                                    // 48
  td8p2s1: (f) => [...rows(TD4, 470, 615, f), P(120, 530, ...BIG, 1), P(240, 530, ...BIG, 1), P(180, 580, 80, 150, 2, 2, 4)], // 48
  td6p2s2: (f) => [...rows(TD3, 470, 610, f), P(120, 535, ...BIG, 1), P(240, 535, ...BIG, 1),
    P(120, 575, 80, 116, 2, 2, 3), P(240, 575, 80, 116, 2, 2, 3)],                                      // 48
  td6p3s1: (f) => [...LAYOUTS.classic3(f), P(180, 560, 80, 116, 3, 2, 3)],                              // 54
};

// Panel size that fits a cols x rows peg grid.
export const panelSize = (cols, rows) => [(cols - 1) * 34 + 46, (rows - 1) * 32 + 46];

// A level's own arrangement, written out piece by piece (generated levels):
//   "@t x,y,rot,layer;p x,y,cols,rows,rot,layer;..."   (rot in degrees)
export function encodeLayout(pieces) {
  return `@${pieces.map((p) => (p.type === 'teardrop'
    ? `t${p.x},${p.y},${p.rot},${p.layer}`
    : `p${p.x},${p.y},${p.cols},${p.rows},${p.rot},${p.layer}`)).join(';')}`;
}

function decodeLayout(code) {
  return code.slice(1).split(';').map((part) => {
    const n = part.slice(1).split(',').map(Number);
    if (part[0] === 't') return T(n[0], n[1], n[2], n[3]);
    const [w, h] = panelSize(n[2], n[3]);
    return { ...P(n[0], n[1], w, h, n[5], n[2], n[3]), rot: n[4], cols: n[2], rows: n[3] };
  });
}

// Pieces of a layout ("name", "name:f" or an "@..." arrangement), pegs
// without colours.
export function layoutPieces(layout) {
  if (layout[0] === '@') return decodeLayout(layout);
  const [name, flag] = layout.split(':');
  return LAYOUTS[name](flag === 'f');
}

// Colour codes used in the compact level table (utils/knitUnwindLevels.js).
export const COLOR_CODES = { y: 'yellow', o: 'orange', g: 'green', a: 'grey', r: 'red', b: 'blue', p: 'purple', k: 'pink', n: 'brown' };
export const CODE_OF = Object.fromEntries(Object.entries(COLOR_CODES).map(([k, v]) => [v, k]));

// Compact level -> full level definition: pieces with coloured pegs, the
// spool queue, and the picture grid. Compact form:
//   { id, picture, palette: 'rayo' (one code per picture role), layout,
//     queue: 'yararoyr', pegs: 'yrarar...' (pieces in order, pegs in order) }
export function expandLevel(c) {
  const colors = c.pegs.split('').map((ch) => COLOR_CODES[ch]);
  let k = 0;
  const pieces = layoutPieces(c.layout).map((p) => ({
    ...p,
    pegs: p.pegs.map(([dx, dy]) => ({ dx, dy, color: colors[k++] })),
  }));
  const palette = c.palette.split('').map((ch) => COLOR_CODES[ch]);
  return {
    id: c.id,
    picture: c.picture,
    palette,
    layout: c.layout,
    spoolCapacity: 3,
    bufferCapacity: c.buffer || 5,
    spoolQueue: c.queue.split('').map((ch) => COLOR_CODES[ch]),
    pieces,
    pegCount: k,
    grid: renderPicture(c.picture, palette),
  };
}

export const LEVELS = LEVEL_DATA.map(expandLevel);

// Fill in derived data a level needs at runtime (outlines, drawing paths,
// ids, picture). Returns fresh objects, so each play starts clean.
export function makeLevel(def) {
  const pieces = def.pieces.map((p, i) => {
    const outline = pieceOutline(p);
    // Teardrops get an inner rim line, shrunk toward the round end.
    const inner = outline.map(([x, y]) => [x * 0.74, TD_CY + (y - TD_CY) * 0.74]);
    return {
      ...p,
      id: i,
      outline,
      path: outlinePath(outline),
      innerPath: p.type === 'teardrop' ? outlinePath(inner) : null,
      pegs: p.pegs.map((g, j) => ({ ...g, id: `${i}:${j}`, state: 'on', t0: 0 })),
    };
  });
  return { ...def, pieces, grid: def.grid };
}

// Peg colour counts must equal spools x capacity, and every queued colour
// must appear in the picture. Returns a list of problems (empty = valid).
export function validateLevel(def) {
  const errors = [];
  const pegs = {}, spools = {};
  def.pieces.forEach((p) => p.pegs.forEach((g) => {
    if (!g.color) errors.push(`piece at ${p.x},${p.y} has a peg with no colour`);
    pegs[g.color] = (pegs[g.color] || 0) + 1;
  }));
  def.spoolQueue.forEach((c) => { spools[c] = (spools[c] || 0) + 1; });
  new Set([...Object.keys(pegs), ...Object.keys(spools)]).forEach((c) => {
    const want = (spools[c] || 0) * def.spoolCapacity;
    if ((pegs[c] || 0) !== want) errors.push(`${c}: ${pegs[c] || 0} pegs but ${spools[c] || 0} spools need ${want}`);
  });
  const grid = DESIGNS[def.picture] ? renderPicture(def.picture, def.palette) : null;
  if (!grid) errors.push(`unknown picture "${def.picture}"`);
  else if (def.palette.length !== DESIGNS[def.picture].roles.length || new Set(def.palette).size !== def.palette.length) {
    errors.push(`picture "${def.picture}" needs ${DESIGNS[def.picture].roles.length} different colours, got ${def.palette.join(',')}`);
  }
  if (grid) Object.keys(spools).forEach((c) => {
    if (!grid.some((row) => row.includes(c))) errors.push(`picture "${def.picture}" has no ${c} cells`);
  });
  return errors;
}

// Is this peg free to tap? `poses` maps piece id -> current pose; pieces in
// `gone` (falling or removed) never cover anything.
export function isPegCovered(pieces, poses, piece, peg, gone) {
  const [px, py] = pegWorld(poses[piece.id], peg);
  return pieces.some((other) => other.layer > piece.layer && !gone(other)
    && pieceCoversPoint(other, poses[other.id], px, py));
}

// The topmost live piece covering this peg (for the "blocked" wiggle).
export function coveringPiece(pieces, poses, piece, peg, gone) {
  const [px, py] = pegWorld(poses[piece.id], peg);
  let best = null;
  pieces.forEach((other) => {
    if (other.layer > piece.layer && !gone(other) && pieceCoversPoint(other, poses[other.id], px, py)
      && (!best || other.layer > best.layer)) best = other;
  });
  return best;
}

// x of slot i on the holding rod.
export function bufferSlotX(i, cap) {
  const b = LAYOUT.buffer;
  return b.x + 24 + (i * (b.w - 48)) / (cap - 1);
}
