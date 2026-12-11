import { createGuitarNoteDetector, guitarPitch, livePitchWindow } from './audio-analysis.js';
import { NOTES, TUNINGS, pc } from './music.js';
import { readPreference, writePreference } from './preferences.js';

const inputErrors = {
  NotAllowedError: 'Allow microphone access in site settings.',
  NotFoundError: 'No recording input found.',
  NotReadableError: 'Input unavailable. Check your device and other audio apps.',
  OverconstrainedError: 'Choose an available input.',
};

async function recordingStore(name, mode, operate) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('fretless-recordings', 2);
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) request.result.createObjectStore('settings');
      if (event.oldVersion < 2) request.result.createObjectStore('takes', { keyPath: 'id', autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(name, mode);
      const request = operate(transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

function recordingFolder(value) {
  return recordingStore('settings', value ? 'readwrite' : 'readonly', store =>
    value ? store.put(value, 'folder') : store.get('folder'));
}

export function setupAudioRecorder(onLiveNotes) {
  const element = id => document.getElementById(id);
  const menu = element('board-settings');
  const connect = element('connect-input');
  const connectLabel = element('connect-input-label');
  const inputControls = element('input-controls');
  const input = element('recording-input');
  const channelControl = element('input-channel-control');
  const inputChannel = element('input-channel');
  const disconnect = element('disconnect-input');
  const record = element('record-toggle');
  const liveToggle = element('live-guitar');
  const playView = element('play-view');
  const level = element('input-level');
  const time = element('record-time');
  const take = element('recording-take');
  const playback = element('recording-playback');
  const takeSeek = element('take-seek');
  const save = element('save-recording');
  const takeSelect = element('recorded-takes');
  const removeTake = element('remove-take');
  const status = element('recorder-status');
  const devices = navigator.mediaDevices;
  const tuner = element('tuner');
  const tunerConnect = element('tuner-connect');
  const tunerInputStatus = element('tuner-input-status');
  const preset = element('tuner-preset');
  const shift = element('tuner-shift');
  const strings = element('tuner-strings');
  const note = element('tuner-note');
  const centsOutput = element('tuner-cents');
  const tunerStatus = element('tuner-status');
  const monitorButton = element('tuner-monitor');
  const folderSetting = element('settings-record-folder');
  const saveStatus = element('record-save-status');
  const recordingFeedback = element('record-feedback');
  const recordingInputSettings = element('record-input-settings');
  const openTake = element('open-take');
  const openBacking = element('open-backing');
  const backingTrack = element('backing-track');
  const backingPlayback = element('backing-playback');
  const savedAudio = readPreference('audio', {});

  let stream;
  let recordingStream;
  let activeInput = '';
  let channelKey = '';
  let routeChannel;
  let connecting = false;
  let recorder;
  let startedAt = 0;
  let stopMeter;
  let takeUrl;
  const takes = new Map();
  let currentTake;
  let finalizing = false;
  let monitor;
  let smoothedMidi;
  let targets;
  let selectedString = Number.isInteger(savedAudio.string) && savedAudio.string >= -1 && savedAudio.string < 6 ? savedAudio.string : -1;
  let preferredInput = typeof savedAudio.input === 'string' ? savedAudio.input : '';
  const preferredChannels = new Map(Object.entries(savedAudio.channels ?? {}));
  let preferredMonitoring = savedAudio.monitoring === true;
  let lastPitch = 0;
  const recentPitches = [];
  let folder;
  let backingUrl;
  let liveEnabled = false;
  let displayedNotes = '';
  const liveFrames = new Map();

  function resetLive(message = '') {
    liveFrames.clear();
    displayedNotes = '';
    onLiveNotes([], message);
  }

  function trackLive(notes) {
    const heard = new Set(notes);
    for (const [midi, frame] of liveFrames) {
      if (heard.has(midi)) {
        frame.hits++;
        frame.misses = 0;
      } else if (++frame.misses > 1 || frame.hits < 2) {
        liveFrames.delete(midi);
      }
    }
    for (const midi of heard) if (!liveFrames.has(midi)) liveFrames.set(midi, { hits: 1, misses: 0 });
    const stable = Array.from(liveFrames).filter(([, frame]) => frame.hits >= 2).map(([midi]) => midi).sort((a, b) => a - b);
    const signature = stable.join(',');
    if (signature === displayedNotes) return;
    displayedNotes = signature;
    onLiveNotes(stable, 'Play your guitar');
  }

  function saveAudioPreferences() {
    writePreference('audio', {
      preset: preset.value, shift: shift.value, string: selectedString,
      input: preferredInput, monitoring: preferredMonitoring, channels: Object.fromEntries(preferredChannels),
    });
  }

  function clock(seconds) {
    const elapsed = Math.floor(seconds);
    return Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0');
  }

  function bindTransport(audio, button, seek, counter, name, available, fallbackDuration = () => 0) {
    function sync() {
      const ready = available();
      const playing = ready && !audio.paused && !audio.ended;
      const label = (playing ? 'Pause ' : 'Play ') + name;
      button.disabled = !ready;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.toggleAttribute('data-playing', playing);
      const buffered = audio.buffered;
      const bufferedEnd = buffered.length ? buffered.end(buffered.length - 1) : 0;
      const duration = ready ? (Number.isFinite(audio.duration) ? audio.duration : fallbackDuration() || bufferedEnd) : 0;
      seek.disabled = duration <= 0;
      seek.max = duration;
      seek.value = Math.min(duration, audio.currentTime);
      const progress = duration > 0 ? Number(seek.value) / duration * 100 : 0;
      seek.style.setProperty('--position', progress + '%');
      if (ready) counter.textContent = clock(audio.currentTime);
    }
    for (const event of ['loadedmetadata', 'durationchange', 'progress', 'timeupdate', 'play', 'pause', 'ended', 'emptied']) {
      audio.addEventListener(event, sync);
    }
    button.addEventListener('click', () => {
      if (audio.paused || audio.ended) {
        audio.play().catch(error => {
          if (error.name !== 'AbortError') showSaveStatus('Could not play this ' + name + '.');
        });
      } else {
        audio.pause();
      }
    });
    seek.addEventListener('input', () => {
      audio.currentTime = Number(seek.value);
      sync();
    });
    return sync;
  }

  const syncTake = bindTransport(playback, element('take-play'), takeSeek, time, 'take',
    () => Boolean(currentTake && !recorder && !finalizing), () => currentTake?.duration ?? 0);
  const syncBacking = bindTransport(backingPlayback, element('backing-play'), element('backing-seek'),
    element('backing-time'), 'backing track', () => !backingTrack.hidden);

  function clearBacking() {
    backingPlayback.pause();
    backingPlayback.removeAttribute('src');
    backingPlayback.load();
    if (backingUrl) URL.revokeObjectURL(backingUrl);
    backingUrl = undefined;
    backingTrack.hidden = true;
    element('backing-time').textContent = '0:00';
    syncBacking();
  }

  openBacking.addEventListener('change', () => {
    const file = openBacking.files[0];
    if (!file) return;
    clearBacking();
    backingUrl = URL.createObjectURL(file);
    backingPlayback.src = backingUrl;
    backingPlayback.title = file.name;
    backingTrack.hidden = false;
    syncBacking();
    openBacking.value = '';
  });
  element('close-backing').addEventListener('click', () => {
    clearBacking();
    openBacking.focus({ preventScroll: true });
  });

  recordingInputSettings.addEventListener('click', () => {
    element('tab-settings').click();
    (stream ? input : connect).focus({ preventScroll: true });
  });

  function showSaveStatus(message, inputIssue = false) {
    saveStatus.textContent = message;
    recordingFeedback.hidden = !message;
    recordingFeedback.toggleAttribute('data-input-issue', inputIssue);
    recordingInputSettings.hidden = !inputIssue;
  }

  function setFolder(next) {
    folder = next;
    element('record-folder-name').textContent = next.name;
    folderSetting.title = 'Recording folder · ' + next.name;
  }

  recordingFolder().then(saved => {
    if (saved && !folder) setFolder(saved);
  }).catch(() => {});

  async function chooseFolder() {
    if (!window.showDirectoryPicker) {
      showSaveStatus('Use Download to save a take in this browser.');
      return;
    }
    try {
      const next = await window.showDirectoryPicker({ id: 'fretless-takes', mode: 'readwrite' });
      setFolder(next);
      try {
        await recordingFolder(next);
        showSaveStatus('Saving to ' + next.name);
      } catch {
        showSaveStatus('Saving to ' + next.name + ' for this session.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') showSaveStatus('Could not open that folder.');
    }
  }
  folderSetting.addEventListener('click', chooseFolder);

  function highlightString(index) {
    Array.from(strings.children).forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === selectedString + 1));
      button.classList.toggle('sounding-target', i === index + 1 && index >= 0);
    });
  }

  preset.replaceChildren(...Object.entries(TUNINGS).map(([id, tuning]) => new Option(tuning.name, id)));
  preset.value = Object.hasOwn(TUNINGS, savedAudio.preset) ? savedAudio.preset : 'standard';
  shift.replaceChildren(...Array.from({ length: 11 }, (_, i) => {
    const steps = i - 5;
    return new Option((steps > 0 ? '+' + steps : String(steps)) + ' st', steps);
  }));
  shift.value = Array.from(shift.options).some(option => option.value === savedAudio.shift) ? savedAudio.shift : '0';

  function showPitch(midi) {
    if (midi === undefined) {
      recentPitches.length = 0;
      smoothedMidi = undefined;
      note.hidden = selectedString < 0 || !stream;
      note.textContent = selectedString < 0 ? '' : noteName(targets[selectedString]);
      centsOutput.hidden = true;
      tunerStatus.textContent = stream ? 'Pluck one string' : '';
      tuner.removeAttribute('data-locked');
      tuner.removeAttribute('data-reading');
      highlightString(-1);
      return;
    }
    const index = selectedString < 0
      ? targets.reduce((nearest, candidate, i) => Math.abs(candidate - midi) < Math.abs(targets[nearest] - midi) ? i : nearest, 0)
      : selectedString;
    const target = targets[index];
    if (Math.abs(midi - target) > 1.8) {
      smoothedMidi = undefined;
      note.hidden = selectedString < 0;
      note.textContent = selectedString < 0 ? '' : noteName(target);
      centsOutput.hidden = true;
      tunerStatus.textContent = selectedString < 0 ? 'Pluck one string' : 'Pluck ' + noteName(target);
      tuner.removeAttribute('data-locked');
      tuner.removeAttribute('data-reading');
      highlightString(-1);
      return;
    }
    smoothedMidi = Math.abs(midi - smoothedMidi) < 0.8 ? smoothedMidi + 0.36 * (midi - smoothedMidi) : midi;
    const cents = Math.round((smoothedMidi - target) * 100);
    const locked = Math.abs(cents) <= (tuner.hasAttribute('data-locked') ? 6 : 3);
    note.textContent = noteName(target);
    note.hidden = false;
    highlightString(index);
    centsOutput.textContent = (cents > 0 ? '+' : '') + cents + '¢';
    centsOutput.hidden = false;
    tunerStatus.textContent = locked ? 'In tune' : cents < 0 ? 'Flat' : 'Sharp';
    tuner.style.setProperty('--needle-angle', (Math.max(-50, Math.min(50, cents)) * 1.3) + 'deg');
    tuner.toggleAttribute('data-locked', locked);
    tuner.setAttribute('data-reading', '');
  }

  function readPitch(hz) {
    const now = performance.now();
    if (!hz) {
      if (now - lastPitch > 260 && recentPitches.length) showPitch();
      return;
    }
    lastPitch = now;
    recentPitches.push(69 + 12 * Math.log2(hz / 440));
    if (recentPitches.length > 5) recentPitches.shift();
    if (recentPitches.length < 3) return;
    const sorted = recentPitches.slice().sort((a, b) => a - b);
    showPitch(sorted[Math.floor(sorted.length / 2)]);
  }

  function noteName(midi) {
    return NOTES[pc(midi)] + (Math.floor(midi / 12) - 1);
  }

  function setTargets() {
    targets = TUNINGS[preset.value].midi.slice().reverse().map(midi => midi + Number(shift.value));
    strings.replaceChildren(...['Auto', ...targets.map(noteName)].map((label, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      if (i) button.setAttribute('aria-label', 'String ' + (7 - i) + ', ' + label);
      button.addEventListener('click', () => {
        selectedString = i - 1;
        showPitch();
        saveAudioPreferences();
      });
      return button;
    }));
    showPitch();
    saveAudioPreferences();
  }

  function setMonitoring(enabled) {
    monitor?.gain.setTargetAtTime(enabled ? 0.75 : 0, monitor.context.currentTime, 0.01);
    monitorButton.setAttribute('aria-pressed', String(enabled));
  }

  setTargets();
  preset.addEventListener('change', setTargets);
  shift.addEventListener('change', setTargets);
  monitorButton.addEventListener('click', () => {
    if (!monitor) return;
    preferredMonitoring = monitorButton.getAttribute('aria-pressed') !== 'true';
    setMonitoring(preferredMonitoring);
    saveAudioPreferences();
  });

  function render(message = status.textContent) {
    const recording = recorder?.state === 'recording';
    const busy = connecting || finalizing || Boolean(recorder);
    connect.hidden = Boolean(stream);
    connect.disabled = connecting;
    connectLabel.textContent = connecting ? 'Connecting…' : 'Connect';
    inputControls.hidden = !stream;
    channelControl.hidden = !routeChannel;
    tunerConnect.hidden = Boolean(stream);
    tunerConnect.disabled = connecting;
    tunerConnect.textContent = connecting ? 'Connecting…' : 'Connect input';
    monitorButton.disabled = !monitor;
    input.disabled = busy;
    inputChannel.disabled = busy;
    disconnect.disabled = busy;
    record.disabled = connecting || finalizing || Boolean(recorder && !recording);
    liveToggle.disabled = connecting || !window.AudioContext;
    record.title = recording ? 'Stop recording' : finalizing ? 'Saving take' : 'Start recording';
    record.setAttribute('aria-label', record.title);
    record.toggleAttribute('data-recording', recording);
    element('tab-play').toggleAttribute('data-recording', recording);
    if (!recorder) time.textContent = '0:00';
    take.hidden = !currentTake || Boolean(recorder) || finalizing;
    save.hidden = take.hidden;
    removeTake.hidden = take.hidden;
    takeSeek.hidden = take.hidden;
    level.hidden = !take.hidden;
    syncTake();
    status.textContent = message;
    status.hidden = !message;
    tunerInputStatus.textContent = message;
    tunerInputStatus.hidden = !message;
    if (message) showSaveStatus(message, !stream && Boolean(devices?.getUserMedia && window.MediaRecorder));
  }

  if (!devices?.getUserMedia || !window.MediaRecorder) {
    render('Recording is unavailable in this browser.');
    connect.disabled = true;
    tunerConnect.disabled = true;
    record.disabled = true;
    liveToggle.disabled = true;
    return;
  }

  async function refreshInputs() {
    const current = stream;
    if (!current) return;
    const track = current.getAudioTracks()[0];
    let listed = [];
    try { listed = await devices.enumerateDevices(); } catch { /* Keep the active input in the list. */ }
    if (stream !== current) return;
    const inputs = listed.filter(device => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default');
    const choices = [new Option('System default', ''), ...inputs.map((device, index) =>
      new Option(device.label || 'Input ' + (index + 1), device.deviceId))];
    if (activeInput && !choices.some(option => option.value === activeInput)) {
      choices.push(new Option(track.label || 'Connected input', activeInput));
    }
    input.replaceChildren(...choices);
    input.value = activeInput;
    input.title = !activeInput && track.label ? 'System default · ' + track.label : input.selectedOptions[0]?.text ?? '';
  }

  function startMeter(next, channels) {
    let context;
    let analyser;
    let mono;
    let detectNotes;
    let tunerSize;
    recordingStream = next;
    try {
      context = new AudioContext({ latencyHint: 'interactive' });
      analyser = context.createAnalyser();
      // Keep enough samples for low guitar notes without waiting on an oversized window.
      tunerSize = Math.max(4096, 2 ** Math.ceil(Math.log2(context.sampleRate * 0.065)));
      analyser.fftSize = Math.max(tunerSize, livePitchWindow(context.sampleRate));
      detectNotes = createGuitarNoteDetector(context.sampleRate);
      const source = context.createMediaStreamSource(next);
      source.connect(analyser);
      monitor = context.createGain();
      monitor.gain.value = 0;
      source.connect(monitor).connect(context.destination);
      if (channels > 1) {
        try {
          const splitter = context.createChannelSplitter(channels);
          mono = new MediaStreamAudioDestinationNode(context, { channelCount: 1, channelCountMode: 'explicit' });
          routeChannel = channel => {
            source.disconnect();
            splitter.disconnect();
            if (channel === 'all') {
              source.connect(analyser);
              source.connect(monitor);
              recordingStream = next;
            } else {
              source.connect(splitter);
              splitter.connect(analyser, Number(channel));
              splitter.connect(monitor, Number(channel));
              splitter.connect(mono, Number(channel));
              recordingStream = mono.stream;
            }
          };
          inputChannel.replaceChildren(new Option('All channels', 'all'), ...Array.from({ length: channels }, (_, index) =>
            new Option('Channel ' + (index + 1), index)));
          inputChannel.value = preferredChannels.get(channelKey) ?? 'all';
          if (!inputChannel.value) inputChannel.value = 'all';
          routeChannel(inputChannel.value);
        } catch {
          // Keep using the device stream if channel routing is unavailable.
          source.disconnect();
          source.connect(analyser);
          source.connect(monitor);
          routeChannel = undefined;
          recordingStream = next;
        }
      }
      context.resume().catch(() => {});
    } catch {
      // Recording does not depend on Web Audio.
      analyser = undefined;
    }
    const samples = new Float32Array(analyser?.fftSize ?? 0);
    const tunerSamples = samples.subarray(samples.length - tunerSize);
    let meterTick = 0;
    const timer = setInterval(() => {
      if (analyser) {
        analyser.getFloatTimeDomainData(samples);
        if (!tuner.hidden) readPitch(guitarPitch(tunerSamples, context.sampleRate));
        else if (recentPitches.length) showPitch();
        if (liveEnabled && !playView.hidden && !document.hidden) {
          if (++meterTick % 2 === 0) trackLive(detectNotes(samples));
        } else if (liveFrames.size) resetLive(liveEnabled ? 'Play your guitar' : '');
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        level.value = Math.max(0, 1 + (20 * Math.log10(peak)) / 60);
      }
      if (recorder?.state === 'recording') {
        const elapsed = clock((performance.now() - startedAt) / 1000);
        if (time.textContent !== elapsed) time.textContent = elapsed;
      }
    }, 30);
    stopMeter = () => {
      clearInterval(timer);
      for (const track of mono?.stream.getTracks() ?? []) track.stop();
      context?.close().catch(() => {});
      level.value = 0;
    };
    return Boolean(analyser);
  }

  function releaseInput() {
    if (recorder?.state === 'recording') recorder.stop();
    setMonitoring(false);
    monitor = undefined;
    stopMeter?.();
    stopMeter = undefined;
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = undefined;
    recordingStream = undefined;
    routeChannel = undefined;
    if (liveEnabled) resetLive('Connect a guitar input');
    showPitch();
  }

  async function connectInput(deviceId) {
    if (connecting || recorder) return;
    const trigger = document.activeElement;
    connecting = true;
    showSaveStatus('');
    render('');
    let message = '';
    try {
      const audio = { channelCount: { ideal: 2 }, latency: { ideal: 0.01 }, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      let requestedInput = deviceId ?? preferredInput;
      if (requestedInput) audio.deviceId = { exact: requestedInput };
      const next = await devices.getUserMedia({ audio }).catch(error => {
        if (deviceId !== undefined || !requestedInput || !['NotFoundError', 'OverconstrainedError'].includes(error.name)) throw error;
        delete audio.deviceId;
        preferredInput = '';
        requestedInput = '';
        saveAudioPreferences();
        return devices.getUserMedia({ audio });
      });
      const track = next.getAudioTracks()[0];
      if (track?.readyState !== 'live') {
        for (const item of next.getTracks()) item.stop();
        throw new Error('Input unavailable');
      }
      releaseInput();
      stream = next;
      activeInput = requestedInput === 'default' ? '' : requestedInput;
      const settings = track.getSettings();
      channelKey = settings.deviceId || activeInput || track.label;
      const channels = Number.isInteger(settings.channelCount) ? Math.min(settings.channelCount, 32) : 1;
      const meterReady = startMeter(next, channels);
      if (liveEnabled) resetLive(meterReady ? 'Play your guitar' : 'Live notes unavailable');
      if (monitor) setMonitoring(preferredMonitoring);
      if (deviceId !== undefined) {
        preferredInput = deviceId;
        saveAudioPreferences();
      }
      showPitch();
      track.addEventListener('ended', () => {
        if (stream !== next) return;
        releaseInput();
        render('Input disconnected.');
      }, { once: true });
      await refreshInputs();
      if (stream !== next) message = 'Input disconnected.';
    } catch (error) {
      input.value = activeInput;
      message = inputErrors[error.name] ?? 'Could not connect to the audio input.';
    } finally {
      connecting = false;
      render(message);
      if (document.activeElement === document.body) {
        if (trigger === tunerConnect && !tuner.hidden) (stream ? tuner : tunerConnect).focus({ preventScroll: true });
        else if (!menu.hidden && (trigger === connect || trigger === input)) (stream ? input : connect).focus({ preventScroll: true });
      }
    }
  }

  const takeNumber = id => String(id).padStart(3, '0');
  const takeLabel = item => item.name ?? (Number.isInteger(item.id) ? 'Take ' + takeNumber(item.id) : 'Unsaved take');

  function fileName(item) {
    if (item.name) return item.name;
    const container = item.blob.type.split(';')[0].split('/')[1];
    const extension = { webm: 'webm', ogg: 'ogg', mp4: 'm4a', wav: 'wav' }[container] ?? 'audio';
    const suffix = new Date(item.created).toISOString().replace(/[:.]/g, '-') + '-' + item.token;
    const number = Number.isInteger(item.id) ? takeNumber(item.id) + '-' : '';
    return 'fretless-take-' + number + suffix + '.' + extension;
  }

  function showTake(item) {
    playback.pause();
    if (takeUrl) URL.revokeObjectURL(takeUrl);
    currentTake = item;
    takeUrl = item ? URL.createObjectURL(item.blob) : undefined;
    if (item) {
      playback.src = takeUrl;
      save.href = takeUrl;
      save.download = fileName(item);
    } else {
      playback.removeAttribute('src');
      playback.load();
      save.removeAttribute('href');
    }
    renderTakeChoices();
    render();
  }

  function renderTakeChoices() {
    takeSelect.replaceChildren(...Array.from(takes.values()).reverse().map(entry => new Option(takeLabel(entry), entry.id)));
    takeSelect.value = currentTake?.id ?? '';
  }

  recordingStore('takes', 'readonly', store => store.getAll()).then(items => {
    for (const item of items) if (!takes.has(String(item.id))) takes.set(String(item.id), item);
    if (!currentTake && items.length) showTake(items.at(-1));
    else renderTakeChoices();
  }).catch(() => {});

  takeSelect.addEventListener('change', () => {
    showTake(takes.get(takeSelect.value));
    showSaveStatus('');
  });
  removeTake.addEventListener('click', async () => {
    const item = currentTake;
    if (!item) return;
    removeTake.disabled = true;
    try {
      if (Number.isInteger(item.id)) await recordingStore('takes', 'readwrite', store => store.delete(item.id));
      takes.delete(String(item.id));
      showTake(currentTake === item ? Array.from(takes.values()).at(-1) : currentTake);
      showSaveStatus('');
      (currentTake ? takeSelect : record).focus({ preventScroll: true });
    } catch {
      showSaveStatus('Could not remove this take.');
    } finally {
      removeTake.disabled = false;
    }
  });

  async function saveTake(blob, name, destination) {
    if (!destination) return;
    const update = message => {
      if (!recorder && save.download === name) showSaveStatus(message);
    };
    update('Saving…');
    try {
      const file = await destination.getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      try {
        await writer.write(blob);
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
      update('Saved to ' + destination.name);
    } catch {
      update('Could not save to ' + destination.name + '. Use Download or choose the folder again.');
    }
  }
  openTake.addEventListener('change', () => {
    const file = openTake.files[0];
    if (file) {
      const item = { id: crypto.randomUUID(), name: file.name, blob: file };
      takes.set(item.id, item);
      showTake(item);
      showSaveStatus('');
    }
    openTake.value = '';
  });

  function startRecording() {
    try {
      const destination = folder;
      // Only the selected input track feeds the recorder.
      const capture = new MediaStream((recordingStream ?? stream).getAudioTracks());
      const active = new MediaRecorder(capture);
      const chunks = [];
      let failed = false;
      active.addEventListener('dataavailable', event => {
        if (event.data.size) chunks.push(event.data);
      });
      active.addEventListener('error', () => {
        failed = true;
        render('Recording failed. Try reconnecting the input.');
      });
      active.addEventListener('stop', async () => {
        const duration = (performance.now() - startedAt) / 1000;
        recorder = undefined;
        const blob = new Blob(chunks, { type: active.mimeType || chunks[0]?.type });
        if (failed || !blob.size) {
          render(failed || !stream ? status.textContent : 'No audio was captured. Try recording again.');
          return;
        }
        finalizing = true;
        render();
        const item = { blob, duration, created: Date.now(), token: crypto.randomUUID().slice(0, 8) };
        try {
          item.id = await recordingStore('takes', 'readwrite', store => store.add(item));
        } catch {
          item.id = crypto.randomUUID();
          showSaveStatus('Browser storage is unavailable. Download this take to keep it.');
        }
        finalizing = false;
        takes.set(String(item.id), item);
        showTake(item);
        saveTake(blob, fileName(item), destination);
      }, { once: true });
      playback.pause();
      active.start();
      showSaveStatus('');
      recorder = active;
      startedAt = performance.now();
      render('');
    } catch {
      render('Could not start recording. Try reconnecting the input.');
    }
  }

  connect.addEventListener('click', () => connectInput());
  tunerConnect.addEventListener('click', () => connectInput());
  liveToggle.addEventListener('click', async () => {
    liveEnabled = !liveEnabled;
    liveToggle.setAttribute('aria-pressed', String(liveEnabled));
    if (!liveEnabled) {
      resetLive();
      return;
    }
    resetLive(stream ? 'Play your guitar' : 'Connecting input…');
    if (!stream) {
      await connectInput();
      if (!stream) resetLive('Connect an audio input in Settings');
    }
  });
  input.addEventListener('change', () => connectInput(input.value));
  inputChannel.addEventListener('change', () => {
    if (!routeChannel || recorder) return;
    routeChannel(inputChannel.value);
    preferredChannels.set(channelKey, inputChannel.value);
    saveAudioPreferences();
    showPitch();
    if (liveEnabled) resetLive('Play your guitar');
  });
  disconnect.addEventListener('click', () => {
    releaseInput();
    render('');
    connect.focus({ preventScroll: true });
  });
  record.addEventListener('click', async () => {
    if (recorder?.state === 'recording') {
      recorder.stop();
      render();
    } else if (!recorder && !connecting && !finalizing) {
      if (!stream) await connectInput();
      if (stream && !recorder) startRecording();
    }
  });
  devices.addEventListener('devicechange', refreshInputs);
  window.addEventListener('pagehide', () => {
    releaseInput();
    render('');
  });
}
