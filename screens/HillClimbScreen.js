import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Image, StyleSheet, StatusBar, Share, useWindowDimensions } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect } from 'react-native-svg';
import { GLView } from 'expo-gl';
import { Renderer, TextureLoader } from 'expo-three';
import * as THREE from 'three';
import { Text } from '../components/AppText';
import BackButton from '../components/BackButton';
import HillClimbResult from '../components/HillClimbResult';
import HillClimbGarage, { PAINTS, DEFAULT_PROFILE } from '../components/HillClimbGarage';
import { LEVEL_FONT } from '../utils/fonts';
import { playTap, playClick, playMatch, playFail, playLocked, playSuccess, isSfxEnabled, setSfxEnabled } from '../utils/audioManager';
import { hapticPlace } from '../utils/haptics';
import { STORAGE_KEYS, loadJSON, saveJSON, loadNumber, saveNumber } from '../utils/storage';
import { noteLevelComplete, runAfterLevelAd } from '../utils/interstitialAd';
import { useBackHandler } from '../utils/useBackHandler';
import {
  createCar, stepCar, terrainHeight, bridgeDepth, coinsInRange, fuelCanXs,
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


const CHUNK = 50;          // terrain mesh chunk length (m)
const STEP = 0.5;          // terrain sample spacing (m) = one bridge plank
const ROAD_Z = 1.7;        // half-width of the drivable strip (snow or deck)
const BACK_Z = -4.5;       // back edge of the snow ledge the posts stand on
const FRONT_Z = 7;         // front edge of the snow field below the boardwalk
const DECK_T = 0.34;       // bridge deck thickness
const FOG = 0xc5dcf3;       // the panorama's valley haze
const COLORS = {
  body: 0xd8231f, bodyDark: 0x8f1612,
};
const C = (hex) => new THREE.Color(hex);
const PAL = {
  snowA: C(0xe4ecf5), snowB: C(0xd8e2ee), snowLip: C(0xc2d0e0),
  rockA: C(0x8e9aa8), rockB: C(0x6d7987), rockDeep: C(0x4b5563),
  iceA: C(0xbfe5f4), iceB: C(0xa9d8ec),
  slope: [C(0xeaf1f8), C(0xdde6f0), C(0xd0dbe8)], slopeRock: C(0x7c8794),
  wood: [C(0xa86f3b), C(0x96622f), C(0xb98048)], seam: C(0x4a2e17),
  beam: C(0x6a4322), post: C(0x5a381c),
};

const rand = (a, b) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

// ── World shape (visual) ─────────────────────────────────────────────────
// The car drives on terrainHeight(); an endless boardwalk sits just above
// it on posts. The snow below is 1.3–2.2 m down, and in a gorge much deeper.
const deckHeight = (x) => terrainHeight(x) + 0.02;
const clearance = (x) => 1.3 + 0.9 * (0.5 + 0.5 * Math.sin(x * 0.045 + 1.7));
const groundVis = (x) => terrainHeight(x) - clearance(x) - bridgeDepth(x);
// ── Mesh builders ────────────────────────────────────────────────────────
function pushQuad(pos, col, a, b, c, d, color) {
  // a,b,c,d: [x,y,z] counter-clockwise as seen from the visible side.
  pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < 6; i++) col.push(color.r, color.g, color.b);
}

// Axis-aligned box without its bottom face.
function pushBox(pos, col, x0, x1, y0, y1, z0, z1, color) {
  const q = (a, b, c, d) => pushQuad(pos, col, a, b, c, d, color);
  q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); // front
  q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]); // back
  q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]); // top
  q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); // right
  q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]); // left
}

function buildTerrainChunk(i, mats) {
  const x0 = i * CHUNK;
  const pos = [], col = [];
  const quad = (a, b, c, d, color) => pushQuad(pos, col, a, b, c, d, color);

  for (let x = x0; x < x0 + CHUNK - 1e-6; x += STEP) {
    const xa = x, xb = x + STEP;
    const ga = groundVis(xa), gb = groundVis(xb);

    // Track top: snow in 4 m stripes (so speed reads), or gorge ice.
    const frozen = bridgeDepth(xa) > 2.5 && bridgeDepth(xb) > 2.5;
    const top = frozen
      ? (rand(Math.floor(xa / 1.5), 3) > 0.5 ? PAL.iceA : PAL.iceB)
      : Math.floor(xa / 4) % 2 === 0 ? PAL.snowA : PAL.snowB;
    quad([xa, ga, ROAD_Z], [xb, gb, ROAD_Z], [xb, gb, -ROAD_Z], [xa, ga, -ROAD_Z], top);

    // Snow field sloping gently down in front of the boardwalk, then a
    // rock cliff face toward the camera.
    const fa = ga - 1.2, fb = gb - 1.2;
    quad([xa, fa, FRONT_Z], [xb, fb, FRONT_Z], [xb, gb, ROAD_Z], [xa, ga, ROAD_Z], Math.floor(xa / 4) % 2 === 0 ? PAL.slope[1] : PAL.slope[2]);
    quad([xa, fa - 0.35, FRONT_Z], [xb, fb - 0.35, FRONT_Z], [xb, fb, FRONT_Z], [xa, fa, FRONT_Z], PAL.snowLip);
    quad([xa, fa - 4, FRONT_Z], [xb, fb - 4, FRONT_Z], [xb, fb - 0.35, FRONT_Z], [xa, fa - 0.35, FRONT_Z], PAL.rockA);
    quad([xa, fa - 14, FRONT_Z], [xb, fb - 14, FRONT_Z], [xb, fb - 4, FRONT_Z], [xa, fa - 4, FRONT_Z], PAL.rockB);
    quad([xa, fa - 60, FRONT_Z], [xb, fb - 60, FRONT_Z], [xb, fb - 14, FRONT_Z], [xa, fa - 14, FRONT_Z], PAL.rockDeep);

    // A short snow ledge behind the boardwalk; past it is the panorama.
    quad([xa, ga, -ROAD_Z], [xb, gb, -ROAD_Z], [xb, gb - 0.5, BACK_Z], [xa, ga - 0.5, BACK_Z], PAL.slope[1]);

    // Boardwalk deck: one plank per step, a dark seam between planks,
    // a thick edge beam and low curbs on both sides.
    {
      const ha = deckHeight(xa), hb = deckHeight(xb);
      const sx = xb - 0.07;
      const hs = ha + (hb - ha) * ((sx - xa) / STEP);
      const plank = PAL.wood[Math.floor(rand(Math.floor(xa / STEP), 11) * 3)];
      quad([xa, ha, ROAD_Z], [sx, hs, ROAD_Z], [sx, hs, -ROAD_Z], [xa, ha, -ROAD_Z], plank);
      quad([sx, hs, ROAD_Z], [xb, hb, ROAD_Z], [xb, hb, -ROAD_Z], [sx, hs, -ROAD_Z], PAL.seam);
      quad([xa, ha - DECK_T, ROAD_Z], [xb, hb - DECK_T, ROAD_Z], [xb, hb, ROAD_Z], [xa, ha, ROAD_Z], PAL.beam);
      quad([xa, ha - DECK_T, -ROAD_Z], [xb, hb - DECK_T, -ROAD_Z], [xb, hb - DECK_T, ROAD_Z], [xa, ha - DECK_T, ROAD_Z], PAL.post);
      for (const zf of [ROAD_Z, -ROAD_Z + 0.16]) {
        const zb = zf - 0.16;
        quad([xa, ha + 0.16, zf], [xb, hb + 0.16, zf], [xb, hb + 0.16, zb], [xa, ha + 0.16, zb], PAL.beam);
        quad([xa, ha, zf], [xb, hb, zf], [xb, hb + 0.16, zf], [xa, ha + 0.16, zf], PAL.post);
      }
    }
  }

  // Posts every 3 m down to the snow, with diagonal braces where tall.
  for (let px = Math.ceil(x0 / 3) * 3; px < x0 + CHUNK; px += 3) {
    const top = deckHeight(px) - DECK_T, bot = groundVis(px) - 0.4;
    pushBox(pos, col, px - 0.13, px + 0.13, bot, top, ROAD_Z - 0.32, ROAD_Z - 0.08, PAL.post);
    pushBox(pos, col, px - 0.13, px + 0.13, bot, top, -ROAD_Z + 0.08, -ROAD_Z + 0.32, PAL.post);
    if (bridgeDepth(px) > 1.5 && bridgeDepth(px + 3) > 1.5) {
      const y0 = top - 0.2;
      const y1 = Math.max(groundVis(px + 3) + 0.3, deckHeight(px + 3) - DECK_T - 2.4);
      const z = ROAD_Z - 0.06;
      quad([px, y0 - 0.22, z], [px + 3, y1 - 0.22, z], [px + 3, y1, z], [px, y0, z], PAL.beam);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, mats.terrain));
  return { group, geos: [geo] };
}

// The red off-road jeep from the start screen, in 3D: glossy red body
// with flared fenders, open top with two black seats, black roll cage with
// a light bar and two round roof lamps, black bull-bar bumper, blue-white
// round headlights and big black lugged tyres. Front is +x.
function buildCar(mats) {
  const car = new THREE.Group();
  // Body parts sit in their own group, lifted above the axles like a
  // lifted off-roader, so more of the big tyres shows.
  const body = new THREE.Group();
  body.position.y = 0.14;
  car.add(body);
  const box = (w, h, d, mat, x, y, z = 0, rz = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.z = rz;
    body.add(m);
    return m;
  };
  // Tube between two points (roll cage, bull bar), lying in one z plane.
  const tube = (x1, y1, x2, y2, z, r = 0.06, mat = mats.cage) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
    m.position.set((x1 + x2) / 2, (y1 + y2) / 2, z);
    m.rotation.z = Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2;
    body.add(m);
    return m;
  };
  const crossBar = (x, y, half, r = 0.06) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, half * 2, 8), mats.cage);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, 0);
    body.add(m);
  };

  // Body tub and black rocker skirt.
  box(3.5, 0.56, 1.9, mats.body, -0.05, 0.12);
  box(3.3, 0.14, 1.96, mats.cage, 0, -0.2);
  // Hood, slightly raised, with a black scoop and a vent strip.
  box(1.25, 0.3, 1.84, mats.body, 1.1, 0.5, 0, -0.04);
  box(0.6, 0.06, 0.7, mats.cage, 1.05, 0.68);
  // Flared fenders over both axles, with black trim at the edges.
  for (const x of [-1.3, 1.3]) {
    box(1.2, 0.2, 2.42, mats.body, x, 0.44);
    box(1.3, 0.07, 2.46, mats.bodyDark, x, 0.33);
  }
  // Front: black grille with bars, round headlights, bumper and bull bar.
  box(0.08, 0.42, 1.5, mats.cage, 1.76, 0.28);
  for (const y of [0.18, 0.28, 0.38]) box(0.04, 0.035, 1.3, mats.grilleBar, 1.81, y);
  for (const z of [0.58, -0.58]) {
    const ring = new THREE.Mesh(mats.lampGeo, mats.cage);
    ring.rotation.z = Math.PI / 2;
    ring.position.set(1.79, 0.3, z);
    body.add(ring);
    const lens = new THREE.Mesh(mats.lensGeo, mats.light);
    lens.rotation.z = Math.PI / 2;
    lens.position.set(1.82, 0.3, z);
    body.add(lens);
    box(0.05, 0.08, 0.2, mats.amber, 1.95, -0.04, z * 1.45);   // turn signals
  }
  box(0.32, 0.26, 2.12, mats.cage, 1.9, -0.1);
  for (const z of [0.55, -0.55]) tube(2.0, -0.02, 2.02, 0.28, z, 0.05);
  {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 8), mats.cage);
    m.rotation.x = Math.PI / 2; m.position.set(2.02, 0.3, 0); body.add(m);
  }
  box(0.04, 0.12, 0.5, mats.plate, 2.07, -0.1);
  // Rear: tail lights and black bumper.
  box(0.22, 0.22, 2.04, mats.cage, -1.88, -0.1);
  for (const z of [0.72, -0.72]) box(0.05, 0.18, 0.22, mats.tail, -1.82, 0.28, z);

  // Open cabin: dark floor, two black bucket seats, steering wheel.
  box(1.9, 0.05, 1.7, mats.seat, -0.35, 0.4);
  for (const z of [0.42, -0.42]) {
    box(0.55, 0.14, 0.6, mats.seat, -0.35, 0.5, z);
    box(0.16, 0.66, 0.6, mats.seat, -0.68, 0.82, z, 0.12);
    box(0.14, 0.18, 0.4, mats.seat, -0.74, 1.22, z, 0.12);      // headrest
  }
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 6, 14), mats.cage);
  wheel.position.set(0.25, 0.78, 0.42);
  wheel.rotation.y = Math.PI / 2;
  wheel.rotation.x = 0.5;
  body.add(wheel);
  // Side door tubes.
  for (const z of [0.98, -0.98]) {
    tube(-0.3, 0.5, -0.3, 0.72, z, 0.05);
    tube(-0.3, 0.72, 0.4, 0.72, z, 0.05);
    tube(0.4, 0.72, 0.5, 0.45, z, 0.05);
    box(0.08, 0.14, 0.2, mats.cage, 0.55, 0.92, z * 1.08);     // mirrors
    tube(0.55, 0.85, 0.5, 0.5, z * 1.04, 0.025);
  }

  // Roll cage: rear hoop, windscreen posts, side rails and cross bars.
  for (const z of [0.86, -0.86]) {
    tube(-1.05, 0.4, -1.05, 1.45, z);
    tube(0.55, 0.62, 0.3, 1.32, z);
    tube(-1.05, 1.45, 0.3, 1.32, z);
    tube(-1.05, 0.95, -1.75, 0.42, z, 0.05);                   // rear braces
  }
  crossBar(-1.05, 1.45, 0.86);
  crossBar(0.3, 1.32, 0.86);
  crossBar(-1.05, 0.95, 0.86);
  // Light bar and two round roof lamps.
  box(0.16, 0.16, 1.3, mats.cage, -1.0, 1.58);
  box(0.02, 0.08, 0.9, mats.plate, -0.91, 1.58);
  for (const z of [0.38, -0.38]) {
    const can = new THREE.Mesh(mats.roofLampGeo, mats.cage);
    can.rotation.z = Math.PI / 2;
    can.position.set(-0.95, 1.86, z);
    body.add(can);
    const face = new THREE.Mesh(mats.roofLensGeo, mats.light);
    face.rotation.z = Math.PI / 2;
    face.position.set(-0.86, 1.86, z);
    body.add(face);
    box(0.08, 0.12, 0.06, mats.cage, -0.98, 1.7, z);
  }

  // Four wheels: chunky black tyres with lugs and black rims.
  const wheels = [];
  for (let a = 0; a < 2; a++) {
    const pair = [];
    for (const z of [1.05, -1.05]) {
      const w = new THREE.Group();
      const tire = new THREE.Mesh(mats.tireGeo, mats.tire);
      tire.rotation.x = Math.PI / 2;
      const rim = new THREE.Mesh(mats.rimGeo, mats.rim);
      rim.rotation.x = Math.PI / 2;
      const hub = new THREE.Mesh(mats.hubGeo, mats.hub);
      hub.rotation.x = Math.PI / 2;
      w.add(tire, rim, hub);
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2;
        const lug = new THREE.Mesh(mats.lugGeo, mats.tire);
        lug.position.set(Math.cos(ang) * 0.47, Math.sin(ang) * 0.47, (k % 2 ? 0.07 : -0.07));
        lug.rotation.z = ang;
        w.add(lug);
      }
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        const bolt = new THREE.Mesh(mats.boltGeo, mats.hub);
        bolt.rotation.x = Math.PI / 2;
        bolt.position.set(Math.cos(ang) * 0.15, Math.sin(ang) * 0.15, z > 0 ? 0.24 : -0.24);
        w.add(bolt);
      }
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
    body: new THREE.MeshPhongMaterial({ color: COLORS.body, shininess: 70, specular: 0x555555 }),
    bodyDark: lam(COLORS.bodyDark), dark: lam(0x262626),
    cage: new THREE.MeshPhongMaterial({ color: 0x1b1b1d, shininess: 40, specular: 0x333333 }),
    seat: new THREE.MeshPhongMaterial({ color: 0x151515, shininess: 25, specular: 0x222222 }),
    grilleBar: lam(0x3a3a3e), plate: lam(0xe8e8e8), amber: lam(0xff9a1f, { emissive: 0x6a3000 }),
    lensGeo: new THREE.CylinderGeometry(0.13, 0.13, 0.04, 16),
    roofLampGeo: new THREE.CylinderGeometry(0.2, 0.2, 0.16, 16),
    roofLensGeo: new THREE.CylinderGeometry(0.16, 0.16, 0.03, 16),
    hubGeo: new THREE.CylinderGeometry(0.1, 0.1, 0.5, 10),
    lugGeo: new THREE.BoxGeometry(0.1, 0.08, 0.2),
    boltGeo: new THREE.CylinderGeometry(0.03, 0.03, 0.04, 6),
    lampGeo: new THREE.CylinderGeometry(0.17, 0.17, 0.06, 16),
    light: lam(0xd8ecff, { emissive: 0x3a6cff }), tail: lam(0xff2222, { emissive: 0x550000 }),
    tire: lam(0x1a1a1a), rim: lam(0x2c2c2f), hub: lam(0x55585e),
    tireGeo: new THREE.CylinderGeometry(0.46, 0.46, 0.46, 24),
    rimGeo: new THREE.CylinderGeometry(0.27, 0.27, 0.48, 14),
    // Coins: a disc with assets/coin_face.jpg on both faces and a gold rim.
    // Solid (no transparency), so it draws the same on every GPU.
    coinTex: new TextureLoader().load(require('../assets/coin_face.jpg')),
    coinFaceGeo: new THREE.CircleGeometry(0.48, 28),
    coinRimGeo: new THREE.CylinderGeometry(0.48, 0.48, 0.1, 28, 1, true),
    coinRim: lam(0xd98a1c, { emissive: 0x5a3500 }),
    can: lam(0xe02626), canCap: lam(0xffd23f),
    canGeo: new THREE.BoxGeometry(0.75, 0.95, 0.45), capGeo: new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8),
    dust: lam(0xf2f7fc), dustGeo: new THREE.BoxGeometry(0.28, 0.28, 0.28),
    flag: new THREE.MeshLambertMaterial({ color: 0xff3355, side: THREE.DoubleSide }),
  };
}

// ── UI bits ──────────────────────────────────────────────────────────────
// Wooden progress bar (fuel): a brown plank with flared ends, a dark
// inner groove and a glossy orange-yellow fill. The fill
// turns red when the tank is nearly empty.
const CAP_PATH = 'M16 4 L9 4 Q5 0 1 1.5 Q5 8 4 15 Q5 22 1 28.5 Q5 30 9 26 L16 26 Z';
function WoodCap({ right }) {
  return (
    <Svg width={16} height={30} viewBox="0 0 16 30" style={[styles.woodCap, right ? { right: 0, transform: [{ scaleX: -1 }] } : { left: 0 }]}>
      <Path d={CAP_PATH} fill="#7a4420" stroke="#3a1e0c" strokeWidth={2} strokeLinejoin="round" />
      <Path d="M14 7 L9 7 Q7 5 5 5" stroke="#b07040" strokeWidth={1.4} fill="none" />
    </Svg>
  );
}
function WoodBar({ frac, low }) {
  const f = Math.max(0, Math.min(1, frac));
  return (
    <View style={styles.woodBar}>
      <LinearGradient colors={['#a0602e', '#7a4420', '#5c3014']} style={styles.woodBody} />
      <WoodCap /><WoodCap right />
      <View style={styles.woodTrack}>
        <LinearGradient
          colors={low ? ['#ff8a7a', '#ff3b30', '#b71c12'] : ['#ffe680', '#ffb81f', '#e07800']}
          style={[styles.woodFill, { width: `${f * 100}%` }]}
        >
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Rect x={2} y={1} width="98%" height={3} rx={1.5} fill="#fff" opacity={0.35} />
          </Svg>
        </LinearGradient>
      </View>
    </View>
  );
}

// Steel foot pedal: brushed-metal plate with rubber grip grooves, the
// label stamped into the bottom, and the pedal arm below. Pressing it
// tilts the plate back and pushes it down, like a real pedal.
function Pedal({ label, pressed, side }) {
  const left = side === 'left';
  return (
    <View
      pointerEvents="none"
      style={[styles.pedal, left ? { left: 20 } : { right: 20 }]}
    >
      <View style={[styles.pedalTilt, pressed && styles.pedalTiltOn]}>
        <View style={styles.pedalShadow} />
        <LinearGradient
          colors={pressed ? ['#a9adb2', '#7d8288', '#9a9fa5'] : ['#f1f3f5', '#b9bec4', '#dfe2e6']}
          locations={[0, 0.55, 1]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={styles.pedalPlate}
        >
          <View style={styles.pedalBevel} />
          <View style={styles.pedalGrip}>
            {[0, 1, 2].map((row) => (
              <View key={row} style={styles.pedalGripRow}>
                {[0, 1].map((k) => (
                  <View key={k} style={styles.pedalSlot}>
                    <View style={styles.pedalSlotShine} />
                  </View>
                ))}
              </View>
            ))}
          </View>
          <Text style={styles.pedalLabel}>{label}</Text>
          {[[6, 6], [6, null], [null, 6], [null, null]].map(([l, t], k) => (
            <View
              key={k}
              style={[styles.pedalScrew, l != null ? { left: l } : { right: 6 }, t != null ? { top: t } : { bottom: 6 }]}
            />
          ))}
        </LinearGradient>
      </View>
      <LinearGradient colors={['#6b7077', '#c4c8cd', '#6b7077']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.pedalArm} />
    </View>
  );
}

const fmtTime = (sec) => {
  const cs = Math.floor(sec * 100);
  const m = Math.floor(cs / 6000), s = Math.floor(cs / 100) % 60, c = cs % 100;
  return `${m}:${s < 10 ? '0' : ''}${s}.${c < 10 ? '0' : ''}${c}`;
};

const COIN_IMG = require('../assets/coin.png');

function Coin({ size = 18 }) {
  return <Image source={COIN_IMG} style={{ width: size + 4, height: size + 4, marginRight: 6 }} />;
}

// ── Screen ───────────────────────────────────────────────────────────────
export default function HillClimbScreen({ onBack, onPlayingChange }) {
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState('garage'); // garage | playing | over
  // The garage (start screen) and the result card are upright like the
  // rest of the app; only the run itself is sideways. START / play again
  // turn the phone sideways, the end of a run turns it upright again.
  const { width: winW, height: winH } = useWindowDimensions();
  const landscape = winW > winH;
  const wantLandscape = phase === 'playing';
  const winWRef = useRef(winW);
  winWRef.current = winW;
  useEffect(() => {
    ScreenOrientation.lockAsync(wantLandscape
      ? ScreenOrientation.OrientationLock.LANDSCAPE
      : ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, [wantLandscape]);
  useEffect(() => () => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);
  // No banner ad on the driving screen (gas / brake); it comes back on the
  // start and result screens.
  useEffect(() => { onPlayingChange?.(wantLandscape); }, [wantLandscape]);
  useEffect(() => () => onPlayingChange?.(false), []);
  const [hud, setHud] = useState({ dist: 0, coins: 0, fuel: 1, speed: 0, air: 0, time: 0 });
  const [pedals, setPedals] = useState({ gas: false, brake: false });
  const [bank, setBank] = useState(0);
  const [best, setBest] = useState(0);
  const [upgrades, setUpgrades] = useState({});
  const [result, setResult] = useState(null);
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [sfxOn, setSfxOn] = useState(isSfxEnabled());
  const profileRef = useRef(DEFAULT_PROFILE);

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
      loadJSON(STORAGE_KEYS.HILLCLIMB_PROFILE, null),
    ]).then(([b, c, u, pr]) => {
      const prof = { ...DEFAULT_PROFILE, ...(pr || {}), daily: { ...DEFAULT_PROFILE.daily, ...(pr?.daily || {}) }, stats: { ...DEFAULT_PROFILE.stats, ...(pr?.stats || {}) } };
      if (prof.paint === 'blue' && prof.owned.length === 1 && prof.owned[0] === 'blue') { prof.paint = 'red'; prof.owned = ['red']; }
      profileRef.current = prof; setProfile(prof);
      sceneRef.current?.setPaint?.(prof.paint);
      bestRef.current = b; setBest(b);
      bankRef.current = c; setBank(c);
      upgradesRef.current = u || {}; setUpgrades(u || {});
      if (sceneRef.current) resetWorld();
    });
  }, []);

  const setPhaseBoth = (p) => { phaseRef.current = p; setPhase(p); };

  const saveProfile = (next) => {
    profileRef.current = next; setProfile(next);
    saveJSON(STORAGE_KEYS.HILLCLIMB_PROFILE, next);
  };
  const addCoins = (n) => {
    bankRef.current += n; setBank(bankRef.current);
    saveNumber(STORAGE_KEYS.HILLCLIMB_COINS, bankRef.current);
  };
  const buyPaint = (id) => {
    const paint = PAINTS.find((x) => x.id === id);
    if (!paint || bankRef.current < paint.cost) { playLocked(); return; }
    addCoins(-paint.cost);
    const pr = profileRef.current;
    saveProfile({ ...pr, owned: [...pr.owned, id], paint: id });
    sceneRef.current?.setPaint?.(id);
    playMatch();
  };
  const selectPaint = (id) => {
    playTap();
    saveProfile({ ...profileRef.current, paint: id });
    sceneRef.current?.setPaint?.(id);
  };
  const toggleSfx = () => { const on = !isSfxEnabled(); setSfxEnabled(on); setSfxOn(on); playTap(); };

  // Fresh car and pickups; keeps the terrain meshes (the track never changes).
  const resetWorld = useCallback(() => {
    const S = sceneRef.current;
    gameRef.current = {
      car: createCar(upgradesRef.current),
      maxX: START_X, coins: 0, collected: new Set(), cansTaken: new Set(),
      stoppedFor: 0, endTimer: -1, reason: null, flips: 0, lastAngle: 0, time: 0,
    };
    if (S) {
      S.chunks.forEach((c) => {
        c.coins.forEach((m) => { m.visible = true; });
        c.cans.forEach((m) => { m.visible = true; });
      });
      S.camPos = null;
      const bx = bestRef.current + START_X;
      S.flag.visible = bestRef.current > 20;
      S.flag.position.set(bx, deckHeight(bx), -1.25);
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
    {
      const pr = profileRef.current;
      const next = {
        ...pr,
        xp: pr.xp + Math.floor(dist / 20) + (dist > 0 ? 1 : 0),
        stats: { runs: pr.stats.runs + 1, totalDist: pr.stats.totalDist + dist, totalCoins: pr.stats.totalCoins + g.coins },
      };
      profileRef.current = next; setProfile(next);
      saveJSON(STORAGE_KEYS.HILLCLIMB_PROFILE, next);
    }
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
      setHud({ dist: 0, coins: 0, fuel: 1, speed: 0, air: 0, time: 0 });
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
      else t[touch.identifier] = touch.pageX > winWRef.current / 2 ? 'gas' : 'brake';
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
    // A new view is made each time the screen turns: stop the old one first.
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    sceneRef.current?.dispose?.();
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const wide = W > H;
    const CAM_D = wide ? 12 : 19;                    // closer in landscape
    const renderer = new Renderer({ gl });
    renderer.setSize(W, H);
    renderer.setClearColor(FOG, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(FOG, 45, 230);       // mountain mist
    const camera = new THREE.PerspectiveCamera(52, W / H, 0.1, 420);
    scene.add(camera);

    // Background: assets/hill_backdrop_strip.jpg fills the view behind the
    // boardwalk, fixed to the camera. The strip is the two panoramas joined
    // end to end (canyon, then open snowfield), blended at both joins so it
    // loops seamlessly. It scrolls as the car drives (about a third of the
    // boardwalk's speed on screen, so it reads as far away), so it never ends.
    const BACK_D = 390;
    const viewH = 2 * BACK_D * Math.tan(THREE.MathUtils.degToRad(26));
    const viewW = viewH * (W / H);
    const tileH = viewH * 1.04;
    const tileW = tileH * (2759 / 720);              // the strip's own aspect
    const planeW = viewW * 1.04;
    const backdropTex = new TextureLoader().load(require('../assets/hill_backdrop_strip.jpg'));
    backdropTex.wrapS = THREE.RepeatWrapping;
    backdropTex.repeat.set(planeW / tileW, 1);
    const backdropMat = new THREE.MeshBasicMaterial({ map: backdropTex, fog: false, depthWrite: false });
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(planeW, tileH), backdropMat);
    backdrop.position.z = -BACK_D;
    backdrop.renderOrder = -1;
    camera.add(backdrop);
    // Screen-heights the boardwalk moves per metre (camera ~13 m away),
    // turned into picture widths for the background.
    const SCROLL = 0.35 / (2 * CAM_D * Math.tan(THREE.MathUtils.degToRad(26))) / (tileW / viewH);

    scene.add(new THREE.HemisphereLight(0xeef6ff, 0x8090a4, 0.6));
    const sun = new THREE.DirectionalLight(0xfff4e2, 0.6);
    sun.position.set(-20, 35, 30);
    scene.add(sun);

    const mats = createMaterials();
    mats.coin = new THREE.MeshBasicMaterial({ map: mats.coinTex });

    // Falling snow: points that drift down around the camera and wrap.
    const SNOW_N = 150;               // light flurries; the day is clear
    const snowArr = new Float32Array(SNOW_N * 3);
    for (let k = 0; k < SNOW_N; k++) {
      snowArr[k * 3] = (Math.random() - 0.5) * 90;
      snowArr[k * 3 + 1] = Math.random() * 44 - 17;
      snowArr[k * 3 + 2] = -22 + Math.random() * 36;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowArr, 3));
    const snowMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.2, transparent: true, opacity: 0.75, depthWrite: false });
    const snowfall = new THREE.Points(snowGeo, snowMat);
    snowfall.frustumCulled = false;
    scene.add(snowfall);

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
    // Truck paint from the shop: body colour plus a darker trim.
    const setPaint = (id) => {
      const p = PAINTS.find((x) => x.id === id) || PAINTS[0];
      mats.body.color.setHex(p.color);
      mats.bodyDark.color.setHex(p.color).multiplyScalar(0.7);
    };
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

    const S = { chunks, flag, camPos: null, setPaint };
    setPaint(profileRef.current.paint);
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
          const m = new THREE.Group();
          const front = new THREE.Mesh(mats.coinFaceGeo, mats.coin);
          front.position.z = 0.05;
          const back = new THREE.Mesh(mats.coinFaceGeo, mats.coin);
          back.position.z = -0.05;
          back.rotation.y = Math.PI;
          const rim = new THREE.Mesh(mats.coinRimGeo, mats.coinRim);
          rim.rotation.x = Math.PI / 2;
          m.add(front, back, rim);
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
        if (g.endTimer < 0) g.time += dt;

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
            time: g.time,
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
      for (const [, c] of chunks) for (const m of c.coins) m.rotation.y = t * 3;

      // Camera: behind and above, leading the car in its direction of travel.
      const lead = Math.max(-2, Math.min(4, car.vx * 0.18));
      // A 3/4 view from behind; closer in landscape so the truck reads
      // large on the wide screen, further back upright (garage).
      if (!wide && phaseRef.current === 'garage') {
        // Start screen: a close 3D showcase of the truck, framed in the open
        // space between the logo and the upgrade panel (above centre), with
        // the camera slowly swinging around it.
        const sway = Math.sin(t * 0.35);
        camera.position.set(car.x - 1.2 + sway * 3, car.y + 2.2, 10.5 - Math.abs(sway) * 1.5);
        camera.lookAt(car.x + 0.6, car.y - 1.6, 0);
        S.camPos = null;
      } else {
        const zoom = CAM_D + Math.min(wide ? 5 : 8, Math.abs(car.vx) * 0.18);
        const back = wide ? 5.5 : 8, up = wide ? 3 : 4.2;
        const tx = car.x + 2.5 + lead, ty = car.y + (wide ? 0.8 : 1.2);
        const want = new THREE.Vector3(tx - back, ty + up, zoom);
        if (!S.camPos) S.camPos = want.clone();
        S.camPos.lerp(want, Math.min(1, dt * 4));
        camera.position.copy(S.camPos);
        camera.lookAt(S.camPos.x + back, S.camPos.y - up + 0.6, 0);
      }

      // Snowfall drifts down and wraps around the camera.
      const camX = camera.position.x, camY = camera.position.y;
      for (let k = 0; k < SNOW_N; k++) {
        const o = k * 3;
        snowArr[o + 1] -= (1.6 + (k % 7) * 0.25) * dt;
        snowArr[o] += (Math.sin(t * 0.8 + k) * 0.6 - 0.4) * dt;
        if (snowArr[o + 1] < camY - 22) snowArr[o + 1] += 44;
        else if (snowArr[o + 1] > camY + 22) snowArr[o + 1] -= 44;
        if (snowArr[o] < camX - 45) snowArr[o] += 90;
        else if (snowArr[o] > camX + 45) snowArr[o] -= 90;
      }
      snowGeo.attributes.position.needsUpdate = true;

      // The panorama moves along with the boardwalk.
      backdropTex.offset.x = (camX * SCROLL) % 1;   // kept small for precision

      ensureChunks(car.x);
      renderer.render(scene, camera);
      gl.endFrameEXP();
    };
    tick();

    S.dispose = () => {
      for (const [, c] of chunks) c.geos.forEach((geo) => geo.dispose());
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      Object.values(mats).forEach((m) => m && m.dispose && m.dispose());
      snowMat.dispose();
      backdropMat.dispose();
      backdropTex.dispose();
      renderer.dispose?.();
    };
  }, [finishRun, resetWorld]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    sceneRef.current?.dispose?.();
  }, []);

  // Until the phone has turned sideways, show only the background colour:
  // the 3D view sizes itself once, when it is created.
  // While the phone is still turning, show only the background colour.
  if (landscape !== wantLandscape) return <View style={styles.root}><StatusBar hidden={wantLandscape} /></View>;


  return (
    <View style={styles.root}>
      <StatusBar hidden={landscape} backgroundColor="transparent" barStyle="dark-content" translucent />
      <GLView key={landscape ? 'wide' : 'tall'} style={StyleSheet.absoluteFill} onContextCreate={onContextCreate} />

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
          <Pedal label="BRAKE" side="left" pressed={pedals.brake} />
          <Pedal label="GAS" side="right" pressed={pedals.gas} />

          <View style={[styles.hudTop, { top: insets.top + 8, left: 12 + insets.left, right: 12 + insets.right }]} pointerEvents="box-none">
            <BackButton size={40} onPress={() => { playTap(); finishRun('Run ended'); }} />
            <View style={styles.hudCenter} pointerEvents="none">
              <View style={styles.glassBar}>
                <Text style={styles.hudTime}>⏱ {fmtTime(hud.time)}</Text>
                <View style={styles.hudDivider} />
                <Text style={styles.hudDist}>{hud.dist} m</Text>
              </View>
              {best > 0 && <Text style={styles.hudBest}>BEST {best} m</Text>}
            </View>
            <View style={styles.hudCoins} pointerEvents="none">
              <Coin />
              <Text style={styles.hudCoinText}>{hud.coins}</Text>
            </View>
          </View>

          <View style={[styles.fuelWrap, { top: insets.top + 62, left: 16 + insets.left, right: 16 + insets.right }]} pointerEvents="none">
            <Text style={styles.fuelIcon}>⛽</Text>
            <WoodBar frac={hud.fuel} low={hud.fuel < 0.25} />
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
        <HillClimbGarage
          insets={insets}
          bank={bank} best={best} upgrades={upgrades}
          upgradeList={UPGRADES} maxUpgrade={MAX_UPGRADE} upgradeCost={upgradeCost}
          profile={profile} sfxOn={sfxOn} onToggleSfx={toggleSfx}
          onBuyUpgrade={buyUpgrade}
          onStart={() => { playTap(); startRun(); }}
          onExit={onBack}
          onBuyPaint={buyPaint}
          onSelectPaint={selectPaint}
        />
      )}

      {phase === 'over' && result && (
        <HillClimbResult
          title={result.reason.toUpperCase()}
          subtitle={result.newBest ? 'NEW BEST!' : `BEST ${best} m`}
          stars={result.newBest ? 3 : result.dist >= best * 0.6 ? 2 : result.dist >= best * 0.25 ? 1 : 0}
          dist={result.dist}
          coins={result.coins}
          onRetry={() => { playTap(); startRun(); }}
          onGarage={() => { playTap(); resetWorld(); setPhaseBoth('garage'); }}
          onShare={() => {
            playTap();
            Share.share({
              message: `I drove ${result.dist} m in Hill Climb 4x4! Can you beat it? https://play.google.com/store/apps/details?id=com.mansirupareliyasteam.BlockBlast`,
            }).catch(() => {});
          }}
          onClose={() => { playTap(); onBack(); }}
        />
      )}
    </View>
  );
}

const outline = { textShadowColor: 'rgba(0,0,0,0.55)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 3 };

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#c5dcf3' },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },

  pedal: { position: 'absolute', bottom: 12, width: 84, alignItems: 'center' },
  pedalTilt: { width: 84, height: 100, zIndex: 2 },
  pedalTiltOn: { transform: [{ perspective: 500 }, { rotateX: '22deg' }, { translateY: 8 }, { scale: 0.96 }] },
  pedalShadow: { position: 'absolute', left: 3, right: -2, top: 5, bottom: -5, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.35)' },
  pedalPlate: {
    flex: 1, borderRadius: 13, borderWidth: 3, borderColor: '#4a4f55',
    paddingTop: 11, paddingBottom: 7, alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden',
  },
  pedalBevel: { position: 'absolute', left: 3, right: 3, top: 3, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.85)' },
  pedalGrip: { gap: 5 },
  pedalGripRow: { flexDirection: 'row', gap: 8 },
  pedalSlot: {
    width: 23, height: 14, borderRadius: 7, backgroundColor: '#2f3338',
    borderTopWidth: 3, borderTopColor: '#16181b', borderBottomWidth: 1, borderBottomColor: '#eef0f2',
  },
  pedalSlotShine: { position: 'absolute', left: 6, right: 6, bottom: 2, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.18)' },
  pedalLabel: {
    ...LEVEL_FONT, fontSize: 13, color: '#3a3f45', letterSpacing: 1,
    textShadowColor: 'rgba(255,255,255,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 0,
  },
  pedalScrew: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#7d838a', borderWidth: 1, borderColor: '#3f4448' },
  pedalArm: { width: 18, height: 20, marginTop: -4, borderBottomLeftRadius: 4, borderBottomRightRadius: 4, borderWidth: 2, borderColor: '#3f4448', borderTopWidth: 0 },

  hudTop: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hudCenter: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  glassBar: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(15,30,50,0.45)',
    borderRadius: 18, paddingHorizontal: 16, paddingVertical: 6, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)',
  },
  hudTime: { ...LEVEL_FONT, fontSize: 18, color: '#fff' },
  hudDivider: { width: 2, height: 20, backgroundColor: 'rgba(255,255,255,0.5)', marginHorizontal: 12 },
  hudDist: { ...LEVEL_FONT, fontSize: 22, color: '#fff' },
  hudBest: { ...LEVEL_FONT, fontSize: 13, color: '#fff', marginTop: 3, ...outline },
  hudCoins: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(15,30,50,0.45)', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)' },
  hudCoinText: { ...LEVEL_FONT, fontSize: 18, color: '#fff' },

  fuelWrap: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center' },
  fuelIcon: { fontSize: 20, marginRight: 6 },
  woodBar: { flex: 1, height: 30 },
  woodBody: { position: 'absolute', left: 12, right: 12, top: 4, bottom: 4, borderTopWidth: 2, borderBottomWidth: 2, borderColor: '#3a1e0c' },
  woodCap: { position: 'absolute', top: 0, width: 16, height: 30 },
  woodTrack: {
    position: 'absolute', left: 10, right: 10, top: 9, bottom: 9, borderRadius: 6,
    backgroundColor: '#4a230b', borderWidth: 1.5, borderColor: '#2a1306', overflow: 'hidden',
  },
  woodFill: { height: '100%', borderRadius: 5, overflow: 'hidden' },
  speed: { ...LEVEL_FONT, fontSize: 16, color: '#fff', marginLeft: 10, minWidth: 74, textAlign: 'right', ...outline },
  lowFuel: { position: 'absolute', alignSelf: 'center', ...LEVEL_FONT, fontSize: 22, color: '#FF3B30', ...outline },
  airTime: { position: 'absolute', alignSelf: 'center', ...LEVEL_FONT, fontSize: 22, color: '#FFD23F', ...outline },

  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },


});
