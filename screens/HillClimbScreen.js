import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, Pressable, StatusBar, Dimensions, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GLView } from 'expo-gl';
import { Renderer } from 'expo-three';
import * as THREE from 'three';
import { Text } from '../components/AppText';
import BackButton from '../components/BackButton';
import { LEVEL_FONT } from '../utils/fonts';
import { playTap, playClick, playMatch, playFail, playLocked, playSuccess } from '../utils/audioManager';
import { hapticPlace } from '../utils/haptics';
import { STORAGE_KEYS, loadJSON, saveJSON, loadNumber, saveNumber } from '../utils/storage';
import { noteLevelComplete, runAfterLevelAd } from '../utils/interstitialAd';
import { useBackHandler } from '../utils/useBackHandler';
import {
  createCar, stepCar, terrainHeight, coinsInRange, fuelCanXs,
  START_X, UPGRADES, MAX_UPGRADE, upgradeCost,
} from '../utils/hillClimb';

// ── Hill Climb 4x4 ───────────────────────────────────────────────────────
// A 3D (three.js via expo-gl) side-scrolling hill driver. Physics lives in
// utils/hillClimb.js; this file draws the world, reads the pedals and runs
// the garage / game-over flow.
//
// Controls: hold the right half of the screen (GAS) or the left half
// (BRAKE / REVERSE). In the air, GAS tilts the car back and BRAKE tilts it
// forward. The run ends when the driver's head hits the ground or the
// tank is empty and the car has stopped.

const { width: SW } = Dimensions.get('window');

const CHUNK = 50;          // terrain mesh chunk length (m)
const STEP = 0.5;          // terrain sample spacing (m)
const ROAD_Z = 3.2;        // half-width of the drivable strip
const BACK_Z = -26;        // background hill layer
const COLORS = {
  sky: 0x8fd3ff,
  grassA: 0x6cc644, grassB: 0x5db63a, grassLip: 0x3f8f2a,
  dirtTop: 0x9a6534, dirtMid: 0x7a4d27, dirtDeep: 0x4c2f17,
  backHill: 0x4f9a46, backHillDeep: 0x3a7a3a,
  body: 0xe8402a, bodyDark: 0xa82a1a, cage: 0x2b2b2b,
};

const rand = (a, b) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

// ── Mesh builders ────────────────────────────────────────────────────────
function pushQuad(pos, col, a, b, c, d, color) {
  // a,b,c,d: [x,y,z] counter-clockwise as seen from the visible side.
  pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < 6; i++) col.push(color.r, color.g, color.b);
}

function buildTerrainChunk(i, mats) {
  const group = new THREE.Group();
  const x0 = i * CHUNK;
  const pos = [], col = [];
  const cGrassA = new THREE.Color(COLORS.grassA), cGrassB = new THREE.Color(COLORS.grassB);
  const cLip = new THREE.Color(COLORS.grassLip);
  const cTop = new THREE.Color(COLORS.dirtTop), cMid = new THREE.Color(COLORS.dirtMid);
  const cDeep = new THREE.Color(COLORS.dirtDeep);

  for (let x = x0; x < x0 + CHUNK - 1e-6; x += STEP) {
    const xa = x, xb = x + STEP;
    const ha = terrainHeight(xa), hb = terrainHeight(xb);
    // Grass top, in 4 m stripes so speed reads at a glance.
    const g = Math.floor(xa / 4) % 2 === 0 ? cGrassA : cGrassB;
    pushQuad(pos, col, [xa, ha, ROAD_Z], [xb, hb, ROAD_Z], [xb, hb, -ROAD_Z], [xa, ha, -ROAD_Z], g);
    // Front cliff face: grass lip, then dirt layers.
    pushQuad(pos, col, [xa, ha - 0.4, ROAD_Z], [xb, hb - 0.4, ROAD_Z], [xb, hb, ROAD_Z], [xa, ha, ROAD_Z], cLip);
    pushQuad(pos, col, [xa, ha - 3.5, ROAD_Z], [xb, hb - 3.5, ROAD_Z], [xb, hb - 0.4, ROAD_Z], [xa, ha - 0.4, ROAD_Z], cTop);
    pushQuad(pos, col, [xa, ha - 12, ROAD_Z], [xb, hb - 12, ROAD_Z], [xb, hb - 3.5, ROAD_Z], [xa, ha - 3.5, ROAD_Z], cMid);
    pushQuad(pos, col, [xa, ha - 60, ROAD_Z], [xb, hb - 60, ROAD_Z], [xb, hb - 12, ROAD_Z], [xa, ha - 12, ROAD_Z], cDeep);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  group.add(new THREE.Mesh(geo, mats.terrain));

  // Background hills: a softer, taller layer far behind the road.
  const bpos = [], bcol = [];
  const cB = new THREE.Color(COLORS.backHill), cBD = new THREE.Color(COLORS.backHillDeep);
  const bh = (x) => terrainHeight(x) * 0.6 + 6 + 5 * Math.sin(x * 0.021 + 2) + 3 * Math.sin(x * 0.057);
  for (let x = x0; x < x0 + CHUNK - 1e-6; x += 2) {
    const ha = bh(x), hb = bh(x + 2);
    pushQuad(bpos, bcol, [x, ha - 70, BACK_Z], [x + 2, hb - 70, BACK_Z], [x + 2, hb, BACK_Z], [x, ha, BACK_Z], cBD);
    pushQuad(bpos, bcol, [x, ha, BACK_Z], [x + 2, hb, BACK_Z], [x + 2, hb, BACK_Z - 8], [x, ha, BACK_Z - 8], cB);
  }
  const bgeo = new THREE.BufferGeometry();
  bgeo.setAttribute('position', new THREE.Float32BufferAttribute(bpos, 3));
  bgeo.setAttribute('color', new THREE.Float32BufferAttribute(bcol, 3));
  bgeo.computeVertexNormals();
  group.add(new THREE.Mesh(bgeo, mats.terrain));

  // Trees along the back edge of the road.
  const n = 2 + Math.floor(rand(i, 1) * 4);
  for (let k = 0; k < n; k++) {
    const tx = x0 + rand(i, k + 2) * CHUNK;
    const s = 0.8 + rand(i, k + 9) * 0.7;
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(mats.trunkGeo, mats.trunk);
    trunk.position.y = 0.6 * s;
    trunk.scale.setScalar(s);
    const top = new THREE.Mesh(mats.leavesGeo, mats.leaves);
    top.position.y = 2.1 * s;
    top.scale.setScalar(s);
    tree.add(trunk, top);
    tree.position.set(tx, terrainHeight(tx) - 0.1, -ROAD_Z + 0.6 + rand(i, k + 5) * 0.4);
    group.add(tree);
  }

  return { group, geos: [geo, bgeo] };
}

function buildCar(mats) {
  const car = new THREE.Group();
  const box = (w, h, d, mat, x, y, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    car.add(m);
    return m;
  };
  // Body: tub, raised hood, bumpers.
  box(3.5, 0.5, 1.9, mats.body, 0, 0.05);
  box(1.3, 0.32, 1.8, mats.body, 1.05, 0.45);
  box(0.25, 0.32, 2.0, mats.dark, 1.85, -0.05);
  box(0.25, 0.32, 2.0, mats.dark, -1.85, -0.05);
  box(3.2, 0.12, 1.92, mats.bodyDark, 0, -0.22);
  // Headlights and tail lights.
  box(0.06, 0.16, 0.3, mats.light, 1.72, 0.46, 0.6);
  box(0.06, 0.16, 0.3, mats.light, 1.72, 0.46, -0.6);
  box(0.06, 0.14, 0.25, mats.tail, -1.76, 0.18, 0.7);
  box(0.06, 0.14, 0.25, mats.tail, -1.76, 0.18, -0.7);
  // Seat and driver.
  box(0.55, 0.5, 0.9, mats.dark, -0.75, 0.52);
  box(0.5, 0.6, 0.55, mats.shirt, -0.35, 0.62);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 10), mats.helmet);
  head.position.set(-0.3, 1.02, 0);
  car.add(head);
  box(0.1, 0.12, 0.34, mats.dark, -0.08, 1.02);
  // Roll cage.
  for (const z of [0.88, -0.88]) {
    box(0.09, 1.0, 0.09, mats.cage, -1.05, 0.78, z);
    const front = box(0.09, 0.95, 0.09, mats.cage, 0.35, 0.78, z);
    front.rotation.z = -0.25;
    box(1.55, 0.09, 0.09, mats.cage, -0.4, 1.27, z);
  }
  box(0.09, 0.09, 1.85, mats.cage, -1.05, 1.27);
  box(0.09, 0.09, 1.85, mats.cage, 0.25, 1.27);
  // Windshield frame.
  const glass = box(0.05, 0.5, 1.6, mats.glass, 0.5, 0.82);
  glass.rotation.z = -0.25;

  // Four wheels: one pair per axle, at both sides of the car.
  const wheels = [];
  for (let a = 0; a < 2; a++) {
    const pair = [];
    for (const z of [1.05, -1.05]) {
      const w = new THREE.Group();
      const tire = new THREE.Mesh(mats.tireGeo, mats.tire);
      tire.rotation.x = Math.PI / 2;
      const rim = new THREE.Mesh(mats.rimGeo, mats.rim);
      rim.rotation.x = Math.PI / 2;
      const spoke1 = new THREE.Mesh(mats.spokeGeo, mats.hub);
      const spoke2 = new THREE.Mesh(mats.spokeGeo, mats.hub);
      spoke2.rotation.z = Math.PI / 2;
      w.add(tire, rim, spoke1, spoke2);
      w.position.z = z;
      car.add(w);
      pair.push(w);
    }
    wheels.push(pair);
  }
  return { car, wheels };
}

function createMaterials() {
  const lam = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
  return {
    terrain: new THREE.MeshLambertMaterial({ vertexColors: true }),
    body: lam(COLORS.body), bodyDark: lam(COLORS.bodyDark), dark: lam(0x262626),
    cage: lam(COLORS.cage), light: lam(0xfff6b0, { emissive: 0x887722 }), tail: lam(0xff2222, { emissive: 0x550000 }),
    shirt: lam(0x2f6fdc), helmet: lam(0xffd23f), glass: lam(0x9fe0ff, { transparent: true, opacity: 0.45 }),
    tire: lam(0x1d1d1d), rim: lam(0xd8d8d8), hub: lam(0x777777),
    tireGeo: new THREE.CylinderGeometry(0.45, 0.45, 0.42, 22),
    rimGeo: new THREE.CylinderGeometry(0.26, 0.26, 0.44, 12),
    spokeGeo: new THREE.BoxGeometry(0.5, 0.09, 0.46),
    trunk: lam(0x7a4a24), leaves: lam(0x2f8a3a),
    trunkGeo: new THREE.CylinderGeometry(0.16, 0.22, 1.2, 6),
    leavesGeo: new THREE.ConeGeometry(1.1, 2.6, 7),
    coin: lam(0xffc61a, { emissive: 0x6a4a00 }),
    coinGeo: new THREE.CylinderGeometry(0.42, 0.42, 0.1, 18),
    can: lam(0xe02626), canCap: lam(0xffd23f),
    canGeo: new THREE.BoxGeometry(0.75, 0.95, 0.45), capGeo: new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8),
    dust: lam(0xc49a6c), dustGeo: new THREE.BoxGeometry(0.28, 0.28, 0.28),
    mountain: lam(0x7aa7c7), snow: lam(0xffffff), cloud: lam(0xffffff),
    flag: new THREE.MeshLambertMaterial({ color: 0xff3355, side: THREE.DoubleSide }),
  };
}

// ── UI bits ──────────────────────────────────────────────────────────────
function Pedal({ label, pressed, color, side }) {
  return (
    <View
      pointerEvents="none"
      style={[
        styles.pedal, side === 'left' ? { left: 18 } : { right: 18 },
        pressed && { transform: [{ scale: 0.92 }, { translateY: 4 }] },
      ]}
    >
      <View style={[styles.pedalFace, { borderColor: color }, pressed && { backgroundColor: '#1a1a1a' }]}>
        {[0, 1, 2, 3].map((i) => <View key={i} style={styles.pedalRidge} />)}
        <Text style={[styles.pedalLabel, { color }]}>{label}</Text>
      </View>
    </View>
  );
}

function Coin({ size = 18 }) {
  return (
    <View style={{
      width: size, height: size, borderRadius: size / 2, backgroundColor: '#FFC61A',
      borderWidth: 2, borderColor: '#C98A00', marginRight: 6,
    }} />
  );
}

function BigButton({ label, color = '#3BB54A', base = '#23802F', onPress, small }) {
  return (
    <Pressable onPress={onPress} hitSlop={4}>
      {({ pressed }) => (
        <View style={{ backgroundColor: base, borderRadius: 18, paddingBottom: pressed ? 2 : 6, marginTop: pressed ? 4 : 0 }}>
          <View style={[styles.bigBtn, small && styles.bigBtnSmall, { backgroundColor: color }]}>
            <Text style={[styles.bigBtnText, small && { fontSize: 18 }]}>{label}</Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

// ── Screen ───────────────────────────────────────────────────────────────
export default function HillClimbScreen({ onBack }) {
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState('garage'); // garage | playing | over
  const [hud, setHud] = useState({ dist: 0, coins: 0, fuel: 1, speed: 0, air: 0 });
  const [pedals, setPedals] = useState({ gas: false, brake: false });
  const [bank, setBank] = useState(0);
  const [best, setBest] = useState(0);
  const [upgrades, setUpgrades] = useState({});
  const [result, setResult] = useState(null);

  const phaseRef = useRef('garage');
  const inputRef = useRef({ gas: false, brake: false });
  const touchesRef = useRef({});
  const gameRef = useRef(null);
  const sceneRef = useRef(null);
  const rafRef = useRef(null);
  const upgradesRef = useRef({});
  const bestRef = useRef(0);
  const bankRef = useRef(0);

  useEffect(() => {
    Promise.all([
      loadNumber(STORAGE_KEYS.HILLCLIMB_BEST, 0),
      loadNumber(STORAGE_KEYS.HILLCLIMB_COINS, 0),
      loadJSON(STORAGE_KEYS.HILLCLIMB_UPGRADES, {}),
    ]).then(([b, c, u]) => {
      bestRef.current = b; setBest(b);
      bankRef.current = c; setBank(c);
      upgradesRef.current = u || {}; setUpgrades(u || {});
      if (sceneRef.current) resetWorld();
    });
  }, []);

  const setPhaseBoth = (p) => { phaseRef.current = p; setPhase(p); };

  // Fresh car and pickups; keeps the terrain meshes (the track never changes).
  const resetWorld = useCallback(() => {
    const S = sceneRef.current;
    gameRef.current = {
      car: createCar(upgradesRef.current),
      maxX: START_X, coins: 0, collected: new Set(), cansTaken: new Set(),
      stoppedFor: 0, endTimer: -1, reason: null, flips: 0, lastAngle: 0,
    };
    if (S) {
      S.chunks.forEach((c) => {
        c.coins.forEach((m) => { m.visible = true; });
        c.cans.forEach((m) => { m.visible = true; });
      });
      S.camPos = null;
      const bx = bestRef.current + START_X;
      S.flag.visible = bestRef.current > 20;
      S.flag.position.set(bx, terrainHeight(bx), -1.6);
    }
  }, []);

  const finishRun = useCallback((reason) => {
    const g = gameRef.current;
    if (!g) return;
    const dist = Math.max(0, Math.floor(g.maxX - START_X));
    const newBest = dist > bestRef.current;
    if (newBest) { bestRef.current = dist; setBest(dist); saveNumber(STORAGE_KEYS.HILLCLIMB_BEST, dist); }
    bankRef.current += g.coins; setBank(bankRef.current);
    saveNumber(STORAGE_KEYS.HILLCLIMB_COINS, bankRef.current);
    setResult({ reason, dist, coins: g.coins, newBest });
    noteLevelComplete();
    touchesRef.current = {};
    inputRef.current = { gas: false, brake: false };
    setPedals({ gas: false, brake: false });
    setPhaseBoth('over');
    if (newBest) playSuccess(); else playFail();
  }, []);

  const startRun = () => {
    runAfterLevelAd(() => {
      resetWorld();
      setHud({ dist: 0, coins: 0, fuel: 1, speed: 0, air: 0 });
      setPhaseBoth('playing');
    });
  };

  const buyUpgrade = (id) => {
    const lvl = upgradesRef.current[id] || 0;
    if (lvl >= MAX_UPGRADE) return;
    const cost = upgradeCost(lvl);
    if (bankRef.current < cost) { playLocked(); return; }
    playMatch();
    bankRef.current -= cost; setBank(bankRef.current);
    saveNumber(STORAGE_KEYS.HILLCLIMB_COINS, bankRef.current);
    const next = { ...upgradesRef.current, [id]: lvl + 1 };
    upgradesRef.current = next; setUpgrades(next);
    saveJSON(STORAGE_KEYS.HILLCLIMB_UPGRADES, next);
    resetWorld();
  };

  useBackHandler(() => {
    if (phaseRef.current === 'playing') finishRun('Run ended');
    else if (phaseRef.current === 'over') { playTap(); resetWorld(); setPhaseBoth('garage'); }
    else onBack();
  });

  // ── Pedal touches: right half = gas, left half = brake. Tracked per
  // finger so holding one pedal and tapping the other works.
  const updateTouches = (e, ended) => {
    const t = touchesRef.current;
    for (const touch of e.nativeEvent.changedTouches || []) {
      if (ended) delete t[touch.identifier];
      else t[touch.identifier] = touch.pageX > SW / 2 ? 'gas' : 'brake';
    }
    const vals = Object.values(t);
    const next = { gas: vals.includes('gas'), brake: vals.includes('brake') };
    const prev = inputRef.current;
    if (next.gas !== prev.gas || next.brake !== prev.brake) {
      if ((next.gas && !prev.gas) || (next.brake && !prev.brake)) hapticPlace();
      inputRef.current = next;
      setPedals(next);
    }
  };

  // ── three.js world ─────────────────────────────────────────────────────
  const onContextCreate = useCallback((gl) => {
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const renderer = new Renderer({ gl });
    renderer.setSize(W, H);
    renderer.setClearColor(COLORS.sky, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(COLORS.sky, 60, 300);
    const camera = new THREE.PerspectiveCamera(52, W / H, 0.1, 420);
    scene.add(camera);

    // Sky gradient on a big plane parented to the camera.
    {
      const geo = new THREE.PlaneGeometry(900, 500, 1, 1);
      const top = new THREE.Color(0x4aa8f0), bot = new THREE.Color(0xd8f2ff);
      geo.setAttribute('color', new THREE.Float32BufferAttribute([
        top.r, top.g, top.b, top.r, top.g, top.b, bot.r, bot.g, bot.b, bot.r, bot.g, bot.b,
      ], 3));
      const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false }));
      sky.position.z = -400;
      sky.renderOrder = -1;
      camera.add(sky);
    }

    scene.add(new THREE.HemisphereLight(0xffffff, 0x4a6a2a, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 0.75);
    sun.position.set(-15, 30, 25);
    scene.add(sun);

    const mats = createMaterials();

    // Distant mountains and clouds, recycled as the camera moves.
    const MOUNT_SPAN = 480;
    const mountains = [];
    for (let k = 0; k < 10; k++) {
      const h = 35 + rand(k, 3) * 30;
      const r = 30 + rand(k, 4) * 25;
      const m = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mats.mountain);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.3, h * 0.3, 6), mats.snow);
      cap.position.y = h * 0.36;
      m.add(cone, cap);
      m.userData = { h, ox: k * (MOUNT_SPAN / 10) + rand(k, 6) * 20 };
      m.position.set(m.userData.ox - 120, 0, -150 - rand(k, 7) * 40);
      scene.add(m);
      mountains.push(m);
    }
    const CLOUD_SPAN = 260;
    const clouds = [];
    for (let k = 0; k < 9; k++) {
      const c = new THREE.Group();
      for (let p = 0; p < 4; p++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(2 + rand(k, p) * 1.8, 8, 6), mats.cloud);
        s.position.set(p * 2.6 - 4, rand(k, p + 9) * 1.2, 0);
        s.scale.y = 0.65;
        c.add(s);
      }
      c.userData = { dy: 14 + rand(k, 1) * 14 };
      c.position.set(k * (CLOUD_SPAN / 9) - 80, 0, -60 - rand(k, 2) * 30);
      scene.add(c);
      clouds.push(c);
    }

    // Record flag at the best distance.
    const flag = new THREE.Group();
    {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 4.5, 6), mats.rim);
      pole.position.y = 2.25;
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1), mats.flag);
      cloth.position.set(0.8, 3.9, 0);
      flag.add(pole, cloth);
      flag.visible = false;
      scene.add(flag);
    }

    const { car: carMesh, wheels: wheelMeshes } = buildCar(mats);
    scene.add(carMesh);

    // Dust kicked up by spinning tires.
    const dust = [];
    for (let k = 0; k < 24; k++) {
      const d = new THREE.Mesh(mats.dustGeo, mats.dust);
      d.visible = false;
      d.userData = { life: 0, vx: 0, vy: 0 };
      scene.add(d);
      dust.push(d);
    }
    let dustNext = 0, dustTimer = 0;

    const fuelXs = fuelCanXs(20000);
    const chunks = new Map();

    const S = { chunks, flag, camPos: null };
    sceneRef.current = S;
    resetWorld();

    const ensureChunks = (cx) => {
      const lo = Math.floor((cx - 40) / CHUNK), hi = Math.floor((cx + 110) / CHUNK);
      for (const [i, c] of chunks) {
        if (i < lo - 1 || i > hi + 1) {
          scene.remove(c.group);
          c.geos.forEach((g) => g.dispose());
          chunks.delete(i);
        }
      }
      const g = gameRef.current;
      for (let i = lo; i <= hi; i++) {
        if (chunks.has(i)) continue;
        const built = buildTerrainChunk(i, mats);
        const coins = [];
        for (const c of coinsInRange(i * CHUNK, (i + 1) * CHUNK)) {
          const m = new THREE.Mesh(mats.coinGeo, mats.coin);
          m.rotation.x = Math.PI / 2;
          m.position.set(c.x, c.y, 0);
          m.userData = c;
          m.visible = !g.collected.has(c.id);
          built.group.add(m);
          coins.push(m);
        }
        const cans = [];
        for (const fx of fuelXs) {
          if (fx < i * CHUNK || fx >= (i + 1) * CHUNK) continue;
          const can = new THREE.Group();
          const body = new THREE.Mesh(mats.canGeo, mats.can);
          const cap = new THREE.Mesh(mats.capGeo, mats.canCap);
          cap.position.set(0.22, 0.56, 0);
          can.add(body, cap);
          can.position.set(fx, terrainHeight(fx) + 1.1, 0);
          can.userData = { x: fx };
          can.visible = !g.cansTaken.has(fx);
          built.group.add(can);
          cans.push(can);
        }
        scene.add(built.group);
        chunks.set(i, { ...built, coins, cans });
      }
    };

    let last = Date.now();
    let hudTimer = 0;
    let t = 0;

    const tick = () => {
      rafRef.current = requestAnimationFrame(tick);
      const now = Date.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      const g = gameRef.current;
      if (!g) return;
      const car = g.car;
      const playing = phaseRef.current === 'playing';

      // Physics. In the garage the car just sits on the start line.
      stepCar(car, playing && g.endTimer < 0 ? inputRef.current : { gas: false, brake: false }, dt);
      if (car.x < 1) { car.x = 1; if (car.vx < 0) car.vx = 0; }

      if (playing) {
        g.maxX = Math.max(g.maxX, car.x);

        // Coins and fuel cans near the car.
        for (const [, c] of chunks) {
          for (const m of c.coins) {
            if (!m.visible) continue;
            const u = m.userData;
            if (Math.abs(u.x - car.x) < 2 && Math.abs(u.y - car.y) < 1.6) {
              m.visible = false;
              g.collected.add(u.id);
              g.coins += u.value;
              playClick();
            }
          }
          for (const can of c.cans) {
            if (!can.visible) continue;
            const cx = can.userData.x;
            if (Math.abs(cx - car.x) < 2.1 && Math.abs(can.position.y - car.y) < 2) {
              can.visible = false;
              g.cansTaken.add(cx);
              car.fuel = car.spec.fuelMax;
              playMatch();
            }
          }
        }

        // Ending conditions (with a short beat so the crash is visible).
        if (g.endTimer < 0) {
          if (car.crashed) { g.endTimer = 1.3; g.reason = 'Driver Down!'; }
          else if (car.fuel <= 0) {
            g.stoppedFor = Math.hypot(car.vx, car.vy) < 0.4 ? g.stoppedFor + dt : 0;
            if (g.stoppedFor > 1.5) { g.endTimer = 0.2; g.reason = 'Out of Fuel'; }
          }
        } else {
          g.endTimer -= dt;
          if (g.endTimer <= 0) { g.endTimer = 99; finishRun(g.reason); }
        }

        hudTimer += dt;
        if (hudTimer > 0.1) {
          hudTimer = 0;
          setHud({
            dist: Math.max(0, Math.floor(g.maxX - START_X)),
            coins: g.coins,
            fuel: car.fuel / car.spec.fuelMax,
            speed: Math.round(Math.abs(car.vx) * 3.6),
            air: car.grounded ? 0 : car.airTime,
          });
        }
      }

      // Dust behind the rear wheels when they spin on the ground.
      dustTimer -= dt;
      const rear = car.wheels[0];
      if (playing && rear.contact && inputRef.current.gas && car.fuel > 0 && dustTimer <= 0) {
        dustTimer = 0.05;
        const c = Math.cos(car.a), s = Math.sin(car.a);
        const lx = rear.ax, ly = car.spec.axleY - rear.len - car.spec.wheelR;
        const d = dust[dustNext];
        dustNext = (dustNext + 1) % dust.length;
        d.visible = true;
        d.position.set(car.x + lx * c - ly * s, car.y + lx * s + ly * c + 0.1, (Math.random() - 0.5) * 2.4);
        d.userData = { life: 0.7, vx: -1.5 - Math.random() * 2, vy: 1 + Math.random() * 1.5 };
      }
      for (const d of dust) {
        if (!d.visible) continue;
        const u = d.userData;
        u.life -= dt;
        if (u.life <= 0) { d.visible = false; continue; }
        d.position.x += u.vx * dt;
        d.position.y += u.vy * dt;
        d.scale.setScalar(0.4 + u.life * 1.6);
      }

      // Car mesh follows the physics body.
      carMesh.position.set(car.x, car.y, 0);
      carMesh.rotation.z = car.a;
      car.wheels.forEach((wh, i) => {
        const y = car.spec.axleY - wh.len;
        for (const m of wheelMeshes[i]) {
          m.position.x = wh.ax;
          m.position.y = y;
          m.rotation.z = -wh.spin;
        }
      });

      // Spin coins.
      for (const [, c] of chunks) for (const m of c.coins) m.rotation.z = t * 3;

      // Camera: behind and above, leading the car in its direction of travel.
      const lead = Math.max(-2, Math.min(4, car.vx * 0.18));
      const zoom = 21 + Math.min(8, Math.abs(car.vx) * 0.25);
      const tx = car.x + 2.5 + lead, ty = car.y + 1.5;
      const want = new THREE.Vector3(tx - 5, ty + 4.5, zoom);
      if (!S.camPos) S.camPos = want.clone();
      S.camPos.lerp(want, Math.min(1, dt * 4));
      camera.position.copy(S.camPos);
      camera.lookAt(S.camPos.x + 5, S.camPos.y - 4.5 + 0.5, 0);

      // Background recycling.
      const cx = camera.position.x;
      for (const m of mountains) {
        while (m.position.x < cx - 220) m.position.x += MOUNT_SPAN;
        while (m.position.x > cx + 260) m.position.x -= MOUNT_SPAN;
        m.position.y = camera.position.y * 0.85 - 18 + m.userData.h / 2 - 10;
      }
      for (const c of clouds) {
        c.position.x -= dt * 0.8;
        while (c.position.x < cx - 130) c.position.x += CLOUD_SPAN;
        while (c.position.x > cx + 130) c.position.x -= CLOUD_SPAN;
        c.position.y = camera.position.y + c.userData.dy - 6;
      }

      ensureChunks(car.x);
      renderer.render(scene, camera);
      gl.endFrameEXP();
    };
    tick();

    S.dispose = () => {
      for (const [, c] of chunks) c.geos.forEach((geo) => geo.dispose());
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      Object.values(mats).forEach((m) => m && m.dispose && m.dispose());
      renderer.dispose?.();
    };
  }, [finishRun, resetWorld]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    sceneRef.current?.dispose?.();
  }, []);

  const fuelColor = hud.fuel < 0.25 ? '#FF3B30' : hud.fuel < 0.5 ? '#FFB800' : '#3BD16F';

  return (
    <View style={styles.root}>
      <StatusBar backgroundColor="transparent" barStyle="dark-content" translucent />
      <GLView style={StyleSheet.absoluteFill} onContextCreate={onContextCreate} />

      {phase === 'playing' && (
        <>
          {/* Whole screen is the pedal surface; HUD sits on top of it. */}
          <View
            style={StyleSheet.absoluteFill}
            onTouchStart={(e) => updateTouches(e, false)}
            onTouchMove={(e) => updateTouches(e, false)}
            onTouchEnd={(e) => updateTouches(e, true)}
            onTouchCancel={(e) => updateTouches(e, true)}
          />
          <Pedal label="BRAKE" side="left" color="#FF5A4E" pressed={pedals.brake} />
          <Pedal label="GAS" side="right" color="#3BD16F" pressed={pedals.gas} />

          <View style={[styles.hudTop, { top: insets.top + 8 }]} pointerEvents="box-none">
            <BackButton size={40} onPress={() => { playTap(); finishRun('Run ended'); }} />
            <View style={styles.hudCenter} pointerEvents="none">
              <Text style={styles.hudDist}>{hud.dist} m</Text>
              {best > 0 && <Text style={styles.hudBest}>BEST {best} m</Text>}
            </View>
            <View style={styles.hudCoins} pointerEvents="none">
              <Coin />
              <Text style={styles.hudCoinText}>{hud.coins}</Text>
            </View>
          </View>

          <View style={[styles.fuelWrap, { top: insets.top + 62 }]} pointerEvents="none">
            <Text style={styles.fuelIcon}>⛽</Text>
            <View style={styles.fuelBar}>
              <View style={[styles.fuelFill, { width: `${Math.max(0, hud.fuel) * 100}%`, backgroundColor: fuelColor }]} />
            </View>
            <Text style={styles.speed}>{hud.speed} km/h</Text>
          </View>
          {hud.fuel < 0.2 && (
            <Text pointerEvents="none" style={[styles.lowFuel, { top: insets.top + 92 }]}>LOW FUEL!</Text>
          )}
          {hud.air > 1.2 && (
            <Text pointerEvents="none" style={[styles.airTime, { top: insets.top + 120 }]}>AIR TIME {hud.air.toFixed(1)}s</Text>
          )}
        </>
      )}

      {phase === 'garage' && (
        <View style={[styles.overlay, { paddingTop: insets.top + 8 }]}>
          <View style={styles.garageTop}>
            <BackButton size={42} onPress={() => { playTap(); onBack(); }} />
            <View style={styles.bankPill}>
              <Coin size={20} />
              <Text style={styles.bankText}>{bank}</Text>
            </View>
          </View>
          <View style={{ flex: 1 }} />
          <View style={styles.sheet}>
            <Text style={styles.title}>HILL CLIMB 4x4</Text>
            <Text style={styles.subtitle}>{best > 0 ? `Best distance: ${best} m` : 'Drive as far as you can!'}</Text>
            <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ paddingVertical: 6 }}>
              {UPGRADES.map((u) => {
                const lvl = upgrades[u.id] || 0;
                const maxed = lvl >= MAX_UPGRADE;
                const cost = upgradeCost(lvl);
                const afford = bank >= cost;
                return (
                  <View key={u.id} style={styles.upRow}>
                    <Text style={styles.upIcon}>{u.icon}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.upName}>{u.name}</Text>
                      <View style={styles.pips}>
                        {Array.from({ length: MAX_UPGRADE }, (_, k) => (
                          <View key={k} style={[styles.pip, k < lvl && styles.pipOn]} />
                        ))}
                      </View>
                    </View>
                    <Pressable
                      onPress={() => buyUpgrade(u.id)}
                      disabled={maxed}
                      style={[styles.buyBtn, (!afford || maxed) && styles.buyBtnOff]}
                    >
                      {maxed ? <Text style={styles.buyText}>MAX</Text> : (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Coin size={14} />
                          <Text style={styles.buyText}>{cost}</Text>
                        </View>
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
            <Text style={styles.hint}>Hold right = GAS · Hold left = BRAKE / REVERSE{'\n'}In the air: gas tilts back, brake tilts forward</Text>
            <BigButton label="START" onPress={() => { playTap(); startRun(); }} />
          </View>
        </View>
      )}

      {phase === 'over' && result && (
        <View style={[styles.overlay, styles.center]}>
          <View style={styles.card}>
            <Text style={styles.overTitle}>{result.reason}</Text>
            {result.newBest && <Text style={styles.newBest}>★ NEW BEST ★</Text>}
            <Text style={styles.overDist}>{result.dist} m</Text>
            <View style={[styles.row, { marginBottom: 18, justifyContent: 'center' }]}>
              <Coin size={22} />
              <Text style={styles.overCoins}>+{result.coins}</Text>
            </View>
            <BigButton label="RETRY" onPress={() => { playTap(); startRun(); }} />
            <View style={{ height: 12 }} />
            <BigButton
              label="GARAGE" small color="#F2A127" base="#B8741A"
              onPress={() => { playTap(); resetWorld(); setPhaseBoth('garage'); }}
            />
          </View>
        </View>
      )}
    </View>
  );
}

const outline = { textShadowColor: 'rgba(0,0,0,0.55)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 3 };

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#8fd3ff' },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },

  pedal: { position: 'absolute', bottom: 26, width: 104, height: 138 },
  pedalFace: {
    flex: 1, borderRadius: 18, borderWidth: 4, backgroundColor: '#2f2f2f',
    paddingVertical: 16, paddingHorizontal: 14, justifyContent: 'space-between',
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 6, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  pedalRidge: { height: 6, borderRadius: 3, backgroundColor: '#4a4a4a' },
  pedalLabel: { ...LEVEL_FONT, fontSize: 20, textAlign: 'center' },

  hudTop: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hudCenter: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  hudDist: { ...LEVEL_FONT, fontSize: 34, color: '#fff', ...outline },
  hudBest: { ...LEVEL_FONT, fontSize: 13, color: '#fff', ...outline },
  hudCoins: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5 },
  hudCoinText: { ...LEVEL_FONT, fontSize: 18, color: '#fff' },

  fuelWrap: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center' },
  fuelIcon: { fontSize: 20, marginRight: 6 },
  fuelBar: { flex: 1, height: 16, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 2, borderColor: '#fff', overflow: 'hidden' },
  fuelFill: { height: '100%', borderRadius: 6 },
  speed: { ...LEVEL_FONT, fontSize: 16, color: '#fff', marginLeft: 10, minWidth: 74, textAlign: 'right', ...outline },
  lowFuel: { position: 'absolute', alignSelf: 'center', ...LEVEL_FONT, fontSize: 22, color: '#FF3B30', ...outline },
  airTime: { position: 'absolute', alignSelf: 'center', ...LEVEL_FONT, fontSize: 22, color: '#FFD23F', ...outline },

  overlay: { ...StyleSheet.absoluteFillObject },
  garageTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  bankPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 6 },
  bankText: { ...LEVEL_FONT, fontSize: 20, color: '#fff' },
  sheet: {
    backgroundColor: 'rgba(255,250,240,0.96)', borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 18, paddingBottom: 22, borderTopWidth: 4, borderColor: '#F2662B',
  },
  title: { ...LEVEL_FONT, fontSize: 34, color: '#E8402A', textAlign: 'center' },
  subtitle: { fontSize: 14, fontWeight: '700', color: '#7a5a3a', textAlign: 'center', marginBottom: 6 },
  upRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 14, padding: 10, marginBottom: 8, borderWidth: 2, borderColor: '#f0dcc0' },
  upIcon: { fontSize: 26, marginRight: 10 },
  upName: { fontSize: 16, fontWeight: '900', color: '#4a3020' },
  pips: { flexDirection: 'row', marginTop: 4 },
  pip: { width: 22, height: 8, borderRadius: 4, backgroundColor: '#e6d6c0', marginRight: 4 },
  pipOn: { backgroundColor: '#F2662B' },
  buyBtn: { backgroundColor: '#3BB54A', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, minWidth: 82, alignItems: 'center' },
  buyBtnOff: { backgroundColor: '#b9b2a6' },
  buyText: { ...LEVEL_FONT, fontSize: 16, color: '#fff' },
  hint: { fontSize: 12, fontWeight: '700', color: '#8a7058', textAlign: 'center', marginVertical: 10 },

  bigBtn: { borderRadius: 18, paddingVertical: 14, alignItems: 'center' },
  bigBtnSmall: { paddingVertical: 10 },
  bigBtnText: { ...LEVEL_FONT, fontSize: 26, color: '#fff', ...outline },

  card: {
    width: '82%', backgroundColor: 'rgba(255,250,240,0.97)', borderRadius: 26, padding: 22,
    alignItems: 'stretch', borderWidth: 4, borderColor: '#F2662B',
  },
  overTitle: { ...LEVEL_FONT, fontSize: 30, color: '#E8402A', textAlign: 'center' },
  newBest: { ...LEVEL_FONT, fontSize: 18, color: '#F2A127', textAlign: 'center', marginTop: 4 },
  overDist: { ...LEVEL_FONT, fontSize: 52, color: '#4a3020', textAlign: 'center', marginVertical: 6 },
  overCoins: { ...LEVEL_FONT, fontSize: 26, color: '#4a3020' },
});
