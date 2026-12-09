// ── Hill Climb physics ───────────────────────────────────────────────────
// Pure JS (no React / three.js) so it can be tested from Node.
//
// The world is a side-view track: x = distance (m), y = height (m). The car
// is a rigid chassis on two sprung axles. Both axles are driven (4x4), and
// each axle stands for a pair of wheels that the renderer draws at the two
// sides of the car.
//
// Units are SI-ish (kg, m, s, N). Integration runs at a fixed 240 Hz in
// substeps, so a dropped render frame never changes how the car drives.

export const GRAVITY = 9.8;
export const SUBSTEP = 1 / 240;
export const START_X = 6;

// ── Terrain ──────────────────────────────────────────────────────────────
// A flat start, then rolling hills that get taller and steeper with
// distance, on top of a slow climb.
export function terrainHeight(x) {
  const d = x - 20;
  if (d <= 0) return 0;
  const ramp = Math.min(1, d / 50);                 // ease in from the flat start
  const amp = Math.min(2.7, 1 + d / 450);           // hills grow with distance
  const hills =
    2.4 * Math.sin(d * 0.042) +
    1.1 * Math.sin(d * 0.103 + 1.3) +
    0.35 * Math.sin(d * 0.29 + 0.4);
  // The sines start at 0 with a nonzero slope; ramp keeps the join smooth.
  return ramp * (amp * hills + d * 0.035);
}

export function terrainSlope(x) {
  const e = 0.05;
  return (terrainHeight(x + e) - terrainHeight(x - e)) / (2 * e);
}

// ── Gorges under the boardwalk (visual only) ─────────────────────────────
// The whole route is a wooden boardwalk on posts. The car still drives on
// terrainHeight(); in most BRIDGE_SPAN stretches the renderer also drops the
// ground below the deck into a frozen gorge `bridgeDepth(x)` metres deep.
export const BRIDGE_SPAN = 120;
const hash = (n) => {
  const v = Math.sin(n * 12.9898 + 4.1) * 43758.5453;
  return v - Math.floor(v);
};

export function bridgeDepth(x) {
  const k = Math.floor(x / BRIDGE_SPAN);
  if (k < 0) return 0;
  if (k > 0 && hash(k) < 0.3) return 0;     // the first bridge always exists
  const u = x - k * BRIDGE_SPAN;
  const a = 22, b = 104;
  if (u <= a || u >= b) return 0;
  const env = Math.sin((Math.PI * (u - a)) / (b - a));
  return (5 + hash(k + 17) * 7) * Math.min(1, env * 1.8);
}

// ── Upgrades ─────────────────────────────────────────────────────────────
export const MAX_UPGRADE = 5;
export const UPGRADES = [
  { id: 'engine', name: 'Engine', icon: '⚙️' },
  { id: 'tires', name: 'Tires', icon: '🛞' },
  { id: 'suspension', name: 'Suspension', icon: '🔩' },
  { id: 'fuel', name: 'Fuel Tank', icon: '⛽' },
];
export const upgradeCost = (level) => 150 * (level + 1) * (level + 1);

function carSpec(up = {}) {
  const e = up.engine || 0, t = up.tires || 0, s = up.suspension || 0, f = up.fuel || 0;
  return {
    mass: 900,
    inertia: 1100,
    wheelR: 0.45,
    wheelI: 3.2,                       // per axle (two wheels)
    axles: [-1.3, 1.3],                // rear, front: x offset from chassis center
    axleY: -0.25,
    restLen: 0.55,
    spring: 30000 + s * 3500,          // N/m per axle
    damper: 2600 + s * 350,
    grip: 1.05 + t * 0.09,             // friction coefficient
    torque: 1050 + e * 170,            // Nm per axle
    topSpeed: 26 + e * 2.5,            // m/s
    brakeTorque: 1700,
    reverseTorque: 650,
    airControl: 3.4,                   // rad/s² tilt in the air
    fuelMax: 100 + f * 30,
  };
}

// Points on the body that collide with the ground, in chassis space.
const BODY_POINTS = [
  [-1.85, -0.15], [1.85, -0.15], [-1.85, 0.35], [1.85, 0.3],
  [-1.2, 1.05], [0.6, 1.05],
];
// The driver's head: touching the ground ends the run.
export const HEAD_POINT = [-0.25, 1.15];

export function createCar(upgrades) {
  const spec = carSpec(upgrades);
  const y0 = terrainHeight(START_X) + spec.wheelR + spec.restLen - spec.axleY - 0.12;
  return {
    spec,
    x: START_X, y: y0, a: 0,          // position, angle (CCW +)
    vx: 0, vy: 0, w: 0,                // velocity, angular velocity
    wheels: spec.axles.map((ax) => ({
      ax, len: spec.restLen, spin: 0, w: 0, contact: false,
    })),
    fuel: spec.fuelMax,
    crashed: false,
    grounded: false,
    airTime: 0,
  };
}

const rot = (c, s, lx, ly) => [lx * c - ly * s, lx * s + ly * c];

// Advance by `dt` seconds. input = { gas: bool, brake: bool }.
export function stepCar(car, input, dt) {
  let left = Math.min(dt, 0.1);
  while (left > 1e-6) {
    const h = Math.min(SUBSTEP, left);
    substep(car, input, h);
    left -= h;
  }
}

function substep(car, input, dt) {
  const S = car.spec;
  const hasFuel = car.fuel > 0;
  const gas = input.gas && hasFuel && !car.crashed;
  const brake = input.brake && !car.crashed;

  const c = Math.cos(car.a), s = Math.sin(car.a);
  const dx = s, dy = -c;                       // suspension axis (chassis "down")

  let fx = 0, fy = -S.mass * GRAVITY, torque = 0;
  const contacts = [];
  let anyContact = false;

  for (const wh of car.wheels) {
    // Engine / brake torque on this axle, in wheel-spin units (+ = forward).
    let tau = 0;
    if (gas) tau += S.torque * Math.max(0, 1 - wh.w * S.wheelR / S.topSpeed);
    if (brake) {
      if (wh.w > 1.5) tau -= S.brakeTorque;
      else if (wh.w > -10) tau -= S.reverseTorque;
    }
    // Engine reaction rotates the chassis the other way: gas lifts the nose.
    torque += tau * 0.55;

    const [ox, oy] = rot(c, s, wh.ax, S.axleY);
    const px = car.x + ox, py = car.y + oy;
    // Ground under where the wheel would hang at full extension.
    const cx = px + dx * S.restLen;
    const gy = terrainHeight(cx);
    const sl = terrainSlope(cx);
    const nl = Math.hypot(sl, 1);
    const nx = -sl / nl, ny = 1 / nl;
    const dn = dx * nx + dy * ny;            // < 0 when upright

    let len = S.restLen;
    let touching = false;
    if (dn < -0.25) {
      const dist0 = (px - cx) * nx + (py - gy) * ny;
      const L = (S.wheelR - dist0) / dn;
      if (L < S.restLen) { len = L; touching = true; }
    }

    // Braking stops the wheel; it never flips it straight into reverse.
    const nextW = wh.w + (tau / S.wheelI) * dt;
    wh.w = brake && wh.w > 1.5 && nextW < 0 ? 0 : nextW;

    if (!touching) {
      wh.len = S.restLen;
      wh.contact = false;
      wh.w *= 1 - 0.4 * dt;                    // spin-down in the air
      continue;
    }

    anyContact = true;
    wh.contact = true;
    const bottom = len < 0 ? -len : 0;
    const lc = Math.max(0, len);
    wh.len = lc;

    // Contact point and its velocity.
    const qx = px + dx * lc - nx * S.wheelR;
    const qy = py + dy * lc - ny * S.wheelR;
    const rx = qx - car.x, ry = qy - car.y;
    const vqx = car.vx - car.w * ry, vqy = car.vy + car.w * rx;
    const vn = vqx * nx + vqy * ny;

    let N = S.spring * (S.restLen - lc) + 400000 * bottom - S.damper * vn;
    if (bottom > 0 && vn < 0) N -= 8 * S.damper * vn;
    N = Math.max(0, N);
    fx += N * nx; fy += N * ny;
    torque += rx * N * ny - ry * N * nx;
    contacts.push({ wh, nx, ny, rx, ry, N });
  }

  // Body vs ground: stiff penalty springs so the car can land on its roof
  // or nose without sinking into the hill.
  for (const [lx, ly] of BODY_POINTS) {
    const [ox, oy] = rot(c, s, lx, ly);
    const qx = car.x + ox, qy = car.y + oy;
    const gy = terrainHeight(qx);
    if (qy >= gy) continue;
    const sl = terrainSlope(qx);
    const nl = Math.hypot(sl, 1);
    const nx = -sl / nl, ny = 1 / nl;
    const pen = (gy - qy) * ny;
    const vqx = car.vx - car.w * oy, vqy = car.vy + car.w * ox;
    const vn = vqx * nx + vqy * ny;
    const tx = ny, ty = -nx;
    const vt = vqx * tx + vqy * ty;
    const N = Math.max(0, 250000 * pen - 9000 * vn);
    const F = -Math.max(-1, Math.min(1, vt * 2)) * 0.7 * N; // scraping friction
    const fxi = N * nx + F * tx, fyi = N * ny + F * ty;
    fx += fxi; fy += fyi;
    torque += ox * fyi - oy * fxi;
  }

  {
    const [ox, oy] = rot(c, s, HEAD_POINT[0], HEAD_POINT[1]);
    if (car.y + oy < terrainHeight(car.x + ox) + 0.02) car.crashed = true;
  }

  // In the air the pedals tilt the car (the classic stunt control).
  if (!anyContact && !car.crashed) {
    if (input.gas && hasFuel) torque += S.airControl * S.inertia;
    if (input.brake) torque -= S.airControl * S.inertia;
    torque -= car.w * 0.6 * S.inertia;     // a little damping so flips stay catchable
  }

  car.vx += (fx / S.mass) * dt;
  car.vy += (fy / S.mass) * dt;
  car.w += (torque / S.inertia) * dt;

  // Tire friction as impulses that cancel slip, capped by grip * load.
  for (const k of contacts) {
    const { wh, nx, ny, rx, ry, N } = k;
    const tx = ny, ty = -nx;
    const vqx = car.vx - car.w * ry, vqy = car.vy + car.w * rx;
    const vt = vqx * tx + vqy * ty;
    const slip = vt - wh.w * S.wheelR;
    const rt = rx * ty - ry * tx;
    const invLin = 1 / S.mass + (rt * rt) / S.inertia;
    const invTot = invLin + (S.wheelR * S.wheelR) / S.wheelI;
    const jMax = S.grip * N * dt;
    // Rolling resistance: a tiny drag on the wheel toward rest.
    wh.w -= wh.w * 0.08 * dt;
    let j = -slip / invTot;
    if (j > jMax) j = jMax; else if (j < -jMax) j = -jMax;
    car.vx += (j * tx) / S.mass;
    car.vy += (j * ty) / S.mass;
    car.w += (j * rt) / S.inertia;
    wh.w -= (j * S.wheelR) / S.wheelI;
  }

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.a += car.w * dt;
  for (const wh of car.wheels) wh.spin += wh.w * dt;

  car.grounded = anyContact;
  car.airTime = anyContact ? 0 : car.airTime + dt;

  // Fuel: idle burn plus more on the gas.
  car.fuel = Math.max(0, car.fuel - dt * (gas ? 2.1 : 0.45));
}

// ── Pickups ──────────────────────────────────────────────────────────────
// Deterministic so the same track always has the same coins and cans.
export function fuelCanXs(upTo) {
  const out = [];
  let x = 170;
  let i = 0;
  while (x < upTo) {
    out.push(x);
    i += 1;
    x += 190 + i * 35;
  }
  return out;
}

// Coins come in rows of 5, one row every ~40 m, worth more further out.
export function coinsInRange(x0, x1) {
  const out = [];
  const GAP = 40;
  for (let g = Math.max(1, Math.ceil(x0 / GAP)); g * GAP < x1; g++) {
    const base = g * GAP + 8;
    const value = g * GAP > 1000 ? 25 : g * GAP > 400 ? 10 : 5;
    for (let k = 0; k < 5; k++) {
      const x = base + k * 1.6;
      out.push({ id: `${g}:${k}`, x, y: terrainHeight(x) + 1.3, value });
    }
  }
  return out;
}
