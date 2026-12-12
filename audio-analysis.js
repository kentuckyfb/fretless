import { pc } from './music.js';

const SIZE = 8192;
const PROFILES = {
  major: [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],
  minor: [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17],
};
const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (SIZE - 1)));
const bitOrder = Uint16Array.from({ length: SIZE }, (_, index) => {
  let reversed = 0;
  for (let mask = SIZE >> 1; mask; mask >>= 1, index >>= 1) reversed |= (index & 1) ? mask : 0;
  return reversed;
});
const cosine = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / SIZE));
const sine = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / SIZE));

function spectrum(buffer, start, real, imaginary, levels) {
  for (let i = 0; i < SIZE; i++) {
    const index = bitOrder[i];
    real[i] = (buffer[start + index] ?? 0) * window[index];
    imaginary[i] = 0;
  }
  for (let width = 2; width <= SIZE; width *= 2) {
    const half = width / 2;
    const step = SIZE / width;
    for (let i = 0; i < half; i++) {
      const cos = cosine[i * step];
      const sin = sine[i * step];
      for (let left = i; left < SIZE; left += width) {
        const right = left + half;
        const r = real[right] * cos - imaginary[right] * sin;
        const im = real[right] * sin + imaginary[right] * cos;
        real[right] = real[left] - r;
        imaginary[right] = imaginary[left] - im;
        real[left] += r;
        imaginary[left] += im;
      }
    }
  }
  for (let i = 0; i < levels.length; i++) levels[i] = Math.hypot(real[i], imaginary[i]);
}

export function livePitchWindow(sampleRate) {
  return SIZE * Math.min(4, 2 ** Math.max(0, Math.ceil(Math.log2(sampleRate / 48000))));
}

export function createGuitarNoteDetector(sampleRate, onCalibrated) {
  const frameSize = livePitchWindow(sampleRate);
  const stride = frameSize / SIZE;
  const binHz = sampleRate / frameSize;
  const first = Math.max(2, Math.floor(58 / binHz));
  const last = Math.floor(3600 / binHz);
  const real = new Float64Array(SIZE);
  const imaginary = new Float64Array(SIZE);
  const levels = new Float64Array(last + 2);
  const reduced = stride > 1 ? new Float32Array(SIZE) : null;
  const calibrationLevels = [];
  let noiseFloor = 0;
  let previousRms = 0;
  let activeFrames = 0;
  return samples => {
    const start = samples.length - frameSize;
    let energy = 0;
    let count = 0;
    for (let i = Math.max(0, start); i < samples.length; i++) {
      const sample = samples[i] ?? 0;
      energy += sample * sample;
      count++;
    }
    if (!count) return [];
    const rms = Math.sqrt(energy / count);
    if (calibrationLevels.length < 12) {
      calibrationLevels.push(rms);
      previousRms = rms;
      if (calibrationLevels.length === 12) {
        calibrationLevels.sort((a, b) => a - b);
        noiseFloor = calibrationLevels[2];
        onCalibrated?.();
      }
      return [];
    }
    if (!activeFrames) noiseFloor = noiseFloor * 0.92 + rms * 0.08;
    const onset = rms >= Math.max(0.004, noiseFloor * 1.5) && rms >= previousRms * 1.35;
    previousRms = rms;
    if (onset || (activeFrames && rms >= Math.max(0.004, noiseFloor * 1.5))) activeFrames = 20;
    else if (activeFrames) activeFrames--;
    if (!activeFrames) return [];
    if (reduced) {
      for (let i = 0; i < SIZE; i++) {
        let sum = 0;
        for (let j = 0; j < stride; j++) sum += samples[start + i * stride + j] ?? 0;
        reduced[i] = sum / stride;
      }
    }
    spectrum(reduced ?? samples, reduced ? 0 : start, real, imaginary, levels);
    let strongest = 0;
    let total = 0;
    for (let i = first; i <= last; i++) {
      strongest = Math.max(strongest, levels[i]);
      total += levels[i];
    }
    const floor = total / (last - first + 1);
    if (strongest < Math.max(1.8, floor * 6)) return [];
    const peaks = [];
    for (let i = first; i <= last; i++) {
      const level = levels[i];
      if (level < Math.max(0.65, strongest * 0.028, floor * 3.5) || level <= levels[i - 1] || level <= levels[i + 1]) continue;
      const left = Math.log(levels[i - 1]), right = Math.log(levels[i + 1]);
      const offset = (left - right) / (2 * (left - 2 * Math.log(level) + right));
      const frequency = (i + (Number.isFinite(offset) ? offset : 0)) * binHz;
      peaks.push({ frequency, level });
    }
    const strongPitch = Math.max(0.9, strongest * 0.12, floor * 4.5);
    const weakPitch = Math.max(0.7, strongest * 0.055, floor * 4);
    const possible = new Map();
    const isOvertone = (upper, lower) => {
      const multiple = Math.round(upper.frequency / lower.frequency);
      return multiple > 1 && Math.abs(upper.frequency - lower.frequency * multiple) < Math.max(binHz * 0.8, upper.frequency * 0.011);
    };
    for (const peak of peaks) {
      const { frequency, level } = peak;
      if (level < weakPitch) continue;
      const pitch = 69 + 12 * Math.log2(frequency / 440);
      const midi = Math.round(pitch);
      if (midi < 35 || midi > 88 || Math.abs(pitch - midi) > 0.46) continue;
      if (level < strongPitch && peaks.filter(upper => upper.level >= strongPitch && isOvertone(upper, peak)).length < 2) continue;
      if (peaks.some(other => other.level > level * 3 && Math.abs(other.frequency - frequency) < binHz * 2.3)) continue;
      if ((possible.get(midi)?.level ?? 0) < level) possible.set(midi, { midi, frequency, level });
    }
    const harmonicSupport = new Map();
    for (const peak of peaks) {
      for (let harmonic = 2; harmonic <= 12; harmonic++) {
        const frequency = peak.frequency / harmonic;
        const midi = Math.round(69 + 12 * Math.log2(frequency / 440));
        if (midi < 35 || midi > 88) continue;
        const fundamental = 440 * 2 ** ((midi - 69) / 12);
        const expected = fundamental * harmonic;
        if (Math.abs(peak.frequency - expected) > Math.max(binHz * 1.2, expected * 0.015)) continue;
        const support = harmonicSupport.get(midi) ?? new Map();
        support.set(harmonic, peak.level);
        harmonicSupport.set(midi, support);
      }
    }
    const gcd = (a, b) => b ? gcd(b, a % b) : a;
    for (const [midi, support] of harmonicSupport) {
      const harmonics = Array.from(support.keys());
      if (harmonics.length < 3 || harmonics.reduce(gcd) !== 1) continue;
      if (possible.has(midi)) continue;
      const fundamental = 440 * 2 ** ((midi - 69) / 12);
      if (Array.from(possible.values()).some(note => !isOvertone(note, { frequency: fundamental }))) continue;
      const evidence = Array.from(support, ([harmonic, level]) => level / Math.sqrt(harmonic))
        .reduce((sum, value) => sum + value, 0);
      if (evidence < strongest * 0.16) continue;
      possible.set(midi, { midi, frequency: fundamental, level: evidence });
    }
    const notes = [];
    for (const peak of Array.from(possible.values()).sort((a, b) => a.frequency - b.frequency)) {
      // An overlapping harmonic can be louder than the string's fundamental.
      if (!notes.some(lower => isOvertone(peak, lower))) notes.push(peak);
    }
    return notes.sort((a, b) => b.level - a.level).slice(0, 6).map(note => note.midi).sort((a, b) => a - b);
  };
}

function similarity(chroma, profile, root) {
  const profileMean = profile.reduce((sum, value) => sum + value, 0) / 12;
  const chromaMean = chroma.reduce((sum, value) => sum + value, 0) / 12;
  let covariance = 0;
  let chromaSquared = 0;
  let profileSquared = 0;
  for (let i = 0; i < 12; i++) {
    const a = chroma[pc(i + root)] - chromaMean;
    const b = profile[i] - profileMean;
    covariance += a * b;
    chromaSquared += a * a;
    profileSquared += b * b;
  }
  return covariance / Math.sqrt(chromaSquared * profileSquared);
}

export async function estimateKey(buffer, sampleRate) {
  const binHz = sampleRate / SIZE;
  const from = Math.ceil(50 / binHz);
  const to = Math.floor(1800 / binHz);
  const real = new Float64Array(SIZE);
  const imaginary = new Float64Array(SIZE);
  const levels = new Float64Array(to + 2);
  const chroma = new Float64Array(12);
  const samples = Math.min(buffer.length, sampleRate * 90);
  const hop = Math.max(Math.floor(sampleRate * 0.35), Math.ceil((samples - SIZE) / 170));
  let frames = 0;
  for (let start = 0; start < Math.max(1, samples - SIZE); start += hop) {
    spectrum(buffer, start, real, imaginary, levels);
    const max = Math.max(...levels.subarray(from, to));
    if (max < 0.25) continue;
    const frame = new Float64Array(12);
    for (let i = from; i <= to; i++) {
      const value = levels[i];
      if (value < max * 0.045 || value <= levels[i - 1] || value <= levels[i + 1]) continue;
      const left = Math.log(levels[i - 1]);
      const right = Math.log(levels[i + 1]);
      const center = Math.log(value);
      const offset = 0.5 * (left - right) / (left - 2 * center + right);
      const midi = 69 + 12 * Math.log2((i + (Number.isFinite(offset) ? offset : 0)) * binHz / 440);
      if (Math.abs(midi - Math.round(midi)) > 0.42) continue;
      const weight = (value / max) ** 0.7 / Math.sqrt(Math.max(1, (i * binHz) / 300));
      frame[pc(Math.round(midi))] += weight;
    }
    const total = frame.reduce((sum, weight) => sum + weight, 0);
    if (total) frame.forEach((weight, pitch) => { chroma[pitch] += weight / total; });
    if (++frames % 12 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (!frames || chroma.filter(value => value > 0.1 * Math.max(...chroma)).length < 3) return null;
  const candidates = Object.entries(PROFILES).flatMap(([mode, profile]) =>
    Array.from({ length: 12 }, (_, root) => ({ mode, root, score: similarity(chroma, profile, root) }))
  ).filter(candidate => Number.isFinite(candidate.score)).sort((a,b) => b.score - a.score);
  if (!candidates.length || candidates[0].score < 0.35) return null;
  return { best: candidates[0], alternative: candidates[1] };
}
// Compare successive waveform periods. A fixed window keeps each lag comparable.
export function guitarPitch(samples, sampleRate) {
  const stride = 4;
  const rate = sampleRate / stride;
  const buffer = new Float32Array(Math.floor(samples.length / stride));
  let peak = 0;
  for (let i = 0; i < buffer.length; i++) {
    const start = i * stride;
    const value = (samples[start] + samples[start + 1] + samples[start + 2] + samples[start + 3]) / stride;
    buffer[i] = value;
    peak = Math.max(peak, Math.abs(value));
  }
  if (peak < 0.003) return null;

  const first = Math.floor(rate / 460);
  const last = Math.ceil(rate / 46);
  const length = buffer.length - last - 1;
  if (length < last) return null;
  const difference = new Float64Array(last + 2);
  let sum = 0;
  for (let lag = 1; lag <= last + 1; lag++) {
    let total = 0;
    for (let i = 0; i < length; i++) {
      const delta = buffer[i] - buffer[i + lag];
      total += delta * delta;
    }
    sum += total;
    difference[lag] = sum ? total * lag / sum : 1;
  }
  for (let lag = first; lag <= last; lag++) {
    const left = difference[lag - 1];
    const center = difference[lag];
    const right = difference[lag + 1];
    if (center >= 0.16 || center > left || center >= right) continue;
    const offset = (left - right) / (2 * (left - 2 * center + right));
    return rate / (lag + offset);
  }
  return null;
}
