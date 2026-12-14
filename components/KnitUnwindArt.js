import React, { memo } from 'react';
import Svg, { G, Path, Circle, Rect, Ellipse, Line, Defs, LinearGradient, Stop } from 'react-native-svg';
import { COLORS, SHADES, PEG_R, PICTURE_N, LAYOUT, bufferSlotX } from '../utils/knitUnwind';

export { bufferSlotX };

// ── Knit Unwind drawing ──────────────────────────────────────────────────
// Everything here is plain react-native-svg in world units (360 x 800); the
// screen wraps it in one scaled <Svg>. Components that stay still most of the
// time are memoised, so a frame only redraws what is actually moving.

export const INK = '#333333';          // piece outlines
export const BROWN = '#5A3A1E';        // UI outlines
export const YELLOW = '#F7C61A';
export const PLATE = '#FFFBEF';
export const PINK = '#F79BE3';
// Panels are see-through so players can see the nuts waiting underneath.
const PANEL_ALPHA = 0.62;
export const FRAME_ORANGE = '#F2861B';

const deg = (a) => (a * 180) / Math.PI;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// ── Pegs (nuts) ──────────────────────────────────────────────────────────
// A short stack of thick thread discs seen from slightly above, like a stack
// of coloured washers: each disc has a shaded side and a dark rim, and the
// top one shows a lighter face with a dark hole in the middle.
// `wound` 1 = full stack, 0 = gone; `spin` (deg) slides a sheen across the
// sides so the stack looks like it is turning while it unwinds.
// Shading gradient pegv-* lives in <PipeDefs>.
const DISCS = 4;
const DISC_H = 3.9;

export function Peg({ x, y, color, wound = 1, spin = 0, scale = 1, upright = 0 }) {
  const bw = PEG_R * 1.8;          // disc width
  const half = bw / 2;
  const ery = PEG_R * 0.38;        // perspective squash of the ellipses
  const baseY = (DISCS * DISC_H) / 2 + 1;  // stack centred on its spot
  const n = Math.max(0, Math.min(DISCS, DISCS * wound));
  const shade = SHADES[color];
  const light = mix(COLORS[color], '#FFFFFF', 0.35);
  const discs = [];
  const full = Math.ceil(n - 1e-6);
  for (let i = 0; i < full; i++) {
    const hgt = i === full - 1 ? DISC_H * (n - i) : DISC_H; // the top disc shrinks as it unwinds
    const yb = baseY - i * DISC_H;
    const yt = yb - hgt;
    discs.push(
      <G key={i}>
        <Path
          d={`M${-half},${yt}L${-half},${yb}A${half},${ery} 0 0 0 ${half},${yb}L${half},${yt}Z`}
          fill={`url(#pegv-${color})`} stroke={shade} strokeWidth={0.8}
        />
        {/* thin gap line between discs */}
        <Path d={`M${-half},${yt}A${half},${ery} 0 0 0 ${half},${yt}`} fill="none" stroke={shade} strokeWidth={0.9} />
      </G>,
    );
  }
  const topY = baseY - n * DISC_H;
  const sx = (((spin / 360) * bw * 1.5) % bw) - half;
  return (
    <G transform={`translate(${x} ${y}) rotate(${upright}) scale(${scale})`}>
      <Ellipse cy={baseY + 1.6} rx={half + 2.5} ry={ery + 1.6} fill="rgba(50,35,20,0.25)" />
      {discs}
      {n > 0.05 && (
        <G>
          {spin > 0 && <Line x1={Math.max(-half + 1, sx)} y1={topY + 1} x2={Math.max(-half + 1, sx)} y2={baseY + ery * 0.7} stroke="#FFFFFF" strokeWidth={1.4} opacity={0.35} />}
          <Ellipse cy={topY} rx={half} ry={ery} fill={light} stroke={shade} strokeWidth={0.9} />
          <Ellipse cy={topY} rx={half * 0.5} ry={ery * 0.5} fill="#F4F4F4" stroke={shade} strokeWidth={0.6} />
          <Ellipse cy={topY + 0.2} rx={half * 0.26} ry={ery * 0.26} fill="#3B3B3B" />
        </G>
      )}
    </G>
  );
}

function Hole({ x, y }) {
  return (
    <G transform={`translate(${x} ${y})`}>
      <Circle r={7.5} fill="rgba(0,0,0,0.10)" />
      <Circle r={5.2} fill="#4A3B33" />
    </G>
  );
}

// How an unwinding peg looks `p` (0..1) of the way through: a quick pop,
// spinning while its thread shrinks, then it shrinks away.
export function pegAnim(p) {
  let scale = 1;
  if (p < 0.12) scale = 1 + (p / 0.12) * 0.28;
  else if (p < 0.3) scale = 1.28 - ((p - 0.12) / 0.18) * 0.28;
  else if (p > 0.8) scale = Math.max(0, 1 - (p - 0.8) / 0.2);
  return { scale, wound: 1 - clamp01(p), spin: p * 900 };
}

// ── Pieces (teardrop plates and pink panels) ─────────────────────────────
// `t` is the frame time, passed only while something on the piece moves, so
// a resting piece's props stay equal and memo skips it.
export const Piece = memo(function Piece({ piece, x, y, angle, opacity, ver, t, unwindMs }) {
  let sx = 0;
  if (piece.shakeT0 && t) {
    const k = (t - piece.shakeT0) / 320;
    if (k < 1) sx = Math.sin(k * Math.PI * 6) * 5 * (1 - k);
  }
  const a = deg(angle);
  const panel = piece.type === 'panel';
  const fill = panel ? PINK : PLATE;
  return (
    <G opacity={opacity}>
      <G transform={`translate(${x + sx} ${y + 5}) rotate(${a})`}>
        <Path d={piece.path} fill={panel ? "rgba(80,50,25,0.08)" : "rgba(80,50,25,0.20)"} />
      </G>
      <G transform={`translate(${x + sx} ${y}) rotate(${a})`}>
        <Path d={piece.path} fill={fill} fillOpacity={panel ? PANEL_ALPHA : 1} stroke={INK} strokeWidth={4} strokeLinejoin="round" />
        {piece.type !== 'panel' && (
          <Path d={piece.innerPath} fill="none" stroke="rgba(214,196,160,0.6)" strokeWidth={3} />
        )}
        {piece.pegs.map((peg) => {
          if (peg.state === 'gone') return <Hole key={peg.id} x={peg.dx} y={peg.dy} />;
          if (peg.state === 'unwinding' && t) {
            const an = pegAnim((t - peg.t0) / unwindMs);
            return (
              <React.Fragment key={peg.id}>
                <Hole x={peg.dx} y={peg.dy} />
                <Peg x={peg.dx} y={peg.dy} color={peg.color} upright={-a} {...an} />
              </React.Fragment>
            );
          }
          return <Peg key={peg.id} x={peg.dx} y={peg.dy} color={peg.color} upright={-a} />;
        })}
      </G>
    </G>
  );
});

// ── Threads ──────────────────────────────────────────────────────────────
// A slightly sagging quadratic curve from a to b, drawn between fractions
// s0..s1 of its length (so it can grow from the peg and then be reeled in).
export function threadPath(ax, ay, bx, by, s0, s1, sag = 0.18) {
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  // Bend sideways (perpendicular), always toward the lower side, like a slack thread.
  let nx = -dy / len, ny = dx / len;
  if (ny < 0) { nx = -nx; ny = -ny; }
  const cx = mx + nx * len * sag, cy = my + ny * len * sag;
  const pt = (t) => {
    const u = 1 - t;
    return [u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by];
  };
  const n = 14;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const [x, y] = pt(s0 + ((s1 - s0) * i) / n);
    d += `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return d;
}

export function Thread({ d, color }) {
  // A real thread: dark outline, coloured core, then a twist pattern (short
  // dark diagonal ply marks and a soft shine) running along the strand.
  return (
    <G>
      <Path d={d} fill="none" stroke="rgba(0,0,0,0.15)" strokeWidth={5.6} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={d} fill="none" stroke={SHADES[color]} strokeWidth={4.6} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={d} fill="none" stroke={COLORS[color]} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={d} fill="none" stroke={SHADES[color]} strokeOpacity={0.5} strokeWidth={3.2} strokeDasharray="1 2.2" />
      <Path d={d} fill="none" stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={1} strokeDasharray="1.6 1.6" strokeDashoffset={1.2} strokeLinecap="round" />
    </G>
  );
}

// ── 3D pipes: spools and the holding rod ────────────────────────────────
// Cylinders are shaded with a vertical gradient (dark underside, bright
// highlight near the top), one gradient per colour, defined once in
// <PipeDefs> inside the game's <Svg>.
const ROD_R = 6.5;      // pipe radius
const CAP_RY = 13;      // end cap: an upright ellipse (a disc seen side-on)
const CAP_RX = 4.6;
const RING_RY = ROD_R + 4; // a wrapped thread ring sits proud of the pipe

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (c, to, k) => {
  const a = hex(c), b = hex(to);
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
};
const PIPE_COLORS = { ...COLORS, rod: '#F4F4F2' };

export function PipeDefs() {
  return (
    <Defs>
      {Object.entries(PIPE_COLORS).map(([key, c]) => (
        <LinearGradient key={key} id={`pipe-${key}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={mix(c, '#000000', 0.18)} />
          <Stop offset="0.22" stopColor={mix(c, '#FFFFFF', 0.6)} />
          <Stop offset="0.45" stopColor={c} />
          <Stop offset="0.8" stopColor={mix(c, '#000000', 0.18)} />
          <Stop offset="1" stopColor={mix(c, '#000000', 0.38)} />
        </LinearGradient>
      ))}
      {Object.entries(COLORS).map(([key, c]) => (
        <LinearGradient key={`v${key}`} id={`pegv-${key}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={mix(c, '#000000', 0.35)} />
          <Stop offset="0.3" stopColor={mix(c, '#FFFFFF', 0.4)} />
          <Stop offset="0.55" stopColor={c} />
          <Stop offset="1" stopColor={mix(c, '#000000', 0.4)} />
        </LinearGradient>
      ))}
      <LinearGradient id="pegcore" x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#A9A9A9" />
        <Stop offset="0.35" stopColor="#FAFAFA" />
        <Stop offset="1" stopColor="#9A9A9A" />
      </LinearGradient>
      <LinearGradient id="pegcap" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#FFFFFF" />
        <Stop offset="1" stopColor="#D2D2D2" />
      </LinearGradient>
    </Defs>
  );
}
const fillOf = (key) => `url(#pipe-${key})`;
const edgeOf = (key) => (key === 'rod' ? '#9A9A94' : SHADES[key]);

// A pipe from x0 to x1 (centre line y = 0) with end caps and stand feet.
function Pipe({ x0, x1, colorKey }) {
  const fill = fillOf(colorKey), edge = edgeOf(colorKey);
  return (
    <G>
      <Ellipse cx={(x0 + x1) / 2} cy={ROD_R + 13} rx={(x1 - x0) / 2 + 4} ry={3.2} fill="rgba(90,58,30,0.16)" />
      {[x0, x1].map((cx) => (
        <G key={cx}>
          <Rect x={cx - 1.8} y={ROD_R} width={3.6} height={8} fill={fill} stroke={edge} strokeWidth={0.8} />
          <Ellipse cx={cx} cy={ROD_R + 9.5} rx={6.5} ry={2.8} fill={fill} stroke={edge} strokeWidth={0.8} />
        </G>
      ))}
      <Rect x={x0} y={-ROD_R} width={x1 - x0} height={ROD_R * 2} fill={fill} stroke={edge} strokeWidth={0.8} />
      {[x0, x1].map((cx, i) => (
        <G key={`c${cx}`}>
          <Ellipse cx={cx + (i ? 1.2 : -1.2)} cy={0} rx={CAP_RX} ry={CAP_RY} fill={fill} stroke={edge} strokeWidth={1} />
          <Ellipse cx={cx + (i ? -0.6 : 0.6)} cy={0} rx={CAP_RX * 0.75} ry={CAP_RY - 1.2} fill={fill} stroke={edge} strokeWidth={0.6} opacity={0.9} />
        </G>
      ))}
    </G>
  );
}

// Thread wound round a pipe, drawn like real yarn on a tube: a rounded
// bundle shaded as a cylinder, with curved strands leaning across it. Each
// strand has a dark groove on its trailing side and a shine on its upper
// half. `Winding` fills x0..x1; `k` (0..1) winds it on from the left.
const TURN_W = 3.6;
const TURN_SLANT = 2.6; // how far a strand leans across the tube

function Winding({ x0, x1, color, k = 1 }) {
  const kk = Math.max(0, Math.min(1, k));
  const n = Math.max(1, Math.round((x1 - x0) / TURN_W));
  const w = (x1 - x0) / n;
  const shown = Math.min(n, Math.ceil(n * kk - 1e-6));
  if (shown <= 0) return null;
  const end = x0 + shown * w;
  const ry = RING_RY;
  const s = TURN_SLANT;
  const grooves = [], shines = [];
  for (let i = 0; i <= shown; i++) {
    const gx = x0 + i * w;
    // a strand edge: from the back-top, bowing forward, to the front-bottom
    // strand edges between turns only, so nothing pokes out of the bundle ends
    if (i > 0 && i < shown) grooves.push(`M${(gx + s).toFixed(2)},${-ry + 0.8}Q${(gx + s * 0.15 + 0.9).toFixed(2)},0 ${(gx - s).toFixed(2)},${ry - 0.8}`);
    if (i < shown) {
      const cx = gx + w / 2;
      shines.push(`M${(cx + s * 0.75).toFixed(2)},${(-ry * 0.72).toFixed(2)}Q${(cx + s * 0.35).toFixed(2)},${(-ry * 0.35).toFixed(2)} ${(cx + s * 0.05).toFixed(2)},${(-ry * 0.05).toFixed(2)}`);
    }
  }
  const dark = SHADES[color];
  return (
    <G>
      {/* soft shadow the bundle casts on the pipe */}
      <Rect x={x0 - 0.5} y={-ry + 1.5} width={end - x0 + 1} height={ry * 2} rx={3.5} fill="rgba(0,0,0,0.12)" />
      {/* the bundle: a short cylinder of thread with rounded ends */}
      <Rect x={x0} y={-ry} width={end - x0} height={ry * 2} rx={3} fill={fillOf(color)} stroke={dark} strokeWidth={0.9} />
      <Path d={grooves.join('')} fill="none" stroke={dark} strokeWidth={0.75} strokeOpacity={0.75} strokeLinecap="round" />
      <Path d={shines.join('')} fill="none" stroke="#FFFFFF" strokeWidth={1.1} strokeOpacity={0.6} strokeLinecap="round" />
      {/* end faces, so it reads as wound thread with thickness */}
      <Ellipse cx={x0 + 0.6} cy={0} rx={1.6} ry={ry - 0.6} fill={dark} opacity={0.35} />
      <Ellipse cx={end - 0.6} cy={0} rx={1.6} ry={ry - 0.6} fill="#FFFFFF" opacity={0.18} />
    </G>
  );
}

// Spool geometry, shared with the screen so a thread can aim at the ring
// being wound right now.
const SPOOL_X0 = () => -LAYOUT.spoolW / 2 + 7;
const SPOOL_X1 = () => LAYOUT.spoolW / 2 - 7;
const ringStep = (slots) => (SPOOL_X1() - SPOOL_X0() - 8) / slots;
export function spoolRingX(i, slots) {
  return SPOOL_X0() + 4 + (i + 0.5) * ringStep(slots);
}

// A spool pipe in its colour. `coils` may be fractional: the part-wound
// ring grows in as a thread arrives.
export function Spool({ x, y, color, coils, slots, scale = 1, tilt = 0 }) {
  const step = ringStep(slots);
  const x0 = SPOOL_X0() + 4;
  const filled = Math.max(0, Math.min(slots, coils));
  return (
    <G transform={`translate(${x} ${y}) rotate(${tilt}) scale(${scale})`}>
      <Pipe x0={SPOOL_X0()} x1={SPOOL_X1()} colorKey={color} />
      {filled > 0.02 && <Winding x0={x0} x1={x0 + step * filled} color={color} />}
    </G>
  );
}

export function EmptySpoolSlot({ x, y }) {
  const w = LAYOUT.spoolW;
  return (
    <Rect
      x={x - w / 2} y={y - 16} width={w} height={32} rx={14}
      fill="rgba(160,120,60,0.08)" stroke="rgba(120,85,40,0.3)" strokeWidth={2} strokeDasharray="5 4"
    />
  );
}

// ── Holding rod ──────────────────────────────────────────────────────────
// One long smooth white pipe; each waiting thread is a bundle wound on its
// own stretch of it, with a small mark under the pipe for each place. Items slide left as earlier ones leave
// (`x` is each item's current, eased position).

export function BufferRod({ items, cap, warn, shake }) {
  const b = LAYOUT.buffer;
  const cy = b.y + b.h / 2;
  const gap = (b.w - 48) / (cap - 1);
  return (
    <G transform={`translate(${shake} ${cy})`}>
      <Pipe x0={b.x + 4} x1={b.x + b.w - 4} colorKey="rod" />
      {/* slot marks under the pipe: one small dot per place a thread can wait */}
      {Array.from({ length: cap }, (_, i) => (
        <Ellipse key={i} cx={bufferSlotX(i, cap)} cy={ROD_R + 16} rx={3} ry={1.6} fill="rgba(120,85,40,0.28)" />
      ))}
      {items.map((it) => (
        <G key={it.id} transform={`translate(${it.x} 0)`}>
          <Winding x0={-gap / 2 + 8} x1={gap / 2 - 8} color={it.color} k={it.scale} />
        </G>
      ))}
      {warn && (
        <Rect x={b.x - 2} y={-CAP_RY - 3} width={b.w + 4} height={CAP_RY * 2 + 6} rx={CAP_RY + 3} fill="none" stroke="#D83A2E" strokeWidth={2.5} strokeDasharray="6 4" />
      )}
    </G>
  );
}

// ── Round yellow buttons (settings / restart) ────────────────────────────
const GEAR = (() => {
  const pts = [];
  const teeth = 8;
  for (let i = 0; i < teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 4 < 2 ? 11 : 8;
    pts.push(`${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
})();
// Circular arrow: a 290° arc ending on the right, arrowhead pointing up.
const RESTART = 'M2.9,-8.5 A9,9 0 1 0 9,0';

export function RoundButton({ x, y, r, icon, pressed }) {
  const s = pressed ? 0.9 : 1;
  return (
    <G transform={`translate(${x} ${y}) scale(${s})`}>
      <Circle cy={3.5} r={r} fill="#B98A0B" stroke={BROWN} strokeWidth={3} />
      <Circle r={r} fill={YELLOW} stroke={BROWN} strokeWidth={3} />
      <Ellipse cx={-r * 0.3} cy={-r * 0.45} rx={r * 0.4} ry={r * 0.2} fill="#FFFFFF" opacity={0.45} />
      {icon === 'gear' ? (
        <G>
          <Path d={GEAR} fill={BROWN} strokeLinejoin="round" />
          <Circle r={4} fill={YELLOW} />
        </G>
      ) : (
        <G>
          <Path d={RESTART} fill="none" stroke={BROWN} strokeWidth={4.5} strokeLinecap="round" />
          <Path d="M9,-6.5 L14,1 L4,1 Z" fill={BROWN} stroke={BROWN} strokeWidth={1.5} strokeLinejoin="round" />
        </G>
      )}
    </G>
  );
}

// ── The knitted picture ──────────────────────────────────────────────────
// Background: a plain knitted canvas, soft off-white with faint rows of "V"
// stitches (no grid lines). Knitted cells are merged into horizontal runs so
// a finished picture is a few dozen rects, not a thousand. A row of white
// "V" stitches over the top gives the colours the same knitted texture.
function stitchRows(x, y, size) {
  const c = size / PICTURE_N;
  let d = '';
  for (let r = 0; r < PICTURE_N; r++) {
    for (let i = 0; i <= PICTURE_N * 2; i++) {
      const px = x + (i * c) / 2;
      const py = y + r * c + (i % 2 ? c * 0.82 : c * 0.18);
      d += `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`;
    }
  }
  return d;
}

export const PictureBase = memo(function PictureBase({ x, y, size }) {
  return (
    <G>
      <Rect x={x} y={y} width={size} height={size} fill="#F1EEE8" />
      <Path d={stitchRows(x, y, size)} fill="none" stroke="#DCD6CC" strokeWidth={0.7} strokeLinejoin="round" />
    </G>
  );
});

function runsOf(cells) {
  // cells: [[cx, cy, color]] -> rects merged along rows.
  const byRow = {};
  cells.forEach(([cx, cy, color]) => { (byRow[cy] = byRow[cy] || []).push([cx, color]); });
  const out = [];
  Object.keys(byRow).forEach((ry) => {
    const row = byRow[ry].sort((a, b) => a[0] - b[0]);
    let start = row[0];
    let prev = row[0];
    for (let i = 1; i <= row.length; i++) {
      const cur = row[i];
      if (!cur || cur[0] !== prev[0] + 1 || cur[1] !== prev[1]) {
        out.push({ x: start[0], y: +ry, n: prev[0] - start[0] + 1, color: start[1] });
        start = cur;
      }
      prev = cur;
    }
  });
  return out;
}

export const PictureDone = memo(function PictureDone({ x, y, size, cells }) {
  const c = size / PICTURE_N;
  return (
    <G>
      {runsOf(cells).map((r) => (
        <Rect key={`${r.x},${r.y}`} x={x + r.x * c} y={y + r.y * c} width={r.n * c + 0.3} height={c + 0.3} fill={COLORS[r.color]} />
      ))}
    </G>
  );
});

// Cells of a part being knitted right now. Each item: { cx, cy, color,
// fill: time it is stitched }. A new stitch pops in slightly larger than its
// cell with a white flash, then settles to a plain cell.
const STITCH_POP_MS = 220;
export function PictureKnitting({ x, y, size, items, t }) {
  const c = size / PICTURE_N;
  const done = [], out = [];
  items.forEach((it, i) => {
    if (t < it.fill) return;
    const k = (t - it.fill) / STITCH_POP_MS;
    if (k >= 1) { done.push([it.cx, it.cy, it.color]); return; }
    const s = 1 + 0.45 * Math.sin(Math.PI * Math.min(1, k * 1.4)) * (1 - k); // pop out, settle back
    const cx = x + (it.cx + 0.5) * c, cy = y + (it.cy + 0.5) * c;
    const h = (c / 2 + 0.15) * s;
    out.push(
      <G key={i}>
        <Rect x={cx - h} y={cy - h} width={h * 2} height={h * 2} rx={h * 0.35 * (1 - k)} fill={COLORS[it.color]} />
        <Rect x={cx - h} y={cy - h} width={h * 2} height={h * 2} rx={h * 0.35 * (1 - k)} fill="#FFFFFF" opacity={0.7 * (1 - k)} />
      </G>,
    );
  });
  return (
    <G>
      {runsOf(done).map((r) => (
        <Rect key={`${r.x},${r.y}`} x={x + r.x * c} y={y + r.y * c} width={r.n * c + 0.3} height={c + 0.3} fill={COLORS[r.color]} />
      ))}
      {out}
    </G>
  );
}

// A part that has just been finished glows white for a moment (k: 0..1).
export function PartFlash({ x, y, size, cells, k }) {
  const c = size / PICTURE_N;
  const op = 0.55 * Math.sin(Math.PI * Math.min(1, k));
  if (op <= 0.01) return null;
  return (
    <G opacity={op}>
      {runsOf(cells.map(([cx, cy]) => [cx, cy, 'w'])).map((r) => (
        <Rect key={`${r.x},${r.y}`} x={x + r.x * c} y={y + r.y * c} width={r.n * c + 0.3} height={c + 0.3} fill="#FFFFFF" />
      ))}
    </G>
  );
}

// The knitting needle at the stitch being made: a small silver needle that
// bobs as it works, a soft glow in the thread colour, and a few sparkles
// twinkling around it.
export function KnitHead({ x, y, color, t }) {
  const bob = Math.sin(t * 0.045) * 2.2;
  const sparks = [];
  for (let i = 0; i < 4; i++) {
    const ph = (t * 0.004 + i * 0.25) % 1;           // each sparkle's own 0..1 life
    const a = i * 1.9 + Math.floor(t * 0.004 + i * 0.25) * 2.4;
    const r = 5 + ph * 9;
    const sx = x + Math.cos(a) * r, sy = y + Math.sin(a) * r;
    const sz = 2.2 * Math.sin(Math.PI * ph);
    sparks.push(
      <Path key={i} d={`M${sx},${sy - sz}L${sx + sz * 0.3},${sy - sz * 0.3}L${sx + sz},${sy}L${sx + sz * 0.3},${sy + sz * 0.3}L${sx},${sy + sz}L${sx - sz * 0.3},${sy + sz * 0.3}L${sx - sz},${sy}L${sx - sz * 0.3},${sy - sz * 0.3}Z`} fill="#FFFFFF" opacity={0.9 * (1 - ph * 0.6)} />,
    );
  }
  return (
    <G>
      <Circle cx={x} cy={y} r={7} fill={COLORS[color]} opacity={0.28} />
      <Circle cx={x} cy={y} r={4} fill="#FFFFFF" opacity={0.5} />
      <G transform={`translate(${x} ${y + bob}) rotate(-35)`}>
        <Path d="M0,0L1.6,-16L-1.6,-16Z" fill="#D8DCE2" stroke="#7D8590" strokeWidth={0.6} />
        <Rect x={-2} y={-19} width={4} height={4} rx={1.6} fill="#C6CBD2" stroke="#7D8590" strokeWidth={0.6} />
        <Line x1={-0.4} y1={-14} x2={-0.4} y2={-3} stroke="#FFFFFF" strokeWidth={0.6} opacity={0.8} />
      </G>
      {sparks}
    </G>
  );
}

export const PictureStitches = memo(function PictureStitches({ x, y, size }) {
  return <Path d={stitchRows(x, y, size)} fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth={0.6} strokeLinejoin="round" />;
});

export function PictureFrame({ x, y, size }) {
  return (
    <G>
      <Rect x={x - 9} y={y - 5} width={size + 18} height={size + 18} rx={12} fill="rgba(90,58,30,0.18)" />
      <Rect x={x - 9} y={y - 9} width={size + 18} height={size + 18} rx={12} fill={FRAME_ORANGE} stroke={BROWN} strokeWidth={3} />
      <Rect x={x - 2} y={y - 2} width={size + 4} height={size + 4} rx={4} fill="#C9661A" />
    </G>
  );
}

// Tab above the frame; the "Level 02" text is laid over it by the screen.
export function FrameTab({ cx, y, w, h }) {
  return (
    <G>
      <Rect x={cx - w / 2} y={y} width={w} height={h + 8} rx={8} fill={FRAME_ORANGE} stroke={BROWN} strokeWidth={3} />
    </G>
  );
}

// Standalone picture (level cards and the complete popup).
// `lite` skips the grid lines and stitch texture: the level list shows 80 of
// these at once, and at card size the texture is barely visible anyway.
export const PictureThumb = memo(function PictureThumb({ grid, size, full = true, locked = false, lite = false }) {
  const cells = [];
  if (full && !locked) grid.forEach((row, cy) => row.forEach((color, cx) => { if (color) cells.push([cx, cy, color]); }));
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {lite ? <Rect x={0} y={0} width={size} height={size} fill="#E9E9E9" /> : <PictureBase x={0} y={0} size={size} />}
      {cells.length > 0 && <PictureDone x={0} y={0} size={size} cells={cells} />}
      {!lite && <PictureStitches x={0} y={0} size={size} />}
      {locked && <Rect x={0} y={0} width={size} height={size} fill="rgba(110,110,110,0.55)" />}
    </Svg>
  );
});
