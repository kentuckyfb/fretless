import { NOTES, SCALES, TUNINGS, pc, rootName, scaleNotes } from './music.js';
import { drawNeck } from './fretboard.js';
import { readPreference, writePreference } from './preferences.js';

// `kind` decides which options apply: finger drills start at a fret, scale drills follow a key and position.
export const DRILLS = [
  { id: 'chromatic', group: 'Finger exercises', name: 'Chromatic 1-2-3-4', kind: 'finger', detail: 'One finger per fret, up every string and back down.' },
  { id: 'spider', group: 'Finger exercises', name: 'Spider 1-3-2-4', kind: 'finger', detail: 'Breaks the habit of moving fingers in order.' },
  { id: 'permutation', group: 'Finger exercises', name: 'Rotating 1-2-3-4', kind: 'finger', detail: 'Each string starts on the next finger: 1234, 2341, 3412 …' },
  { id: 'crawl', group: 'Finger exercises', name: 'Chromatic crawl', kind: 'finger', detail: 'Shift up one fret on every new string, then back down.' },
  { id: 'diagonal', group: 'Finger exercises', name: 'Diagonal crossing', kind: 'finger', detail: 'One finger per string on a diagonal: picking across strings.' },
  { id: 'trills', group: 'Finger exercises', name: 'Finger trills', kind: 'finger', detail: 'Hammer-ons and pull-offs for every finger pair on the G string.' },
  { id: 'stretch', group: 'Finger exercises', name: 'Wide stretch', kind: 'finger', detail: 'Five frets with four fingers. Keep the thumb low behind the neck.' },
  { id: 'skipping', group: 'Finger exercises', name: 'Open-string skips', kind: 'open', detail: 'Picking accuracy across string jumps.' },
  { id: 'scale', group: 'Scale', name: 'Up and down', kind: 'scale', detail: 'Play the scale ascending, then descending.' },
  { id: 'threes', group: 'Scale', name: 'Groups of 3', kind: 'scale', detail: '1-2-3, 2-3-4 … through the scale.' },
  { id: 'fours', group: 'Scale', name: 'Groups of 4', kind: 'scale', detail: '1-2-3-4, 2-3-4-5 … through the scale.' },
  { id: 'thirds', group: 'Scale', name: 'Thirds', kind: 'scale', detail: 'Skip one scale note: 1-3, 2-4, 3-5 …' },
  { id: 'string', group: 'Scale', name: 'One-string run', kind: 'string', detail: 'Two octaves along a single string.' },
  { id: 'triads', group: 'Arpeggio', name: 'Diatonic triads', kind: 'scale', detail: 'Each chord of the key: root, 3rd, 5th, octave.' },
  { id: 'tonic', group: 'Arpeggio', name: 'Tonic arpeggio', kind: 'scale', detail: 'Play the notes of the tonic chord up and down.' },
  { id: 'roots', group: 'Fretboard', name: 'Find the roots', kind: 'scale', detail: 'Play the roots from low to high.' },
  { id: 'finder', group: 'Fretboard', name: 'Note finder', kind: 'finder', detail: 'Play the named note anywhere on the neck.' },
  { id: 'free', group: 'Live', name: 'Free play', kind: 'free', detail: 'Play anything. Notes light up on the scale.' },
];
const drillById = new Map(DRILLS.map(drill => [drill.id, drill]));
const START_FRETS = [1, 3, 5, 7, 9, 12];
const ALL_FRETS = 'all';
const LAST_FRET = 24;
// Note detection lags the string by roughly two analysis frames.
const LATENCY = 0.14;

const pitchName = midi => NOTES[pc(midi)] + (Math.floor(midi / 12) - 1);

export function positionCount(scale) {
  return SCALES[scale].intervals.length;
}

// A numbered position starts on scale degree `position` of the lowest string.
export function scalePosition(root, scale, tuning, position = ALL_FRETS) {
  const strings = TUNINGS[tuning].midi;
  const { intervals } = SCALES[scale];
  const pitches = new Set(intervals.map(interval => pc(root + interval)));
  const low = strings.at(-1);
  if (position === ALL_FRETS) {
    // Show every fingering on the board, but guide each pitch only once.
    // Divide the range across the strings for a diagonal run up the neck.
    const span = strings[0] + LAST_FRET - low + 1;
    const run = [];
    for (let offset = 0; offset < span; offset++) {
      const midi = low + offset;
      if (!pitches.has(pc(midi))) continue;
      const string = strings.length - 1 - Math.floor(offset * strings.length / span);
      const fret = midi - strings[string];
      run.push({ string, fret, midi, finger: fret ? null : 0 });
    }
    return run;
  }
  // Seven-note scales use three notes per string; the rest use a five-fret box.
  const startFret = pc(root + intervals[position % intervals.length] - low);
  if (intervals.length === 7) {
    const threePerString = start => {
      const out = [];
      let midi = low + start;
      for (let string = 5; string >= 0; string--) {
        for (let count = 0; count < 3; count++) {
          out.push({ string, fret: midi - strings[string], midi });
          do midi++; while (!pitches.has(pc(midi)));
        }
      }
      return out;
    };
    // Near the nut a higher string can need a fret below zero; play the shape an octave up instead.
    const shape = threePerString(startFret);
    return withFingers(shape.some(note => note.fret < 0) ? threePerString(startFret + 12) : shape);
  }
  const notes = [];
  const first = Math.max(0, startFret - 1);
  for (let string = 5; string >= 0; string--) {
    for (let fret = first; fret <= first + 4; fret++) {
      const midi = strings[string] + fret;
      if (pitches.has(pc(midi)) && (!notes.length || midi > notes.at(-1).midi)) notes.push({ string, fret, midi });
    }
  }
  return withFingers(notes);
}

// Fingering for position playing: index on the lowest fret of each string, pinky on a stretch.
function withFingers(notes) {
  const byString = new Map();
  for (const note of notes) (byString.get(note.string) ?? byString.set(note.string, []).get(note.string)).push(note);
  const base = Math.min(...notes.filter(note => note.fret > 0).map(note => note.fret));
  for (const group of byString.values()) {
    const frets = group.map(note => note.fret).filter(fret => fret > 0);
    const low = Math.min(base + 1, ...frets);
    const span = Math.max(...frets) - low;
    for (const note of group) {
      if (note.fret === 0) { note.finger = 0; continue; }
      const offset = note.fret - low;
      note.finger = span >= 4 && note.fret === low + span ? 4 : Math.min(4, Math.max(1, offset + 1));
    }
  }
  return notes;
}

function groups(box, size) {
  const up = [];
  for (let i = 0; i + size <= box.length; i++) up.push(...box.slice(i, i + size));
  const down = [];
  for (let i = box.length - 1; i - size + 1 >= 0; i--) down.push(...box.slice(i - size + 1, i + 1).reverse());
  return up.concat(down.slice(size));
}

const upDown = notes => notes.concat(notes.slice(0, -1).reverse());

function shuffled(items, count) {
  const out = [];
  while (out.length < count) {
    const pick = items[Math.floor(Math.random() * items.length)];
    if (items.length > 1 && pick === out.at(-1)) continue;
    out.push(pick);
  }
  return out;
}

function tonic(box, root, intervals) {
  const third = intervals.includes(4) ? 4 : 3;
  const fifth = intervals.includes(7) ? 7 : intervals.includes(6) ? 6 : 8;
  const tones = new Set([0, third, fifth].map(interval => pc(root + interval)));
  return box.filter(note => tones.has(pc(note.midi)));
}

// The notes to play in order: { string, fret, midi, finger }.
// Note-finder steps have `midi: null` and accept their pitch class anywhere.
export function exerciseNotes(id, tuning, { root = 9, scale = 'minorPentatonic', position = ALL_FRETS, string = 4, fret: start = 5 } = {}) {
  const strings = TUNINGS[tuning].midi;
  // [string, fret, finger] triples, strings counted from the high e (0) to the low E (5).
  const make = triples => triples.map(([s, fret, finger]) => ({ string: s, fret, midi: strings[s] + fret, finger }));
  const low = [5, 4, 3, 2, 1, 0];
  const box = () => scalePosition(root, scale, tuning, position);
  const { intervals } = SCALES[scale];
  switch (id) {
    case 'free':
      return [];
    case 'skipping':
      return make([5, 3, 4, 2, 3, 1, 2, 0, 2, 1, 3, 2, 4, 3, 5].map(s => [s, 0, 0]));
    case 'chromatic': {
      const up = low.flatMap(s => [1, 2, 3, 4].map(f => [s, start + f - 1, f]));
      const down = [...low].reverse().flatMap(s => [4, 3, 2, 1].map(f => [s, start + f - 1, f]));
      return make(up.concat(down.slice(4)));
    }
    case 'spider': {
      const up = low.flatMap(s => [1, 3, 2, 4].map(f => [s, start + f - 1, f]));
      const down = [...low].reverse().flatMap(s => [4, 2, 3, 1].map(f => [s, start + f - 1, f]));
      return make(up.concat(down.slice(4)));
    }
    case 'permutation': {
      const orders = [[1, 2, 3, 4], [2, 3, 4, 1], [3, 4, 1, 2], [4, 1, 2, 3]];
      return make(low.flatMap((s, i) => orders[i % 4].map(f => [s, start + f - 1, f])));
    }
    case 'crawl': {
      const up = low.flatMap((s, i) => [1, 2, 3, 4].map(f => [s, start + i + f - 1, f]));
      const down = [...low].reverse().flatMap((s, i) => [4, 3, 2, 1].map(f => [s, start + 5 - i + f - 1, f]));
      return make(up.concat(down));
    }
    case 'diagonal': {
      const out = [];
      for (let top = 5; top >= 3; top--) for (let f = 1; f <= 4; f++) out.push([top - f + 1, start + f - 1, f]);
      for (let top = 0; top <= 2; top++) for (let f = 4; f >= 1; f--) out.push([top + 4 - f, start + f - 1, f]);
      return make(out);
    }
    case 'trills': {
      const pairs = [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]];
      return make(pairs.flatMap(([a, b]) => [a, b, a, b, a, b].map(f => [2, start + f - 1, f])));
    }
    case 'stretch': {
      // Index, middle, ring, pinky over five frets: a whole step between index and middle.
      const shape = [[1, 0], [2, 2], [3, 3], [4, 4]];
      const up = low.flatMap(s => shape.map(([f, offset]) => [s, start + offset, f]));
      const down = [...low].reverse().flatMap(s => [...shape].reverse().map(([f, offset]) => [s, start + offset, f]));
      return make(up.concat(down.slice(4)));
    }
    case 'threes':
      return groups(box(), 3);
    case 'fours':
      return groups(box(), 4);
    case 'thirds': {
      const notes = box();
      const up = [];
      for (let i = 0; i + 2 < notes.length; i++) up.push(notes[i], notes[i + 2]);
      const down = [];
      for (let i = notes.length - 1; i - 2 >= 0; i--) down.push(notes[i], notes[i - 2]);
      return up.concat(down);
    }
    case 'string': {
      const open = strings[string];
      const pitches = intervals.map(interval => pc(root + interval));
      const notes = [];
      for (let fret = pc(root - open); fret <= LAST_FRET && notes.length < intervals.length * 2 + 1; fret++) {
        if (pitches.includes(pc(open + fret))) notes.push({ string, fret, midi: open + fret, finger: fret ? null : 0 });
      }
      return upDown(notes);
    }
    case 'triads': {
      const notes = box();
      if (intervals.length !== 7) return upDown(tonic(notes, root, intervals));
      const sequence = [];
      for (let degree = 0; degree < 7; degree++) {
        const chord = [0, 2, 4].map(step => pc(root + intervals[(degree + step) % 7]));
        const first = notes.find(note => pc(note.midi) === chord[0]);
        if (!first) continue;
        const tones = [first];
        for (const target of [chord[1], chord[2], chord[0]]) {
          const next = notes.find(note => note.midi > tones.at(-1).midi && pc(note.midi) === target);
          if (!next) break;
          tones.push(next);
        }
        if (tones.length >= 3) sequence.push(...tones);
      }
      return sequence;
    }
    case 'tonic':
      return upDown(tonic(box(), root, intervals));
    case 'roots':
      return box().filter(note => pc(note.midi) === pc(root));
    case 'finder':
      return shuffled(scaleNotes(root, scale), 16).map(({ pitch }) => ({ pitchClass: pitch, midi: null }));
    case 'scale':
    default:
      return upDown(box());
  }
}

function degreeOf(midi, root, scale) {
  const index = SCALES[scale].intervals.indexOf(pc(midi - root));
  return index < 0 ? null : SCALES[scale].degrees[index];
}

export function setupExercises(sound) {
  const el = id => document.getElementById(id);
  const view = el('exercise-view');
  const choice = el('exercise-choice');
  const board = el('exercise-board');
  const scroller = el('exercise-scroll');
  const status = el('exercise-status');
  const rootSelect = el('practice-root');
  const scaleSelect = el('practice-scale');
  const positionSelect = el('practice-position');
  const fretSelect = el('practice-fret');
  const stringSelect = el('practice-string');
  const syncKey = el('practice-sync');
  const steps = el('practice-steps');
  const transport = el('practice-play');
  const bpmInput = el('practice-bpm');
  const beatsSelect = el('practice-beats');
  const subdivisionSelect = el('practice-subdivision');
  const modeButtons = Array.from(document.querySelectorAll('[data-practice-mode]'));
  const rampSelect = el('practice-ramp');
  const leds = el('practice-leds');
  const degreeMeter = el('degree-meter');
  const cells = new Map();
  const wideNeck = window.matchMedia('(min-width: 760px)');
  const saved = readPreference('practice', {});
  const settings = {
    drill: drillById.has(saved.drill) ? saved.drill : drillById.has(readPreference('exercise', '')) ? readPreference('exercise', '') : 'chromatic',
    root: Number.isInteger(saved.root) && saved.root >= 0 && saved.root < 12 ? saved.root : null,
    scale: Object.hasOwn(SCALES, saved.scale) ? saved.scale : null,
    position: Number.isInteger(saved.position) && saved.position >= 0 ? saved.position : ALL_FRETS,
    fret: START_FRETS.includes(saved.fret) ? saved.fret : 5,
    string: Number.isInteger(saved.string) && saved.string >= 0 && saved.string < 6 ? saved.string : 4,
    bpm: Number.isFinite(saved.bpm) ? Math.min(240, Math.max(30, Math.round(saved.bpm))) : 70,
    beats: [2, 3, 4, 6].includes(saved.beats) ? saved.beats : 4,
    subdivision: [1, 2, 3, 4].includes(saved.subdivision) ? saved.subdivision : 1,
    mode: saved.mode === 'tempo' ? 'tempo' : 'follow',
    loop: saved.loop !== false,
    ramp: [0, 2, 5, 10].includes(saved.ramp) ? saved.ramp : 0,
    click: saved.click !== false,
    guide: saved.guide === true,
  };
  let songKey = { root: 9, scale: 'minorPentatonic' };
  let tuning;
  let notes = [];
  let box = [];
  let index = 0;
  let complete = false;
  let listening = false;
  let heardSet = new Set();
  let results = [];
  const stats = { hits: 0, misses: 0, streak: 0, best: 0, played: 0, inScale: 0 };
  const degreeCounts = new Map();
  let liveMarkers = [];
  let running = false;
  let schedulerTimer;
  let visualTimers = [];
  let clickBus;
  let stepTimes = new Map();
  let onsets = [];
  let lastHz = null;

  const key = () => ({ root: settings.root ?? songKey.root, scale: settings.scale ?? songKey.scale });
  const drill = () => drillById.get(settings.drill);
  const save = () => writePreference('practice', settings);

  function feedback(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  // ---------- Options ----------
  const optionGroups = new Map();
  for (const item of DRILLS) {
    if (!optionGroups.has(item.group)) {
      const group = document.createElement('optgroup');
      group.label = item.group;
      optionGroups.set(item.group, group);
    }
    optionGroups.get(item.group).append(new Option(item.name, item.id));
  }
  choice.replaceChildren(...optionGroups.values());
  choice.value = settings.drill;
  scaleSelect.replaceChildren(...Object.entries(SCALES).map(([id, { name }]) => new Option(name, id)));
  fretSelect.replaceChildren(...START_FRETS.map(fret => new Option(`Fret ${fret}`, fret)));
  fretSelect.value = settings.fret;

  function fillKeyControls() {
    const { root, scale } = key();
    rootSelect.replaceChildren(...NOTES.map((_, pitch) => new Option(rootName(pitch, scale), pitch)));
    rootSelect.value = root;
    scaleSelect.value = scale;
    const count = positionCount(scale);
    if (settings.position !== ALL_FRETS && settings.position >= count) settings.position = ALL_FRETS;
    positionSelect.replaceChildren(new Option('All frets', ALL_FRETS), ...Array.from({ length: count }, (_, i) =>
      new Option(`Pos ${i + 1} · fret ${Math.min(...scalePosition(root, scale, tuning, i).map(note => note.fret))}`, i)));
    positionSelect.value = settings.position;
    stringSelect.replaceChildren(...TUNINGS[tuning].midi.map((midi, i) => new Option(`String ${i + 1} · ${i ? NOTES[pc(midi)] : NOTES[pc(midi)].toLowerCase()}`, i)));
    stringSelect.value = settings.string;
    const synced = settings.root === null && settings.scale === null;
    syncKey.setAttribute('aria-pressed', String(synced));
    syncKey.title = synced ? 'Following the song key' : 'Return to the song key';
  }

  function change(update) {
    update();
    save();
    stopTransport();
    rebuild();
  }
  choice.addEventListener('change', () => change(() => { settings.drill = choice.value; }));
  rootSelect.addEventListener('change', () => change(() => { settings.scale = key().scale; settings.root = Number(rootSelect.value); }));
  scaleSelect.addEventListener('change', () => change(() => { settings.root = key().root; settings.scale = scaleSelect.value; settings.position = ALL_FRETS; }));
  positionSelect.addEventListener('change', () => change(() => {
    settings.position = positionSelect.value === ALL_FRETS ? ALL_FRETS : Number(positionSelect.value);
  }));
  fretSelect.addEventListener('change', () => change(() => { settings.fret = Number(fretSelect.value); }));
  stringSelect.addEventListener('change', () => change(() => { settings.string = Number(stringSelect.value); }));
  syncKey.addEventListener('click', () => change(() => { settings.root = null; settings.scale = null; settings.position = ALL_FRETS; }));

  // ---------- Board ----------
  function focusedRange() {
    const frets = [...box, ...notes].map(note => note.fret).filter(Number.isFinite);
    const lowest = frets.length ? Math.min(...frets) : 0;
    const highest = frets.length ? Math.max(...frets) : 12;
    const first = wideNeck.matches ? (highest > 14 ? Math.max(0, lowest - 2) : 0) : Math.max(0, lowest - 1);
    return [first, Math.max(first + (wideNeck.matches ? 12 : 5), highest + 1)];
  }

  function drawBoard() {
    const kind = drill().kind;
    const allFrets = kind === 'scale' && settings.position === ALL_FRETS;
    const [first, end] = allFrets ? [0, LAST_FRET] : focusedRange();
    const { root, scale } = key();
    const pitches = new Map(scaleNotes(root, scale).map(note => [note.pitch, note]));
    const showScale = !['finger', 'open'].includes(kind);
    const focused = kind === 'scale' && !allFrets;
    const inBox = focused ? new Set(box.map(note => note.string + '-' + note.fret)) : null;
    const degrees = readPreference('workspace', {}).labelMode === 'degree';
    cells.clear();
    drawNeck(board, tuning, first, end, (cell, string, fret, midi) => {
      cells.set(string + '-' + fret, cell);
      const note = pitches.get(pc(midi));
      if (!showScale || !note) return;
      const dot = document.createElement('span');
      const outside = inBox && !inBox.has(string + '-' + fret);
      dot.className = `dot scale-ghost${pc(midi) === root ? ' root' : ''}${outside ? ' outside' : ''}`;
      dot.textContent = degrees ? note.degree : note.name;
      dot.setAttribute('aria-hidden', 'true');
      cell.append(dot);
    });
    // Finger drills mark their whole pattern so the hand shape is visible.
    if (!showScale) {
      for (const note of notes) {
        const cell = cells.get(note.string + '-' + note.fret);
        if (!cell || cell.querySelector('.practice-marker')) continue;
        const dot = document.createElement('span');
        dot.className = 'dot practice-marker';
        dot.textContent = note.finger ? note.finger : NOTES[pc(note.midi)];
        dot.setAttribute('aria-hidden', 'true');
        cell.append(dot);
      }
    }
  }

  function placeTarget() {
    for (const className of ['is-target', 'is-next']) board.querySelectorAll('.' + className).forEach(node => node.classList.remove(className));
    board.querySelectorAll('.finger-badge').forEach(node => node.remove());
    if (complete || !notes.length || drill().kind === 'free') return;
    const mark = (note, className) => {
      if (!note || note.midi === null) return null;
      const cell = cells.get(note.string + '-' + note.fret);
      if (!cell) return null;
      let dot = cell.querySelector('.practice-marker, .scale-ghost');
      if (!dot) {
        dot = document.createElement('span');
        dot.className = 'dot practice-marker';
        dot.textContent = NOTES[pc(note.midi)];
        dot.setAttribute('aria-hidden', 'true');
        cell.append(dot);
      }
      dot.classList.add(className);
      return dot;
    };
    const current = notes[index];
    const target = mark(current, 'is-target');
    const next = notes[index + 1];
    if (next && !(next.string === current.string && next.fret === current.fret)) mark(next, 'is-next');
    if (target && current.finger > 0 && drill().kind !== 'finger') {
      const badge = document.createElement('span');
      badge.className = 'finger-badge';
      badge.textContent = current.finger;
      badge.setAttribute('aria-hidden', 'true');
      target.parentElement.append(badge);
    }
    if (target && scroller.clientWidth) {
      const bounds = scroller.getBoundingClientRect();
      const dot = target.getBoundingClientRect();
      if (dot.right > bounds.right - 4) scroller.scrollLeft += dot.right - bounds.right + 40;
      else if (dot.left < bounds.left + 40) scroller.scrollLeft += dot.left - bounds.left - 60;
    }
  }

  function flash(note, good) {
    const cell = note && note.midi !== null && cells.get(note.string + '-' + note.fret);
    const dot = cell && cell.querySelector('.is-target, .practice-marker, .scale-ghost');
    if (!dot) return;
    dot.classList.remove('flash-hit', 'flash-miss');
    void dot.offsetWidth;
    dot.classList.add(good ? 'flash-hit' : 'flash-miss');
  }

  // ---------- Step strip ----------
  function buildSteps() {
    steps.replaceChildren(...notes.map((note, i) => {
      const pad = document.createElement('button');
      pad.type = 'button';
      pad.className = 'step-pad';
      pad.classList.toggle('beat', i % settings.subdivision === 0);
      pad.classList.toggle('bar', i > 0 && i % (settings.subdivision * settings.beats) === 0);
      const led = document.createElement('span');
      led.className = 'step-led';
      led.setAttribute('aria-hidden', 'true');
      pad.append(led);
      const name = document.createElement('strong');
      name.textContent = note.midi === null ? NOTES[note.pitchClass] : NOTES[pc(note.midi)];
      pad.append(name);
      pad.title = note.midi === null ? 'Anywhere' : `String ${note.string + 1} · ${note.fret ? 'fret ' + note.fret : 'open'}`;
      if (Number.isInteger(note.finger) && note.finger > 0) {
        const finger = document.createElement('span');
        finger.className = 'step-finger';
        finger.textContent = note.finger;
        pad.append(finger);
      }
      const label = note.midi === null ? `${NOTES[note.pitchClass]} anywhere`
        : `${pitchName(note.midi)}, string ${note.string + 1}, ${note.fret ? 'fret ' + note.fret : 'open'}${note.finger ? ', finger ' + note.finger : ''}`;
      pad.setAttribute('aria-label', `Step ${i + 1}: ${label}`);
      pad.addEventListener('click', () => {
        if (running && settings.mode === 'tempo') return;
        index = i;
        complete = false;
        feedback('');
        render();
      });
      return pad;
    }));
  }

  function paintSteps() {
    Array.from(steps.children).forEach((pad, i) => {
      pad.classList.toggle('current', i === index && !complete);
      pad.dataset.result = results[i] ?? '';
    });
    const current = steps.children[index];
    if (current && !complete && steps.clientWidth) {
      const left = current.offsetLeft - steps.offsetLeft;
      if (left < steps.scrollLeft + 8 || left + current.offsetWidth > steps.scrollLeft + steps.clientWidth - 8) {
        steps.scrollLeft = left - steps.clientWidth / 3;
      }
    }
  }

  // ---------- Readouts ----------
  // A changed reading flickers in like a phosphor screen redrawing.
  function setReadout(node, text) {
    if (node.textContent === text) return;
    node.textContent = text;
    node.classList.remove('lcd-refresh');
    void node.offsetWidth;
    node.classList.add('lcd-refresh');
  }

  function paintStats() {
    const free = drill().kind === 'free';
    const attempts = stats.hits + stats.misses;
    el('stat-hits').textContent = free ? stats.played : stats.hits;
    el('stat-misses').textContent = free ? stats.played - stats.inScale : stats.misses;
    el('stat-accuracy').textContent = free
      ? (stats.played ? Math.round(100 * stats.inScale / stats.played) + '%' : '—')
      : (attempts ? Math.round(100 * stats.hits / attempts) + '%' : '—');
    el('stat-streak').textContent = stats.streak;
    el('stat-best').textContent = stats.best;
    el('stat-hits-label').textContent = free ? 'Notes' : 'Hits';
    el('stat-misses-label').textContent = free ? 'Outside' : 'Misses';
    el('stat-accuracy-label').textContent = free ? 'In key' : 'Accuracy';
  }

  function paintDegrees() {
    const { root, scale } = key();
    const max = Math.max(1, ...degreeCounts.values());
    degreeMeter.replaceChildren(...scaleNotes(root, scale).map(({ name, degree, pitch }) => {
      const bar = document.createElement('div');
      bar.className = 'degree-bar';
      bar.dataset.pitch = pitch;
      bar.style.setProperty('--level', (degreeCounts.get(pitch) ?? 0) / max);
      const fill = document.createElement('span');
      fill.className = 'degree-fill';
      const note = document.createElement('strong');
      note.textContent = name;
      const label = document.createElement('small');
      label.textContent = degree;
      bar.append(fill, note, label);
      bar.title = `${name} (${degree}): ${degreeCounts.get(pitch) ?? 0} notes`;
      return bar;
    }));
  }

  function render() {
    const current = notes[index];
    const { root, scale } = key();
    const item = drill();
    const free = item.kind === 'free';
    const keyed = !['finger', 'open'].includes(item.kind);
    choice.title = item.detail;
    el('exercise-index').textContent = String(Math.max(0, choice.selectedIndex) + 1).padStart(2, '0');
    const target = el('exercise-note');
    const location = el('exercise-location');
    const degree = !free && current && keyed && !complete ? degreeOf(current.midi ?? current.pitchClass, root, scale) : null;
    if (free) {
      setReadout(target, listening ? '♪' : '—');
      location.textContent = listening ? 'Play anything in the key' : 'Turn on Listen to follow your playing';
    } else if (complete) {
      setReadout(target, '✓');
      location.textContent = 'Drill complete';
    } else if (current) {
      setReadout(target, current.midi === null ? NOTES[current.pitchClass] : pitchName(current.midi));
      const fields = current.midi === null ? [['String', 'Any'], ['Fret', 'Any']]
        : [['String', current.string + 1], ['Fret', current.fret || 'Open']];
      if (current.midi !== null && current.fret && Number.isInteger(current.finger)) fields.push(['Finger', current.finger]);
      if (degree) fields.push(['Degree', degree]);
      location.replaceChildren(...fields.map(([name, value]) => {
        const field = document.createElement('span');
        field.className = 'lcd-field';
        const caption = document.createElement('small');
        caption.textContent = name;
        const reading = document.createElement('b');
        reading.textContent = value;
        field.append(caption, ' ', reading);
        return field;
      }));
    }
    el('exercise-progress').textContent = free ? '' : `${Math.min(index + 1, notes.length)} / ${notes.length}`;
    el('exercise-prev').disabled = free || (index === 0 && !complete);
    el('exercise-next').disabled = free || complete;
    el('exercise-restart').disabled = free;
    el('exercise-sound').disabled = free || !current || current.midi === null;
    el('practice-key-controls').hidden = !keyed;
    positionSelect.parentElement.hidden = item.kind !== 'scale';
    stringSelect.parentElement.hidden = item.kind !== 'string';
    fretSelect.parentElement.hidden = item.kind !== 'finger';
    for (const button of modeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.practiceMode === settings.mode));
      button.disabled = free && button.dataset.practiceMode === 'tempo';
    }
    view.dataset.mode = free ? 'free' : settings.mode;
    degreeMeter.parentElement.hidden = !free;
    steps.parentElement.hidden = free;
    placeTarget();
    paintSteps();
    paintStats();
  }

  function restart() {
    index = 0;
    complete = false;
    heardSet = new Set();
    Object.assign(stats, { hits: 0, misses: 0, streak: 0, played: 0, inScale: 0 });
    results = [];
    degreeCounts.clear();
    paintDegrees();
    feedback(listening && drill().kind !== 'free' ? 'Play the highlighted note.' : '');
    render();
  }

  function rebuild() {
    if (!tuning) return;
    const { root, scale } = key();
    const item = drill();
    choice.value = item.id;
    fillKeyControls();
    const options = { root, scale, position: settings.position, string: settings.string, fret: settings.fret };
    box = item.kind === 'scale' ? scalePosition(root, scale, tuning, settings.position) : [];
    notes = exerciseNotes(item.id, tuning, options);
    if (item.kind === 'string') box = notes;
    drawBoard();
    buildSteps();
    restart();
  }

  wideNeck.addEventListener('change', () => {
    if (!tuning) return;
    drawBoard();
    render();
  });

  // ---------- Scoring ----------
  function score(hit, step = index) {
    if (results[step]) return;
    results[step] = hit ? 'hit' : 'miss';
    if (hit) {
      stats.hits++;
      stats.streak++;
      stats.best = Math.max(stats.best, stats.streak);
    } else {
      stats.misses++;
      stats.streak = 0;
    }
    flash(notes[step], hit);
    paintSteps();
    paintStats();
  }

  function finish() {
    const attempts = stats.hits + stats.misses;
    feedback(attempts ? `Done · ${Math.round(100 * stats.hits / attempts)}% accuracy · best streak ${stats.best}` : 'Done.');
  }

  function newLap() {
    results = [];
    if (settings.ramp && settings.mode === 'tempo') {
      setBpm(settings.bpm + settings.ramp);
      feedback(`Next lap · ${settings.bpm} BPM`);
    } else feedback('Next lap');
  }

  // Wait mode: move on when the right note is heard or the arrow is pressed.
  function advance() {
    if (complete) return;
    if (index < notes.length - 1) index++;
    else if (settings.loop && listening && drill().kind !== 'finder') {
      index = 0;
      newLap();
    } else {
      complete = true;
      finish();
    }
    render();
  }

  const matches = (note, midi) => note.midi === null ? pc(midi) === note.pitchClass : note.midi === midi;

  // Tempo mode: a step counts if its note starts within its slot (a little early is fine).
  function judge(step) {
    const slot = stepTimes.get(step);
    if (!slot || results[step]) return;
    const early = Math.min(0.12, slot.span * 0.45);
    if (onsets.some(onset => matches(notes[step], onset.midi) &&
      onset.time >= slot.time - early && onset.time <= slot.time + slot.span + LATENCY)) score(true, step);
  }

  // ---------- Live listening ----------
  function nearestPosition(midi) {
    const strings = TUNINGS[tuning].midi;
    const target = notes[index];
    const anchor = target && target.midi !== null ? target : box[Math.floor(box.length / 2)];
    let best = null;
    strings.forEach((open, string) => {
      const fret = midi - open;
      if (fret < 0 || fret > LAST_FRET || !cells.has(string + '-' + fret)) return;
      const inBox = box.some(note => note.string === string && note.fret === fret);
      const distance = anchor ? Math.abs(anchor.fret - fret) + Math.abs(anchor.string - string) * 0.6 - (inBox ? 3 : 0) : fret;
      if (!best || distance < best.distance) best = { string, fret, distance };
    });
    return best;
  }

  function showLive(pitches) {
    for (const marker of liveMarkers) marker.remove();
    liveMarkers = [];
    const { root, scale } = key();
    const keyed = !['finger', 'open'].includes(drill().kind);
    for (const midi of pitches) {
      const target = notes[index];
      const position = target && target.midi === midi ? target : nearestPosition(midi);
      const cell = position && cells.get(position.string + '-' + position.fret);
      if (!cell) continue;
      const marker = document.createElement('span');
      const wrong = keyed ? degreeOf(midi, root, scale) === null : Boolean(target && target.midi !== midi);
      marker.className = `live-note${wrong ? ' off-key' : ''}`;
      marker.textContent = NOTES[pc(midi)];
      marker.setAttribute('aria-hidden', 'true');
      cell.append(marker);
      liveMarkers.push(marker);
    }
    const heard = el('heard-note');
    const heardDegree = el('heard-degree');
    if (pitches.length) {
      setReadout(heard, pitches.map(pitchName).join(' '));
      const d = keyed ? degreeOf(pitches.at(-1), root, scale) : null;
      heardDegree.textContent = keyed ? (d ? `Degree ${d}` : 'Outside the key') : '';
      heardDegree.dataset.state = keyed ? (d ? 'in' : 'out') : '';
    } else {
      setReadout(heard, '—');
      heardDegree.textContent = listening ? 'Listening…' : 'Listen is off';
      heardDegree.dataset.state = '';
    }
  }

  function freePlay(fresh) {
    const { root, scale } = key();
    for (const midi of fresh) {
      stats.played++;
      if (degreeOf(midi, root, scale) !== null) {
        stats.inScale++;
        stats.streak++;
        stats.best = Math.max(stats.best, stats.streak);
        degreeCounts.set(pc(midi), (degreeCounts.get(pc(midi)) ?? 0) + 1);
      } else stats.streak = 0;
      const bar = degreeMeter.querySelector(`[data-pitch="${pc(midi)}"]`);
      if (bar) {
        bar.classList.remove('pulse');
        void bar.offsetWidth;
        bar.classList.add('pulse');
      }
    }
    if (!fresh.length) return;
    const max = Math.max(1, ...degreeCounts.values());
    for (const bar of degreeMeter.children) bar.style.setProperty('--level', (degreeCounts.get(Number(bar.dataset.pitch)) ?? 0) / max);
    paintStats();
  }

  function hear(pitches) {
    if (!listening || !tuning) return;
    const fresh = pitches.filter(midi => !heardSet.has(midi));
    heardSet = new Set(pitches);
    showLive(pitches);
    if (drill().kind === 'free') { freePlay(fresh); return; }
    if (complete || !notes.length || !fresh.length) return;
    if (settings.mode === 'tempo' && running) {
      const time = sound.context().currentTime;
      for (const midi of fresh) onsets.push({ midi, time });
      onsets = onsets.filter(onset => onset.time > time - 2);
      judge(index);
      if (index > 0) judge(index - 1);
      return;
    }
    const target = notes[index];
    if (fresh.some(midi => matches(target, midi))) {
      score(true);
      if (status.textContent.startsWith('Heard')) feedback('');
      advance();
    } else {
      stats.streak = 0;
      feedback(`Heard ${pitchName(fresh.at(-1))} · Play ${target.midi === null ? NOTES[target.pitchClass] : pitchName(target.midi)}`);
      paintStats();
    }
  }

  function pitch(hz) {
    const meter = el('cents-meter');
    const output = el('heard-cents');
    if (!hz || !listening) {
      if (lastHz !== null) {
        meter.removeAttribute('data-active');
        output.textContent = '';
      }
      lastHz = null;
      return;
    }
    const midi = 69 + 12 * Math.log2(hz / 440);
    const cents = Math.round((midi - Math.round(midi)) * 100);
    lastHz = hz;
    meter.style.setProperty('--cents', cents);
    meter.dataset.active = Math.abs(cents) <= 8 ? 'tuned' : 'on';
    output.textContent = (cents > 0 ? '+' : '') + cents + '¢';
  }

  // ---------- Metronome ----------
  function setBpm(value) {
    if (Number.isFinite(value)) settings.bpm = Math.min(240, Math.max(30, Math.round(value)));
    bpmInput.value = settings.bpm;
    el('practice-bpm-down').disabled = settings.bpm === 30;
    el('practice-bpm-up').disabled = settings.bpm === 240;
    save();
  }

  function buildLeds() {
    leds.replaceChildren(...Array.from({ length: settings.beats }, (_, i) => {
      const led = document.createElement('span');
      led.className = i === 0 ? 'beat-led accent' : 'beat-led';
      return led;
    }));
  }

  function lightLed(beat) {
    Array.from(leds.children).forEach((led, i) => led.classList.toggle('on', i === beat));
  }

  function clickAt(context, time, level) {
    if (!settings.click) return;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.frequency.value = level === 2 ? 1760 : level === 1 ? 1200 : 900;
    const peak = level === 2 ? 0.3 : level === 1 ? 0.18 : 0.07;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    osc.connect(gain).connect(clickBus);
    osc.onended = () => { osc.disconnect(); gain.disconnect(); };
    osc.start(time);
    osc.stop(time + 0.05);
  }

  function at(context, time, callback) {
    visualTimers.push(setTimeout(callback, Math.max(0, (time - context.currentTime) * 1000)));
    if (visualTimers.length > 96) visualTimers = visualTimers.slice(-48);
  }

  async function startTransport() {
    if (running) return;
    let context;
    try {
      context = sound.context();
      if (context.state !== 'running') await context.resume();
    } catch {
      feedback('Audio is unavailable in this browser.');
      return;
    }
    running = true;
    transport.setAttribute('aria-pressed', 'true');
    transport.setAttribute('aria-label', 'Stop metronome');
    transport.title = 'Stop (Space)';
    view.toggleAttribute('data-running', true);
    clickBus = context.createGain();
    clickBus.connect(sound.output());
    const tempo = settings.mode === 'tempo' && drill().kind !== 'free' && notes.length > 0;
    if (tempo && complete) restart();
    if (tempo) results = results.slice(0, index);
    const perBar = settings.beats * settings.subdivision;
    // Tempo mode counts in for one bar, then moves the target on every subdivision.
    let tick = tempo ? -perBar : 0;
    let nextTime = context.currentTime + 0.08;
    let step = index;
    stepTimes = new Map();
    onsets = [];
    if (tempo) feedback('Count-in…');
    const schedule = () => {
      if (!running) return;
      while (nextTime < context.currentTime + 0.12) {
        const sub = ((tick % perBar) + perBar) % perBar;
        const beat = Math.floor(sub / settings.subdivision);
        const onBeat = sub % settings.subdivision === 0;
        const time = nextTime;
        const span = 60 / settings.bpm / settings.subdivision;
        clickAt(context, time, sub === 0 ? 2 : onBeat ? 1 : 0);
        if (onBeat) at(context, time, () => running && lightLed(beat));
        if (tempo && tick >= 0) {
          const lap = Math.floor(step / notes.length);
          const target = step % notes.length;
          step++;
          if (lap > 0 && !settings.loop) {
            at(context, time, () => {
              if (!running) return;
              stopTransport();
              complete = true;
              finish();
              render();
            });
            nextTime = Infinity;
            break;
          }
          stepTimes.set(target, { time, span });
          at(context, time, () => {
            if (!running) return;
            if (lap > 0 && target === 0) newLap();
            index = target;
            complete = false;
            if (status.textContent === 'Count-in…') feedback('');
            if (settings.guide && notes[index]?.midi) sound.tone(notes[index].midi, context.currentTime + 0.005, Math.min(0.4, span * 0.9), 0.12);
            judge(index);
            render();
          });
          // Close each step after its slot plus detection latency; an unplayed note is a miss.
          at(context, time + span + LATENCY, () => {
            if (running && listening && stepTimes.get(target)?.time === time) score(false, target);
          });
        } else if (!tempo && settings.guide && onBeat && drill().kind !== 'free') {
          at(context, time, () => {
            if (running && !complete && notes[index]?.midi) sound.tone(notes[index].midi, context.currentTime + 0.005, 0.3, 0.1);
          });
        }
        tick++;
        nextTime += span;
      }
    };
    schedule();
    schedulerTimer = setInterval(schedule, 25);
  }

  function stopTransport() {
    if (!running) return;
    running = false;
    clearInterval(schedulerTimer);
    visualTimers.forEach(clearTimeout);
    visualTimers = [];
    clickBus?.disconnect();
    clickBus = undefined;
    stepTimes = new Map();
    onsets = [];
    lightLed(-1);
    transport.setAttribute('aria-pressed', 'false');
    transport.setAttribute('aria-label', 'Start metronome');
    transport.title = 'Start (Space)';
    view.toggleAttribute('data-running', false);
    if (status.textContent === 'Count-in…') feedback('');
  }

  transport.addEventListener('click', () => running ? stopTransport() : startTransport());
  el('practice-bpm-down').addEventListener('click', () => setBpm(settings.bpm - 1));
  el('practice-bpm-up').addEventListener('click', () => setBpm(settings.bpm + 1));
  bpmInput.addEventListener('change', () => setBpm(bpmInput.valueAsNumber));
  bpmInput.addEventListener('keydown', event => { if (event.key === 'Enter') setBpm(bpmInput.valueAsNumber); });
  const taps = [];
  el('practice-tap').addEventListener('click', () => {
    const now = performance.now();
    if (taps.length && now - taps.at(-1) > 2000) taps.length = 0;
    taps.push(now);
    if (taps.length > 5) taps.shift();
    if (taps.length >= 2) setBpm(60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1)));
  });
  beatsSelect.addEventListener('change', () => {
    settings.beats = Number(beatsSelect.value);
    save();
    buildLeds();
    buildSteps();
    render();
  });
  subdivisionSelect.addEventListener('change', () => {
    settings.subdivision = Number(subdivisionSelect.value);
    save();
    buildSteps();
    render();
  });
  for (const button of modeButtons) button.addEventListener('click', () => {
    if (settings.mode === button.dataset.practiceMode) return;
    settings.mode = button.dataset.practiceMode;
    save();
    stopTransport();
    render();
  });
  for (const name of ['loop', 'click', 'guide']) {
    const button = el('practice-' + name);
    button.setAttribute('aria-pressed', String(settings[name]));
    button.addEventListener('click', () => {
      settings[name] = !settings[name];
      button.setAttribute('aria-pressed', String(settings[name]));
      save();
    });
  }
  rampSelect.value = settings.ramp;
  rampSelect.addEventListener('change', () => {
    settings.ramp = Number(rampSelect.value);
    save();
  });
  beatsSelect.value = settings.beats;
  subdivisionSelect.value = settings.subdivision;
  setBpm();

  // ---------- Stepping ----------
  el('exercise-next').addEventListener('click', () => {
    if (running && settings.mode === 'tempo') return;
    feedback('');
    advance();
  });
  el('exercise-prev').addEventListener('click', () => {
    if (running && settings.mode === 'tempo') return;
    if (!complete) index = Math.max(0, index - 1);
    complete = false;
    feedback('');
    render();
  });
  el('exercise-restart').addEventListener('click', () => {
    const wasRunning = running;
    stopTransport();
    restart();
    if (wasRunning) startTransport();
  });
  el('exercise-sound').addEventListener('click', () => {
    const note = notes[index];
    if (!note || note.midi === null) return;
    try {
      const context = sound.context();
      context.resume().then(() => sound.tone(note.midi, context.currentTime + 0.02, 0.5, 0.16)).catch(() => {});
    } catch { /* No audio. */ }
  });
  document.addEventListener('keydown', event => {
    if (view.hidden || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest?.('input, select, textarea, [contenteditable]')) return;
    if (event.key === ' ' && !event.target.closest?.('button')) {
      event.preventDefault();
      if (!event.repeat) transport.click();
    } else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !event.target.closest?.('[role="tab"]')) {
      event.preventDefault();
      el(event.key === 'ArrowRight' ? 'exercise-next' : 'exercise-prev').click();
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopTransport(); });
  const menu = view.querySelector('.metronome-menu');
  document.addEventListener('pointerdown', event => { if (menu.open && !menu.contains(event.target)) menu.open = false; });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });
  buildLeds();

  return {
    open(nextTuning, nextKey) {
      const keyChanged = nextKey && (nextKey.root !== songKey.root || nextKey.scale !== songKey.scale);
      if (nextKey) songKey = { root: nextKey.root, scale: nextKey.scale };
      if (tuning !== nextTuning || (keyChanged && settings.root === null)) {
        tuning = nextTuning;
        stopTransport();
        rebuild();
      } else render();
    },
    close: stopTransport,
    setListening(active, message) {
      listening = active;
      heardSet = new Set();
      if (!active) pitch(null);
      showLive([]);
      view.toggleAttribute('data-listening', active);
      feedback(message || (active && !complete && drill().kind !== 'free' ? 'Play the highlighted note.' : ''));
      if (tuning) render();
    },
    hear,
    pitch,
  };
}
