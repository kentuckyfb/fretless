import { readPreference, writePreference } from './preferences.js';
import { videoTimestamp } from './youtube.js';

function formatTime(seconds) {
  const millis = Math.round(seconds * 1000);
  const minutes = Math.floor(millis / 60000);
  const whole = String(Math.floor(millis / 1000) % 60).padStart(2, '0');
  const fraction = String(millis % 1000).padStart(3, '0').replace(/0+$/, '');
  return `${minutes}:${whole}${fraction ? '.' + fraction : ''}`;
}

export function setupTabFollow(getClock) {
  const scoreView = document.getElementById('score');
  const tools = document.getElementById('tab-follow-tools');
  const toggle = document.getElementById('tab-follow');
  const offsetField = document.getElementById('tab-offset');
  const mark = document.getElementById('tab-mark-start');
  const workspace = document.getElementById('play-view');
  const stored = readPreference('tab-video-offsets', {});
  const offsets = new Map(Object.entries(stored ?? {}));
  let following = readPreference('tab-follows-video', true) !== false;
  let tab;
  let alignmentKey;
  let offset = 0;
  let lastTime;
  let timer;

  function sync() {
    const video = getClock();
    if (!tab || !video || !Number.isFinite(video.time)) return;
    const { api, origin } = tab;
    const elapsed = video.time - offset;
    const time = origin + Math.max(0, elapsed * 1000);
    const duration = Math.max(time + 1, ((video.duration || 0) - offset) * 1000 + origin);
    const mappingChanged = tab.hasSyncPoints && tab.duration !== duration;
    tab.duration = duration;
    const endTime = Math.max(0, api.endTime - 1);
    const position = tab.hasSyncPoints ? time : Math.min(time, endTime);
    const playing = video.playing && elapsed >= 0 && (tab.hasSyncPoints || position < endTime);
    if (playing && api.playerState === 0) api.play();
    if (!playing && api.playerState !== 0) api.pause();
    if (position === lastTime && !mappingChanged) return;
    lastTime = position;
    api.player.output.updatePosition(position);
    if (!playing) {
      // alphaTab places the cursor across two animation frames.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (tab?.api !== api || lastTime !== position || !scoreView.hasAttribute('data-follow-video')) return;
        if (elapsed <= 0) scoreView.scrollTop = 0;
        else api.scrollToCursor();
      }));
    }
  }

  function refresh() {
    const video = tab?.api.isReadyForPlayback && getClock();
    tools.hidden = !video;
    const key = video ? `${video.id}:${tab.fileKey}` : undefined;
    if (key !== alignmentKey) {
      alignmentKey = key;
      offset = offsets.get(key);
      if (!Number.isFinite(offset) || offset < 0) offset = (tab?.origin ?? 0) / 1000;
      offsetField.value = offset ? formatTime(offset) : '';
      offsetField.removeAttribute('aria-invalid');
      offsetField.setCustomValidity('');
    }
    toggle.setAttribute('aria-pressed', String(following));
    const active = Boolean(video && following && !workspace.hidden);
    scoreView.toggleAttribute('data-follow-video', active);
    clearInterval(timer);
    lastTime = undefined;
    if (active) {
      sync();
      timer = setInterval(sync, 70);
    } else if (tab && tab.api.playerState !== 0) {
      tab.api.pause();
    }
  }

  function setOffset(next) {
    offset = next;
    offsetField.value = offset ? formatTime(offset) : '';
    offsetField.removeAttribute('aria-invalid');
    offsetField.setCustomValidity('');
    offsets.delete(alignmentKey);
    offsets.set(alignmentKey, offset);
    while (offsets.size > 24) offsets.delete(offsets.keys().next().value);
    writePreference('tab-video-offsets', Object.fromEntries(offsets));
    refresh();
  }

  toggle.addEventListener('click', () => {
    following = !following;
    writePreference('tab-follows-video', following);
    refresh();
  });
  offsetField.addEventListener('change', () => {
    const video = getClock();
    if (!video || !alignmentKey) return;
    const value = videoTimestamp(offsetField.value) ?? (tab.origin / 1000);
    if (Number.isNaN(value) || (video.duration > 0 && value >= video.duration)) {
      offsetField.setAttribute('aria-invalid', 'true');
      offsetField.setCustomValidity('Enter a timestamp within the video, like 0:12.5.');
      offsetField.reportValidity();
    } else setOffset(value);
  });
  offsetField.addEventListener('input', () => offsetField.setCustomValidity(''));
  mark.addEventListener('click', () => {
    const video = getClock();
    if (alignmentKey && Number.isFinite(video?.time) && video.time < video.duration) setOffset(video.time);
  });

  return {
    setScore(api, score, fileKey) {
      tab = undefined;
      alignmentKey = undefined;
      if (api) {
        const points = score.exportFlatSyncPoints();
        const start = points.find(point => point.barIndex === 0 && point.barOccurence === 0 && point.barPosition === 0);
        const attached = { api, fileKey, origin: Math.max(0, start?.millisecondOffset ?? 0), hasSyncPoints: points.length > 0, duration: 0 };
        tab = attached;
        // The score follows the video. The score's own transport cannot seek or start it.
        api.player.output.handler = {
          get backingTrackDuration() { return attached.duration; },
          playbackRate: 1,
          masterVolume: 1,
          seekTo() {},
          play() {},
          pause() {},
        };
        api.playerReady.on(() => { if (tab === attached) refresh(); });
        api.renderFinished.on(() => { if (tab === attached) refresh(); });
      }
      refresh();
    },
    refresh,
  };
}
