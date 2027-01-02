// Everything that is heard: the approved effects and songs (assets/audio, listed in soundlist.js).
// Effects and music have separate volume paths and separate on/off switches. Nothing is downloaded for a
// switch that is off.
import { draw, effectFile, EFFECTS } from "./soundlist.js";
import { createPlayer } from "./music.js";
import { startTune, stopTune } from "./tune.js";

let context = null;
let effectsOut = null;
let musicOut = null;
let effectsOn = true;
let musicOn = true;
let unlocked = false;
// Slider positions from 0 to 1; 1 is the loudness the sounds were approved at.
let effectsLevel = 1;
let musicLevel = 1;
const EFFECTS_GAIN = 0.8;
const MUSIC_GAIN = 0.7;
const LATE_MS = 300;   // an effect that is not ready by then is left out: late is worse than never

function audio() {
  if (!context) {
    context = new (window.AudioContext || window.webkitAudioContext)();
    // Changes nothing until several loud sounds meet. Then the peaks are rounded off instead of crackling.
    const half = context.createGain(), rounder = context.createWaveShaper();
    half.gain.value = 0.5;   // the curve covers -1 to 1, so twice full volume fits on it
    const KNEE = 0.85, curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 2048 - 1) * 2, size = Math.abs(x);
      curve[i] = size <= KNEE ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh((size - KNEE) / (1 - KNEE)));
    }
    rounder.curve = curve;
    half.connect(rounder).connect(context.destination);
    effectsOut = context.createGain();
    effectsOut.gain.value = EFFECTS_GAIN * effectsLevel;
    effectsOut.connect(half);
    musicOut = context.createGain();
    musicOut.gain.value = MUSIC_GAIN * musicLevel;
    musicOut.connect(half);
  }
  wake();
  return context;
}
/** Phones stop a page's sound when it goes out of sight or a call comes in. */
function wake() {
  if (context && context.state !== "running" && context.state !== "closed") context.resume().catch(() => {});
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") wake(); });
addEventListener("pointerdown", wake, true);

const level = (value) => Math.min(1, Math.max(0, Number(value) || 0));
export function setSoundVolume(value) {
  effectsLevel = level(value);
  if (context) effectsOut.gain.setTargetAtTime(EFFECTS_GAIN * effectsLevel, context.currentTime, 0.02);
}
export function setMusicVolume(value) {
  musicLevel = level(value);
  if (context) musicOut.gain.setTargetAtTime(MUSIC_GAIN * musicLevel, context.currentTime, 0.05);
}

/** Tests put an array here to hear what is played. */
const note = (what) => { if (Array.isArray(window.rollandtrollHeard)) window.rollandtrollHeard.push({ ...what, at: performance.now() }); };

// --- effects -------------------------------------------------------------------------------------
const files = new Map();   // file -> its bytes, until they are unpacked
const clips = new Map();   // file -> the sound itself, or the promise of it
const sounding = new Set();

function fetchClip(file) {
  if (!files.has(file)) {
    files.set(file, fetch(new URL(file, import.meta.url)).then((reply) => {
      if (!reply.ok) throw new Error(`${file}: ${reply.status}`);
      return reply.arrayBuffer();
    }).catch((error) => { files.delete(file); throw error; }));
  }
  return files.get(file);
}
function clip(file) {
  if (!clips.has(file)) {
    clips.set(file, fetchClip(file).then((bytes) => new Promise((resolve, reject) => { audio().decodeAudioData(bytes, resolve, reject)?.catch?.(reject); }))
      .then((buffer) => { clips.set(file, buffer); files.delete(file); return buffer; })
      .catch((error) => { clips.delete(file); files.delete(file); throw error; }));
  }
  return clips.get(file);
}
/** All 47 together are under half a megabyte. They are fetched once effects are on, and unpacked after the first click. */
function loadEffects() {
  if (!effectsOn) return;
  for (const [id, options] of Object.entries(EFFECTS)) for (const option of options) (unlocked ? clip : fetchClip)(effectFile(id, option)).catch(() => {});
}

/** Play the sound of a moment, once. `stop()` on what comes back ends it early with a short fade. */
export function play(id) {
  const sound = { id, stopped: false, stop() { this.stopped = true; } };
  if (!effectsOn) return sound;
  const file = effectFile(id, draw(EFFECTS[id]));
  const begin = (buffer) => {
    if (sound.stopped || !effectsOn) return;
    const node = context.createBufferSource(), gain = context.createGain();
    node.buffer = buffer;
    node.connect(gain).connect(effectsOut);
    sound.stop = () => {
      if (sound.stopped) return;
      sound.stopped = true;
      const now = context.currentTime;
      gain.gain.setValueAtTime(1, now);
      gain.gain.linearRampToValueAtTime(0, now + 0.025);
      node.stop(now + 0.03);
    };
    node.onended = () => { sounding.delete(sound); gain.disconnect(); };
    sounding.add(sound);
    node.start();
    note({ effect: id, file });
  };
  try {
    audio();
    const ready = clip(file);
    if (!ready.then && context.state === "running") { begin(ready); return sound; }
    const asked = performance.now();
    Promise.all([ready, context.state === "running" ? null : context.resume()])
      .then(([buffer]) => { if (performance.now() - asked <= LATE_MS) begin(buffer); }).catch(() => {});
  } catch { /* no audio available */ }
  return sound;
}

/** A match was left or a sequence skipped: what was still sounding ends. The button that did it is heard out. */
export function hush(...ids) {
  for (const sound of [...sounding]) if (ids.length ? ids.includes(sound.id) : sound.id !== "tap") sound.stop();
}

export function setSound(on) {
  effectsOn = on;
  if (on) loadEffects(); else hush();
}

// --- music ---------------------------------------------------------------------------------------
const player = createPlayer({
  sound: () => ({ context: audio(), out: musicOut }),
  tune: { start: () => { startTune(audio(), musicOut); note({ music: "tune" }); }, stop: stopTune },
  started: (song) => note({ music: song }),
});
/** Tells the music where the game is; see music.js. */
export const musicScene = (where) => player.scene(where);

export function setMusic(on) {
  musicOn = on;
  player.turn(on && unlocked);
}

// Browsers only allow sound after the first click or key press, so music waits for that.
export function unlockAudio() {
  unlocked = true;
  if (!musicOn && !effectsOn) return;
  try { audio(); } catch { return; /* no audio available */ }
  loadEffects();
  player.turn(musicOn);
}
