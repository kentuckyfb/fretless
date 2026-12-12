import assert from 'node:assert/strict';
import test from 'node:test';
import { DRILLS, exerciseNotes, positionCount, scalePosition } from './exercises.js';
import { resolveFret } from './fretboard.js';
import { SCALES, TUNINGS } from './music.js';

test('only a known string disambiguates E4, even if the displayed fret range is narrow', () => {
  assert.equal(resolveFret(64, 'standard'), null);
  assert.deepEqual(resolveFret(64, 'standard', 0), { string: 0, fret: 0 });
  assert.deepEqual(resolveFret(64, 'standard', 1), { string: 1, fret: 5 });
  assert.deepEqual(resolveFret(40, 'standard'), { string: 5, fret: 0 });
  assert.equal(resolveFret(40, 'standard', 1), null);
  assert.deepEqual(resolveFret(40, 'dropD'), { string: 5, fret: 2 });
});

test('every drill fits the neck and stays in key across tunings, keys and positions', () => {
  for (const [id, { midi }] of Object.entries(TUNINGS)) {
    for (const [root, scale] of [[9, 'minorPentatonic'], [7, 'major'], [4, 'blues'], [2, 'dorian'], [0, 'harmonicMinor']]) {
      const pitches = new Set(SCALES[scale].intervals.map(interval => (root + interval) % 12));
      const positions = Array.from({ length: positionCount(scale) }, (_, i) => i);
      for (const position of ['all', ...positions]) {
        for (const fret of [1, 5, 12]) {
          for (const { id: drill, kind } of DRILLS) {
            const notes = exerciseNotes(drill, id, { root, scale, position, string: 3, fret });
            if (drill !== 'free') assert.ok(notes.length > 0, drill);
            for (const note of notes) {
              if (note.midi === null) { assert.ok(pitches.has(note.pitchClass)); continue; }
              assert.ok(note.fret >= 0 && note.fret <= 24, `${drill} fret ${note.fret}`);
              assert.equal(note.midi, midi[note.string] + note.fret);
              if (!['finger', 'open'].includes(kind)) assert.ok(pitches.has(note.midi % 12), `${drill} ${scale} has ${note.midi}`);
              if (kind === 'finger') assert.ok([1, 2, 3, 4].includes(note.finger), `${drill} finger`);
            }
          }
        }
      }
    }
  }
});

test('All frets guides each scale pitch once per direction across the full neck', () => {
  for (const [tuning, { midi }] of Object.entries(TUNINGS)) {
    for (const [scale, { intervals }] of Object.entries(SCALES)) {
      for (let root = 0; root < 12; root++) {
        const expected = [];
        for (let pitch = midi.at(-1); pitch <= midi[0] + 24; pitch++) {
          if (intervals.includes((pitch - root) % 12)) expected.push(pitch);
        }
        const up = scalePosition(root, scale, tuning, 'all');
        assert.deepEqual(up.map(note => note.midi), expected);
        assert.deepEqual([...new Set(up.map(note => note.string))], [5, 4, 3, 2, 1, 0]);
        for (const note of up) {
          assert.equal(note.midi, midi[note.string] + note.fret);
          assert.ok(note.fret >= 0 && note.fret <= 24);
        }
        assert.deepEqual(exerciseNotes('scale', tuning, { root, scale }), up.concat(up.slice(0, -1).reverse()));
      }
    }
  }
});

test('scale positions match the familiar shapes and fingerings', () => {
  const box = scalePosition(9, 'minorPentatonic', 'standard', 0);
  assert.deepEqual(box.map(note => [note.string, note.fret, note.finger]),
    [[5,5,1],[5,8,4],[4,5,1],[4,7,3],[3,5,1],[3,7,3],[2,5,1],[2,7,3],[1,5,1],[1,8,4],[0,5,1],[0,8,4]]);
  const major = scalePosition(7, 'major', 'standard', 0);
  assert.equal(major.length, 18);
  assert.deepEqual(major.slice(0, 3).map(note => note.fret), [3, 5, 7]);
  assert.ok(major.every((note, i) => i === 0 || note.midi > major[i - 1].midi));
});

test('finger drills use the right fingers on the right frets', () => {
  const spider = exerciseNotes('spider', 'standard', { fret: 5 });
  assert.deepEqual(spider.slice(0, 4).map(note => [note.string, note.fret, note.finger]), [[5,5,1],[5,7,3],[5,6,2],[5,8,4]]);
  const chromatic = exerciseNotes('chromatic', 'standard', { fret: 1 });
  assert.ok(chromatic.every(note => note.fret === note.finger));
  const scale = exerciseNotes('scale', 'dropD', { root: 2, scale: 'minor', position: 2 });
  assert.deepEqual(scale[0], scale.at(-1));
});
