// The clock every in-race animation runs on. It knows the game speed, holds still while the game is paused,
// and ends by itself when the picture it paints has been taken off the page (a new race, leaving the match),
// so nothing left over can draw on a later turn. None of it decides anything: the race is already decided.
export const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let pace = () => 1;
let isPaused = () => false;
/** Told once by app.js: the game speed (1 normal, 0.4 fast) and whether the game stands still. */
export function setClock(speed, paused) { pace = speed; isPaused = paused; }
export const speed = () => pace();

export const clamp = (x) => Math.max(0, Math.min(1, x));
export const wave = (x) => Math.sin(Math.PI * clamp(x));
export const mix = (a, b, x) => a + (b - a) * x;

/** The next picture. A hidden page gets no animation frames, so a slow timer keeps the game going there. */
function nextFrame(run) {
  let done = false;
  const once = () => { if (!done) { done = true; cancelAnimationFrame(frame); clearTimeout(timer); run(performance.now()); } };
  const frame = requestAnimationFrame(once);
  const timer = setTimeout(once, document.hidden ? 60 : 400);
}

/** Paints from 0 to `ms` (at normal speed): paint(time, share). Resolves at the end, or as soon as `root` is gone. */
export function timeline(root, ms, paint) {
  if (reduced.matches || ms <= 0) { paint(ms, 1); return Promise.resolve(); }
  return new Promise((resolve) => {
    let at = 0, last = performance.now();
    const tick = (now) => {
      if (!root.isConnected) return resolve();
      if (!isPaused()) at = Math.min(ms, at + Math.max(0, now - last) / pace());
      last = now;
      paint(at, at / ms);
      if (at < ms) nextFrame(tick); else resolve();
    };
    paint(0, 0);
    nextFrame(tick);
  });
}

// Browser animations in flight, so a pause can hold them and a resume can let them go on.
const running = new Set();
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  const look = () => {
    for (const entry of running) {
      if (!entry.node.isConnected) { entry.animation.cancel(); continue; }
      const held = isPaused();
      if (held && entry.animation.playState === "running") { entry.held = true; entry.animation.pause(); }
      else if (!held && entry.held) { entry.held = false; entry.animation.play(); }
    }
    if (running.size) setTimeout(look, 90); else watching = false;
  };
  setTimeout(look, 90);
}
/** element.animate at the game's speed. `delay` is in normal-speed time too. Resolves when it is over or cancelled. */
export function animate(node, frames, ms, { delay = 0, ...extra } = {}) {
  if (!node || reduced.matches) return Promise.resolve();
  const animation = node.animate(frames, { duration: ms * pace(), delay: delay * pace(), ...extra });
  const entry = { node, animation, held: false };
  running.add(entry);
  watch();
  return animation.finished.catch(() => {}).then(() => { running.delete(entry); });
}

/** A short hop in size, for a number or a row that just changed. */
export const pop = (node) => animate(node, { transform: ["scale(1)", "scale(1.42) rotate(-8deg)", "scale(1)"] }, 230);
