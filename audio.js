// All sound is synthesized here, so the game ships no audio files.
// Effects and music have separate volume paths and separate on/off switches.
let context = null;
let effectsOut = null;
let musicOut = null;
let effectsOn = true;
let musicOn = true;
let musicTimer = null;
let nextStep = 0;
let stepIndex = 0;
let noiseBuffer = null;
let unlocked = false;
// Slider positions from 0 to 1; 1 is the loudness the game was mixed at.
let effectsLevel = 1;
let musicLevel = 1;
const EFFECTS_GAIN = 0.9;
const MUSIC_GAIN = 0.32;

function audio() {
  if (!context) {
    context = new (window.AudioContext || window.webkitAudioContext)();
    effectsOut = context.createGain();
    effectsOut.gain.value = EFFECTS_GAIN * effectsLevel;
    effectsOut.connect(context.destination);
    musicOut = context.createGain();
    musicOut.gain.value = MUSIC_GAIN * musicLevel;
    musicOut.connect(context.destination);
    noiseBuffer = context.createBuffer(1, context.sampleRate * 0.5, context.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (context.state === "suspended") context.resume();
  return context;
}

export function setSound(on) { effectsOn = on; }

const level = (value) => Math.min(1, Math.max(0, Number(value) || 0));
export function setSoundVolume(value) {
  effectsLevel = level(value);
  if (context) effectsOut.gain.setTargetAtTime(EFFECTS_GAIN * effectsLevel, context.currentTime, 0.02);
}
export function setMusicVolume(value) {
  musicLevel = level(value);
  if (context && musicTimer) musicOut.gain.setTargetAtTime(Math.max(MUSIC_GAIN * musicLevel, 0.0001), context.currentTime, 0.05);
}

function tone(frequency, duration, { type = "triangle", volume = 0.25, delay = 0, slide = 0 } = {}) {
  if (!effectsOn) return;
  try {
    const ctx = audio();
    const start = ctx.currentTime + delay;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (slide) oscillator.frequency.exponentialRampToValueAtTime(frequency * slide, start + duration);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain).connect(effectsOut);
    oscillator.start(start);
    oscillator.stop(start + duration);
  } catch { /* no audio available */ }
}

export const sounds = {
  click: () => tone(660, 0.06, { type: "square", volume: 0.1 }),
  card: () => tone(300, 0.09, { type: "triangle", volume: 0.22, slide: 2.2 }),
  step: () => tone(520, 0.08, { type: "square", volume: 0.13 }),
  roll: () => tone(170 + Math.random() * 60, 0.05, { type: "square", volume: 0.14 }),
  land: () => { tone(392, 0.1); tone(587, 0.16, { delay: 0.07 }); },
  power: (chain = 0) => { const f = 440 * 2 ** (Math.min(chain, 8) / 12); tone(f, 0.18, { type: "sine", volume: 0.3 }); tone(f * 1.5, 0.22, { type: "sine", volume: 0.18, delay: 0.06 }); },
  trip: () => tone(320, 0.32, { type: "sawtooth", volume: 0.2, slide: 0.35 }),
  chomp: () => { tone(140, 0.09, { type: "sawtooth", volume: 0.26 }); tone(95, 0.14, { type: "square", volume: 0.22, delay: 0.09 }); },
  oink: () => { tone(210, 0.07, { type: "sawtooth", volume: 0.2, slide: 1.4 }); tone(260, 0.1, { type: "sawtooth", volume: 0.2, slide: 0.7, delay: 0.09 }); },
  out: () => tone(700, 0.5, { type: "triangle", volume: 0.2, slide: 0.2, delay: 0.12 }),
  point: () => { tone(880, 0.09, { volume: 0.22 }); tone(1320, 0.18, { volume: 0.2, delay: 0.06 }); },
  finish: () => [523, 659, 784, 1047, 1319].forEach((note, index) => tone(note, 0.26, { delay: index * 0.1, volume: 0.28 })),
};

// --- Music: an original eight-bar loop, played by a tiny step sequencer -----------------------
const BPM = 108;
const STEP = 60 / BPM / 2; // eighth notes
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// One chord per bar: root note and the three organ notes above it.
const BARS = [
  [45, [57, 61, 64]], [43, [55, 59, 62]], [50, [57, 62, 66]], [45, [57, 61, 64]],
  [41, [53, 57, 60]], [43, [55, 59, 62]], [45, [57, 61, 64]], [40, [56, 59, 64]],
];
// Lead line, eight steps per bar (0 = rest).
const LEAD = [
  76, 0, 73, 76, 0, 78, 76, 0,   74, 0, 71, 74, 0, 76, 74, 71,
  78, 0, 74, 78, 0, 81, 78, 0,   76, 73, 0, 69, 0, 73, 76, 0,
  72, 0, 69, 72, 0, 77, 72, 0,   74, 0, 71, 74, 79, 0, 74, 0,
  76, 0, 73, 76, 81, 0, 85, 0,   83, 80, 0, 76, 0, 80, 83, 0,
];
const BASS_STEPS = [0, null, 0, 7, null, 0, 12, 7]; // offsets from the root; null = rest

function voice(time, frequency, duration, type, volume, cutoff) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = cutoff;
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, time);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(volume, time + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  oscillator.connect(filter).connect(gain).connect(musicOut);
  oscillator.start(time);
  oscillator.stop(time + duration + 0.02);
}

function drum(time, kind) {
  if (kind === "kick") {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.setValueAtTime(140, time);
    oscillator.frequency.exponentialRampToValueAtTime(45, time + 0.14);
    gain.gain.setValueAtTime(0.9, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
    oscillator.connect(gain).connect(musicOut);
    oscillator.start(time);
    oscillator.stop(time + 0.2);
    return;
  }
  const source = context.createBufferSource();
  const gain = context.createGain();
  const filter = context.createBiquadFilter();
  source.buffer = noiseBuffer;
  filter.type = kind === "hat" ? "highpass" : "bandpass";
  filter.frequency.value = kind === "hat" ? 7000 : 1800;
  const length = kind === "hat" ? 0.04 : 0.13;
  gain.gain.setValueAtTime(kind === "hat" ? 0.16 : 0.4, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + length);
  source.connect(filter).connect(gain).connect(musicOut);
  source.start(time);
  source.stop(time + length + 0.02);
}

function playStep(index, time) {
  const bar = Math.floor(index / 8) % BARS.length;
  const beat = index % 8;
  const [root, chord] = BARS[bar];
  if (BASS_STEPS[beat] !== null) voice(time, hz(root + BASS_STEPS[beat] - 12), STEP * 0.9, "triangle", 0.5, 500);
  if (beat === 2 || beat === 6 || beat === 5) for (const note of chord) voice(time, hz(note), STEP * (beat === 5 ? 0.5 : 0.8), "square", 0.07, 1500);
  const lead = LEAD[index % LEAD.length];
  if (lead) { voice(time, hz(lead), STEP * 1.6, "sawtooth", 0.12, 2400); voice(time, hz(lead) * 1.006, STEP * 1.6, "sawtooth", 0.08, 2400); }
  if (beat === 0 || beat === 4 || beat === 3) drum(time, "kick");
  if (beat === 2 || beat === 6) drum(time, "snare");
  drum(time, "hat");
}

function schedule() {
  while (nextStep < context.currentTime + 0.25) {
    playStep(stepIndex++, nextStep);
    nextStep += STEP * (stepIndex % 2 ? 1.14 : 0.86); // a little swing
  }
}

function startMusic() {
  if (musicTimer || !musicOn || !unlocked) return;
  try {
    audio();
    musicOut.gain.setTargetAtTime(Math.max(MUSIC_GAIN * musicLevel, 0.0001), context.currentTime, 0.2);
    nextStep = context.currentTime + 0.1;
    stepIndex = 0;
    musicTimer = setInterval(schedule, 80);
  } catch { /* no audio available */ }
}

function stopMusic() {
  clearInterval(musicTimer);
  musicTimer = null;
  if (context) musicOut.gain.setTargetAtTime(0.0001, context.currentTime, 0.08);
}

export function setMusic(on) {
  musicOn = on;
  if (on) startMusic(); else stopMusic();
}

// Browsers only allow sound after the first click or key press, so music waits for that.
export function unlockAudio() {
  unlocked = true;
  if (musicOn) startMusic();
  else if (effectsOn) { try { audio(); } catch { /* no audio available */ } }
}
