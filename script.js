/**
 * MuseKit — script.js
 * Virtual Instrument Studio
 *
 * Architecture:
 *  1. AudioEngine  — Web Audio API synthesis (oscillator + envelopes)
 *  2. Piano        — Renders keys, handles mouse/keyboard input
 *  3. Guitar       — Renders strings, handles pluck events
 *  4. Drums        — Renders pads, synthesises percussive sounds
 *  5. Recorder     — Records notes with timestamps, plays them back
 *  6. Visualizer   — Animates the waveform bar on note events
 *  7. UI           — Theme toggle, volume, instrument switch
 */

/* ═══════════════════════════════════════════════
   1. AUDIO ENGINE  (Web Audio API — no files needed)
═══════════════════════════════════════════════ */
const AudioEngine = (() => {
  let ctx = null;         // AudioContext (lazy init on first user gesture)
  let masterGain = null;
  let volume = 0.7;

  /** Initialise (or resume) the AudioContext */
  function init() {
    if (ctx) { ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = volume;
    masterGain.connect(ctx.destination);
  }

  function setVolume(v) {
    volume = v;
    if (masterGain) masterGain.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  }

  /**
   * Play a piano-like tone using multiple oscillators + ADSR envelope
   * @param {number} freq  - Frequency in Hz
   * @param {number} duration - Sustain time in seconds
   */
  function playPianoNote(freq, duration = 1.2) {
    init();
    const now = ctx.currentTime;

    // Two oscillators: fundamental + slight detuned copy for richness
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.value = freq;
    osc2.frequency.value = freq * 1.005; // slight detune

    // Harmonic overtone shaper
    const wave = ctx.createWaveShaper();
    wave.curve = makeDistortionCurve(5);

    const gain = ctx.createGain();
    // ADSR: attack → decay → sustain → release
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 0.01);   // attack
    gain.gain.exponentialRampToValueAtTime(0.25, now + 0.1); // decay
    gain.gain.setValueAtTime(0.25, now + duration);           // sustain
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.5); // release

    osc1.connect(wave);
    osc2.connect(wave);
    wave.connect(gain);
    gain.connect(masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + duration + 0.6);
    osc2.stop(now + duration + 0.6);
  }

  /**
   * Play a guitar string pluck using Karplus-Strong algorithm simulation
   * @param {number} freq
   */
  function playGuitarNote(freq) {
    init();
    const now = ctx.currentTime;
    const bufferSize = Math.round(ctx.sampleRate / freq);

    // White noise burst as excitation
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    // Low-pass filter simulates string averaging
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq * 4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.7, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    noise.start(now);
    noise.stop(now + 2.3);
  }

  /**
   * Play a drum hit
   * @param {string} type  - 'kick' | 'snare' | 'hihat' | 'clap' | 'tom' | 'ride' | 'crash' | 'perc'
   */
  function playDrum(type) {
    init();
    const now = ctx.currentTime;
    switch (type) {
      case 'kick': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.setValueAtTime(200, now);
        osc.frequency.exponentialRampToValueAtTime(40, now + 0.12);
        gain.gain.setValueAtTime(1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
        osc.connect(gain); gain.connect(masterGain);
        osc.start(now); osc.stop(now + 0.5);
        break;
      }
      case 'snare': {
        // White noise + tonal body
        const nb = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
        const d = nb.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const ns = ctx.createBufferSource();
        ns.buffer = nb;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 3000;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.8, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        ns.connect(filter); filter.connect(gain); gain.connect(masterGain);
        ns.start(now); ns.stop(now + 0.25);
        break;
      }
      case 'hihat': {
        const nb = ctx.createBuffer(1, ctx.sampleRate * 0.05, ctx.sampleRate);
        const d = nb.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const ns = ctx.createBufferSource();
        ns.buffer = nb;
        const hpf = ctx.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = 7000;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.5, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        ns.connect(hpf); hpf.connect(gain); gain.connect(masterGain);
        ns.start(now); ns.stop(now + 0.1);
        break;
      }
      case 'clap': {
        // Three quick noise bursts simulate a hand clap
        [0, 0.01, 0.025].forEach(offset => {
          const nb = ctx.createBuffer(1, ctx.sampleRate * 0.04, ctx.sampleRate);
          const d = nb.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
          const ns = ctx.createBufferSource();
          ns.buffer = nb;
          const bpf = ctx.createBiquadFilter();
          bpf.type = 'bandpass';
          bpf.frequency.value = 1200;
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.7, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.06);
          ns.connect(bpf); bpf.connect(gain); gain.connect(masterGain);
          ns.start(now + offset); ns.stop(now + offset + 0.08);
        });
        break;
      }
      case 'tom': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.setValueAtTime(130, now);
        osc.frequency.exponentialRampToValueAtTime(60, now + 0.15);
        gain.gain.setValueAtTime(0.8, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.connect(gain); gain.connect(masterGain);
        osc.start(now); osc.stop(now + 0.45);
        break;
      }
      case 'ride': {
        const nb = ctx.createBuffer(1, ctx.sampleRate * 0.8, ctx.sampleRate);
        const d = nb.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const ns = ctx.createBufferSource();
        ns.buffer = nb;
        const hpf = ctx.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = 5000;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
        ns.connect(hpf); hpf.connect(gain); gain.connect(masterGain);
        ns.start(now); ns.stop(now + 1);
        break;
      }
      case 'crash': {
        const nb = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
        const d = nb.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const ns = ctx.createBufferSource();
        ns.buffer = nb;
        const hpf = ctx.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = 4000;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.6, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
        ns.connect(hpf); hpf.connect(gain); gain.connect(masterGain);
        ns.start(now); ns.stop(now + 1.7);
        break;
      }
      case 'perc': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(800, now);
        osc.frequency.exponentialRampToValueAtTime(200, now + 0.06);
        gain.gain.setValueAtTime(0.7, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(gain); gain.connect(masterGain);
        osc.start(now); osc.stop(now + 0.15);
        break;
      }
    }
  }

  /** Waveshaper curve for harmonic saturation */
  function makeDistortionCurve(amount) {
    const n = 256;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((Math.PI + amount) * x) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  return { init, setVolume, playPianoNote, playGuitarNote, playDrum };
})();


/* ═══════════════════════════════════════════════
   VISUALIZER  — Animates the bar on sound events
═══════════════════════════════════════════════ */
const Visualizer = (() => {
  const container = document.getElementById('visualizerBar');
  const NUM_BARS = 32;
  let bars = [];
  let animFrame = null;
  let activityLevel = 0;  // decays over time

  function init() {
    container.innerHTML = '';
    bars = [];
    for (let i = 0; i < NUM_BARS; i++) {
      const b = document.createElement('div');
      b.className = 'vis-bar';
      container.appendChild(b);
      bars.push(b);
    }
  }

  /** Trigger a visual burst when a note is played */
  function trigger(intensity = 1) {
    activityLevel = Math.min(1, activityLevel + intensity * 0.6);
    if (!animFrame) animate();
  }

  function animate() {
    activityLevel *= 0.92; // exponential decay
    bars.forEach((b, i) => {
      const phase = (Date.now() / 80 + i * 2.5) % 100;
      const wave = Math.sin(phase * 0.15) * 0.5 + 0.5;
      const rand = Math.random() * 0.4;
      const h = (wave * 0.6 + rand * 0.4) * activityLevel;
      const px = Math.max(3, Math.round(h * 44));
      b.style.height = px + 'px';
      b.classList.toggle('active', h > 0.3);
    });
    if (activityLevel > 0.01) {
      animFrame = requestAnimationFrame(animate);
    } else {
      // Reset to flat
      bars.forEach(b => { b.style.height = '3px'; b.classList.remove('active'); });
      animFrame = null;
      activityLevel = 0;
    }
  }

  init();
  return { trigger };
})();


/* ═══════════════════════════════════════════════
   2. PIANO
   One octave C3 – B4  (15 white keys, 10 black)
═══════════════════════════════════════════════ */
const Piano = (() => {
  // Note data: [noteName, frequency, isBlack, keyboardKey]
  const NOTES = [
    ['C3',  130.81, false, 'z'],
    ['C#3', 138.59, true,  's'],
    ['D3',  146.83, false, 'x'],
    ['D#3', 155.56, true,  'd'],
    ['E3',  164.81, false, 'c'],
    ['F3',  174.61, false, 'v'],
    ['F#3', 185.00, true,  'g'],
    ['G3',  196.00, false, 'b'],
    ['G#3', 207.65, true,  'h'],
    ['A3',  220.00, false, 'n'],
    ['A#3', 233.08, true,  'j'],
    ['B3',  246.94, false, 'm'],
    ['C4',  261.63, false, 'a'],
    ['C#4', 277.18, true,  'w'],
    ['D4',  293.66, false, 's'],  // shares 's'; handled first come first served
    ['D#4', 311.13, true,  'e'],
    ['E4',  329.63, false, 'd'],
    ['F4',  349.23, false, 'f'],
    ['F#4', 369.99, true,  't'],
    ['G4',  392.00, false, 'g'],
    ['G#4', 415.30, true,  'y'],
    ['A4',  440.00, false, 'h'],
    ['A#4', 466.16, true,  'u'],
    ['B4',  493.88, false, 'j'],
    ['C5',  523.25, false, 'k'],
    ['C#5', 554.37, true,  'o'],
    ['D5',  587.33, false, 'l'],
    ['D#5', 622.25, true,  'p'],
    ['E5',  659.25, false, ';'],
  ];

  const container = document.getElementById('pianoKeys');
  // Map keyboard key → note index for quick lookup
  const keyMap = {};
  let keyElements = {};   // note name → DOM element

  function build() {
    container.innerHTML = '';
    keyElements = {};

    // We lay out white keys in a flex row.
    // Black keys are absolutely positioned over the gaps.
    // Strategy: assign each black key a left offset based on its white-key neighbours.

    const whites = NOTES.filter(n => !n[2]);
    const whiteWidth = 46; // px (matches CSS)
    const blackWidth = 28;
    let whiteIndex = 0;

    NOTES.forEach((note, idx) => {
      const [name, freq, isBlack, kbdKey] = note;
      const el = document.createElement('div');
      el.className = isBlack ? 'key black' : 'key';
      el.dataset.note = name;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `${name} key, keyboard shortcut ${kbdKey}`);
      el.setAttribute('tabindex', '0');

      // Labels
      const noteLabel = document.createElement('span');
      noteLabel.className = 'note-label';
      noteLabel.textContent = name.replace('#', '♯');
      const kbdLabel = document.createElement('span');
      kbdLabel.className = 'kbd-label';
      kbdLabel.textContent = kbdKey.toUpperCase();

      el.appendChild(noteLabel);
      el.appendChild(kbdLabel);

      if (isBlack) {
        // Position black key over the gap between the previous white key
        // whiteIndex hasn't advanced yet, so previous white key ends at whiteIndex*whiteWidth
        const leftOffset = (whiteIndex * whiteWidth) - (blackWidth / 2) - 1;
        el.style.left = leftOffset + 'px';
        el.style.top = '0';
      } else {
        whiteIndex++;
      }

      // Mouse events
      el.addEventListener('mousedown', e => { e.preventDefault(); pressKey(name, freq); });
      el.addEventListener('mouseup',   () => releaseKey(name));
      el.addEventListener('mouseleave',() => releaseKey(name));
      el.addEventListener('touchstart', e => { e.preventDefault(); pressKey(name, freq); }, { passive: false });
      el.addEventListener('touchend',   () => releaseKey(name));

      container.appendChild(el);
      keyElements[name] = el;
      keyMap[kbdKey] = { name, freq };
    });

    // Set container width so scroll works correctly
    container.style.width = (whites.length * whiteWidth) + 'px';
  }

  function pressKey(name, freq) {
    AudioEngine.init();
    AudioEngine.playPianoNote(freq);
    Recorder.record({ type: 'piano', name, freq });
    Visualizer.trigger(0.9);
    const el = keyElements[name];
    if (el) el.classList.add('pressed');
  }

  function releaseKey(name) {
    const el = keyElements[name];
    if (el) el.classList.remove('pressed');
  }

  // Keyboard listeners (attached to document, delegated)
  const activeKeys = new Set();
  function handleKeyDown(e) {
    if (e.repeat) return;
    const key = e.key.toLowerCase();
    if (activeKeys.has(key)) return;
    const note = keyMap[key];
    if (!note) return;
    activeKeys.add(key);
    pressKey(note.name, note.freq);
  }
  function handleKeyUp(e) {
    const key = e.key.toLowerCase();
    activeKeys.delete(key);
    const note = keyMap[key];
    if (note) releaseKey(note.name);
  }

  build();
  return { handleKeyDown, handleKeyUp };
})();


/* ═══════════════════════════════════════════════
   3. GUITAR
═══════════════════════════════════════════════ */
const Guitar = (() => {
  // Standard tuning: E2 A2 D3 G3 B3 E4
  const STRINGS = [
    { name: 'E2', freq: 82.41,  key: '1', thickness: 4 },
    { name: 'A2', freq: 110.00, key: '2', thickness: 3.5 },
    { name: 'D3', freq: 146.83, key: '3', thickness: 3 },
    { name: 'G3', freq: 196.00, key: '4', thickness: 2.5 },
    { name: 'B3', freq: 246.94, key: '5', thickness: 2 },
    { name: 'E4', freq: 329.63, key: '6', thickness: 1.5 },
  ];

  const container = document.getElementById('guitarStrings');
  const keyMap = {};
  let rows = {};

  function build() {
    container.innerHTML = '';
    rows = {};
    STRINGS.forEach(s => {
      const row = document.createElement('div');
      row.className = 'guitar-string-row';
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', `${s.name} string`);
      row.setAttribute('tabindex', '0');

      row.innerHTML = `
        <span class="string-name">${s.name}</span>
        <div class="string-line" style="--thickness:${s.thickness}px"></div>
        <span class="string-key-hint">[${s.key}]</span>
      `;

      row.addEventListener('click', () => pluck(s));
      row.addEventListener('touchstart', e => { e.preventDefault(); pluck(s); }, { passive: false });

      container.appendChild(row);
      rows[s.key] = { el: row, string: s };
      keyMap[s.key] = s;
    });
  }

  function pluck(s) {
    AudioEngine.init();
    AudioEngine.playGuitarNote(s.freq);
    Recorder.record({ type: 'guitar', name: s.name, freq: s.freq });
    Visualizer.trigger(0.75);

    const row = Object.values(rows).find(r => r.string.name === s.name)?.el;
    if (row) {
      row.classList.remove('plucked');
      void row.offsetWidth; // reflow to restart animation
      row.classList.add('plucked');
      setTimeout(() => row.classList.remove('plucked'), 450);
    }
  }

  function handleKeyDown(e) {
    const key = e.key;
    const s = keyMap[key];
    if (s) pluck(s);
  }

  build();
  return { handleKeyDown };
})();


/* ═══════════════════════════════════════════════
   4. DRUMS
═══════════════════════════════════════════════ */
const Drums = (() => {
  const PADS = [
    { label: 'Kick',  type: 'kick',  key: 'Q', emoji: '🔴', color: '#ff4444', glow: 'rgba(255,68,68,0.35)' },
    { label: 'Snare', type: 'snare', key: 'W', emoji: '⚪', color: '#aaaacc', glow: 'rgba(170,170,204,0.35)' },
    { label: 'Hi-Hat',type: 'hihat', key: 'E', emoji: '🔵', color: '#57e8ff', glow: 'rgba(87,232,255,0.35)' },
    { label: 'Clap',  type: 'clap',  key: 'R', emoji: '👏', color: '#ffcc44', glow: 'rgba(255,204,68,0.35)' },
    { label: 'Tom',   type: 'tom',   key: 'A', emoji: '🟠', color: '#ff8844', glow: 'rgba(255,136,68,0.35)' },
    { label: 'Ride',  type: 'ride',  key: 'S', emoji: '🟡', color: '#e8ff57', glow: 'rgba(232,255,87,0.35)' },
    { label: 'Crash', type: 'crash', key: 'D', emoji: '💥', color: '#ff57e8', glow: 'rgba(255,87,232,0.35)' },
    { label: 'Perc',  type: 'perc',  key: 'F', emoji: '🟣', color: '#9957ff', glow: 'rgba(153,87,255,0.35)' },
  ];

  const container = document.getElementById('drumPads');
  const keyMap = {};
  let padEls = {};

  function build() {
    container.innerHTML = '';
    padEls = {};
    PADS.forEach(p => {
      const el = document.createElement('div');
      el.className = 'drum-pad';
      el.style.setProperty('--pad-bg', `${p.color}15`);   // subtle tint
      el.style.setProperty('--pad-accent', p.color);
      el.style.setProperty('--pad-glow', p.glow);
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `${p.label} drum pad`);
      el.setAttribute('tabindex', '0');

      el.innerHTML = `
        <span class="pad-emoji">${p.emoji}</span>
        <span class="pad-name">${p.label}</span>
        <span class="pad-key">${p.key}</span>
      `;

      el.addEventListener('mousedown',  e => { e.preventDefault(); hit(p, el); });
      el.addEventListener('touchstart', e => { e.preventDefault(); hit(p, el); }, { passive: false });

      container.appendChild(el);
      padEls[p.type] = el;
      keyMap[p.key.toLowerCase()] = p;
    });
  }

  function hit(pad, el) {
    AudioEngine.init();
    AudioEngine.playDrum(pad.type);
    Recorder.record({ type: 'drum', drumType: pad.type, label: pad.label });
    Visualizer.trigger(1.0);

    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
    setTimeout(() => el.classList.remove('hit'), 150);
  }

  function handleKeyDown(e) {
    if (e.repeat) return;
    const p = keyMap[e.key.toLowerCase()];
    if (p) hit(p, padEls[p.type]);
  }

  build();
  return { handleKeyDown };
})();


/* ═══════════════════════════════════════════════
   5. RECORDER — Record notes with timestamps & playback
═══════════════════════════════════════════════ */
const Recorder = (() => {
  let isRecording = false;
  let startTime = 0;
  let notes = [];        // { timestamp, event }
  let timerInterval = null;
  let playbackTimeout = [];

  const btnRecord = document.getElementById('recordBtn');
  const btnPlay   = document.getElementById('playBtn');
  const btnClear  = document.getElementById('clearBtn');
  const status    = document.getElementById('recStatus');
  const timer     = document.getElementById('recTimer');
  const noteCount = document.getElementById('noteCount');

  btnRecord.addEventListener('click', toggleRecord);
  btnPlay.addEventListener('click', playback);
  btnClear.addEventListener('click', clear);

  function toggleRecord() {
    if (isRecording) {
      stopRecord();
    } else {
      startRecord();
    }
  }

  function startRecord() {
    isRecording = true;
    notes = [];
    startTime = performance.now();
    btnRecord.classList.add('recording');
    btnRecord.querySelector('.rec-dot').style.background = 'currentColor';
    status.textContent = 'Recording…';
    updateNoteCount();

    timerInterval = setInterval(() => {
      const elapsed = (performance.now() - startTime) / 1000;
      const m = Math.floor(elapsed / 60);
      const s = Math.floor(elapsed % 60).toString().padStart(2, '0');
      timer.textContent = `${m}:${s}`;
    }, 250);
  }

  function stopRecord() {
    isRecording = false;
    clearInterval(timerInterval);
    btnRecord.classList.remove('recording');
    status.textContent = notes.length > 0 ? 'Ready to play' : 'Nothing recorded';
    btnPlay.disabled  = notes.length === 0;
    btnClear.disabled = notes.length === 0;
    updateNoteCount();
  }

  /** Called by Piano / Guitar / Drums when a note fires */
  function record(event) {
    if (!isRecording) return;
    notes.push({ timestamp: performance.now() - startTime, event });
    updateNoteCount();
  }

  function playback() {
    if (notes.length === 0) return;
    // Cancel any ongoing playback
    playbackTimeout.forEach(clearTimeout);
    playbackTimeout = [];

    btnPlay.disabled = true;
    status.textContent = 'Playing…';
    Visualizer.trigger(0.3);

    notes.forEach(({ timestamp, event }) => {
      const t = setTimeout(() => {
        replayEvent(event);
      }, timestamp);
      playbackTimeout.push(t);
    });

    // Re-enable after last note
    const last = notes[notes.length - 1];
    const done = setTimeout(() => {
      btnPlay.disabled = false;
      status.textContent = 'Ready to play';
    }, last.timestamp + 1500);
    playbackTimeout.push(done);
  }

  function replayEvent(event) {
    AudioEngine.init();
    Visualizer.trigger(0.8);
    if (event.type === 'piano')  AudioEngine.playPianoNote(event.freq);
    if (event.type === 'guitar') AudioEngine.playGuitarNote(event.freq);
    if (event.type === 'drum')   AudioEngine.playDrum(event.drumType);
  }

  function clear() {
    playbackTimeout.forEach(clearTimeout);
    playbackTimeout = [];
    notes = [];
    timer.textContent = '0:00';
    status.textContent = 'Ready';
    btnPlay.disabled  = true;
    btnClear.disabled = true;
    updateNoteCount();
  }

  function updateNoteCount() {
    noteCount.textContent = `${notes.length} note${notes.length !== 1 ? 's' : ''}`;
  }

  return { record };
})();


/* ═══════════════════════════════════════════════
   6. INSTRUMENT SWITCHER
═══════════════════════════════════════════════ */
const InstrumentSwitcher = (() => {
  const tabs   = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.instrument-panel');

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.instrument;

      tabs.forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected','false'); });
      tab.classList.add('active');
      tab.setAttribute('aria-selected','true');

      panels.forEach(p => {
        if (p.dataset.panel === target) {
          p.classList.remove('hidden');
        } else {
          p.classList.add('hidden');
        }
      });
    });
  });
})();


/* ═══════════════════════════════════════════════
   7. GLOBAL KEYBOARD ROUTER
   Routes keypresses to the active instrument
═══════════════════════════════════════════════ */
document.addEventListener('keydown', e => {
  // Don't fire for input/select/textarea focus
  if (['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)) return;

  const active = document.querySelector('.tab-btn.active')?.dataset.instrument;
  if (active === 'piano')  Piano.handleKeyDown(e);
  if (active === 'guitar') Guitar.handleKeyDown(e);
  if (active === 'drums')  Drums.handleKeyDown(e);
});
document.addEventListener('keyup', e => {
  const active = document.querySelector('.tab-btn.active')?.dataset.instrument;
  if (active === 'piano') Piano.handleKeyUp(e);
});


/* ═══════════════════════════════════════════════
   8. VOLUME CONTROL
═══════════════════════════════════════════════ */
const volSlider  = document.getElementById('volumeSlider');
const volDisplay = document.getElementById('volDisplay');
volSlider.addEventListener('input', () => {
  const v = parseFloat(volSlider.value);
  AudioEngine.setVolume(v);
  volDisplay.textContent = Math.round(v * 100) + '%';
});


/* ═══════════════════════════════════════════════
   9. THEME TOGGLE (Dark / Light)
═══════════════════════════════════════════════ */
const themeToggle = document.getElementById('themeToggle');
const themeIcon   = themeToggle.querySelector('.theme-icon');

themeToggle.addEventListener('click', () => {
  const html = document.documentElement;
  const isDark = html.getAttribute('data-theme') === 'dark';
  html.setAttribute('data-theme', isDark ? 'light' : 'dark');
  themeIcon.textContent = isDark ? '🌙' : '☀';
});