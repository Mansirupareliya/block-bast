import React, { useEffect, useRef } from 'react';
import { View, Image, StyleSheet, Pressable, Animated, Easing, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Path, Circle, Ellipse, Line, Polygon, Defs, Stop,
  LinearGradient as SvgLinear, RadialGradient,
} from 'react-native-svg';
import { Text } from './AppText';
import { LEVEL_FONT } from '../utils/fonts';

// ── Hill Climb result card ───────────────────────────────────────────────
// Shown when a run ends (out of fuel / driver down / quit). Layout: glowing
// rays and sparkles behind three big stars, a purple ribbon with the title
// and a small shield under it, then a wooden board holding a pinned
// parchment (earned stars, distance, coins) and three glossy round buttons
// along its bottom edge, plus a close button at its top-right corner.
// Everything is drawn here (SVG + views); only the coin is an image.

const COIN_IMG = require('../assets/coin.png');

// 5-point star polygon centred in a size×size box.
function starPoints(size, inner = 0.5) {
  const c = size / 2, R = size * 0.48, r = R * inner;
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rad = k % 2 === 0 ? R : r;
    pts.push(`${(c + rad * Math.cos(a)).toFixed(2)},${(c + rad * Math.sin(a) + size * 0.03).toFixed(2)}`);
  }
  return pts.join(' ');
}

function Star({ size, on = true, id }) {
  return (
    <Svg width={size} height={size}>
      <Defs>
        <SvgLinear id={`sg${id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={on ? '#FFF59A' : '#efe3c8'} />
          <Stop offset="0.55" stopColor={on ? '#FFC928' : '#d9c7a2'} />
          <Stop offset="1" stopColor={on ? '#FF9A00' : '#c4ad84'} />
        </SvgLinear>
      </Defs>
      <Polygon
        points={starPoints(size)} fill={`url(#sg${id})`}
        stroke={on ? '#D9771A' : '#ab9269'} strokeWidth={size * 0.07} strokeLinejoin="round"
      />
      {on && <Ellipse cx={size * 0.4} cy={size * 0.36} rx={size * 0.12} ry={size * 0.07} fill="#fff" opacity={0.6} />}
    </Svg>
  );
}

// Four-point sparkle that twinkles.
function Sparkle({ x, y, size, delay }) {
  const v = useRef(new Animated.Value(0.2)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 600, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0.2, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v, delay]);
  const s = size, h = s / 2;
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: x - h, top: y - h, opacity: v, transform: [{ scale: v }] }}>
      <Svg width={s} height={s}>
        <Path d={`M${h},0 Q${h * 1.15},${h * 0.85} ${s},${h} Q${h * 1.15},${h * 1.15} ${h},${s} Q${h * 0.85},${h * 1.15} 0,${h} Q${h * 0.85},${h * 0.85} ${h},0 Z`} fill="#fff" />
      </Svg>
    </Animated.View>
  );
}

// Glossy round button in a dark wooden ring.
function RoundButton({ colors, onPress, children }) {
  return (
    <Pressable onPress={onPress} hitSlop={6}>
      {({ pressed }) => (
        <View style={[styles.btnRing, pressed && { transform: [{ scale: 0.92 }] }]}>
          <LinearGradient colors={colors} start={{ x: 0.3, y: 0 }} end={{ x: 0.7, y: 1 }} style={styles.btnFace}>
            <View style={styles.btnGloss} />
            {children}
          </LinearGradient>
        </View>
      )}
    </Pressable>
  );
}

const PlayIcon = () => (
  <Svg width={30} height={30} viewBox="0 0 30 30">
    <Path d="M9,5 L25,15 L9,25 Z" fill="#fff" stroke="#fff" strokeWidth={4} strokeLinejoin="round" />
  </Svg>
);
// Wrench: the garage, where upgrades are bought.
const GarageIcon = () => (
  <Svg width={30} height={30} viewBox="0 0 30 30">
    <Path
      d="M20.5,3.5 a6.5,6.5 0 0 0 -6.2,8.4 L4.6,21.6 a2.6,2.6 0 0 0 3.7,3.7 L18,15.6 a6.5,6.5 0 0 0 8.4,-6.2 l-3.8,3.8 l-3.6,-0.9 l-0.9,-3.6 z"
      fill="#fff"
    />
  </Svg>
);
const ShareIcon = () => (
  <Svg width={30} height={30} viewBox="0 0 30 30">
    <Line x1="9" y1="15" x2="21" y2="8" stroke="#fff" strokeWidth={3.2} />
    <Line x1="9" y1="15" x2="21" y2="22" stroke="#fff" strokeWidth={3.2} />
    <Circle cx="21" cy="7.5" r="4.4" fill="#fff" />
    <Circle cx="21" cy="22.5" r="4.4" fill="#fff" />
    <Circle cx="8.5" cy="15" r="4.4" fill="#fff" />
  </Svg>
);

export default function HillClimbResult({ title, subtitle, stars, dist, coins, onRetry, onGarage, onShare, onClose }) {
  const { width: winW } = useWindowDimensions();
  const W = Math.min(360, winW * 0.9);

  // Card springs in; the earned stars pop one after another; rays turn.
  const pop = useRef(new Animated.Value(0)).current;
  const starV = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, friction: 6, tension: 70, useNativeDriver: true }).start();
    Animated.stagger(180, starV.map((v) => Animated.spring(v, { toValue: 1, friction: 4, tension: 90, delay: 250, useNativeDriver: true }))).start();
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 24000, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pop, starV, spin]);
  const rot = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  const RAY = W * 1.25;
  const rays = Array.from({ length: 14 }, (_, k) => {
    const a0 = (k / 14) * Math.PI * 2, a1 = a0 + Math.PI / 22, c = RAY / 2;
    return `M${c},${c} L${c + c * Math.cos(a0)},${c + c * Math.sin(a0)} L${c + c * Math.cos(a1)},${c + c * Math.sin(a1)} Z`;
  });

  return (
    <View style={styles.backdrop}>
      <Animated.View style={{ width: W, alignItems: 'center', transform: [{ scale: pop }], opacity: pop }}>
        {/* Glow, rays and sparkles */}
        <View pointerEvents="none" style={[styles.glowWrap, { width: W, height: W * 0.62 }]}>
          <Animated.View style={{ position: 'absolute', left: (W - RAY) / 2, top: W * 0.3 - RAY / 2, transform: [{ rotate: rot }] }}>
            <Svg width={RAY} height={RAY}>
              <Defs>
                <RadialGradient id="rg" cx="50%" cy="50%" r="50%">
                  <Stop offset="0" stopColor="#FFE680" stopOpacity="0.95" />
                  <Stop offset="0.35" stopColor="#FFC93A" stopOpacity="0.45" />
                  <Stop offset="1" stopColor="#FFB000" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              {rays.map((d, k) => <Path key={k} d={d} fill="#FFD54A" opacity={k % 2 ? 0.18 : 0.3} />)}
              <Circle cx={RAY / 2} cy={RAY / 2} r={RAY * 0.36} fill="url(#rg)" />
            </Svg>
          </Animated.View>
          <Sparkle x={W * 0.2} y={W * 0.12} size={22} delay={0} />
          <Sparkle x={W * 0.72} y={W * 0.08} size={28} delay={400} />
          <Sparkle x={W * 0.86} y={W * 0.26} size={16} delay={800} />
          <Sparkle x={W * 0.1} y={W * 0.32} size={14} delay={1200} />
          <Sparkle x={W * 0.38} y={W * 0.04} size={14} delay={600} />
        </View>

        {/* Three big stars behind the ribbon */}
        <View style={[styles.bigStars, { height: W * 0.3, marginTop: W * 0.04 }]}>
          <View style={{ marginTop: W * 0.08, marginRight: -W * 0.06 }}><Star size={W * 0.24} id="b0" /></View>
          <View style={{ zIndex: 2 }}><Star size={W * 0.32} id="b1" /></View>
          <View style={{ marginTop: W * 0.08, marginLeft: -W * 0.06 }}><Star size={W * 0.24} id="b2" /></View>
        </View>

        {/* Ribbon with title, shield with subtitle */}
        <View style={{ width: W * 1.04, height: W * 0.24, marginTop: -W * 0.09, zIndex: 5 }}>
          <Svg width="100%" height="100%" viewBox="0 0 340 82" preserveAspectRatio="none">
            <Defs>
              <SvgLinear id="rib" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#B46BFF" />
                <Stop offset="1" stopColor="#6E22D6" />
              </SvgLinear>
            </Defs>
            <Path d="M4,30 L44,24 L50,74 L10,78 L24,54 Z" fill="#5418A8" stroke="#33106A" strokeWidth={3} strokeLinejoin="round" />
            <Path d="M336,30 L296,24 L290,74 L330,78 L316,54 Z" fill="#5418A8" stroke="#33106A" strokeWidth={3} strokeLinejoin="round" />
            <Path d="M30,16 Q170,-4 310,16 L302,64 Q170,46 38,64 Z" fill="url(#rib)" stroke="#33106A" strokeWidth={3} strokeLinejoin="round" />
            <Path d="M40,22 Q170,4 300,22" fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={3} />
          </Svg>
          <View style={styles.ribbonTextWrap}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.ribbonText, { fontSize: W * 0.1 }]}>{title}</Text>
          </View>
        </View>
        <View style={[styles.shield, { marginTop: -W * 0.05 }]}>
          <Text style={styles.shieldText}>{subtitle}</Text>
        </View>

        {/* Wooden board with pinned parchment */}
        <LinearGradient colors={['#9a6440', '#7a4a2c', '#5f3720']} style={[styles.board, { width: W, marginTop: -W * 0.06 }]}>
          <View style={styles.boardGrain} />
          <LinearGradient colors={['#fff4dc', '#f5e3bd', '#ead3a4']} style={styles.parchment}>
            <View style={[styles.nail, { left: 10 }]} />
            <View style={[styles.nail, { right: 10 }]} />

            <View style={styles.earnedRow}>
              {[0, 1, 2].map((k) => (
                <Animated.View
                  key={k}
                  style={{ marginTop: k === 1 ? 0 : 14, transform: [{ scale: k < stars ? starV[k] : 1 }] }}
                >
                  <Star size={k === 1 ? 62 : 50} on={k < stars} id={`e${k}`} />
                </Animated.View>
              ))}
            </View>

            <View style={styles.scoreRow}>
              <View style={styles.coinBadge}><Image source={COIN_IMG} style={{ width: 38, height: 38 }} /></View>
              <View style={styles.scorePill}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.scoreText}>DISTANCE: {dist} m</Text>
              </View>
            </View>
            <View style={[styles.scoreRow, { marginTop: 8 }]}>
              <View style={[styles.scorePill, styles.coinPill]}>
                <Image source={COIN_IMG} style={{ width: 22, height: 22, marginRight: 6 }} />
                <Text style={styles.scoreText}>+{coins}</Text>
              </View>
            </View>
          </LinearGradient>

          {/* Scroll curls at the board's lower corners */}
          <View style={[styles.curl, { left: 8 }]} />
          <View style={[styles.curl, { right: 8 }]} />

          <View style={styles.buttons}>
            <RoundButton colors={['#9BF06A', '#3CC23A', '#1E8A2A']} onPress={onRetry}><PlayIcon /></RoundButton>
            <RoundButton colors={['#E58BFF', '#B03FE0', '#7A1FB0']} onPress={onGarage}><GarageIcon /></RoundButton>
            <RoundButton colors={['#7CC0FF', '#2F7CF0', '#1A44C2']} onPress={onShare}><ShareIcon /></RoundButton>
          </View>

          {/* Close: back to the main menu */}
            <Pressable onPress={onClose} hitSlop={8} style={styles.close}>
              {({ pressed }) => (
                <LinearGradient colors={['#FF8A7A', '#E0402F', '#A82516']} style={[styles.closeFace, pressed && { transform: [{ scale: 0.9 }] }]}>
                  <Svg width={22} height={22} viewBox="0 0 22 22">
                    <Line x1="5" y1="5" x2="17" y2="17" stroke="#fff" strokeWidth={4} strokeLinecap="round" />
                    <Line x1="17" y1="5" x2="5" y2="17" stroke="#fff" strokeWidth={4} strokeLinecap="round" />
                  </Svg>
                </LinearGradient>
              )}
            </Pressable>
        </LinearGradient>

      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(14,10,24,0.86)', alignItems: 'center', justifyContent: 'center',
  },
  glowWrap: { position: 'absolute', top: 0 },
  bigStars: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center' },

  ribbonTextWrap: { position: 'absolute', left: '14%', right: '14%', top: '14%', bottom: '30%', alignItems: 'center', justifyContent: 'center' },
  ribbonText: {
    ...LEVEL_FONT, color: '#FFD84A', letterSpacing: 1,
    textShadowColor: '#C9530C', textShadowOffset: { width: 0, height: 3 }, textShadowRadius: 1,
  },
  shield: {
    zIndex: 6, backgroundColor: '#7B2FD8', borderColor: '#33106A', borderWidth: 3,
    borderBottomLeftRadius: 26, borderBottomRightRadius: 26, borderTopLeftRadius: 6, borderTopRightRadius: 6,
    paddingHorizontal: 18, paddingTop: 4, paddingBottom: 8,
  },
  shieldText: { ...LEVEL_FONT, fontSize: 16, color: '#fff' },

  board: {
    borderRadius: 22, borderWidth: 3, borderColor: '#3e2112',
    paddingTop: 30, paddingHorizontal: 14, paddingBottom: 46, zIndex: 1,
  },
  boardGrain: { position: 'absolute', left: 14, right: 14, top: 10, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)' },
  parchment: {
    borderRadius: 10, borderWidth: 2, borderColor: '#c9a66e',
    paddingTop: 16, paddingBottom: 18, paddingHorizontal: 12, alignItems: 'center',
  },
  nail: { position: 'absolute', top: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: '#9aa3ab', borderWidth: 2, borderColor: '#5d656c' },
  earnedRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 12 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  coinBadge: {
    width: 54, height: 54, borderRadius: 27, backgroundColor: '#8a5432', borderWidth: 3, borderColor: '#4a2614',
    alignItems: 'center', justifyContent: 'center', marginRight: -8, zIndex: 2,
  },
  scorePill: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#6e3a26', borderRadius: 14, borderWidth: 3, borderColor: '#4a2614',
    paddingLeft: 18, paddingRight: 16, paddingVertical: 6, minWidth: 170,
  },
  coinPill: { minWidth: 0, paddingLeft: 12 },
  scoreText: { ...LEVEL_FONT, fontSize: 22, color: '#fff' },

  curl: { position: 'absolute', bottom: 14, width: 26, height: 26, borderRadius: 13, borderWidth: 4, borderColor: '#4a2614', backgroundColor: '#8a5432' },
  buttons: { position: 'absolute', left: 0, right: 0, bottom: -32, flexDirection: 'row', justifyContent: 'center', gap: 14 },
  btnRing: {
    width: 74, height: 74, borderRadius: 37, backgroundColor: '#4a2614', padding: 5,
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 4, shadowOffset: { width: 0, height: 3 }, elevation: 6,
  },
  btnFace: { flex: 1, borderRadius: 32, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(0,0,0,0.25)', overflow: 'hidden' },
  btnGloss: { position: 'absolute', top: 4, left: 10, right: 10, height: 20, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.35)' },

  close: { position: 'absolute', top: -18, right: -16, zIndex: 10 },
  closeFace: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, borderColor: '#4a2614',
  },
});
