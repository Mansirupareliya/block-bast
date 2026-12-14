import React from 'react';
import { View, Pressable, StyleSheet, ScrollView } from 'react-native';
import Svg, { Path, Rect, Circle, G } from 'react-native-svg';
import { Text } from './AppText';
import BackButton from './BackButton';
import { PictureThumb, YELLOW, BROWN } from './KnitUnwindArt';
import { LEVEL_FONT } from '../utils/fonts';

// ── Knit Unwind overlays: complete, out of space, settings, level select ──

export const CREAM = '#FFF4DC';
const pad2 = (n) => String(n).padStart(2, '0');

// Round yellow button with an icon: 'list', 'next', 'retry', 'close'.
export function RoundIconButton({ icon, onPress, size = 64 }) {
  return (
    <Pressable onPress={onPress} hitSlop={8}>
      {({ pressed }) => (
        <View style={[st.roundBtn, { width: size, height: size, borderRadius: size / 2 }, pressed && { transform: [{ scale: 0.92 }] }]}>
          <View style={[st.roundFace, { borderRadius: size / 2 }]}>
            <Svg width={size * 0.5} height={size * 0.5} viewBox="-12 -12 24 24">
              {icon === 'list' && (
                <G fill={BROWN}>
                  {[-7, 0, 7].map((y) => (
                    <G key={y}>
                      <Circle cx={-7.5} cy={y} r={2.3} />
                      <Rect x={-3.5} y={y - 2} width={13} height={4} rx={2} />
                    </G>
                  ))}
                </G>
              )}
              {icon === 'next' && <Path d="M-8,-2.5 H1 V-9 L10,0 L1,9 V2.5 H-8 Z" fill={BROWN} stroke={BROWN} strokeWidth={1.5} strokeLinejoin="round" />}
              {icon === 'retry' && (
                <G>
                  <Path d="M2.6,-7.6 A8,8 0 1 0 8,0" fill="none" stroke={BROWN} strokeWidth={3.6} strokeLinecap="round" />
                  <Path d="M8,-5.8 L12.4,1 L3.6,1 Z" fill={BROWN} stroke={BROWN} strokeWidth={1.4} strokeLinejoin="round" />
                </G>
              )}
              {icon === 'close' && <Path d="M-7,-7 L7,7 M7,-7 L-7,7" stroke={BROWN} strokeWidth={4} strokeLinecap="round" />}
            </Svg>
          </View>
        </View>
      )}
    </Pressable>
  );
}

// Yellow ribbon banner with folded tails.
function Ribbon({ label, width = 240 }) {
  const h = 46;
  return (
    <View style={{ width, height: h + 8, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={width} height={h + 8} style={StyleSheet.absoluteFill}>
        <Path d={`M0,10 H34 V${h + 6} H0 L12,${(h + 16) / 2} Z`} fill="#D9A20E" stroke={BROWN} strokeWidth={3} strokeLinejoin="round" />
        <Path d={`M${width},10 H${width - 34} V${h + 6} H${width} L${width - 12},${(h + 16) / 2} Z`} fill="#D9A20E" stroke={BROWN} strokeWidth={3} strokeLinejoin="round" />
        <Rect x={18} y={2} width={width - 36} height={h} rx={8} fill={YELLOW} stroke={BROWN} strokeWidth={3} />
        <Rect x={26} y={8} width={width - 52} height={6} rx={3} fill="#FFFFFF" opacity={0.45} />
      </Svg>
      <Text style={st.ribbonTxt}>{label}</Text>
    </View>
  );
}

function Star({ size = 22 }) {
  return (
    <Svg width={size} height={size} viewBox="-12 -12 24 24">
      <Path
        d="M0,-11 L3.2,-3.6 L11,-3.4 L4.8,1.6 L7,9.6 L0,5 L-7,9.6 L-4.8,1.6 L-11,-3.4 L-3.2,-3.6 Z"
        fill={YELLOW} stroke={BROWN} strokeWidth={2} strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CompletePopup({ grid, levelNum, onList, onNext, hasNext }) {
  return (
    <View style={st.dim}>
      <View style={st.completePic}>
        <PictureThumb grid={grid} size={176} />
      </View>
      <View style={st.card}>
        <View style={st.ribbonWrap}><Ribbon label="COMPLETE" /></View>
        <View style={st.pill}>
          <Star />
          <Text style={st.pillTxt}>Level {pad2(levelNum)}</Text>
        </View>
        <View style={st.btnRow}>
          <RoundIconButton icon="list" onPress={onList} />
          {hasNext && <RoundIconButton icon="next" onPress={onNext} />}
        </View>
      </View>
    </View>
  );
}

export function LosePopup({ onRetry, onList }) {
  return (
    <View style={st.dim}>
      <View style={st.card}>
        <View style={st.ribbonWrap}><Ribbon label="OUT OF SPACE!" width={270} /></View>
        <Text style={st.body}>The holding rod is full.{'\n'}Try a different order!</Text>
        <View style={st.btnRow}>
          <RoundIconButton icon="list" onPress={onList} />
          <RoundIconButton icon="retry" onPress={onRetry} />
        </View>
      </View>
    </View>
  );
}

function Toggle({ label, on, onChange }) {
  return (
    <Pressable onPress={() => onChange(!on)} hitSlop={6} style={st.toggleRow}>
      <Text style={st.toggleLabel}>{label}</Text>
      <View style={[st.switch, on && st.switchOn]}>
        <View style={[st.knob, on && st.knobOn]} />
      </View>
    </Pressable>
  );
}

function PillButton({ label, onPress }) {
  return (
    <Pressable onPress={onPress} hitSlop={4}>
      {({ pressed }) => (
        <View style={[st.pillBtn, pressed && { transform: [{ scale: 0.95 }] }]}>
          <Text style={st.pillBtnTxt}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function SettingsPopup({ sound, vibration, onSound, onVibration, onLevels, onHome, onClose }) {
  return (
    <Pressable style={st.dim} onPress={onClose}>
      <Pressable style={st.card} onPress={() => {}}>
        <View style={st.ribbonWrap}><Ribbon label="SETTINGS" /></View>
        <Toggle label="Sound" on={sound} onChange={onSound} />
        <Toggle label="Vibration" on={vibration} onChange={onVibration} />
        <View style={{ height: 10 }} />
        <PillButton label="Level select" onPress={onLevels} />
        <PillButton label="Exit to games" onPress={onHome} />
        <View style={[st.btnRow, { marginTop: 8 }]}>
          <RoundIconButton icon="close" onPress={onClose} size={54} />
        </View>
      </Pressable>
    </Pressable>
  );
}

function Lock() {
  return (
    <Svg width={34} height={34} viewBox="-12 -12 24 24">
      <Path d="M-5,-2 V-5.5 A5,5 0 0 1 5,-5.5 V-2" fill="none" stroke="#FFFFFF" strokeWidth={2.6} />
      <Rect x={-8} y={-2.5} width={16} height={13} rx={3} fill="#FFFFFF" />
      <Circle cy={3} r={2} fill="#8A8A8A" />
    </Svg>
  );
}

// Grid of level cards: finished ones show their knitted picture, the next
// one an empty grid, locked ones are greyed out with a padlock.
export function LevelSelect({ levels, maxUnlocked, done, onPick, onBack, top }) {
  return (
    <View style={[st.menu, { paddingTop: top + 8 }]}>
      <View style={st.menuHead}>
        <BackButton onPress={onBack} size={46} />
        <Text style={st.menuTitle}>Thread Matcher</Text>
        <View style={{ width: 46 }} />
      </View>
      <ScrollView contentContainerStyle={st.menuGrid}>
        {levels.map((lv, i) => {
          const num = i + 1;
          const locked = num > maxUnlocked;
          const finished = done.includes(lv.id);
          return (
            <Pressable key={lv.id} onPress={() => onPick(num, locked)}>
              {({ pressed }) => (
                <View style={[st.levelCard, locked && st.levelCardLocked, pressed && { transform: [{ scale: 0.95 }] }]}>
                  <View style={st.levelPic}>
                    <PictureThumb grid={lv.grid} size={84} full={finished} locked={locked} lite />
                    {locked && <View style={st.lockWrap}><Lock /></View>}
                    {!locked && !finished && <View style={st.lockWrap}><Text style={st.q}>?</Text></View>}
                  </View>
                  <Text style={[st.levelTxt, locked && { color: '#8F8F8F' }]}>Level {pad2(num)}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  dim: {
    ...StyleSheet.absoluteFill, backgroundColor: 'rgba(60,38,18,0.55)',
    alignItems: 'center', justifyContent: 'center', padding: 24,
  },
  card: {
    width: 290, backgroundColor: CREAM, borderRadius: 26, borderWidth: 4, borderColor: BROWN,
    paddingTop: 40, paddingBottom: 20, paddingHorizontal: 18, alignItems: 'center',
  },
  completePic: {
    marginBottom: 34, borderWidth: 7, borderColor: '#F2861B', borderRadius: 12, overflow: 'hidden',
    transform: [{ rotate: '-3deg' }],
  },
  ribbonWrap: { position: 'absolute', top: -30, alignSelf: 'center' },
  ribbonTxt: { ...LEVEL_FONT, fontSize: 24, color: '#FFFFFF', textShadowColor: BROWN, textShadowRadius: 2, textShadowOffset: { width: 0, height: 2 }, marginBottom: 6 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF',
    borderRadius: 22, borderWidth: 3, borderColor: BROWN, paddingHorizontal: 16, paddingVertical: 6, marginTop: 8,
  },
  pillTxt: { ...LEVEL_FONT, fontSize: 20, color: BROWN },
  body: { ...LEVEL_FONT, fontSize: 18, color: BROWN, textAlign: 'center', marginTop: 6, lineHeight: 24 },
  btnRow: { flexDirection: 'row', gap: 26, marginTop: 18, justifyContent: 'center' },
  roundBtn: { backgroundColor: '#B98A0B', borderWidth: 3, borderColor: BROWN, paddingBottom: 4, overflow: 'hidden' },
  roundFace: { flex: 1, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingVertical: 10, paddingHorizontal: 6 },
  toggleLabel: { ...LEVEL_FONT, fontSize: 20, color: BROWN },
  switch: { width: 56, height: 30, borderRadius: 15, backgroundColor: '#D8CBB2', borderWidth: 2.5, borderColor: BROWN, padding: 2 },
  switchOn: { backgroundColor: '#7BCB4A' },
  knob: { width: 21, height: 21, borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: BROWN },
  knobOn: { transform: [{ translateX: 25 }] },
  pillBtn: {
    width: 220, marginTop: 10, paddingVertical: 10, borderRadius: 22, backgroundColor: YELLOW,
    borderWidth: 3, borderColor: BROWN, alignItems: 'center',
  },
  pillBtnTxt: { ...LEVEL_FONT, fontSize: 19, color: BROWN },
  menu: { ...StyleSheet.absoluteFill, backgroundColor: '#FBEFD9' },
  menuHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, marginBottom: 8 },
  menuTitle: { ...LEVEL_FONT, fontSize: 30, color: BROWN },
  menuGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14, padding: 14 },
  levelCard: {
    width: 104, backgroundColor: CREAM, borderRadius: 16, borderWidth: 3, borderColor: BROWN,
    alignItems: 'center', paddingTop: 8, paddingBottom: 6,
  },
  levelCardLocked: { backgroundColor: '#E6E1D8', borderColor: '#8F8F8F' },
  levelPic: { borderWidth: 3, borderColor: '#F2861B', borderRadius: 6, overflow: 'hidden' },
  lockWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  q: { ...LEVEL_FONT, fontSize: 34, color: '#B5B5B5' },
  levelTxt: { ...LEVEL_FONT, fontSize: 16, color: BROWN, marginTop: 5 },
});
