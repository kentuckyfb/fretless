import { NOTES, pc, TUNINGS } from './music.js';
import { drawNeck } from './fretboard.js';
import { readPreference, writePreference } from './preferences.js';

const exercises = {
  chromatic: 'Chromatic warm-up',
  skipping: 'Open-string skips',
  pentatonic: 'Minor pentatonic box',
  arpeggio: 'Major triad climb',
};

export function exerciseNotes(id, tuning) {
  const strings = TUNINGS[tuning].midi;
  // These two shapes are transposed as a unit when the lowest string changes tuning.
  const shape = pairs => pairs.map(([string, fret]) => [
    string, fret + (strings[5] - 40) - (strings[string] - TUNINGS.standard.midi[string]),
  ]);
  let positions;
  switch (id) {
    case 'skipping':
      positions = [5, 3, 4, 2, 3, 1, 2, 0, 2, 1, 3, 2, 4, 3, 5].map(string => [string, 0]);
      break;
    case 'pentatonic':
      positions = shape([[5,5],[5,8],[4,5],[4,7],[3,5],[3,7],[2,5],[2,7],[1,5],[1,8],[0,5],[0,8]]);
      positions = positions.concat(positions.slice(0, -1).reverse());
      break;
    case 'arpeggio':
      positions = shape([[5,5],[5,9],[4,7],[3,7],[2,6],[1,5],[0,5]]);
      positions = positions.concat(positions.slice(0, -1).reverse());
      break;
    default:
      positions = [5,4,3,2,1,0].flatMap(string => [1,2,3,4].map(fret => [string, fret]));
  }
  return positions.map(([string, fret]) => ({ string, fret, midi: strings[string] + fret }));
}

const pitchName = midi => NOTES[pc(midi)] + (Math.floor(midi / 12) - 1);

export function setupExercises() {
  const el = id => document.getElementById(id);
  const choice = el('exercise-choice');
  const board = el('exercise-board');
  const status = el('exercise-status');
  const readout = el('exercise-note');
  const target = document.createElement('span');
  target.className = 'dot root exercise-target';
  target.setAttribute('aria-hidden', 'true');
  const cells = new Map();
  const wideNeck = window.matchMedia('(min-width: 760px)');
  let index = 0;
  let notes = [];
  let tuning;
  let listening = false;
  let complete = false;
  let lastPitch = null;
  const saved = readPreference('exercise', 'chromatic');
  choice.replaceChildren(...Object.entries(exercises).map(([id, name]) => new Option(name, id)));
  choice.value = Object.hasOwn(exercises, saved) ? saved : 'chromatic';

  function feedback(text) {
    status.hidden = !text;
    status.textContent = text;
  }

  function render() {
    const { midi, string, fret } = notes[index];
    const cell = cells.get(string + '-' + fret);
    target.textContent = NOTES[pc(midi)];
    if (complete) target.remove();
    else cell.append(target);
    readout.textContent = complete ? 'Complete' : pitchName(midi);
    el('exercise-location').textContent = complete ? exercises[choice.value]
      : `String ${string + 1} · ${fret ? 'Fret ' + fret : 'Open'}`;
    el('exercise-progress').textContent = `${index + 1} / ${notes.length}`;
    el('exercise-prev').disabled = index === 0 && !complete;
    el('exercise-next').disabled = complete;
    const scroll = el('exercise-scroll');
    if (!complete && scroll.clientWidth) {
      const bounds = scroll.getBoundingClientRect();
      const dot = target.getBoundingClientRect();
      if (dot.right > bounds.right - 4) scroll.scrollLeft += dot.right - bounds.right + 8;
      else if (dot.left < bounds.left + 36) scroll.scrollLeft += dot.left - bounds.left - 40;
    }
  }

  function restart() {
    index = 0;
    complete = false;
    feedback(listening ? 'Play the highlighted note.' : '');
    render();
  }
  function drawBoard() {
    const frets = notes.map(note => note.fret);
    const first = wideNeck.matches ? 0 : Math.max(0, Math.min(...frets) - 1);
    const end = Math.max(wideNeck.matches ? 12 : first + 4, Math.max(...frets) + 1);
    cells.clear();
    drawNeck(board, tuning, first, end, (cell, string, fret) => cells.set(string + '-' + fret, cell));
  }
  function build(nextTuning) {
    tuning = nextTuning;
    notes = exerciseNotes(choice.value, tuning);
    drawBoard();
    restart();
  }
  wideNeck.addEventListener('change', () => {
    if (!notes.length) return;
    drawBoard();
    render();
  });
  function advance() {
    if (complete) return;
    if (index === notes.length - 1) complete = true;
    else index++;
    feedback('');
    render();
  }

  choice.addEventListener('change', () => {
    writePreference('exercise', choice.value);
    build(tuning);
  });
  el('exercise-next').addEventListener('click', advance);
  el('exercise-prev').addEventListener('click', () => {
    if (!complete) index = Math.max(0, index - 1);
    complete = false;
    feedback('');
    render();
  });
  el('exercise-restart').addEventListener('click', restart);

  return {
    open(nextTuning) {
      if (tuning !== nextTuning) build(nextTuning);
      else render();
    },
    setListening(active, message) {
      listening = active;
      lastPitch = null;
      feedback(message || (active && !complete ? 'Play the highlighted note.' : ''));
    },
    hear(pitches) {
      if (!listening || complete || !notes.length) return;
      if (pitches.length !== 1) {
        lastPitch = null;
        feedback(pitches.length ? 'Play one note at a time.' : '');
        return;
      }
      const [pitch] = pitches;
      if (pitch === lastPitch) return;
      lastPitch = pitch;
      if (pitch === notes[index].midi) advance();
      else feedback(`Heard ${pitchName(pitch)} · Play ${pitchName(notes[index].midi)}`);
    },
  };
}
