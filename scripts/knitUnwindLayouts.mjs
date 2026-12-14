// Builds a fresh plate-and-panel arrangement for one Knit Unwind level.
//
// Bottom layer: 4–8 teardrop plates in one of several patterns (two rows,
// ring, arc, staggered rows, V), each with its own spacing, direction and a
// little tilt. Upper layers: pink panels of random size (2–4 x 2–4 pegs),
// position and slight tilt, stacked up to `maxLayer` deep.
//
// Rules every arrangement keeps:
//   - pieces on the same layer never overlap;
//   - every piece stays inside the play area;
//   - every panel covers at least two pegs of the layers below it, so the
//     layering actually matters;
//   - the total peg count is a multiple of 3 within the requested range.
import { pieceOutline, pieceCoversPoint, pegWorld, panelSize, panelPegOffsets, TEARDROP_PEGS } from '../utils/knitUnwind.js';

const AREA = { x0: 10, x1: 350, y0: 405, y1: 735 };
const round = (v) => Math.round(v);

export function withGeometry(p) {
  const piece = p.type === 'teardrop'
    ? { ...p, pegs: TEARDROP_PEGS.map(([dx, dy]) => ({ dx, dy })) }
    : (() => {
      const [w, h] = panelSize(p.cols, p.rows);
      return { ...p, w, h, pegs: panelPegOffsets(p.cols, p.rows).map(([dx, dy]) => ({ dx, dy })) };
    })();
  piece.outline = pieceOutline(piece);
  piece.pose = { x: p.x, y: p.y, angle: (p.rot * Math.PI) / 180 };
  piece.world = piece.outline.map(([lx, ly]) => pegWorld(piece.pose, { dx: lx, dy: ly }));
  return piece;
}

export const inArea = (piece) => piece.world.every(([x, y]) => x >= AREA.x0 && x <= AREA.x1 && y >= AREA.y0 && y <= AREA.y1);

export function overlaps(a, b, gap = 5) {
  if (Math.hypot(a.x - b.x, a.y - b.y) > 200) return false;
  return a.world.some(([x, y]) => pieceCoversPoint(b, b.pose, x, y, gap))
    || b.world.some(([x, y]) => pieceCoversPoint(a, a.pose, x, y, gap))
    || pieceCoversPoint(b, b.pose, a.x, a.y, gap) || pieceCoversPoint(a, a.pose, b.x, b.y, gap);
}

// ── Bottom layer patterns ────────────────────────────────────────────────
export const PATTERNS = {
  rows(r) {
    const cols = r() < 0.5 ? 3 : 4;
    const span = cols === 3 ? 210 + r() * 30 : 250 + r() * 20;
    const yTop = 465 + r() * 20, yBot = yTop + 140 + r() * 15;
    const topUp = r() < 0.6;
    const out = [];
    for (let row = 0; row < 2; row++) {
      for (let c = 0; c < cols; c++) {
        const x = 180 - span / 2 + (c * span) / (cols - 1) + (r() - 0.5) * 8;
        const up = row === 0 ? topUp : !topUp;
        out.push({ x, y: row ? yBot : yTop, rot: (up ? 0 : 180) + (r() - 0.5) * 24 });
      }
    }
    return out;
  },
  ring(r) {
    const n = 5 + Math.floor(r() * 3);
    const R = 92 + r() * 18, cx = 180, cy = 565 + r() * 15;
    const out = (r() < 0.5);
    const a0 = r() * Math.PI * 2;
    return Array.from({ length: n }, (_, i) => {
      const a = a0 + (i * 2 * Math.PI) / n;
      const deg = (a * 180) / Math.PI;
      return { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) * 0.9, rot: deg + (out ? 90 : -90) };
    });
  },
  arc(r) {
    const n = 4;
    const smile = r() < 0.5;
    const top = 470 + r() * 30;
    return Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1) - 0.5;
      const x = 180 + t * (236 + r() * 10);
      const y = smile ? top + 120 * t * t * 4 * 0.6 : top + 90 - 120 * t * t * 4 * 0.6;
      return { x, y, rot: (smile ? 180 : 0) + t * 70 + (r() - 0.5) * 10 };
    }).concat(r() < 0.6 ? [{ x: 180 + (r() - 0.5) * 20, y: smile ? top + 150 : top - 20 + 160, rot: smile ? 0 : 180 }] : []);
  },
  stagger(r) {
    const ys = [455 + r() * 10, 560 + r() * 10, 665 + r() * 10];
    const flip = r() < 0.5;
    const out = [];
    ys.forEach((y, row) => {
      const xs = row === 1 ? [127, 233] : [75, 180, 285];
      xs.forEach((x) => out.push({ x: x + (r() - 0.5) * 10, y, rot: ((row % 2 === 0) !== flip ? 0 : 180) + (r() - 0.5) * 20 }));
    });
    return out;
  },
  vee(r) {
    const n = 3;
    const up = r() < 0.5;
    const out = [];
    for (const s of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const x = 180 + s * (40 + i * 46);
        const y = up ? 655 - i * 82 : 465 + i * 82;
        // Tilt across the arm of the V, not along it, so tips don't touch.
        out.push({ x, y, rot: (up ? 0 : 180) - s * (up ? 1 : -1) * (18 + (r() - 0.5) * 12) });
      }
    }
    return out;
  },
};

function buildBase(r) {
  const names = Object.keys(PATTERNS);
  for (let tries = 0; tries < 200; tries++) {
    const pick = names[Math.floor(r() * names.length)];
    const pieces = PATTERNS[pick](r).map((t) => withGeometry({ type: 'teardrop', x: round(t.x), y: round(t.y), rot: round(t.rot), layer: 0 }));
    if (!pieces.every(inArea)) continue;
    if (pieces.some((a, i) => pieces.some((b, j) => j > i && overlaps(a, b)))) continue;
    return { pattern: pick, pieces };
  }
  return null;
}

// ── Panels ───────────────────────────────────────────────────────────────
const SIZES = [[3, 4], [3, 3], [2, 4], [2, 3], [3, 2], [4, 3], [2, 2], [4, 2]];

function addPanel(r, pieces, layer) {
  for (let tries = 0; tries < 150; tries++) {
    const [cols, rows] = SIZES[Math.floor(r() * SIZES.length)];
    const [w, h] = panelSize(cols, rows);
    const x = round(w / 2 + 14 + r() * (332 - w));
    const y = round(440 + h / 2 + r() * Math.max(1, 260 - h));
    const rot = r() < 0.45 ? 0 : round((r() - 0.5) * 22);
    const p = withGeometry({ type: 'panel', x, y, cols, rows, rot, layer });
    if (!inArea(p)) continue;
    if (pieces.some((o) => o.layer === layer && overlaps(o, p, 6))) continue;
    // Must sit over at least two pegs below it.
    let covered = 0;
    pieces.forEach((o) => {
      if (o.layer >= layer) return;
      o.pegs.forEach((g) => {
        const [px, py] = pegWorld(o.pose, g);
        if (pieceCoversPoint(p, p.pose, px, py)) covered++;
      });
    });
    if (covered < 2) continue;
    // Its own pegs must not sit right on top of a lower peg (taps would be ambiguous).
    const clash = p.pegs.some((g) => {
      const [px, py] = pegWorld(p.pose, g);
      return pieces.some((o) => o.pegs.some((h) => {
        const [qx, qy] = pegWorld(o.pose, h);
        return Math.hypot(px - qx, py - qy) < 12;
      }));
    });
    if (clash) continue;
    return p;
  }
  return null;
}

const pegsOf = (pieces) => pieces.reduce((a, p) => a + p.pegs.length, 0);

// A new arrangement with a peg total (multiple of 3) in [minPegs, maxPegs],
// at most `maxPanels` panels and layers up to `maxLayer`. Returns plain
// pieces ({ type, x, y, rot, layer, cols?, rows? }) or null.
export function buildLayout(r, { minPegs, maxPegs, maxPanels, maxLayer }) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const base = buildBase(r);
    if (!base) continue;
    const pieces = [...base.pieces];
    let panels = 0;
    while (pegsOf(pieces) < minPegs && panels < maxPanels) {
      const layer = 1 + Math.floor(r() * maxLayer);
      // An upper-layer panel needs something on the layer just below.
      const effective = pieces.some((o) => o.layer === layer - 1) ? layer : 1;
      const p = addPanel(r, pieces, effective);
      if (!p) break;
      pieces.push(p);
      panels++;
    }
    const total = pegsOf(pieces);
    if (total < minPegs || total > maxPegs || total % 3 !== 0) continue;
    return {
      pattern: base.pattern,
      pieces: pieces.map(({ type, x, y, rot, layer, cols, rows }) => (type === 'teardrop'
        ? { type, x, y, rot, layer }
        : { type, x, y, rot, layer, cols, rows })),
    };
  }
  return null;
}
