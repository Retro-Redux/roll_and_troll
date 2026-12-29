// Small synthesized sounds, so the game ships no audio files. Each one is a short tone or two.
let context = null;
let enabled = true;

export function setSound(on) { enabled = on; }

function tone(frequency, duration, { type = "triangle", volume = 0.12, delay = 0 } = {}) {
  if (!enabled) return;
  try {
    context ??= new (window.AudioContext || window.webkitAudioContext)();
    if (context.state === "suspended") context.resume();
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
  } catch { /* no audio available */ }
}

export const sounds = {
  step: () => tone(520, 0.07, { type: "square", volume: 0.05 }),
  roll: () => tone(180, 0.05, { type: "square", volume: 0.05 }),
  land: () => { tone(392, 0.09); tone(587, 0.14, { delay: 0.07 }); },
  power: (chain = 0) => tone(440 * 2 ** (Math.min(chain, 8) / 12), 0.16, { type: "sine", volume: 0.14 }),
  trip: () => { tone(260, 0.1, { type: "sawtooth", volume: 0.08 }); tone(150, 0.2, { type: "sawtooth", volume: 0.08, delay: 0.08 }); },
  finish: () => [523, 659, 784, 1047].forEach((note, index) => tone(note, 0.22, { delay: index * 0.11 })),
};
