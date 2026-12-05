import {
  NOTES, SCALES, TUNINGS, pc, rootName, scaleNotes, tuningNotes, chordShape,
  chordTones, diatonicChords, placeMelody, practiceMelody,
} from './music.js';
import { SONGS } from './songs.js';
import { normalizeSearch, rankRecordings } from './search.js';
import { setupAudioRecorder } from './audio-recorder.js';
import { setupVideoPlayer } from './video-player.js';
import { youtubeWatch } from './youtube.js';

const $ = id => document.getElementById(id);
const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};
const button = (className, label, action) => {
  const element = make('button', className, label);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
};
const ranges = [[0,15], [0,24], [0,5], [5,9], [9,13], [12,17], [17,24]];
const markers = new Set([3,5,7,9,12,15,17,19,21,24]);
const state = {
  song: SONGS[0], root: SONGS[0].root, scale: SONGS[0].mode, tuning: SONGS[0].tuning,
  range: 0, labelMode: 'note', sound: true,
  selectedChord: null, section: '', keyStatus: '', manualKey: false,
  keyProvider: 0, tabProvider: 0, chordProvider: 0,
};
let searchRevision = 0;
let keyRevision = 0;
const apiCache = new Map();
let audioRevision = 0;
let audio;
let master;
let playback = 0;
let timers = [];
let voices = new Set();
let currentPhrase = [];
let importedTab = null;
let tabMessage = '';
let tabRevision = 0;

function options(element, entries) {
  element.replaceChildren(...entries.map(([value, label]) => new Option(label, value)));
}

function getAudioContext() {
  if (!audio) {
    audio = new AudioContext();
    master = audio.createGain();
    master.connect(audio.destination);
  }
  return audio;
}

function setupMetronome() {
  const input = $('metronome-bpm');
  const decrease = $('bpm-down');
  const increase = $('bpm-up');
  const toggle = $('metronome-toggle');
  const minBpm = Number(input.min);
  const maxBpm = Number(input.max);
  const defaultBpm = input.valueAsNumber;
  let bpm = defaultBpm;
  let song;
  let customTempo = false;
  let output;
  let timer;

  function setTempo(value) {
    if (Number.isFinite(value)) bpm = Math.min(maxBpm, Math.max(minBpm, Math.round(value)));
    input.value = bpm;
    decrease.disabled = bpm === minBpm;
    increase.disabled = bpm === maxBpm;
  }

  function editTempo(value) {
    if (Number.isFinite(value)) customTempo = true;
    setTempo(value);
  }

  function stop() {
    clearInterval(timer);
    output?.disconnect();
    output = undefined;
    toggle.setAttribute('aria-pressed', 'false');
    toggle.title = 'Start metronome';
  }

  toggle.addEventListener('click', async () => {
    if (output) return stop();
    let channel;
    try {
      const context = getAudioContext();
      channel = context.createGain();
      channel.connect(master);
      output = channel;
      toggle.setAttribute('aria-pressed', 'true');
      toggle.title = 'Stop metronome';
      if (context.state !== 'running') await context.resume();
      if (output !== channel) return;
      let lastBeat = context.currentTime + 0.015 - 60 / bpm;

      // Schedule on the audio clock ahead of the next timer callback.
      function tick() {
        const now = context.currentTime;
        const time = Math.max(lastBeat + 60 / bpm, now + 0.01);
        if (time > now + 0.1) return;
        lastBeat = time;
        const click = context.createOscillator();
        const envelope = context.createGain();
        click.frequency.value = 1200;
        envelope.gain.setValueAtTime(0.0001, time);
        envelope.gain.exponentialRampToValueAtTime(0.16, time + 0.002);
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.034);
        click.connect(envelope).connect(channel);
        click.onended = () => {
          click.disconnect();
          envelope.disconnect();
        };
        click.start(time);
        click.stop(time + 0.036);
      }

      tick();
      timer = setInterval(tick, 25);
    } catch {
      if (output === channel) stop();
    }
  });
  decrease.addEventListener('click', () => editTempo(bpm - 1));
  increase.addEventListener('click', () => editTempo(bpm + 1));
  input.addEventListener('change', () => editTempo(input.valueAsNumber));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') editTempo(input.valueAsNumber);
  });
  window.addEventListener('pagehide', stop);

  return (nextSong, songBpm) => {
    if (song !== nextSong) {
      stop();
      customTempo = false;
      song = nextSong;
    }
    if (!customTempo && document.activeElement !== input) {
      setTempo(Number(songBpm) > 0 ? Number(songBpm) : defaultBpm);
    }
  };
}

function noteAudio(midi, time, length, volume) {
  const osc = audio.createOscillator();
  const filter = audio.createBiquadFilter();
  const gain = audio.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  filter.type = 'lowpass';
  filter.frequency.value = 1950;
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(volume, time + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  osc.connect(filter).connect(gain).connect(master);
  osc.start(time);
  osc.stop(time + length + 0.015);
  voices.add(osc);
  osc.onended = () => {
    voices.delete(osc);
    osc.disconnect();
    filter.disconnect();
    gain.disconnect();
  };
}

function stopPlayback() {
  playback++;
  timers.forEach(clearTimeout);
  timers = [];
  for (const voice of voices) voice.stop();
  voices = new Set();
  document.querySelectorAll('.sounding').forEach(note => note.classList.remove('sounding'));
}

async function play(notes, step = 0.32, length = 0.48, volume = 0.17) {
  if (!notes.some(Boolean)) return;
  stopPlayback();
  const token = playback;
  if (state.sound) {
    try {
      const context = getAudioContext();
      if (context.state !== 'running') await context.resume();
      if (token !== playback) return;
      const start = audio.currentTime + 0.02;
      notes.forEach((note, index) => {
        if (note) noteAudio(note.midi, start + index * step, length, volume);
      });
    } catch {
      // The visual markers still work when browser audio is unavailable.
    }
  }
  if (token !== playback) return;
  notes.forEach((note, i) => {
    if (!note || note.fret === undefined) return;
    timers.push(setTimeout(() => {
      const dot = $(`dot-${note.string}-${note.fret}`);
      if (!dot) return;
      dot.classList.add('sounding');
      timers.push(setTimeout(() => dot.classList.remove('sounding'), 230));
    }, step * i * 1000));
  });
}

const keyName = (root, mode) => `${rootName(root, mode)} ${mode === 'minor' ? 'minor' : 'major'}`;
const keySummary = source => [keyName(source.root, source.mode), source.bpm && `${source.bpm} BPM`].filter(Boolean).join(' · ');

function publishedSources(kind) {
  const song = state.song;
  const verified = kind === 'tab' ? song.tabSources : song.chordSources;
  if (verified?.length) return verified;
  const knownUrl = kind === 'tab' ? song.tab : song.chart;
  if (knownUrl) return [{ label: 'Songsterr', url: knownUrl, sections: kind === 'chord' ? song.sections : undefined, note: kind === 'chord' ? song.note : undefined }];
  if (song.melody) return kind === 'chord' ? [{ label: 'Built-in arrangement', sections: song.sections }] : [];
  const query = [song.title, song.artist].filter(Boolean).join(' ');
  const search = kind === 'tab' ? `https://www.songsterr.com/?${new URLSearchParams({ pattern: query, inst: 'guitar' })}`
    : `https://www.ultimate-guitar.com/search.php?${new URLSearchParams({ search_type: 'title', value: query, type: '300' })}`;
  const webQuery = `${query} guitar ${kind === 'tab' ? 'tablature' : 'chords'}`;
  return [
    { label: kind === 'tab' ? 'Songsterr search' : 'Ultimate Guitar search', url: search, search: true },
    { label: 'Google search', url: `https://www.google.com/search?${new URLSearchParams({ q: webQuery })}`, search: true },
  ];
}

function renderProvider(kind, sources, selected) {
  const control = $(`${kind}-provider-control`);
  const select = $(`${kind}-provider`);
  control.hidden = sources.length < 2;
  if (control.hidden) return;
  const labels = sources.map(source => source.label);
  if (labels.length !== select.options.length || labels.some((label, index) => select.options[index].text !== label)) {
    options(select, labels.map((label, index) => [index, label]));
  }
  select.value = selected;
  const source = sources[selected];
  select.title = kind === 'key' && source ? `${source.label} · ${keySummary(source)}` : labels[selected] ?? '';
}

function renderSources() {
  const song = state.song;
  const recording = song.catalog ?? { label: 'Built-in arrangement' };
  const keys = song.keySources ?? (song.root != null ? [{ label: 'Built-in arrangement', root: song.root, mode: song.mode, bpm: song.bpm }] : []);
  const tabs = publishedSources('tab');
  const chords = publishedSources('chord');
  const video = videoPlayer.source();
  const originalVideo = videoPlayer.recording();
  const lesson = song.videoLesson;
  const groups = [
    ['Recording', [recording]],
    ['Cover art', song.artworkUrl ? [{ label: 'Deezer', url: song.artworkUrl }] : []],
    ['Key and tempo', keys.map(source => ({ ...source, note: [keySummary(source), source.note].filter(Boolean).join(' · ') }))],
    ['Video', [video, originalVideo?.id !== video?.id ? originalVideo : null, lesson && lesson.id !== video?.id ? { label: lesson.label, url: youtubeWatch(lesson.id) } : null].filter(Boolean)],
    ['Tab', importedTab ? [{ label: importedTab.name, note: 'Local file' }, ...tabs] : song.melody ? [{ label: 'Built-in melody arrangement' }] : tabs],
    ['Chords', chords],
  ];
  $('sources-list').replaceChildren(...groups.flatMap(([heading, sources]) => {
    if (!sources.length) return [];
    const group = make('section', 'source-group');
    group.append(make('h3', '', heading));
    for (const source of sources) {
      const row = make('div', 'source-entry');
      const label = make(source.url ? 'a' : 'span', '', source.label);
      if (source.url) {
        label.href = source.url;
        label.target = '_blank';
        label.rel = 'noopener noreferrer';
      }
      row.append(label);
      if (source.note) row.append(make('small', '', source.note));
      group.append(row);
    }
    return [group];
  }));
  if (!sourcesPanel.hidden) positionToolMenu(sourcesPanel);
}

function renderTrack() {
  const song = state.song;
  $('track-title').textContent = song.title;
  $('track-artist').textContent = song.artist;
  $('track-artist').hidden = !song.artist;
  const cover = $('track-cover');
  const artworkUrl = song.artworkUrl ?? null;
  if (cover.getAttribute('src') !== artworkUrl) {
    cover.hidden = true;
    if (artworkUrl) cover.src = artworkUrl;
    else cover.removeAttribute('src');
  }
  const key = song.keySources?.[state.keyProvider] ?? song;
  const recordingKey = key.root != null && !state.manualKey;
  const estimated = recordingKey && key.estimated;
  $('track-key').textContent = recordingKey
    ? `${estimated ? 'Est. ' : ''}${keyName(key.root, key.mode)}`
    : `${rootName(state.root, state.scale) ?? ''} ${SCALES[state.scale].name.toLowerCase()}`;
  $('track-key').hidden = state.root == null;
  $('track-bpm').textContent = key.bpm ? `${key.bpm} BPM` : '';
  $('track-bpm').hidden = !key.bpm;
  updateMetronomeTempo(song, key.bpm);
  renderProvider('key', song.keySources ?? [], state.keyProvider);
  $('key-status').textContent = state.keyStatus;
  $('key-status').hidden = !state.keyStatus;
}

function renderBoard() {
  const board = $('fretboard');
  const left = $('fret-scroll').scrollLeft;
  const [start, end] = ranges[state.range];
  const frets = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  const notes = state.root == null ? [] : scaleNotes(state.root, state.scale);
  const byPitch = new Map(notes.map(note => [note.pitch, note]));
  const tuning = TUNINGS[state.tuning].midi;
  const shape = state.selectedChord ? chordShape(state.selectedChord, state.tuning) : null;
  const chord = shape ? chordTones(state.selectedChord, shape, state.tuning) : [];
  const strings = tuningNotes(state.tuning);
  board.style.setProperty('--columns', frets.length);
  const header = make('div', 'fret-row');
  header.setAttribute('aria-hidden', 'true');
  header.append(make('span', 'string-name fret-caption', 'Fret'));
  for (const fret of frets) header.append(make('span', `fret-caption${markers.has(fret) ? ' marked' : ''}`, fret === 0 ? '0' : String(fret)));
  const rows = tuning.map((open, string) => {
    const row = make('div', 'fret-row');
    row.style.setProperty('--wire', `${1 + string * 0.32}px`);
    row.append(make('span', 'string-name', strings[string]));
    for (const fret of frets) {
      const marker = markers.has(fret) && (fret % 12 === 0 ? string === 1 || string === 3 : string === 2);
      const cell = make('div', `fret-cell${fret === 0 ? ' open' : ''}${fret % 2 ? ' alt' : ''}${marker ? ' inlay' : ''}`);
      const midi = open + fret;
      const pitch = pc(midi);
      const note = byPitch.get(pitch);
      const tone = chord.includes(pitch);
      if (note || tone) {
        const pitchLabel = note?.name ?? NOTES[pitch];
        const dot = button(`dot${pitch === state.root ? ' root' : ''}${tone ? ' chord-tone' : ''}${note ? '' : ' chord-only'}`,
          state.labelMode === 'off' ? '' : state.labelMode === 'degree' ? note?.degree ?? pitchLabel : pitchLabel,
          () => play([{ midi, string, fret }]));
        dot.id = `dot-${string}-${fret}`;
        const description = `${pitchLabel}${Math.floor(midi / 12) - 1}, ${strings[string]} string, ${fret === 0 ? 'open' : `fret ${fret}`}${pitch === state.root ? ', root' : ''}${tone ? ', chord tone' : ''}`;
        dot.setAttribute('aria-label', description);
        dot.title = description;
        cell.append(dot);
      }
      row.append(cell);
    }
    return row;
  });
  board.replaceChildren(header, ...rows);
  $('fret-scroll').scrollLeft = left;
  $('note-list').replaceChildren(...notes.map(({ name, pitch, degree }) => {
    const note = button('scale-note', name, () => play([{ midi: 60 + pitch }]));
    const label = degree === '1' ? `${name}, root note` : `${name}, scale degree ${degree}`;
    note.title = label;
    note.setAttribute('aria-label', label);
    return note;
  }));
  $('legend-chord').hidden = !chord.length;
  $('legend-chord').textContent = chord.length ? `${state.selectedChord} chord tones` : '';
  $('fret-empty').hidden = Boolean(notes.length);
  $('play-scale').disabled = !notes.length;
}

function updateLink(kind, source) {
  const link = $(`${kind}-link`);
  const href = source?.url;
  const label = source ? `Open ${source.label}` : '';
  link.hidden = !href;
  link.title = label;
  link.setAttribute('aria-label', label);
  if (href) link.href = href;
  else link.removeAttribute('href');
}

function tabText(notes) {
  const strings = tuningNotes(state.tuning);
  const width = Math.min(notes.length, 10);
  const lines = [];
  for (let index = 0; index < notes.length; index += width) {
    const part = notes.slice(index, index + width);
    lines.push(strings.map((name, string) => `${name.padEnd(2)}|` + part.map(note => note?.string === string ? `${note.fret}`.padStart(2, '-').padEnd(3, '-') : '---').join('') + '|').join('\n'));
  }
  return lines.join('\n\n');
}

function renderTab() {
  const song = state.song;
  const [start, end] = ranges[state.range];
  const sources = publishedSources('tab');
  const source = sources[state.tabProvider];
  renderProvider('tab', sources, state.tabProvider);
  updateLink('tab', source);
  $('tab-title').textContent = importedTab || song.melody ? 'Full tab' : 'Tab';
  $('tab-panel').classList.toggle('full-score', Boolean(importedTab?.score));
  $('clear-tab').hidden = !importedTab;
  $('phrase-heading').hidden = Boolean(importedTab);
  $('score-track-control').hidden = (importedTab?.tracks?.length ?? 0) < 2;
  $('score').hidden = !importedTab?.score;
  $('tab').hidden = Boolean(importedTab?.score);
  const status = $('tab-status');
  if (!tabMessage && !importedTab && source?.note && source.url) {
    const link = make('a', 'published-tab-note', `${source.label} · ${source.note}`);
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    status.replaceChildren(link);
  } else {
    status.textContent = tabMessage || importedTab?.name || '';
  }
  status.hidden = !status.textContent;
  renderSources();
  if (importedTab) {
    $('tab').textContent = importedTab.text ?? '';
    return;
  }
  $('phrase-title').textContent = song.melody ? 'Melody arrangement' : 'Scale exercise';
  currentPhrase = song.melody ? placeMelody(song.melody, state.tuning)
    : state.root == null ? [] : practiceMelody(state.root, state.scale, state.tuning, start, end);
  $('tab').textContent = currentPhrase.length ? tabText(currentPhrase) : state.root == null ? 'Choose a root to generate a practice phrase.' : 'Choose a wider fret range to generate a practice phrase.';
  $('play-tab').disabled = !currentPhrase.length;
}

function clearTab() {
  tabRevision++;
  importedTab?.api?.destroy();
  importedTab = null;
  tabMessage = '';
  $('score').replaceChildren();
}

async function importTab(file) {
  const revision = ++tabRevision;
  stopPlayback();
  tabMessage = 'Opening tab…';
  renderTab();
  let next;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('Choose a tab file smaller than 10 MB.');
    if (/\.(txt|tab)$/i.test(file.name)) {
      const contents = await file.text();
      if (!contents.trim() || contents.includes('\0')) throw new Error('This text tab is empty or unreadable.');
      next = { name: file.name, text: contents };
    } else {
      const alphaTab = await import('/vendor/alphaTab.mjs');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (revision !== tabRevision) return;
      const settings = new alphaTab.Settings();
      settings.core.useWorkers = false;
      settings.core.fontDirectory = '/vendor/font/';
      settings.importer.maxDecodingBufferSize = 24 * 1024 * 1024;
      const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
      const tracks = score.tracks.filter(track => track.staves.some(staff => staff.isStringed));
      if (!tracks.length) throw new Error('This file has no guitar or other fretted instrument track.');
      for (const track of tracks) for (const staff of track.staves) {
        if (!staff.isStringed) continue;
        staff.showTablature = true;
        staff.showStandardNotation = false;
      }
      const resources = settings.display.resources;
      resources.mainGlyphColor = new alphaTab.model.Color(239, 240, 246);
      resources.scoreInfoColor = resources.mainGlyphColor;
      resources.secondaryGlyphColor = new alphaTab.model.Color(169, 176, 194);
      resources.staffLineColor = new alphaTab.model.Color(112, 120, 144);
      resources.barSeparatorColor = resources.staffLineColor;
      resources.barNumberColor = resources.secondaryGlyphColor;
      next = { name: file.name, score, tracks, settings, alphaTab };
    }
    if (revision !== tabRevision) return;
    importedTab?.api?.destroy();
    $('score').replaceChildren();
    importedTab = next;
    tabMessage = '';
    renderTab();
    if (next.score) {
      options($('score-track'), next.tracks.map(track => [track.index, track.name || `Track ${track.index + 1}`]));
      next.api = new next.alphaTab.AlphaTabApi($('score'), next.settings);
      next.api.error.on(() => {
        if (importedTab !== next) return;
        tabMessage = 'This score could not be displayed.';
        renderTab();
      });
      next.api.renderScore(next.score, [next.tracks[0].index]);
    }
  } catch (error) {
    if (revision !== tabRevision) return;
    if (importedTab === next) clearTab();
    tabMessage = error.message.startsWith('This ') || error.message.startsWith('Choose ')
      ? error.message : 'Could not open this tab. Try a Guitar Pro, MusicXML, or text tab file.';
    renderTab();
  }
}

function chordDiagram(name, shape) {
  const fretted = shape.filter(fret => fret > 0);
  const start = fretted.length && Math.max(...fretted) > 4 ? Math.min(...fretted) : 1;
  const rows = Math.max(4, Math.max(...shape) - start + 1);
  const markers = make('span', 'chord-strings');
  const grid = make('span', 'chord-diagram');
  for (const fret of shape) markers.append(make('span', '', fret === -1 ? '×' : fret === 0 ? '○' : ''));
  for (let row = 0; row < rows; row++) for (const fret of shape) grid.append(make('span', `chord-slot${fret === start + row ? ' on' : ''}`));
  const tile = button('chord-card', undefined, () => {
    state.selectedChord = state.selectedChord === name ? null : name;
    renderBoard();
    for (const card of $('chords').children) card.setAttribute('aria-pressed', String(card.dataset.chord === state.selectedChord));
    if (!state.selectedChord) return;
    const tuning = TUNINGS[state.tuning].midi;
    play(shape.flatMap((fret, i) => fret < 0 ? [] : [{ midi: tuning[5 - i] + fret, string: 5 - i, fret }]), 0.029, 0.62, 0.075);
  });
  tile.dataset.chord = name;
  tile.setAttribute('aria-pressed', String(state.selectedChord === name));
  const frets = shape.map(fret => fret < 0 ? 'muted' : fret === 0 ? 'open' : fret).join(', ');
  tile.setAttribute('aria-label', `${name} chord, low to high: ${frets}`);
  tile.title = `${name}: ${shape.map(fret => fret < 0 ? '×' : fret).join(' ')}`;
  for (const graphic of [markers, grid]) graphic.setAttribute('aria-hidden', 'true');
  tile.append(make('strong', '', name), markers, grid, make('span', 'chord-start', `${start}fr`));
  return tile;
}

function renderChords() {
  const song = state.song;
  const sources = publishedSources('chord');
  const source = sources[state.chordProvider];
  const sections = Object.entries(source?.sections ?? {});
  const sectionName = sections.some(([name]) => name === state.section) ? state.section : sections[0]?.[0];
  state.section = sectionName ?? '';
  const fallbackMode = state.scale === 'majorPentatonic' ? 'major' : state.scale === 'minorPentatonic' ? 'minor' : state.scale;
  const fallback = state.root !== null && ['major','minor'].includes(fallbackMode) ? diatonicChords(state.root, fallbackMode) : [];
  const sequence = source?.sections?.[sectionName] ?? (source?.search ? fallback : []);
  updateLink('chord', source);
  renderProvider('chord', sources, state.chordProvider);
  $('chord-head').hidden = !sections.length;
  options($('chord-section'), sections.map(([name]) => [name, name]));
  $('chord-section').value = state.section;
  $('progression').textContent = sections.length ? sequence.join(' / ') : '';
  $('progression').hidden = !sections.length;
  $('chord-context').hidden = Boolean(sections.length) || !sequence.length;
  $('chord-description').hidden = Boolean(sequence.length);
  $('chord-description').textContent = source?.note ?? 'Open the chord chart for this song.';
  $('chords').replaceChildren(...[...new Set(sequence)].flatMap(name => {
    const shape = chordShape(name, state.tuning);
    return shape ? [chordDiagram(name, shape)] : [];
  }));
  const note = source?.note ?? song.note ?? '';
  $('chord-note').hidden = !sequence.length || !note;
  $('chord-note').textContent = note;
}

function render() {
  videoPlayer.setSong(state.song);
  for (let root = 0; root < 12; root++) $('root').options[root + 1].text = rootName(root, state.scale);
  $('root').value = state.root ?? '';
  $('scale').value = state.scale;
  $('tuning').value = state.tuning;
  renderTrack();
  renderBoard();
  renderTab();
  renderChords();
}

const searchUrl = query => `/api/search?${new URLSearchParams({ q: query })}`;

function readApi(url) {
  const cached = apiCache.get(url);
  if (cached && (!cached.until || cached.until > Date.now())) return cached.request;

  if (apiCache.size >= 100) {
    const oldest = [...apiCache].find(([, entry]) => entry.until);
    if (oldest) apiCache.delete(oldest[0]);
  }
  const entry = {};
  entry.request = fetch(url, { signal: AbortSignal.timeout(24000) }).then(async response => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? 'The song catalog is unavailable.');
    const hasResult = Array.isArray(data) ? data.length > 0 : Boolean(data.sources?.length || data.videoId);
    entry.data = data;
    const minutes = hasResult ? 24 * 60 : 15;
    entry.until = Date.now() + minutes * 60 * 1000;
    return data;
  }).catch(error => {
    apiCache.delete(url);
    throw error;
  });
  apiCache.set(url, entry);
  return entry.request;
}

async function loadSong(song) {
  ++audioRevision;
  $('audio-status').textContent = '';
  const revision = ++keyRevision;
  stopPlayback();
  if (state.song !== song) clearTab();
  const recording = song.isrc || song.mbid ? {
    ...(song.isrc ? { isrc: song.isrc } : {}), ...(song.mbid ? { mbid: song.mbid } : {}),
  } : song.trackId ? { track: song.trackId } : null;
  const key = song.keySources?.[0] ?? song;
  const lookup = recording && !song.keySources?.length;
  Object.assign(state, {
    song, root: key.root ?? null, scale: key.mode ?? 'major', tuning: song.tuning ?? 'standard',
    section: '', selectedChord: null, manualKey: false, keyProvider: 0, tabProvider: 0, chordProvider: 0,
    keyStatus: lookup ? 'Looking up key and tempo…' : song.keyStatus ?? '',
  });
  $('query').value = '';
  closeSearch();
  render();
  if (!lookup) return;
  try {
    const details = await readApi(`/api/key?${new URLSearchParams(recording)}`);
    if (revision !== keyRevision) return;
    song.keySources = details.sources;
    const primary = song.keySources[0];
    song.keyStatus = primary ? '' : 'No key estimate for this recording. Set the key or analyze audio below.';
    if (!state.manualKey) {
      state.root = primary?.root ?? null;
      state.scale = primary?.mode ?? 'major';
      state.keyStatus = song.keyStatus;
    }
    render();
  } catch (error) {
    if (revision !== keyRevision || state.manualKey) return;
    state.keyStatus = error.message;
    renderTrack();
  }
}

function closeSearch() {
  searchRevision++;
  $('results').hidden = true;
  $('results').replaceChildren();
  $('search-status').textContent = '';
}

function showSearch(songs, message = '', query = '') {
  const rows = songs.map(song => {
    const result = button('result', undefined, () => {
      loadSong(song);
      $('track-title').focus({ preventScroll: true });
    });
    const artwork = make('span', 'result-art');
    artwork.setAttribute('aria-hidden', 'true');
    if (song.artworkUrl) {
      const thumbnail = make('img');
      thumbnail.alt = '';
      thumbnail.loading = 'lazy';
      thumbnail.referrerPolicy = 'no-referrer';
      thumbnail.addEventListener('error', () => thumbnail.remove());
      thumbnail.src = song.artworkUrl;
      artwork.append(thumbnail);
    }
    const album = normalizeSearch(song.album) === normalizeSearch(song.title) ? '' : song.album;
    const metadata = [song.artist, album, song.releaseYear].filter(Boolean).join(' · ');
    const copy = make('span', 'result-copy');
    copy.append(make('strong', '', song.title), make('small', '', metadata));
    result.append(artwork, copy);
    return result;
  });
  if (message) rows.push(make('p', 'result-message', message));
  if (query) rows.push(button('result result-action', `Find tabs and chords for “${query}”`, () => {
    const [title, artist = ''] = query.split(/\s+[-–—]\s+/, 2);
    loadSong({ title, artist, catalog: { label: 'Manual entry' }, keyStatus: 'Choose a key below or analyze an audio file.' });
    $('tab-provider').focus();
  }));
  $('results').replaceChildren(...rows);
  $('results').hidden = !rows.length;
  $('search-status').textContent = message || `${songs.length} matching songs`;
}

async function searchSongs(query) {
  const normalized = normalizeSearch(query);
  if (!normalized) return;
  closeSearch();
  const revision = searchRevision;
  const local = rankRecordings(SONGS, normalized);
  const [lesson] = local;
  const knownTitle = lesson && [lesson.title, `${lesson.title} ${lesson.artist}`].some(name => normalizeSearch(name) === normalized);
  if (local.length === 1 && knownTitle) {
    loadSong(local[0]);
    $('track-title').focus({ preventScroll: true });
    return;
  }
  const url = searchUrl(normalized);
  if (!apiCache.get(url)?.data) showSearch(local, 'Searching…');
  try {
    const remote = await readApi(url);
    if (revision !== searchRevision) return;
    const matches = rankRecordings([...local, ...remote], normalized);
    if (matches.length) {
      const exact = matches.some(song => [song.title, song.artist, `${song.title} ${song.artist}`, `${song.artist} ${song.title}`]
        .some(label => normalizeSearch(label) === normalized));
      showSearch(matches, '', exact ? '' : query);
    }
    else showSearch([], 'No matches. Try the song title and artist.', query);
  } catch (error) {
    if (revision !== searchRevision) return;
    showSearch(local, error.message, query);
  }
}

options($('root'), [['', 'Choose'], ...NOTES.map((name, root) => [root, name])]);
options($('scale'), Object.entries(SCALES).map(([key, { name }]) => [key, name]));
options($('tuning'), Object.entries(TUNINGS).map(([key, { name }]) => [key, name]));
options($('range'), ranges.map(([start, end], index) => [index, `${start}–${end}`]));
const examples = SONGS.filter(song => ['being-so-normal', 'californication', 'grace'].includes(song.id));
const queryInput = $('query');

function showSuggestions() {
  if (!$('results').hidden) return;
  const query = normalizeSearch(queryInput.value);
  if (!query) {
    showSearch(examples);
    return;
  }
  const cached = apiCache.get(searchUrl(query));
  const remote = cached?.until > Date.now() ? cached.data : [];
  if (query.length > 1) showSearch(rankRecordings([...SONGS, ...remote], query));
}

$('search-form').addEventListener('submit', event => {
  event.preventDefault();
  searchSongs($('query').value.trim());
});
$('query').addEventListener('input', () => {
  closeSearch();
  showSuggestions();
});
queryInput.addEventListener('focus', showSuggestions);
queryInput.addEventListener('click', showSuggestions);
$('query').addEventListener('keydown', event => {
  if (event.key === 'ArrowDown' && !$('results').hidden) {
    event.preventDefault();
    $('results').querySelector('button')?.focus();
  }
});
$('results').addEventListener('keydown', event => {
  if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const results = [...$('results').querySelectorAll('button')];
  const index = results.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
  (results[index] ?? $('query')).focus();
});
$('search-area').addEventListener('keydown', event => {
  if (event.key === 'Escape') { $('query').focus(); closeSearch(); }
});
const labels = $('board-labels');
const boardMenus = [labels, $('board-settings'), $('audio-panel')];
const sources = $('sources');
const sourcesButton = $('sources-button');
const sourcesPanel = $('sources-popover');
let sourcesPinned = false;

function positionToolMenu(panel) {
  const host = panel.offsetParent;
  if (!host) return;
  const { top, bottom } = host.getBoundingClientRect();
  const viewportTop = window.visualViewport?.offsetTop ?? 0;
  const viewportBottom = viewportTop + (window.visualViewport?.height ?? window.innerHeight);
  const above = top - viewportTop - 8;
  const below = viewportBottom - bottom - 8;
  const openAbove = below < Math.min(340, panel.scrollHeight + 2) && above > below;
  panel.dataset.placement = openAbove ? 'above' : 'below';
  panel.style.setProperty('--menu-room', Math.max(0, openAbove ? above : below) + 'px');
}

function setSourcesOpen(open) {
  sourcesPanel.hidden = !open;
  sourcesButton.setAttribute('aria-expanded', String(open));
  if (open) positionToolMenu(sourcesPanel);
  else sourcesPinned = false;
}

for (const menu of boardMenus) {
  menu.addEventListener('toggle', () => {
    if (!menu.open) return;
    setSourcesOpen(false);
    positionToolMenu(menu.querySelector('.tool-menu'));
  });
  menu.addEventListener('focusout', event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
}
sources.addEventListener('pointerenter', event => {
  if (event.pointerType === 'mouse' && !boardMenus.some(menu => menu.open)) setSourcesOpen(true);
});
sources.addEventListener('pointerleave', () => {
  if (!sourcesPinned && !sourcesPanel.contains(document.activeElement)) setSourcesOpen(false);
});
sources.addEventListener('focusout', event => {
  if (event.relatedTarget && !sources.contains(event.relatedTarget) && !sources.matches(':hover')) setSourcesOpen(false);
});
sourcesButton.addEventListener('click', () => {
  for (const menu of boardMenus) menu.open = false;
  sourcesPinned = !sourcesPinned;
  setSourcesOpen(sourcesPinned);
});
document.querySelector('.workbench-tools').addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  if (CSS.supports('selector(select:open)') && event.target.closest('select:open')) return;
  const menu = boardMenus.find(item => item.open);
  if (menu) {
    menu.open = false;
    menu.querySelector('summary').focus({ preventScroll: true });
  } else if (!sourcesPanel.hidden) {
    setSourcesOpen(false);
    sourcesButton.focus({ preventScroll: true });
  }
});
document.addEventListener('pointerdown', event => {
  if (!$('search-area').contains(event.target)) closeSearch();
  for (const menu of boardMenus) if (!menu.contains(event.target)) menu.open = false;
  if (!sources.contains(event.target)) setSourcesOpen(false);
});

function positionOpenToolMenu() {
  const panel = sourcesPanel.hidden ? boardMenus.find(menu => menu.open)?.querySelector('.tool-menu') : sourcesPanel;
  if (panel) positionToolMenu(panel);
}
window.addEventListener('resize', positionOpenToolMenu);
window.addEventListener('scroll', positionOpenToolMenu, { passive: true });
setupAudioRecorder(positionOpenToolMenu);
$('track-cover').addEventListener('load', event => { event.currentTarget.hidden = false; });
$('track-cover').addEventListener('error', event => { event.currentTarget.hidden = true; });
$('sound').addEventListener('click', () => {
  state.sound = !state.sound;
  if (!state.sound) stopPlayback();
  $('sound').setAttribute('aria-pressed', String(state.sound));
  const label = state.sound ? 'Mute sound' : 'Enable sound';
  $('sound').title = label;
  $('sound-icon').textContent = state.sound ? 'volume_up' : 'volume_off';
});
$('root').addEventListener('change', () => {
  stopPlayback();
  state.root = $('root').value === '' ? null : Number($('root').value);
  state.manualKey = true;
  state.keyStatus = '';
  render();
});
$('key-provider').addEventListener('change', () => {
  stopPlayback();
  state.keyProvider = Number($('key-provider').value);
  const key = state.song.keySources[state.keyProvider];
  Object.assign(state, { root: key.root, scale: key.mode, manualKey: false, keyStatus: '' });
  render();
});
$('tab-provider').addEventListener('change', () => {
  state.tabProvider = Number($('tab-provider').value);
  renderTab();
});
$('chord-provider').addEventListener('change', () => {
  stopPlayback();
  Object.assign(state, { chordProvider: Number($('chord-provider').value), section: '', selectedChord: null });
  renderBoard();
  renderChords();
});
$('scale').addEventListener('change', () => {
  stopPlayback();
  state.scale = $('scale').value;
  if (state.song.root == null && !state.song.keySources?.length && state.root !== null) state.manualKey = true;
  render();
});
$('tuning').addEventListener('change', () => {
  stopPlayback();
  state.tuning = $('tuning').value;
  render();
});
$('range').addEventListener('change', () => {
  stopPlayback();
  state.range = Number($('range').value);
  $('fret-scroll').scrollLeft = 0;
  renderBoard();
  renderTab();
});
labels.addEventListener('change', event => {
  state.labelMode = event.target.value;
  $('labels-icon').textContent = state.labelMode === 'off' ? 'visibility_off' : 'visibility';
  renderBoard();
});
$('chord-section').addEventListener('change', () => {
  stopPlayback();
  state.section = $('chord-section').value;
  state.selectedChord = null;
  renderBoard();
  renderChords();
});
$('play-scale').addEventListener('click', () => {
  const start = 48 + state.root;
  const melody = [...SCALES[state.scale].intervals, 12].map(interval => start + interval);
  play(placeMelody(melody, state.tuning, ranges[state.range][0] + 2), 0.25, 0.38);
});
$('play-tab').addEventListener('click', () => play(currentPhrase, 0.33, 0.46));
$('import-tab').addEventListener('click', () => $('tab-file').click());
$('tab-file').addEventListener('change', () => {
  const file = $('tab-file').files[0];
  $('tab-file').value = '';
  if (file) importTab(file);
});
$('clear-tab').addEventListener('click', () => {
  clearTab();
  renderTab();
  $('import-tab').focus();
});
$('score-track').addEventListener('change', () => {
  if (importedTab?.api) importedTab.api.renderScore(importedTab.score, [Number($('score-track').value)]);
});

$('audio-file').addEventListener('change', async () => {
  const file = $('audio-file').files[0];
  if (!file) return;
  const revision = ++audioRevision;
  const status = $('audio-status');
  $('audio-file').value = '';
  if (file.size > 45 * 1024 * 1024) {
    status.textContent = 'Choose an audio file smaller than 45 MB.';
    return;
  }
  status.textContent = `Analyzing ${file.name}…`;
  let estimate;
  try {
    const { estimateKey } = await import('./audio-analysis.js');
    const decoder = new OfflineAudioContext(1, 1, 11025);
    const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
    if (revision !== audioRevision) return;
    estimate = await estimateKey(buffer.getChannelData(0), buffer.sampleRate);
  } catch {
    if (revision === audioRevision) status.textContent = 'This browser could not read the file. Try a WAV or MP3.';
    return;
  }
  if (revision !== audioRevision) return;
  if (!estimate) { status.textContent = 'No clear key found. Try a section with melody and chords.'; return; }
  const { best, alternative } = estimate;
  const label = keyName(best.root, best.mode);
  const close = alternative && best.score - alternative.score < 0.06;
  const message = `Estimated ${label}${close ? `; also try ${keyName(alternative.root, alternative.mode)}` : ''}. The fretboard has been updated.`;
  stopPlayback();
  Object.assign(state, { root: best.root, scale: best.mode, selectedChord: null, manualKey: true, keyStatus: `Audio estimate: ${label}.` });
  status.textContent = message;
  render();
});

const videoPlayer = setupVideoPlayer(readApi, renderSources);
const updateMetronomeTempo = setupMetronome();
render();
