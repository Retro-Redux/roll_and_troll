// The drawn effects of the approved gameplay polish (V7): impact stars and sparks, and the small pictures that show
// what a power does. Everything is vector art made on the spot; nothing here knows the rules or touches the match.
// The scatter uses Math.random on purpose: it is only for looks and never the match's own dice.
import { clamp, wave, mix, timeline, animate, reduced } from "./motion.js";

/** How a contact looks: 0 a classic cartoon bump, 1 arcade rings and streaks, 2 a bit of both. */
export const CARTOON = 0, ARCADE = 1, HYBRID = 2;
const ink = "#211834";
const cream = "#fffbe1";
const tau = Math.PI * 2;
const random = (min, max) => min + Math.random() * (max - min);
function star(n, inner, jitter = 0) {
  return (
    Array.from({ length: n * 2 }, (_, i) => {
      const a = (Math.PI * i) / n - Math.PI / 2,
        r = (i % 2 ? inner : 1) * random(1 - jitter, 1 + jitter);
      return (i ? "L" : "M") + Math.cos(a) * r + " " + Math.sin(a) * r;
    }).join("") + "Z"
  );
}

export function scatter(track, style, type, x, y, size, accent) {
  const arcade = style === 1,
    comic = style === 0,
    trip = type === "trip",
    pass = type === "pass";
  const weight = {
    pass: 0.58,
    land: 0.88,
    shove: 1.16,
    pull: 0.85,
    trip: 0.85,
    swap: 0.78,
    crowd: 1.24,
  }[type];
  const layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("viewBox", "-150 -150 300 300");
  layer.classList.add("contact", type);
  if (reduced.matches) return;
  const w = track.clientWidth,
    h = track.clientHeight;
  layer.style.cssText = `left:${(100 * x) / w}%;top:${(100 * y) / h}%;width:${(300 * size) / w}%;`;
  const palette = accent
    ? [accent, cream, accent]
    : arcade
      ? ["#04fff3", "#ff287c", "#ffed39", "#96f", "#36adff"]
      : ["#ffdb19", "#ff5887", "#03ecff", "#ffed51", cream];
  const count = pass ? 3 : Math.round((comic ? 8 : arcade ? 16 : 12) * weight);
  const phase = random(0, tau),
    duration = pass ? 310 : trip ? 500 : 460;
  const parts = [];
  let art = pass
    ? ""
    : arcade
      ? '<g fill="none" stroke="#8211fa" stroke-width=".05"><circle r="1"/><circle r=".86" stroke="#00faff" stroke-width=".12"/><circle r=".91" stroke="white" stroke-width=".05" stroke-dasharray=".4 .13"/></g>'
      : `<g stroke="${ink}" stroke-width=".065" stroke-linejoin="round"><path d="${star(11, 0.5, 0.23)}" fill="${comic ? "#ffb320" : "#ff437b"}"/><path d="${star(9, 0.46, 0.2)}" fill="${cream}" stroke="none" transform="scale(.78)"/></g>`;
  const spark = "M-1 0L.48 -.16 1 0 .48 .16Z";
  for (let i = 0; i < count + (trip ? 3 : 0); i++) {
    const orbit = i >= count;
    const a =
      phase +
      tau * (orbit ? (i - count) / 3 : (i + random(-0.27, 0.27)) / count);
    const color = palette[i % palette.length];
    const drawn = orbit || (!arcade && (comic ? i % 4 !== 3 : i % 3 === 0));
    const scale =
      random(0.78, 1.24) *
      (drawn ? (comic ? 12 : 10) : arcade ? 21 : 18) *
      Math.sqrt(weight);
    const d = drawn ? star(arcade ? 4 : 5, arcade ? 0.23 : 0.49, 0.1) : spark;
    const neon = !comic && (!drawn || arcade);
    art +=
      '<g stroke-linejoin="round">' +
      (neon
        ? `<path d="${d}" fill="${color}" stroke="${color}" stroke-width=".46" opacity=".35"/><path d="${d}" fill="white" stroke="${color}" stroke-width=".13"/>`
        : `<path d="${d}" stroke="${ink}" fill="${color}" stroke-width=".19"/>${drawn ? '<path d="M-.3 -.16L-.13 -.21 0 -.56" fill="none" stroke="white" stroke-width=".13" stroke-linecap="round"/>' : ""}`) +
      "</g>";
    parts.push({
      a,
      drawn,
      orbit,
      scale,
      range: random(60, 102) * weight,
      spin: random(-6, 6),
      lag: random(0, 0.08),
      life: random(0.78, 0.92),
    });
  }
  layer.innerHTML = art;
  track.append(layer);
  const nodes = [...layer.children],
    flash = pass ? null : nodes.shift();
  timeline(layer, duration, (_, t) => {
    if (t === 1) {
      layer.remove();
      return;
    }
    const b = clamp(t / (arcade ? 0.62 : 0.39));
    if (flash) {
      flash.setAttribute(
        "transform",
        `scale(${weight * (arcade ? 68 : 46) * (1 - (1 - b) ** 3)})`,
      );
      flash.setAttribute("opacity", clamp((1 - b) * 2));
    }
    parts.forEach(({ a, drawn, orbit, scale, range, spin, lag, life }, i) => {
      const q = clamp(orbit ? (t - 0.31) / 0.69 : (t - lag) / life);
      const r = range * (1 - (1 - q) ** (drawn ? 2 : 2.8));
      const angle = orbit ? a + q * tau : a;
      const dx = Math.cos(angle) * (orbit ? 49 : r);
      const dy = orbit
        ? -31 + Math.sin(angle) * 15
        : Math.sin(a) * r + (drawn ? 42 * q * q - 17 * q : 0);
      const turn = ((drawn ? spin * q : a) * 360) / tau;
      const z = scale * Math.min(1, q * 8, (1 - q) * 2.3);
      nodes[i].setAttribute(
        "transform",
        `translate(${dx} ${dy}) rotate(${turn}) scale(${z})`,
      );
      nodes[i].setAttribute("opacity", clamp((1 - q) * 4));
    });
  });
}

const pick = (selector, root) => root.querySelector(selector);
const every = (selector, root) => [...root.querySelectorAll(selector)];
/** A round scoring chip with its number. */
export const chip = (kind, value) => `<span class="chip chip-${kind}" aria-hidden="true"><img src="assets/chips/${kind}.webp" alt="" /><b>${value}</b></span>`;

// --- small pictures ---------------------------------------------------------------------------------
export function movement(value) {
  const negative = value.startsWith("−");
  return `<g class="moveAmount" aria-label="${value} spaces"><path transform="scale(${negative ? -1 : 1} 1)" d="M-42 -21 H12 V-29 Q12 -36 19 -31 L49 -5 Q55 0 49 5 L19 31 Q12 36 12 29 V21 H-42 Q-49 21 -49 14 V-14 Q-49 -21 -42 -21Z" fill="${negative ? "#ff977b" : "#68f2ce"}" stroke="${ink}" stroke-width="5"/><text x="${negative ? 8 : -8}" y="12" text-anchor="middle" style="font:36px var(--display);fill:${ink};stroke:none;letter-spacing:1px">${value}</text></g>`;
}

export function pointStar() {
  return `<path d="M0 -20L6 -7L20 -6L10 4L13 19L0 12L-13 19L-10 4L-20 -6L-6 -7Z" fill="#ffda28" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>`;
}

// Both contact points move as the charge crosses the gap. Edge branches
// stay outside the token's face.
function charge(d) {
  return `<path d="${d}" stroke="#4a24a4" stroke-width="10"/><path d="${d}" stroke="#5afaff" stroke-width="6"/><path d="${d}" stroke="white" stroke-width="2.4"/>`;
}
export function electricArc(t) {
  const frames = Math.floor(t * 23);
  const arcs = [0, 1]
    .map((k) => {
      const phase = frames * 1.7 + k * 6;
      let d = "M6 50";
      for (let i = 1; i < 8; i++)
        d +=
          " L" +
          (6 + 11 * i + (i % 2 ? 4 : -4)) +
          " " +
          (50 +
            (k ? 1 : -1) *
              (13 + 11 * Math.sin(phase + i * 2.2) + (i % 2 ? 8 : -7)));
      return charge(d + " L94 50");
    })
    .join("");
  return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${arcs}<circle cx="6" cy="50" r="6" fill="#fff"/><circle cx="94" cy="50" r="6" fill="#fff"/></g>`;
}
export function corona(x, y, t, index) {
  const beat = Math.floor(t * 23);
  const arcs = [0, 1, 2]
    .map((i) => {
      let d = "";
      for (let j = 0; j < 6; j++) {
        const r = (j % 2 ? 54 : 43) + Math.sin(j * 5 + beat + i * 11) * 4,
          a = i * 2.095 + index + beat * 0.13 + j * 0.206;
        d += (j ? "L" : "M") + r * Math.cos(a) + " " + r * Math.sin(a);
      }
      return charge(d);
    })
    .join("");
  return `<g transform="translate(${x} ${y})" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${Math.min(1, t * 6, (1 - t) * 5)}">${arcs}</g>`;
}
export function powerCard(steal) {
  return `<rect x="-22" y="-28" width="44" height="56" rx="6" fill="${steal ? "#ff578c" : "#53e6ee"}" stroke="${ink}" stroke-width="5"/><path d="M-15 -19H15V19H-15Z" stroke="white" stroke-width="2" fill="none"/><path d="M0 -15Q3 -3 13 0Q3 3 0 15Q-3 3 -13 0Q-3 -3 0 -15" fill="#ffda26" stroke="${ink}" stroke-width="3"/>`;
}
export function takePower(steal) {
  return `<path fill="${steal ? "#ff6089" : "#ffc823"}" d="M94 46Q65 -2 26 25L24 12 1 45 41 47 35 36Q64 15 94 46Z"/><path d="M31 29Q50 16 67 22" fill="none" stroke="white" stroke-width="3"/><g transform="translate(50 74) scale(.82)">${steal ? "" : '<g transform="translate(12 -5) rotate(10)">' + powerCard(false) + "</g>"}<g transform="rotate(-9)">${powerCard(steal)}</g></g>`;
}
export function reroll(reverse) {
  const ring =
    '<path d="M11 52A39 39 0 0 1 78 23L88 12 94 46 59 41 69 32A26 26 0 0 0 24 52Z"/>';
  return `<g transform="${reverse ? "translate(100 0) scale(-1 1)" : "translate(0 0)"}"><g class="reel" stroke-width="4">${ring}<g transform="rotate(180 50 50)" fill="#27c9e7">${ring}</g></g></g><g class="pips" fill="${ink}" stroke="none"><circle cx="39" cy="61" r="5"/><circle cx="50" cy="50" r="5"/><circle cx="61" cy="39" r="5"/></g>`;
}

export function vortex(x, y, t) {
  const colors = ["#ff3d7f", "#ffc914", "#19b5fe", "#fff7e0"];
  return `<g transform="translate(${x} ${y}) rotate(${t * 780}) scale(${wave(t)})"><circle r="55" fill="#241339" stroke="#171127" stroke-width="7"/>${colors.map((c, i) => `<path transform="rotate(${90 * i})" fill="${c}" d="M0 0 Q-14 -45 47 -50 Q-2 -56 -19 -25 Q-21 -9 0 0"/>`).join("")}<circle r="10" fill="#171127"/></g>`;
}

export function graphic(content, box = "0 0 100 100") {
  return `<svg viewBox="${box}" aria-hidden="true" fill="#ffc914" stroke="#1b1b2f" stroke-width="6" stroke-linejoin="round" stroke-linecap="round">${content}</svg>`;
}

export function arrows(type) {
  const arrow = (fill) =>
    `<path d="M18 24H70L66 9Q64 3 72 6L113 29Q119 33 113 38L72 62Q65 65 66 58L70 44H18Q10 44 10 34T18 24Z" fill="${fill}"/><path d="M24 30H60" stroke="white" stroke-width="4"/>`;
  if (type === "swap")
    return graphic(
      arrow("#ffc914") +
        '<g transform="translate(125 127) rotate(180)">' +
        arrow("#19b5fe") +
        "</g>",
      "-3 0 132 128",
    );
  return graphic(
    (type === "left" ? '<g transform="translate(125 0) scale(-1 1)">' : "<g>") +
      arrow("#ffc914") +
      "</g>",
    "0 0 125 70",
  );
}

function swapTrails(one = "#fe7602", two = "#05ebf8") {
  const swoop = (color) =>
    `<path fill="${color}" d="M4 50Q19 10 68 19L64 4 98 31 66 54 69 39Q28 30 4 50Z"/><path d="M32 30Q46 24 59 26" stroke="white" stroke-width="4"/>`;
  return graphic(
    `<g class="outbound">${swoop(one)}</g><g transform="translate(102 106) rotate(180)"><g class="inbound">${swoop(two)}</g></g>`,
    "-3 -4 110 114",
  );
}

function flux() {
  const rings = [0, 1, 2]
    .map(
      (i) =>
        `<g class="coil"><ellipse cx="50" cy="50" rx="11" ry="35" stroke-width="13"/><ellipse cx="50" cy="50" rx="11" ry="35" stroke="#21e6ff" stroke-width="6"/></g>`,
    )
    .join("");
  return graphic(
    `<g fill="none"><path d="M7 50H93" stroke-width="15"/><path d="M7 50H93" stroke="#00caff" stroke-width="8"/>${rings}<path d="M5 49H93" stroke="white" stroke-width="3" stroke-dasharray="11 8"/></g>`,
  );
}

function firePaths() {
  return '<path class="outerFire" stroke="#211939" stroke-width="6" fill="#ff5024" d="M50 95C6 94 4 55 23 32Q23 52 34 52C24 22 59 23 47 3Q78 17 67 49Q80 40 78 26C106 67 84 95 50 95Z"/><path fill="#ffda28" stroke="none" d="M50 91C30 90 24 73 33 61L42 69Q42 47 57 42Q54 59 65 64L70 55Q80 88 50 91"/><path fill="#fff7be" stroke="none" d="M40 84L52 66 59 83Q54 92 40 84Z"/>';
}

function flame() {
  return graphic(firePaths());
}

function impact() {
  return graphic(
    '<g class="shock"><path fill="#ff4d31" d="M25 11L53 26 69 2 71 31 97 21 78 48 98 65 70 63 74 95 51 75 24 96 35 65 10 50 37 37Z"/><path stroke="none" fill="#ffea5c" d="M44 26L54 40 64 26 61 46 81 39 64 54 70 69 54 61 41 73 45 55 30 50 48 44Z"/></g><g class="punch"><path d="M2 33L27 34 47 50 28 66H2L20 50Z" fill="#19b5fe"/><path d="M1 50H9" stroke-width="5"/></g>',
  );
}

export function ropeArt() {
  const path = "M4 77Q16 56 29 74T55 74T81 74Q89 84 96 69";
  return `<g class="cord" fill="none" stroke-linecap="round"><path d="${path}" stroke="#211834" stroke-width="16"/><path d="${path}" stroke="#ffb137" stroke-width="9"/><path d="${path}" stroke="#a14e12" stroke-dasharray="2 9" stroke-width="7"/></g>`;
}

function tripWire() {
  return graphic(
    ropeArt() +
      '<g transform="translate(0 -7)"><g class="alarm" fill="#ffcb11"><path d="M39 5Q50 1 61 5L56 36H44Z"/><circle cx="50" cy="50" r="7"/></g></g>',
    "0 -9 100 109",
  );
}

function drip() {
  return graphic(
    `<g class="pool"><path fill="#ff9400" stroke-width="4" d="M5 82Q4 75 21 73Q26 64 43 70Q60 62 71 71Q98 70 95 82Q92 91 69 91Q60 99 40 92Q6 95 5 82Z"/><path fill="#ffde21" stroke="none" d="M13 81Q22 74 42 77Q58 67 83 80Q70 85 52 84Q33 91 13 81Z"/></g><g class="glob">${syrup(50, 11, 0.5, 0)}</g><path fill="none" stroke="#fff7ab" stroke-width="4" d="M14 82l14 -3M78 83l9 -2"/>`,
    "-10 0 120 105",
  );
}

export function syrup(x, y, t, i) {
  const q = wave(t),
    w = 4 * Math.sin(t * 19 + i);
  return `<g transform="translate(${x} ${y + 21}) scale(${q})"><path fill="#ff9300" stroke="#21162a" stroke-width="5" d="M-51 1Q-54 -17 -32 -14Q-19 -23 0 -13Q16 -4 26 -14C55 -22 65 12 42 15Q34 15 33 27C32 ${60 + w} 12 ${54 + w} 16 28Q15 16 8 21Q-2 35 -10 20Q-17 14 -20 33C-22 ${58 - w} -41 ${54 - w} -37 28Q-36 16 -44 14Q-54 13 -51 1Z"/><path fill="#ffcf17" d="M-46 0Q-35 -17 -7 -8T30 -9Q49 -10 46 3Q40 12 22 6Q9 2 -7 10Q-43 13 -46 0Z"/><path d="M-37 -2L-21 -5 M22 0L32 -3 M-29 28v8 M24 25v5" stroke="#fff3a3" stroke-width="5" stroke-linecap="round"/></g>`;
}

export function interaction(kind, look, symbol, colours) {
  if (kind === "contactMove") return "";
  if (kind === "warp") return graphic(vortex(0, 0, 0.5), "-65 -65 130 130");
  if (["pay", "gain", "loss"].includes(kind))
    return chip("bonus", kind === "pay" ? 1 : symbol.slice(1));
  if (kind === "swap") return swapTrails(...(colours ?? []));
  if (kind === "cut") return arrows("swap");
  if (kind === "follow") return arrows("right");
  if (kind === "copy")
    return graphic(takePower(look === "steal"), "-6 -6 112 122");
  if (kind === "shove") return impact();
  if (kind === "trip") return tripWire();
  if (kind === "dice") return graphic(reroll(look === "reverse"), "-5 -5 110 110");
  if (look === "static") return graphic(electricArc(0), "-6 -6 112 112");
  if (kind === "slow") return drip();
  if (look === "magnet") return flux();
  if (look === "fire") return flame();
  if (kind === "pull") {
    const color =
      look === "fire"
        ? "#ff7023"
        : look === "magnet"
          ? "#00b8ed"
          : "#ffbf20";
    return graphic(
      [0, 1, 2]
        .map(
          (j) =>
            `<path class="pulseBand" style="animation-delay:-${j * 0.13}s" d="M${34 + j * 26} 20l-22 30 22 30" fill="none" stroke-width="19"/><path d="M${34 + j * 26} 20l-22 30 22 30" fill="none" stroke="${color}" stroke-width="9"/>`,
        )
        .join(""),
    );
  }
  return symbol ? graphic(movement(symbol), "-57 -40 114 80") : "";
}

export function field(look, u, v, cx, cy, x, i) {
  const d = Math.hypot(cx - u, cy - v),
    angle = (Math.atan2(cy - v, cx - u) * 180) / Math.PI;
  if (d < 60) return "";
  const color =
    look === "fire" ? "#ff8024" : look === "rope" ? "#ffcb36" : "#1ce1ff";
  if (look === "fire") {
    const tongues = Array.from({ length: 7 }, (_, j) => {
      const q = (x * 1.65 + j / 7) % 1,
        s = wave(q);
      return `<g transform="translate(${q * d} ${Math.sin(j * 7 + x * 23) * 13 * s}) rotate(90) scale(${(0.11 + 0.2 * s) * s}) translate(-50 -50)">${firePaths()}</g>`;
    }).join("");
    return `<g transform="translate(${u} ${v}) rotate(${angle})" opacity="${wave(x)}">${tongues}</g>`;
  }
  const energy = Array.from({ length: 12 }, (_, j) => {
    const t = (j * 0.271 + x * 1.9 + i * 0.135) % 1,
      px = (1 - t) * d,
      py =
        Math.sin(t * 3.14159) *
        Math.sin(j * 3.8 + x * 5) *
        Math.min(34, d * 0.17);
    return `<path d="M${px} ${py}h${12 + t * 22}" stroke="${j % 3 ? color : "#fff"}" stroke-width="${j % 3 ? 5 : 3}" opacity="${wave(t)}"/>`;
  }).join("");
  const rings = [0, 1, 2]
    .map((j) => {
      const t = (x * 1.9 + j / 3) % 1;
      return `<ellipse cx="${d * (1 - t)}" rx="${9 + 6 * t}" ry="${19 + wave(t) * 24}" stroke="${color}" opacity="${wave(t) * 0.9}" stroke-width="6"/>`;
    })
    .join("");
  const rope =
    look === "rope"
      ? `<ellipse cx="${d}" rx="47" ry="40" stroke="#592720" stroke-width="10"/><ellipse cx="${d}" rx="47" ry="40" stroke="#ffc65c" stroke-width="6" stroke-dasharray="8 4"/>`
      : "";
  return `<g transform="translate(${u} ${v}) rotate(${angle})" opacity="${wave(x)}" fill="none" stroke-linecap="round"><path d="M0 0H${d}" stroke="#392165" stroke-width="10" opacity=".25"/>${energy}${rings}${rope}</g>`;
}

export function animateInteraction(el, kind, look, ms) {
  const move = (node, frames, delay = 0, duration = ms, iterations = 1) =>
    node &&
    animate(node, { transform: frames }, duration, {
      delay,
      iterations,
      easing: "ease-in-out",
      fill: "both",
    });
  if (kind === "swap") {
    for (const group of every(".outbound,.inbound", el))
      move(group, [
        "translateX(-32px) scale(.65)",
        "translateX(18px) scale(1.04)",
        "translateX(-12px)",
        "translateX(0)",
      ]);
    move(pick("svg", el), [
      "rotate(-25deg)",
      "rotate(180deg) scale(.78)",
      "rotate(360deg)",
    ]);
  }
  if (look === "magnet")
    every(".coil", el).forEach((g, i) =>
      move(
        g,
        [
          "translateX(30px) scaleY(.62)",
          "translateX(0) scaleY(1.1)",
          "translateX(-30px) scaleY(.62)",
        ],
        i * 90,
        ms * 0.37,
        2,
      ),
    );
  move(
    pick(".outerFire", el),
    [
      "scale(.9,.75) skewX(-6deg)",
      "scale(1,1.08) skewX(5deg)",
      "scale(.9,.75) skewX(-6deg)",
    ],
    0,
    ms / 4,
    4,
  );
  move(
    pick(".punch", el),
    ["translateX(-12px)", "translateX(19px)", "translateX(0)"],
    0,
    ms * 0.53,
  );
  move(
    pick(".shock", el),
    ["scale(.04)", "scale(1.3) rotate(10deg)", "scale(.95)"],
    ms * 0.18,
    ms * 0.65,
  );
  move(
    pick(".cord", el),
    ["scaleY(1)", "scaleY(-.75)", "scaleY(1)"],
    0,
    ms / 3,
    3,
  );
  move(
    pick(".alarm", el),
    [
      "translateY(12px) scale(.1)",
      "translateY(-10px) scale(1.15)",
      "translateY(0)",
    ],
    0,
    ms * 0.65,
  );
  move(pick(".reel", el), [
    "rotate(-25deg)",
    "rotate(360deg)",
    "rotate(382deg)",
    "rotate(360deg)",
  ]);
  move(pick(".pips", el), ["scale(1)", "scale(.2)", "scale(1)"], 0, ms / 2, 2);
  move(pick(".pool", el), ["scale(.61,1)", "scale(1.06,.94)", "scale(1)"]);
  move(
    pick(".glob", el),
    ["scale(.95,.78)", "scale(1,1.09)", "scale(1,.89)"],
    0,
    ms / 2,
    2,
  );
}
