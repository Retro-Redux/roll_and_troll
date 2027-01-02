import { PORTRAIT_COLOURS } from "./palette.js";
import { animate, clamp, pop, reduced, speed, timeline, wave } from "./motion.js";
import { animateInteraction, arrows, chip, electricArc, graphic, interaction, movement, pointStar, powerCard } from "./effects.js";

// The animated center (the approved V7 presentation): while something happens, the whole infield shows who did what
// to whom, in three lines of descending size beside the racers involved. Between moments it makes way for the stage
// (stage.js), which shows whose turn it is. The "Classic center" setting leaves the infield to the stage alone.
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const wrap = () => document.querySelector(".board-wrap");
const every = (selector, root) => [...root.querySelectorAll(selector)];

let animated = true;
export function setCenter(on) { animated = on; if (!on) clearAct(); }
export const centerAnimated = () => animated;
/** What is on the infield now, if anything is. */
export const actShown = () => wrap()?.querySelector(".act") ?? null;

/** Give the infield back to the stage. */
export function clearAct() {
  const board = wrap();
  if (!board) return;
  board.classList.remove("acting");
  board.querySelector(".act")?.remove();
}

// Its own background colour stands in for a picture that is still on its way, and it is painted in one go with the box.
const pic = (source) => `<img class="act-pic" alt="" decoding="sync"${PORTRAIT_COLOURS[source] ? ` style="background:${PORTRAIT_COLOURS[source]}"` : ""} src="assets/${source.startsWith("/") ? source.slice(1) : `racers/${source}-idle`}.webp" />`;

/**
 * Show a moment: { upper, headline, detail, pics, later }. `pics` is a racer's card, or "/folder/picture" for other art.
 * `later` keeps the description's place empty until revealDetail(), so nothing moves when it appears.
 * Returns the element, or null with the classic center.
 */
export function act({ upper = "", headline, detail = "", first, later = false }) {
  const board = wrap();
  if (!animated || !board) return null;
  clearAct();
  // The console under the board and the race log say the same to a screen reader.
  board.insertAdjacentHTML("beforeend", `<div class="act" aria-hidden="true"><div class="act-center">
    <section class="duet solo">${pic(first)}</section>
    <div class="act-text${later ? " later" : ""}"><span>${esc(upper)}</span><b>${esc(headline)}</b><em>${esc(detail)}</em></div></div></div>`);
  board.classList.add("acting");
  const shown = actShown();
  fitAct();
  return shown;
}
/** New words in place, keeping the pictures as they are. */
export function actWords({ upper, headline, detail }) {
  const text = actShown()?.querySelector(".act-text");
  if (!text) return;
  const [name, title, body] = text.children;
  if (upper != null) name.textContent = upper;
  if (headline != null) title.textContent = headline;
  if (detail != null) body.textContent = detail;
  text.classList.remove("later");
  fitAct();
}
export const revealDetail = () => actShown()?.querySelector(".act-text")?.classList.remove("later");

/** Letters keep the approved sizes and only shrink where they truly do not fit: the description first. */
export function fitAct() {
  const center = actShown()?.querySelector(".act-center");
  const text = center?.querySelector(".act-text");
  if (!text) return;
  const [name, headline, detail] = text.children;
  const tall = wrap().classList.contains("tall");
  const room = tall ? center.clientHeight - center.firstElementChild.offsetHeight - center.clientHeight * 0.035 : center.clientHeight;
  text.style.removeProperty("--type");
  detail.style.removeProperty("--body-size");
  const fits = () => text.offsetHeight <= room + 1 && [name, headline, detail].every((line) => line.scrollWidth <= line.clientWidth + 1)
    && headline.offsetHeight <= 2.15 * parseFloat(getComputedStyle(headline).fontSize) + 1;
  if (!fits() && detail.textContent.length > 19) {
    for (let size = 0.96; size > 0.6 && !fits(); size -= 0.04) detail.style.setProperty("--body-size", `calc(var(--description) * ${size})`);
  }
  for (let size = 0.97; size > 0.43 && !fits(); size -= 0.03) text.style.setProperty("--type", size);
}
addEventListener("resize", fitAct);
document.fonts?.addEventListener?.("loadingdone", fitAct);

/**
 * The approved choreography between the racers of a moment. `first` and `second` are cards (or art paths), `group` a list
 * of cards when several racers are affected. `symbol` is the signed number a point or movement change shows.
 * Returns the second picture, for dice that turn over.
 */
export function duet({ first, second = null, group = null, symbol = "", kind, look = "", ms = 800, still = false }) {
  const center = actShown()?.querySelector(".act-center");
  if (!center) return null;
  const colours = [first, second].map((card) => PORTRAIT_COLOURS[card]);
  const stage = document.createElement("section");
  stage.className = `duet ${kind}`;
  stage.innerHTML = `${pic(first)}<i>${interaction(kind, look, symbol, colours[0] && colours[1] ? colours : null)}</i>${group
    ? `<section class="affected many-${group.length}">${group.map((card) => `<figure>${pic(card)}</figure>`).join("")}</section>`
    : second ? pic(second) : ""}`;
  center.firstElementChild.replaceWith(stage);
  fitAct();
  const [left, right] = every(":scope > img", stage);
  if (still || kind === "contactMove") return right;
  const badge = stage.querySelector("i");
  const motion = (node, frames) => node && animate(node, { transform: frames }, ms, { easing: "ease-in-out", fill: "forwards" });
  const idle = "rotate(-3deg)", tilt = "rotate(8deg)", kick = "translateX(23%) rotate(14deg)", hit = "translateX(20%) rotate(24deg) scale(.9)";
  if (group) every("figure", stage).forEach((figure, slot) => animate(figure, { transform: kind === "trip"
    ? ["rotate(0)", "translateY(-20%) rotate(135deg)", "rotate(310deg)", "rotate(368deg) scale(1.1,.85)", "rotate(360deg)"]
    : ["scale(.8) translateX(24%)", "translateX(-12%) scale(1.06)", "none"] }, ms - 100, { delay: slot * 40 }));
  animateInteraction(badge, kind, look, ms);
  if (look === "static") {
    const arc = badge.querySelector("svg"), struck = every(".affected img, :scope > img", stage).slice(1);
    timeline(stage, ms - 20, (_, share) => {
      arc.innerHTML = electricArc(share);
      for (const picture of struck) picture.style.filter = share === 1 ? "" : `drop-shadow(0 0 ${2 + 2 * Math.sin(45 * share)}px #742ae8)`;
    });
  }
  if (!["pay", "warp", "gain", "loss", "copy", "swap", "trip", "pull", "shove", "slow"].includes(kind)) motion(badge, ["scale(.4)", "scale(1.13)", "scale(1)"]);
  if (["pay", "gain", "loss"].includes(kind)) { points(stage, { kind, symbol, ms, left, right, badge, center }); return right; }
  if (kind === "swap") {
    motion(left, [idle, "translate(85%,-28%) scale(1.22)", "translateX(170%) rotate(5deg)"]);
    motion(right, [tilt, "translate(-85%,27%) scale(.8)", "translateX(-170%) rotate(-5deg)"]);
  } else if (kind === "warp") {
    animate(left, [[idle, 0], ["rotate(130deg) scale(.76)", 0.19], ["rotate(395deg) scale(0)", 0.39], ["rotate(535deg) scale(0)", 0.47],
      ["rotate(940deg) scale(.7)", 0.64], ["rotate(1098deg) scale(1.07)", 0.74], ["rotate(1066deg) scale(.98)", 0.82], ["rotate(1088deg)", 0.89],
      ["rotate(1072deg)", 0.95], ["rotate(1077deg)", 1]].map(([transform, offset]) => ({ transform, offset })), ms, { fill: "forwards" });
    badge.style.opacity = 0;
    animate(badge, { opacity: [0, 1, 1, 1, 0], transform: ["rotate(0deg) scale(.2)", "rotate(390deg) scale(1.16)", "rotate(760deg) scale(.1)"] }, ms);
  } else if (kind === "win" || kind === "stumble") {
    motion(left, kind === "win" ? [idle, "translateY(-28%) rotate(-14deg)", "scale(1.12,.9)", idle]
      : [idle, "rotate(10deg)", "translateY(9%) rotate(68deg)", "rotate(33deg)"]);
  } else if (kind === "copy") {
    const steal = look === "steal";
    const packet = document.createElement("strong");
    packet.className = "packet";
    packet.innerHTML = graphic(powerCard(steal), "-28 -35 56 70");
    stage.append(packet);
    animate(packet, [
      { transform: "translate(145%,0) rotate(16deg) scale(.4)", opacity: 0 },
      { transform: "translate(130%,-18%) rotate(18deg)", opacity: 1, offset: 0.22 },
      { transform: "translate(0,-72%) rotate(-12deg)", opacity: 1, offset: 0.5 },
      { transform: "translate(-140%,0) rotate(-18deg) scale(.8)", opacity: 1, offset: 0.76 },
      { transform: "translate(-140%,0) scale(.15)", opacity: 0 }], ms);
    motion(right, steal ? [tilt, "translateX(-12%) rotate(-8deg)", "translateX(10%) rotate(16deg)", tilt] : [tilt, "scale(.9) rotate(0deg)", tilt, tilt]);
    motion(left, [idle, idle, idle, "rotate(-12deg) scale(1.12)", idle]);
  } else if (kind === "pull") {
    // The pull winds up, lets go, and the two meet: the burst belongs to that moment (see contactIn).
    const snap = (node, from, to) => animate(node, [[from, 0], [from, 0.32], [to, 0.77], [from, 1]].map(([transform, offset]) => ({ transform, offset })), 850, { easing: "linear", fill: "both" });
    snap(left, idle, "translateX(26%) rotate(9deg)");
    snap(right ?? stage.querySelector(".affected"), right ? tilt : "none", "translateX(-47%) rotate(-10deg)");
    animate(badge, { opacity: [1, 1, 0, 0] }, 850, { fill: "both" });
  } else {
    motion(left, kind === "cut" ? [idle, "translate(85%,-30%)", "translateX(170%)"]
      : kind === "shove" ? [idle, "translateX(62%) rotate(20deg)", idle, idle]
      : kind === "trip" ? [idle, "rotate(-8deg)", idle]
      : !right && !group ? [idle, "translateY(-16%) rotate(6deg) scale(1.08)", idle] : [idle, kick, idle]);
    motion(right, {
      shove: [tilt, tilt, hit, "rotate(350deg)"], trip: [tilt, tilt, "rotate(240deg)", "rotate(368deg)"],
      slow: [tilt, ...Array.from({ length: 10 }, (_, turn) => `rotate(${turn % 2 ? 12 : -12}deg)`), tilt],
      boost: [tilt, "translate(-12%,10%)", "translate(17%,-22%) scale(1.17)", tilt],
      dice: [tilt, "rotate(270deg) scale(.7)", "rotate(725deg)"], cut: [tilt, "translate(-85%,24%)", "translateX(-170%)"],
      follow: [tilt, "translateX(20%)", tilt], shadow: [tilt, "scale(1.18)", tilt],
    }[kind] ?? [tilt, hit, tilt]);
    if (kind === "shove") badge.style.visibility = "hidden"; // the burst at the contact takes the place of the drawn one
  }
  return right;
}

/** Points in the center: a chip comes from behind the words to the racer, leaves the other way, or changes hands. */
function points(stage, { kind, symbol, ms, left, right, badge, center }) {
  stage.classList.add("transaction");
  const amount = symbol.replace(/\D/g, "");
  const cue = document.createElement("strong");
  cue.className = "transfer";
  cue.innerHTML = (kind === "pay" ? [`−${amount}`, `+${amount}`] : [symbol]).map((text) => `<span>${text}${graphic(pointStar(), "-25 -25 50 50")}</span>`).join("");
  stage.append(cue);
  badge.style.opacity = 0;
  if (kind === "pay") {
    stage.insertAdjacentHTML("beforeend", `<strong class="toll-arrow">${arrows("right")}</strong>`);
    animate(badge, { transform: ["translateX(-125%) scale(.45)", "translateY(-45%) scale(1.1)", "translateX(125%) scale(.5)"], opacity: [0, 1, 1, 0] }, ms);
  } else if (!reduced.matches) {
    requestAnimationFrame(() => {
      if (!stage.isConnected) return;
      const middle = (node) => { const box = node.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; };
      const [x, y] = middle(badge), [u, v] = middle(center.querySelector(".act-text > b")), [a, b] = middle(left);
      const way = kind === "gain" ? 1 : -1;
      animate(badge, Array.from({ length: 19 }, (_, step) => {
        const at = step / 18, far = way > 0 ? 1 - at : at, arc = wave(at);
        return { transform: `translate(${(u - x) * far + (a - x) * (1 - far) + arc * 18}px,${(v - y) * far + (b - y) * (1 - far) - arc * 14}px) rotate(${way * (at - 1) * 100}deg) scale(${0.62 + 0.58 * arc})`,
          opacity: Math.min(1, at * 4, (1 - at) * 5) };
      }), ms, { easing: "ease-in-out" });
    });
  }
  const jiggle = { transform: ["rotate(-3deg)", "rotate(8deg) scale(1.09)", "rotate(-10deg) scale(.97)", "rotate(6deg)", "rotate(-3deg)"] };
  animate(left, jiggle, 310, { delay: kind === "gain" ? ms * 0.81 : 50 });
  animate(right, jiggle, 300, { delay: ms * 0.8 });
  every("span", cue).forEach((text, slot) => animate(text, { transform: ["translateY(32%) scale(.4)", "translateY(0) scale(1.14)", "translateY(-12%) scale(1)", "translateY(-42%) scale(.97)"], opacity: [0, 1, 0.93, 0] },
    650, { delay: kind === "loss" ? 120 : kind === "pay" && !slot ? 180 : ms * 0.82, fill: "both" }));
}

/** The prize of a finish flies from its place above the finish line to the racer in the center. Resolves when it lands. */
export async function award(card, place, value) {
  const center = actShown()?.querySelector(".act-center");
  const source = document.querySelector(`.prizes .chip-${place === 1 ? "gold" : "silver"}`);
  if (!center || !source) return;
  const from = source.getBoundingClientRect();
  const stage = document.createElement("section");
  stage.className = "duet podium-cue";
  stage.innerHTML = pic(card) + chip(place === 1 ? "gold" : "silver", value);
  center.firstElementChild.replaceWith(stage);
  fitAct();
  if (reduced.matches) return;
  const token = stage.querySelector(".chip"), to = token.getBoundingClientRect();
  const x = from.x - to.x + (from.width - to.width) / 2, y = from.y - to.y + (from.height - to.height) / 2;
  source.style.opacity = ".25";
  animate(stage.querySelector("img"), { transform: ["none", "translateY(-18%) rotate(-12deg)", "rotate(-4deg)"] }, 620);
  await animate(token, { transform: [`translate(${x}px,${y}px) scale(${from.width / to.width})`, `translate(${x * 0.44}px,${y * 0.5 - to.height * 0.4}px) scale(.85) rotate(-22deg)`, "scale(1.18) rotate(8deg)", "scale(1)"] }, 780, { easing: "ease-out" });
  source.style.opacity = "";
}

/** Where the racers of the moment stand now, in pixels of the board: [[x, y, width], …]. */
export function actSpots() {
  const board = wrap(), stage = actShown()?.querySelector(".duet");
  if (!board || !stage) return [];
  const field = board.getBoundingClientRect();
  return every(":scope > img, .affected img", stage).map((picture) => {
    const box = picture.getBoundingClientRect();
    return [box.left + box.width / 2 - field.left, box.top + box.height / 2 - field.top, picture.offsetWidth];
  });
}
/** Two racers on one space: they meet in the center as they meet on the board, or brush past each other. */
export function meet(passing) {
  const stage = actShown()?.querySelector(".duet");
  if (!stage) return;
  const [left, right] = every(":scope > img", stage);
  animate(left, { transform: ["translateX(-5%) rotate(-6deg)", passing ? "translate(78%,-36%) rotate(10deg)" : "translateX(70%) rotate(12deg)", passing ? "translateX(170%) rotate(6deg)" : "translateX(22%) rotate(-5deg)"] }, 440, { fill: "both" });
  animate(right, { transform: ["rotate(6deg)", passing ? "translate(-50%,16%)" : "rotate(5deg)", passing ? "translateX(-170%) rotate(-5deg)" : "translateX(-10%) rotate(10deg)"] }, 440, { fill: "both" });
}

/** Confetti over the whole game window for a finish on the track. It never takes a click and clears itself away. */
export function confetti(colours) {
  if (reduced.matches) return;
  const sky = document.createElement("div");
  sky.className = "race-confetti";
  sky.setAttribute("aria-hidden", "true");
  (document.getElementById("app") ?? document.body).append(sky);
  const fall = innerHeight + 55, pieces = [];
  for (let piece = 0; piece < 106; piece += 1) {
    const dot = document.createElement("i");
    dot.style.cssText = `left:${(piece * 37) % 99}%;background:${colours[piece % colours.length]}`;
    sky.append(dot);
    const sway = Math.sin(piece) * 50;
    pieces.push(animate(dot, { transform: ["none", `translate(${sway * 0.65}px,${fall * 0.46}px) rotate(220deg)`, `translate(${sway}px,${fall + 70}px) rotate(500deg)`], opacity: [1, 1, 0] },
      1160 + (piece % 5) * 90, { delay: (piece * 137) % 1260, fill: "both" }));
  }
  Promise.all(pieces).then(() => sky.remove());
}

// --- feedback beside the racers' scores ------------------------------------------------------------
const signed = (value) => `${value > 0 ? "+" : "−"}${Math.abs(value)}`;
/** The signed number that rises and fades over a racer's score, and the score's own bounce. */
export function scorePop(idx, value) {
  const row = document.querySelector(`#lineup .seat[data-idx="${idx}"]`);
  if (!row || !value) return;
  pop(row.querySelector(".pts"));
  if (reduced.matches) return;
  const tag = document.createElement("strong");
  tag.className = `score-pop${value < 0 ? " less" : ""}`;
  tag.setAttribute("aria-hidden", "true");
  tag.innerHTML = signed(value) + graphic(pointStar(), "-25 -25 50 50");
  row.querySelector("summary").append(tag);
  animate(tag, { transform: ["scale(.3)", "translateY(-35%) scale(1.25)", "translateY(-65%)"], opacity: [0, 1, 0.87, 0] }, 600).then(() => tag.remove());
}

/** A point chip across the page, from one element to another, in an arc. Resolves when it lands. */
export async function flyPoint(from, to, value, across = false) {
  if (!from || !to || reduced.matches) return;
  const middle = (node) => { const box = node.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; };
  const token = document.createElement("div");
  token.className = "flying-point";
  token.setAttribute("aria-hidden", "true");
  token.innerHTML = chip("bonus", value);
  (document.getElementById("app") ?? document.body).append(token);
  await timeline(token, 550, (_, x) => {
    if (!from.isConnected || !to.isConnected) return;
    const [u, v] = middle(from), [X, Y] = middle(to);
    token.style.transform = `translate(${u + (X - u) * x - (across ? wave(x) * 55 : 0)}px,${v + (Y - v) * x - wave(x) * (across ? 15 : Math.min(80, Math.max(0, v) * 0.55))}px) translate(-50%,-50%) scale(${x === 1 ? 0 : Math.min(1, x * 7)}) rotate(${x * 360}deg)`;
  });
  token.remove();
}
export { movement, signed, clamp, speed };
