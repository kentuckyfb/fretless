import { normalizeSearch } from './search.js';
import { youtubeId, youtubeWatch } from './youtube.js';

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

export function setupVideoPlayer(readApi, onSourceChanged, showPlay) {
  const toggle = document.getElementById('video-toggle');
  const panel = document.getElementById('video-panel');
  const frame = document.getElementById('video-frame');
  const version = document.getElementById('video-version');
  const edit = document.getElementById('video-edit');
  const form = document.getElementById('video-form');
  const field = document.getElementById('video-url');
  const external = document.getElementById('video-open');
  const status = document.getElementById('video-status');
  let song;
  let source;
  let original;
  let revision = 0;
  let activePlayer;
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

  function releasePlayer() {
    activePlayer?.destroy();
    activePlayer = null;
    frame.replaceChildren();
    frame.removeAttribute('aria-busy');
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

  async function play(candidates, muted = false) {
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
    const params = new URLSearchParams({ autoplay: '1', playsinline: '1', mute: muted ? '1' : '0', rel: '0', enablejsapi: '1', origin: location.origin });
    player.src = `https://www.youtube-nocookie.com/embed/${candidate.id}?${params}`;
    frame.replaceChildren(player);
    frame.removeAttribute('aria-busy');
    if (!Player) return;
    activePlayer = new Player(player, {
      events: {
        onReady: event => {
          if (token !== revision) return;
          if (muted) event.target.mute();
          event.target.playVideo();
        },
        onAutoplayBlocked: event => {
          if (token !== revision || muted) return;
          muted = true;
          event.target.mute();
          event.target.playVideo();
        },
        onError: event => {
          if (token !== revision) return;
          if ([100, 101, 150].includes(event.data)) blocked.add(candidate.id);
          play(rest, muted);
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
    revision++;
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
