import assert from 'node:assert/strict';
import test from 'node:test';
import { exerciseNotes } from './exercises.js';
import { resolveFret } from './fretboard.js';
import { TUNINGS } from './music.js';

test('only a known string disambiguates E4, even if the displayed fret range is narrow', () => {
  assert.equal(resolveFret(64, 'standard'), null);
  assert.deepEqual(resolveFret(64, 'standard', 0), { string: 0, fret: 0 });
  assert.deepEqual(resolveFret(64, 'standard', 1), { string: 1, fret: 5 });
  assert.deepEqual(resolveFret(40, 'standard'), { string: 5, fret: 0 });
  assert.equal(resolveFret(40, 'standard', 1), null);
  assert.deepEqual(resolveFret(40, 'dropD'), { string: 5, fret: 2 });
});

test('every exercise fits the neck and the scale and triad stay in key across tunings', () => {
  for (const [id, { midi }] of Object.entries(TUNINGS)) {
    for (const drill of ['chromatic', 'skipping', 'pentatonic', 'arpeggio']) {
      const notes = exerciseNotes(drill, id);
      for (const note of notes) {
        assert.ok(note.fret >= 0 && note.fret <= 24);
        assert.equal(note.midi, midi[note.string] + note.fret);
      }
      if (['pentatonic', 'arpeggio'].includes(drill)) {
        const intervals = [...new Set(notes.map(note => (note.midi - notes[0].midi) % 12))];
        assert.deepEqual(intervals, drill === 'pentatonic' ? [0, 3, 5, 7, 10] : [0, 4, 7]);
        assert.deepEqual(notes[0], notes.at(-1));
      }
    }
  }
});
