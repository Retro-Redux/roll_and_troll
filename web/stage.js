import { PORTRAIT_COLOURS } from "./palette.js";
import { portrait } from "./portraits.js";

// The stage: the middle of the board shows whose turn it is, big and moving, with its power beside it.
// Powers of other racers, showdowns, round warnings and finishes play out on top of it for a moment.
// Nothing here touches the rules. The racer art is the approved art, shown whole and never changed.
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const host = () => document.getElementById("stage");

let star = null; // what the stage shows now, kept so a redrawn race screen can put it back
let isPaused = () => false;
let ticker = null;
let overTimer = null;

/** The racer's portrait with its eight-frame animation sheet on top. The still picture stays underneath. */
function art(card) {
  const sheet = reduced.matches ? "" : `<image class="stage-sheet" href="assets/racers/${card}.webp" width="2048" height="1024" pointer-events="none" onload="this.dataset.ready=1" onerror="this.remove()"/>`;
  return portrait(card).replace("</svg>", `${sheet}</svg>`);
}

/** The picture's own background colour behind it, so the box is never black while a picture is on its way. */
const ground = (card) => ` style="background:${PORTRAIT_COLOURS[card] ?? "#05ebf8"}"`;

const touch = matchMedia("(hover: none)");
let tapped = false, rollUntil = 0;
/** A roll: the racer on stage moves for a moment, on every kind of screen. */
export function stageRoll() { rollUntil = Date.now() + 2000; }
/** A tap on the racer on stage. On a touch screen it is a lasting switch: on, the racer always moves;
 * off, it moves only for a roll. Says whether it took the tap. */
export function stageTap() {
  if (!touch.matches) return false;
  tapped = !tapped;
  return true;
}

function tick() {
  const held = isPaused();
  // The rays behind the racer stop with everything else while a window or a pause is up.
  document.getElementById("stage")?.classList.toggle("held", held);
  if (reduced.matches || document.hidden || held) return;
  for (const sheet of document.querySelectorAll(".stage-sheet[data-ready]")) {
    // The racer whose turn it is is a still picture until asked. It moves for a moment after a roll, and
    // besides that under the pointer (or with keyboard focus on it), or on a touch screen while switched on by a tap.
    const spot = sheet.closest(".onstage-star .onstage-art");
    if (spot && !(Date.now() < rollUntil || (touch.matches ? tapped : spot.matches(":hover, :focus-visible")))) {
      if (sheet.dataset.frame !== "0") { sheet.dataset.frame = 0; sheet.setAttribute("x", 0); sheet.setAttribute("y", 0); }
      continue;
    }
    const frame = (Number(sheet.dataset.frame ?? 0) + 1) % 8;
    sheet.dataset.frame = frame;
    sheet.setAttribute("x", -512 * (frame % 4));
    sheet.setAttribute("y", frame < 4 ? 0 : -512);
  }
}

function starHtml() {
  if (!star) return "";
  if (star.kind === "grid") {
    return `<div class="onstage-star onstage-grid"><div class="onstage-faces">${star.seats.map((seat) => `<span style="--seat:${seat.colour}">${portrait(seat.card, { face: true })}</span>`).join("")}</div>
      <strong class="onstage-name">On your marks…</strong></div>`;
  }
  if (star.kind === "beast") {
    return `<div class="onstage-star beast" style="--seat:#ff8a1f"><div class="onstage-glow"><i class="onstage-rays"></i></div>
      <span class="onstage-art"${ground("beast")}>${art("beast")}</span>
      <div class="onstage-info"><span class="onstage-turn">After every turn</span><strong class="onstage-name">The Beast</strong>
        <p class="onstage-power"><b>Nobody owns it.</b> <span>It moves a die roll after every turn. Racers it passes are out of the race.</span></p></div></div>`;
  }
  return `<div class="onstage-star" style="--seat:${star.colour}"><div class="onstage-glow"><i class="onstage-rays"></i></div>
    <button class="onstage-art"${ground(star.card)} data-stage-card="${star.idx}" aria-label="${esc(star.name)}. Open card.">${art(star.card)}</button>
    <div class="onstage-info"><span class="onstage-turn">${esc(star.turn)}</span><strong class="onstage-name">${esc(star.name)}</strong>
      ${powerHtml()}</div></div>`;
}
/** The power the racer on stage has now: its own, or the one it copied, drew or stole, with the racer that one is from. */
function powerHtml() {
  const { power, summary, from, card } = star.now ?? star, borrowed = star.now && from;
  return `<p class="onstage-power${summary.length > (borrowed ? 110 : 135) ? " long" : ""}${star.now ? " changed" : ""}">${borrowed ? `<i class="onstage-from">${portrait(card, { face: true })}</i>` : ""}<b>${esc(power)}${borrowed ? ` <small>from ${esc(from)}</small>` : ""}.</b> <span>${esc(summary)}</span></p>`;
}
/** The racer on stage got another power, or lost the one it had: only that line changes, the picture goes on. */
export function showNow(now) {
  if (star?.kind !== "racer" || JSON.stringify(star.now ?? null) === JSON.stringify(now)) return;
  star.now = now;
  const line = host()?.querySelector(".onstage-star .onstage-power");
  if (line) line.outerHTML = powerHtml();
}

function drawStar() {
  const stage = host();
  if (!stage) return;
  stage.querySelector(".onstage-star")?.remove();
  stage.insertAdjacentHTML("afterbegin", starHtml());
  ticker ??= setInterval(tick, 125);
}

export const stageHtml = () => `<div class="onstage" id="stage"></div>`;
/** Tell the stage how to know that the game is paused, so its animation holds still with everything else. */
export function stagePaused(check) { isPaused = check; }
/** Put back whatever was on stage after the race screen is drawn again. */
export function mountStage() { drawStar(); }
export const onStage = () => star;

/** The racer whose turn it is: { idx, card, name, power, summary, turn, colour }. */
export function showRacer(racer) {
  // The same racer again (a second question in its turn) stays as it is, mid-animation.
  if (star?.kind === "racer" && star.idx === racer.idx && star.card === racer.card && star.colour === racer.colour && host()?.querySelector(".onstage-star")) return showNow(racer.now ?? null);
  star = { kind: "racer", ...racer };
  drawStar();
}
export function showBeast() {
  if (star?.kind === "beast" && host()?.querySelector(".onstage-star")) return;
  star = { kind: "beast" };
  drawStar();
}
/** Before the first turn: everyone in the race, lined up. */
export function showGrid(seats) { star = { kind: "grid", seats }; drawStar(); }
export function clearStage() {
  star = null;
  clearTimeout(overTimer);
  host()?.replaceChildren();
}

// --- moments on top of the stage -------------------------------------------------------------------
function over(kind, html, ms = 0) {
  const stage = host();
  if (!stage) return null;
  clearTimeout(overTimer);
  stage.querySelector(".onstage-over")?.remove();
  stage.insertAdjacentHTML("beforeend", `<div class="onstage-over" data-kind="${kind}">${html}</div>`);
  if (ms) overTimer = setTimeout(() => clearOver(kind), ms);
  return stage.querySelector(".onstage-over");
}
/** Take the moment off the stage. With a kind, only if that kind is the one showing. */
export function clearOver(kind = null) {
  const shown = host()?.querySelector(".onstage-over");
  if (!shown || (kind && shown.dataset.kind !== kind)) return;
  clearTimeout(overTimer);
  shown.remove();
}

/** The star's own power fires: its power line and picture jump. */
export function flashPower() {
  const shown = host()?.querySelector(".onstage-star");
  if (!shown) return;
  shown.classList.remove("fire");
  void shown.offsetWidth; // start the animation again when the power fires twice in a row
  shown.classList.add("fire");
}

/** Another racer's power fires: that racer pops in at the corner of the stage with the power's name. */
export function cameo({ card, name, power, colour }, ms) {
  over("cameo", `<div class="onstage-cameo" style="--seat:${colour}"><span class="onstage-mini">${portrait(card, { face: true })}</span>
    <span><small>${esc(name)}</small><strong>${esc(power)}!</strong></span></div>`, ms);
}

/** A showdown: the two racers face each other until the dice have landed and one of them wins. */
export function duel(one, two) {
  const fighter = (racer) => `<figure data-idx="${racer.idx}" style="--seat:${racer.colour}"><span class="onstage-art"${ground(racer.card)}>${art(racer.card)}</span><figcaption>${esc(racer.name)}</figcaption></figure>`;
  over("duel", `<div class="onstage-duel">${fighter(one)}<b class="onstage-vs">VS</b>${fighter(two)}</div>`);
}
export function duelWinner(idx) {
  for (const fighter of host()?.querySelectorAll(".onstage-duel figure") ?? []) fighter.classList.add(Number(fighter.dataset.idx) === idx ? "won" : "lost");
}

/** A big announcement across the stage: rounds running out, a racer crossing the line. */
export function banner({ text, kind, card = null, colour = "" }, ms) {
  over("banner", `<div class="onstage-banner ${kind}"${colour ? ` style="--seat:${colour}"` : ""}>${card ? `<span class="onstage-mini">${portrait(card, { face: true })}</span>` : ""}<strong>${esc(text)}</strong></div>`, ms);
}
