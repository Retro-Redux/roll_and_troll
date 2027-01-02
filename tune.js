// The stand-in tune: an original eight-bar loop played by a tiny step sequencer, so it needs no download.
// It plays where the recorded songs can't: in a browser that can't read them, or offline before they arrived.
let context = null;
let out = null;
let timer = null;
let nextStep = 0;
let stepIndex = 0;
let noiseBuffer = null;
const GAIN = 0.46;   // on top of the music volume; about as loud as the songs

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
  oscillator.connect(filter).connect(gain).connect(out);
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
    oscillator.connect(gain).connect(out);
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
  source.connect(filter).connect(gain).connect(out);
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

export function startTune(audioContext, destination) {
  if (timer) return;
  if (!out) {
    context = audioContext;
    out = context.createGain();
    out.connect(destination);
    noiseBuffer = context.createBuffer(1, context.sampleRate * 0.5, context.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  out.gain.setTargetAtTime(GAIN, context.currentTime, 0.2);
  nextStep = context.currentTime + 0.1;
  stepIndex = 0;
  timer = setInterval(schedule, 80);
}

export function stopTune() {
  clearInterval(timer);
  timer = null;
  if (out) out.gain.setTargetAtTime(0.0001, context.currentTime, 0.08);
}
