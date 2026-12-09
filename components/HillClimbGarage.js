import React, { useEffect, useRef, useState } from 'react';
import { View, Image, StyleSheet, Pressable, ScrollView, Animated, Easing } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect, Circle, Polygon, Defs, Stop, LinearGradient as SvgLinear, G } from 'react-native-svg';
import { Text } from './AppText';
import { LEVEL_FONT } from '../utils/fonts';
import { playTap } from '../utils/audioManager';

// ── Hill Climb start screen (garage) ─────────────────────────────────────
// Sits over the live 3D scene: the truck shows through the open space
// between the logo and the upgrade panel. Top bar (settings, level/XP,
// coins), "Upgrade your 4x4" panel, then the jeep and best-distance sign, START with
// checkered flags. Settings and the coin "+" (paint shop) open panels
// drawn in the same blue-glass style.

const COIN = require('../assets/coin.png');
const JEEP = require('../assets/hillclimb/hc_jeep.png');
const BG = require('../assets/hillclimb/hc_garage_bg.jpg');
const ICONS = {
  engine: require('../assets/hillclimb/hc_engine.png'),
  tires: require('../assets/hillclimb/hc_tire.png'),
  suspension: require('../assets/hillclimb/hc_shock.png'),
  fuel: require('../assets/hillclimb/hc_fuel.png'),
};
const SUBTITLE = { engine: 'More Power', tires: 'Better Grip', suspension: 'Smooth Ride', fuel: 'Go Farther' };

export const PAINTS = [
  { id: 'red', name: 'Rally Red', color: 0xd8231f, cost: 0 },
  { id: 'blue', name: 'Ocean Blue', color: 0x3f86e0, cost: 500 },
  { id: 'green', name: 'Forest Green', color: 0x3a9a4a, cost: 800 },
  { id: 'orange', name: 'Sunset Orange', color: 0xf08a24, cost: 1200 },
  { id: 'white', name: 'Snow White', color: 0xe9eef3, cost: 1500 },
  { id: 'black', name: 'Midnight', color: 0x2b2f36, cost: 2000 },
];
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

// XP needed to go from `level` to the next one.
export const xpForLevel = (level) => 10 * level;
export function levelFromXp(xp) {
  let level = 1, left = xp;
  while (left >= xpForLevel(level)) { left -= xpForLevel(level); level += 1; }
  return { level, into: left, need: xpForLevel(level) };
}
export const dailyReward = (day) => 50 * Math.min(day, 7);
// Calendar day on the phone's own clock ("2026-12-09"), `ago` days back.
export function localDay(ago = 0) {
  const d = new Date(Date.now() - ago * 864e5);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const DEFAULT_PROFILE = {
  xp: 0, daily: { lastDay: null, streak: 0 }, paint: 'red', owned: ['red'],
  stats: { runs: 0, totalDist: 0, totalCoins: 0 },
};

const outline = (c = '#0b1a33', r = 2) => ({ textShadowColor: c, textShadowOffset: { width: 0, height: r }, textShadowRadius: 1 });

// ── Small drawn parts ────────────────────────────────────────────────────
function GlassButton({ onPress, style, children, colors = ['#3d8dff', '#1f5fd6', '#16429a'] }) {
  return (
    <Pressable onPress={onPress} hitSlop={6}>
      {({ pressed }) => (
        <LinearGradient colors={colors} style={[styles.glassBtn, style, pressed && { transform: [{ scale: 0.93 }] }]}>
          <View style={styles.glassShine} />
          {children}
        </LinearGradient>
      )}
    </Pressable>
  );
}

const GearIcon = ({ s = 26 }) => (
  <Svg width={s} height={s} viewBox="0 0 24 24">
    <Path fill="#fff" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.7h4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.4zM13 15.5A3.5 3.5 0 1 1 13 8.5a3.5 3.5 0 0 1 0 7z" />
  </Svg>
);

function Shield({ level }) {
  return (
    <View style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={44} height={48} viewBox="0 0 44 48" style={StyleSheet.absoluteFill}>
        <Defs>
          <SvgLinear id="sh" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#5aa8ff" /><Stop offset="1" stopColor="#1a4fc4" />
          </SvgLinear>
        </Defs>
        <Path d="M22 2 L41 9 L38 30 Q34 41 22 46 Q10 41 6 30 L3 9 Z" fill="url(#sh)" stroke="#0b1a33" strokeWidth={2.5} strokeLinejoin="round" />
        <Path d="M22 6 L37 11.5 L35 29" fill="none" stroke="#fff" strokeOpacity={0.45} strokeWidth={2} />
      </Svg>
      <Text style={[styles.shieldNum, outline()]}>{level}</Text>
    </View>
  );
}

// The showcase jeep: a gentle idle bounce on its suspension, with a soft
// shadow under the wheels.
function Jeep() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  const bob = v.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });
  return (
    <View style={styles.jeepWrap}>
      <View style={styles.jeepShadow} />
      <Animated.Image source={JEEP} resizeMode="contain" style={[styles.jeep, { transform: [{ translateY: bob }] }]} />
    </View>
  );
}

// Wooden signpost: rough planks nailed across one post, in the style of a
// hand-painted trail sign. Shows the player's best (longest) distance.
const PLANKS = [
  { pts: '22,26 176,22 184,30 180,62 24,66 18,58', y: 44 },
  { pts: '12,70 186,66 192,74 188,106 10,110 6,96', y: 88 },
  { pts: '6,114 194,112 198,122 194,150 8,152 2,140', y: 132 },
  { pts: '26,158 172,154 182,168 176,186 30,188 22,176', y: 171 },
];
function BestSign({ best }) {
  return (
    <View style={styles.signWrap} pointerEvents="none">
      <View style={styles.signArt}>
        <Svg width="100%" height="100%" viewBox="0 0 200 300" style={StyleSheet.absoluteFill}>
          <Defs>
            <SvgLinear id="post" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#6b3d1a" /><Stop offset="0.5" stopColor="#4a2a12" /><Stop offset="1" stopColor="#2e190a" />
            </SvgLinear>
            <SvgLinear id="plank" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#c27a32" /><Stop offset="0.55" stopColor="#9c5a22" /><Stop offset="1" stopColor="#6e3c14" />
            </SvgLinear>
          </Defs>
          {/* ground shadow + post */}
          <Rect x="70" y="288" width="60" height="8" rx="4" fill="#2a180a" opacity={0.35} />
          <Path d="M88 6 L114 4 L116 14 L113 292 L87 294 L86 200 L89 120 Z" fill="url(#post)" stroke="#1e1006" strokeWidth={2.5} strokeLinejoin="round" />
          <Path d="M95 196 Q99 240 96 288 M106 210 Q103 250 107 286" stroke="#1e1006" strokeOpacity={0.45} strokeWidth={1.5} fill="none" />
          {PLANKS.map((pl, i) => (
            <G key={i}>
              <Polygon points={pl.pts} fill="url(#plank)" stroke="#2e190a" strokeWidth={3} strokeLinejoin="round" />
              <Path d={`M24 ${pl.y - 8} Q100 ${pl.y - 14} 176 ${pl.y - 6} M30 ${pl.y + 4} Q90 ${pl.y} 170 ${pl.y + 6}`} stroke="#5a300e" strokeOpacity={0.45} strokeWidth={1.4} fill="none" />
              <Path d={`M30 ${pl.y - 16} L170 ${pl.y - 18}`} stroke="#f0b070" strokeOpacity={0.35} strokeWidth={1.5} />
            </G>
          ))}
        </Svg>
        <View style={styles.signText}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.signTitle, outline('#2a1404', 2)]}>DISTANCE</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.signValue, outline('#5a2a00', 3)]}>{best} m</Text>
        </View>
      </View>
    </View>
  );
}

function Checkers({ flip }) {
  const cells = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    if ((r + c) % 2) continue;
    cells.push(<Rect key={`${r}${c}`} x={c * 12} y={r * 12} width={12} height={12} fill="#111" />);
  }
  return (
    <Svg width={38} height={38} viewBox="0 0 48 48" style={[{ position: 'absolute', top: 5 }, flip ? { right: -2 } : { left: -2 }]}>
      <G transform={flip ? 'skewY(14) translate(0 -6)' : 'skewY(-14) translate(0 6)'}>
        <Rect x="0" y="0" width="48" height="48" fill="#f4f4f4" stroke="#1d2a44" strokeWidth={3} />
        {cells}
      </G>
    </Svg>
  );
}

function Pips({ lvl, max }) {
  return (
    <View style={styles.pips}>
      {Array.from({ length: max }, (_, k) => <View key={k} style={[styles.pip, k < lvl && styles.pipOn]} />)}
    </View>
  );
}

function CoinPrice({ value, off, onPress, label }) {
  return (
    <Pressable onPress={onPress} hitSlop={4} disabled={label === 'MAX'}>
      {({ pressed }) => (
        <LinearGradient
          colors={off ? ['#8a96a8', '#5e6a7c'] : ['#a6f23e', '#4fc21c', '#2f8f12']}
          style={[styles.price, pressed && { transform: [{ scale: 0.94 }] }]}
        >
          <View style={styles.priceShine} />
          {label ? <Text style={[styles.priceText, outline('#1d5a08')]}>{label}</Text> : (
            <>
              <Image source={COIN} style={{ width: 24, height: 24, marginRight: 6 }} />
              <Text style={[styles.priceText, outline('#1d5a08')]}>{value}</Text>
            </>
          )}
        </LinearGradient>
      )}
    </Pressable>
  );
}

// Blue-glass panel used for the upgrade list and every pop-up.
// With `glass` ({ source, w, h }: the full-screen background picture) the
// panel is frosted glass: a blurred copy of that picture, placed so it
// lines up exactly with the picture behind the panel, under a light tint.
const RIM = 4.5; // panelOuter border + padding
function Panel({ title, children, style, glass }) {
  const [pos, setPos] = useState(null);
  return (
    <View
      style={[styles.panelOuter, glass && styles.panelOuterGlass, style]}
      onLayout={glass ? (e) => setPos(e.nativeEvent.layout) : undefined}
    >
      {glass && pos && (
        <View style={styles.glassClip} pointerEvents="none">
          <Image
            source={glass.source} resizeMode="cover" blurRadius={14}
            style={{ position: 'absolute', left: -(pos.x + RIM), top: -(pos.y + RIM), width: glass.w, height: glass.h }}
          />
        </View>
      )}
      <LinearGradient
        colors={glass ? ['rgba(40,90,170,0.42)', 'rgba(20,50,110,0.38)', 'rgba(10,30,70,0.5)'] : ['#1d3f78', '#13284f', '#0d1d3c']}
        style={styles.panel}
      >
        {glass && <LinearGradient colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0)']} style={styles.glassSheen} pointerEvents="none" />}
        <View style={styles.panelHeader}>
          <Text style={styles.chev}>{'‹‹‹'}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.panelTitle, outline('#06101f', 3)]}>{title}</Text>
          <Text style={styles.chev}>{'›››'}</Text>
        </View>
        {children}
      </LinearGradient>
    </View>
  );
}

function Popup({ title, onClose, children }) {
  return (
    <View style={styles.popupBack}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <Panel title={title} style={{ width: '92%', maxHeight: '80%' }}>
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 10, paddingTop: 4 }}>{children}</ScrollView>
        <View style={{ alignItems: 'center', paddingBottom: 12 }}>
          <CoinPrice label="CLOSE" onPress={() => { playTap(); onClose(); }} />
        </View>
      </Panel>
    </View>
  );
}

function Bar({ frac }) {
  return (
    <View style={styles.barBack}>
      <LinearGradient colors={['#6fe0ff', '#1fa2ff']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
        style={{ width: `${Math.max(0, Math.min(1, frac)) * 100}%`, height: '100%', borderRadius: 4 }} />
    </View>
  );
}

// ── Screen ───────────────────────────────────────────────────────────────
export default function HillClimbGarage({
  insets, bank, best, upgrades, upgradeList, maxUpgrade, upgradeCost,
  profile, sfxOn, onToggleSfx, onBuyUpgrade, onStart, onExit, onBuyPaint, onSelectPaint,
}) {
  const [popup, setPopup] = useState(null);           // shop | settings
  const [screen, setScreen] = useState(null);         // root size, for the glass panel
  const open = (p) => { playTap(); setPopup(p); };
  const { level, into, need } = levelFromXp(profile.xp);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" onLayout={(e) => setScreen(e.nativeEvent.layout)}>
      <Image source={BG} resizeMode="cover" style={styles.bg} />
      {/* Top bar */}
      <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
        <GlassButton onPress={() => open('settings')} style={styles.gearBtn}><GearIcon /></GlassButton>
        <View style={styles.xpWrap}>
          <Shield level={level} />
          <View style={styles.xpPill}>
            <Text style={[styles.xpText, outline()]}>{into} / {need} XP</Text>
            <Bar frac={into / need} />
          </View>
        </View>
        <View style={{ flex: 1 }} />
        <View style={styles.coinPill}>
          <Image source={COIN} style={{ width: 30, height: 30 }} />
          <Text style={[styles.coinText, outline()]}>{bank}</Text>
          <Pressable onPress={() => open('shop')} hitSlop={6}>
            <LinearGradient colors={['#a6f23e', '#3fae16']} style={styles.plus}><Text style={[styles.plusText, outline('#1d5a08')]}>+</Text></LinearGradient>
          </Pressable>
        </View>
      </View>

      <Panel title="UPGRADE YOUR 4x4" style={{ marginHorizontal: 12, marginTop: 10 }} glass={screen && { source: BG, w: screen.width, h: screen.height }}>
        <View style={{ padding: 7, paddingTop: 0, gap: 5 }}>
          {upgradeList.map((u) => {
            const lvl = upgrades[u.id] || 0;
            const maxed = lvl >= maxUpgrade;
            const cost = upgradeCost(lvl);
            return (
              <LinearGradient key={u.id} colors={['rgba(30,70,140,0.55)', 'rgba(16,40,90,0.6)']} style={[styles.upRow, styles.upRowGlass]}>
                <Image source={ICONS[u.id]} style={styles.upIcon} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.upName, outline()]}>{u.name}</Text>
                  <Text style={styles.upSub}>{SUBTITLE[u.id]}</Text>
                  <Pips lvl={lvl} max={maxUpgrade} />
                </View>
                <CoinPrice value={cost} off={!maxed && bank < cost} label={maxed ? 'MAX' : null} onPress={() => onBuyUpgrade(u.id)} />
              </LinearGradient>
            );
          })}
        </View>
      </Panel>

      {/* The jeep on the trail, between the upgrade panel and START */}
      <View style={styles.showcase} pointerEvents="none">
        <Jeep />
        <BestSign best={best} />
      </View>

      {/* START with checkered flags */}
      <View style={styles.startWrap}>
        <Checkers /><Checkers flip />
        <Pressable onPress={onStart}>
          {({ pressed }) => (
            <View style={[styles.startRing, pressed && { transform: [{ scale: 0.96 }] }]}>
              <LinearGradient colors={['#c6ff5a', '#6fd61e', '#3a9a10']} style={styles.startFace}>
                <View style={styles.startShine} />
                <Text style={[styles.startText, outline('#1d4a06', 4)]}>START</Text>
              </LinearGradient>
            </View>
          )}
        </Pressable>
      </View>

      {/* Pop-ups */}
      {popup === 'settings' && (
        <Popup title="SETTINGS" onClose={() => setPopup(null)}>
          <View style={styles.listRow}>
            <Text style={[styles.upName, { flex: 1 }]}>Sound effects</Text>
            <CoinPrice label={sfxOn ? 'ON' : 'OFF'} off={!sfxOn} onPress={onToggleSfx} />
          </View>
          <View style={styles.listRow}>
            <Text style={[styles.upName, { flex: 1 }]}>Back to main menu</Text>
            <CoinPrice label="EXIT" onPress={() => { playTap(); onExit(); }} />
          </View>
        </Popup>
      )}

      {popup === 'shop' && (
        <Popup title="PAINT SHOP" onClose={() => setPopup(null)}>
          {PAINTS.map((p) => {
            const owned = profile.owned.includes(p.id);
            const active = profile.paint === p.id;
            return (
              <View key={p.id} style={styles.listRow}>
                <View style={[styles.swatch, { backgroundColor: hex(p.color) }]} />
                <Text style={[styles.upName, { flex: 1 }]}>{p.name}</Text>
                {active ? <CoinPrice label="IN USE" off /> : owned
                  ? <CoinPrice label="USE" onPress={() => onSelectPaint(p.id)} />
                  : <CoinPrice value={p.cost} off={bank < p.cost} onPress={() => onBuyPaint(p.id)} />}
              </View>
            );
          })}
          <Text style={styles.note}>Earn coins by driving. Paint changes the colour of your 4x4.</Text>
        </Popup>
      )}

    </View>
  );
}

const styles = StyleSheet.create({
  glassBtn: { borderRadius: 14, borderWidth: 2.5, borderColor: '#0b1a33', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  glassShine: { position: 'absolute', top: 2, left: 6, right: 6, height: '38%', borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.22)' },

  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  gearBtn: { width: 46, height: 46 },
  xpWrap: { flexDirection: 'row', alignItems: 'center', marginLeft: 10 },
  xpPill: {
    marginLeft: -10, paddingLeft: 16, paddingRight: 12, paddingVertical: 4, minWidth: 120,
    backgroundColor: 'rgba(10,24,48,0.85)', borderRadius: 12, borderWidth: 2, borderColor: '#3d6fb8',
  },
  xpText: { ...LEVEL_FONT, fontSize: 13, color: '#fff' },
  shieldNum: { ...LEVEL_FONT, fontSize: 22, color: '#fff', marginTop: -2 },
  barBack: { height: 8, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.45)', marginTop: 3, overflow: 'hidden' },
  coinPill: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(10,24,48,0.85)',
    borderRadius: 16, borderWidth: 2, borderColor: '#3d6fb8', paddingLeft: 4, paddingRight: 4, paddingVertical: 3,
  },
  coinText: { ...LEVEL_FONT, fontSize: 20, color: '#fff', marginHorizontal: 8 },
  plus: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#1d5a08' },
  plusText: { ...LEVEL_FONT, fontSize: 24, color: '#fff', marginTop: -3 },


  bg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  showcase: { flex: 1, minHeight: 130, justifyContent: 'flex-end' },
  jeepWrap: { position: 'absolute', left: 2, right: '33%', top: 6, bottom: 2, justifyContent: 'flex-end', alignItems: 'center' },
  jeep: { width: '100%', height: undefined, aspectRatio: 820 / 633, maxHeight: '100%' },
  jeepShadow: { position: 'absolute', left: '10%', right: '8%', bottom: 2, height: 14, borderRadius: 20, backgroundColor: 'rgba(40,25,10,0.35)' },
  signWrap: { position: 'absolute', right: 6, top: 4, width: '30%', alignItems: 'center' },
  signArt: { width: '100%', aspectRatio: 200 / 300 },
  signText: { position: 'absolute', left: '8%', right: '8%', top: '9%', height: '52%', alignItems: 'center', justifyContent: 'center' },
  signTitle: { ...LEVEL_FONT, fontSize: 14, color: '#fff', letterSpacing: 1 },
  signValue: { ...LEVEL_FONT, fontSize: 22, color: '#FFD84A', marginTop: 2 },

  panelOuter: {
    borderRadius: 20, borderWidth: 2.5, borderColor: '#5fb3ff', padding: 2, backgroundColor: 'rgba(95,179,255,0.25)',
    shadowColor: '#5fb3ff', shadowOpacity: 0.8, shadowRadius: 10, elevation: 8,
  },
  panel: { borderRadius: 17, overflow: 'hidden' },
  panelOuterGlass: { elevation: 0, backgroundColor: 'rgba(160,210,255,0.18)', borderColor: 'rgba(180,225,255,0.9)' },
  glassClip: { position: 'absolute', top: 2, left: 2, right: 2, bottom: 2, borderRadius: 17, overflow: 'hidden' },
  glassSheen: { position: 'absolute', top: 0, left: 0, right: 0, height: 60 },
  upRowGlass: { borderColor: 'rgba(150,200,255,0.45)' },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 4, paddingHorizontal: 10 },
  panelTitle: { ...LEVEL_FONT, fontSize: 21, color: '#fff', marginHorizontal: 10, transform: [{ skewX: '-8deg' }] },
  chev: { ...LEVEL_FONT, fontSize: 18, color: '#4f86d6' },

  upRow: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1.5, borderColor: '#2f5c9e',
    paddingVertical: 3, paddingHorizontal: 8,
  },
  upIcon: { width: 44, height: 44, marginRight: 10 },
  upName: { ...LEVEL_FONT, fontSize: 16, color: '#fff' },
  upSub: { fontSize: 11, color: '#a9bfdc', fontWeight: '600', marginTop: -1 },
  pips: { flexDirection: 'row', marginTop: 3, gap: 4 },
  pip: { width: 20, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: '#3d6fb8', backgroundColor: '#0d1d3c' },
  pipOn: { backgroundColor: '#3fc0ff', borderColor: '#9fe0ff' },
  price: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minWidth: 88,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, borderWidth: 2.5, borderColor: '#1d4a06', overflow: 'hidden',
  },
  priceShine: { position: 'absolute', top: 2, left: 6, right: 6, height: '40%', borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.3)' },
  priceText: { ...LEVEL_FONT, fontSize: 18, color: '#fff' },

  startWrap: { alignSelf: 'center', width: 230, alignItems: 'center', marginTop: 10, marginBottom: 14 },
  startRing: { borderRadius: 26, padding: 3, backgroundColor: '#1d2a44', borderWidth: 2, borderColor: '#0b1428' },
  startFace: { width: 150, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  startShine: { position: 'absolute', top: 3, left: 14, right: 14, height: '42%', borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.35)' },
  startText: { ...LEVEL_FONT, fontSize: 26, color: '#fff', letterSpacing: 2, transform: [{ skewX: '-10deg' }] },


  popupBack: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(5,10,25,0.7)', alignItems: 'center', justifyContent: 'center',
  },
  listRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#1b3768', borderRadius: 12,
    borderWidth: 1.5, borderColor: '#2f5c9e', padding: 8, marginBottom: 6,
  },
  swatch: { width: 34, height: 34, borderRadius: 8, borderWidth: 2, borderColor: '#fff', marginRight: 10 },
  note: { fontSize: 13, color: '#bcd0ec', fontWeight: '600', textAlign: 'center', marginVertical: 6 },
});
