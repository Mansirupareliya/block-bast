// ── Knit Unwind pictures ─────────────────────────────────────────────────
// Each design is a 32 x 32 drawing in colour *roles* ('A', 'B', ...), so the
// same design can appear in several levels in different colours. A level
// says which design it uses and which thread colour fills each role.
//
// Designs are drawn with tiny shape tests on cell centres (x + 0.5, y + 0.5).

export const PICTURE_N = 32;

const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const inEllipse = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
// Ellipse rotated by `a` radians.
const inRotEllipse = (x, y, cx, cy, rx, ry, a) => {
  const c = Math.cos(a), s = Math.sin(a);
  const dx = x - cx, dy = y - cy;
  return inEllipse(c * dx + s * dy, -s * dx + c * dy, 0, 0, rx, ry);
};
// Within `w` of the segment (x0,y0)-(x1,y1).
const nearSeg = (x, y, x0, y0, x1, y1, w) => {
  const vx = x1 - x0, vy = y1 - y0;
  const t = Math.max(0, Math.min(1, ((x - x0) * vx + (y - y0) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (x0 + t * vx), y - (y0 + t * vy)) <= w;
};
const inPoly = (x, y, pts) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const starPts = (cx, cy, R, r, n = 5) => Array.from({ length: n * 2 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / n;
  const rr = i % 2 ? r : R;
  return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
});

// name: { roles: default colour per role, draw(x, y) -> role | null }
export const DESIGNS = {
  heart: {
    roles: ['red', 'grey', 'yellow', 'orange'],
    draw: (x, y) => {
      const hx = (x - 16) / 8.2, hy = -(y - 12) / 7.6;
      if ((hx * hx + hy * hy - 1) ** 3 - hx * hx * hy ** 3 <= 0) return 'A';
      for (const s of [-1, 1]) {
        const wx = 16 + s * 11;
        if (inEllipse(x, y, wx, 8.5, 4.2, 2.6) || inEllipse(x, y, wx + s * 1.2, 12, 4.4, 2.4)
          || inEllipse(x, y, wx + s * 0.4, 15.2, 3.4, 2)) return 'B';
      }
      if (y >= 20 && y < 27 && Math.abs(x - 16) < 2.2 + (y > 25 ? 1 : 0)) return 'C';
      if (y >= 27 && y < 30 && Math.abs(x - 16) < 8 - (y >= 29 ? 1 : 0)) return 'D';
      return null;
    },
  },
  beanie: {
    roles: ['orange', 'yellow', 'grey', 'green'],
    draw: (x, y) => {
      if (inCircle(x, y, 16, 5.5, 3.6)) return 'A';
      if (y >= 9 && y < 22 && inEllipse(x, y, 16, 22, 12.5, 13)) {
        if (y >= 18.5) return (Math.abs(((x + (y > 20 ? 2 : 0)) % 4) - 2) < 1) ? 'B' : 'D';
        return Math.floor((y - 9) / 3) % 2 === 0 ? 'B' : 'C';
      }
      if (y >= 22 && y < 28 && x > 3 && x < 29) return 'A';
      return null;
    },
  },
  mushroom: {
    roles: ['red', 'grey', 'yellow', 'green', 'blue'],
    draw: (x, y) => {
      for (const [fx, fy] of [[5, 23.5], [27, 22.5]]) {
        if (inCircle(x, y, fx, fy, 1.7)) return 'C';
        if (inCircle(x, y, fx, fy, 3)) return 'E';
      }
      if (y < 16 && inEllipse(x, y, 16, 16, 14, 11)) {
        for (const [sx, sy, sr] of [[9.5, 11, 2.3], [17, 8, 2.4], [23.5, 12, 2.1], [13.5, 14, 1.4], [5.5, 14.5, 1.3]]) {
          if (inCircle(x, y, sx, sy, sr)) return 'B';
        }
        return 'A';
      }
      if (y >= 16 && y < 26 && Math.abs(x - 16) < 4 + (y - 16) * 0.12) return 'C';
      if (y >= 24.5 + Math.sin(x * 0.9) * 1.2) return 'D';
      return null;
    },
  },
  apple: {
    roles: ['red', 'green', 'brown'],
    draw: (x, y) => {
      if (inRect(x, y, 15.2, 4, 17, 10.5)) return 'C';
      if (inRotEllipse(x, y, 21, 6.5, 4.2, 1.9, -0.5)) return 'B';
      if (y > 9.5 && (inCircle(x, y, 12.5, 18, 8.8) || inCircle(x, y, 19.5, 18, 8.8)) && !inCircle(x, y, 16, 7.5, 3)) return 'A';
      return null;
    },
  },
  cherry: {
    roles: ['red', 'green', 'brown'],
    draw: (x, y) => {
      if (inCircle(x, y, 10.5, 22.5, 5.3) || inCircle(x, y, 21.5, 21, 5.3)) return 'A';
      if (inRotEllipse(x, y, 22, 6, 4.6, 2.1, -0.35)) return 'B';
      if (nearSeg(x, y, 10.5, 17.5, 17, 5, 0.9) || nearSeg(x, y, 21.5, 16, 17, 5, 0.9)) return 'C';
      return null;
    },
  },
  star: {
    roles: ['yellow', 'blue'],
    draw: (x, y) => {
      if (inPoly(x, y, starPts(16, 16.8, 13, 5.6))) return 'A';
      if (inCircle(x, y, 16, 16, 15) && !inCircle(x, y, 16, 16, 13.6)) return 'B';
      return null;
    },
  },
  sun: {
    roles: ['yellow', 'orange'],
    draw: (x, y) => {
      const d = Math.hypot(x - 16, y - 16);
      if (d <= 8) return 'A';
      const a = Math.atan2(y - 16, x - 16);
      const k = Math.abs(((a / (Math.PI / 4)) % 1 + 1) % 1 - 0.5);
      if (d >= 10 && d <= 15 && k > 0.5 - 0.22 * (15 - d) / 5) return 'B';
      return null;
    },
  },
  tree: {
    roles: ['green', 'brown', 'red'],
    draw: (x, y) => {
      for (const [ax, ay] of [[11.5, 11], [19.5, 8], [21, 15.5], [13, 16.5], [16.5, 12.5]]) {
        if (inCircle(x, y, ax, ay, 1.4)) return 'C';
      }
      if (inCircle(x, y, 16, 10, 8) || inCircle(x, y, 10, 15, 6) || inCircle(x, y, 22, 15, 6)) return 'A';
      if (inRect(x, y, 14, 18, 18.5, 29)) return 'B';
      if (inRect(x, y, 10, 28, 22.5, 30)) return 'B';
      return null;
    },
  },
  house: {
    roles: ['orange', 'red', 'brown', 'blue'],
    draw: (x, y) => {
      if (inRect(x, y, 9, 18, 12.5, 21.5) || inRect(x, y, 19.5, 18, 23, 21.5)) return 'D';
      if (inRect(x, y, 14, 21, 18, 28)) return 'C';
      if (inRect(x, y, 21, 5, 24, 11)) return 'B';
      if (inPoly(x, y, [[16, 4], [29, 15.5], [3, 15.5]])) return 'B';
      if (inRect(x, y, 6, 15.5, 26, 28)) return 'A';
      return null;
    },
  },
  fish: {
    roles: ['orange', 'yellow', 'blue'],
    draw: (x, y) => {
      if (inCircle(x, y, 8.5, 14.5, 1.4)) return 'C';
      if (inEllipse(x, y, 14, 16, 10, 6.5)) return Math.abs(x - 15.5) < 1.2 ? 'B' : 'A';
      if (inPoly(x, y, [[22, 16], [30, 9], [30, 23]])) return 'B';
      if (inPoly(x, y, [[11, 10.5], [16, 5.5], [19, 10.5]])) return 'B';
      return null;
    },
  },
  cat: {
    roles: ['grey', 'red', 'green'],
    draw: (x, y) => {
      if (inCircle(x, y, 11.5, 17, 1.8) || inCircle(x, y, 20.5, 17, 1.8)) return 'C';
      if (inPoly(x, y, [[16, 20], [14.3, 22], [17.7, 22]])) return 'B';
      if (inPoly(x, y, [[7.5, 11], [8, 4], [12.5, 9]]) || inPoly(x, y, [[24.5, 11], [24, 4], [19.5, 9]])) return 'B';
      if (inEllipse(x, y, 16, 18, 11, 9) || inPoly(x, y, [[5.5, 13], [6.5, 2], [14, 10]]) || inPoly(x, y, [[26.5, 13], [25.5, 2], [18, 10]])) return 'A';
      return null;
    },
  },
  flower: {
    roles: ['red', 'yellow', 'green'],
    draw: (x, y) => {
      if (inCircle(x, y, 16, 12, 3.2)) return 'B';
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        if (inCircle(x, y, 16 + Math.cos(a) * 5.8, 12 + Math.sin(a) * 5.8, 3.7)) return 'A';
      }
      if (inRect(x, y, 15, 18, 17, 30)) return 'C';
      if (inRotEllipse(x, y, 11.5, 24, 4, 1.8, 0.5) || inRotEllipse(x, y, 20.5, 22.5, 4, 1.8, -0.5)) return 'C';
      return null;
    },
  },
  balloon: {
    roles: ['red', 'grey'],
    draw: (x, y) => {
      if (inEllipse(x, y, 16, 12, 8.5, 10)) return 'A';
      if (inPoly(x, y, [[16, 21], [14.2, 23.5], [17.8, 23.5]])) return 'A';
      if (y >= 23.5 && y < 31 && Math.abs(x - (16 + Math.sin(y * 0.9) * 1.3)) < 0.75) return 'B';
      return null;
    },
  },
  cupcake: {
    roles: ['purple', 'orange', 'red'],
    draw: (x, y) => {
      if (inCircle(x, y, 16, 6, 2.6)) return 'C';
      if (inEllipse(x, y, 16, 15, 11, 7) && y < 18) return 'A';
      if (inEllipse(x, y, 16, 10.5, 6.5, 3.5)) return 'A';
      if (y >= 18 && y < 29 && Math.abs(x - 16) < 10 - (y - 18) * 0.3) return 'B';
      return null;
    },
  },
  icecream: {
    roles: ['pink', 'orange', 'red'],
    draw: (x, y) => {
      if (inCircle(x, y, 16, 3.8, 2.2)) return 'C';
      if (inCircle(x, y, 16, 10.5, 6.5) || inCircle(x, y, 10.5, 14.5, 4.5) || inCircle(x, y, 21.5, 14.5, 4.5)) return 'A';
      if (y >= 16 && inPoly(x, y, [[7, 16], [25, 16], [16, 31]])) return 'B';
      return null;
    },
  },
  boat: {
    roles: ['brown', 'grey', 'blue'],
    draw: (x, y) => {
      if (y >= 25.5 + Math.sin(x * 0.8) * 0.9) return 'C';
      if (inPoly(x, y, [[4, 19], [28, 19], [24, 25.5], [8, 25.5]])) return 'A';
      if (inRect(x, y, 15.5, 4, 17, 19)) return 'A';
      if (inPoly(x, y, [[17.5, 4], [17.5, 17.5], [27, 17.5]]) || inPoly(x, y, [[15, 6], [15, 17.5], [7, 17.5]])) return 'B';
      return null;
    },
  },
  rocket: {
    roles: ['grey', 'blue', 'red', 'orange'],
    draw: (x, y) => {
      if (inCircle(x, y, 16, 12, 2.6)) return 'B';
      if (inPoly(x, y, [[13, 27], [19, 27], [16, 31.5]])) return 'D';
      if (inPoly(x, y, [[11.5, 18], [11.5, 26], [7, 27]]) || inPoly(x, y, [[20.5, 18], [20.5, 26], [25, 27]])) return 'C';
      if (inEllipse(x, y, 16, 15, 5, 12.5) && y < 27) return y < 6 ? 'C' : 'A';
      return null;
    },
  },
  moon: {
    roles: ['yellow', 'blue'],
    draw: (x, y) => {
      if (inCircle(x, y, 14, 16, 11) && !inCircle(x, y, 19.5, 12.5, 9)) return 'A';
      for (const [sx, sy, r] of [[23, 23, 2.6], [26, 8, 2], [9, 5, 1.6], [28, 16, 1.4]]) {
        if (inPoly(x, y, starPts(sx, sy, r + 0.6, r * 0.45, 4))) return 'B';
      }
      return null;
    },
  },
  umbrella: {
    roles: ['red', 'yellow', 'brown'],
    draw: (x, y) => {
      if (y < 16 && inEllipse(x, y, 16, 16, 14, 11)) return Math.floor((x - 2) / 4.7) % 2 ? 'B' : 'A';
      if (inRect(x, y, 15.2, 16, 16.8, 27)) return 'C';
      if (y >= 26 && Math.abs(Math.hypot(x - 13.2, y - 27) - 2.6) < 0.8 && y >= 27) return 'C';
      return null;
    },
  },
  cactus: {
    roles: ['green', 'orange', 'pink'],
    draw: (x, y) => {
      if (inCircle(x, y, 16, 4, 2.2)) return 'C';
      if (inPoly(x, y, [[8, 22], [24, 22], [22, 30], [10, 30]])) return 'B';
      if (inRect(x, y, 13, 5.5, 19, 22) || inCircle(x, y, 16, 6.5, 3)) return 'A';
      if (inRect(x, y, 7, 11, 10, 17.5) || inRect(x, y, 7, 15, 13, 18)) return 'A';
      if (inRect(x, y, 22, 8, 25, 14.5) || inRect(x, y, 19, 12, 25, 15)) return 'A';
      return null;
    },
  },
  mug: {
    roles: ['blue', 'brown', 'grey'],
    draw: (x, y) => {
      if (y < 9.5 && [10.5, 15.5, 20.5].some((sx) => Math.abs(x - (sx + Math.sin(y * 1.1) * 1.2)) < 0.8) && y > 2) return 'C';
      if (inEllipse(x, y, 15, 12.5, 8, 2)) return 'B';
      if (inRect(x, y, 7, 12.5, 23, 27) || inEllipse(x, y, 15, 27, 8, 1.6)) return 'A';
      const d = Math.hypot(x - 23, y - 19.5);
      if (x > 23 && d > 2.6 && d < 5) return 'A';
      return null;
    },
  },
  rainbow: {
    roles: ['red', 'orange', 'yellow', 'green', 'grey'],
    draw: (x, y) => {
      for (const [cx, cy] of [[6, 24], [26, 24]]) {
        if (inCircle(x, y, cx, cy, 3.6) || inCircle(x, y, cx - 3, cy + 1.5, 2.6) || inCircle(x, y, cx + 3, cy + 1.5, 2.6)) return 'E';
      }
      if (y > 25) return null;
      const d = Math.hypot(x - 16, y - 25);
      if (d >= 13 && d < 15.5) return 'A';
      if (d >= 10.5 && d < 13) return 'B';
      if (d >= 8 && d < 10.5) return 'C';
      if (d >= 5.5 && d < 8) return 'D';
      return null;
    },
  },
  butterfly: {
    roles: ['purple', 'brown', 'yellow'],
    draw: (x, y) => {
      if (inEllipse(x, y, 16, 16, 1.6, 9)) return 'B';
      if (nearSeg(x, y, 15.5, 7.5, 12, 3, 0.6) || nearSeg(x, y, 16.5, 7.5, 20, 3, 0.6)) return 'B';
      for (const s of [-1, 1]) {
        if (inCircle(x, y, 16 + s * 7.5, 11.5, 2) || inCircle(x, y, 16 + s * 6, 21, 1.5)) return 'C';
        if (inRotEllipse(x, y, 16 + s * 7.5, 11.5, 7, 5.5, s * 0.4) || inRotEllipse(x, y, 16 + s * 6, 21, 5, 4, -s * 0.4)) return 'A';
      }
      return null;
    },
  },
  duck: {
    roles: ['yellow', 'orange', 'blue'],
    draw: (x, y) => {
      if (y >= 25 + Math.sin(x * 0.7) * 0.9) return 'C';
      if (inPoly(x, y, [[25, 10.5], [30, 12], [25, 13.5]])) return 'B';
      if (inCircle(x, y, 21.5, 11, 4.6) || inEllipse(x, y, 14, 19.5, 10, 6)) return 'A';
      return null;
    },
  },
  snowman: {
    roles: ['grey', 'purple', 'orange', 'red'],
    draw: (x, y) => {
      if (inPoly(x, y, [[16, 12], [16, 13.6], [20.5, 13]])) return 'C';
      if (inRect(x, y, 11, 2.5, 21, 8) || inRect(x, y, 9, 7.5, 23, 9.5)) return 'B';
      if (inRect(x, y, 10, 16, 22, 18.5) || inRect(x, y, 18, 18, 20.5, 23)) return 'D';
      if (inCircle(x, y, 16, 13, 5) || inCircle(x, y, 16, 24, 7.5)) return 'A';
      return null;
    },
  },
  strawberry: {
    roles: ['red', 'green', 'yellow'],
    draw: (x, y) => {
      if (inPoly(x, y, [[16, 3], [18, 8], [23, 7], [20, 10.5], [12, 10.5], [9, 7], [14, 8]])) return 'B';
      const inside = y >= 9 && (inCircle(x, y, 16, 15, 9.5) && y < 17) || (y >= 17 && Math.abs(x - 16) < 9.5 - (y - 17) * 0.75 && y < 29);
      if (!inside) return null;
      return ((Math.floor(x) + 2 * Math.floor(y)) % 5 === 0 && y > 11) ? 'C' : 'A';
    },
  },
  car: {
    roles: ['blue', 'grey', 'yellow'],
    draw: (x, y) => {
      if (inCircle(x, y, 9.5, 23, 3.4) || inCircle(x, y, 22.5, 23, 3.4)) return 'B';
      if (inPoly(x, y, [[11, 11.5], [15.5, 11.5], [15.5, 16], [9, 16]]) || inPoly(x, y, [[17, 11.5], [21, 11.5], [23.5, 16], [17, 16]])) return 'C';
      if (inPoly(x, y, [[10, 9.5], [22, 9.5], [26, 16], [30, 17], [30, 22.5], [2, 22.5], [2, 17], [7, 16]])) return 'A';
      return null;
    },
  },
  owl: {
    roles: ['brown', 'yellow', 'grey', 'orange'],
    draw: (x, y) => {
      if (inCircle(x, y, 12, 12, 1.6) || inCircle(x, y, 20, 12, 1.6)) return 'C';
      if (inCircle(x, y, 12, 12, 3.8) || inCircle(x, y, 20, 12, 3.8)) return 'B';
      if (inPoly(x, y, [[16, 14], [14.4, 16.5], [17.6, 16.5]])) return 'D';
      if (inRect(x, y, 11, 27, 14, 29.5) || inRect(x, y, 18, 27, 21, 29.5)) return 'D';
      if (inEllipse(x, y, 16, 17, 10, 11) || inPoly(x, y, [[6.5, 10], [8, 3], [12.5, 7]]) || inPoly(x, y, [[25.5, 10], [24, 3], [19.5, 7]])) {
        if (y > 18 && Math.abs(((x + (Math.floor(y / 2) % 2)) % 3) - 1.5) < 0.5 && inEllipse(x, y, 16, 21, 5, 5)) return 'B';
        return 'A';
      }
      return null;
    },
  },
};

// Number of colour roles a design uses.
export const roleCount = (name) => DESIGNS[name].roles.length;

const cache = new Map();
// 32 x 32 grid of thread colour keys (or null) for a design in a palette
// (palette[i] colours role 'A' + i). Cached: grids are never mutated.
export function renderPicture(name, palette) {
  const key = `${name}:${palette.join(',')}`;
  if (cache.has(key)) return cache.get(key);
  const d = DESIGNS[name];
  const rows = [];
  for (let y = 0; y < PICTURE_N; y++) {
    const row = [];
    for (let x = 0; x < PICTURE_N; x++) {
      const role = d.draw(x + 0.5, y + 0.5);
      row.push(role ? palette[role.charCodeAt(0) - 65] : null);
    }
    rows.push(row);
  }
  cache.set(key, rows);
  return rows;
}
