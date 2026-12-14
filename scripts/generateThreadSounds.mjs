// Synthesises Thread Matcher's own sound effects as small WAV files in
// assets/ (44.1 kHz, 16-bit, mono). Run again after changing a recipe:
//
//   node scripts/generateThreadSounds.mjs
//
//   threadmatcher_pull.wav  tap a nut: soft low wooden note and a quiet breath
//   threadmatcher_wind.wav  thread settles onto a spool pipe: warm kalimba note
//   threadmatcher_rod.wav   thread rests on the holding rod: muted low note
//   threadmatcher_knit.wav  a spool knits into the picture: gentle music-box run
//   threadmatcher_win.wav   level complete: warm rising arpeggio and chord
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const SR = 44100;
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');

// Seeded noise, so every run writes the same files.
let seed = 12345;
const noise = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
};

const buf = (sec) => new Float32Array(Math.round(sec * SR));
const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d)); // attack, then exponential decay
const TAU = Math.PI * 2;

// One-pole low/high-pass helpers over a whole buffer.
function lowpass(x, cutoff) {
  const out = new Float32Array(x.length);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    const c = typeof cutoff === 'function' ? cutoff(i / SR) : cutoff;
    const k = 1 - Math.exp((-TAU * c) / SR);
    y += k * (x[i] - y);
    out[i] = y;
  }
  return out;
}
const highpass = (x, cutoff) => {
  const lp = lowpass(x, cutoff);
  return x.map((v, i) => v - lp[i]);
};

// Add a short percussive "tok" (a damped sine with a little click).
function addTok(x, at, freq, gain, decay = 0.035) {
  const i0 = Math.round(at * SR);
  for (let i = 0; i < SR * decay * 6 && i0 + i < x.length; i++) {
    const t = i / SR;
    const f = freq * (1 + 0.6 * Math.exp(-t / 0.004)); // tiny pitch drop at the hit
    x[i0 + i] += gain * Math.sin(TAU * f * t) * env(t, 0.0015, decay);
    x[i0 + i] += gain * 0.25 * noise() * env(t, 0.0005, 0.003);
  }
}

// Add a plucked, harp-like note (a few decaying harmonics).
function addPluck(x, at, freq, gain, decay = 0.5) {
  const i0 = Math.round(at * SR);
  for (let i = 0; i < SR * decay * 5 && i0 + i < x.length; i++) {
    const t = i / SR;
    let v = 0;
    [[1, 1], [2, 0.45], [3, 0.18], [4, 0.08]].forEach(([h, a]) => { v += a * Math.sin(TAU * freq * h * t) * Math.exp(-t * h / decay); });
    x[i0 + i] += gain * v * Math.min(1, t / 0.003);
  }
}

function normalize(x, peak = 0.85) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  const k = m ? peak / m : 1;
  // short fade-out so the file never ends on a click
  const fade = Math.round(0.01 * SR);
  return x.map((v, i) => v * k * Math.min(1, (x.length - 1 - i) / fade));
}

function writeWav(name, x) {
  const data = Buffer.alloc(x.length * 2);
  x.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(path.join(OUT, name), Buffer.concat([h, data]));
  console.log(`${name.padEnd(26)} ${(x.length / SR).toFixed(2)} s`);
}

// All recipes are calm: soft rounded tones (marimba/kalimba-like), gentle
// attacks, no harsh noise or sharp clicks, notes from one C-major
// pentatonic scale so every sound fits with every other.

// A soft mallet note: a sine with a touch of its octave and a fourth
// partial (the woody colour of a marimba), gentle 6 ms attack.
function addMallet(x, at, freq, gain, decay = 0.25) {
  const i0 = Math.round(at * SR);
  for (let i = 0; i < SR * decay * 6 && i0 + i < x.length; i++) {
    const t = i / SR;
    const v = Math.sin(TAU * freq * t) + 0.22 * Math.sin(TAU * freq * 4 * t) * Math.exp(-t / 0.03) + 0.12 * Math.sin(TAU * freq * 2 * t);
    x[i0 + i] += gain * v * env(t, 0.006, decay);
  }
}

// A kalimba/bell-like note: pure tone plus a soft inharmonic shimmer.
function addBell(x, at, freq, gain, decay = 0.6) {
  const i0 = Math.round(at * SR);
  for (let i = 0; i < SR * decay * 6 && i0 + i < x.length; i++) {
    const t = i / SR;
    const v = Math.sin(TAU * freq * t) + 0.18 * Math.sin(TAU * freq * 2.76 * t) * Math.exp(-t / 0.12);
    x[i0 + i] += gain * v * env(t, 0.004, decay);
  }
}

// A quiet airy "shh" (very soft, low-passed noise) for thread movement.
function addBreath(x, at, len, gain, cutoff = 1400) {
  const n = buf(len);
  for (let i = 0; i < n.length; i++) n[i] = noise();
  const f = lowpass(lowpass(n, cutoff), cutoff);
  const i0 = Math.round(at * SR);
  for (let i = 0; i < f.length && i0 + i < x.length; i++) {
    const t = i / SR;
    x[i0 + i] += gain * f[i] * Math.sin(Math.PI * Math.min(1, t / len)); // swells in and out
  }
}

// ── Pull: a nut is tapped, its thread lifts off (soft low mallet + breath)
{
  const x = buf(0.5);
  addMallet(x, 0, 392, 0.55, 0.12);        // G4
  addBreath(x, 0.02, 0.32, 0.9, 1100);
  writeWav('threadmatcher_pull.wav', normalize(x, 0.5));
}

// ── Wind: thread settles onto a spool (a warm kalimba note; the game plays
// it a step higher for each thread on the same spool)
{
  const x = buf(0.9);
  addBell(x, 0, 523.3, 0.6, 0.32);          // C5
  addBell(x, 0.0, 1046.5, 0.12, 0.18);      // a little octave sparkle
  writeWav('threadmatcher_wind.wav', normalize(x, 0.5));
}

// ── Rod: thread rests on the holding rod (a muted, low wooden note)
{
  const x = buf(0.45);
  addMallet(x, 0, 220, 0.7, 0.09);           // A3, short and soft
  writeWav('threadmatcher_rod.wav', normalize(lowpass(x, 1800), 0.5));
}

// ── Knit: the picture is stitched in (a slow, gentle music-box run over a
// soft warm pad)
{
  const dur = 1.6;
  const x = buf(dur);
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    const amp = 0.05 * Math.min(1, t / 0.4) * Math.min(1, (dur - t) / 0.5);
    [261.6, 392, 523.3].forEach((f, j) => { x[i] += amp * Math.sin(TAU * f * t + j); });
  }
  const run = [659.3, 784, 880, 1046.5, 1174.7, 1318.5]; // E G A C D E, rising
  run.forEach((f, k) => addBell(x, 0.08 + k * 0.2, f, 0.32, 0.35));
  writeWav('threadmatcher_knit.wav', normalize(x, 0.5));
}

// ── Win: a warm, unhurried rising arpeggio that rings into a soft chord
{
  const x = buf(2.4);
  [523.3, 659.3, 784, 1046.5].forEach((f, k) => addBell(x, k * 0.16, f, 0.45, 0.7));
  [523.3, 784, 1046.5, 1318.5].forEach((f) => addBell(x, 0.72, f, 0.25, 0.9));
  writeWav('threadmatcher_win.wav', normalize(x, 0.6));
}
