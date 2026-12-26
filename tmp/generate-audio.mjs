#!/usr/bin/env node
/**
 * tmp/generate-audio.mjs — deterministic procedural authoring helper for the
 * fifteen Aurora Slate audio artifacts (Sprint 3 Task 3, Implementation Part B).
 *
 * Zero npm dependencies: Node built-ins plus the host `ffmpeg` (libvorbis) for
 * OGG encoding and decode-back verification. Every value below is copied from
 * the locked manifest docs/audio-direction.md (§1–§4) and the pseudocode
 * blueprint Unit 4 synthesis rules; nothing here reopens a direction decision.
 *
 * Usage:
 *   node tmp/generate-audio.mjs
 *
 * Outputs:
 *   src/assets/sfx/*.wav   (10 files, 44.1 kHz mono 16-bit PCM, peak -3 dBFS)
 *   src/assets/music/*.ogg (5 files, 44.1 kHz stereo OGG Vorbis)
 *
 * The saved audio files are the deliverable; this helper is not a product file
 * (tmp/ is excluded from Prettier and ESLint).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SFX_DIR = join(ROOT, 'src', 'assets', 'sfx');
const MUSIC_DIR = join(ROOT, 'src', 'assets', 'music');
const BUILD_DIR = join(ROOT, 'tmp', 'audio-build');

// ---------------------------------------------------------------------------
// Locked manifest primitives (docs/audio-direction.md §1, §2, §3)
// ---------------------------------------------------------------------------
const SAMPLE_RATE = 44100;
const TARGET_PEAK_DBFS = -3;
const TARGET_PEAK_LINEAR = Math.pow(10, TARGET_PEAK_DBFS / 20);
const MAX_ENCODED_PEAK_DBFS = -1;
const MIN_RMS_DBFS = -60;

const GAMEPLAY_BPM = 96;
const GAMEPLAY_BARS = 32;
const BEATS_PER_BAR = 4;
const GAMEPLAY_DURATION_SEC = 80.0; // 32 bars * 2.5 s/bar
const TITLE_DURATION_SEC = 30.0;
const GAMEOVER_DURATION_SEC = 5.0;

const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32) — no Math.random, no Date.now anywhere
// ---------------------------------------------------------------------------
function createPrng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Small math helpers
// ---------------------------------------------------------------------------
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const dbToLinear = (db) => Math.pow(10, db / 20);
const linearToDb = (linear) => (linear > 0 ? 20 * Math.log10(linear) : -Infinity);

/** Raised-cosine 0..1 ramp; 0 at t<=0, 1 at t>=1. */
function smoothRamp(t) {
  const x = clamp(t, 0, 1);
  return 0.5 - 0.5 * Math.cos(Math.PI * x);
}

/** Seconds -> whole samples at the locked 44.1 kHz rate. */
const secToSamples = (sec) => Math.round(sec * SAMPLE_RATE);

/** Milliseconds -> whole samples at the locked 44.1 kHz rate. */
const msToSamples = (ms) => Math.round((ms / 1000) * SAMPLE_RATE);

// ---------------------------------------------------------------------------
// RBJ biquad filter (lowpass / highpass / bandpass)
// ---------------------------------------------------------------------------
class Biquad {
  constructor(type, cutoffHz, q) {
    this.type = type;
    this.q = q;
    this.b0 = 1;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = 0;
    this.a2 = 0;
    this.x1 = 0;
    this.x2 = 0;
    this.y1 = 0;
    this.y2 = 0;
    this.setParams(cutoffHz, q);
  }

  setParams(cutoffHz, q = this.q) {
    this.q = q;
    const w0 = (TWO_PI * clamp(cutoffHz, 10, SAMPLE_RATE * 0.45)) / SAMPLE_RATE;
    const cos = Math.cos(w0);
    const sin = Math.sin(w0);
    const alpha = sin / (2 * q);
    let b0;
    let b1;
    let b2;
    let a0;
    let a1;
    let a2;
    if (this.type === 'lowpass') {
      b0 = (1 - cos) / 2;
      b1 = 1 - cos;
      b2 = (1 - cos) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
    } else if (this.type === 'highpass') {
      b0 = (1 + cos) / 2;
      b1 = -(1 + cos);
      b2 = (1 + cos) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
    } else {
      // Bandpass, constant 0 dB peak gain.
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
  }

  process(x) {
    const y =
      this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Filter a mono buffer with a fixed biquad; returns a new buffer. */
function applyBiquad(samples, type, cutoffHz, q) {
  const filter = new Biquad(type, cutoffHz, q);
  const out = new Float64Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    out[i] = filter.process(samples[i]);
  }
  return out;
}

/**
 * Filter a periodic (loop-length) buffer with a fixed biquad. The first pass
 * warms the filter state up to the periodic steady state; the second pass is
 * the returned output, so the loop seam carries no filter-state discontinuity.
 */
function applyBiquadCircular(samples, type, cutoffHz, q) {
  const filter = new Biquad(type, cutoffHz, q);
  for (let i = 0; i < samples.length; i += 1) {
    filter.process(samples[i]);
  }
  const out = new Float64Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    out[i] = filter.process(samples[i]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Buffer helpers
// ---------------------------------------------------------------------------
/** Allocate `channels` silent buffers of `frames` samples. */
function createChannels(channels, frames) {
  const out = [];
  for (let c = 0; c < channels; c += 1) {
    out.push(new Float64Array(frames));
  }
  return out;
}

/** Peak and RMS across every channel, in linear amplitude. */
function measure(channels) {
  let peak = 0;
  let sumSquares = 0;
  let count = 0;
  for (const data of channels) {
    for (let i = 0; i < data.length; i += 1) {
      const v = data[i];
      const abs = v < 0 ? -v : v;
      if (abs > peak) {
        peak = abs;
      }
      sumSquares += v * v;
    }
    count += data.length;
  }
  return { peak, rms: count > 0 ? Math.sqrt(sumSquares / count) : 0 };
}

/** Scale every channel in place so the absolute peak equals `targetLinear`. */
function normalizePeak(channels, targetLinear) {
  const { peak } = measure(channels);
  if (peak > 0) {
    const scale = targetLinear / peak;
    for (const data of channels) {
      for (let i = 0; i < data.length; i += 1) {
        data[i] *= scale;
      }
    }
  }
  return peak;
}

/** Raised-cosine fade to exact zero over the final `fadeMs` of every channel. */
function applyTailFade(channels, fadeMs) {
  const fadeSamples = Math.min(msToSamples(fadeMs), channels[0].length);
  if (fadeSamples <= 0) {
    return;
  }
  const start = channels[0].length - fadeSamples;
  for (const data of channels) {
    for (let i = 0; i < fadeSamples; i += 1) {
      data[start + i] *= 1 - smoothRamp((i + 1) / fadeSamples);
    }
  }
}

/** Raised-cosine fade in over the first `fadeMs` of every channel. */
function applyHeadFade(channels, fadeMs) {
  const fadeSamples = Math.min(msToSamples(fadeMs), channels[0].length);
  for (const data of channels) {
    for (let i = 0; i < fadeSamples; i += 1) {
      data[i] *= smoothRamp(i / fadeSamples);
    }
  }
}

// ---------------------------------------------------------------------------
// WAV PCM16 writer / reader
// ---------------------------------------------------------------------------
/** Write interleaved 16-bit little-endian PCM WAV from float channels. */
function writeWavPcm16(filePath, channels, sampleRate) {
  const channelCount = channels.length;
  const frames = channels[0].length;
  const dataBytes = frames * channelCount * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM fmt chunk size
  buffer.writeUInt16LE(1, 20); // format tag: PCM
  buffer.writeUInt16LE(channelCount, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channelCount * 2, 28); // byte rate
  buffer.writeUInt16LE(channelCount * 2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channelCount; c += 1) {
      const v = clamp(channels[c][i], -1, 1);
      // Asymmetric-safe quantization: round to nearest, clamp to int16 range.
      const q = clamp(Math.round(v * 32767), -32768, 32767);
      buffer.writeInt16LE(q, offset);
      offset += 2;
    }
  }
  writeFileSync(filePath, buffer);
  return buffer.length;
}

/** Read a PCM16 WAV back into float channels plus its header facts. */
function readWavPcm16(filePath) {
  const buffer = readFileSync(filePath);
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`Not a RIFF/WAVE file: ${filePath}`);
  }
  const formatTag = buffer.readUInt16LE(20);
  const channelCount = buffer.readUInt16LE(22);
  const sampleRate = buffer.readUInt32LE(24);
  const bitDepth = buffer.readUInt16LE(34);
  const dataBytes = buffer.readUInt32LE(40);
  const frames = dataBytes / (channelCount * (bitDepth / 8));
  const channels = createChannels(channelCount, frames);
  let offset = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channelCount; c += 1) {
      channels[c][i] = buffer.readInt16LE(offset) / 32767;
      offset += 2;
    }
  }
  return { formatTag, channelCount, sampleRate, bitDepth, frames, channels, byteLength: buffer.length };
}

// ---------------------------------------------------------------------------
// ffmpeg: OGG Vorbis encode + decode-back verification
// ---------------------------------------------------------------------------
function runFfmpeg(args, maxBuffer) {
  const result = spawnSync('ffmpeg', args, {
    encoding: 'buffer',
    maxBuffer: maxBuffer ?? 16 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) {
    throw new Error(`ffmpeg failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const stderr = result.stderr ? result.stderr.toString('utf8') : '';
    throw new Error(`ffmpeg exited ${result.status}: ${stderr.trim()}`);
  }
  return result;
}

/** Encode a stereo 44.1 kHz PCM16 WAV to OGG Vorbis (libvorbis, -q:a 5). */
function encodeOggVorbis(tempWavPath, outOggPath) {
  runFfmpeg([
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    tempWavPath,
    '-c:a',
    'libvorbis',
    '-q:a',
    '5',
    '-ar',
    String(SAMPLE_RATE),
    '-ac',
    '2',
    // Bitexact mode pins the Ogg stream serial and drops encoder version
    // metadata, so re-running the helper reproduces byte-identical files.
    '-fflags',
    '+bitexact',
    '-flags:a',
    '+bitexact',
    outOggPath,
  ]);
}

/** Decode an OGG file back to float channels at 44.1 kHz for verification. */
function decodeOggToChannels(oggPath, channelCount) {
  const result = runFfmpeg(
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      oggPath,
      '-f',
      'f32le',
      '-acodec',
      'pcm_f32le',
      '-ar',
      String(SAMPLE_RATE),
      '-ac',
      String(channelCount),
      'pipe:1',
    ],
    512 * 1024 * 1024,
  );
  const raw = result.stdout;
  const frames = Math.floor(raw.length / (4 * channelCount));
  const channels = createChannels(channelCount, frames);
  let offset = 0;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channelCount; c += 1) {
      channels[c][i] = raw.readFloatLE(offset);
      offset += 4;
    }
  }
  return { channels, frames };
}

/** ffprobe one file and return its container/codec/rate/channel/duration facts. */
function probeFile(filePath) {
  const result = spawnSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=format_name,duration:stream=codec_name,sample_rate,channels,bits_per_sample',
      '-of',
      'json',
      filePath,
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  if (result.error) {
    throw new Error(`ffprobe failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`ffprobe exited ${result.status}: ${(result.stderr ?? '').trim()}`);
  }
  const parsed = JSON.parse(result.stdout);
  const stream = parsed.streams[0];
  return {
    format: parsed.format.format_name,
    durationSec: Number(parsed.format.duration),
    codec: stream.codec_name,
    sampleRate: Number(stream.sample_rate),
    channels: Number(stream.channels),
    bitsPerSample: stream.bits_per_sample ? Number(stream.bits_per_sample) : null,
  };
}

// ---------------------------------------------------------------------------
// Loop-seam measurement
// ---------------------------------------------------------------------------
/**
 * Measure loop-seam continuity on a decoded loop: the step across the seam
 * (last sample -> first sample) compared with the file's own adjacent-sample
 * step distribution, plus head/tail RMS to prove the seam carries no gap.
 */
function measureSeam(channels) {
  let seamDelta = 0;
  let sumDeltaSquares = 0;
  let deltaCount = 0;
  let headSquares = 0;
  let tailSquares = 0;
  const window = msToSamples(50);
  for (const data of channels) {
    const n = data.length;
    const seam = Math.abs(data[0] - data[n - 1]);
    if (seam > seamDelta) {
      seamDelta = seam;
    }
    for (let i = 1; i < n; i += 1) {
      const d = data[i] - data[i - 1];
      sumDeltaSquares += d * d;
      deltaCount += 1;
    }
    for (let i = 0; i < window; i += 1) {
      headSquares += data[i] * data[i];
      tailSquares += data[n - 1 - i] * data[n - 1 - i];
    }
  }
  const typicalDelta = deltaCount > 0 ? Math.sqrt(sumDeltaSquares / deltaCount) : 0;
  const headRms = Math.sqrt(headSquares / (window * channels.length));
  const tailRms = Math.sqrt(tailSquares / (window * channels.length));
  return { seamDelta, typicalDelta, headRms, tailRms };
}

// ---------------------------------------------------------------------------
// Summary table
// ---------------------------------------------------------------------------
const summaryRows = [];

function recordRow(row) {
  summaryRows.push(row);
}

function printSummary() {
  const header = [
    'file'.padEnd(46),
    'fmt'.padEnd(11),
    'ch'.padEnd(3),
    'rate'.padEnd(6),
    'dur(s)'.padEnd(9),
    'peak dBFS'.padEnd(10),
    'rms dBFS'.padEnd(10),
    'note',
  ].join(' ');
  console.log(header);
  console.log('-'.repeat(header.length + 24));
  for (const row of summaryRows) {
    console.log(
      [
        row.file.padEnd(46),
        row.format.padEnd(11),
        String(row.channels).padEnd(3),
        String(row.sampleRate).padEnd(6),
        row.durationSec.toFixed(4).padEnd(9),
        row.peakDbfs.toFixed(2).padEnd(10),
        row.rmsDbfs.toFixed(2).padEnd(10),
        row.note ?? '',
      ].join(' '),
    );
  }
}

// ---------------------------------------------------------------------------
// SFX synthesis (docs/audio-direction.md §2)
// ---------------------------------------------------------------------------
/** Raised-cosine attack followed by an exponential decay (time constant `decayMs`). */
function attackDecayEnv(tSec, attackMs, decayMs) {
  if (tSec < 0) {
    return 0;
  }
  const attackSec = attackMs / 1000;
  const attack = attackSec > 0 ? smoothRamp(tSec / attackSec) : 1;
  return attack * Math.exp(-tSec / (decayMs / 1000));
}

/** Deterministic white noise in [-1, 1). */
function whiteNoise(frames, seed) {
  const rng = createPrng(seed);
  const out = new Float64Array(frames);
  for (let i = 0; i < frames; i += 1) {
    out[i] = rng() * 2 - 1;
  }
  return out;
}

/** Scale a buffer in place to a target peak; returns the buffer. */
function scaleToPeak(samples, targetPeak) {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = samples[i] < 0 ? -samples[i] : samples[i];
    if (abs > peak) {
      peak = abs;
    }
  }
  if (peak > 0) {
    const scale = targetPeak / peak;
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] *= scale;
    }
  }
  return samples;
}

/** 1. placement — soft glass-on-glass tap: 2.2 kHz ping + band-passed noise click. */
function synthPlacement() {
  const frames = msToSamples(140);
  const out = new Float64Array(frames);
  const click = applyBiquad(whiteNoise(frames, 0x51a1), 'bandpass', 3000, 2);
  scaleToPeak(click, 1);
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    const ping = Math.sin(TWO_PI * 2200 * t) * attackDecayEnv(t, 6, 40);
    // A faint octave partial gives the tap its frosted-glass sheen.
    const sheen = Math.sin(TWO_PI * 4400 * t) * attackDecayEnv(t, 4, 18) * 0.12;
    const clickEnv = attackDecayEnv(t, 1, 12);
    out[i] = ping * 0.9 + sheen + click[i] * clickEnv * 0.45;
  }
  return [out];
}

/** 2. perfect — bright bell chime: 1.76 kHz + 2.64 kHz fifth, 8 ms attack, 260 ms decay, shimmer tail. */
function synthPerfect() {
  const frames = msToSamples(320);
  const out = new Float64Array(frames);
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = attackDecayEnv(t, 8, 260);
    const fifth = Math.sin(TWO_PI * 1760 * t) * 0.62 + Math.sin(TWO_PI * 2640 * t) * 0.46;
    // Shimmer tail: two slightly detuned 3520 Hz voices beat slowly, delayed 25 ms.
    const ts = t - 0.025;
    let shimmer = 0;
    if (ts > 0) {
      const senv = attackDecayEnv(ts, 18, 110);
      shimmer = (Math.sin(TWO_PI * 3520 * ts) + Math.sin(TWO_PI * 3527 * ts)) * 0.5 * senv * 0.22;
    }
    out[i] = fifth * env + shimmer;
  }
  return [out];
}

/** 3. slice — short glass shear: high-passed noise sweep 6 kHz -> 2.5 kHz over 120 ms. */
function synthSlice() {
  const frames = msToSamples(200);
  const out = new Float64Array(frames);
  const noise = whiteNoise(frames, 0x51ce);
  const highpass = new Biquad('highpass', 6000, 0.9);
  const glass = new Biquad('bandpass', 6000, 4);
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    if (i % 16 === 0) {
      const sweepT = clamp(t / 0.12, 0, 1);
      const cutoff = 6000 * Math.pow(2500 / 6000, sweepT);
      highpass.setParams(cutoff, 0.9);
      glass.setParams(cutoff, 4);
    }
    const env = attackDecayEnv(t, 4, 55);
    const n = noise[i];
    out[i] = (highpass.process(n) + glass.process(n) * 0.5) * env;
  }
  return [out];
}

/** 4. overhangFall — descending whoosh: band-passed noise sweep 1.8 kHz -> 300 Hz over 320 ms + 180 Hz thud. */
function synthOverhangFall() {
  const frames = msToSamples(420);
  const out = new Float64Array(frames);
  const noise = whiteNoise(frames, 0x0fa11);
  const bandpass = new Biquad('bandpass', 1800, 1.1);
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    if (i % 16 === 0) {
      const sweepT = clamp(t / 0.32, 0, 1);
      bandpass.setParams(1800 * Math.pow(300 / 1800, sweepT), 1.1);
    }
    const whooshEnv = attackDecayEnv(t, 18, 150) * smoothRamp((0.37 - t) / 0.05);
    let thud = 0;
    const tt = t - 0.31;
    if (tt >= 0) {
      thud = Math.sin(TWO_PI * 180 * tt) * attackDecayEnv(tt, 8, 55) * 0.85;
    }
    out[i] = bandpass.process(noise[i]) * whooshEnv * 1.6 + thud;
  }
  return [out];
}

/** 5. comboMilestone — rising arpeggio: 880 / 1320 / 1760 Hz bells staggered 90 ms, 200 ms decay each. */
function synthComboMilestone() {
  const frames = msToSamples(520);
  const out = new Float64Array(frames);
  const notes = [
    { freq: 880, startMs: 0 },
    { freq: 1320, startMs: 90 },
    { freq: 1760, startMs: 180 },
  ];
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    let sum = 0;
    for (const note of notes) {
      const tt = t - note.startMs / 1000;
      if (tt < 0) {
        continue;
      }
      const env = attackDecayEnv(tt, 6, 200);
      const bell =
        Math.sin(TWO_PI * note.freq * tt) * 0.62 +
        Math.sin(TWO_PI * note.freq * 2 * tt) * 0.16 +
        Math.sin(TWO_PI * note.freq * 3 * tt) * 0.06;
      sum += bell * env;
    }
    out[i] = sum;
  }
  return [out];
}

/** 6. miss — dull shatter: 400 Hz low-passed noise burst + 110 Hz damped sine thump. */
function synthMiss() {
  const frames = msToSamples(450);
  const out = new Float64Array(frames);
  const lowNoise = scaleToPeak(applyBiquad(whiteNoise(frames, 0x3155), 'lowpass', 400, 0.7), 1);
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = attackDecayEnv(t, 5, 380);
    const thump = Math.sin(TWO_PI * 110 * t) * 0.95;
    out[i] = (thump + lowNoise[i] * 0.55) * env;
  }
  return [out];
}

/** 7. gameOver — falling two-note cadence: 440 Hz (0-300 ms) then 330 Hz (300-800 ms) + low-passed tail. */
function synthGameOver() {
  const frames = msToSamples(900);
  const out = new Float64Array(frames);
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    let v = 0;
    if (t < 0.3) {
      const env = attackDecayEnv(t, 14, 400) * smoothRamp((0.3 - t) / 0.04);
      v += (Math.sin(TWO_PI * 440 * t) * 0.8 + Math.sin(TWO_PI * 880 * t) * 0.18) * env;
    }
    const t2 = t - 0.3;
    if (t2 >= 0) {
      const env = attackDecayEnv(t2, 14, 600) * smoothRamp((0.5 - t2) / 0.1);
      v += (Math.sin(TWO_PI * 330 * t2) * 0.85 + Math.sin(TWO_PI * 660 * t2) * 0.16) * env;
    }
    out[i] = v;
  }
  return [applyBiquad(out, 'lowpass', 1600, 0.7)];
}

/** 8. uiStart — crisp click: 1.2 kHz sine blip, 3 ms attack, 60 ms decay. */
function synthUiStart() {
  const frames = msToSamples(120);
  const out = new Float64Array(frames);
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    out[i] = Math.sin(TWO_PI * 1200 * t) * attackDecayEnv(t, 3, 60);
  }
  return [out];
}

/** 9. uiRestart — rising click: 1.2 kHz -> 1.8 kHz sine glide over 80 ms, 3 ms attack. */
function synthUiRestart() {
  const frames = msToSamples(160);
  const out = new Float64Array(frames);
  let phase = 0;
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    const glideT = clamp(t / 0.08, 0, 1);
    const freq = 1200 * Math.pow(1800 / 1200, glideT);
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    out[i] = Math.sin(phase) * attackDecayEnv(t, 3, 60);
  }
  return [out];
}

/** 10. muteToggle — short tick: 2.0 kHz sine blip, 2 ms attack, 40 ms decay. */
function synthMuteToggle() {
  const frames = msToSamples(100);
  const out = new Float64Array(frames);
  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    out[i] = Math.sin(TWO_PI * 2000 * t) * attackDecayEnv(t, 2, 40);
  }
  return [out];
}

/** The ten locked SFX rows in manifest order (docs/audio-direction.md §2). */
const SFX_SPECS = [
  { file: 'placement.wav', durationMs: 140, synth: synthPlacement },
  { file: 'perfect.wav', durationMs: 320, synth: synthPerfect },
  { file: 'slice.wav', durationMs: 200, synth: synthSlice },
  { file: 'overhang-fall.wav', durationMs: 420, synth: synthOverhangFall },
  { file: 'combo-milestone.wav', durationMs: 520, synth: synthComboMilestone },
  { file: 'miss.wav', durationMs: 450, synth: synthMiss },
  { file: 'game-over.wav', durationMs: 900, synth: synthGameOver },
  { file: 'ui-start.wav', durationMs: 120, synth: synthUiStart },
  { file: 'ui-restart.wav', durationMs: 160, synth: synthUiRestart },
  { file: 'mute-toggle.wav', durationMs: 100, synth: synthMuteToggle },
];

/** First sample index whose magnitude reaches `threshold` (onset measurement). */
function findOnsetIndex(samples, threshold) {
  for (let i = 0; i < samples.length; i += 1) {
    if (Math.abs(samples[i]) >= threshold) {
      return i;
    }
  }
  return -1;
}

function generateAllSfx() {
  for (const spec of SFX_SPECS) {
    const channels = spec.synth();
    const expectedFrames = msToSamples(spec.durationMs);
    if (channels.length !== 1 || channels[0].length !== expectedFrames) {
      throw new Error(
        `SFX ${spec.file}: expected 1 channel of ${expectedFrames} frames, got ${channels.length} x ${channels[0].length}`,
      );
    }
    // Normalize to -3 dBFS, fade the final 2 ms to exact zero, then re-normalize so
    // the peak target holds exactly after the fade.
    normalizePeak(channels, TARGET_PEAK_LINEAR);
    applyTailFade(channels, 2);
    normalizePeak(channels, TARGET_PEAK_LINEAR);

    const outPath = join(SFX_DIR, spec.file);
    writeWavPcm16(outPath, channels, SAMPLE_RATE);

    // Read the written file back and verify the header and measured levels.
    const readBack = readWavPcm16(outPath);
    if (readBack.formatTag !== 1 || readBack.channelCount !== 1 || readBack.sampleRate !== SAMPLE_RATE || readBack.bitDepth !== 16) {
      throw new Error(`SFX ${spec.file}: unexpected WAV header ${JSON.stringify(readBack)}`);
    }
    if (readBack.frames !== expectedFrames) {
      throw new Error(`SFX ${spec.file}: expected ${expectedFrames} frames, read ${readBack.frames}`);
    }
    const stats = measure(readBack.channels);
    const peakDbfs = linearToDb(stats.peak);
    const rmsDbfs = linearToDb(stats.rms);
    if (Math.abs(peakDbfs - TARGET_PEAK_DBFS) > 0.1) {
      throw new Error(`SFX ${spec.file}: peak ${peakDbfs.toFixed(2)} dBFS is not within 0.1 dB of ${TARGET_PEAK_DBFS}`);
    }
    if (peakDbfs > MAX_ENCODED_PEAK_DBFS) {
      throw new Error(`SFX ${spec.file}: peak ${peakDbfs.toFixed(2)} dBFS exceeds ${MAX_ENCODED_PEAK_DBFS} dBFS`);
    }
    if (rmsDbfs < MIN_RMS_DBFS) {
      throw new Error(`SFX ${spec.file}: RMS ${rmsDbfs.toFixed(2)} dBFS is below ${MIN_RMS_DBFS} dBFS (silent)`);
    }
    const onsetIndex = findOnsetIndex(readBack.channels[0], 0.005);
    const onsetMs = onsetIndex < 0 ? Infinity : (onsetIndex / SAMPLE_RATE) * 1000;
    if (onsetMs > 20) {
      throw new Error(`SFX ${spec.file}: onset ${onsetMs.toFixed(2)} ms exceeds the 20 ms limit`);
    }
    const tailAbs = Math.abs(readBack.channels[0][readBack.frames - 1]);
    if (tailAbs > 0.001) {
      throw new Error(`SFX ${spec.file}: tail sample ${tailAbs} is not faded to zero`);
    }

    recordRow({
      file: `src/assets/sfx/${spec.file}`,
      format: 'WAV PCM16',
      channels: 1,
      sampleRate: SAMPLE_RATE,
      durationSec: readBack.frames / SAMPLE_RATE,
      peakDbfs,
      rmsDbfs,
      note: `onset ${onsetMs.toFixed(2)} ms`,
    });
  }
}

// ---------------------------------------------------------------------------
// Music synthesis (docs/audio-direction.md §3)
// ---------------------------------------------------------------------------
const BEAT_SEC = 60 / GAMEPLAY_BPM; // 0.625 s at 96 BPM
const BEAT_SAMPLES = BEAT_SEC * SAMPLE_RATE; // 27562.5 samples (rounded per event)
const BAR_SEC = BEAT_SEC * BEATS_PER_BAR; // 2.5 s
const BAR_SAMPLES = BAR_SEC * SAMPLE_RATE; // 110250 samples exactly
const GAMEPLAY_FRAMES = Math.round(GAMEPLAY_DURATION_SEC * SAMPLE_RATE); // 3,528,000
const TITLE_FRAMES = Math.round(TITLE_DURATION_SEC * SAMPLE_RATE); // 1,323,000
const GAMEOVER_FRAMES = Math.round(GAMEOVER_DURATION_SEC * SAMPLE_RATE); // 220,500

/**
 * D-minor chord cycle shared by every music cue (docs/audio-direction.md §3.2
 * MUSIC_KEY = "D minor"). Each entry carries a sub-bass root and the chord tones
 * used by the pad, arpeggio, and upper pad voices.
 */
const CHORD_CYCLE = [
  { name: 'Dm9', root: 73.42, tones: [146.83, 174.61, 220.0, 261.63, 329.63] },
  { name: 'Bbmaj7', root: 58.27, tones: [116.54, 146.83, 174.61, 220.0] },
  { name: 'Gm7', root: 49.0, tones: [98.0, 116.54, 146.83, 174.61] },
  { name: 'A7sus4', root: 55.0, tones: [110.0, 146.83, 164.81, 196.0] },
];

/** Reusable stereo sample pair so voice renderers allocate nothing per sample. */
function createStereoOut() {
  return { l: 0, r: 0 };
}

/**
 * Add one voice into a stereo buffer. When `circular` is true the write index
 * wraps modulo the buffer length, so a note that crosses the end of the loop
 * continues at sample 0 — the loop seam is then mathematically continuous.
 */
function addVoice(channels, startSample, lengthSamples, circular, render) {
  const frames = channels[0].length;
  const left = channels[0];
  const right = channels[1];
  const out = createStereoOut();
  for (let i = 0; i < lengthSamples; i += 1) {
    let idx = startSample + i;
    if (circular) {
      idx %= frames;
      if (idx < 0) {
        idx += frames;
      }
    } else if (idx < 0 || idx >= frames) {
      continue;
    }
    const t = i / SAMPLE_RATE;
    render(t, out);
    left[idx] += out.l;
    right[idx] += out.r;
  }
}

/** Soft detuned pad voice: sine plus two gentle harmonics, stereo-detuned. */
function addPadVoice(channels, startSample, lengthSamples, freq, amp, circular, detuneCents, attackSec, releaseSec) {
  const detune = Math.pow(2, detuneCents / 1200);
  const fL = freq * detune;
  const fR = freq / detune;
  const totalSec = lengthSamples / SAMPLE_RATE;
  addVoice(channels, startSample, lengthSamples, circular, (t, out) => {
    const env = smoothRamp(t / attackSec) * smoothRamp((totalSec - t) / releaseSec);
    const l =
      Math.sin(TWO_PI * fL * t) + 0.28 * Math.sin(TWO_PI * fL * 2 * t) + 0.1 * Math.sin(TWO_PI * fL * 3 * t);
    const r =
      Math.sin(TWO_PI * fR * t) + 0.28 * Math.sin(TWO_PI * fR * 2 * t) + 0.1 * Math.sin(TWO_PI * fR * 3 * t);
    out.l = l * env * amp;
    out.r = r * env * amp;
  });
}

/** Warm sub-bass voice: root sine plus a soft octave for small-speaker audibility. */
function addSubVoice(channels, startSample, lengthSamples, freq, amp, circular, attackSec, releaseSec) {
  const totalSec = lengthSamples / SAMPLE_RATE;
  addVoice(channels, startSample, lengthSamples, circular, (t, out) => {
    const env = smoothRamp(t / attackSec) * smoothRamp((totalSec - t) / releaseSec);
    // Slow breathing at the bar rate keeps the sub from sounding static.
    const breath = 0.82 + 0.18 * Math.sin(TWO_PI * (t / BAR_SEC));
    const v = (Math.sin(TWO_PI * freq * t) + 0.22 * Math.sin(TWO_PI * freq * 2 * t)) * env * breath * amp;
    out.l = v;
    out.r = v;
  });
}

/** Crystalline bell voice: fundamental plus two inharmonic-leaning partials. */
function addBellVoice(channels, startSample, lengthSamples, freq, amp, circular, attackMs, decayMs, pan) {
  const attackSec = attackMs / 1000;
  const decaySec = decayMs / 1000;
  const leftGain = Math.cos((pan + 1) * 0.25 * Math.PI);
  const rightGain = Math.sin((pan + 1) * 0.25 * Math.PI);
  addVoice(channels, startSample, lengthSamples, circular, (t, out) => {
    const env = smoothRamp(t / attackSec) * Math.exp(-t / decaySec);
    const v =
      (Math.sin(TWO_PI * freq * t) * 0.62 +
        Math.sin(TWO_PI * freq * 2 * t) * 0.2 +
        Math.sin(TWO_PI * freq * 3 * t) * 0.08) *
      env *
      amp;
    out.l = v * leftGain;
    out.r = v * rightGain;
  });
}

/** Soft glass-tick percussion: high-passed noise transient plus a short high ping. */
function addGlassTick(channels, startSample, circular, amp, pan, seed) {
  const lengthSamples = msToSamples(70);
  const noise = whiteNoise(lengthSamples, seed);
  const highpass = new Biquad('highpass', 5200, 0.9);
  const leftGain = Math.cos((pan + 1) * 0.25 * Math.PI);
  const rightGain = Math.sin((pan + 1) * 0.25 * Math.PI);
  addVoice(channels, startSample, lengthSamples, circular, (t, out) => {
    const i = Math.round(t * SAMPLE_RATE);
    const env = attackDecayEnv(t, 1.5, 22);
    const ping = Math.sin(TWO_PI * 3200 * t) * 0.5;
    const v = (highpass.process(noise[i] ?? 0) * 0.9 + ping) * env * amp;
    out.l = v * leftGain;
    out.r = v * rightGain;
  });
}

/** Light damped kick: a short downward sine sweep with a soft click. */
function addKick(channels, startSample, circular, amp) {
  const lengthSamples = msToSamples(220);
  let phase = 0;
  addVoice(channels, startSample, lengthSamples, circular, (t, out) => {
    const sweep = 120 * Math.pow(48 / 120, clamp(t / 0.09, 0, 1));
    phase += (TWO_PI * sweep) / SAMPLE_RATE;
    const env = attackDecayEnv(t, 3, 70);
    const v = Math.sin(phase) * env * amp;
    out.l = v;
    out.r = v;
  });
}

/** Chord index for a bar within the 32-bar gameplay grid (8 bars per chord). */
const chordForBar = (bar) => CHORD_CYCLE[Math.floor(bar / 8) % CHORD_CYCLE.length];

/** Render the gameplay base stem: airy detuned pad + warm sub bass, 32 bars. */
function synthGameplayBase() {
  const channels = createChannels(2, GAMEPLAY_FRAMES);
  const chordBars = 8;
  const chordFrames = chordBars * BAR_SAMPLES;
  const overlapSec = 1.6;
  for (let c = 0; c < CHORD_CYCLE.length; c += 1) {
    const chord = CHORD_CYCLE[c];
    const startSample = c * chordFrames;
    const lengthSamples = chordFrames + secToSamples(overlapSec);
    // Pad: every chord tone plus an octave-up air voice, stereo-detuned.
    for (let n = 0; n < chord.tones.length; n += 1) {
      const freq = chord.tones[n];
      const amp = 0.16 - n * 0.012;
      addPadVoice(channels, startSample, lengthSamples, freq, amp, true, 4 + n, 1.6, 1.6);
      addPadVoice(channels, startSample, lengthSamples, freq * 2, amp * 0.34, true, 7 + n, 1.9, 1.9);
    }
    // Sub bass: sustained root with a soft octave.
    addSubVoice(channels, startSample, lengthSamples, chord.root, 0.42, true, 0.9, 1.4);
  }
  return channels;
}

/** Render the gameplay percussion stem: glass-tick 8ths/16ths + light kick on the 96 BPM grid. */
function synthGameplayPercussion() {
  const channels = createChannels(2, GAMEPLAY_FRAMES);
  const totalBars = GAMEPLAY_BARS;
  const sixteenth = BEAT_SAMPLES / 4;
  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = Math.round(bar * BAR_SAMPLES);
    // Light kick on beats 1 and 3.
    addKick(channels, barStart, true, 0.5);
    addKick(channels, Math.round(barStart + 2 * BEAT_SAMPLES), true, 0.42);
    // Glass ticks: accented 8ths plus quiet 16th ghosts.
    for (let step = 0; step < 16; step += 1) {
      const at = Math.round(barStart + step * sixteenth);
      const isEighth = step % 2 === 0;
      const isAccent = step % 4 === 0;
      if (isEighth) {
        const amp = isAccent ? 0.34 : 0.2;
        const pan = step % 8 === 0 ? -0.35 : 0.35;
        addGlassTick(channels, at, true, amp, pan, 0x9000 + bar * 16 + step);
      } else if (step % 4 === 3) {
        addGlassTick(channels, at, true, 0.1, 0.15, 0xa000 + bar * 16 + step);
      }
    }
  }
  return channels;
}

/** Render the gameplay harmonic stem: crystalline arpeggio + upper airy pad voice. */
function synthGameplayHarmonic() {
  const channels = createChannels(2, GAMEPLAY_FRAMES);
  const sixteenth = BEAT_SAMPLES / 4;
  const arpPattern = [0, 2, 1, 3, 2, 4, 3, 1];
  for (let bar = 0; bar < GAMEPLAY_BARS; bar += 1) {
    const chord = chordForBar(bar);
    const barStart = Math.round(bar * BAR_SAMPLES);
    for (let step = 0; step < 16; step += 1) {
      const toneIndex = arpPattern[step % arpPattern.length] % chord.tones.length;
      const freq = chord.tones[toneIndex] * 2; // one octave above the pad
      const at = Math.round(barStart + step * sixteenth);
      const accent = step % 4 === 0 ? 1 : 0.62;
      const pan = step % 2 === 0 ? -0.3 : 0.3;
      addBellVoice(channels, at, msToSamples(420), freq, 0.2 * accent, true, 4, 150, pan);
    }
    // Upper pad voice: chord tones an octave up, slow swell per bar.
    if (bar % 2 === 0) {
      const chordStart = Math.round(bar * BAR_SAMPLES);
      for (let n = 0; n < chord.tones.length; n += 1) {
        addPadVoice(
          channels,
          chordStart,
          secToSamples(BAR_SEC * 2 + 1.2),
          chord.tones[n] * 2,
          0.075 - n * 0.006,
          true,
          6 + n,
          1.4,
          1.4,
        );
      }
    }
  }
  return channels;
}

/** Render the title loop: calm, sparse D-minor ambient glass pad with gentle bell swells, 30 s. */
function synthTitleLoop() {
  const channels = createChannels(2, TITLE_FRAMES);
  const bars = Math.round(TITLE_DURATION_SEC / BAR_SEC); // 12 bars
  const barsPerChord = bars / CHORD_CYCLE.length; // 3 bars
  const chordFrames = barsPerChord * BAR_SAMPLES;
  for (let c = 0; c < CHORD_CYCLE.length; c += 1) {
    const chord = CHORD_CYCLE[c];
    const startSample = c * chordFrames;
    const lengthSamples = chordFrames + secToSamples(2.2);
    for (let n = 0; n < chord.tones.length; n += 1) {
      const freq = chord.tones[n];
      addPadVoice(channels, startSample, lengthSamples, freq, 0.15 - n * 0.014, true, 3 + n, 2.2, 2.2);
      addPadVoice(channels, startSample, lengthSamples, freq * 2, 0.05, true, 6 + n, 2.6, 2.6);
    }
    addSubVoice(channels, startSample, lengthSamples, chord.root, 0.3, true, 1.4, 1.8);
    // Gentle bell swells: one soft chime per bar, sparse and calm.
    for (let b = 0; b < barsPerChord; b += 1) {
      const at = Math.round(startSample + b * BAR_SAMPLES + BEAT_SAMPLES * 2);
      const freq = chord.tones[(b + c) % chord.tones.length] * 2;
      addBellVoice(channels, at, msToSamples(900), freq, 0.1, true, 30, 320, b % 2 === 0 ? -0.25 : 0.25);
    }
  }
  return channels;
}

/** Render the Game Over one-shot: resolving Gm7 -> A7 -> Dm9 cadence, 5 s, fading to zero. */
function synthGameOverCue() {
  const channels = createChannels(2, GAMEOVER_FRAMES);
  const segments = [
    { chord: CHORD_CYCLE[2], startSec: 0.0, durSec: 1.5 }, // Gm7
    { chord: CHORD_CYCLE[3], startSec: 1.5, durSec: 1.5 }, // A7sus4
    { chord: CHORD_CYCLE[0], startSec: 3.0, durSec: 2.0 }, // Dm9 (resolves)
  ];
  for (const segment of segments) {
    const startSample = secToSamples(segment.startSec);
    const lengthSamples = secToSamples(segment.durSec + 0.6);
    for (let n = 0; n < segment.chord.tones.length; n += 1) {
      const freq = segment.chord.tones[n];
      addPadVoice(channels, startSample, lengthSamples, freq, 0.17 - n * 0.014, false, 4 + n, 0.35, 0.9);
    }
    addSubVoice(channels, startSample, lengthSamples, segment.chord.root, 0.4, false, 0.25, 0.9);
    // A single bell on each chord change marks the cadence.
    addBellVoice(channels, startSample, msToSamples(1100), segment.chord.tones[0] * 2, 0.16, false, 12, 380, 0);
  }
  // Final 0.4 s fades cleanly to zero so the one-shot ends without a click.
  applyTailFade(channels, 400);
  return channels;
}

/** Encode one music buffer to OGG, decode it back, and verify the locked constraints. */
function encodeAndVerifyMusic(name, channels, expectedFrames, loop) {
  const tempWav = join(BUILD_DIR, `${name}.wav`);
  const outOgg = join(MUSIC_DIR, `${name}.ogg`);
  let targetDb = TARGET_PEAK_DBFS;
  let decoded = null;
  let peakDbfs = 0;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const scaled = channels.map((data) => Float64Array.from(data));
    normalizePeak(scaled, dbToLinear(targetDb));
    writeWavPcm16(tempWav, scaled, SAMPLE_RATE);
    encodeOggVorbis(tempWav, outOgg);
    decoded = decodeOggToChannels(outOgg, 2);
    peakDbfs = linearToDb(measure(decoded.channels).peak);
    if (peakDbfs <= MAX_ENCODED_PEAK_DBFS) {
      break;
    }
    // Vorbis overshoot: lower the pre-encode target and re-encode.
    targetDb -= 1;
  }
  if (decoded === null) {
    throw new Error(`Music ${name}: encode/decode produced no output`);
  }
  if (peakDbfs > MAX_ENCODED_PEAK_DBFS) {
    throw new Error(`Music ${name}: decoded peak ${peakDbfs.toFixed(2)} dBFS exceeds ${MAX_ENCODED_PEAK_DBFS} dBFS`);
  }
  if (decoded.frames !== expectedFrames) {
    throw new Error(`Music ${name}: expected ${expectedFrames} frames, decoded ${decoded.frames}`);
  }
  const stats = measure(decoded.channels);
  const rmsDbfs = linearToDb(stats.rms);
  if (rmsDbfs < MIN_RMS_DBFS) {
    throw new Error(`Music ${name}: RMS ${rmsDbfs.toFixed(2)} dBFS is below ${MIN_RMS_DBFS} dBFS (silent)`);
  }
  let note = `pre-encode ${targetDb} dBFS`;
  if (loop) {
    const seam = measureSeam(decoded.channels);
    // A click-free seam has a step no larger than the file's own typical step.
    // (A percussive stem may legitimately end on a rest, so head/tail RMS is
    // reported for transparency rather than treated as a gap.)
    if (seam.seamDelta > Math.max(seam.typicalDelta * 4, 0.02)) {
      throw new Error(
        `Music ${name}: loop seam step ${seam.seamDelta.toFixed(4)} exceeds typical step ${seam.typicalDelta.toFixed(4)}`,
      );
    }
    note += `, seam ${seam.seamDelta.toFixed(4)} vs typical ${seam.typicalDelta.toFixed(4)}, head/tail RMS ${seam.headRms.toFixed(3)}/${seam.tailRms.toFixed(3)}`;
  } else {
    note += ', one-shot';
  }
  rmSync(tempWav, { force: true });
  recordRow({
    file: `src/assets/music/${name}.ogg`,
    format: 'OGG Vorbis',
    channels: 2,
    sampleRate: SAMPLE_RATE,
    durationSec: decoded.frames / SAMPLE_RATE,
    peakDbfs,
    rmsDbfs,
    note,
  });
}

function generateAllMusic() {
  encodeAndVerifyMusic('gameplay-loop', synthGameplayBase(), GAMEPLAY_FRAMES, true);
  encodeAndVerifyMusic('gameplay-percussion', synthGameplayPercussion(), GAMEPLAY_FRAMES, true);
  encodeAndVerifyMusic('gameplay-harmonic', synthGameplayHarmonic(), GAMEPLAY_FRAMES, true);
  encodeAndVerifyMusic('title-loop', synthTitleLoop(), TITLE_FRAMES, true);
  encodeAndVerifyMusic('gameover', synthGameOverCue(), GAMEOVER_FRAMES, false);
}

// ---------------------------------------------------------------------------
// ffprobe pass — confirm container/codec/rate/channels/duration on disk
// ---------------------------------------------------------------------------
const ALL_ARTIFACTS = [
  ...SFX_SPECS.map((spec) => ({ path: join(SFX_DIR, spec.file), rel: `src/assets/sfx/${spec.file}` })),
  ...[
    'gameplay-loop.ogg',
    'gameplay-percussion.ogg',
    'gameplay-harmonic.ogg',
    'title-loop.ogg',
    'gameover.ogg',
  ].map((file) => ({ path: join(MUSIC_DIR, file), rel: `src/assets/music/${file}` })),
];

function probeAll() {
  const header = [
    'file'.padEnd(46),
    'container'.padEnd(18),
    'codec'.padEnd(10),
    'rate'.padEnd(6),
    'ch'.padEnd(3),
    'dur(s)'.padEnd(9),
    'bits',
  ].join(' ');
  console.log('\nffprobe:');
  console.log(header);
  console.log('-'.repeat(header.length + 8));
  for (const artifact of ALL_ARTIFACTS) {
    const facts = probeFile(artifact.path);
    console.log(
      [
        artifact.rel.padEnd(46),
        facts.format.padEnd(18),
        facts.codec.padEnd(10),
        String(facts.sampleRate).padEnd(6),
        String(facts.channels).padEnd(3),
        facts.durationSec.toFixed(4).padEnd(9),
        facts.bitsPerSample === null ? '-' : String(facts.bitsPerSample),
      ].join(' '),
    );
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
function main() {
  mkdirSync(SFX_DIR, { recursive: true });
  mkdirSync(MUSIC_DIR, { recursive: true });
  mkdirSync(BUILD_DIR, { recursive: true });

  generateAllSfx();
  generateAllMusic();
  printSummary();
  probeAll();

  if (existsSync(BUILD_DIR)) {
    rmSync(BUILD_DIR, { recursive: true, force: true });
  }
  console.log(`\nGenerated ${summaryRows.length} audio artifacts.`);
}

try {
  main();
} catch (error) {
  console.error(`\nAudio generation failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
