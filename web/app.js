import { enablePortraits, portrait } from "./portraits.js";
import { GAME_NAME, MIX_NAME, SECOND_SET_NAME, TAGLINE } from "./config.js";
import { boardSvg, drawPieces, drawTiles, markSpace, PLAYER_COLORS } from "./board.js";
import { setMusic, setSound, sounds, unlockAudio } from "./audio.js";
import { dieFace, showRoll } from "./dice.js";
import { api } from "./backend.js";
import { creditsHtml, helpHtml, wireHelp } from "./help.js";

const app = document.getElementById("app");
enablePortraits(document.body);
document.title = GAME_NAME;

const store = {
  get: (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* private browsing */ } },
};
const state = {
  cast: {},
  view: null,
  played: 0,
  shown: [],
  screen: "",
  playing: false,
  timer: null,
  log: [],
  name: store.get("rollandtroll-name", ""),
  opponents: Number(store.get("rollandtroll-opponents", "3")),
  fast: store.get("rollandtroll-speed", "normal") === "fast",
  sound: store.get("rollandtroll-sound", "on") === "on",
  music: store.get("rollandtroll-music", "on") === "on",
  draft: store.get("rollandtroll-draft", "on") === "on",
  racers: store.get("rollandtroll-racers", "base"),
  tracks: store.get("rollandtroll-tracks", "base"),
  wildcards: [],
  board: null,
  wildcardWaiting: false,
  lastPower: null,
  roll: null,
  turn: null,
  chain: 0,
  error: "",
};

setSound(state.sound);
setMusic(state.music);
const pace = () => (state.fast ? 0.4 : 1);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Animations hold still while the pause menu or a page opened from it is showing.
async function wait(ms) {
  await sleep(ms * pace());
  while (state.paused) await sleep(120);
}
const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));


function cardHtml(id, { tag = "div", extra = "", badge = "" } = {}) {
  const racer = state.cast[id];
  return `<${tag} class="card ${extra}" data-card="${id}" ${tag === "div" ? 'tabindex="0"' : ""}>
    <span class="card-art">${portrait(id)}</span>
    <span class="card-name">${esc(racer.name)}</span>
    <span class="card-power">${esc(racer.power)}</span>
    <span class="card-text">${esc(racer.summary)}</span>
    ${badge ? `<span class="card-badge">${esc(badge)}</span>` : ""}
  </${tag}>`;
}

// --- pause menu, How to play, Credits: layered over whatever screen is showing ----------------
const layer = document.createElement("div");
layer.id = "layer";
layer.hidden = true;
document.body.appendChild(layer);
let layerStack = [];

function drawLayer() {
  const kind = layerStack[layerStack.length - 1];
  const inMatch = Boolean(state.view) && state.screen !== "final";
  state.paused = layerStack.length > 0 && inMatch;
  if (!kind) { layer.innerHTML = ""; layer.hidden = true; return; }
  layer.hidden = false;
  const back = `<button class="chip-button" data-action="layer-back">${layerStack.length > 1 ? "Back" : "Close"}</button>`;
  if (kind === "pause") {
    layer.innerHTML = `<div class="sheet small" role="dialog" aria-modal="true" aria-label="Game menu"><h2>Paused</h2>
      <div class="sheet-buttons">${speedButton()}</div>
      <button class="big-button" data-action="layer-back">Resume</button>
      <div class="sheet-buttons"><button class="chip-button" data-action="help">How to play</button><button class="chip-button" data-action="credits">Credits</button><button class="chip-button" data-action="quit">Quit to main menu</button></div></div>`;
  } else {
    layer.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${kind === "help" ? "How to play" : "Credits"}"><div class="sheet-top">${back}</div>
      <div class="sheet-body">${kind === "help" ? helpHtml(state.cast, state.wildcards) : creditsHtml()}</div></div>`;
    if (kind === "help") wireHelp(layer);
  }
  layer.querySelector(".big-button, .chip-button")?.focus();
}
function openLayer(kind) { layerStack.push(kind); drawLayer(); }
function closeLayer(all = false) { if (all) layerStack = []; else layerStack.pop(); drawLayer(); }
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (layerStack.length) closeLayer();
  else if (state.view && state.screen !== "final" && state.screen !== "title") openLayer("pause");
});

function speedButton() {
  return `<button class="chip-button" data-action="music" aria-pressed="${state.music}">Music: ${state.music ? "on" : "off"}</button><button class="chip-button" data-action="sound" aria-pressed="${state.sound}">Sound: ${state.sound ? "on" : "off"}</button><button class="chip-button" data-action="speed" aria-pressed="${state.fast}">Speed: ${state.fast ? "fast" : "normal"}</button>`;
}

// --- screens -----------------------------------------------------------------
// The first screen. Browsers only allow sound after a click, so the Start button is the one thing that
// opens the menu and starts the music.
// Easter egg: clicking the title gives it a random new look (the logo or one of the fonts) and a new way of moving.
// The painted logo is the title's first look. The others are fonts, so the easter egg keeps working.
const LOGO_LOOK = "logo";
const TITLE_FONTS = [LOGO_LOOK, "", "Shrikhand", "Monoton", "Bungee Shade", "Righteous", "Lobster", "Rye", "Modak", "Fascinate"];
const TITLE_MOVES = ["drift", "wave", "swing", "jelly", "pulse", "hop", "twirl"];
const titleLook = { font: 0, move: 0 };
let logoMissing = false;

function titleLetters() {
  return [...GAME_NAME].map((letter, index) => {
    if (letter === " ") return "<i>&nbsp;</i>";
    const seed = Math.sin((index + 1) * 12.9898) * 43758.5453;
    const pick = (n) => { const v = Math.sin(seed + n * 78.233) * 43758.5453; return v - Math.floor(v); };
    return `<i style="--n:${index};--bob:${(2.3 + pick(1) * 1.9).toFixed(2)}s;--tilt:${(3.1 + pick(2) * 2.6).toFixed(2)}s;--lift:${(5 + pick(3) * 9).toFixed(1)}px;--lean:${(1.5 + pick(4) * 3).toFixed(1)}deg;--wait:${(-pick(5) * 4).toFixed(2)}s">${esc(letter)}</i>`;
  }).join("");
}

function applyTitleLook() {
  const word = app.querySelector(".title-word");
  if (!word) return;
  if (logoMissing && TITLE_FONTS[titleLook.font] === LOGO_LOOK) titleLook.font = 1;
  const font = TITLE_FONTS[titleLook.font];
  word.classList.toggle("logo-look", font === LOGO_LOOK);
  word.style.fontFamily = font && font !== LOGO_LOOK ? `"${font}", var(--display)` : "";
  word.dataset.move = TITLE_MOVES[titleLook.move];
  fitTitle();
  if (font && font !== LOGO_LOOK) document.fonts.load(`40px "${font}"`).then(fitTitle, () => {});
}

// Some fonts are much wider than others: shrink the title until it fits the screen.
function fitTitle() {
  const word = app.querySelector(".title-word");
  if (!word) return;
  word.style.fontSize = "";
  if (word.classList.contains("logo-look")) return;
  const room = window.innerWidth * 0.9;
  if (word.offsetWidth > room) word.style.fontSize = `${parseFloat(getComputedStyle(word).fontSize) * room / word.offsetWidth}px`;
}
window.addEventListener("resize", fitTitle);

// Both easter eggs ignore clicks until the last one has finished, so rapid clicking cannot pile up.
let titleBusy = false;
function titleCooldown(ms) {
  if (titleBusy) return false;
  titleBusy = true;
  setTimeout(() => { titleBusy = false; }, ms);
  return true;
}

// Clicking the background moves every rainbow band up by one, so the colours seem to climb.
// The position lives on #app, so it carries over from the title screen to the main menu.
let rainbowStep = 0;
function climbRainbow() {
  if (!titleCooldown(520)) return;
  rainbowStep += 1;
  app.style.setProperty("--shift", `${rainbowStep * 60}px`);
  if (rainbowStep >= 6) {
    // Six steps is one full cycle of colours: snap back to the start, which looks identical.
    setTimeout(() => {
      rainbowStep = 0;
      app.classList.add("no-ease");
      app.style.setProperty("--shift", "0px");
      void app.offsetWidth;
      app.classList.remove("no-ease");
    }, 480);
  }
}

function shuffleTitle() {
  if (!titleCooldown(350)) return;
  const other = (count, current) => (current + 1 + Math.floor(Math.random() * (count - 1))) % count;
  do titleLook.font = other(TITLE_FONTS.length, titleLook.font); while (logoMissing && TITLE_FONTS[titleLook.font] === LOGO_LOOK);
  titleLook.move = other(TITLE_MOVES.length, titleLook.move);
  applyTitleLook();
}

function renderTitle() {
  state.screen = "title";
  app.innerHTML = `<main class="menu title-screen">
    <h1><button class="title-word" data-action="title" aria-label="${esc(GAME_NAME)}"><img class="title-logo" src="assets/logo.png" alt="" width="1500" height="500" /><span class="title-letters">${titleLetters()}</span></button></h1>
    <p class="title-tag">${esc(TAGLINE)}</p>
    <button class="title-prompt" data-action="enter">Click to start</button></main>`;
  app.querySelector(".title-logo").addEventListener("error", () => { logoMissing = true; applyTitleLook(); });
  applyTitleLook();
  app.querySelector(".title-prompt").focus();
}

// The three choices for which racers are dealt and which tracks are raced on.
const SET_CHOICES = ["base", "second", "both"];
const pickSet = (value) => (SET_CHOICES.includes(value) ? value : "base");
function setCount(set) { return Object.values(state.cast).filter((racer) => set === "both" || racer.set === set).length; }

function renderMenu() {
  state.screen = "menu";
  state.racers = pickSet(state.racers);
  state.tracks = pickSet(state.tracks);
  // The title follows the racer choice: the first set, the second set, or both under one roof.
  const setNames = { base: GAME_NAME, second: SECOND_SET_NAME, both: MIX_NAME };
  const logos = { base: "logo.png", second: "logo-second-spin.png", both: "logo-full-troll.png" };
  const heading = `<h1 class="menu-logo"><img src="assets/${logos[state.racers]}" alt="${esc(setNames[state.racers])}" width="1500" height="500" /></h1>`;
  const racerLabels = { base: GAME_NAME, second: SECOND_SET_NAME, both: MIX_NAME };
  const trackLabels = { base: "First two", second: SECOND_SET_NAME, both: "All four" };
  const trackNotes = { base: "Sunny Sprint and Tangle Trail, two races each.", second: "Wildcard Way and Portal Parade, two races each.", both: "One race on each of the four tracks." };
  app.innerHTML = `<main class="menu main-menu">
    <header class="menu-title">${heading}<p>${esc(TAGLINE)}</p></header>
    <section class="menu-panel">
      <div class="menu-fields">
      <label class="field"><span>Your name</span><input id="name" maxlength="24" placeholder="Player" value="${esc(state.name)}" /></label>
      <div class="field"><span>Computer opponents</span>
        <div class="stepper" role="group" aria-label="Computer opponents">${[1, 2, 3, 4, 5].map((count) => `<button data-opponents="${count}" aria-pressed="${count === state.opponents}">${count}</button>`).join("")}</div>
      </div>
      <div class="field"><span>Getting your racers</span>
        <div class="stepper" role="group" aria-label="Getting your racers"><button data-draft="on" aria-pressed="${state.draft}">Draft them</button><button data-draft="off" aria-pressed="${!state.draft}">Quick deal</button></div>
      </div>
      <div class="field"><span>Racers</span>
        <div class="stepper" role="group" aria-label="Racers">${SET_CHOICES.map((set) => `<button data-racers="${set}" aria-pressed="${set === state.racers}">${esc(racerLabels[set])}</button>`).join("")}</div>
        <small class="field-note">${state.racers === "both" ? `All ${setCount("both")} racers from both sets, shuffled together.` : `The ${setCount(state.racers)} racers of ${state.racers === "base" ? "the first set" : esc(SECOND_SET_NAME)}.`}</small>
      </div>
      <div class="field"><span>Tracks</span>
        <div class="stepper" role="group" aria-label="Tracks">${SET_CHOICES.map((set) => `<button data-tracks="${set}" aria-pressed="${set === state.tracks}">${esc(trackLabels[set])}</button>`).join("")}</div>
        <small class="field-note">${trackNotes[state.tracks]}</small>
      </div>
      <button class="big-button" data-action="start">Play</button>
      </div>
      <div class="menu-row"><button class="chip-button" data-action="help">How to play</button><button class="chip-button" data-action="gallery">Meet the racers</button>${speedButton()}<button class="link-button" data-action="credits">Credits</button></div>
      ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ""}
    </section>
  </main>`;
  // If a logo file is missing, fall back to the name in text.
  app.querySelector(".menu-logo img")?.addEventListener("error", (event) => { event.target.parentElement.textContent = setNames[state.racers]; });
}

// The ribbon and rules box have fixed bounds in the printed frame. Shrink
// only overflowing labels, measuring all cards together on each pass.
function fitCards() {
  let labels = [...app.querySelectorAll(".card-name, .card-power, .card-text")];
  for (const label of labels) label.style.removeProperty("font-size");
  for (let step = 1; labels.length && step <= 12; step++) {
    labels = labels.filter(el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
    const sizes = labels.map(el => parseFloat(getComputedStyle(el).fontSize) * 0.96);
    labels.forEach((el, i) => { el.style.fontSize = sizes[i] + "px"; });
  }
}
window.addEventListener("resize", fitCards);
document.fonts.addEventListener("loadingdone", fitCards);

function renderGallery() {
  state.screen = "gallery";
  app.innerHTML = `<main class="page"><header class="page-head"><h2>The racers</h2><button class="chip-button" data-action="menu">Back</button></header>
    ${[["base", "The first set"], ["second", SECOND_SET_NAME]].map(([set, title]) => `<h3 class="set-head">${esc(title)}</h3>
    <div class="card-grid">${Object.keys(state.cast).filter((id) => state.cast[id].set === set).map((id) => cardHtml(id)).join("")}</div>`).join("")}</main>`;
  fitCards();
}

function scoreboard(view) {
  return `<ol class="scores">${view.players.map((player) => `<li><i style="background:${PLAYER_COLORS[player.id]}"></i><strong>${esc(player.name)}${player.human ? " (you)" : ""}</strong><b>${player.score}</b></li>`).join("")}</ol>`;
}

function topbar(view) {
  return `<header class="topbar"><strong class="wordmark">${esc(GAME_NAME)}</strong>
    <span class="race-pips">${Array.from({ length: view.race.of }, (_, index) => `<i class="${index + 1 === view.race.number ? "now" : index + 1 < view.race.number ? "done" : ""}">${index + 1}</i>`).join("")}</span>
    <span class="topbar-actions"><button class="chip-button" data-action="help">How to play</button><button class="chip-button" data-action="pause">Menu</button></span></header>`;
}

function renderDraft(view) {
  const draft = view.draft;
  const key = `draft-${draft.pool.length}-${draft.picker}`;
  if (state.screen === key) return;
  state.screen = key;
  const mine = draft.picker === 0;
  const picker = view.players.find((player) => player.id === draft.picker);
  const last = draft.last && `${view.players.find((player) => player.id === draft.last.player).name} took ${state.cast[draft.last.card].name}.`;
  app.innerHTML = `${topbar(view)}<main class="page">
    <header class="page-head"><div><h2>${mine ? "Your pick" : picker ? `${esc(picker.name)} is picking…` : "Draft complete"}</h2>
      <p>${esc(last || "Take turns picking racers until everyone has " + draft.size + ". The order reverses each round.")}</p></div></header>
    <div class="draft"><div class="card-grid pool">${draft.pool.map((id) => cardHtml(id, mine ? { tag: "button", extra: "draft-pick" } : {})).join("")}</div>
    <aside class="teams">${view.players.map((player) => `<div class="team ${player.id === draft.picker ? "active" : ""}"><strong><i style="background:${PLAYER_COLORS[player.id]}"></i>${esc(player.name)}${player.human ? " (you)" : ""}</strong>
      <span>${draft.teams[player.id].map((id) => portrait(id, { label: esc(state.cast[id].name) })).join("")}${"<b></b>".repeat(draft.size - draft.teams[player.id].length)}</span></div>`).join("")}</aside></div></main>`;
  fitCards();
}

function renderSelect(view) {
  state.screen = `select-${view.race.number}`;
  state.played = 0;
  state.shown = [];
  state.log = [];
  state.roll = null;
  state.turn = null;
  state.board = null;
  state.wildcardWaiting = view.race.wildcardAfter != null;
  const me = view.players[0];
  app.innerHTML = `${topbar(view)}<main class="page">
    <header class="page-head"><div><h2>Race ${view.race.number}: ${esc(view.race.title)}</h2>
      <p>Pick one racer. Each racer runs only once. 1st place earns ${view.race.rewards[0]} points, 2nd earns ${view.race.rewards[1]}.</p></div>${scoreboard(view)}</header>
    <div class="card-grid hand">${view.hand.map((id) => me.used.includes(id)
      ? cardHtml(id, { extra: "spent", badge: "Already raced" })
      : cardHtml(id, { tag: "button", extra: "pick" })).join("")}</div></main>`;
  fitCards();
}

// Painted scenery behind each track, and the round scoring chips the game writes numbers onto.
const BACKDROPS = { Standard: "standard", WildWilds: "wild_wilds", TwistyTwirl: "twisty_twirl", WhirlyWorld: "whirly_world" };
function chip(kind, value, label = "") {
  return `<span class="chip chip-${kind}" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}><img src="assets/chips/${kind}.webp" alt="" /><b>${esc(value)}</b></span>`;
}

// A surprise card is turned over in the middle of the screen, then tucked into the infield so it can be re-read.
async function showWildcard(frame) {
  const art = frame.art ? `assets/wildcards/${frame.art}.webp` : "";
  const show = document.createElement("div");
  show.className = "wildcard-show";
  show.innerHTML = `<div class="wild-card"><div class="wild-face wild-back"></div>
    <div class="wild-face wild-front">${art ? `<img class="wild-art" src="${art}" alt="" />` : ""}<img class="wild-frame" src="assets/cards/wildcard-frame.webp" alt="" />
      <b class="wild-title">${esc(frame.title)}</b><span class="wild-rule">${esc(frame.rule)}</span></div></div>`;
  document.body.appendChild(show);
  for (const label of show.querySelectorAll(".wild-title, .wild-rule")) {
    for (let step = 0; step < 14 && (label.scrollWidth > label.clientWidth || label.scrollHeight > label.clientHeight); step++) {
      label.style.fontSize = `${parseFloat(getComputedStyle(label).fontSize) * 0.94}px`;
    }
  }
  sounds.power(4);
  await wait(4200);
  show.remove();
  say(`<div class="wildcard-card">${art ? `<img src="${art}" alt="" />` : ""}<div><small>Wildcard</small><b>${esc(frame.title)}</b><span>${esc(frame.rule)}</span></div></div>`);
}

function renderRace(view) {
  state.screen = `race-${view.race.number}`;
  app.innerHTML = `${topbar(view)}<main class="race" style="background-image:url('assets/boards/${BACKDROPS[view.race.track] ?? "standard"}.webp')">
    <section class="table">
      <div class="board-wrap">${boardSvg(view.race)}
        <div class="infield-ui">
          <div class="infield-head"><h2>Race ${view.race.number}: ${esc(view.race.title)}</h2>
            <span class="rewards">${chip("gold", view.race.rewards[0], `1st place: ${view.race.rewards[0]} points`)}${chip("silver", view.race.rewards[1], `2nd place: ${view.race.rewards[1]} points`)}</span></div>
          <div class="infield-body"><div class="die" id="die">${dieFace(null)}</div></div>
        </div>
      </div>
      <!-- Everything to read or answer sits under the track, where it has room and is never clipped. -->
      <div class="console"><div class="prompt" id="prompt" aria-live="polite"></div></div>
    </section>
    <aside class="side">
      <div class="lineup" id="lineup"></div>
      <div class="log" id="log" aria-label="Race log"></div>
    </aside></main>`;
  renderLineup(view);
  const svg = app.querySelector(".board");
  if (svg && (state.board || !state.wildcardWaiting)) drawTiles(svg, view.race, state.board, state.wildcardWaiting);
}

function renderLineup(view) {
  const lineup = document.getElementById("lineup");
  if (!lineup) return;
  view.lineup.forEach((seat) => {
    const player = view.players.find((entry) => entry.id === seat.player);
    const racer = state.cast[seat.card];
    const live = state.shown.find((entry) => entry.idx === seat.idx);
    const status = !live ? "" : live.out ? "Out" : live.place ? (live.place === 1 ? "1st" : "2nd") : live.tripped ? "Tripped" : `Space ${live.pos}${live.beast ? " · beast" : ""}${live.steed ? " · on the steed" : ""}`;
    // Keep the same summary (and its hover, focus and open state) between moves.
    let row = lineup.querySelector(`.seat[data-idx="${seat.idx}"]`);
    if (!row) {
      row = document.createElement("details");
      row.className = "seat";
      row.addEventListener("animationend", () => row.classList.remove("pulse"));
      row.dataset.idx = seat.idx;
      lineup.append(row);
    }
    row.classList.toggle("active", seat.idx === state.turn);
    if (row.dataset.racer !== seat.card) {
      row.dataset.racer = seat.card;
      row.innerHTML = `<summary><i style="background:${PLAYER_COLORS[seat.player]}"></i>${portrait(seat.card, { face: true })}
      <span><strong>${esc(racer.name)}</strong><small></small></span><em></em></summary>
      <p><b>${esc(racer.power)}.</b> ${esc(racer.summary)} ${esc(racer.details)}</p>`;
    }
    row.querySelector("em").textContent = status;
    row.querySelector("small").textContent = `${player.name}${player.human ? " (you)" : ""} · ${player.score} pts`;
  });
}

function renderFinal(view) {
  state.screen = "final";
  const ranked = view.players.slice().sort((a, b) => b.score - a.score);
  const youWon = ranked[0].human;
  const cell = (player, race) => {
    const row = race.results.find((result) => result.player === player.id);
    const parts = [];
    if (row.placing) parts.push(`${row.place === 1 ? "1st" : "2nd"} +${row.placing}`);
    if (row.bonus) parts.push(`bonus ${row.bonus > 0 ? "+" : "−"}${Math.abs(row.bonus)}`);
    return `<td>${portrait(row.card, { label: esc(state.cast[row.card].name) })}<span>${esc(state.cast[row.card].name)}</span><small>${parts.join(", ") || "no points"}</small></td>`;
  };
  app.innerHTML = `<main class="menu"><header class="menu-title"><h1>${youWon ? "You win!" : `${esc(ranked[0].name)} wins`}</h1><p>Final scores after ${view.race.of} races</p></header>
    <section class="menu-panel wide"><table class="breakdown"><thead><tr><th>Player</th>${view.history.map((race) => `<th>Race ${race.race}</th>`).join("")}<th>Total</th></tr></thead>
      <tbody>${ranked.map((player) => `<tr><th><i style="background:${PLAYER_COLORS[player.id]}"></i>${esc(player.name)}${player.human ? " (you)" : ""}</th>${view.history.map((race) => cell(player, race)).join("")}<td class="total">${player.score}</td></tr>`).join("")}</tbody></table>
    <p class="hint">Bonus points come from star spaces and racer powers.</p>
    <div class="menu-row"><button class="big-button" data-action="again">Play again</button><button class="chip-button" data-action="menu">Main menu</button></div></section></main>`;
}

// --- race playback -----------------------------------------------------------
function draw(view, racers, highlight) {
  const svg = app.querySelector(".board");
  if (svg) drawPieces(svg, racers, view.lineup, view.race.length, highlight, state.roll);
}

function addLog(text) {
  if (!text) return;
  state.log.unshift(text);
  state.log.length = Math.min(state.log.length, 80);
  const log = document.getElementById("log");
  if (log) log.innerHTML = state.log.map((line, index) => `<p class="${index === 0 ? "latest" : ""}">${esc(line)}</p>`).join("");
}

function say(html) {
  const prompt = document.getElementById("prompt");
  if (prompt) prompt.innerHTML = html;
}

async function playFrame(view, frame) {
  const before = state.shown;
  const svg = app.querySelector(".board");
  if (frame.kind === "wildcard") state.wildcardWaiting = false;
  if (frame.board || frame.kind === "wildcard") {
    if (frame.board) state.board = frame.board;
    if (svg) drawTiles(svg, view.race, state.board, state.wildcardWaiting);
  }
  // Each throw of dice with its rollers. Nothing draws these yet: the roll frame still shows the main die.
  if (frame.kind === "dice") return;
  if (frame.kind === "wildcard") {
    // A surprise card stops the race for a moment so there is time to read it.
    state.shown = frame.racers;
    draw(view, frame.racers, state.turn);
    addLog(frame.text);
    await showWildcard(frame);
    return;
  }
  if (frame.kind === "turn") { state.turn = frame.racer; state.roll = null; state.chain = 0; state.lastPower = null; }
  if (frame.kind === "power") {
    // The same power firing again straight away is folded into the caption already showing.
    const key = `${frame.racer}:${frame.source}`;
    if (state.lastPower?.key === key) {
      state.lastPower.count += 1;
      state.shown = frame.racers;
      draw(view, frame.racers, state.turn);
      say(`<p class="status power">${esc(frame.text.replace(/\.$/, ""))} ×${state.lastPower.count}.</p>`);
      const latest = document.querySelector("#log p.latest");
      if (latest) { state.log[0] = `${frame.text.replace(/\.$/, "")} ×${state.lastPower.count}.`; latest.textContent = state.log[0]; }
      await wait(160);
      return;
    }
    state.lastPower = { key, count: 1 };
  } else if (!["move", "state", "warp"].includes(frame.kind)) state.lastPower = null;
  if (frame.kind === "roll") {
    say(`<p class="status">${esc(frame.text)}</p>`);
    sounds.roll();
    await showRoll(document.getElementById("die"), frame.die, pace());
    // The number rides above the racer and counts down as it moves.
    const bonus = frame.die == null ? 0 : frame.move - frame.die;
    state.roll = { racer: frame.racer, left: frame.move, text: bonus ? `${frame.die}${bonus > 0 ? "+" : "−"}${Math.abs(bonus)}` : String(frame.move) };
  }
  if (frame.kind === "move" && before.length) {
    const mover = frame.racers.find((racer) => racer.idx === frame.racer);
    const was = before.find((racer) => racer.idx === frame.racer);
    if (mover && was && mover.pos != null && was.pos != null && mover.pos !== was.pos) {
      // Show where the piece will land, then hop it there space by space.
      if (svg) markSpace(svg, mover.pos);
      await wait(220);
      const step = mover.pos > was.pos ? 1 : -1;
      const counting = state.roll?.racer === frame.racer;
      for (let pos = was.pos + step; ; pos += step) {
        if (counting) { state.roll.left = Math.max(0, state.roll.left - 1); state.roll.text = String(state.roll.left); }
        if (pos === mover.pos) break;
        draw(view, before.map((racer) => (racer.idx === frame.racer ? { ...racer, pos } : racer)), frame.racer);
        sounds.step();
        await wait(150);
      }
      sounds.land();
      if (counting) state.roll = null;
      if (svg) markSpace(svg, null);
    }
  }
  state.shown = frame.racers;
  draw(view, frame.racers, state.turn);
  if (frame.kind === "move" || frame.kind === "state") { renderLineup(view); await wait(260); return; }
  addLog(frame.text);
  if (frame.kind === "race_over") { state.roll = null; return; }
  if (frame.kind !== "roll") say(`<p class="status ${frame.kind}">${esc(frame.text)}</p>`);
  renderLineup(view);
  if (frame.kind === "power") {
    // Powers resolve one at a time; the card of the racer using one pulses, and the note climbs as they chain.
    sounds.power(state.chain++);
    document.querySelector(`.seat[data-idx="${frame.racer}"]`)?.classList.add("pulse");
  } else if (frame.kind === "trip") sounds.trip();
  else if (frame.kind === "finish") { sounds.finish(); document.querySelector(".board-wrap")?.classList.add("shake"); setTimeout(() => document.querySelector(".board-wrap")?.classList.remove("shake"), 500); }
  await wait(frame.kind === "power" || frame.kind === "finish" ? 850 : frame.kind === "turn" ? 200 : 500);
}

function showPending(view) {
  const pending = view.pending;
  if (!pending) return;
  if (pending.type === "roll") {
    say(`<p class="status">Your turn${pending.tripped ? ". You tripped, so you get back up instead of moving" : ""}.</p><button class="big-button" data-action="roll">${pending.tripped ? "Get up" : "Roll"}</button>`);
  } else if (pending.type === "decision") {
    // A poll can return the same unanswered choice. Preserve its focus and animation.
    if (app.querySelector("#prompt .choices")) return;
    const seat = view.lineup.find((entry) => entry.idx === pending.racer);
    // A borrowed power is explained with the card it came from, not the card of the racer using it.
    const racer = state.cast[pending.card] ?? state.cast[seat.card];
    say(`<p class="status"><b>${esc(racer.name)}: ${esc(racer.power)}</b><br />${esc(racer.summary)}${pending.note ? `<br /><b class="note">${esc(pending.note)}</b>` : ""}</p>
      <div class="choices">${pending.options.map((option) => `<button class="choice" data-decision="${esc(option.id)}">${option.card ? portrait(option.card) : ""}${esc(option.label)}</button>`).join("")}</div>`);
  } else if (pending.type === "continue") {
    showPodium(view);
  }
}

async function showPodium(view) {
  const race = view.history.at(-1);
  if (!race || document.querySelector(".podium")) return;
  const ordered = race.results.slice().sort((a, b) => (a.place ?? 9) - (b.place ?? 9) || b.points - a.points);
  const overlay = document.createElement("div");
  overlay.className = "podium";
  overlay.innerHTML = `<div class="podium-card"><h2>Race ${race.race} results</h2>
    <div class="podium-steps">${ordered.map((result) => {
      const player = view.players.find((entry) => entry.id === result.player);
      return `<div tabindex="0" class="podium-step place-${result.place ?? 0}" data-player="${result.player}">${portrait(result.card)}
        <strong>${esc(state.cast[result.card].name)}</strong><small>${esc(player.name)}${player.human ? " (you)" : ""}</small>
        <span class="podium-points"></span><div class="plinth" style="background:${PLAYER_COLORS[result.player]}">${result.place === 1 ? "1st" : result.place === 2 ? "2nd" : ""}</div></div>`;
    }).join("")}</div>
    <button class="big-button" data-action="continue" hidden>${view.race.number < view.race.of ? "Next race" : "Final scores"}</button></div>`;
  document.querySelector(".board-wrap").appendChild(overlay);
  say("");
  await wait(700);
  // Hand out the points one at a time so it is clear where each came from.
  for (const result of ordered) {
    const slot = overlay.querySelector(`[data-player="${result.player}"] .podium-points`);
    const awards = [];
    if (result.placing) awards.push(`${chip(result.place === 1 ? "gold" : "silver", result.placing)}${result.place === 1 ? "1st place" : "2nd place"} +${result.placing}`);
    if (result.bonus) awards.push(`${chip("bonus", Math.abs(result.bonus))}Bonus ${result.bonus > 0 ? "+" : "−"}${Math.abs(result.bonus)}`);
    for (const award of awards) {
      slot.insertAdjacentHTML("beforeend", `<em>${award}</em>`);
      sounds.point();
      await wait(650);
    }
    if (!awards.length) slot.innerHTML = "<em class=\"none\">No points</em>";
  }
  overlay.querySelector("button").hidden = false;
}

async function sync() {
  clearTimeout(state.timer);
  if (!state.view || state.playing) return;
  let view;
  try {
    view = await api(`/api/match/${state.view.id}?since=${state.played}`);
  } catch (error) {
    state.error = error.message;
    state.view = null;
    return renderMenu();
  }
  state.view = view;
  if (view.status === "error") { state.error = `The game hit a problem: ${view.error}`; state.view = null; return renderMenu(); }
  if (view.status === "finished") return renderFinal(view);
  if (view.status === "draft") {
    renderDraft(view);
  } else if (view.status === "select") {
    if (state.screen !== `select-${view.race.number}`) renderSelect(view);
  } else if (view.status === "racing" || view.status === "race_over") {
    if (state.screen !== `race-${view.race.number}`) renderRace(view);
    state.playing = true;
    for (const frame of view.frames) {
      if (state.view !== view) break;
      await playFrame(view, frame);
      state.played = frame.seq + 1;
    }
    state.playing = false;
    if (state.view !== view) return;
    if (view.pending && state.played >= view.frameCount) showPending(view);
  }
  state.timer = setTimeout(sync, view.status === "draft" ? 300 : view.pending ? 900 : 200);
}

async function act(type, value) {
  if (!state.view) return;
  try {
    await api(`/api/match/${state.view.id}/act`, { body: { type, value } });
    if (type !== "select" && type !== "draft") say(`<p class="status">…</p>`);
  } catch (error) {
    addLog(error.message);
  }
  sync();
}

async function startMatch() {
  const input = document.getElementById("name");
  if (input) state.name = input.value.trim();
  store.set("rollandtroll-name", state.name);
  store.set("rollandtroll-opponents", String(state.opponents));
  state.error = "";
  try {
    state.view = await api("/api/match", { body: { name: state.name || "Player", opponents: state.opponents, draft: state.draft, racers: state.racers, tracks: state.tracks } });
    state.played = 0; state.shown = []; state.log = []; state.screen = "";
    sync();
  } catch (error) {
    state.error = error.message;
    renderMenu();
  }
}

function quit() {
  closeLayer(true);
  clearTimeout(state.timer);
  if (state.view) api(`/api/match/${state.view.id}`, { method: "DELETE" }).catch(() => {});
  state.view = null;
  state.playing = false;
  renderMenu();
}

document.addEventListener("click", (event) => {
  const target = event.target.closest("button");
  // Background clicks: anywhere off the buttons on the title screen, and the bare rainbow on the main menu.
  if (!target && (state.screen === "title" || (state.screen === "menu" && event.target.matches("main.menu")))) return climbRainbow();
  if (!target) return;
  if (target.dataset.opponents) {
    const input = document.getElementById("name");
    if (input) state.name = input.value;
    state.opponents = Number(target.dataset.opponents);
    return renderMenu();
  }
  if (target.dataset.racers || target.dataset.tracks) {
    const input = document.getElementById("name");
    if (input) state.name = input.value;
    const key = target.dataset.racers ? "racers" : "tracks";
    state[key] = pickSet(target.dataset[key]);
    store.set(`rollandtroll-${key}`, state[key]);
    sounds.click();
    renderMenu();
    return app.querySelector(`[data-${key}="${state[key]}"]`)?.focus();
  }
  if (target.dataset.draft) {
    const input = document.getElementById("name");
    if (input) state.name = input.value;
    state.draft = target.dataset.draft === "on";
    store.set("rollandtroll-draft", state.draft ? "on" : "off");
    return renderMenu();
  }
  if (target.dataset.action === "title") return shuffleTitle(); // silent: sound waits for Start
  if (target.dataset.action === "enter") unlockAudio();
  if (target.classList.contains("draft-pick") || target.classList.contains("pick")) sounds.card(); else sounds.click();
  if (target.classList.contains("draft-pick")) return act("draft", target.dataset.card);
  if (target.dataset.decision) return act("decision", target.dataset.decision);
  if (target.classList.contains("pick")) return act("select", target.dataset.card);
  const action = target.dataset.action;
  if (action === "pause" || action === "help" || action === "credits") return openLayer(action);
  if (action === "layer-back") return closeLayer();
  if (action === "enter") renderMenu();
  else if (action === "start" || action === "again") startMatch();
  else if (action === "roll" || action === "continue") act(action, null);
  else if (action === "gallery") renderGallery();
  else if (action === "menu") quit();
  else if (action === "quit") quit();
  else if (action === "sound") {
    state.sound = !state.sound;
    setSound(state.sound);
    store.set("rollandtroll-sound", state.sound ? "on" : "off");
    for (const button of document.querySelectorAll('[data-action="sound"]')) {
      button.setAttribute("aria-pressed", String(state.sound));
      button.textContent = `Sound: ${state.sound ? "on" : "off"}`;
    }
  } else if (action === "music") {
    state.music = !state.music;
    setMusic(state.music);
    store.set("rollandtroll-music", state.music ? "on" : "off");
    for (const button of document.querySelectorAll('[data-action="music"]')) {
      button.setAttribute("aria-pressed", String(state.music));
      button.textContent = `Music: ${state.music ? "on" : "off"}`;
    }
  } else if (action === "speed") {
    state.fast = !state.fast;
    store.set("rollandtroll-speed", state.fast ? "fast" : "normal");
    for (const button of document.querySelectorAll('[data-action="speed"]')) {
      button.setAttribute("aria-pressed", String(state.fast));
      button.textContent = `Speed: ${state.fast ? "fast" : "normal"}`;
    }
  }
});

try {
  state.cast = await api("/api/cast");
  state.wildcards = await api("/api/wildcards").catch(() => []);
  renderTitle();
} catch (error) {
  app.innerHTML = `<main class="menu loading"><h1>${esc(GAME_NAME)}</h1><p>The game could not start: ${esc(error.message)}</p></main>`;
}
