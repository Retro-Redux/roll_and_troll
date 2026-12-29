import { GAME_NAME, TAGLINE } from "./config.js";
import { boardSvg, drawPieces, markSpace, PLAYER_COLORS } from "./board.js";
import { setSound, sounds } from "./audio.js";
import { dieFace, showRoll } from "./dice.js";

const app = document.getElementById("app");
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
  roll: null,
  turn: null,
  chain: 0,
  error: "",
};

setSound(state.sound);
const pace = () => (state.fast ? 0.4 : 1);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms * pace()));
const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

async function api(path, options) {
  const response = await fetch(path, options && { method: options.method ?? "POST", headers: { "Content-Type": "application/json" }, body: options.body ? JSON.stringify(options.body) : undefined });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail ?? "Something went wrong.");
  }
  return response.json();
}

function cardHtml(id, { tag = "div", extra = "", badge = "" } = {}) {
  const racer = state.cast[id];
  return `<${tag} class="card ${extra}" data-card="${id}">
    <span class="card-art"><img src="assets/racers/${id}.svg" alt="" /></span>
    <span class="card-name">${esc(racer.name)}</span>
    <span class="card-power">${esc(racer.power)}</span>
    <span class="card-text">${esc(racer.summary)}</span>
    ${badge ? `<span class="card-badge">${esc(badge)}</span>` : ""}
  </${tag}>`;
}

function speedButton() {
  return `<button class="chip-button" data-action="sound" aria-pressed="${state.sound}">Sound: ${state.sound ? "on" : "off"}</button><button class="chip-button" data-action="speed" aria-pressed="${state.fast}">Speed: ${state.fast ? "fast" : "normal"}</button>`;
}

// --- screens -----------------------------------------------------------------
function renderMenu() {
  state.screen = "menu";
  app.innerHTML = `<main class="menu">
    <header class="menu-title"><h1>${esc(GAME_NAME)}</h1><p>${esc(TAGLINE)}</p></header>
    <section class="menu-panel">
      <label class="field"><span>Your name</span><input id="name" maxlength="24" placeholder="Player" value="${esc(state.name)}" /></label>
      <div class="field"><span>Computer opponents</span>
        <div class="stepper" role="group" aria-label="Computer opponents">${[1, 2, 3, 4, 5].map((count) => `<button data-opponents="${count}" aria-pressed="${count === state.opponents}">${count}</button>`).join("")}</div>
      </div>
      <button class="big-button" data-action="start">Play</button>
      <div class="menu-row">${speedButton()}<button class="chip-button" data-action="gallery">Meet the racers</button></div>
      ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ""}
    </section>
  </main>`;
}

function renderGallery() {
  state.screen = "gallery";
  app.innerHTML = `<main class="page"><header class="page-head"><h2>The racers</h2><button class="chip-button" data-action="menu">Back</button></header>
    <div class="card-grid">${Object.keys(state.cast).map((id) => cardHtml(id)).join("")}</div></main>`;
}

function scoreboard(view) {
  return `<ol class="scores">${view.players.map((player) => `<li><i style="background:${PLAYER_COLORS[player.id]}"></i><strong>${esc(player.name)}${player.human ? " (you)" : ""}</strong><b>${player.score}</b></li>`).join("")}</ol>`;
}

function topbar(view) {
  return `<header class="topbar"><strong class="wordmark">${esc(GAME_NAME)}</strong>
    <span class="race-pips">${Array.from({ length: view.race.of }, (_, index) => `<i class="${index + 1 === view.race.number ? "now" : index + 1 < view.race.number ? "done" : ""}">${index + 1}</i>`).join("")}</span>
    <span class="topbar-actions">${speedButton()}<button class="chip-button" data-action="quit">Quit</button></span></header>`;
}

function renderSelect(view) {
  state.screen = `select-${view.race.number}`;
  state.played = 0;
  state.shown = [];
  state.log = [];
  state.roll = null;
  state.turn = null;
  const me = view.players[0];
  app.innerHTML = `${topbar(view)}<main class="page">
    <header class="page-head"><div><h2>Race ${view.race.number}: ${esc(view.race.title)}</h2>
      <p>Pick one racer. Each racer runs only once. 1st place earns ${view.race.rewards[0]} points, 2nd earns ${view.race.rewards[1]}.</p></div>${scoreboard(view)}</header>
    <div class="card-grid hand">${view.hand.map((id) => me.used.includes(id)
      ? cardHtml(id, { extra: "spent", badge: "Already raced" })
      : cardHtml(id, { tag: "button", extra: "pick" })).join("")}</div></main>`;
}

function renderRace(view) {
  state.screen = `race-${view.race.number}`;
  app.innerHTML = `${topbar(view)}<main class="race">
    <section class="table">
      <div class="board-wrap">${boardSvg(view.race)}
        <div class="infield-ui">
          <div class="infield-head"><h2>Race ${view.race.number}: ${esc(view.race.title)}</h2>
            <span class="rewards"><img src="assets/chips/gold-trophy-${view.race.rewards[0]}.svg" alt="1st place: ${view.race.rewards[0]} points" /><img src="assets/chips/silver-rosette-${view.race.rewards[1]}.svg" alt="2nd place: ${view.race.rewards[1]} points" /></span></div>
          <div class="infield-body"><div class="die" id="die">${dieFace(null)}</div><div class="prompt" id="prompt" aria-live="polite"></div></div>
        </div>
      </div>
    </section>
    <aside class="side">
      <div class="lineup" id="lineup"></div>
      <div class="log" id="log" aria-label="Race log"></div>
    </aside></main>`;
  renderLineup(view);
}

function renderLineup(view) {
  const lineup = document.getElementById("lineup");
  if (!lineup) return;
  lineup.innerHTML = view.lineup.map((seat) => {
    const player = view.players.find((entry) => entry.id === seat.player);
    const racer = state.cast[seat.card];
    const live = state.shown.find((entry) => entry.idx === seat.idx);
    const status = !live ? "" : live.out ? "Out" : live.place ? (live.place === 1 ? "1st" : "2nd") : live.tripped ? "Tripped" : `Space ${live.pos}`;
    return `<details class="seat ${seat.idx === state.turn ? "active" : ""}" data-idx="${seat.idx}" ${lineup.querySelector(`.seat[data-idx="${seat.idx}"]`)?.open ? "open" : ""}><summary><i style="background:${PLAYER_COLORS[seat.player]}"></i><img src="assets/racers/${seat.card}.svg" alt="" />
      <span><strong>${esc(racer.name)}</strong><small>${esc(player.name)}${player.human ? " (you)" : ""} · ${player.score} pts</small></span><em>${status}</em></summary>
      <p><b>${esc(racer.power)}.</b> ${esc(racer.summary)} ${esc(racer.details)}</p></details>`;
  }).join("");
}

function renderFinal(view) {
  state.screen = "final";
  const ranked = view.players.slice().sort((a, b) => b.score - a.score);
  const youWon = ranked[0].human;
  app.innerHTML = `<main class="menu"><header class="menu-title"><h1>${youWon ? "You win!" : `${esc(ranked[0].name)} wins`}</h1><p>Final scores after ${view.race.of} races</p></header>
    <section class="menu-panel"><ol class="scores final">${ranked.map((player) => `<li><i style="background:${PLAYER_COLORS[player.id]}"></i><strong>${esc(player.name)}${player.human ? " (you)" : ""}</strong><b>${player.score}</b></li>`).join("")}</ol>
    <button class="big-button" data-action="again">Play again</button><button class="chip-button" data-action="menu">Main menu</button></section></main>`;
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
  if (frame.kind === "turn") { state.turn = frame.racer; state.roll = null; state.chain = 0; }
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
    const seat = view.lineup.find((entry) => entry.idx === pending.racer);
    const racer = state.cast[seat.card];
    say(`<p class="status"><b>${esc(racer.name)}: ${esc(racer.power)}</b><br />${esc(racer.summary)}</p>
      <div class="choices">${pending.options.map((option) => `<button class="choice" data-decision="${esc(option.id)}">${option.card ? `<img src="assets/racers/${option.card}.svg" alt="" />` : ""}${esc(option.label)}</button>`).join("")}</div>`);
  } else if (pending.type === "continue") {
    const frame = view.frames.at(-1);
    const results = (frame?.results ?? []).slice().sort((a, b) => b.points - a.points);
    say(`<p class="status"><b>Race ${view.race.number} results</b></p><ol class="results">${results.map((result) => {
      const player = view.players.find((entry) => entry.id === result.player);
      return `<li>${esc(state.cast[result.card].name)} <small>(${esc(player.name)})</small><b>+${result.points}</b></li>`;
    }).join("")}</ol><button class="big-button" data-action="continue">${view.race.number < view.race.of ? "Next race" : "Final scores"}</button>`);
  }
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
  if (view.status === "select") {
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
  state.timer = setTimeout(sync, view.pending ? 900 : 200);
}

async function act(type, value) {
  if (!state.view) return;
  try {
    await api(`/api/match/${state.view.id}/act`, { body: { type, value } });
    if (type !== "select") say(`<p class="status">…</p>`);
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
    state.view = await api("/api/match", { body: { name: state.name || "Player", opponents: state.opponents } });
    state.played = 0; state.shown = []; state.log = []; state.screen = "";
    sync();
  } catch (error) {
    state.error = error.message;
    renderMenu();
  }
}

function quit() {
  clearTimeout(state.timer);
  if (state.view) api(`/api/match/${state.view.id}`, { method: "DELETE" }).catch(() => {});
  state.view = null;
  state.playing = false;
  renderMenu();
}

app.addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (!target) return;
  if (target.dataset.opponents) {
    const input = document.getElementById("name");
    if (input) state.name = input.value;
    state.opponents = Number(target.dataset.opponents);
    return renderMenu();
  }
  if (target.dataset.decision) return act("decision", target.dataset.decision);
  if (target.classList.contains("pick")) return act("select", target.dataset.card);
  const action = target.dataset.action;
  if (action === "start" || action === "again") startMatch();
  else if (action === "roll" || action === "continue") act(action, null);
  else if (action === "gallery") renderGallery();
  else if (action === "menu") quit();
  else if (action === "quit") quit();
  else if (action === "sound") {
    state.sound = !state.sound;
    setSound(state.sound);
    store.set("rollandtroll-sound", state.sound ? "on" : "off");
    for (const button of app.querySelectorAll('[data-action="sound"]')) {
      button.setAttribute("aria-pressed", String(state.sound));
      button.textContent = `Sound: ${state.sound ? "on" : "off"}`;
    }
  } else if (action === "speed") {
    state.fast = !state.fast;
    store.set("rollandtroll-speed", state.fast ? "fast" : "normal");
    for (const button of app.querySelectorAll('[data-action="speed"]')) {
      button.setAttribute("aria-pressed", String(state.fast));
      button.textContent = `Speed: ${state.fast ? "fast" : "normal"}`;
    }
  }
});

state.cast = await api("/api/cast");
renderMenu();
