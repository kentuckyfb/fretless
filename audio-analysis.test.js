import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuitarNoteDetector, livePitchWindow } from './audio-analysis.js';

const sampleRate = 48000;
const frameSize = livePitchWindow(sampleRate);

function guitarFrame(notes, harmonics = [1, 0.6, 0.35, 0.2, 0.12, 0.08], amplitude = 1) {
  const samples = new Float32Array(frameSize);
  for (let index = 0; index < samples.length; index++) {
    for (const midi of notes) {
      const fundamental = 440 * 2 ** ((midi - 69) / 12);
      for (let harmonic = 1; harmonic <= harmonics.length; harmonic++) {
        samples[index] += amplitude * harmonics[harmonic - 1]
          * Math.sin(2 * Math.PI * fundamental * harmonic * index / sampleRate + harmonic * 0.17);
      }
    }
  }
  return samples;
}

function calibratedDetector() {
  const detect = createGuitarNoteDetector(sampleRate);
  const silence = new Float32Array(frameSize);
  for (let frame = 0; frame < 12; frame++) assert.deepEqual(detect(silence), []);
  return detect;
}

test('recovers a note when its fundamental is missing', () => {
  const detect = calibratedDetector();
  assert.deepEqual(detect(guitarFrame([45], [0, 1, 0.7, 0.5, 0.3, 0.2])), [45]);
});

test('keeps chord tones without inferring extra notes from their harmonics', () => {
  const detect = calibratedDetector();
  assert.deepEqual(detect(guitarFrame([45, 50, 52])), [45, 50, 52]);
});

test('does not infer a lower note from a higher note harmonic series', () => {
  const detect = calibratedDetector();
  assert.deepEqual(detect(guitarFrame([69])), [69]);
});

test('ignores very low-level input instead of labeling it as a note', () => {
  const detect = calibratedDetector();
  assert.deepEqual(detect(guitarFrame([45], [1], 0.002)), []);
  assert.deepEqual(detect(guitarFrame([45], [1], 0.008)), [45]);
});

test('rejects steady idle tones but detects a louder played note', () => {
  const detect = createGuitarNoteDetector(sampleRate);
  const idleTone = guitarFrame([45], [1], 0.012);
  for (let frame = 0; frame < 12; frame++) assert.deepEqual(detect(idleTone), []);
  assert.deepEqual(detect(idleTone), []);
  assert.deepEqual(detect(guitarFrame([45], [1], 0.014)), []);
  assert.deepEqual(detect(guitarFrame([50], [1], 0.02)), [50]);
});
