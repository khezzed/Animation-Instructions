import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUTPUT_ROOT = path.join(PROJECT_ROOT, 'output');
const DEFAULT_WAV_PATH = path.join(OUTPUT_ROOT, 'audio.wav');

const SAMPLE_RATE = 48000;
const DURATION_SEC = 36.0;
const TOTAL_SAMPLES = Math.round(SAMPLE_RATE * DURATION_SEC); // 1,728,000 stereo frames
const TWO_PI = Math.PI * 2;

// Deterministic PRNG (Mulberry32) so audio renders identically every run
function createRng(seed = 0x5241494e) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Wrap index cyclically across the 36.0s loop so tails blend seamlessly across t=36 -> t=0
function wrapIndex(i) {
  const m = i % TOTAL_SAMPLES;
  return m < 0 ? m + TOTAL_SAMPLES : m;
}

class StereoCanvas {
  constructor() {
    this.L = new Float64Array(TOTAL_SAMPLES);
    this.R = new Float64Array(TOTAL_SAMPLES);
    this.rng = createRng(202607);
  }

  addSample(index, left, right) {
    const idx = wrapIndex(index);
    this.L[idx] += left;
    this.R[idx] += right;
  }

  addMono(index, val, pan = 0) {
    const angle = (pan + 1) * 0.25 * Math.PI; // -1..+1 constant-power pan
    const gL = Math.cos(angle);
    const gR = Math.sin(angle);
    this.addSample(index, val * gL, val * gR);
  }

  /**
   * Warm harp / music-box plucked note with wooden body harmonics
   */
  addHarpNote(tSec, freq, durSec, amp = 0.14, pan = 0, brightness = 1.0) {
    const start = Math.round(tSec * SAMPLE_RATE);
    const n = Math.round(durSec * SAMPLE_RATE);
    const harmonics = [
      { mult: 1.0, weight: 1.0, decay: 1.0 },
      { mult: 2.0, weight: 0.42 * brightness, decay: 1.65 },
      { mult: 3.0, weight: 0.19 * brightness, decay: 2.4 },
      { mult: 4.0, weight: 0.09 * brightness, decay: 3.4 },
      { mult: 5.0, weight: 0.045 * brightness, decay: 4.5 },
    ];
    const phaseOff = this.rng() * TWO_PI;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const envAttack = Math.min(1, t / 0.006);
      const tailFade = i > n - 1200 ? (n - i) / 1200 : 1;
      let s = 0;
      for (const h of harmonics) {
        const env = Math.exp((-t * 3.1 * h.decay) / Math.max(0.25, durSec * 0.65));
        s += Math.sin(TWO_PI * freq * h.mult * t + phaseOff) * h.weight * env;
      }
      // Tiny plucked finger transient
      if (t < 0.012) {
        s += (this.rng() * 2 - 1) * 0.12 * (1 - t / 0.012);
      }
      this.addMono(start + i, s * amp * envAttack * tailFade, pan);
    }
  }

  /**
   * Sparkling crystalline celesta / glockenspiel chime (for bellflowers & rainbow cloud dots)
   */
  addGlockenspiel(tSec, freq, durSec = 1.4, amp = 0.16, pan = 0) {
    const start = Math.round(tSec * SAMPLE_RATE);
    const n = Math.round(durSec * SAMPLE_RATE);
    const partials = [
      { ratio: 1.0, w: 1.0, d: 2.2 },
      { ratio: 2.756, w: 0.28, d: 5.2 }, // classic glockenspiel bar overtone
      { ratio: 5.404, w: 0.08, d: 9.0 },
      { ratio: 2.0, w: 0.14, d: 3.6 },
    ];
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const attack = Math.min(1, t / 0.0025);
      const fade = i > n - 960 ? (n - i) / 960 : 1;
      let s = 0;
      for (const p of partials) {
        s += Math.sin(TWO_PI * freq * p.ratio * t) * p.w * Math.exp(-t * p.d);
      }
      // Crisp mallet strike click
      if (t < 0.004) {
        s += Math.sin(TWO_PI * freq * 6.5 * t) * 0.25 * (1 - t / 0.004);
      }
      this.addMono(start + i, s * amp * attack * fade, pan);
    }
  }

  /**
   * Warm hollow wooden marimba / xylophone note (sunflowers & snail spiral)
   */
  addMarimba(tSec, freq, durSec = 0.45, amp = 0.22, pan = 0, hardness = 0.5) {
    const start = Math.round(tSec * SAMPLE_RATE);
    const n = Math.round(durSec * SAMPLE_RATE);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const attack = Math.min(1, t / 0.003);
      const env1 = Math.exp(-t * 8.5);
      const env2 = Math.exp(-t * 24.0);
      const env3 = Math.exp(-t * 48.0);
      const s =
        Math.sin(TWO_PI * freq * t) * env1 +
        0.34 * Math.sin(TWO_PI * freq * 3.98 * t) * env2 * (0.6 + hardness * 0.6) +
        0.14 * Math.sin(TWO_PI * freq * 9.2 * t) * env3 * hardness;
      this.addMono(start + i, s * amp * attack, pan);
    }
  }

  /**
   * Warm lush sunlit chord pad (soft organ/flute-like warm storybook swell)
   */
  addWarmPad(tSec, freqs, durSec, amp = 0.075, attackSec = 0.6, releaseSec = 1.0) {
    const start = Math.round(tSec * SAMPLE_RATE);
    const n = Math.round(durSec * SAMPLE_RATE);
    const phases = freqs.map(() => this.rng() * TWO_PI);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      let env = 1.0;
      if (t < attackSec) env = 0.5 - 0.5 * Math.cos((Math.PI * t) / attackSec);
      else if (t > durSec - releaseSec) {
        const rem = Math.max(0, durSec - t);
        env = 0.5 - 0.5 * Math.cos((Math.PI * rem) / releaseSec);
      }
      let l = 0;
      let r = 0;
      for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        const vib = 1 + 0.0025 * Math.sin(TWO_PI * (3.6 + k * 0.3) * t);
        const w1 = Math.sin(TWO_PI * f * vib * t + phases[k]);
        const w2 = 0.25 * Math.sin(TWO_PI * f * 2 * t + phases[k] * 0.5);
        const w3 = 0.07 * Math.sin(TWO_PI * f * 3 * t);
        const pan = ((k / Math.max(1, freqs.length - 1)) * 2 - 1) * 0.55;
        const a = (pan + 1) * 0.25 * Math.PI;
        const v = (w1 + w2 + w3) / freqs.length;
        l += v * Math.cos(a);
        r += v * Math.sin(a);
      }
      this.addSample(start + i, l * amp * env, r * amp * env);
    }
  }

  /**
   * Bandpass-filtered noise burst / bed (rain, fur rustle, ferns, whooshes, splashes)
   */
  addFilteredNoise(tSec, durSec, centerStartHz, centerEndHz, q, amp, pan = 0, envShape = 'bell') {
    const start = Math.round(tSec * SAMPLE_RATE);
    const n = Math.round(durSec * SAMPLE_RATE);
    // State-variable bandpass filter
    let low = 0;
    let band = 0;
    for (let i = 0; i < n; i++) {
      const u = i / Math.max(1, n - 1);
      const fc = centerStartHz * Math.pow(centerEndHz / Math.max(20, centerStartHz), u);
      const f = Math.min(0.85, 2 * Math.sin((Math.PI * Math.min(fc, SAMPLE_RATE * 0.42)) / SAMPLE_RATE));
      const damp = 1 / Math.max(0.5, q);
      const input = this.rng() * 2 - 1;
      low += f * band;
      const high = input - low - damp * band;
      band += f * high;

      let env = 1;
      if (envShape === 'bell') {
        env = Math.sin(Math.PI * u);
      } else if (envShape === 'decay') {
        env = Math.min(1, u / 0.03) * Math.exp(-u * 4.5);
      } else if (envShape === 'rise') {
        env = Math.pow(u, 1.4) * Math.min(1, (1 - u) / 0.08);
      } else if (envShape === 'rain') {
        const a = Math.min(1, u / 0.14);
        const d = Math.min(1, (1 - u) / 0.22);
        env = a * d;
      }
      this.addMono(start + i, band * amp * env, pan);
    }
  }

  /**
   * Pitch-swept sine/triangle gesture (water plops, boings, whistles, fox yip, frog gulp, mole squeak)
   */
  addPitchGesture(tSec, durSec, freqFn, ampFn, pan = 0, warmth = 0.2) {
    const start = Math.round(tSec * SAMPLE_RATE);
    const n = Math.round(durSec * SAMPLE_RATE);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const u = i / Math.max(1, n - 1);
      const f = Math.max(20, freqFn(u));
      phase += (TWO_PI * f) / SAMPLE_RATE;
      const s = Math.sin(phase) + warmth * Math.sin(phase * 2) + warmth * 0.35 * Math.sin(phase * 3);
      const env = ampFn(u);
      this.addMono(start + i, s * env, pan);
    }
  }

  /**
   * Wooden marble rolling rattle on plank trough
   */
  addWoodRoll(tSec, durSec, intensity = 0.14, panStart = -0.4, panEnd = 0.4, speedRate = 1.0) {
    const start = Math.round(tSec * SAMPLE_RATE);
    const n = Math.round(durSec * SAMPLE_RATE);
    let low1 = 0, band1 = 0;
    let low2 = 0, band2 = 0;
    const f1 = 2 * Math.sin((Math.PI * 290) / SAMPLE_RATE);
    const f2 = 2 * Math.sin((Math.PI * 760) / SAMPLE_RATE);

    for (let i = 0; i < n; i++) {
      const u = i / Math.max(1, n - 1);
      const t = i / SAMPLE_RATE;
      const env = Math.sin(Math.PI * Math.min(1, u / 0.12) * 0.5) * Math.min(1, (1 - u) / 0.12);
      // Grainy rolling rumble modulated at marble revolution rate
      const wobble = 0.55 + 0.45 * Math.sin(TWO_PI * (14 * speedRate) * t + 1.5 * Math.sin(TWO_PI * 3.1 * t));
      const inp = (this.rng() * 2 - 1) * wobble;

      low1 += f1 * band1;
      band1 += f1 * (inp - low1 - 0.18 * band1);
      low2 += f2 * band2;
      band2 += f2 * (inp - low2 - 0.28 * band2);

      const pan = panStart + (panEnd - panStart) * u;
      this.addMono(start + i, (band1 * 0.65 + band2 * 0.45) * intensity * env, pan);
    }

    // Subtle wooden plank-seam click-ticks along the track
    const clicks = Math.max(2, Math.floor(durSec * 6.5 * speedRate));
    for (let c = 0; c < clicks; c++) {
      const frac = (c + 0.35 + this.rng() * 0.3) / clicks;
      const pan = panStart + (panEnd - panStart) * frac;
      this.addWoodClick(tSec + frac * durSec, 620 + this.rng() * 340, intensity * 0.42, pan);
    }
  }

  /**
   * Short hollow wooden knock/click (plank seams, gate latch, seesaw clack)
   */
  addWoodClick(tSec, freq = 820, amp = 0.2, pan = 0) {
    const start = Math.round(tSec * SAMPLE_RATE);
    const n = Math.round(0.055 * SAMPLE_RATE);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.0012) * Math.exp(-t * 85);
      const s = Math.sin(TWO_PI * freq * t) + 0.45 * Math.sin(TWO_PI * freq * 1.63 * t) * Math.exp(-t * 140);
      this.addMono(start + i, s * amp * env, pan);
    }
  }

  /**
   * Elastic storybook boing (mushrooms, sunflowers)
   */
  addBoing(tSec, baseHz = 210, amp = 0.22, pan = 0) {
    this.addPitchGesture(
      tSec,
      0.34,
      (u) => baseHz * (0.72 + 0.48 * (1 - Math.exp(-u * 14)) + 0.16 * Math.sin(TWO_PI * 5.5 * u) * Math.exp(-u * 4)),
      (u) => amp * Math.min(1, u / 0.02) * Math.exp(-u * 6.5),
      pan,
      0.32
    );
  }

  /**
   * Glassy water droplet plop (ascending resonant bubble chirp)
   */
  addWaterPlop(tSec, startHz = 360, endHz = 1280, durSec = 0.085, amp = 0.24, pan = 0) {
    this.addPitchGesture(
      tSec,
      durSec,
      (u) => startHz * Math.pow(endHz / startHz, Math.pow(u, 0.72)),
      (u) => amp * Math.sin(Math.PI * Math.pow(u, 0.55)) * Math.exp(-u * 2.2),
      pan,
      0.08
    );
  }

  /**
   * Soft cyclic stereo room reverb so every chime/foley sits in a warm storybook acoustic space
   * and wraps cleanly across t=36.0 -> t=0.0!
   */
  applyCyclicReverb(wetMix = 0.22) {
    const tapsL = [
      { delayMs: 29.3, gain: 0.42 },
      { delayMs: 47.7, gain: 0.34 },
      { delayMs: 73.1, gain: 0.26 },
      { delayMs: 113.9, gain: 0.19 },
      { delayMs: 167.3, gain: 0.13 },
      { delayMs: 241.1, gain: 0.08 },
    ];
    const tapsR = [
      { delayMs: 33.1, gain: 0.41 },
      { delayMs: 53.3, gain: 0.33 },
      { delayMs: 79.7, gain: 0.25 },
      { delayMs: 121.3, gain: 0.18 },
      { delayMs: 179.1, gain: 0.12 },
      { delayMs: 257.9, gain: 0.08 },
    ];

    const wetL = new Float64Array(TOTAL_SAMPLES);
    const wetR = new Float64Array(TOTAL_SAMPLES);

    for (const tap of tapsL) {
      const d = Math.round((tap.delayMs / 1000) * SAMPLE_RATE);
      for (let i = 0; i < TOTAL_SAMPLES; i++) {
        wetL[wrapIndex(i + d)] += (this.L[i] * 0.75 + this.R[i] * 0.25) * tap.gain;
      }
    }
    for (const tap of tapsR) {
      const d = Math.round((tap.delayMs / 1000) * SAMPLE_RATE);
      for (let i = 0; i < TOTAL_SAMPLES; i++) {
        wetR[wrapIndex(i + d)] += (this.R[i] * 0.75 + this.L[i] * 0.25) * tap.gain;
      }
    }

    // Gentle 1-pole low-pass warmth on reverb tail (run 2 passes cyclically to avoid edge discontinuity)
    let lpL = 0;
    let lpR = 0;
    const alpha = 0.22;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < TOTAL_SAMPLES; i++) {
        lpL += alpha * (wetL[i] - lpL);
        lpR += alpha * (wetR[i] - lpR);
        if (pass === 1) {
          this.L[i] += lpL * wetMix;
          this.R[i] += lpR * wetMix;
        }
      }
    }
  }

  /**
   * Soft mastering limiter & DC removal ensuring rich loudness (~ -14..-16 dBFS) with zero clipping
   */
  masterAndEncodeWav(outPath) {
    // Remove tiny DC offset
    let meanL = 0;
    let meanR = 0;
    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      meanL += this.L[i];
      meanR += this.R[i];
    }
    meanL /= TOTAL_SAMPLES;
    meanR /= TOTAL_SAMPLES;

    let peak = 0;
    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      this.L[i] -= meanL;
      this.R[i] -= meanR;
      const a = Math.max(Math.abs(this.L[i]), Math.abs(this.R[i]));
      if (a > peak) peak = a;
    }

    // Normalize + gentle warm tanh soft clip toward ~-16 dBFS RMS, 0.92 peak
    const targetGain = peak > 1e-6 ? 1.0 / peak : 1.0;

    const numChannels = 2;
    const bitsPerSample = 16;
    const blockAlign = numChannels * (bitsPerSample / 8);
    const byteRate = SAMPLE_RATE * blockAlign;
    const dataSize = TOTAL_SAMPLES * blockAlign;
    const buf = Buffer.alloc(44 + dataSize);

    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + dataSize, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16); // PCM fmt chunk size
    buf.writeUInt16LE(1, 20); // PCM format
    buf.writeUInt16LE(numChannels, 22);
    buf.writeUInt32LE(SAMPLE_RATE, 24);
    buf.writeUInt32LE(byteRate, 28);
    buf.writeUInt16LE(blockAlign, 32);
    buf.writeUInt16LE(bitsPerSample, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(dataSize, 40);

    let offset = 44;
    let sumSq = 0;
    let finalPeak = 0;
    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      const l = Math.tanh(this.L[i] * targetGain * 1.75) * 0.94;
      const r = Math.tanh(this.R[i] * targetGain * 1.75) * 0.94;
      sumSq += (l * l + r * r) * 0.5;
      finalPeak = Math.max(finalPeak, Math.abs(l), Math.abs(r));
      buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(l * 32767))), offset);
      buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(r * 32767))), offset + 2);
      offset += 4;
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buf);

    const rmsDb = 20 * Math.log10(Math.sqrt(sumSq / TOTAL_SAMPLES));
    return {
      path: outPath,
      durationSec: DURATION_SEC,
      sampleRate: SAMPLE_RATE,
      channels: numChannels,
      rmsDb: Number(rmsDb.toFixed(1)),
      peak: Number(finalPeak.toFixed(3)),
      sizeBytes: buf.length,
    };
  }
}

export function synthesizeAudio(outPath = DEFAULT_WAV_PATH) {
  const s = new StereoCanvas();

  // =========================================================================
  // SUBTLE WHIMSICAL STORYBOOK ACCOMPANIMENT (F Major pastoral warmth)
  // Soft breathing plucked harp & pizzicato pulse tying all 36s together
  // =========================================================================
  const gentleAccomp = [
    // Intro sunlit shimmer (00:00 -> fades out as rain arrives)
    { t: 0.05, m: 65, a: 0.08, p: -0.3 }, // F4
    { t: 0.25, m: 69, a: 0.07, p: 0.1 },  // A4
    { t: 0.50, m: 72, a: 0.065, p: 0.35 }, // C5
    { t: 0.80, m: 74, a: 0.045, p: -0.1 }, // D5
    // Gentle playful garden pulse during marble run (05:25 -> 29:40)
    { t: 5.30, m: 60, a: 0.055, p: -0.3 },
    { t: 5.85, m: 65, a: 0.055, p: 0.2 },
    { t: 6.40, m: 69, a: 0.06, p: -0.15 },
    { t: 6.95, m: 67, a: 0.05, p: 0.25 },
    { t: 8.80, m: 62, a: 0.055, p: -0.25 },
    { t: 9.35, m: 65, a: 0.055, p: 0.2 },
    { t: 10.05, m: 69, a: 0.05, p: 0.0 },
    { t: 14.00, m: 65, a: 0.06, p: -0.2 },
    { t: 14.55, m: 69, a: 0.06, p: 0.1 },
    { t: 15.10, m: 72, a: 0.06, p: 0.3 },
    { t: 15.70, m: 67, a: 0.055, p: -0.2 },
    { t: 23.35, m: 62, a: 0.055, p: -0.3 },
    { t: 23.95, m: 67, a: 0.055, p: 0.2 },
    { t: 24.55, m: 69, a: 0.05, p: 0.0 },
  ];
  for (const n of gentleAccomp) {
    s.addHarpNote(n.t, midiToHz(n.m), 1.1, n.a, n.p, 0.85);
  }

  // =========================================================================
  // 00:00–00:01.6: Warm sunny chord shimmer fading into gentle rain hiss & pitter-patter
  // Seamless cyclic wrap: starts at 34.1s -> wraps across 36.0s -> resolves cleanly at 01.35s!
  // =========================================================================
  const sunnyChord = [midiToHz(53), midiToHz(60), midiToHz(64), midiToHz(67), midiToHz(69), midiToHz(72)]; // Fmaj9
  s.addWarmPad(34.10, sunnyChord, 3.25, 0.145, 0.70, 1.35);

  // Subtle sunlit glockenspiel sparkle at 00:00.0..00:00.75
  s.addGlockenspiel(0.04, midiToHz(77), 1.3, 0.065, -0.35);
  s.addGlockenspiel(0.30, midiToHz(81), 1.2, 0.055, 0.35);
  s.addGlockenspiel(0.58, midiToHz(84), 1.1, 0.045, 0.0);

  // Gentle rain hiss bed synced to rainIntensity (00:00.55 -> 00:04.70)
  s.addFilteredNoise(0.55, 4.15, 2400, 1850, 1.1, 0.105, -0.25, 'rain');
  s.addFilteredNoise(0.65, 3.95, 4500, 3600, 1.4, 0.070, 0.25, 'rain');

  // Delicate rain pitter-patter droplets across stereo field (00:00.75 -> 00:04.25)
  for (let i = 0; i < 46; i++) {
    const t = 0.75 + (i / 46) * 3.50 + (s.rng() - 0.5) * 0.06;
    const pan = (s.rng() * 2 - 1) * 0.85;
    const f0 = 900 + s.rng() * 1400;
    s.addWaterPlop(t, f0, f0 * (1.35 + s.rng() * 0.5), 0.032 + s.rng() * 0.02, 0.030 + s.rng() * 0.032, pan);
  }

  // =========================================================================
  // 00:01.72–00:03.65: Swelling droplet tension + crisp glassy plop (2.35s) & falling whistle
  // =========================================================================
  // Swelling watery droplet bulge tension (1.72 -> 2.34s)
  s.addPitchGesture(
    1.72,
    0.64,
    (u) => 195 + 300 * Math.pow(u, 1.45),
    (u) => 0.10 * Math.sin(Math.PI * Math.min(1, u / 0.88)) * (1 - u * 0.12),
    0.0,
    0.15
  );
  // Crisp glassy droplet detachment PLOP at exact pinch-off t=2.35s!
  s.addWaterPlop(2.35, 320, 1450, 0.11, 0.34, 0.0);
  s.addGlockenspiel(2.36, midiToHz(86), 0.9, 0.11, 0.05);

  // Playful falling droplet whistle (2.40 -> 3.62s)
  s.addPitchGesture(
    2.40,
    1.20,
    (u) => 1240 * Math.pow(0.30, Math.pow(u, 1.25)),
    (u) => 0.10 * Math.sin(Math.PI * u),
    0.08,
    0.06
  );

  // =========================================================================
  // 00:03.65–00:08.55: Soft mossy toadstool boings, wooden roll past tulips, U-turn swoosh
  // =========================================================================
  // Toadstool 1 (3.65s) & Toadstool 2 (4.55s) spongy mossy boings!
  s.addBoing(3.65, 220, 0.30, 0.25);
  s.addMarimba(3.66, midiToHz(65), 0.42, 0.20, 0.25, 0.35);
  s.addBoing(4.55, 265, 0.26, -0.15);
  s.addMarimba(4.56, midiToHz(69), 0.40, 0.18, -0.15, 0.40);

  // Soft landing onto Tier 1 wooden track (5.25s) & rolling rattle past tulips (5.25 -> 7.45s)
  s.addWoodClick(5.25, 540, 0.24, 0.35);
  s.addWoodRoll(5.25, 2.22, 0.17, 0.4, -0.45, 1.0);

  // Soft tulip passing harp chimes (5.45 -> 7.25s)
  const tulipNotes = [72, 74, 76, 77, 79, 81];
  tulipNotes.forEach((m, idx) => {
    s.addHarpNote(5.45 + idx * 0.34, midiToHz(m), 0.55, 0.065, 0.25 - idx * 0.12, 0.9);
  });

  // Curved Tier 1 -> Tier 2 wooden 180° U-turn ramp swoosh (7.45 -> 8.55s)
  s.addWoodRoll(7.45, 1.12, 0.21, -0.55, -0.15, 1.35);
  s.addFilteredNoise(7.50, 1.00, 420, 1280, 2.4, 0.22, -0.4, 'bell');
  s.addPitchGesture(
    7.55,
    0.92,
    (u) => 360 + 240 * Math.sin(Math.PI * u),
    (u) => 0.085 * Math.sin(Math.PI * u),
    -0.35,
    0.12
  );

  // =========================================================================
  // 00:08.55–00:12.80: Tier 2 wood roll, fur rustle, playful fox yip/chirp & tail-flick whoosh
  // =========================================================================
  // Landing click & wooden roll past small orange mushrooms (8.55 -> 9.75s)
  s.addWoodClick(8.55, 460, 0.26, -0.35);
  s.addWoodRoll(8.56, 1.20, 0.18, -0.4, 0.1, 1.05);
  s.addMarimba(8.90, midiToHz(67), 0.35, 0.13, -0.25, 0.4);
  s.addMarimba(9.35, midiToHz(71), 0.35, 0.13, -0.05, 0.45);

  // Soft fluffy fox fur rustle & cushion dip as orb rolls onto tail (9.75 -> 10.95s)
  s.addFilteredNoise(9.75, 1.05, 1100, 620, 1.5, 0.19, 0.05, 'bell');
  s.addBoing(10.02, 165, 0.14, 0.05);

  // Playful waking fox yip/chirp (11.15s + quick double-chirp at 11.35s)
  s.addPitchGesture(
    11.14,
    0.20,
    (u) => 620 + 680 * Math.sin(Math.PI * Math.pow(u, 0.72)),
    (u) => 0.21 * Math.sin(Math.PI * u),
    0.15,
    0.35
  );
  s.addPitchGesture(
    11.34,
    0.16,
    (u) => 780 + 540 * Math.sin(Math.PI * Math.pow(u, 0.65)),
    (u) => 0.14 * Math.sin(Math.PI * u),
    0.18,
    0.30
  );

  // Springy fox tail-flick WHIP-WHOOSH catapult synced to exact launch t=11.35s!
  s.addFilteredNoise(11.34, 0.68, 300, 2150, 2.2, 0.32, 0.1, 'bell');
  s.addPitchGesture(
    11.35,
    0.58,
    (u) => 185 * Math.pow(4.8, Math.pow(u, 0.8)),
    (u) => 0.22 * Math.sin(Math.PI * Math.pow(u, 0.65)),
    0.1,
    0.22
  );

  // =========================================================================
  // 00:13.00–00:16.45: 3 ascending springy sunflower marimba/boing bounces, track roll & U-turn
  // =========================================================================
  const sunHits = [
    { t: 13.00, midi: 69, boingHz: 215, pan: 0.32 },  // A4
    { t: 13.30, midi: 72, boingHz: 260, pan: 0.05 },  // C5
    { t: 13.58, midi: 76, boingHz: 310, pan: -0.25 }, // E5
  ];
  for (const hit of sunHits) {
    s.addMarimba(hit.t, midiToHz(hit.midi), 0.55, 0.28, hit.pan, 0.55);
    s.addBoing(hit.t, hit.boingHz, 0.22, hit.pan);
    s.addHarpNote(hit.t + 0.015, midiToHz(hit.midi + 12), 0.6, 0.08, hit.pan, 1.0);
  }

  // Tier 3 track land (13.84s) & roll past daisies (13.84 -> 15.45s)
  s.addWoodClick(13.84, 580, 0.22, 0.25);
  s.addWoodRoll(13.84, 1.62, 0.17, 0.25, -0.5, 1.05);
  const daisyNotes = [74, 76, 77, 79, 81];
  daisyNotes.forEach((m, i) => {
    s.addHarpNote(14.02 + i * 0.27, midiToHz(m), 0.45, 0.075, 0.15 - i * 0.15, 0.95);
  });

  // Tier 3 -> Tier 4 curved wooden U-turn ramp swoosh (15.45 -> 16.45s)
  s.addWoodRoll(15.45, 1.00, 0.21, -0.55, -0.2, 1.35);
  s.addFilteredNoise(15.50, 0.92, 450, 1400, 2.3, 0.22, -0.45, 'bell');

  // =========================================================================
  // 00:16.45–00:20.72: Fern rustle, frog "GULP!" (17.66s), inflating balloon cheeks, "PTOOI!" spit (19.60s)
  // =========================================================================
  // Tier 4 fern uncurling leafy rustle + track roll (16.45 -> 17.45s)
  s.addWoodRoll(16.45, 0.98, 0.16, -0.45, 0.15, 1.0);
  s.addFilteredNoise(16.55, 1.05, 1600, 3400, 1.8, 0.17, -0.1, 'bell');
  s.addHarpNote(16.80, midiToHz(74), 0.6, 0.06, -0.2, 0.9);
  s.addHarpNote(17.15, midiToHz(77), 0.6, 0.06, 0.05, 0.9);

  // Comedic frog "GULP!" synced to exact swallow t=17.66s
  s.addPitchGesture(
    17.66,
    0.26,
    (u) => (u < 0.42 ? 560 - 410 * (u / 0.42) : 150 + 230 * ((u - 0.42) / 0.58)),
    (u) => 0.34 * Math.sin(Math.PI * u),
    0.22,
    0.35
  );
  s.addWaterPlop(17.78, 220, 620, 0.09, 0.25, 0.22);

  // Comedic inflating balloon cheek stretch + squinting strain (17.90 -> 19.48s)
  s.addPitchGesture(
    17.90,
    1.52,
    (u) => 150 * Math.pow(3.1, u) * (1 + 0.065 * Math.sin(TWO_PI * 8.0 * u)),
    (u) => 0.15 * Math.sin(Math.PI * Math.pow(u, 0.78)),
    0.2,
    0.45
  );
  s.addFilteredNoise(18.10, 1.30, 620, 1900, 6.0, 0.11, 0.2, 'rise');

  // EXPLOSIVE comical "PTOOI!" cork-pop spit launch synced to exact frogSpit t=19.60s!
  s.addPitchGesture(19.59, 0.10, (u) => 220 * Math.pow(0.35, u), (u) => 0.32 * (1 - u), 0.15, 0.25);
  s.addWaterPlop(19.60, 260, 1400, 0.085, 0.38, 0.15);
  s.addFilteredNoise(19.60, 0.24, 2400, 900, 1.6, 0.30, 0.1, 'decay');
  // Comical high sky-arc launch whistle (19.64 -> 20.70s)
  s.addPitchGesture(
    19.64,
    1.05,
    (u) => 480 + 800 * Math.sin(Math.PI * u),
    (u) => 0.14 * Math.sin(Math.PI * u),
    0.1,
    0.10
  );

  // =========================================================================
  // 00:20.72–00:24.62: Lush pond splash, fish breach snout boop, trestle clatter-slide
  // =========================================================================
  // Lush pond splash at exact pondSplashTime t=20.74s!
  s.addFilteredNoise(20.74, 0.72, 1800, 650, 1.0, 0.30, 0.18, 'decay');
  s.addFilteredNoise(20.76, 0.55, 4200, 1400, 1.3, 0.20, 0.22, 'decay');
  for (let b = 0; b < 16; b++) {
    const t = 20.78 + b * 0.055 + s.rng() * 0.04;
    const f0 = 320 + s.rng() * 520;
    s.addWaterPlop(t, f0, f0 * (1.7 + s.rng() * 0.8), 0.055 + s.rng() * 0.03, 0.10 + s.rng() * 0.08, 0.15 + (s.rng() - 0.5) * 0.45);
  }

  // Joyful breaching fish plop + cheerful snout boop synced to t=22.00s!
  s.addFilteredNoise(21.86, 0.35, 2200, 900, 1.3, 0.20, 0.12, 'decay');
  s.addWaterPlop(21.95, 290, 940, 0.10, 0.28, 0.10);
  s.addBoing(22.00, 335, 0.26, 0.08);
  s.addGlockenspiel(22.01, midiToHz(79), 0.9, 0.14, 0.08);

  // Fish dives back into pond with tail splash (22.85s) & orb lands on Tier 5 track (23.10s)
  s.addFilteredNoise(22.82, 0.48, 2500, 800, 1.2, 0.22, 0.16, 'decay');
  for (let b = 0; b < 7; b++) {
    const t = 22.86 + b * 0.058;
    const f0 = 380 + b * 65;
    s.addWaterPlop(t, f0, f0 * 1.9, 0.05, 0.09, 0.18 + (s.rng() - 0.5) * 0.3);
  }

  // Tier 5 track land (23.10s) + sweeping wooden trestle clatter-slide down to Tier 6 (23.10 -> 24.65s)
  s.addWoodClick(23.10, 520, 0.24, -0.08);
  s.addWoodRoll(23.10, 1.56, 0.22, -0.1, -0.5, 1.35);
  for (let k = 0; k < 7; k++) {
    const t = 23.60 + k * 0.145;
    s.addWoodClick(t, 920 - k * 55, 0.19, -0.15 - k * 0.06);
  }
  s.addFilteredNoise(23.65, 0.95, 600, 1500, 2.2, 0.16, -0.35, 'bell');

  // =========================================================================
  // 00:24.65–00:27.72: 5 sparkling ascending pentatonic bellflower chimes, dirt crumble & mole boop
  // =========================================================================
  s.addWoodRoll(24.65, 2.02, 0.13, -0.45, 0.25, 0.95);
  // 5 ascending F-major pentatonic bellflower glockenspiel chimes at EXACT bellHitTimes!
  const bellHits = [
    { t: 25.08, m: 77 }, // F5
    { t: 25.30, m: 79 }, // G5
    { t: 25.54, m: 81 }, // A5
    { t: 25.78, m: 84 }, // C6
    { t: 26.22, m: 86 }, // D6
  ];
  bellHits.forEach((b, idx) => {
    const pan = -0.45 + idx * 0.22;
    s.addGlockenspiel(b.t, midiToHz(b.m), 1.45, 0.22, pan);
    s.addHarpNote(b.t + 0.015, midiToHz(b.m - 12), 0.9, 0.09, pan, 1.0);
  });

  // Dirt crumble burst as whiskered mole erupts from mound (26.58 -> 27.08s)
  s.addFilteredNoise(26.58, 0.44, 760, 270, 1.2, 0.24, 0.22, 'decay');
  for (let c = 0; c < 8; c++) {
    s.addWoodClick(26.62 + c * 0.052 + s.rng() * 0.02, 260 + s.rng() * 340, 0.13, 0.2 + (s.rng() - 0.5) * 0.35);
  }
  // Cute mole squeaky pink-nose boop synced to exact mole boop t=26.98s!
  s.addPitchGesture(
    26.96,
    0.19,
    (u) => 1060 + 790 * Math.sin(Math.PI * Math.pow(u, 0.7)),
    (u) => 0.22 * Math.sin(Math.PI * u),
    0.22,
    0.15
  );
  s.addBoing(26.98, 365, 0.20, 0.22);

  // =========================================================================
  // 00:27.72–00:31.30: Spiraling snail shell xylophone glissando, latch gate click, drop whoosh
  // =========================================================================
  // Snail spiral shell resonant rattle + swirling 12-note xylophone glissando (27.72 -> 29.45s)
  s.addWoodRoll(27.72, 1.75, 0.17, 0.35, -0.35, 1.25);
  const snailScale = [86, 84, 81, 79, 77, 76, 74, 72, 74, 76, 77, 79];
  snailScale.forEach((m, idx) => {
    const t = 27.74 + idx * 0.142;
    const pan = Math.cos(idx * 1.05) * 0.48;
    s.addMarimba(t, midiToHz(m), 0.36, 0.20, pan, 0.72);
  });

  // Tier 7 rim roll (29.45 -> 30.54s) + crisp wooden latch pin click-clack (30.42s & 30.54s)
  s.addWoodRoll(29.45, 1.09, 0.19, -0.1, -0.45, 1.15);
  s.addWoodClick(30.42, 980, 0.30, -0.38);
  s.addWoodClick(30.54, 720, 0.26, -0.35);

  // Well spout drop whoosh into central well mossy dish (30.56 -> 31.26s)
  s.addFilteredNoise(30.56, 0.68, 1200, 320, 2.0, 0.18, -0.25, 'bell');
  s.addPitchGesture(
    30.58,
    0.66,
    (u) => 840 * Math.pow(0.28, Math.pow(u, 1.35)),
    (u) => 0.12 * Math.sin(Math.PI * u),
    -0.25,
    0.08
  );
  // Soft mossy seesaw dish cushion landing (31.26s) + spoked wooden pulley spin whirr (31.35 -> 31.76s)
  s.addBoing(31.26, 175, 0.16, -0.22);
  s.addFilteredNoise(31.35, 0.42, 620, 1450, 3.0, 0.14, 0.12, 'rise');

  // =========================================================================
  // 00:31.78–00:36.0: Heavy pumpkin THUD, catapult launch WHOOSH, 7-note ROYGBIV arpeggio, sunlit loop
  // =========================================================================
  // Heavy pumpkin THUD + seesaw slam synced to exact impact t=31.78s!
  s.addPitchGesture(31.77, 0.26, (u) => 118 * Math.pow(0.32, Math.pow(u, 0.65)), (u) => 0.44 * Math.exp(-u * 5.2), 0.15, 0.35);
  s.addWoodClick(31.78, 340, 0.36, 0.05);
  s.addWoodClick(31.84, 580, 0.28, -0.15);

  // Catapult vertical rainbow streak launch WHOOSH (31.80 -> 32.62s)
  s.addFilteredNoise(31.80, 0.80, 280, 3400, 2.0, 0.30, 0.0, 'bell');
  s.addPitchGesture(
    31.82,
    0.72,
    (u) => 220 * Math.pow(7.2, Math.pow(u, 0.85)),
    (u) => 0.18 * Math.sin(Math.PI * u),
    0.0,
    0.18
  );

  // Sparkling 7-note ascending ROYGBIV harp & glockenspiel arpeggio synced to cloudDotsProgress (32.65 -> 33.80s)
  const roygbivNotes = [65, 67, 69, 70, 72, 74, 76, 77]; // F4 G4 A4 Bb4 C5 D5 E5 F5
  roygbivNotes.forEach((m, idx) => {
    const t = 32.65 + idx * 0.162;
    const pan = -0.58 + (idx / (roygbivNotes.length - 1)) * 1.16;
    s.addGlockenspiel(t, midiToHz(m + 12), 1.8, 0.18, pan);
    s.addHarpNote(t, midiToHz(m), 1.9, 0.14, pan * 0.8, 1.1);
  });

  // Grand golden sunlit harp sweep as rainbow arch blooms (33.85 -> 35.15s) seamlessly looping into 00:00!
  const resolveHarp = [53, 60, 65, 69, 72, 76, 79, 81, 84];
  resolveHarp.forEach((m, idx) => {
    const t = 33.88 + idx * 0.115;
    const pan = -0.45 + (idx / (resolveHarp.length - 1)) * 0.9;
    s.addHarpNote(t, midiToHz(m), 2.2, 0.095, pan, 1.0);
  });

  // Cyclic studio warmth reverb + clean mastering
  s.applyCyclicReverb(0.24);
  return s.masterAndEncodeWav(outPath);
}

// Execute when run directly as CLI
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const info = synthesizeAudio(DEFAULT_WAV_PATH);
  console.log('[synth-audio] Synthesized procedural 36.0s soundtrack:', JSON.stringify(info));
}
