import { guitarPitch } from './audio-analysis.js';
import { NOTES, TUNINGS, pc } from './music.js';

const inputErrors = {
  NotAllowedError: 'Allow microphone access in site settings.',
  NotFoundError: 'No recording input found.',
  NotReadableError: 'Input unavailable. Check your device and other audio apps.',
  OverconstrainedError: 'Choose an available input.',
};

export function setupAudioRecorder(reflowMenu) {
  const element = id => document.getElementById(id);
  const menu = element('audio-panel');
  const summary = menu.querySelector('summary');
  const connect = element('connect-input');
  const connectLabel = element('connect-input-label');
  const inputControls = element('input-controls');
  const input = element('recording-input');
  const disconnect = element('disconnect-input');
  const recordControls = element('record-controls');
  const record = element('record-toggle');
  const recordLabel = element('record-label');
  const level = element('input-level');
  const time = element('record-time');
  const take = element('recording-take');
  const playback = element('recording-playback');
  const save = element('save-recording');
  const status = element('recorder-status');
  const devices = navigator.mediaDevices;
  const tuner = element('tuner');
  const tunerConnect = element('tuner-connect');
  const tunerInput = element('tuner-input');
  const tunerDisconnect = element('tuner-disconnect');
  const tunerInputStatus = element('tuner-input-status');
  const preset = element('tuner-preset');
  const shift = element('tuner-shift');
  const strings = element('tuner-strings');
  const note = element('tuner-note');
  const centsOutput = element('tuner-cents');
  const tunerStatus = element('tuner-status');
  const monitorButton = element('tuner-monitor');

  let stream;
  let connecting = false;
  let recorder;
  let startedAt = 0;
  let stopMeter;
  let takeUrl;
  let monitor;
  let smoothedMidi;
  let targets;
  let selectedString = -1;

  function highlightString(index) {
    Array.from(strings.children).forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === selectedString + 1));
      button.classList.toggle('sounding-target', i === index + 1 && index >= 0);
    });
  }

  preset.replaceChildren(...Object.entries(TUNINGS).map(([id, tuning]) => new Option(tuning.name, id)));
  shift.replaceChildren(...Array.from({ length: 11 }, (_, i) => {
    const steps = i - 5;
    return new Option(steps > 0 ? '+' + steps : String(steps), steps);
  }));
  shift.value = '0';

  function showPitch(hz) {
    if (!hz) {
      smoothedMidi = undefined;
      note.textContent = selectedString < 0 ? '—' : noteName(targets[selectedString]);
      centsOutput.textContent = '—';
      tunerStatus.textContent = stream ? 'Pluck one string' : 'Connect input';
      tuner.removeAttribute('data-locked');
      tuner.removeAttribute('data-reading');
      highlightString(-1);
      return;
    }
    const midi = 69 + 12 * Math.log2(hz / 440);
    smoothedMidi = Math.abs(midi - smoothedMidi) < 0.45 ? (smoothedMidi + midi) / 2 : midi;
    const index = selectedString < 0
      ? targets.reduce((nearest, candidate, i) => Math.abs(candidate - smoothedMidi) < Math.abs(targets[nearest] - smoothedMidi) ? i : nearest, 0)
      : selectedString;
    const target = targets[index];
    const cents = Math.round((smoothedMidi - target) * 100);
    const locked = Math.abs(cents) <= 3;
    note.textContent = noteName(target);
    highlightString(index);
    centsOutput.textContent = (cents > 0 ? '+' : '') + cents + '¢';
    tunerStatus.textContent = locked ? 'In tune' : cents < 0 ? 'Flat' : 'Sharp';
    tuner.style.setProperty('--needle', (50 + Math.max(-50, Math.min(50, cents))) + '%');
    tuner.toggleAttribute('data-locked', locked);
    tuner.setAttribute('data-reading', '');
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
      });
      return button;
    }));
    showPitch();
  }

  function setMonitoring(enabled) {
    monitor?.gain.setTargetAtTime(enabled ? 0.75 : 0, monitor.context.currentTime, 0.01);
    monitorButton.setAttribute('aria-pressed', String(enabled));
    monitorButton.firstElementChild.textContent = enabled ? 'volume_up' : 'volume_off';
  }

  setTargets();
  preset.addEventListener('change', setTargets);
  shift.addEventListener('change', setTargets);
  monitorButton.addEventListener('click', () => {
    if (monitor) setMonitoring(monitorButton.getAttribute('aria-pressed') !== 'true');
  });

  function render(message = status.textContent) {
    const recording = recorder?.state === 'recording';
    const busy = connecting || Boolean(recorder);
    connect.hidden = Boolean(stream);
    connect.disabled = connecting;
    connectLabel.textContent = connecting ? 'Connecting…' : 'Connect input';
    inputControls.hidden = !stream;
    recordControls.hidden = !stream;
    tunerConnect.hidden = Boolean(stream);
    tunerConnect.disabled = connecting;
    tunerConnect.textContent = connecting ? 'Connecting…' : 'Connect input';
    element('tuner-input-control').hidden = !stream;
    tunerDisconnect.hidden = !stream;
    tunerInput.disabled = busy;
    tunerDisconnect.disabled = busy;
    monitorButton.disabled = !monitor;
    input.disabled = busy;
    disconnect.disabled = busy;
    record.disabled = connecting || Boolean(recorder && !recording);
    recordLabel.textContent = recording ? 'Stop' : 'Record';
    record.title = recording ? 'Stop recording' : 'Start recording';
    menu.toggleAttribute('data-recording', recording);
    summary.title = recording ? 'Recording in progress' : 'Audio tools';
    summary.setAttribute('aria-label', summary.title);
    if (!recorder) time.textContent = '0:00';
    take.hidden = !takeUrl || Boolean(recorder);
    status.textContent = message;
    status.hidden = !message;
    tunerInputStatus.textContent = message;
    tunerInputStatus.hidden = !message;
    reflowMenu();
  }

  if (!devices?.getUserMedia || !window.MediaRecorder) {
    render('Recording is unavailable in this browser.');
    connect.disabled = true;
    tunerConnect.disabled = true;
    return;
  }

  async function refreshInputs() {
    const current = stream;
    if (!current) return;
    const track = current.getAudioTracks()[0];
    const selected = track.getSettings().deviceId ?? '';
    let listed = [];
    try { listed = await devices.enumerateDevices(); } catch { /* Keep the active input in the list. */ }
    if (stream !== current) return;
    const inputs = listed.filter(device => device.kind === 'audioinput' && device.deviceId);
    const choices = inputs.map((device, index) => new Option(device.label || 'Input ' + (index + 1), device.deviceId));
    if (!choices.some(option => option.value === selected)) {
      choices.unshift(new Option(track.label || 'Default input', selected));
    }
    input.replaceChildren(...choices);
    input.value = selected;
    tunerInput.replaceChildren(...choices.map(option => option.cloneNode(true)));
    tunerInput.value = selected;
  }

  function startMeter(next) {
    let context;
    let analyser;
    try {
      context = new AudioContext();
      analyser = context.createAnalyser();
      analyser.fftSize = 8192;
      const source = context.createMediaStreamSource(next);
      source.connect(analyser);
      monitor = context.createGain();
      monitor.gain.value = 0;
      source.connect(monitor).connect(context.destination);
      context.resume().catch(() => {});
    } catch {
      // Recording does not depend on Web Audio.
      analyser = undefined;
    }
    const samples = new Float32Array(analyser?.fftSize ?? 0);
    const timer = setInterval(() => {
      if (analyser) {
        analyser.getFloatTimeDomainData(samples);
        showPitch(guitarPitch(samples, context.sampleRate));
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        level.value = Math.max(0, 1 + (20 * Math.log10(peak)) / 60);
      }
      if (recorder?.state === 'recording') {
        const seconds = Math.floor((performance.now() - startedAt) / 1000);
        time.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      }
    }, 75);
    stopMeter = () => {
      clearInterval(timer);
      context?.close().catch(() => {});
      level.value = 0;
    };
  }

  function releaseInput() {
    setMonitoring(false);
    monitor = undefined;
    stopMeter?.();
    stopMeter = undefined;
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = undefined;
    showPitch();
  }

  async function connectInput(deviceId) {
    if (connecting || recorder) return;
    const trigger = document.activeElement;
    connecting = true;
    render('');
    let message = '';
    try {
      const audio = { channelCount: { ideal: 2 }, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      if (deviceId) audio.deviceId = { exact: deviceId };
      const next = await devices.getUserMedia({ audio });
      const track = next.getAudioTracks()[0];
      if (track?.readyState !== 'live') {
        for (const item of next.getTracks()) item.stop();
        throw new Error('Input unavailable');
      }
      releaseInput();
      stream = next;
      startMeter(next);
      showPitch();
      track.addEventListener('ended', () => {
        if (stream !== next) return;
        releaseInput();
        render('Input disconnected.');
      }, { once: true });
      await refreshInputs();
      if (stream !== next) message = 'Input disconnected.';
    } catch (error) {
      input.value = stream?.getAudioTracks()[0].getSettings().deviceId ?? '';
      tunerInput.value = input.value;
      message = inputErrors[error.name] ?? 'Could not connect to the audio input.';
    } finally {
      connecting = false;
      render(message);
      if (document.activeElement === document.body) {
        if (trigger === tunerConnect || trigger === tunerInput) (stream ? tunerInput : tunerConnect).focus({ preventScroll: true });
        else if (menu.open && (trigger === connect || trigger === input)) (stream ? input : connect).focus({ preventScroll: true });
      }
    }
  }

  function showTake(blob) {
    if (takeUrl) URL.revokeObjectURL(takeUrl);
    takeUrl = URL.createObjectURL(blob);
    playback.src = takeUrl;
    save.href = takeUrl;
    const container = blob.type.split(';')[0].split('/')[1];
    const extension = { webm: 'webm', ogg: 'ogg', mp4: 'm4a', wav: 'wav' }[container] ?? 'audio';
    save.download = 'fretless-take.' + extension;
  }

  function startRecording() {
    try {
      const active = new MediaRecorder(stream);
      const chunks = [];
      let failed = false;
      active.addEventListener('dataavailable', event => {
        if (event.data.size) chunks.push(event.data);
      });
      active.addEventListener('error', () => {
        failed = true;
        render('Recording failed. Try reconnecting the input.');
      });
      active.addEventListener('stop', () => {
        recorder = undefined;
        const blob = new Blob(chunks, { type: active.mimeType || chunks[0]?.type });
        if (!failed && blob.size) showTake(blob);
        if (failed || !stream) render();
        else render(blob.size ? '' : 'No audio was captured. Try recording again.');
      }, { once: true });
      playback.pause();
      active.start();
      recorder = active;
      startedAt = performance.now();
      render('');
    } catch {
      render('Could not start recording. Try reconnecting the input.');
    }
  }

  connect.addEventListener('click', () => connectInput());
  tunerConnect.addEventListener('click', () => connectInput());
  input.addEventListener('change', () => connectInput(input.value));
  tunerInput.addEventListener('change', () => connectInput(tunerInput.value));
  for (const [button, focus] of [[disconnect, connect], [tunerDisconnect, tunerConnect]]) {
    button.addEventListener('click', () => {
      releaseInput();
      render('');
      focus.focus({ preventScroll: true });
    });
  }
  record.addEventListener('click', () => {
    if (recorder?.state === 'recording') {
      recorder.stop();
      render();
    } else if (stream && !recorder) {
      startRecording();
    }
  });
  devices.addEventListener('devicechange', refreshInputs);
  window.addEventListener('pagehide', () => {
    releaseInput();
    render('');
  });
}
