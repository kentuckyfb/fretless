import { tuningNotes, TUNINGS } from './music.js';

const markers = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);

export function drawNeck(board, tuning, start, end, fillCell) {
  const names = tuningNotes(tuning);
  const frets = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  board.style.setProperty('--columns', frets.length);
  const rows = document.createDocumentFragment();
  function rowWithLabel(name, heading = false) {
    const row = document.createElement('div');
    row.className = 'fret-row';
    const label = document.createElement('span');
    label.className = heading ? 'string-name fret-caption' : 'string-name';
    label.textContent = name;
    row.append(label);
    rows.append(row);
    return row;
  }
  const header = rowWithLabel('Fret', true);
  header.setAttribute('aria-hidden', 'true');
  for (const fret of frets) {
    const number = document.createElement('span');
    number.className = markers.has(fret) ? 'fret-caption marked' : 'fret-caption';
    number.textContent = fret;
    header.append(number);
  }
  TUNINGS[tuning].midi.forEach((open, string) => {
    const row = rowWithLabel(names[string]);
    row.style.setProperty('--wire', (1 + string * 0.32) + 'px');
    for (const fret of frets) {
      const cell = document.createElement('div');
      cell.className = 'fret-cell';
      cell.classList.toggle('open', fret === 0);
      cell.classList.toggle('alt', fret % 2 === 1);
      cell.classList.toggle('inlay', markers.has(fret) && (fret % 12 === 0 ? string === 1 || string === 3 : string === 2));
      fillCell(cell, string, fret, open + fret);
      row.append(cell);
    }
  });
  board.replaceChildren(rows);
}

// Check the whole neck even when the viewport shows only a few frets.
export function resolveFret(midi, tuning, stringLock = -1) {
  const positions = [];
  TUNINGS[tuning].midi.forEach((open, string) => {
    const fret = midi - open;
    if ((stringLock < 0 || string === stringLock) && fret >= 0 && fret <= 24) positions.push({ string, fret });
  });
  return positions.length === 1 ? positions[0] : null;
}
