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

function spectrum(buffer, start, real, imaginary, levels) {
  for (let i = 0; i < SIZE; i++) {
    const index = bitOrder[i];
    real[i] = (buffer[start + index] ?? 0) * window[index];
    imaginary[i] = 0;
  }
  for (let width = 2; width <= SIZE; width *= 2) {
    const half = width / 2;
    for (let i = 0; i < half; i++) {
      const angle = -2 * Math.PI * i / width;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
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
