import { normalizeSearch } from './search.js';
import { videoTimestamp, youtubeId, youtubeWatch } from './youtube.js';
import { readPreference, writePreference } from './preferences.js';

let playerApi;

function loadPlayer() {
  if (window.YT?.Player) return Promise.resolve(window.YT.Player);
  playerApi ??= new Promise(resolve => {
    const timeout = setTimeout(() => resolve(null), 2300);
    const ready = () => {
      clearTimeout(timeout);
      resolve(window.YT?.Player ?? null);
    };
    window.onYouTubeIframeAPIReady = ready;
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.addEventListener('error', ready, { once: true });
    document.head.append(script);
  });
  return playerApi;
}

export function setupVideoPlayer(readApi, onSourceChanged, showPlay, countIn, onPracticeStop, onReadyChanged) {
  const toggle = document.getElementById('video-toggle');
  const panel = document.getElementById('video-panel');
  const frame = document.getElementById('video-frame');
  const version = document.getElementById('video-version');
  const edit = document.getElementById('video-edit');
  const form = document.getElementById('video-form');
  const field = document.getElementById('video-url');
  const external = document.getElementById('video-open');
  const status = document.getElementById('video-status');
  const transport = document.getElementById('video-transport');
  const startField = document.getElementById('video-start');
  const endField = document.getElementById('video-end');
  const run = document.getElementById('video-run');
  const keyHint = document.getElementById('video-key');
  const count = document.getElementById('video-count');
  const volumeInput = document.getElementById('video-volume');
  const muteButton = document.getElementById('video-mute');
  const playView = document.getElementById('play-view');
  const savedAudio = readPreference('video-audio', null);
  const validVolume = value => Number.isInteger(value) && value >= 0 && value <= 100;
  let volume = validVolume(savedAudio?.volume) ? savedAudio.volume : 100;
  let muted = savedAudio?.muted === true;
  let audibleVolume = (validVolume(savedAudio?.audibleVolume) && savedAudio.audibleVolume) || volume || 100;
  let audioPreferenceSet = Boolean(savedAudio);
  let lastAudioSetting = -Infinity;
  let audioTimer;
  let song;
  let source;
  let original;
  let revision = 0;
  let activePlayer;
  let ready = false;
  let start = 0;
  let end = null;
  let duration = 0;
  let active = false;
  let seekAfterPause = false;
  let boundaryTimer;
  let cancelCount;
  const blocked = new Set();

  const storageKey = (name = 'fretless') => `${name}:youtube:${normalizeSearch(song.title)}:${normalizeSearch(song.artist)}`;

  function video(id, label, badge) {
    return { id, label, badge, url: youtubeWatch(id) };
  }

  function setMessage(text = '') {
    status.textContent = text;
    status.hidden = !text;
  }

  function setForm(open) {
    form.hidden = !open;
    edit.setAttribute('aria-expanded', String(open));
    if (!open) {
      field.value = '';
      field.setCustomValidity('');
    }
  }

  function setExternal(id) {
    external.href = id ? youtubeWatch(id) : `https://www.youtube.com/results?${new URLSearchParams({ search_query: `${song.title} ${song.artist} official` })}`;
    const label = id ? (source && source.id !== id ? 'Open original on YouTube' : 'Open on YouTube') : 'Find on YouTube';
    external.title = label;
    external.setAttribute('aria-label', label);
    external.firstElementChild.textContent = id ? 'arrow_outward' : 'search';
  }

  function setVersion(label = '') {
    version.textContent = label;
    version.hidden = !label;
  }

  function renderTransport() {
    run.toggleAttribute('data-playing', active);
    const label = active ? 'Pause and return to start' : 'Play with four-beat count-in';
    run.title = label + ' (Space)';
    run.setAttribute('aria-label', label);
    count.hidden = !cancelCount;
    keyHint.hidden = Boolean(cancelCount);
  }

  function renderAudio() {
    const silent = muted || volume === 0;
    const effectiveVolume = muted ? 0 : volume;
    muteButton.setAttribute('aria-pressed', String(silent));
    muteButton.title = silent ? 'Unmute video' : 'Mute video';
    volumeInput.value = effectiveVolume;
    volumeInput.setAttribute('aria-valuetext', silent ? 'Muted' : `${effectiveVolume}%`);
    volumeInput.style.setProperty('--position', `${effectiveVolume}%`);
  }

  function saveAudio() {
    if (volume > 0) audibleVolume = volume;
    audioPreferenceSet = true;
    writePreference('video-audio', { volume, muted, audibleVolume });
  }

  function applyAudio() {
    renderAudio();
    if (!ready) return;
    lastAudioSetting = performance.now();
    activePlayer.setVolume(volume);
    if (muted) activePlayer.mute();
    else activePlayer.unMute();
  }

  function readPlayerAudio() {
    if (!ready || document.hidden || performance.now() - lastAudioSetting < 700) return;
    const level = activePlayer.getVolume();
    const silent = activePlayer.isMuted();
    if (!validVolume(level) || typeof silent !== 'boolean' || (level === volume && silent === muted)) return;
    volume = level;
    muted = silent;
    renderAudio();
    saveAudio();
  }

  function stopTransport() {
    cancelCount?.();
    cancelCount = undefined;
    clearInterval(boundaryTimer);
    active = false;
    renderTransport();
  }

  function rewind() {
    stopTransport();
    if (!ready) return;
    const state = activePlayer.getPlayerState();
    seekAfterPause = state === 1;
    if (seekAfterPause) activePlayer.pauseVideo();
    else if (state === 2) activePlayer.seekTo(start, true);
    else {
      activePlayer.pauseVideo();
      activePlayer.cueVideoById({ videoId: source.id, startSeconds: start });
    }
  }

  function stopPractice() {
    onPracticeStop?.();
    rewind();
  }

  function readRange(save = true) {
    const nextStart = videoTimestamp(startField.value) ?? 0;
    const nextEnd = videoTimestamp(endField.value);
    const invalid = Number.isNaN(nextStart) || (duration > 0 && nextStart >= duration) ? startField
      : Number.isNaN(nextEnd) || (nextEnd !== null && (nextEnd <= nextStart || (duration > 0 && nextEnd > duration))) ? endField : null;
    for (const field of [startField, endField]) {
      if (field === invalid) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    }
    if (invalid) {
      const parsed = invalid === startField ? nextStart : nextEnd;
      setMessage(Number.isNaN(parsed) ? 'Enter a time like 1:23 or 83.'
        : invalid === startField ? 'Start must be before the video ends.'
        : nextEnd <= nextStart ? 'End must be after Start.' : 'End is past the video duration.');
      return false;
    }
    const changed = start !== nextStart || end !== nextEnd;
    start = nextStart;
    end = nextEnd;
    setMessage();
    if (save) {
      writePreference('video-range-' + source.id, { start: startField.value.trim(), end: endField.value.trim() });
      if (changed) rewind();
    }
    return true;
  }

  function runRange() {
    if (!ready) return;
    if (active) return stopPractice();
    if (!readRange()) return;
    const state = activePlayer.getPlayerState();
    // Keep a paused frame visible during the count-in when the clip is already loaded.
    if (state === 2) activePlayer.seekTo(start, true);
    else activePlayer.cueVideoById({ videoId: source.id, startSeconds: start });
    seekAfterPause = false;
    active = true;
    count.textContent = '';
    cancelCount = countIn(
      beat => { count.textContent = beat + ' / 4'; },
      () => {
        cancelCount = undefined;
        renderTransport();
        activePlayer.playVideo();
      },
      () => {
        rewind();
        setMessage('The count-in audio could not start. Try Play again.');
      },
    );
    renderTransport();
  }

  function watchRange(player) {
    clearInterval(boundaryTimer);
    boundaryTimer = setInterval(() => {
      if (end !== null && player.getCurrentTime() >= end) stopPractice();
    }, 60);
  }

  function releasePlayer() {
    const wasReady = ready;
    stopTransport();
    clearInterval(audioTimer);
    ready = false;
    seekAfterPause = false;
    duration = 0;
    transport.hidden = true;
    activePlayer?.destroy();
    activePlayer = null;
    frame.replaceChildren();
    frame.removeAttribute('aria-busy');
    if (wasReady) onReadyChanged();
  }

  function showUnavailable() {
    releasePlayer();
    frame.hidden = true;
    setExternal(original?.id);
    setVersion();
    setMessage(original ? 'Available on YouTube.' : 'No linked video.');
  }

  function queue() {
    const { videoAlternate: alternate, videoLesson: lesson } = song;
    const fallbacks = original?.badge === 'Your link' ? [] : [
      alternate && video(alternate.id, alternate.label, 'Live'),
      lesson && video(lesson.id, lesson.label, 'Lesson'),
    ];
    return [original, ...fallbacks]
      .filter((entry, index, all) => entry && !blocked.has(entry.id) && all.findIndex(other => other?.id === entry.id) === index);
  }

  async function play(candidates) {
    const token = ++revision;
    const [candidate, ...rest] = candidates;
    if (!candidate) {
      source = null;
      showUnavailable();
      onSourceChanged();
      return;
    }
    source = candidate;
    setVersion(candidate.badge);
    releasePlayer();
    const saved = readPreference('video-range-' + candidate.id, {});
    startField.value = typeof saved.start === 'string' ? saved.start : '';
    endField.value = typeof saved.end === 'string' ? saved.end : '';
    start = 0;
    end = null;
    frame.hidden = false;
    frame.setAttribute('aria-busy', 'true');
    setExternal(original?.id ?? candidate.id);
    setForm(false);
    setMessage();
    onSourceChanged();

    const Player = await loadPlayer();
    if (token !== revision) return;
    const player = document.createElement('iframe');
    player.title = `${song.title} — YouTube`;
    player.referrerPolicy = 'strict-origin-when-cross-origin';
    player.allow = 'autoplay; encrypted-media; picture-in-picture';
    player.allowFullscreen = true;
    const params = new URLSearchParams({ autoplay: '0', playsinline: '1', rel: '0', enablejsapi: '1', origin: location.origin });
    player.src = `https://www.youtube-nocookie.com/embed/${candidate.id}?${params}`;
    frame.replaceChildren(player);
    frame.removeAttribute('aria-busy');
    if (!Player) {
      setMessage('Practice controls are unavailable for this player.');
      return;
    }
    activePlayer = new Player(player, {
      events: {
        onReady: event => {
          if (token !== revision) return;
          activePlayer = event.target;
          ready = true;
          duration = event.target.getDuration();
          readRange(false);
          event.target.cueVideoById({ videoId: candidate.id, startSeconds: start });
          if (audioPreferenceSet) applyAudio();
          else readPlayerAudio();
          audioTimer = setInterval(readPlayerAudio, 300);
          transport.hidden = false;
          onReadyChanged();
        },
        onStateChange: event => {
          if (token !== revision) return;
          duration = event.target.getDuration() || duration;
          if (event.data === 1) {
            cancelCount?.();
            cancelCount = undefined;
            active = true;
            renderTransport();
            watchRange(event.target);
          } else {
            clearInterval(boundaryTimer);
            if (event.data === 0) {
              if (active) stopPractice();
              else rewind();
            }
            if (event.data === 2) {
              if (seekAfterPause) {
                seekAfterPause = false;
                event.target.seekTo(start, true);
              }
              if (!cancelCount) stopTransport();
            }
          }
        },
        onAutoplayBlocked: () => {
          if (token !== revision) return;
          rewind();
          setMessage('Playback was blocked. Use Play in the video.');
        },
        onError: event => {
          if (token !== revision) return;
          if ([100, 101, 150].includes(event.data)) blocked.add(candidate.id);
          play(rest);
        },
      },
    });
  }

  function close(restoreFocus = false) {
    revision++;
    panel.hidden = true;
    frame.hidden = true;
    releasePlayer();
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Show video');
    toggle.title = 'Show video';
    setForm(false);
    setMessage();
    if (restoreFocus) toggle.focus({ preventScroll: true });
  }

  async function open() {
    const token = ++revision;
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', 'Hide video');
    toggle.title = 'Hide video';
    if (original) return play(queue());

    setVersion();
    setExternal(null);
    setForm(false);
    const { trackId, mbid, isrc, title, artist } = song;
    if ((!trackId && !mbid && !isrc) && (!artist || song.melody)) return showUnavailable();
    setMessage('Finding video…');
    const params = new URLSearchParams({ title, artist });
    if (trackId) params.set('track', trackId);
    if (mbid) params.set('mbid', mbid);
    if (isrc) params.set('isrc', isrc);
    try {
      const result = await readApi(`/api/video?${params}`);
      if (token !== revision) return;
      const id = youtubeId(result.videoId);
      if (id && !field.value.trim()) {
        original = video(id, 'YouTube via MusicBrainz', 'Recording');
        return play(queue());
      }
    } catch {
      if (token !== revision) return;
    }
    showUnavailable();
  }

  toggle.addEventListener('click', () => panel.hidden ? open() : close());
  run.addEventListener('click', runRange);
  renderAudio();
  volumeInput.addEventListener('input', () => {
    volume = volumeInput.valueAsNumber;
    muted = false;
    applyAudio();
  });
  volumeInput.addEventListener('change', saveAudio);
  muteButton.addEventListener('click', () => {
    const silent = muted || volume === 0;
    if (volume === 0) volume = audibleVolume;
    muted = !silent;
    applyAudio();
    saveAudio();
  });
  for (const field of [startField, endField]) field.addEventListener('change', () => {
    if (ready) readRange();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== ' ' || event.defaultPrevented || event.ctrlKey || event.altKey ||
        event.metaKey || event.shiftKey || !ready || panel.hidden || playView.hidden) return;
    if (event.target !== toggle && event.target !== volumeInput &&
        event.target.closest?.('button, input, select, textarea, a, summary, [contenteditable]')) return;
    event.preventDefault();
    if (!event.repeat) runRange();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && cancelCount) rewind();
  });
  window.addEventListener('pagehide', () => { if (ready) rewind(); });
  document.getElementById('video-close').addEventListener('click', () => close(true));
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    close(true);
  });
  edit.addEventListener('click', () => {
    setForm(form.hidden);
    if (!form.hidden) field.focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const id = youtubeId(field.value);
    if (!id) {
      field.setCustomValidity('Enter a YouTube video link.');
      field.reportValidity();
      field.focus();
      return;
    }
    try { localStorage.setItem(storageKey(), id); } catch { /* Playback still works without storage. */ }
    original = video(id, 'YouTube · your link', 'Your link');
    blocked.delete(id);
    showPlay();
    toggle.focus({ preventScroll: true });
    open();
  });
  field.addEventListener('input', () => field.setCustomValidity(''));

  return {
    clock() {
      if (!ready) return null;
      return {
        id: source.id,
        time: activePlayer.getCurrentTime(),
        duration,
        playing: activePlayer.getPlayerState() === 1,
      };
    },
    setSong(next) {
      if (song === next) return;
      close();
      song = next;
      let saved;
      try { saved = youtubeId(localStorage.getItem(storageKey()) ?? localStorage.getItem(storageKey('fret-atlas'))); } catch { /* Use the built-in video. */ }
      const id = saved ?? youtubeId(song.youtube);
      original = id ? video(id, saved ? 'YouTube · your link' : 'YouTube · official upload', saved ? 'Your link' : 'Recording') : null;
      source = null;
    },
    source: () => source,
    recording: () => original,
  };
}
