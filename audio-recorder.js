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

  let stream;
  let connecting = false;
  let recorder;
  let startedAt = 0;
  let stopMeter;
  let takeUrl;

  function render(message = status.textContent) {
    const recording = recorder?.state === 'recording';
    const busy = connecting || Boolean(recorder);
    connect.hidden = Boolean(stream);
    connect.disabled = connecting;
    connectLabel.textContent = connecting ? 'Connecting…' : 'Connect input';
    inputControls.hidden = !stream;
    recordControls.hidden = !stream;
    input.disabled = busy;
    disconnect.disabled = busy;
    record.disabled = connecting || Boolean(recorder && !recording);
    recordLabel.textContent = recording ? 'Stop' : 'Record';
    record.title = recording ? 'Stop recording' : 'Start recording';
    menu.toggleAttribute('data-recording', recording);
    summary.title = recording ? 'Recording in progress' : 'Record or analyze audio';
    summary.setAttribute('aria-label', summary.title);
    if (!recorder) time.textContent = '0:00';
    take.hidden = !takeUrl || Boolean(recorder);
    status.textContent = message;
    status.hidden = !message;
    reflowMenu();
  }

  if (!devices?.getUserMedia || !window.MediaRecorder) {
    render('Recording is unavailable in this browser.');
    connect.disabled = true;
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
  }

  function startMeter(next) {
    let context;
    let analyser;
    try {
      context = new AudioContext();
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      // The analyser receives the guitar signal without routing it to the speakers.
      context.createMediaStreamSource(next).connect(analyser);
      context.resume().catch(() => {});
    } catch {
      // Recording does not depend on Web Audio.
      analyser = undefined;
    }
    const samples = new Float32Array(analyser?.fftSize ?? 0);
    const timer = setInterval(() => {
      if (!menu.open) return;
      if (analyser) {
        analyser.getFloatTimeDomainData(samples);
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
    stopMeter?.();
    stopMeter = undefined;
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = undefined;
  }

  async function connectInput(deviceId) {
    if (connecting || recorder) return;
    const moveFocus = document.activeElement === connect || document.activeElement === input;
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
      track.addEventListener('ended', () => {
        if (stream !== next) return;
        releaseInput();
        render('Input disconnected.');
      }, { once: true });
      await refreshInputs();
      if (stream !== next) message = 'Input disconnected.';
    } catch (error) {
      input.value = stream?.getAudioTracks()[0].getSettings().deviceId ?? '';
      message = inputErrors[error.name] ?? 'Could not connect to the audio input.';
    } finally {
      connecting = false;
      render(message);
      if (moveFocus && menu.open && document.activeElement === document.body) {
        (stream ? input : connect).focus({ preventScroll: true });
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
  input.addEventListener('change', () => connectInput(input.value));
  disconnect.addEventListener('click', () => {
    releaseInput();
    render('');
    connect.focus({ preventScroll: true });
  });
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
