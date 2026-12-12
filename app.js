import {
  NOTES, SCALES, TUNINGS, pc, rootName, scaleNotes, tuningNotes, chordShape,
  chordTones, diatonicChords, placeMelody, detectedChord,
} from './music.js';
import { SONGS } from './songs.js';
import { drawNeck, resolveFret } from './fretboard.js';
import { setupExercises } from './exercises.js';
import { normalizeSearch, rankRecordings } from './search.js';
import { setupAudioRecorder } from './audio-recorder.js';
import { setupVideoPlayer } from './video-player.js';
import { setupTabFollow } from './tab-follow.js';
import { youtubeWatch } from './youtube.js';
import { readPreference, writePreference, songTabFile } from './preferences.js';

const $ = id => document.getElementById(id);
const tabFollow = setupTabFollow(() => videoPlayer.clock());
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
const savedWorkspace = readPreference('workspace', {});
const builtinSongs = new Map(SONGS.filter(song => song.id).map(song => [song.id, song]));
const recentSongs = new Map();
const songKey = song => song.id ?? song.mbid ?? song.trackId ?? song.isrc ?? normalizeSearch(song.title + ' ' + song.artist);
for (const entry of Array.isArray(savedWorkspace.recent) ? savedWorkspace.recent.slice(0, 8).reverse() : []) {
  const song = builtinSongs.get(entry?.song?.id) ?? entry?.song;
  if (typeof song?.title === 'string' && typeof song.artist === 'string') recentSongs.set(songKey(song), { ...entry, song });
}
const validIndex = (value, count) => Number.isInteger(value) && value >= 0 && value < count;
const state = {
  song: SONGS[0], root: SONGS[0].root, scale: SONGS[0].mode, tuning: SONGS[0].tuning,
  tuningPreference: Object.hasOwn(TUNINGS, savedWorkspace.tuning) ? savedWorkspace.tuning : null,
  range: validIndex(savedWorkspace.range, ranges.length) ? savedWorkspace.range : 0,
  labelMode: ['note', 'degree', 'off'].includes(savedWorkspace.labelMode) ? savedWorkspace.labelMode : 'note',
  sound: savedWorkspace.sound !== false,
  metronomeArmed: savedWorkspace.metronomeArmed === true, customBpm: null,
  selectedChord: null, section: '', keyStatus: '', manualKey: false,
  keyProvider: 0, tabProvider: 0, chordProvider: 0,
};
let currentView = savedWorkspace.view;
let searchRevision = 0;
let keyRevision = 0;
const apiCache = new Map();
const storedCatalog = readPreference('catalog', []);
for (const entry of Array.isArray(storedCatalog) ? storedCatalog.slice(-40) : []) {
  const { url, data, until } = entry ?? {};
  if (typeof url === 'string' && /^\/api\/(search|key|video)\?/.test(url) && until > Date.now() && data) {
    apiCache.set(url, { data, until, request: Promise.resolve(data) });
  }
}
let audioRevision = 0;
let audio;
let master;
let playback = 0;
let timers = [];
let voices = new Set();
let melodyTab = [];
let importedTab = null;
let tabMessage = '';
let tabRevision = 0;
const fretCells = [];
let liveNotes = [];
let liveMarkers = [];
let liveMessage = '';
const storedString = readPreference('live-string', -1);
let liveString = validIndex(storedString, 6) ? storedString : -1;

function paintLiveNotes() {
  for (const { dot, marker } of liveMarkers) {
    dot?.classList.remove('live-pitch');
    marker?.remove();
  }
  liveMarkers = [];
  let ambiguous = false;
  let outside = false;
  for (const midi of liveNotes) {
    const position = resolveFret(midi, state.tuning, liveString);
    if (!position) { ambiguous = true; continue; }
    if (liveString >= 0 && liveNotes.length !== 1) continue;
    const cell = fretCells[position.string]?.[position.fret];
    if (!cell) { outside = true; continue; }
    const dot = cell.querySelector('.dot');
    if (dot) {
      dot.classList.add('live-pitch');
      liveMarkers.push({ dot });
    } else {
      const marker = make('span', 'live-note', NOTES[pc(midi)]);
      marker.setAttribute('aria-hidden', 'true');
      cell.append(marker);
      liveMarkers.push({ marker });
    }
  }
  const chord = detectedChord(liveNotes);
  const names = liveNotes.map(midi => NOTES[pc(midi)] + (Math.floor(midi / 12) - 1)).join(' · ');
  const output = $('live-reading');
  const hint = liveString >= 0 && liveNotes.length > 1 ? 'Play one string'
    : ambiguous ? (liveString < 0 ? 'Choose string for fret' : 'Outside string range')
    : outside ? 'Outside displayed frets' : '';
  output.textContent = [chord, names, hint].filter(Boolean).join(' · ') || liveMessage;
  output.hidden = !output.textContent;
}

function showLiveNotes(notes, message = '') {
  liveNotes = notes;
  liveMessage = message;
  paintLiveNotes();
}

function saveWorkspace() {
  const { song, root, scale, manualKey, keyProvider, tabProvider, chordProvider, section, customBpm } = state;
  const key = songKey(song);
  recentSongs.delete(key);
  recentSongs.set(key, { song, root, scale, manualKey, keyProvider, tabProvider, chordProvider, section, customBpm });
  if (recentSongs.size > 8) recentSongs.delete(recentSongs.keys().next().value);
  const recent = Array.from(recentSongs.values()).reverse().map(entry => ({
    ...entry, song: builtinSongs.has(entry.song.id) ? { id: entry.song.id } : entry.song,
  }));
  writePreference('workspace', {
    recent, tuning: state.tuningPreference, range: state.range, labelMode: state.labelMode,
    sound: state.sound, view: currentView, metronomeArmed: state.metronomeArmed,
    sourcesOpen: $('sources-popover').open,
  });
}

function saveCatalog() {
  const entries = Array.from(apiCache, ([url, { data, until }]) => ({ url, data, until }));
  writePreference('catalog', entries.filter(entry => entry.until > Date.now()).slice(-40));
}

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

function scheduleClick(context, destination, time) {
  const click = context.createOscillator();
  const envelope = context.createGain();
  click.frequency.value = 1200;
  envelope.gain.setValueAtTime(0.0001, time);
  envelope.gain.exponentialRampToValueAtTime(0.16, time + 0.002);
  envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.034);
  click.connect(envelope).connect(destination);
  click.onended = () => {
    click.disconnect();
    envelope.disconnect();
  };
  click.start(time);
  click.stop(time + 0.036);
}

function videoCountIn(onComplete, onError) {
  const bpm = $('metronome-bpm').valueAsNumber;
  const seconds = 60 / (Number.isFinite(bpm) && bpm > 0 ? bpm : 120);
  const timers = [];
  let channel;
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    timers.forEach(timer => clearTimeout(timer));
    channel?.disconnect();
    channel = undefined;
  };
  (async () => {
    try {
      const context = getAudioContext();
      if (context.state !== 'running') await context.resume();
      if (cancelled) return;
      channel = context.createGain();
      channel.connect(master);
      const start = context.currentTime + 0.035;
      const at = (time, callback) => timers.push(setTimeout(callback, Math.max(0, (time - context.currentTime) * 1000)));
      for (let i = 0; i < 4; i++) {
        const time = start + i * seconds;
        scheduleClick(context, channel, time);
      }
      at(start + 4 * seconds, () => {
        cancel();
        onComplete();
      });
    } catch {
      if (!cancelled) {
        cancel();
        queueMicrotask(onError);
      }
    }
  })();
  return cancel;
}

function setupMetronome() {
  const input = $('metronome-bpm');
  const decrease = $('bpm-down');
  const increase = $('bpm-up');
  const toggle = $('metronome-toggle');
  const players = [$('backing-playback'), $('recording-playback')];
  const minBpm = Number(input.min);
  const maxBpm = Number(input.max);
  const defaultBpm = input.valueAsNumber;
  let bpm = defaultBpm;
  let output;
  let timer;
  const playing = new Set();

  function setTempo(value) {
    if (Number.isFinite(value)) bpm = Math.min(maxBpm, Math.max(minBpm, Math.round(value)));
    input.value = bpm;
    decrease.disabled = bpm === minBpm;
    increase.disabled = bpm === maxBpm;
  }

  function editTempo(value) {
    setTempo(value);
    if (Number.isFinite(value)) {
      state.customBpm = bpm;
      saveWorkspace();
    }
  }

  function stop() {
    clearInterval(timer);
    output?.disconnect();
    output = undefined;
    toggle.removeAttribute('data-running');
  }

  async function start() {
    if (!state.metronomeArmed || output) return;
    let channel;
    try {
      const context = getAudioContext();
      channel = context.createGain();
      channel.connect(master);
      output = channel;
      if (context.state !== 'running') await context.resume();
      if (output !== channel) return;
      toggle.setAttribute('data-running', '');
      let lastBeat = context.currentTime + 0.015 - 60 / bpm;

      // Schedule on the audio clock ahead of the next timer callback.
      function tick() {
        const now = context.currentTime;
        const time = Math.max(lastBeat + 60 / bpm, now + 0.01);
        if (time > now + 0.1) return;
        lastBeat = time;
        scheduleClick(context, channel, time);
      }

      tick();
      timer = setInterval(tick, 25);
    } catch {
      if (output === channel) stop();
    }
  }

  function showLamp() {
    const armed = state.metronomeArmed;
    toggle.setAttribute('aria-pressed', String(armed));
    toggle.title = armed ? 'Metronome armed for playback' : 'Enable metronome during playback';
  }

  showLamp();
  toggle.addEventListener('click', () => {
    state.metronomeArmed = !state.metronomeArmed;
    showLamp();
    saveWorkspace();
    if (state.metronomeArmed) getAudioContext().resume().catch(() => {});
    else stop();
  });

  for (const player of players) {
    player.addEventListener('playing', () => {
      playing.add(player);
      start();
    });
    for (const event of ['pause', 'ended', 'emptied', 'error', 'waiting']) {
      player.addEventListener(event, () => {
        playing.delete(player);
        if (!playing.size) stop();
      });
    }
  }
  decrease.addEventListener('click', () => editTempo(bpm - 1));
  increase.addEventListener('click', () => editTempo(bpm + 1));
  input.addEventListener('change', () => editTempo(input.valueAsNumber));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') editTempo(input.valueAsNumber);
  });
  window.addEventListener('pagehide', stop);

  return songBpm => {
    if (document.activeElement !== input) {
      const suggested = Number(songBpm) > 0 ? Number(songBpm) : defaultBpm;
      setTempo(state.customBpm ?? suggested);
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
  updateMetronomeTempo(key.bpm);
  renderProvider('key', song.keySources ?? [], state.keyProvider);
  $('key-status').textContent = state.keyStatus;
  $('key-status').hidden = !state.keyStatus;
}

function renderBoard() {
  const board = $('fretboard');
  const left = $('fret-scroll').scrollLeft;
  const [start, end] = ranges[state.range];
  const notes = state.root == null ? [] : scaleNotes(state.root, state.scale);
  const byPitch = new Map(notes.map(note => [note.pitch, note]));
  const shape = state.selectedChord ? chordShape(state.selectedChord, state.tuning) : null;
  const chord = shape ? chordTones(state.selectedChord, shape, state.tuning) : [];
  const strings = tuningNotes(state.tuning);
  fretCells.length = 0;
  drawNeck(board, state.tuning, start, end, (cell, string, fret, midi) => {
    (fretCells[string] ??= [])[fret] = cell;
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
  });
  options($('live-string'), [[-1, 'Auto string'], ...strings.map((name, i) => [i, `${i + 1} · ${name.toUpperCase()}`])]);
  $('live-string').value = liveString;
  paintLiveNotes();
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
  const sources = publishedSources('tab');
  const source = sources[state.tabProvider];
  const showMelody = Boolean(!importedTab && song.melody);
  const section = publishedSources('chord')[state.chordProvider]?.sections?.[state.section];
  const shapes = !importedTab && !showMelody && section?.map(name => chordShape(name, state.tuning));
  const showVoicings = shapes?.length && shapes.every(Boolean);
  melodyTab = showMelody ? placeMelody(song.melody, state.tuning) : [];
  renderProvider('tab', sources, state.tabProvider);
  updateLink('tab', source);
  if (source?.url) {
    const action = source.search ? 'Find song tabs' : source.tutorial ? 'Open guitar tutorial' : 'Open song tab';
    $('tab-link-label').textContent = source.search || source.tutorial ? action : source.label;
    const label = `${action} for ${song.title} · ${source.label}`;
    $('tab-link').title = [label, source.note].filter(Boolean).join(' · ');
    $('tab-link').setAttribute('aria-label', label);
  }
  $('tab-panel').classList.toggle('full-score', Boolean(importedTab?.score));
  $('clear-tab').hidden = !importedTab;
  $('import-tab').hidden = !importedTab && !showMelody;
  $('tab-options').hidden = Boolean(importedTab || showMelody);
  $('tab-empty-help').hidden = $('tab-options').hidden || Boolean(showVoicings || tabMessage);
  $('tab-empty-help').textContent = 'Open a Guitar Pro, MusicXML, or text file to read the tab here.';
  $('phrase-heading').hidden = !showMelody && !showVoicings;
  $('phrase-heading').querySelector('h3').textContent = showVoicings ? state.section + ' · chord voicings' : 'Melody arrangement';
  $('phrase-heading').parentElement.hidden = !showMelody && !showVoicings && !importedTab?.score;
  $('play-tab').hidden = !showMelody;
  $('score-track-control').hidden = (importedTab?.tracks?.length ?? 0) < 2;
  $('score').hidden = !importedTab?.score;
  const textTab = $('tab');
  textTab.hidden = !showMelody && !showVoicings && !importedTab?.text;
  if (showVoicings) {
    const width = Math.max(4, ...section.map(name => name.length + 1));
    const labels = '    ' + section.map(name => name.padEnd(width)).join('');
    const lines = tuningNotes(state.tuning).map((string, i) => string.padEnd(2) + '|-' +
      shapes.map(shape => String(shape[5 - i] < 0 ? 'x' : shape[5 - i]).padEnd(width, '-')).join('') + '|');
    textTab.textContent = [labels, ...lines].join('\n');
  } else textTab.textContent = importedTab?.text ?? (showMelody ? tabText(melodyTab) : '');
  $('play-tab').disabled = !showMelody;
  const status = $('tab-status');
  status.textContent = tabMessage;
  status.hidden = !status.textContent;
  $('clear-tab').title = importedTab ? `Remove ${importedTab.name} from Fretless` : 'Remove imported tab';
  renderSources();
}

function clearTab() {
  tabRevision++;
  togglePaste(false);
  tabFollow.setScore();
  importedTab?.api?.destroy();
  importedTab = null;
  tabMessage = '';
  $('score').replaceChildren();
}

async function importTab(file, { remember = true } = {}) {
  togglePaste(false);
  const key = songKey(state.song);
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
      settings.player.playerMode = alphaTab.PlayerMode.EnabledExternalMedia;
      settings.player.scrollElement = $('score');
      settings.player.enableUserInteraction = false;
      settings.player.scrollMode = alphaTab.ScrollMode.OffScreen;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        settings.player.nativeBrowserSmoothScroll = false;
        settings.player.scrollSpeed = 0;
      }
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
    tabFollow.setScore();
    importedTab?.api?.destroy();
    $('score').replaceChildren();
    importedTab = next;
    tabMessage = '';
    renderTab();
    if (next.score) {
      options($('score-track'), next.tracks.map(track => [track.index, track.name || `Track ${track.index + 1}`]));
      next.api = new next.alphaTab.AlphaTabApi($('score'), next.settings);
      tabFollow.setScore(next.api, next.score, `${file.name}:${file.size}`);
      next.api.error.on(() => {
        if (importedTab !== next) return;
        tabMessage = 'This score could not be displayed.';
        renderTab();
      });
      next.api.renderScore(next.score, [next.tracks[0].index]);
    }
    if (remember) {
      await songTabFile(key, file).catch(() => {
        if (revision !== tabRevision || tabMessage) return;
        tabMessage = 'Tab open for this session. Browser storage is unavailable.';
        renderTab();
      });
    }
  } catch (error) {
    if (revision !== tabRevision) return;
    if (importedTab === next) clearTab();
    tabMessage = error.message.startsWith('This ') || error.message.startsWith('Choose ')
      ? error.message : 'Could not open this tab. Try a Guitar Pro, MusicXML, or text tab file.';
    renderTab();
  }
}

async function restoreTab(song) {
  if (importedTab || tabMessage) return;
  const revision = tabRevision;
  const file = await songTabFile(songKey(song)).catch(() => null);
  if (revision === tabRevision && song === state.song && file instanceof File) importTab(file, { remember: false });
}

function chordDiagram(name, shape) {
  const fretted = shape.filter(fret => fret > 0);
  const start = fretted.length && Math.max(...fretted) > 4 ? Math.min(...fretted) : 1;
  const rows = Math.max(4, Math.max(...shape) - start + 1);
  const markers = make('span', 'chord-strings');
  const grid = make('span', 'chord-diagram');
  grid.toggleAttribute('data-first-fret', start === 1);
  for (const fret of shape) markers.append(make('span', '', fret === -1 ? '×' : fret === 0 ? '○' : ''));
  for (let row = 0; row < rows; row++) for (const fret of shape) grid.append(make('span', `chord-slot${fret === start + row ? ' on' : ''}`));
  const tile = button('chord-card', undefined, () => {
    selectChord(name, shape);
  });
  tile.dataset.chord = name;
  tile.setAttribute('aria-pressed', String(state.selectedChord === name));
  const frets = shape.map(fret => fret < 0 ? 'muted' : fret === 0 ? 'open' : fret).join(', ');
  tile.setAttribute('aria-label', `${name} chord, low to high: ${frets}`);
  tile.title = `${name}: ${shape.map(fret => fret < 0 ? '×' : fret).join(' ')}`;
  for (const graphic of [markers, grid]) graphic.setAttribute('aria-hidden', 'true');
  const position = make('span', 'chord-start', start > 1 ? `${start}fr` : '');
  position.setAttribute('aria-hidden', 'true');
  tile.append(make('strong', '', name), markers, grid, position);
  return tile;
}

function selectChord(name, shape) {
  state.selectedChord = state.selectedChord === name ? null : name;
  renderBoard();
  document.querySelectorAll('#chords [data-chord], #progression [data-chord]').forEach(control => {
    control.setAttribute('aria-pressed', String(control.dataset.chord === state.selectedChord));
  });
  if (!state.selectedChord) return;
  const tuning = TUNINGS[state.tuning].midi;
  play(shape.flatMap((fret, i) => fret < 0 ? [] : [{ midi: tuning[5 - i] + fret, string: 5 - i, fret }]), 0.029, 0.62, 0.075);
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
  const progression = $('progression');
  progression.hidden = !sections.length;
  progression.replaceChildren(...(sections.length ? sequence : []).map((name, index) => {
    const shape = chordShape(name, state.tuning);
    const item = make('li', 'progression-item');
    const step = button('progression-step', undefined, () => shape && selectChord(name, shape));
    step.dataset.chord = name;
    step.setAttribute('aria-label', `Play step ${index + 1}, ${name}`);
    step.setAttribute('aria-pressed', String(state.selectedChord === name));
    step.disabled = !shape;
    step.append(make('span', 'progression-index', String(index + 1).padStart(2, '0')), make('strong', '', name));
    item.append(step);
    return item;
  }));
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
  renderTab();
}

function render() {
  videoPlayer.setSong(state.song);
  for (let root = 0; root < 12; root++) $('root').options[root + 1].text = rootName(root, state.scale);
  $('root').value = state.root ?? '';
  $('scale').value = state.scale;
  $('tuning').value = state.tuning;
  renderTrack();
  renderBoard();
  renderChords();
  if (currentView === 'tab-practice') exercises.open(state.tuning, practiceKey());
  saveWorkspace();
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
    saveCatalog();
    return data;
  }).catch(error => {
    apiCache.delete(url);
    throw error;
  });
  apiCache.set(url, entry);
  return entry.request;
}

async function loadSong(song, { keepView = false } = {}) {
  if (!keepView) showWorkspaceTab($('tab-play'));
  ++audioRevision;
  $('audio-status').textContent = '';
  const revision = ++keyRevision;
  stopPlayback();
  if (state.song !== song) clearTab();
  const recording = song.isrc || song.mbid ? {
    ...(song.isrc ? { isrc: song.isrc } : {}), ...(song.mbid ? { mbid: song.mbid } : {}),
  } : song.trackId ? { track: song.trackId } : null;
  const profile = recentSongs.get(songKey(song));
  if (profile?.song.keySources?.length && !song.keySources?.length) song.keySources = profile.song.keySources;
  const keyProvider = validIndex(profile?.keyProvider, song.keySources?.length) ? profile.keyProvider : 0;
  const key = song.keySources?.[keyProvider] ?? song;
  const lookup = recording && !song.keySources?.length;
  Object.assign(state, {
    song, tuning: state.tuningPreference ?? song.tuning ?? 'standard',
    root: profile && (profile.root === null || validIndex(profile.root, NOTES.length)) ? profile.root : key.root ?? null,
    scale: Object.hasOwn(SCALES, profile?.scale) ? profile.scale : key.mode ?? 'major',
    section: typeof profile?.section === 'string' ? profile.section : '',
    selectedChord: null, manualKey: profile?.manualKey === true, keyProvider,
    customBpm: Number.isFinite(profile?.customBpm) ? profile.customBpm : null,
    keyStatus: lookup && !profile?.manualKey ? 'Looking up key and tempo…' : song.keyStatus ?? '',
  });
  for (const kind of ['tab', 'chord']) {
    const name = `${kind}Provider`;
    state[name] = validIndex(profile?.[name], publishedSources(kind).length) ? profile[name] : 0;
  }
  $('query').value = '';
  closeSearch();
  render();
  restoreTab(song);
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
    $('track-title').focus({ preventScroll: true });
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
    const recent = Array.from(recentSongs.values(), entry => entry.song).reverse();
    const suggestions = new Map();
    for (const song of [...recent, ...examples]) if (!suggestions.has(songKey(song))) suggestions.set(songKey(song), song);
    showSearch(Array.from(suggestions.values()).slice(0, 6));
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
const workspaceTabs = Array.from(document.querySelectorAll('.workspace-tabs [role="tab"]'));

function showWorkspaceTab(tab, remember = true) {
  if (currentView === 'tab-practice' && tab.id !== currentView) {
    recorder?.leavePractice();
    exercises.close();
  }
  for (const item of workspaceTabs) {
    const active = item === tab;
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    $(item.getAttribute('aria-controls')).hidden = !active;
  }
  if (tab.id !== 'tab-play') closeSearch();
  currentView = tab.id;
  if (tab.id === 'tab-practice') exercises.open(state.tuning, practiceKey());
  tabFollow.refresh();
  if (remember) saveWorkspace();
}

for (const [index, tab] of workspaceTabs.entries()) {
  tab.addEventListener('click', () => showWorkspaceTab(tab));
  tab.addEventListener('keydown', event => {
    const tabs = workspaceTabs.length;
    const next = {
      ArrowLeft: (index + tabs - 1) % tabs,
      ArrowRight: (index + 1) % tabs,
      Home: 0,
      End: tabs - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    showWorkspaceTab(workspaceTabs[next]);
    workspaceTabs[next].focus();
  });
}
document.addEventListener('pointerdown', event => {
  if (!$('search-area').contains(event.target)) closeSearch();
});
// Practice follows the song's key; without one it uses A minor pentatonic.
const practiceKey = () => state.root == null ? { root: 9, scale: 'minorPentatonic' } : { root: state.root, scale: state.scale };
const exercises = setupExercises({
  context: getAudioContext,
  output: () => master,
  tone(midi, time, length, volume) {
    if (state.sound) noteAudio(midi, time, length, volume);
  },
});
const recorder = setupAudioRecorder(showLiveNotes, exercises);
$('live-string').addEventListener('change', () => {
  liveString = Number($('live-string').value);
  writePreference('live-string', liveString);
  paintLiveNotes();
});
$('sources-popover').open = savedWorkspace.sourcesOpen === true;
$('sources-popover').addEventListener('toggle', saveWorkspace);
labels.value = state.labelMode;
$('range').value = state.range;
$('sound').setAttribute('aria-pressed', String(state.sound));
$('sound').title = state.sound ? 'Mute sound' : 'Enable sound';
$('track-cover').addEventListener('load', event => { event.currentTarget.hidden = false; });
$('track-cover').addEventListener('error', event => { event.currentTarget.hidden = true; });
$('sound').addEventListener('click', () => {
  state.sound = !state.sound;
  if (!state.sound) stopPlayback();
  $('sound').setAttribute('aria-pressed', String(state.sound));
  const label = state.sound ? 'Mute sound' : 'Enable sound';
  $('sound').title = label;
  saveWorkspace();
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
  saveWorkspace();
});
$('chord-provider').addEventListener('change', () => {
  stopPlayback();
  Object.assign(state, { chordProvider: Number($('chord-provider').value), section: '', selectedChord: null });
  renderBoard();
  renderChords();
  saveWorkspace();
});
$('scale').addEventListener('change', () => {
  stopPlayback();
  state.scale = $('scale').value;
  if (state.song.root == null && !state.song.keySources?.length && state.root !== null) state.manualKey = true;
  render();
});
$('tuning').addEventListener('change', () => {
  stopPlayback();
  state.tuningPreference = state.tuning = $('tuning').value;
  render();
});
$('range').addEventListener('change', () => {
  stopPlayback();
  state.range = Number($('range').value);
  $('fret-scroll').scrollLeft = 0;
  renderBoard();
  saveWorkspace();
});
labels.addEventListener('change', event => {
  state.labelMode = event.target.value;
  renderBoard();
  saveWorkspace();
});
$('chord-section').addEventListener('change', () => {
  stopPlayback();
  state.section = $('chord-section').value;
  state.selectedChord = null;
  renderBoard();
  renderChords();
  saveWorkspace();
});
$('play-scale').addEventListener('click', () => {
  const start = 48 + state.root;
  const melody = [...SCALES[state.scale].intervals, 12].map(interval => start + interval);
  play(placeMelody(melody, state.tuning, ranges[state.range][0] + 2), 0.25, 0.38);
});
$('play-tab').addEventListener('click', () => play(melodyTab, 0.33, 0.46));
$('import-tab').addEventListener('click', () => $('tab-file').click());
$('import-tab-inline').addEventListener('click', () => $('tab-file').click());
function togglePaste(open) {
  $('paste-tab-form').hidden = !open;
  $('paste-tab').setAttribute('aria-expanded', String(open));
  if (open) $('paste-tab-text').focus();
  else $('paste-tab-form').reset();
}
$('paste-tab').addEventListener('click', () => togglePaste($('paste-tab-form').hidden));
$('cancel-paste').addEventListener('click', () => { togglePaste(false); $('paste-tab').focus(); });
$('paste-tab-form').addEventListener('submit', event => {
  event.preventDefault();
  const contents = $('paste-tab-text').value.trim();
  if (contents) importTab(new File([contents], state.song.title + '.txt', { type: 'text/plain' }));
});
$('tab-file').addEventListener('change', () => {
  const file = $('tab-file').files[0];
  $('tab-file').value = '';
  if (file) importTab(file);
});
$('clear-tab').addEventListener('click', async () => {
  const key = songKey(state.song);
  clearTab();
  renderTab();
  ($('tab-options').hidden ? $('import-tab') : $('import-tab-inline')).focus();
  const revision = tabRevision;
  try {
    await songTabFile(key, null);
  } catch {
    if (revision !== tabRevision) return;
    tabMessage = 'Could not remove the saved tab from browser storage.';
    renderTab();
  }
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

const videoPlayer = setupVideoPlayer(readApi, renderSources, () => showWorkspaceTab($('tab-play')), videoCountIn, recorder?.onVideoRewind, tabFollow.refresh);
const updateMetronomeTempo = setupMetronome();
showWorkspaceTab(workspaceTabs.find(tab => tab.id === currentView) ?? $('tab-play'), false);
loadSong(Array.from(recentSongs.values()).at(-1)?.song ?? SONGS[0], { keepView: true });
