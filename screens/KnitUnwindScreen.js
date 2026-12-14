import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { G as SvgG } from 'react-native-svg';
import { Text } from '../components/AppText';
import {
  Piece, Spool, EmptySpoolSlot, KnitHead, PartFlash, BufferRod, spoolRingX, PipeDefs, RoundButton, Thread, threadPath,
  PictureBase, PictureDone, PictureKnitting, PictureStitches, PictureFrame, FrameTab, BROWN,
} from '../components/KnitUnwindArt';
import { CompletePopup, LosePopup, SettingsPopup, LevelSelect } from '../components/KnitUnwindPopups';
import {
  WORLD_W, WORLD_H, LAYOUT, PICTURE_N, LEVELS, bufferSlotX, validateLevel, coveringPiece,
} from '../utils/knitUnwind';
import {
  createGame, step, tapPeg, pickPeg, hitButton, isGone, animFor, easeOutBack,
  UNWIND_MS, EXTEND, KNIT_MS, SPOOL_POP_MS, WOBBLE_MS, COILS_PER_THREAD,
} from '../utils/knitUnwindEngine';
import {
  playTap, playFail, playLocked, isSfxEnabled, setSfxEnabled, subscribeSfx,
  playThreadPull, playThreadWind, playThreadRod, playThreadKnit, playThreadWin,
} from '../utils/audioManager';
import { isVibrationEnabled, setVibrationEnabled, subscribeVibration } from '../utils/haptics';
import { STORAGE_KEYS, loadNumber, saveNumber, loadJSON, saveJSON } from '../utils/storage';
import { notifyLevelReached } from '../utils/notifications';
import { maybeAskForRating } from '../utils/rating';
import { noteLevelComplete, runAfterLevelAd } from '../utils/interstitialAd';
import { LEVEL_FONT } from '../utils/fonts';
import { useBackHandler } from '../utils/useBackHandler';

// ── Knit Unwind ──────────────────────────────────────────────────────────
// Tap a free peg to unwind its thread onto the matching spool (or the
// holding rod if none matches). A full spool knits its part of the picture
// and is replaced by the next spool in the queue. Pieces hang from their
// last peg and fall away when none are left. Fill the whole picture to win;
// overflow the holding rod and the level is lost.
//
// Geometry and levels: utils/knitUnwind.js. Rules and physics:
// utils/knitUnwindEngine.js. Drawing: components/KnitUnwindArt.js. This file
// is the screen: menu / game views, popups, progress, the frame loop and
// touch input.

const pad2 = (n) => String(n).padStart(2, '0');

let globalUnlocked = 1; // survives leaving and re-entering during a session

if (__DEV__) {
  LEVELS.forEach((lv) => {
    const errs = validateLevel(lv);
    if (errs.length) console.warn(`Knit Unwind level ${lv.id} is invalid:`, errs);
  });
}

function useSetting(get, subscribe) {
  const [v, setV] = useState(get());
  useEffect(() => subscribe(setV), [subscribe]);
  return v;
}

// ── Screen ───────────────────────────────────────────────────────────────
export default function KnitUnwindScreen({ onBack }) {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState('menu');      // menu | game
  const [popup, setPopup] = useState(null);      // null | settings | complete | lose
  const [levelNum, setLevelNum] = useState(1);
  const [maxUnlocked, setMaxUnlocked] = useState(globalUnlocked);
  const [done, setDone] = useState([]);
  const [box, setBox] = useState(null);
  const [, setFrame] = useState(0);
  const gRef = useRef(null);
  const sound = useSetting(isSfxEnabled, subscribeSfx);
  const vibration = useSetting(isVibrationEnabled, subscribeVibration);

  useEffect(() => {
    // The level after every finished one is open, even if the saved
    // "unlocked" number is lower: a save made when the game had fewer levels
    // (finishing the last level then had nothing further to unlock) would
    // otherwise keep the newly added levels locked.
    Promise.all([
      loadNumber(STORAGE_KEYS.KNITUNWIND_MAX_UNLOCKED, 1),
      loadJSON(STORAGE_KEYS.KNITUNWIND_DONE, []),
    ]).then(([savedMax, savedDone]) => {
      const doneIds = Array.isArray(savedDone) ? savedDone : [];
      setDone(doneIds);
      let unlocked = savedMax;
      LEVELS.forEach((lv, i) => { if (doneIds.includes(lv.id)) unlocked = Math.max(unlocked, i + 2); });
      unlocked = Math.min(unlocked, LEVELS.length);
      if (unlocked > globalUnlocked) {
        globalUnlocked = unlocked;
        setMaxUnlocked(unlocked);
        if (unlocked > savedMax) saveNumber(STORAGE_KEYS.KNITUNWIND_MAX_UNLOCKED, unlocked);
      }
    });
  }, []);

  // Sound / end-of-level hooks the rules call into. Read through a ref so the
  // game object never holds a stale closure.
  const fxRef = useRef({});
  fxRef.current = {
    tap: () => playThreadPull(),
    wind: (n) => playThreadWind(n),
    rod: (nearlyFull) => playThreadRod(nearlyFull),
    knit: () => playThreadKnit(),
    fail: () => playFail(),
    lose: () => setPopup('lose'),
    win: () => {
      const G = gRef.current;
      if (!G) return;
      const num = G.levelIdx + 1;
      const id = LEVELS[G.levelIdx].id;
      playThreadWin();
      setDone((prev) => {
        if (prev.includes(id)) return prev;
        const next = [...prev, id];
        saveJSON(STORAGE_KEYS.KNITUNWIND_DONE, next);
        return next;
      });
      const nextUnlock = Math.min(LEVELS.length, num + 1);
      if (nextUnlock > globalUnlocked) {
        globalUnlocked = nextUnlock;
        setMaxUnlocked(nextUnlock);
        saveNumber(STORAGE_KEYS.KNITUNWIND_MAX_UNLOCKED, nextUnlock);
        notifyLevelReached('knitunwind', nextUnlock);
      }
      maybeAskForRating('knitunwind', Math.max(globalUnlocked - 1, num));
      noteLevelComplete();
      setPopup('complete');
    },
  };
  const fx = useRef({
    tap: () => fxRef.current.tap(), knit: () => fxRef.current.knit(), fail: () => fxRef.current.fail(),
    wind: (n) => fxRef.current.wind(n), rod: (nearlyFull) => fxRef.current.rod(nearlyFull),
    lose: () => fxRef.current.lose(), win: () => fxRef.current.win(),
  }).current;

  const begin = useCallback((num) => {
    const G = createGame(num - 1);
    G.fx = fx;
    gRef.current = G;
    setLevelNum(num);
    setPopup(null);
    setView('game');
    setFrame((f) => f + 1);
  }, [fx]);

  const startLevel = useCallback((num) => runAfterLevelAd(() => begin(num)), [begin]);
  const restart = useCallback(() => begin(gRef.current ? gRef.current.levelIdx + 1 : levelNum), [begin, levelNum]);
  const toMenu = useCallback(() => { gRef.current = null; setPopup(null); setView('menu'); }, []);

  useBackHandler(() => {
    if (popup === 'settings') setPopup(null);
    else if (view === 'game') toMenu();
    else onBack();
  });

  // Frame loop: advance the game clock and redraw only while something moves.
  useEffect(() => {
    let raf;
    let last = 0;
    const tick = (ts) => {
      const G = gRef.current;
      const dt = last ? Math.min(50, ts - last) : 16;
      last = ts;
      if (G && step(G, dt)) setFrame((f) => (f + 1) % 1e6);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // World -> screen scale (fit 360 x 800 inside the safe area).
  const scale = box ? Math.min(box.w / WORLD_W, box.h / WORLD_H) : 1;
  const ox = box ? (box.w - WORLD_W * scale) / 2 : 0;
  const oy = box ? (box.h - WORLD_H * scale) / 2 : 0;
  const toWorld = (e) => [e.nativeEvent.locationX / scale, e.nativeEvent.locationY / scale];

  const onGrant = (e) => {
    const G = gRef.current;
    if (!G || popup) return;
    const [wx, wy] = toWorld(e);
    const btn = hitButton(wx, wy);
    if (btn) { G.pressed = btn; animFor(G, 50); return; }
    if (G.status !== 'PLAYING') return;
    const hit = pickPeg(G, wx, wy);
    if (!hit) return;
    if (hit.covered) {
      const cover = coveringPiece(G.lv.pieces, G.poses, hit.piece, hit.peg, isGone);
      if (cover) { cover.shakeT0 = G.now; animFor(G, 360); }
      playLocked();
      return;
    }
    tapPeg(G, hit.piece, hit.peg, fx);
  };

  const onRelease = (e) => {
    const G = gRef.current;
    if (!G || !G.pressed) return;
    const [wx, wy] = toWorld(e);
    const btn = G.pressed;
    G.pressed = null;
    animFor(G, 50);
    if (hitButton(wx, wy) !== btn) return;
    playTap();
    if (btn === 'settings') setPopup('settings');
    else restart();
  };

  const G = gRef.current;

  return (
    <View style={s.root}>
      <StatusBar barStyle="dark-content" />
      <LinearGradient colors={['#FBEFD9', '#F6E3BE']} style={StyleSheet.absoluteFill} />
      {view === 'game' && G && (
        <View
          style={[s.area, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        >
          <View style={s.fill} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
            {box && (
              <View style={{ position: 'absolute', left: ox, top: oy, width: WORLD_W * scale, height: WORLD_H * scale }}>
                <GameArt G={G} scale={scale} levelNum={levelNum} />
                <View
                  style={StyleSheet.absoluteFill}
                  onStartShouldSetResponder={() => true}
                  onResponderGrant={onGrant}
                  onResponderRelease={onRelease}
                  onResponderTerminate={() => { if (gRef.current) gRef.current.pressed = null; }}
                />
              </View>
            )}
          </View>
        </View>
      )}

      {view === 'menu' && (
        <LevelSelect
          levels={LEVELS}
          maxUnlocked={maxUnlocked}
          done={done}
          top={insets.top}
          onBack={() => { playTap(); onBack(); }}
          onPick={(num, locked) => { if (locked) playLocked(); else { playTap(); startLevel(num); } }}
        />
      )}

      {popup === 'settings' && (
        <SettingsPopup
          sound={sound}
          vibration={vibration}
          onSound={(on) => { setSfxEnabled(on); if (on) playTap(); }}
          onVibration={(on) => setVibrationEnabled(on)}
          onLevels={() => { playTap(); toMenu(); }}
          onHome={() => { playTap(); onBack(); }}
          onClose={() => { playTap(); setPopup(null); }}
        />
      )}
      {popup === 'complete' && G && (
        <CompletePopup
          grid={G.lv.grid}
          levelNum={levelNum}
          hasNext={levelNum < LEVELS.length}
          onList={() => { playTap(); toMenu(); }}
          onNext={() => { playTap(); startLevel(levelNum + 1); }}
        />
      )}
      {popup === 'lose' && (
        <LosePopup
          onRetry={() => { playTap(); restart(); }}
          onList={() => { playTap(); toMenu(); }}
        />
      )}
    </View>
  );
}

// ── Rendering ────────────────────────────────────────────────────────────
function GameArt({ G, scale, levelNum }) {
  const t = G.now;
  const { frame, spoolXs, spoolY, spoolH, buffer } = LAYOUT;
  const cap = G.lv.spoolCapacity;
  const slotsN = cap * COILS_PER_THREAD;
  const pieces = [...G.lv.pieces].filter((p) => p.mode !== 'removed').sort((a, b) => a.layer - b.layer);

  // Threads: peg/rod -> spool or rod, growing out then reeled in. While a
  // thread is reeled in it winds onto the pipe ring by ring, so each spool's
  // coil count includes the part-wound share of its incoming threads.
  const reel = (th) => {
    const p = Math.min(1, (t - th.t0) / th.dur);
    return { p, s1: Math.min(1, p / EXTEND), s0: p < EXTEND ? 0 : (p - EXTEND) / (1 - EXTEND) };
  };
  const coilsOf = G.slots.map((sp, i) => {
    if (!sp) return 0;
    if (sp.state === 'knitting') {
      // unwinding into the picture: thread left = stitches still to make
      const k = G.knits.find((kn) => kn.slot === i);
      if (!k) return 0;
      const made = k.items.filter((it) => it.fill <= t).length;
      return slotsN * (1 - made / Math.max(1, k.items.length));
    }
    let c = sp.n * COILS_PER_THREAD;
    G.threads.forEach((th) => { if (th.to.kind === 'spool' && th.to.slot === i) c += reel(th).s0 * COILS_PER_THREAD; });
    return Math.min(slotsN, c);
  });
  // The thread's end circles the pipe: it rides over the top and under.
  const wrapY = (phase) => Math.sin(t * 0.04 + phase) * 10;
  let bufOrder = 0;
  const threads = G.threads.map((th) => {
    const [ax, ay] = th.from();
    let bx, by;
    if (th.to.kind === 'spool') {
      bx = spoolXs[th.to.slot] + spoolRingX(Math.min(slotsN - 1, Math.floor(coilsOf[th.to.slot])), slotsN);
      by = spoolY + wrapY(th.id);
    } else {
      bx = bufferSlotX(Math.min(G.lv.bufferCapacity - 1, G.buffer.length + bufOrder++), G.lv.bufferCapacity);
      by = buffer.y + buffer.h / 2 + wrapY(th.id);
    }
    const { s0, s1 } = reel(th);
    if (s1 - s0 < 0.01) return null;
    return <Thread key={th.id} d={threadPath(ax, ay, bx, by, s0, s1)} color={th.color} />;
  });

  // Knitting: a thread runs from the spool to the stitch being made.
  const cell = frame.size / PICTURE_N;
  const knitThreads = [];
  const knitHeads = [];
  G.knits.forEach((k) => {
    // the stitch being made now (or the first one, while the thread reaches up)
    let target = k.items[0];
    k.items.forEach((it) => { if (it.fill <= t && it.fill >= target.fill) target = it; });
    if (!target) return;
    // the thread leaves the spool from the top of its remaining winding
    const coils = coilsOf[k.slot];
    const ax = spoolXs[k.slot] + spoolRingX(Math.max(0, Math.min(slotsN - 1, Math.ceil(coils) - 1)), slotsN);
    const ay = spoolY - 9;
    const bx = frame.x + (target.cx + 0.5) * cell, by = frame.y + (target.cy + 0.5) * cell;
    // it shoots up from the pipe first, then follows the stitches
    const reach = Math.min(1, (t - k.t0) / 140);
    knitThreads.push(<Thread key={`k${k.id}`} d={threadPath(ax, ay, bx, by, 0, reach, 0.06)} color={k.color} />);
    if (reach >= 1) knitHeads.push(<KnitHead key={`h${k.id}`} x={bx} y={by} color={k.color} t={t} />);
  });

  const shakeRod = G.bufShakeT0 && t - G.bufShakeT0 < 500
    ? Math.sin(((t - G.bufShakeT0) / 500) * Math.PI * 8) * 6 * (1 - (t - G.bufShakeT0) / 500) : 0;
  const rodUsed = G.buffer.length + G.bufferInFlight;

  return (
    <>
      <Svg width={WORLD_W * scale} height={WORLD_H * scale} viewBox={`0 0 ${WORLD_W} ${WORLD_H}`}>
        <PipeDefs />
        <FrameTab cx={WORLD_W / 2} y={frame.y - 36} w={92} h={22} />
        <PictureFrame x={frame.x} y={frame.y} size={frame.size} />
        <PictureBase x={frame.x} y={frame.y} size={frame.size} />
        <PictureDone x={frame.x} y={frame.y} size={frame.size} cells={G.doneCells} />
        {G.knits.map((k) => <PictureKnitting key={k.id} x={frame.x} y={frame.y} size={frame.size} items={k.items} t={t} />)}
        {G.flashes.map((f) => <PartFlash key={`fl${f.t0}`} x={frame.x} y={frame.y} size={frame.size} cells={f.cells} k={(t - f.t0) / 500} />)}
        <PictureStitches x={frame.x} y={frame.y} size={frame.size} />

        {G.slots.map((sp, i) => {
          if (!sp) return <EmptySpoolSlot key={`e${i}`} x={spoolXs[i]} y={spoolY} />;
          let sc = 1;
          const coils = coilsOf[i];
          const ka = (t - sp.appearT0) / SPOOL_POP_MS;
          if (ka < 1) sc = easeOutBack(Math.max(0, ka));
          const kw = (t - sp.wobbleT0) / WOBBLE_MS;
          let tilt = sp.wobbleT0 && kw < 1 ? Math.sin(kw * Math.PI * 4) * 7 * (1 - kw) : 0;
          if (sp.state === 'knitting') tilt = Math.sin(t * 0.05) * 1.6; // working as it unwinds
          return <Spool key={`s${i}`} x={spoolXs[i]} y={spoolY} color={sp.color} coils={coils} slots={slotsN} scale={sc} tilt={tilt} />;
        })}

        <BufferRod items={G.buffer} cap={G.lv.bufferCapacity} warn={rodUsed >= G.lv.bufferCapacity - 1} shake={shakeRod} />

        {pieces.map((p) => {
          const busy = (p.shakeT0 && t - p.shakeT0 < 360) || p.pegs.some((g) => g.state === 'unwinding');
          return (
            <Piece
              key={p.id} piece={p} x={p.pose.x} y={p.pose.y} angle={p.pose.angle}
              opacity={p.opacity} ver={p.ver} t={busy ? t : 0} unwindMs={UNWIND_MS}
            />
          );
        })}

        <SvgG>{knitThreads}</SvgG>
        <SvgG>{knitHeads}</SvgG>
        <SvgG>{threads}</SvgG>

        <RoundButton {...LAYOUT.settings} icon="gear" pressed={G.pressed === 'settings'} />
        <RoundButton {...LAYOUT.restart} icon="restart" pressed={G.pressed === 'restart'} />
      </Svg>
      <View
        pointerEvents="none"
        style={[s.tab, { left: (WORLD_W / 2 - 46) * scale, top: (frame.y - 36) * scale, width: 92 * scale, height: 26 * scale }]}
      >
        <Text style={[s.tabTxt, { fontSize: 14 * scale }]}>Level {pad2(levelNum)}</Text>
      </View>
      <View
        pointerEvents="none"
        style={[s.tab, { left: (buffer.x + buffer.w - 40) * scale, top: (buffer.y - 22) * scale, width: 44 * scale, height: 18 * scale }]}
      >
        <Text style={[s.rodTxt, { fontSize: 11 * scale }, rodUsed >= G.lv.bufferCapacity - 1 && { color: '#D83A2E' }]}>
          {rodUsed}/{G.lv.bufferCapacity}
        </Text>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FBEFD9' },
  area: { flex: 1 },
  fill: { flex: 1 },
  tab: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  tabTxt: { ...LEVEL_FONT, color: '#FFFFFF', textShadowColor: BROWN, textShadowRadius: 1.5, textShadowOffset: { width: 0, height: 1 } },
  rodTxt: { ...LEVEL_FONT, color: BROWN },
});
