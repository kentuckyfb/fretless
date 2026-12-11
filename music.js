export const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURALS = [0, 2, 4, 5, 7, 9, 11];

export const SCALES = {
  major: { name: 'Major', intervals: [0, 2, 4, 5, 7, 9, 11], degrees: ['1', '2', '3', '4', '5', '6', '7'] },
  minor: { name: 'Natural minor', intervals: [0, 2, 3, 5, 7, 8, 10], degrees: ['1', '2', '♭3', '4', '5', '♭6', '♭7'] },
  majorPentatonic: { name: 'Major pentatonic', intervals: [0, 2, 4, 7, 9], degrees: ['1', '2', '3', '5', '6'] },
  minorPentatonic: { name: 'Minor pentatonic', intervals: [0, 3, 5, 7, 10], degrees: ['1', '♭3', '4', '5', '♭7'] },
  blues: { name: 'Blues', intervals: [0, 3, 5, 6, 7, 10], degrees: ['1', '♭3', '4', '♭5', '5', '♭7'] },
  dorian: { name: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10], degrees: ['1', '2', '♭3', '4', '5', '6', '♭7'] },
  mixolydian: { name: 'Mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10], degrees: ['1', '2', '3', '4', '5', '6', '♭7'] },
  harmonicMinor: { name: 'Harmonic minor', intervals: [0, 2, 3, 5, 7, 8, 11], degrees: ['1', '2', '♭3', '4', '5', '♭6', '7'] },
};

export const TUNINGS = {
  standard: { name: 'E standard', midi: [64, 59, 55, 50, 45, 40] },
  dropD: { name: 'Drop D', midi: [64, 59, 55, 50, 45, 38] },
  halfDown: { name: 'E♭ standard', midi: [63, 58, 54, 49, 44, 39] },
  dStandard: { name: 'D standard', midi: [62, 57, 53, 48, 43, 38] },
  dropC: { name: 'Drop C', midi: [62, 57, 53, 48, 43, 36] },
};

export const pc = midi => ((midi % 12) + 12) % 12;

const chordIntervals = [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['5', [0, 7]], ['sus4', [0, 5, 7]], ['sus2', [0, 2, 7]],
  ['dim', [0, 3, 6]], ['aug', [0, 4, 8]], ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]],
  ['m7', [0, 3, 7, 10]], ['m7♭5', [0, 3, 6, 10]], ['dim7', [0, 3, 6, 9]], ['add9', [0, 2, 4, 7]],
];

export function detectedChord(notes) {
  const pitches = new Set(notes.map(pc));
  for (const root of pitches) {
    const chord = chordIntervals.find(([, intervals]) =>
      intervals.length === pitches.size && intervals.every(interval => pitches.has(pc(root + interval))));
    if (chord) return NOTES[root] + chord[0];
  }
  return '';
}

export const tuningNotes = tuning => TUNINGS[tuning].midi.map((midi, i) => {
  const label = tuning === 'halfDown' ? ['E♭', 'B♭', 'G♭', 'D♭', 'A♭', 'E♭'][i] : NOTES[pc(midi)];
  return i === 0 ? label.toLowerCase() : label;
});

export function rootName(root, type) {
  if (type === 'major' || type === 'majorPentatonic' || type === 'mixolydian') {
    return { 1: 'D♭', 6: 'F♯', 8: 'A♭' }[root] ?? NOTES[root];
  }
  return { 3: 'E♭', 8: 'G♯' }[root] ?? NOTES[root];
}

export function scaleNotes(root, type) {
  const { intervals, degrees } = SCALES[type];
  const first = LETTERS.indexOf(rootName(root, type)[0]);
  return intervals.map((interval, index) => {
    const degree = degrees[index];
    const pitch = pc(root + interval);
    const letter = (first + Number(degree.at(-1)) - 1) % 7;
    const difference = pc(pitch - NATURALS[letter] + 6) - 6;
    const name = LETTERS[letter] + (difference < 0 ? '♭' : '♯').repeat(Math.abs(difference));
    return { pitch, name, degree };
  });
}

export const SHAPES = {
  C: [-1,3,2,0,1,0], D: [-1,-1,0,2,3,2], E: [0,2,2,1,0,0], F: [1,3,3,2,1,1],
  G: [3,2,0,0,0,3], A: [-1,0,2,2,2,0], B: [-1,2,4,4,4,2], Am: [-1,0,2,2,1,0],
  Em: [0,2,2,0,0,0], Dm: [-1,-1,0,2,3,1], Em7: [0,2,2,0,3,0],
  A7sus4: [-1,0,2,0,3,0], 'Cadd9': [-1,3,2,0,3,3], 'D/F♯': [2,-1,0,2,3,2], 'C♯7': [-1,4,6,4,6,4],
};

export function chordShape(chord, tuning) {
  const match = chord.match(/^([A-G][♯♭]?)(m|5|dim)?$/);
  let shape = SHAPES[chord];
  if (!shape && match) {
    const root = pitchOf(match[1]);
    const kind = match[2] ?? '';
    const fret = pc(root - 4);
    if (kind === '5') shape = [fret, fret + 2, fret + 2, -1, -1, -1];
    else if (kind === 'dim') {
      const a = pc(root - 9);
      shape = [-1, a, a + 1, a + 2, a + 1, -1];
    } else if (fret > 6) {
      const a = pc(root - 9);
      shape = [-1, a, a + 2, a + 2, a + (kind === 'm' ? 1 : 2), a];
    } else shape = [fret, fret + 2, fret + 2, fret + (kind === 'm' ? 0 : 1), fret, fret];
  }
  if (!shape) return null;
  const current = [...TUNINGS[tuning].midi].reverse();
  const standard = [...TUNINGS.standard.midi].reverse();
  const adjusted = shape.map((fret, i) => {
    if (fret < 0) return -1;
    const difference = fret + standard[i] - current[i];
    return difference >= 0 ? difference : difference + 12;
  });
  const used = adjusted.filter(fret => fret >= 0);
  if (Math.max(...used) - Math.min(...used) > 5 && tuning !== 'standard') {
    // Omit the lowest string if retuning makes the usual voicing too wide.
    adjusted[0] = -1;
  }
  return adjusted;
}

export function pitchOf(note) {
  const letter = LETTERS.indexOf(note[0]);
  return pc(NATURALS[letter] + [...note.slice(1)].reduce((shift, accidental) => shift + (accidental === '♭' ? -1 : 1), 0));
}

export function chordTones(chord, shape, tuning) {
  const name = chord.match(/^([A-G][♯♭]?)(m|5|dim)?$/);
  if (name) {
    const root = pitchOf(name[1]);
    const intervals = { m:[0,3,7], '5':[0,7], dim:[0,3,6] }[name[2]] ?? [0,4,7];
    return intervals.map(interval => pc(root + interval));
  }
  return [...new Set(shape.flatMap((fret, i) => fret < 0 ? [] : [pc(TUNINGS[tuning].midi[5-i] + fret)]))];
}

export function diatonicChords(root, type) {
  return scaleNotes(root, type).map(({ name }, index) => {
    const suffixes = type === 'minor' ? ['m', 'dim', '', 'm', 'm', '', ''] : ['', 'm', 'm', '', '', 'm', 'dim'];
    return name + suffixes[index];
  });
}

export function placeMelody(melody, tuning, preferredFret = 2) {
  const strings = TUNINGS[tuning].midi;
  return melody.map(midi => {
    if (midi === null) return null;
    const positions = strings.map((open, string) => ({ string, fret: midi - open, midi }))
      .filter(({ fret }) => fret >= 0 && fret <= 24);
    return positions.sort((a,b) => Math.abs(a.fret - preferredFret) - Math.abs(b.fret - preferredFret))[0] ?? null;
  });
}

export function liveFingering(notes, tuning, [firstFret, lastFret]) {
  const options = notes.map(midi => TUNINGS[tuning].midi.flatMap((open, string) => {
    const fret = midi - open;
    return fret >= firstFret && fret <= lastFret ? [{ midi, string, fret }] : [];
  })).filter(positions => positions.length);
  const current = [];
  let best = [];
  let bestCost = Infinity;

  function pick(index, usedStrings, lowest, highest, effort) {
    if (current.length + options.length - index < best.length) return;
    if (index === options.length) {
      const span = highest ? highest - lowest : 0;
      const cost = effort + span * span;
      if (current.length > best.length || (current.length === best.length && cost < bestCost)) {
        best = current.slice();
        bestCost = cost;
      }
      return;
    }
    for (const position of options[index]) {
      const bit = 1 << position.string;
      if (usedStrings & bit) continue;
      current.push(position);
      pick(index + 1, usedStrings | bit, position.fret ? Math.min(lowest, position.fret) : lowest,
        Math.max(highest, position.fret), effort + position.fret);
      current.pop();
    }
    pick(index + 1, usedStrings, lowest, highest, effort);
  }

  pick(0, 0, Infinity, 0, 0);
  return best;
}
