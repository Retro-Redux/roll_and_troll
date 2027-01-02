// Dice presentation, kept separate so the look of a roll can be swapped without touching the game flow.
// Every die is a canvas. A throw picks one of six roll styles at random and uses it for all its dice.
// Nothing here touches the rules: the value to land on is always given, and the randomness is the page's own.
const STYLE_COUNT = 6; // pulse, orbit, reel, bounce, tumble, bullseye
const TUMBLE_MS = 490;
const LAND_MS = 300;
const SIZE = 384;
const LAYOUTS = [[], [[50, 50]], [[28, 28], [72, 72]], [[28, 28], [50, 50], [72, 72]], [[28, 28], [72, 28], [28, 72], [72, 72]],
  [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]]];
// Tint 0 is the cream die of an ordinary roll; 1 to 6 colour the dice of a tray so each can be told apart.
const TINTS = ["#ff8fb3", "#75cbff", "#ffdc55", "#7ae29d", "#cca1ff", "#ffae63"];
const RINGS = ["#ff1881", "#ff8211", "#ffdf20", "#70da3b", "#00d6ed", "#ac5bfa", "#ff1881"];
const INK = "#1b1b2f";
const NUMERALS = '"Troll Display", sans-serif';
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

let numbers = false;
const shells = [];
const faces = []; // faces[tint][numbers ? 1 : 0][value - 1]
let pip = null;

function load(src) {
  const image = new Image();
  image.src = src;
  return image.decode().then(() => image);
}

function sheet() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  return canvas;
}

/** Draw a numeral centred on what is actually inked, not on its text box, so every digit sits in the middle. */
function centreNumber(ctx, value, x, y, stroke = false) {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const box = ctx.measureText(String(value));
  const left = x + (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2;
  const base = y + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
  if (stroke) ctx.strokeText(value, left, base);
  ctx.fillText(value, left, base);
}

function stampNumber(ctx, value) {
  const layer = sheet();
  const draft = layer.getContext("2d");
  for (const key of ["font", "lineWidth", "lineJoin", "strokeStyle", "fillStyle"]) draft[key] = ctx[key];
  centreNumber(draft, value, SIZE / 2, SIZE / 2, true);
  const alpha = draft.getImageData(0, 0, SIZE, SIZE).data;
  let left = SIZE, top = SIZE, right = 0, bottom = 0;
  for (let index = 0; index < SIZE * SIZE; index += 1) {
    if (alpha[index * 4 + 3] < 128) continue;
    const x = index % SIZE, y = Math.floor(index / SIZE);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  ctx.drawImage(layer, (SIZE - 1 - left - right) / 2, (SIZE - 1 - top - bottom) / 2);
}

function paintAssets(shell, art) {
  for (let tint = 0; tint <= TINTS.length; tint += 1) {
    const blank = sheet();
    const base = blank.getContext("2d");
    base.drawImage(shell, 0, 0, SIZE, SIZE);
    if (tint) {
      base.globalCompositeOperation = "source-atop";
      base.fillStyle = TINTS[tint - 1];
      base.beginPath();
      base.roundRect(21, 22, 342, 340, 32);
      base.fill();
    }
    shells[tint] = blank;
    faces[tint] = [false, true].map((asNumber) => art.map((image, index) => {
      const face = sheet();
      const ctx = face.getContext("2d");
      ctx.drawImage(blank, 0, 0);
      if (asNumber) {
        ctx.font = `900 274px ${NUMERALS}`;
        ctx.lineWidth = 10;
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#171327";
        ctx.fillStyle = tint ? "#fff7e0" : "#ff2479";
        stampNumber(ctx, index + 1);
      } else if (tint) {
        for (const [x, y] of LAYOUTS[index + 1]) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(x * 3.84, y * 3.84, 35.7, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(pip, x * 3.84 - 38.25, y * 3.84 - 38.25, 76.5, 76.5);
          ctx.restore();
        }
      } else ctx.drawImage(image, 0, 0, SIZE, SIZE);
      return face;
    }));
  }
}

/** Resolves once the dice art is ready to draw. A failed download leaves dice blank but never blocks play. */
export const diceReady = Promise.all(["shell", "pip", 1, 2, 3, 4, 5, 6].map((name) => load(`assets/dice/${typeof name === "number" ? `die-${name}` : name}.webp`)))
  // The numerals use the game's own heading font, so it has to be loaded before the faces are painted.
  .then((images) => document.fonts.load(`900 40px ${NUMERALS}`).then(() => images, () => images))
  .then(([shell, pipArt, ...art]) => { pip = pipArt; paintAssets(shell, art); repaintDice(); return true; })
  .catch(() => false);

/** One frame of a die: `t` runs 0 to 1 through the tumble, `landing` 0 to 1 through the settle after it. */
function drawDie(canvas, style, t, value, landing, sequence, beats) {
  const tint = Number(canvas.dataset.tint) || 0;
  if (!shells[tint]) return;
  const deck = faces[tint][numbers ? 1 : 0];
  const ctx = canvas.getContext("2d");
  const pi = Math.PI, tau = 2 * pi, swing = Math.sin(pi * t);
  const ease = (x) => x * x * (3 - 2 * x);
  const mix = (from, to, f) => from + (to - from) * f;
  ctx.setTransform(3, 0, 0, 3, 60, 60);
  ctx.clearRect(-20, -20, 140, 140);
  ctx.save();
  const centre = (angle, x = 1, y = x, dy = 0) => { ctx.translate(50, 50 + dy); ctx.rotate(angle); ctx.scale(x, y); ctx.translate(-50, -50); };
  const face = (shown) => ctx.drawImage(deck[shown - 1], 0, 0, 100, 100);
  const blank = () => ctx.drawImage(shells[tint], 0, 0, 100, 100);
  const dot = (x, y, size = 1) => {
    const width = 19.92 * size;
    if (width <= 0) return;
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, width * 0.467, 0, tau); ctx.clip();
    ctx.drawImage(pip, x - width / 2, y - width / 2, width, width); ctx.restore();
  };
  const numeral = (shown, x, y, size) => { ctx.fillStyle = INK; ctx.font = `bold ${size}px ${NUMERALS}`; centreNumber(ctx, shown, x, y); };
  if (value == null) blank();
  else if (t >= 1) {
    centre(0, 1 + [0.3, 0.14, 0.08, 0.04, 0.08, 0.2][style] * (1 - landing) ** 2);
    face(value);
  } else if (style === 0) {
    // Pulse: every pip beats together, then the die settles on the roll.
    let part = t;
    for (const [length, peak] of beats) {
      if (part <= length) {
        const wave = Math.sin(pi * part / length) ** 2;
        const sway = 1 - Math.abs((t * 3.5) % 1 * 2 - 1);
        centre(0.314 * sway, 1 - 0.08 * sway);
        blank();
        if (numbers) { centre(0, 0.68 + 0.32 * wave); face(sequence[Math.min(5, Math.floor(t * 6))]); break; }
        for (const [x, y] of [...LAYOUTS[6], [50, 50]]) dot(x, y, mix(0.54, peak, wave));
        break;
      }
      part -= length;
    }
  } else if (style === 1) {
    // Orbit: pips spiral in to where they belong.
    blank();
    const settle = ease(Math.max(0, (t - 0.52) / 0.48));
    if (numbers) {
      for (let index = 0; index < 6; index += 1) {
        const angle = index * tau / 6 + tau * t * (2 - t);
        ctx.save();
        ctx.translate(50 + 28 * (1 - settle) * Math.cos(angle), 50 + 28 * (1 - settle) * Math.sin(angle));
        ctx.scale(0.25 + 0.75 * settle, 0.25 + 0.75 * settle);
        ctx.globalAlpha = index === value - 1 ? 1 : 1 - settle;
        numeral(index + 1, 0, 0, 65);
        ctx.restore();
      }
    } else {
      for (let index = 0; index < 7; index += 1) {
        const angle = tau * (index / 7 + 1.35 * (1 - (1 - t) ** 2)), radius = 26 + 5 * Math.sin(pi * t * 2);
        const [x, y] = LAYOUTS[value][index] || [50, 50];
        dot(mix(50 + radius * Math.cos(angle), x, settle), mix(50 + radius * Math.sin(angle), y, settle), mix(0.84, index < value ? 1 : 0, settle));
      }
    }
  } else if (style === 2) {
    // Reel: faces scroll past like a slot machine.
    blank();
    ctx.beginPath(); ctx.roundRect(8, 8, 84, 84, 7); ctx.clip();
    const scroll = 5 * (1 - (1 - t) ** 1.8) + 0.055 * Math.sin(pi * t * 4);
    for (let index = 0; index <= 5; index += 1) {
      const shown = index === 5 ? value : sequence[index];
      if (numbers) numeral(shown, 50, 50 + (scroll - index) * 86, 64);
      else for (const [x, y] of LAYOUTS[shown]) dot(x, y + (scroll - index) * 86);
    }
  } else if (style === 3) {
    // Bounce: two hops and a squash.
    const first = t < 0.59, part = first ? t / 0.59 : (t - 0.59) / 0.41, height = 4 * part * (1 - part);
    const squash = Math.exp(-(((t - 0.59) / 0.062) ** 2)) + 0.7 * Math.exp(-(((t - 0.96) / 0.04) ** 2));
    const sx = 1 + 0.12 * squash - 0.06 * height, sy = 1 - 0.19 * squash + 0.045 * height;
    centre((first ? -0.24 : 0.16) * height, sx, sy, 48 * (1 - sy) - (first ? 15 : 8) * height);
    face(t > 0.75 ? value : sequence[Math.floor(t * 6)]);
  } else if (style === 4) {
    // Tumble: a cube turning in midair.
    const a = tau * (1 - (1 - t) ** 1.45), b = 0.71 * swing * Math.cos(pi * t), z = 0.23 * swing;
    const turn = ([x, y, q]) => {
      const X = x * Math.cos(a) + q * Math.sin(a), Z = q * Math.cos(a) - x * Math.sin(a), Y = y * Math.cos(b) - Z * Math.sin(b);
      return [X * Math.cos(z) - Y * Math.sin(z), X * Math.sin(z) + Y * Math.cos(z), Y * Math.sin(b) + Z * Math.cos(b)];
    };
    const axis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(turn), flip = (vector) => vector.map((part) => -part), [x, y, w] = axis;
    const span = Math.max(...[0, 1].map((index) => axis.reduce((sum, vector) => sum + Math.abs(vector[index]), 0)));
    const scale = 48 / (1 + 0.69 * (span - 1));
    const side = value <= 3 ? value % 3 + 1 : (7 - value) % 3 + 1, top = 6 - Math.min(value, 7 - value) - side;
    for (const [u, v, r, shown] of [[x, y, w, value], [flip(x), y, flip(w), 7 - value], [flip(w), y, x, side], [w, y, flip(x), 7 - side], [x, flip(w), y, top], [x, w, flip(y), 7 - top]]) {
      if (r[2] < 0.001) continue;
      ctx.save();
      ctx.transform(scale * u[0] / 50, scale * u[1] / 50, scale * v[0] / 50, scale * v[1] / 50, 50 + scale * (r[0] - u[0] - v[0]), 50 - 6 * swing + scale * (r[1] - u[1] - v[1]));
      ctx.fillStyle = "#09080a"; ctx.beginPath(); ctx.roundRect(-0.35, -0.35, 100.7, 100.7, 5); ctx.fill();
      ctx.drawImage(deck[shown - 1], -2, -2, 104, 104);
      ctx.restore();
    }
  } else {
    // Bullseye: rainbow rings spread out and reveal the roll.
    blank();
    ctx.save(); ctx.beginPath(); ctx.roundRect(6.5, 6.5, 87, 87, 8); ctx.clip();
    for (let index = 0; index < 7; index += 1) {
      const radius = 155 * t - 11 * index;
      if (radius <= 0 || radius > 74) continue;
      ctx.beginPath(); ctx.arc(50, 50, radius, 0, tau);
      ctx.strokeStyle = "#151220"; ctx.lineWidth = 12; ctx.stroke();
      ctx.lineWidth = 9; ctx.strokeStyle = RINGS[index]; ctx.stroke();
    }
    ctx.restore();
    const reveal = ease(Math.min(1, Math.max(0, (t - 0.49) / 0.51)));
    if (numbers) { if (reveal > 0) { centre(0, reveal); face(value); } } else for (const [x, y] of LAYOUTS[value]) dot(mix(50, x, reveal), mix(50, y, reveal), reveal);
  }
  ctx.restore();
}

/** Markup for one die. `value` is what it shows at rest (nothing for a blank die); `tint` 1 to 6 colours it. */
export function dieHtml(value = null, tint = 0) {
  return `<canvas class="die-face" width="420" height="420" data-tint="${tint}" ${value == null ? "" : `data-value="${value}"`} role="img" aria-label="${value == null ? "Die" : `Die showing ${value}`}"></canvas>`;
}

/** Set a die to a value without rolling it. */
export function setDie(canvas, value) {
  if (!canvas) return;
  canvas.dataset.rolls = Number(canvas.dataset.rolls || 0) + 1; // stops a roll still running on this die
  delete canvas.dataset.rolling;
  if (value == null) delete canvas.dataset.value; else canvas.dataset.value = value;
  canvas.setAttribute("aria-label", value == null ? "Die" : `Die showing ${value}`);
  drawDie(canvas, 0, 1, value == null ? null : Number(value), 1);
}

/** Redraw every die on the page as it stands: after the art loads, new markup, or a change of faces. */
export function repaintDice(root = document) {
  for (const canvas of root.querySelectorAll("canvas.die-face")) {
    if (canvas.dataset.rolling) continue;
    drawDie(canvas, 0, 1, canvas.dataset.value ? Number(canvas.dataset.value) : null, 1);
  }
}

export const diceFaces = () => (numbers ? "numbers" : "pips");
/** Switch between pips and numerals. Dice already showing are redrawn in place; nothing is rolled again. */
export function setDiceFaces(kind) {
  numbers = kind === "numbers";
  repaintDice();
}

/**
 * Roll one throw: every die in `canvases` tumbles in the same randomly picked style and lands on its value.
 * `started` and `stopped` are called as the dice begin to tumble and as they come to rest (for the sounds).
 * `pace` scales the time (smaller is faster) and `paused()` holds the animation still while it is true.
 * Resolves when the dice have settled, at once for anyone who asked for reduced motion.
 */
export async function throwDice(canvases, values, { pace = 1, paused = () => false, started = () => {}, stopped = () => {} } = {}) {
  await diceReady;
  // A throw never starts while the game is held still, so the dice on show stay as they are until play resumes.
  while (paused()) await new Promise((resolve) => setTimeout(resolve, 120));
  const dice = canvases.map((canvas, index) => ({ canvas, value: values[index] })).filter((die) => die.canvas && die.value != null);
  const style = Math.floor(Math.random() * STYLE_COUNT);
  const sequence = [...Array.from({ length: 5 }, () => 1 + Math.floor(Math.random() * 6)), 1];
  const lengths = Array.from({ length: pace < 1 ? 2 : 3 }, () => 0.8 + Math.random() * 0.4);
  const whole = lengths.reduce((sum, length) => sum + length, 0);
  const beats = lengths.map((length) => [length / whole, 0.96 + 0.12 * Math.random()]);
  for (const die of dice) {
    die.roll = String(Number(die.canvas.dataset.rolls || 0) + 1);
    die.canvas.dataset.rolls = die.roll;
    die.canvas.dataset.value = die.value;
    die.canvas.dataset.rolling = "1";
    die.canvas.setAttribute("aria-label", `Die showing ${die.value}`);
  }
  const settle = () => {
    for (const die of dice) {
      if (die.canvas.dataset.rolls !== die.roll) continue;
      delete die.canvas.dataset.rolling;
      drawDie(die.canvas, style, 1, die.value, 1);
    }
  };
  if (!dice.length) return;
  if (reducedMotion.matches || !shells.length) { settle(); stopped(); return; }
  started();
  await new Promise((resolve) => {
    let elapsed = 0, last = performance.now(), queued = false;
    const next = () => { if (!queued) { queued = true; requestAnimationFrame((now) => { queued = false; step(now); }); } };
    // A timer backs up the animation frames, which stop arriving while the tab is in the background.
    const backstop = setInterval(() => { if (performance.now() - last > 200) step(performance.now()); }, 250);
    function step(now) {
      if (!paused()) elapsed += Math.max(0, now - last) / pace;
      last = now;
      const live = dice.filter((die) => die.canvas.isConnected && die.canvas.dataset.rolls === die.roll);
      for (const die of live) drawDie(die.canvas, style, Math.min(1, elapsed / TUMBLE_MS), die.value, Math.min(1, Math.max(0, (elapsed - TUMBLE_MS) / LAND_MS)), sequence, beats);
      if (elapsed < TUMBLE_MS + LAND_MS && live.length) { next(); return; }
      clearInterval(backstop);
      settle();
      stopped();
      resolve();
    }
    next();
  });
}
