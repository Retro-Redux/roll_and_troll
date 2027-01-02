import { enablePortraits, portrait } from "./portraits.js";
import { GAME_NAME, MIX_NAME, SECOND_SET_NAME, TAGLINE } from "./config.js";
import { BEAST, boardSvg, chomp, clearMishaps, drawPieces, drawTiles, flipFace, getUp, grind, hopSteed, knockOut, markSpace, PLAYER_COLORS, pointAt, setBoardShape, setMine, shout, squash, stepMs, tumble } from "./board.js";
import { hush, musicScene, play, setMusic, setMusicVolume, setSound, setSoundVolume, unlockAudio } from "./audio.js";
import { dieHtml, diceFaces, repaintDice, setDie, setDiceFaces, throwDice } from "./dice.js";
import { api } from "./backend.js";
import { sillyName } from "./names.js";
import { picturesOf, picturesReady } from "./pictures.js";
import { banner, clearOver, clearStage, duel, duelWinner, mountStage, onStage, showBeast, showGrid, showNow, showRacer, stageHtml, stagePaused, stageRoll, stageTap } from "./stage.js";
import { act as showMoment, actWords, centerAnimated, clearAct, duet, setCenter } from "./center.js";
import { amount, cueEnd, POINT_POWERS, spaces } from "./cues.js";
import { animate, setClock, timeline } from "./motion.js";
import { createPlay } from "./race-play.js";
import { createNews, gathered, lastingOf, recastLine, rulesInPlay, tradeLines } from "./lasting.js";
import { creditsHtml, reportLink } from "./help.js";
import { chatSync, initChat } from "./chat.js";
import { DRAFT_PICKS, HAND_SIZE, manualHtml, wireManual } from "./manual.js";
import { countMatch, racerRecordHtml, trophiesButton, trophiesHtml, wireTrophies } from "./trophies.js";
import { freshen, rest, startOffline } from "./offline.js";
import { passOn, roomBetweenRaces, setIdle, addMinute, answerClaim, autoPlay, cleanCode, CODE_LENGTH, forgetRoom, forgetSeat, friendNames, hostRoom, inStep, joinRoom, pickFace, renameMe, leaveRoom, MAX_PLAYERS, playFor, rejoinNow, removePlayer, reportShown, resumeRoom, room, roomChanged, roomMatchOver, roomPlaying, roomToLobby, savedRoom, savedSeat, shareSettings, voteRematch } from "./room.js";

const app = document.getElementById("app");
enablePortraits(document.body);
document.title = GAME_NAME;

const store = {
  get: (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* private browsing */ } },
};
// How many rounds a race may run before it is called. The server accepts 10 to 100.
// A race takes about 7 rounds, and about 1 in 50 runs past 15. Only the two shortest choices say what happens at the limit.
const ROUND_CHOICES = [12, 15, 18, 25, 40];
const ROUND_DEFAULT = 15;
const ROUND_NOTES = {
  12: "Cutting it close! Most races take about 7 rounds, but some need more. After 12 we call it, and the furthest along take the open places.",
  15: "Most races take about 7 rounds, so 15 is plenty. Still going? We call it, and the racers furthest along take the open places.",
  18: "For racers who stop to smell the flowers. And water them. And give each one a name.",
  25: "That's three normal races in a trench coat. Did everyone stop for lunch? Are they still chewing?",
  40: "Forty?! Cancel your plans. Water your plants. Call your mother. Somebody will win this, possibly one of your grandchildren.",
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
  suggested: "",
  opponents: Number(store.get("rollandtroll-opponents", "3")),
  rounds: ROUND_CHOICES.includes(Number(store.get("rollandtroll-rounds", ""))) ? Number(store.get("rollandtroll-rounds", "")) : ROUND_DEFAULT,
  fast: store.get("rollandtroll-speed", "normal") === "fast",
  sound: store.get("rollandtroll-sound", "off") === "on",
  music: store.get("rollandtroll-music", "off") === "on",
  draft: store.get("rollandtroll-draft", "on") === "on",
  racers: store.get("rollandtroll-racers", "base"),
  tracks: store.get("rollandtroll-tracks", "base"),
  shuffled: store.get("rollandtroll-boards", "original") === "shuffled",
  leftOut: [],       // the racers this player keeps out of the games they host (see the section on leaving racers out)
  leaving: false,    // the host is choosing them
  wildcards: [],
  board: null,
  beastAt: null,
  chomped: new Set(),
  wildcardWaiting: false,
  lastPower: null,
  roll: null,
  turn: null,
  tray: null,
  thrown: null,
  acting: false,
  inspected: null,
  error: "",
  // A code from an invite link (…?join=CODE): the join screen opens with it filled in.
  joinCode: cleanCode(new URLSearchParams(location.search).get("join")),
  busy: "",
};
// With friends, "you" is whichever seat this device plays. Alone it is always the first.
const isMe = (player) => player.id === (state.view?.you ?? 0);

setDiceFaces(store.get("rollandtroll-dice", "pips"));
setSound(state.sound);
setMusic(state.music);
// Volume sliders, 0 to 100, remembered between visits.
const volume = { music: Number(store.get("rollandtroll-music-volume", "100")), sound: Number(store.get("rollandtroll-sound-volume", "100")) };
for (const kind of ["music", "sound"]) if (!(volume[kind] >= 0 && volume[kind] <= 100)) volume[kind] = 100;
setMusicVolume(volume.music / 100);
setSoundVolume(volume.sound / 100);
const pace = () => (state.skipping ? 0.05 : state.fast ? 0.4 : 1);
stagePaused(() => state.paused || layerStack.length > 0 || Boolean(document.getElementById("notice-layer")));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Animations hold still while the pause menu or a page opened from it is showing.
async function wait(ms) {
  await sleep(ms * pace());
  while (state.paused) await sleep(120);
}
setClock(pace, () => state.paused);
setCenter(store.get("rollandtroll-center", "animated") !== "classic");
/** A sound that belongs to a match: silent once that match has been left, whatever was still on its way. */
const cue = (view, id) => { if (state.view?.id === view.id) play(id); };
/** Where the music is, on every screen that is part of a match. */
const matchMusic = (place, view) => musicScene({ place, match: view.id, race: view.race.number, races: view.race.of });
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
    layer.innerHTML = `<div class="sheet small" role="dialog" aria-modal="true" aria-label="Game menu">${room.role ? `<p class="sheet-code">Game code <b>${esc(room.code)}</b></p>` : ""}<h2>${room.role ? "Menu" : "Paused"}</h2>${room.role ? `<p class="field-note">The game goes on for everyone else while this is open.</p>` : ""}
      <div class="sheet-buttons">${speedButton()}${centerButton()}<button class="chip-button" data-action="faces" aria-label="Dice faces: ${diceFaces()}">Dice faces: ${diceFaces()}</button>${textButton()}</div>${volumeSliders()}
      <button class="big-button" data-action="layer-back">Resume</button>
      <div class="sheet-buttons"><button class="chip-button" data-action="help">How to play</button><button class="chip-button" data-action="credits">Credits</button>${room.role === "host" && room.players.length > 1 ? `<button class="chip-button" data-action="players">Players</button><button class="chip-button" data-action="idle-limit">Time to answer: ${idleWords(idleChoice())}</button>` : ""}${room.role === "host" && (room.moved || room.canPass) && inMatch ? `<button class="chip-button" data-action="host-leave-ask">Leave game</button>` : ""}${room.role === "host" && room.moved && inMatch ? "" : `<button class="chip-button" data-action="${room.role === "guest" ? "leave-ask" : room.role === "host" ? "end-ask" : "quit"}">${room.role === "host" ? "End game" : room.role ? "Leave game" : "Quit to main menu"}</button>`}</div>
      <p class="field-note report-line">${reportLink("Something broke? Tell us")}</p></div>`;
  } else if (kind === "players") {
    // The host can take someone out of the game. They cannot come back with this code. A guest host cannot (N, 2026-12-31).
    layer.innerHTML = `<div class="sheet small" role="dialog" aria-modal="true" aria-label="Players"><h2>Players</h2>
      <ul class="player-list">${room.players.map((player, seat) => `<li><i style="background:${PLAYER_COLORS[seat]}"></i><strong>${esc(player.name)}</strong>${player.host ? "<small>host, you</small>" : player.gone ? "<small>no longer playing</small>" : `<small>${player.online ? (player.auto ? "auto-play" : "") : "not connected"}</small>${player.first ? "<small>started this game</small>" : room.moved ? "" : `<button class="chip-button" data-action="remove-ask" data-seat="${seat}">Remove</button>`}`}</li>`).join("")}</ul>
      ${room.moved ? `<p class="field-note">Only ${esc(room.players.find((player) => player.first)?.name ?? "the player who started this game")} can remove players.</p>` : ""}
      ${back}</div>`;
  } else if (kind.startsWith("remove:")) {
    const name = room.players[Number(kind.slice(7))]?.name ?? "this player";
    layer.innerHTML = `<div class="sheet small" role="alertdialog" aria-modal="true" aria-label="Remove ${esc(name)}"><h2>Remove ${esc(name)}?</h2>
      <p>${esc(name)} is taken out of this game and cannot come back with this code. Everyone is told. ${room.phase === "playing" ? "You then choose whether the game plays their racers or ends." : ""}</p>
      <div class="sheet-buttons"><button class="chip-button" data-action="layer-back">Keep ${esc(name)}</button><button class="big-button" data-action="remove-yes" data-seat="${Number(kind.slice(7))}">Remove</button></div></div>`;
  } else if (kind === "end") {
    layer.innerHTML = `<div class="sheet small" role="alertdialog" aria-modal="true" aria-label="End game"><h2>End the game for everyone?</h2>
      <p>The scores so far will be shown, and everyone goes back to the lobby.</p>
      <div class="sheet-buttons"><button class="chip-button" data-action="layer-back">Keep playing</button><button class="big-button" data-action="end-yes">End game</button></div></div>`;
  } else if (kind === "host-leave") {
    // A host who leaves does not end the game: it moves to another player's device.
    layer.innerHTML = `<div class="sheet small" role="alertdialog" aria-modal="true" aria-label="Leave game"><h2>Leave game?</h2>
      <p>${room.canPass ? "The game moves to another player's device and goes on without you. The game plays your racers, and everyone is told." : "Nobody else's device is ready to run the game right now, so everyone waits for you to come back. The game is saved on this device."}</p>
      <div class="sheet-buttons"><button class="chip-button" data-action="layer-back">Stay</button><button class="big-button" data-action="host-leave-yes"${state.busy === "passing" ? " disabled" : ""}>${state.busy === "passing" ? "Leaving…" : "Leave game"}</button></div></div>`;
  } else if (kind === "faces") {
    // A racer's picture as your face in the lobby. Two people cannot wear the same one.
    const mine = room.players[room.you]?.face ?? null;
    const taken = new Set(room.players.filter((player, seat) => seat !== room.you && !player.gone && player.face).map((player) => player.face));
    layer.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Pick a face"><div class="sheet-top face-top"><h2>Pick a face</h2>${back}</div>
      <div class="sheet-body"><p class="field-note face-note">It is only your face in the lobby, not the racer you will play.</p>
      <div class="face-grid">${Object.entries(state.cast).map(([card, racer]) => `<button data-action="face" data-card="${esc(card)}" aria-pressed="${card === mine}" aria-label="${esc(racer.name)}${taken.has(card) ? ", taken" : ""}" title="${esc(racer.name)}"${taken.has(card) ? " disabled" : ""}>${portrait(card, { face: true })}</button>`).join("")}</div></div></div>`;
  } else if (kind === "close") {
    // Closing the room sends everyone else away: the host is asked first.
    const others = list(othersInRoom());
    layer.innerHTML = `<div class="sheet small" role="alertdialog" aria-modal="true" aria-label="Close the room"><h2>Close the room?</h2>
      <p>${esc(others)} will be sent back to the menu.</p>
      <div class="sheet-buttons"><button class="chip-button" data-action="layer-back">Keep it open</button><button class="big-button" data-action="quit">Close the room</button></div></div>`;
  } else if (kind === "fresh") {
    // Play starts a new match, and only one can be saved: ask before the saved one goes (N, 2027-01-01).
    layer.innerHTML = `<div class="sheet small" role="alertdialog" aria-modal="true" aria-label="Start fresh"><h2>Start fresh?</h2>
      <p>You have a saved match. ${esc(soloProgress(savedSolo()))}. A new match replaces it.</p>
      <button class="big-button" data-action="resume-solo">Resume match</button>
      <div class="sheet-buttons"><button class="chip-button" data-action="start-fresh">Start fresh</button><button class="chip-button" data-action="layer-back">Back</button></div></div>`;
  } else if (kind === "leave") {
    layer.innerHTML = `<div class="sheet small" role="alertdialog" aria-modal="true" aria-label="Leave game"><h2>Leave game?</h2>
      <p>Everyone is told that you left. ${esc(room.players.find((player) => player.host)?.name ?? "The host")} then chooses whether the game plays your racers or ends.</p>
      <div class="sheet-buttons"><button class="chip-button" data-action="layer-back">Stay</button><button class="big-button" data-action="quit">Leave game</button></div></div>`;
  } else if (kind.startsWith("card:") || kind.startsWith("space:")) {
    layer.innerHTML = inspectHtml(kind, back);
    fitCards();
  } else if (kind === "help") {
    layer.innerHTML = manualHtml(state.cast, state.wildcards, layerStack.length > 1 ? "Back" : "Close");
    wireManual(layer, state.cast);
  } else if (kind === "trophies") {
    layer.innerHTML = trophiesHtml(state.cast, back);
    wireTrophies(layer, (id) => { play("tap"); openLayer(`record:${id}`); });
  } else if (kind.startsWith("look:")) {
    const card = kind.slice(5), racer = state.cast[card];
    layer.innerHTML = `<div class="sheet inspect" role="dialog" aria-modal="true" aria-label="${esc(racer.name)}"><div class="sheet-top">${back}</div>
      <div class="inspect-body"><div class="inspect-card">${cardHtml(card)}</div><div class="inspect-text"><h2>${esc(racer.name)}</h2><p><b>${esc(racer.power)}.</b> ${esc(racer.summary)}</p><p>${esc(racer.details)}</p></div></div></div>`;
    fitCards();
  } else if (kind.startsWith("record:")) {
    const id = kind.slice(7);
    layer.innerHTML = racerRecordHtml(id, state.cast, cardHtml(id), back);
    fitCards();
  } else {
    layer.innerHTML = creditsHtml(back);
  }
  layer.querySelector(".big-button, .chip-button")?.focus();
}
// Credits and the racer windows also close on a click anywhere outside. Questions and the game menu wait for a button.
layer.addEventListener("click", (event) => {
  const kind = layerStack[layerStack.length - 1] ?? "";
  if (event.target === layer && /^(credits$|card:|space:|look:|record:)/.test(kind)) closeLayer(/^(card|space):/.test(kind));
});
/** The other people who still have a seat in this room. */
const othersInRoom = () => room.players.filter((player, seat) => seat !== room.you && !player.gone).map((player) => player.name);
function openLayer(kind) { layerStack.push(kind); drawLayer(); }
function closeLayer(all = false) {
  if (all) layerStack = []; else layerStack.pop();
  drawLayer();
  // Closing a racer's card hands the keyboard back to the piece it was opened from.
  if (!layerStack.length && state.inspected != null) {
    app.querySelector(`.piece[data-idx="${state.inspected}"]`)?.focus();
    state.inspected = null;
  }
}

// --- looking at a racer on the board -----------------------------------------------------------
// Looking never plays: it holds the race still like the pause menu and leaves any question as it was.
function seatStatus(live) {
  return !live ? "" : live.out ? "Out" : live.place ? (live.place === 1 ? "1st" : "2nd") : live.tripped ? "Tripped" : `Space ${live.pos}${live.beast ? " · beast" : ""}${live.steed ? " · on the steed" : ""}`;
}

function inspectHtml(kind, back) {
  const view = state.view;
  const [what, value] = kind.split(":");
  if (what === "space") {
    const here = state.shown.filter((racer) => racer.pos === Number(value) && !racer.out);
    return `<div class="sheet small" role="dialog" aria-modal="true" aria-label="Racers on space ${esc(value)}"><h2>Who is on space ${esc(value)}?</h2>
      <div class="inspect-list">${here.map((live) => {
        const seat = view.lineup.find((entry) => entry.idx === live.idx);
        const player = view.players.find((entry) => entry.id === seat.player);
        return `<button class="choice" data-inspect="${live.idx}"><i style="background:${PLAYER_COLORS[seat.player]}"></i>${portrait(seat.card, { face: true })}<span>${esc(state.cast[seat.card].name)}<small>${esc(player.name)}${isMe(player) ? " (you)" : ""}</small></span></button>`;
      }).join("")}</div>${back}</div>`;
  }
  const seat = view.lineup.find((entry) => entry.idx === Number(value));
  const racer = state.cast[seat.card];
  const player = view.players.find((entry) => entry.id === seat.player);
  const live = state.shown.find((entry) => entry.idx === seat.idx);
  return `<div class="sheet inspect" role="dialog" aria-modal="true" aria-label="${esc(racer.name)}"><div class="sheet-top">${back}</div>
    <div class="inspect-body"><div class="inspect-card">${cardHtml(seat.card)}</div>
      <div class="inspect-text"><h2>${esc(racer.name)}</h2>
        <p class="inspect-owner"><i style="background:${PLAYER_COLORS[seat.player]}"></i>${esc(player.name)}${isMe(player) ? " (you)" : ""} · ${livePoints(view, player)} pts${live ? ` · ${esc(seatStatus(live))}` : ""}</p>
        ${nowBlock(view, seat.idx)}<p><b>${esc(racer.power)}.</b> ${esc(racer.summary)}</p><p>${esc(racer.details)}</p></div></div></div>`;
}

/** Open the card of the racer on a space; with several racers there, ask which one first. */
function inspectSpace(position, from = null) {
  if (!state.view || !state.screen.startsWith("race-") || layerStack.length) return;
  const here = state.shown.filter((racer) => racer.pos === position && !racer.out);
  if (!here.length) return;
  state.inspected = from ?? here[0].idx;
  play("tap");
  openLayer(here.length === 1 ? `card:${here[0].idx}` : `space:${position}`);
}

function inspectRacer(idx) {
  if (!state.view || !state.screen.startsWith("race-") || layerStack.length) return;
  state.inspected = idx;
  play("tap");
  openLayer(`card:${idx}`);
}

window.addEventListener("keydown", (event) => {
  const piece = event.target.closest?.(".piece");
  if (piece && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); return inspectRacer(Number(piece.dataset.idx)); }
  if (event.key !== "Escape") return;
  if (layerStack.length) closeLayer();
  else if (state.view && state.screen !== "final" && state.screen !== "title") openLayer("pause");
});

// The three painted logos are fetched and decoded up front, so switching Racers on the menu never shows the name in plain text first.
const LOGOS = { base: "logo.webp", second: "logo-second-spin.webp", both: "logo-full-troll.webp" };
// All three are fetched as soon as the game opens. The menu only ever shows a logo that has arrived: until the
// chosen one has, the one already up stays (see menuLogo), so the name is never seen as plain text in its place.
const logoReady = {};
let logoShown = "";
for (const [set, file] of Object.entries(LOGOS)) {
  const image = new Image();
  image.onload = () => { logoReady[set] = true; (image.decode?.() ?? Promise.resolve()).catch(() => {}).then(() => showMenuLogo()); };
  image.src = `assets/${file}`;
}
/** The logo the menu can show right now: the chosen set's if it has arrived, otherwise the one that was up. */
const menuLogo = () => (logoReady[state.racers] ? state.racers : logoReady[logoShown] ? logoShown : state.racers);
/** Swap the menu's picture once the chosen set's logo is ready. */
function showMenuLogo() {
  const image = document.querySelector(".menu-logo img");
  if (!image || state.screen !== "menu") return;
  const set = menuLogo(), src = `assets/${LOGOS[set]}`;
  logoShown = set;
  if (image.getAttribute("src") !== src) image.src = src;
}

const SOUND_ICONS = {
  music: `<path d="M9 4.5v10.2a3.2 3.2 0 1 0 2 3V8.6l7-1.6v5.7a3.2 3.2 0 1 0 2 3V3L9 4.5z" fill="currentColor"/>`,
  sound: `<path d="M3 9.5v5h3.6l5.4 4.6V4.9L6.6 9.5H3z" fill="currentColor"/><path d="M15.5 8.6a4.6 4.6 0 0 1 0 6.8M18 5.8a8.4 8.4 0 0 1 0 12.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
};
/** Each volume is a long, low wedge that fills with the rainbow as it is turned up. */
function volumeSliders() {
  const slider = (kind, label, short) => {
    const toggle = `<button class="chip-button sound-toggle" data-action="${kind}" data-icon aria-pressed="${state[kind]}" aria-label="${short}" title="${short} on or off"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24">${SOUND_ICONS[kind]}<path class="off" d="M4 3l16 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></button>`;
    return `<div class="volume">${toggle}<span class="wedge" style="--v:${volume[kind] / 100}"><svg class="wedge-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,100 100,0 100,100" /></svg><input type="range" min="0" max="100" step="5" value="${volume[kind]}" data-volume="${kind}" aria-label="${label}" /></span><output>${volume[kind]}</output></div>`;
  };
  return `<div class="volumes">${slider("music", "Music volume", "Music")}${slider("sound", "Effects volume", "Sound")}</div>`;
}

function onVolume(event) {
  const kind = event.target.dataset?.volume;
  if (!kind) return;
  volume[kind] = Number(event.target.value);
  (kind === "music" ? setMusicVolume : setSoundVolume)(volume[kind] / 100);
  store.set(`rollandtroll-${kind}-volume`, String(volume[kind]));
  for (const input of document.querySelectorAll(`[data-volume="${kind}"]`)) { input.value = volume[kind]; input.parentElement.style.setProperty("--v", volume[kind] / 100); input.parentElement.nextElementSibling.textContent = volume[kind]; }
  // Letting go of the effects slider plays a sample so the level can be judged.
  if (event.type === "change" && kind === "sound") play("point");
}
document.addEventListener("input", onVolume);
document.addEventListener("change", onVolume);

function speedButton() {
  return `<button class="chip-button" data-action="speed" aria-pressed="${state.fast}">Speed: ${state.fast ? "fast" : "normal"}</button>`;
}

/** The infield while racers act: the animated center shows each moment whole, the classic one keeps the stage. */
function centerButton() {
  return `<button class="chip-button" data-action="center" aria-pressed="${centerAnimated()}">${centerAnimated() ? "Animated" : "Classic"} center</button>`;
}

// --- larger text ---------------------------------------------------------------------------------
// Off unless a player turns it on. All of its looks live in larger-text.css, behind one class on the page that
// index.html puts there before anything is drawn, so with the setting off every screen stays exactly as it was.
const largerText = () => document.documentElement.classList.contains("larger-text");
function textButton() {
  return `<button class="chip-button" data-action="text" aria-pressed="${largerText()}">Larger text</button>`;
}
function setLargerText(on) {
  document.documentElement.classList.toggle("larger-text", on);
  store.set("rollandtroll-text", on ? "larger" : "normal");
  for (const button of document.querySelectorAll('[data-action="text"]')) button.setAttribute("aria-pressed", String(on));
  // Everything that measures its words to fit them (cards, the title, the chat) measures again.
  window.dispatchEvent(new Event("resize"));
}
/** A printed card has no room for bigger words, so with larger text on, what the card says is repeated under it. */
function cardWords() {
  const on = largerText();
  if (!on) {
    for (const cell of document.querySelectorAll(".card-cell")) cell.replaceWith(cell.querySelector(".card"));
    return;
  }
  for (const card of document.querySelectorAll("#app .card-grid > .card, #app .wild-option > .card")) {
    const racer = state.cast[card.dataset.card];
    const cell = document.createElement("div"), words = document.createElement("p");
    cell.className = "card-cell";
    words.className = "card-words";
    words.setAttribute("aria-hidden", "true"); // the card itself already says it to a screen reader
    words.innerHTML = `<b>${esc(racer.power)}</b> ${esc(racer.summary)}`;
    card.replaceWith(cell);
    cell.append(card, words);
  }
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
  rest();
  app.innerHTML = `<main class="menu title-screen">
    <h1><button class="title-word" data-action="title" aria-label="${esc(GAME_NAME)}"><img class="title-logo" src="assets/logo.webp" alt="" width="1500" height="500" /><span class="title-letters">${titleLetters()}</span></button></h1>
    <p class="title-tag">${esc(TAGLINE)}</p>
    <button class="title-prompt" data-action="enter">${lettered("Start")}</button></main>`;
  // The same light copy of the logo as the loading screen, so it is already there.
  app.querySelector(".title-logo").addEventListener("error", () => { logoMissing = true; applyTitleLook(); });
  applyTitleLook();
  app.querySelector(".title-prompt").focus();
}

// The three choices for which racers are dealt and which tracks are raced on.
const SET_CHOICES = ["base", "second", "both"];
const SET_NAMES = { base: GAME_NAME, second: SECOND_SET_NAME, both: MIX_NAME };
// The square logos for the top bar, scaled down from the 1024 pixel art beside them.
// Eight buttons wear groovier lettering than the game's text font. Each is a picture of the word (width / height
// beside it), tinted with the button's own text color; the word itself stays in the page for screen readers.
const LETTERING = { "Roll": ["roll", 3.63], "Main menu": ["main-menu", 7.77], "Play again": ["play-again", 7.13], "Next race": ["next-race", 7.695],
  "Get up": ["get-up", 4.995], "Play": ["play", 3.49], "Start": ["start", 4.49], "Final scores": ["final-scores", 8.42] };
const lettered = (word) => { const [file, ratio] = LETTERING[word];
  return `<span class="lettering" aria-hidden="true" style="--word: url('assets/lettering/${file}.webp'); --ratio: ${ratio}"></span><span class="spoken">${word}</span>`; };
const BAR_LOGOS = { base: "logo-square-192.webp", second: "logo-second-spin-square-192.webp", both: "logo-full-troll-square-192.webp" };
// Computers and tablets have room in the top bar for the wide logo; phones keep the square one.
const BAR_WIDE_LOGOS = { base: ["logo-bar.webp", 596], second: ["logo-second-spin-bar.webp", 596], both: ["logo-full-troll-bar.webp", 596] };
const BAR_WIDE_MEDIA = "(min-width: 601px) and (min-height: 521px)";
const pickSet = (value) => (SET_CHOICES.includes(value) ? value : "base");
function setCount(set) { return Object.values(state.cast).filter((racer) => set === "both" || racer.set === set).length; }

function renderMenu() {
  roomLeftOut();
  state.leaving = false;
  musicScene({ place: "menu" });
  // Someone who came in by an invite link and now looks at the menu may play alone or host: get the engine ready.
  if (state.engineLater) { state.engineLater = false; startOffline(calm); api("/api/cast").catch(() => {}); }
  state.screen = "menu";
  state.racers = pickSet(state.racers);
  state.tracks = pickSet(state.tracks);
  // The title follows the racer choice: the first set, the second set, or both under one roof.
  const setNames = { base: GAME_NAME, second: SECOND_SET_NAME, both: MIX_NAME };
  // Two halves, so narrow screens can break the line in the middle instead of leaving one word alone.
  const tagline = () => { const words = TAGLINE.split(" "), half = Math.ceil(words.length / 2); return `<span>${esc(words.slice(0, half).join(" "))}</span> <span>${esc(words.slice(half).join(" "))}</span>`; };
  logoShown = menuLogo();
  const heading = `<h1 class="menu-logo"><img src="assets/${LOGOS[logoShown]}" alt="${esc(setNames[state.racers])}" width="1500" height="500" /></h1>`;
  app.innerHTML = `<main class="menu main-menu">
    <header class="menu-title">${heading}<p class="tagline">${tagline()}</p></header>
    <section class="menu-panel">
      ${resumeRow()}${rejoinRow()}${soloRow()}
      <div class="menu-fields">
      ${nameField()}
      ${setupFields()}
      <button class="big-button${stillIn() ? " second" : ""}" data-action="start">${lettered("Play")}</button>
      </div>
      <div class="friends-row"><span>Play with friends, each on their own device</span>
        <div class="stepper"><button data-action="host"${state.busy ? " disabled" : ""}>${state.busy === "host" ? "Opening a room…" : "Host a game"}</button><button data-action="join">Join with a code</button></div></div>
      <div class="menu-row"><button class="chip-button" data-action="help">How to play</button><button class="chip-button" data-action="gallery">Meet the racers</button>${trophiesButton()}${speedButton()}${textButton()}<button class="chip-button" data-action="credits">Credits</button></div>${volumeSliders()}
      ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ""}
    </section>
  </main>`;
  // If a logo file is missing, fall back to the name in text.
  app.querySelector(".menu-logo img")?.addEventListener("error", (event) => { if (event.target.getAttribute("src") === `assets/${LOGOS[state.racers]}`) event.target.parentElement.textContent = setNames[state.racers]; });
}

/** How many computer players a match gets: at least one when playing alone, and never more than the table seats. */
/** The name box, with a button that suggests a silly name. A typed name always wins. */
const DIE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" fill="#fff" stroke="currentColor" stroke-width="2.4"/><circle cx="8.3" cy="8.3" r="1.7"/><circle cx="15.7" cy="8.3" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="8.3" cy="15.7" r="1.7"/><circle cx="15.7" cy="15.7" r="1.7"/></svg>`;
function nameField(extra = "") {
  if (!state.name) state.name = state.suggested = sillyName();
  return `<label class="field name-field"><span>Your name</span><span class="name-row"><input id="name" maxlength="24" placeholder="Player"${extra} value="${esc(state.name)}" /><button type="button" class="dice-button" data-action="new-name" aria-label="Suggest another name" title="Suggest another name">${DIE_ICON}</button></span></label>`;
}
function cpuCount(people = 1) { return Math.max(people > 1 ? 0 : 1, Math.min(MAX_PLAYERS - people, state.opponents)); }
// With friends the host adds computer players on top, none to begin with and four at most: a table of
// computer players alone is what Play on the main menu is for. It is its own choice, apart from the solo one.
const MAX_BOTS = 4;
function botCount(people = 1) { return Math.max(0, Math.min(MAX_PLAYERS - people, MAX_BOTS, state.bots ?? 0)); }

/** The choices that shape a match. The main menu shows them, and so does a host's lobby. */
/** The note under an option. Every choice's note is laid in the same spot and only the chosen one shows, so the
    note keeps the height of its longest text and switching choices never moves the rest of the menu. */
const fieldNotes = (notes, chosen) => `<small class="field-note note-stack">${Object.entries(notes).map(([key, text]) => `<span${String(key) === String(chosen) ? "" : " hidden"}>${text}</span>`).join("")}</small>`;

function setupFields(people = 1) {
  const racerNotes = { base: `The original ${setCount("base")}: show-offs, schemers and sore losers.`, second: `${setCount("second")} new faces with stranger tricks and even less shame.`, both: `All ${setCount("both")} at once. Nobody is safe.` };
  const draftNotes = { on: `Racers are laid out face up, twice. Each time, everyone takes turns picking ${DRAFT_PICKS}, for a team of ${HAND_SIZE}.`, off: `Everyone is dealt ${HAND_SIZE} racers at random, and you go straight to the first race.` };
  const racerLabels = { base: GAME_NAME, second: SECOND_SET_NAME, both: MIX_NAME };
  const trackLabels = { base: "First two", second: SECOND_SET_NAME, both: "All four" };
  const trackNotes = { base: "Sunny Sprint, then Tangle Trail, then both again.", second: "Wildcard Way, then Portal Parade, then both again.", both: "One race on each of the four tracks." };
  const boardNotes = { original: "Every space stays in its usual spot.", shuffled: "The special spaces move before every race." };
  const counts = room.role ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5];
  const fits = (count) => count <= MAX_PLAYERS - people;
  const picked = room.role ? botCount(people) : cpuCount(people);
  return `<div class="field"><span>${room.role ? "Computer players" : "Computer opponents"}</span>
        <div class="stepper" role="group" aria-label="${room.role ? "Computer players" : "Computer opponents"}">${counts.map((count) => `<button data-${room.role ? "bots" : "opponents"}="${count}" aria-pressed="${count === picked}"${fits(count) ? "" : " disabled"}>${count}</button>`).join("")}</div>
      </div>
      <div class="field"><span>Getting your racers</span>
        <div class="stepper" role="group" aria-label="Getting your racers"><button data-draft="on" aria-pressed="${state.draft}">Draft them</button><button data-draft="off" aria-pressed="${!state.draft}">Quick deal</button></div>
        ${fieldNotes(draftNotes, state.draft ? "on" : "off")}
      </div>
      <div class="field"><span>Racers</span>
        <div class="stepper" role="group" aria-label="Racers">${SET_CHOICES.map((set) => `<button data-racers="${set}" aria-pressed="${set === state.racers}">${esc(racerLabels[set])}</button>`).join("")}</div>
        ${fieldNotes(racerNotes, state.racers)}
      </div>
      <div class="field"><span>Tracks</span>
        <div class="stepper" role="group" aria-label="Tracks">${SET_CHOICES.map((set) => `<button data-tracks="${set}" aria-pressed="${set === state.tracks}">${esc(trackLabels[set])}</button>`).join("")}</div>
        ${fieldNotes(trackNotes, state.tracks)}
      </div>
      <div class="field boards-field"><span>Shuffled boards</span>
        <div class="stepper" role="group" aria-label="Shuffled boards"><button data-boards="original" aria-pressed="${!state.shuffled}">Off</button><button data-boards="shuffled" aria-pressed="${state.shuffled}">On</button></div>
        ${fieldNotes(boardNotes, state.shuffled ? "shuffled" : "original")}
      </div>
      <div class="field"><span>Longest race, in rounds</span>
        <div class="stepper" role="group" aria-label="Longest race, in rounds">${ROUND_CHOICES.map((count) => `<button data-rounds="${count}" aria-pressed="${count === state.rounds}">${count}</button>`).join("")}</div>
        ${fieldNotes(ROUND_NOTES, state.rounds)}
      </div>`;
}

// The ribbon and rules box have fixed bounds in the printed frame. Shrink
// only overflowing labels, measuring all cards together on each pass.
function fitCards() {
  cardWords();
  let labels = [...document.querySelectorAll("#app .card-name, #app .card-power, #app .card-text, #layer .card-name, #layer .card-power, #layer .card-text")];
  for (const label of labels) label.style.removeProperty("font-size");
  for (let step = 1; labels.length && step <= 20; step++) {
    labels = labels.filter(el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
    const sizes = labels.map(el => parseFloat(getComputedStyle(el).fontSize) * 0.96);
    labels.forEach((el, i) => { el.style.fontSize = sizes[i] + "px"; });
  }
}
window.addEventListener("resize", fitCards);
document.fonts.addEventListener("loadingdone", fitCards);

// --- leaving racers out: up to six racers the host keeps out of games with friends ------------------------
// The list belongs to the host and is kept on the host's device. It is edited in Meet the racers and in the lobby,
// travels to friends with the other match choices, and the rules enforce it. It has nothing to do with players who
// were removed from a room: those live in room.js.
const LEFT_OUT_KEY = "rollandtroll-left-out", MAX_LEFT_OUT = 6;
/** A list that came from storage or from another device: known racers only, each once, no more than six. */
const cleanLeftOut = (list) => Array.isArray(list) ? [...new Set(list)].filter((card) => typeof card === "string" && Object.hasOwn(state.cast, card)).slice(0, MAX_LEFT_OUT) : [];
function loadLeftOut() {
  try { return cleanLeftOut(JSON.parse(store.get(LEFT_OUT_KEY, "[]"))); } catch { return []; }
}
/** A device that takes over a room hosts on with that room's list, and keeps its own for the games it opens itself. */
function roomLeftOut() {
  if (room.role === "host" && state.leftOutRoom !== room.code) {
    state.leftOutRoom = room.code;
    state.leftOut = cleanLeftOut(room.settings?.leftOut);
    state.leftOutLent = JSON.stringify(state.leftOut) !== JSON.stringify(loadLeftOut());
  } else if (room.role !== "host" && state.leftOutRoom) {
    state.leftOutRoom = null;
    state.leftOutLent = false;
    state.leftOut = loadLeftOut();
  }
}
const inSet = (card, racers) => racers === "both" || state.cast[card].set === racers;
function leaveOutHtml() {
  const guest = room.role === "guest", lobby = Boolean(room.role);
  const list = guest ? cleanLeftOut(room.settings?.leftOut) : state.leftOut;
  const racers = guest ? room.settings?.racers : state.racers;
  const editing = state.leaving && !guest;
  const idle = (card) => lobby && !inSet(card, racers);   // not in this game anyway, with the set that is chosen
  const by = guest ? room.players.find((player) => player.host)?.name ?? "the host" : "you";
  const faces = list.map((card) => `<button data-look="${esc(card)}"${idle(card) ? ` class="idle"` : ""} title="${esc(state.cast[card].name)}" aria-label="${esc(state.cast[card].name)}, left out. Open card.">${portrait(card, { face: true })}</button>`).join("");
  const tile = (card) => {
    const out = list.includes(card);
    return `<button data-leave="${esc(card)}" aria-pressed="${out}" aria-label="${esc(state.cast[card].name)}${out ? ", left out" : ""}"${!out && list.length >= MAX_LEFT_OUT ? " disabled" : ""}>${portrait(card)}<span>${esc(state.cast[card].name)}</span></button>`;
  };
  const cards = Object.keys(state.cast);
  const bank = (title, some) => some.length ? `${title ? `<h3 class="set-head">${esc(title)}</h3>` : ""}<div class="leave-bank">${some.map(tile).join("")}</div>` : "";
  const note = guest ? "Only the host can leave racers out." : lobby ? "" : "For the games you host with friends. Solo games use every racer.";
  return `<div class="leave-line"><span>Left out by ${esc(by)} · <b>${list.length || "None"}</b></span>${guest || editing ? "" : `<button class="chip-button" data-action="leave-edit">Leave racers out</button>`}<div class="leave-faces">${faces}</div></div>
    ${note && !editing ? `<small class="field-note">${note}</small>` : ""}
    ${editing ? `<div class="leave-bar"><strong role="status">${list.length} of ${MAX_LEFT_OUT} left out</strong><button class="chip-button" data-action="leave-clear"${list.length ? "" : " disabled"}>Clear</button><button class="chip-button" data-action="leave-done">Done</button></div>
      ${lobby ? bank("", cards.filter((card) => inSet(card, racers))) + bank("Left out, but not in this game's set", list.filter((card) => !inSet(card, racers)))
        : bank("The first set", cards.filter((card) => state.cast[card].set === "base")) + bank(SECOND_SET_NAME, cards.filter((card) => state.cast[card].set === "second"))}` : ""}`;
}
/** Redraw only this part, so the page does not jump and the keyboard stays where it was. */
function drawLeaveOut() {
  const box = document.querySelector(".leave-out");
  if (!box) return;
  const held = box.contains(document.activeElement) ? document.activeElement.dataset : null;
  const scrolled = box.querySelector(".leave-bank")?.scrollTop ?? 0;
  box.innerHTML = leaveOutHtml();
  const bank = box.querySelector(".leave-bank");
  if (bank) bank.scrollTop = scrolled;
  if (!held) return;
  const again = held.leave ? `[data-leave="${CSS.escape(held.leave)}"]` : `[data-action="${state.leaving ? "leave-done" : "leave-edit"}"]`;
  box.querySelector(again)?.focus({ preventScroll: true });
}
function leaveOut(list) {
  if (room.role === "guest") return;
  state.leftOut = cleanLeftOut(list);
  if (!state.leftOutLent) store.set(LEFT_OUT_KEY, JSON.stringify(state.leftOut));
  if (room.role === "host") shareSettings(matchChoices());
  drawLeaveOut();
}
/** Start or stop choosing. In Meet the racers the cards make room for the list, and come back after it. */
function leaveEdit(on) {
  if (room.role === "guest") return;
  state.leaving = on;
  if (state.screen === "gallery") renderGallery(); else drawLeaveOut();
  document.querySelector(`[data-action="${on ? "leave-done" : "leave-edit"}"]`)?.focus({ preventScroll: true });
}

function renderGallery() {
  roomLeftOut();
  state.screen = "gallery";
  app.innerHTML = `<main class="page"><header class="page-head"><h2>The racers</h2><button class="chip-button" data-action="menu">Back</button></header>
    <section class="leave-out" aria-label="Racers left out">${leaveOutHtml()}</section>
    ${state.leaving ? "" : [["base", "The first set"], ["second", SECOND_SET_NAME]].map(([set, title]) => `<h3 class="set-head">${esc(title)}</h3>
    <div class="card-grid">${Object.keys(state.cast).filter((id) => state.cast[id].set === set).map((id) => cardHtml(id)).join("")}</div>`).join("")}</main>`;
  fitCards();
}

function scoreboard(view) {
  return `<ol class="scores">${view.players.map((player) => `<li><i style="background:${PLAYER_COLORS[player.id]}"></i><strong>${esc(player.name)}${isMe(player) ? " (you)" : ""}</strong><b>${player.score}</b></li>`).join("")}</ol>`;
}

function topbar(view) {
  // The logo of the game being played: the first set, Second Spin, or both together.
  const set = pickSet(state.racers);
  return `<header class="topbar"><strong class="wordmark"><picture><source media="${BAR_WIDE_MEDIA}" srcset="assets/${BAR_WIDE_LOGOS[set][0]}" width="${BAR_WIDE_LOGOS[set][1]}" height="144" /><img src="assets/${BAR_LOGOS[set]}" alt="${esc(SET_NAMES[set])}" width="192" height="192" /></picture></strong>
    <span class="race-pips">${Array.from({ length: view.race.of }, (_, index) => `<i class="${index + 1 === view.race.number ? "now" : index + 1 < view.race.number ? "done" : ""}">${index + 1}</i>`).join("")}</span>
    <span class="topbar-actions"><button class="chip-button music-button" data-action="mute" aria-pressed="${state.music || state.sound}" aria-label="${state.music || state.sound ? "Mute music and sound" : "Turn sound back on"}" title="Music and sound on or off"><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22"><path d="M3 9.2h3.6L12 4.6v14.8l-5.4-4.6H3z" fill="currentColor"/><path class="on" d="M15.2 8.6a4.8 4.8 0 0 1 0 6.8M17.9 5.9a8.6 8.6 0 0 1 0 12.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path class="off" d="M15.5 9.2l5.6 5.6M21.1 9.2l-5.6 5.6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button><button class="chip-button help-button" data-action="help" aria-label="How to play"><span>How to play</span><b aria-hidden="true">?</b></button><button class="chip-button" data-action="pause">Menu</button></span></header>`;
}

function renderDraft(view) {
  const draft = view.draft;
  const key = `draft-${draft.line}-${draft.pool.length}-${draft.picker}`;
  if (state.screen === key) return;
  matchMusic("menu", view);
  state.screen = key;
  const mine = draft.picker === view.you;
  const picker = view.players.find((player) => player.id === draft.picker);
  const last = draft.last && `Line ${draft.line} of ${draft.lines}. ${view.players.find((player) => player.id === draft.last.player).name} took ${state.cast[draft.last.card].name}.`;
  app.innerHTML = `${topbar(view)}<main class="page">
    <header class="page-head"><div><h2>${mine ? "Your pick" : picker ? `${esc(picker.name)} is picking…` : "Draft complete"}</h2>
      <p>${esc(last || `Line ${draft.line} of ${draft.lines}. Everyone takes two racers from each line of cards. The order goes around the table and then back again.`)}</p></div></header>
    <div class="draft"><div class="card-grid pool">${draft.pool.map((id) => cardHtml(id, mine ? { tag: "button", extra: "draft-pick" } : {})).join("")}</div>
    <aside class="teams">${view.players.map((player) => `<div class="team ${player.id === draft.picker ? "active" : ""}"><strong><i style="background:${PLAYER_COLORS[player.id]}"></i>${esc(player.name)}${isMe(player) ? " (you)" : ""}</strong>
      <span>${draft.teams[player.id].map((id) => portrait(id, { label: esc(state.cast[id].name) })).join("")}${"<b></b>".repeat(draft.size - draft.teams[player.id].length)}</span></div>`).join("")}</aside></div></main>`;
  fitCards();
}

// A racer that a surprise card sent on from the last race.
function returningNote(me) {
  const names = (me.returning ?? []).map((id) => state.cast[id]?.name ?? id);
  return names.length ? ` ${esc(names.join(" and "))} ${names.length > 1 ? "run" : "runs"} once more this race, beside the racer you pick.` : "";
}

// Who takes the first turn: a roll-off before race 1, then whoever trailed the race before.
function openerNote(view) {
  const opener = view.players.find((player) => player.id === view.firstSeat);
  if (!opener) return "";
  const who = isMe(opener) ? "You go" : `${opener.name} goes`;
  return view.race.number === 1 ? `${who} first: the roll-off decided it.`
    : `${who} first, because ${isMe(opener) ? "your" : "their"} racer was furthest behind or first out last race.`;
}

/** What is on this race's board, counted from its spaces: "30 spaces · 2 stars · 3 trips · 5 arrows". */
function boardFacts(race) {
  const tiles = Object.values(race.tiles ?? {}), count = (kind) => tiles.filter((tile) => tile.kind === kind).length;
  const said = (number, one, more = `${one}s`) => number ? `${number} ${number === 1 ? one : more}` : "";
  const list = [said(count("star"), "star"), said(count("trip"), "trip"), said(count("move"), "arrow"), said(count("warp"), "portal"), race.wildcardAfter != null ? `1 surprise · Space ${race.wildcardAfter}` : ""].filter(Boolean);
  const hints = [count("star") ? "Stars are worth points." : "", count("trip") ? "Trips cost the next move." : "", count("move") ? "Arrows carry you on or back." : "",
    count("warp") ? "Portals with the same letter are connected." : "", race.wildcardAfter != null ? `The first racer past space ${race.wildcardAfter} turns over a surprise card.` : ""].filter(Boolean);
  return { title: `${race.length} spaces · ${list.join(" · ") || "Clear track"}`, hint: hints.join(" ") || "A straight race with no special spaces." };
}
/** The racers each rival can still send. After a draft everyone saw who took whom; dealt hands stay hidden. */
function rivalHands(view) {
  if (!view.draft) return "";
  const raced = new Set(view.history.flatMap((race) => race.results.map((result) => `${result.player}:${result.card}`)));
  return `<section class="rivals"><h3>Still in the running</h3><div>${view.players.filter((player) => !isMe(player)).map((player) => `<p class="rival"><strong><i style="background:${PLAYER_COLORS[player.id]}"></i>${esc(player.name)}</strong>
    <span>${(view.draft.teams[player.id] ?? []).map((card) => `<button data-look="${esc(card)}"${raced.has(`${player.id}:${card}`) ? ` class="raced"` : ""} aria-label="${esc(state.cast[card].name)}${raced.has(`${player.id}:${card}`) ? ", already raced" : ""}. Open card.">${portrait(card, { face: true })}</button>`).join("")}</span></p>`).join("")}</div></section>`;
}
/** On a computer: the racer under the mouse or the focus, or the one picked, in words. */
const scoutHtml = (card) => card ? `${portrait(card)}<div><strong>${esc(state.cast[card].name)} · ${esc(state.cast[card].power)}</strong><p>${esc(state.cast[card].details || state.cast[card].summary)}</p></div>` : "";
function scout(card) {
  const box = document.querySelector(".scout");
  if (!box || box.dataset.card === card) return;
  box.dataset.card = card;
  box.innerHTML = scoutHtml(card);
}
for (const kind of ["pointerover", "focusin"]) document.addEventListener(kind, (event) => { const card = event.target.closest?.(".hand .card:not(.spent)"); if (card && !document.querySelector(".hand .chosen")) scout(card.dataset.card); });

function renderSelect(view) {
  // With friends everyone picks at once and in secret, so the screen also changes when you or someone else has picked.
  const picked = view.pending?.picked ?? null;
  const waiting = view.pending?.waiting ?? [];
  const late = view.friends && waitedLong(`select-${view.race.number}-${waiting.join()}`) && waiting.some((seat) => seat !== view.you);
  const key = `select-${view.race.number}-${picked ?? ""}-${waiting.join()}-${late}`;
  if (state.screen === key) return;
  const seenBefore = String(state.screen).startsWith(`select-${view.race.number}-`);   // the same hand: it is not dealt again
  matchMusic("menu", view);
  state.screen = key;
  state.played = 0;
  state.shown = [];
  state.log = [];
  state.roll = null;
  state.turn = null;
  clearStage();
  state.board = null;
  state.beastAt = null;
  state.chomped = new Set();
  state.wildcardWaiting = view.race.wildcardAfter != null;
  state.lineup = null;
  const me = view.players[view.you];
  const others = waiting.filter((seat) => seat !== view.you).map((seat) => view.players[seat].name);
  const andList = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "");
  const note = (picked ? `<p class="pick-wait">You picked ${esc(state.cast[picked].name)}. Waiting for ${esc(andList(others) || "the race to start")}…</p>` : "")
    + (late ? `<p class="menu-row">${waiting.filter((seat) => seat !== view.you).map((seat) => `<button class="chip-button" data-action="play-for" data-seat="${seat}">Pick for ${esc(view.players[seat].name)}</button>`).join("")}</p>` : "");
  if (view.friends && !picked) yourCall(view, { type: "select", racer: "" }); else callOver();
  setBoardShape("wide");
  const facts = boardFacts(view.race), first = picked ?? view.hand.find((id) => !me.used.includes(id));
  // The cards come first. What helps to choose stands under them: the board, its spaces, the prizes and the rivals.
  app.innerHTML = `${topbar(view)}<main class="page select-page">
    <header class="page-head"><div><h2>Race ${view.race.number}: ${esc(view.race.title)}</h2>
      <p>Pick one racer. Each racer runs only once.${me.lapDog ? ` ${esc(state.cast.re_runner?.name ?? "Lap Dog")} runs again beside the racer you pick.` : ""}${returningNote(me)} ${esc(openerNote(view))}</p></div>${scoreboard(view)}</header>
    <div class="card-grid hand${seenBefore ? " settled" : ""}">${view.hand.map((id) => me.used.includes(id)
      ? cardHtml(id, { extra: "spent", badge: "Already raced" })
      : picked ? cardHtml(id, id === picked ? { extra: "chosen", badge: "Your pick" } : { extra: "spent" })
      : cardHtml(id, { tag: "button", extra: "pick" })).join("")}</div>
    ${view.friends ? `<div class="pick-status">${note}</div>` : ""}
    <section class="race-info" aria-label="About this race"><div class="mini-board" style="background-image:url('assets/boards/${BACKDROPS[view.race.track] ?? "standard"}.webp')" aria-hidden="true">${boardSvg(view.race)}</div>
      <div class="facts"><strong>${esc(facts.title)}</strong><p>${esc(facts.hint)}</p>
        <p class="facts-prizes">${chip("gold", view.race.rewards[0], `1st place earns ${view.race.rewards[0]} points`)}<span>1st</span>${chip("silver", view.race.rewards[1], `2nd place earns ${view.race.rewards[1]} ${view.race.rewards[1] === 1 ? "point" : "points"}`)}<span>2nd</span></p></div>
      <div class="scout" data-card="${esc(first ?? "")}" aria-hidden="true">${scoutHtml(first)}</div></section>
    ${rivalHands(view)}</main>`;
  drawTiles(app.querySelector(".mini-board .board"), view.race, null, view.race.wildcardAfter != null);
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
    <div class="wild-face wild-front">${art ? `<img class="wild-art" src="${art}" alt="" />` : ""}<picture class="wild-frame-box"><source media="(orientation: portrait) and (max-width: 600px)" srcset="assets/cards/wildcard-frame-tall.webp" /><img class="wild-frame" src="assets/cards/wildcard-frame.webp" alt="" /></picture>
      <b class="wild-title">${esc(frame.title)}</b><span class="wild-rule">${esc(frame.rule)}</span></div></div>`;
  document.body.appendChild(show);
  // Shrink the title and the rule until they fit their places on the card. Turning the phone swaps the card for
  // its other shape while it is up, so the words are fitted again.
  const fit = () => {
    for (const label of show.querySelectorAll(".wild-title, .wild-rule")) {
      label.style.removeProperty("font-size");
      for (let step = 0; step < 18 && (label.scrollWidth > label.clientWidth || label.scrollHeight > label.clientHeight); step++) {
        label.style.fontSize = `${parseFloat(getComputedStyle(label).fontSize) * 0.94}px`;
      }
    }
  };
  fit();
  uprightPhone.addEventListener("change", fit);
  document.fonts.ready.then(fit);
  play("surprise");
  await wait(4200);
  show.remove();
  uprightPhone.removeEventListener("change", fit);
  say(`<div class="wildcard-card">${art ? `<img src="${art}" alt="" />` : ""}<div><small>Surprise card</small><b>${esc(frame.title)}</b><span>${esc(frame.rule)}</span></div></div>`);
}

// An upright phone gets the tall track, so the spaces are big enough to read and tap. Everything else keeps the wide one.
const uprightPhone = matchMedia("(orientation: portrait) and (max-width: 600px)");
uprightPhone.addEventListener("change", () => {
  // Turning the phone mid-race redraws the track in its other shape, with every piece where it stood.
  if (!state.view || !state.screen.startsWith("race-") || !app.querySelector(".board")) return;
  const view = state.view;
  setBoardShape(uprightPhone.matches ? "tall" : "wide");
  app.querySelector(".board-wrap").classList.toggle("tall", uprightPhone.matches);
  app.querySelector(".board").outerHTML = boardSvg(view.race);
  if (state.board || !state.wildcardWaiting) drawTiles(app.querySelector(".board"), view.race, state.board, state.wildcardWaiting);
  draw(view, state.shown, state.turn);
});

function renderRace(view) {
  matchMusic("race", view);
  state.screen = `race-${view.race.number}`;
  setBoardShape(uprightPhone.matches ? "tall" : "wide");
  app.innerHTML = `${topbar(view)}<main class="race" style="background-image:url('assets/boards/${BACKDROPS[view.race.track] ?? "standard"}.webp')">
    <section class="table">
      <div class="board-wrap${uprightPhone.matches ? " tall" : ""}">${boardSvg(view.race)}
        <!-- The two prizes sit in the empty space above the finish line. A click or tap says what they are. -->
        <button class="prizes" aria-expanded="false" aria-controls="prizes-note" aria-label="Prizes for this race: 1st place ${view.race.rewards[0]} points, 2nd place ${view.race.rewards[1]} ${view.race.rewards[1] === 1 ? "point" : "points"}">${chip("gold", view.race.rewards[0])}${chip("silver", view.race.rewards[1])}</button>
        <p class="prizes-note" id="prizes-note" role="status" hidden><b>Prizes for this race</b>1st place wins ${view.race.rewards[0]} points. 2nd place wins ${view.race.rewards[1]}.</p>
        <div class="infield-ui">
          <div class="infield-head"><h2><span class="race-no">Race ${view.race.number}<i>: </i></span>${esc(view.race.title)}</h2></div>
          <div class="infield-body"><div class="die" id="die">${dieHtml()}</div></div>
          ${stageHtml()}
        </div>
      </div>
      <!-- Everything to read or answer sits under the track, where it has room and is never clipped. -->
      <div class="console"><div class="prompt" id="prompt" aria-live="polite"></div><div class="now-box" id="now" aria-live="polite"></div></div>
    </section>
    <aside class="side">
      <div class="lineup" id="lineup"></div>
      ${room.role ? `<div class="chat-home" id="chat-home"></div>` : `<div class="log" id="log" aria-label="Race log"></div>`}
    </aside></main>`;
  renderLineup(view);
  if (onStage()) mountStage(); else showGrid(view.lineup.map((seat) => ({ card: seat.card, colour: PLAYER_COLORS[seat.player] })));
  repaintDice(app);
  const svg = app.querySelector(".board");
  if (svg && (state.board || !state.wildcardWaiting)) drawTiles(svg, view.race, state.board, state.wildcardWaiting);
}

/** A person's seat that the game is playing for now is marked in the racer list and on the board,
 * so it reads differently from a connected person and from a computer player. */
function markAuto() {
  const view = state.view;
  if (!view?.lineup) return;
  for (const seat of view.lineup) {
    const auto = Boolean(room.role && room.players[seat.player]?.auto);
    const row = document.querySelector(`#lineup .seat[data-idx="${seat.idx}"]`);
    if (row) {
      row.classList.toggle("auto", auto);
      const tag = row.querySelector(".auto-tag");
      if (auto && !tag) row.querySelector(".seat-side")?.insertAdjacentHTML("beforeend", `<b class="auto-tag">Auto-play</b>`);
      else if (!auto && tag) tag.remove();
    }
    document.querySelector(`.pieces .piece[data-idx="${seat.idx}"]`)?.classList.toggle("auto", auto);
  }
}

/** A player's points as the race on screen stands. The view can already hold the points after the race while its last
    turns are still playing, so during a race they are counted from the races before it and what its racers hold now. */
function livePoints(view, player, racers = state.shown) {
  const start = view.history.filter((race) => race.race < view.race.number).flatMap((race) => race.results)
    .reduce((sum, result) => sum + (result.player === player.id ? result.points : 0), 0);
  const gained = view.lineup.filter((seat) => seat.player === player.id)
    .reduce((sum, seat) => sum + (racers.find((racer) => racer.idx === seat.idx)?.points ?? start) - start, 0);
  return Math.max(0, start + gained);
}

// --- what changed for a racer, for as long as it lasts (the lines themselves are in lasting.js) ---
const news = createNews();
const lastingWords = (view) => ({ cast: state.cast, name: (idx) => racerName(view, idx) });
const lineHtml = ({ card, title, text, until }) => `<p class="now-line">${card ? `<i class="now-face">${portrait(card, { face: true })}</i>` : ""}<span><b>${esc(title)}</b> ${esc(text)}${until ? ` <em>${esc(until)}</em>` : ""}</span></p>`;
/** For a racer's card and its row in the list: everything that differs from its own card right now. */
function nowBlock(view, idx) {
  const lines = lastingOf(state.shown, state.shown.find((racer) => racer.idx === idx), lastingWords(view));
  return lines.length ? `<div class="now-block"><h3>Right now</h3>${lines.map(lineHtml).join("")}</div>` : "";
}
/** The short form, beside the racer's name in the list. */
function changeTag(live) {
  if (!live || live.out || live.place) return null;
  if (live.muted) return { text: "No power" };
  const held = (live.has ?? []).filter((card) => state.cast[card]);
  if (held.length) return { card: held.at(-1), text: `${state.cast[held.at(-1)].power}${held.length > 1 ? ` +${held.length - 1}` : ""}` };
  return live.stuck != null ? { text: `Stuck on ${live.stuck}` } : null;
}

// The notes under the message in the box below the board. News stays until the next turn begins, and long enough to be
// read; after that the box keeps what holds for the racer whose turn it is.
const READ_MS = 6500;
function tellLasting(view, racers, extra = []) {
  if (!racers?.length) return;
  state.standing = racers;
  const lines = [...extra, ...news.tell(racers, lastingWords(view))];
  if (!lines.length || state.skipping) return paintNow(view);
  const now = Date.now(), keys = new Set(lines.map(({ key, title }) => `${key}|${title}`));
  state.news = [...(state.news ?? []).filter((old) => old.turn === state.turn && !keys.has(`${old.key}|${old.title}`)), ...lines.map((line) => ({ ...line, at: now, turn: state.turn }))].slice(-4);
  // A power somebody gets for the first time in this race is held on screen a little, so there is time to read it.
  state.told ??= new Set();
  const first = lines.filter(({ key, title }) => key !== "trip" && !state.told.has(`${key}|${title}`));
  for (const { key, title } of first) state.told.add(`${key}|${title}`);
  if (first.length) state.holdUntil = now + Math.min(3200, 1400 + 700 * first.length) * pace();
  paintNow(view);
}
/** The rest of the time a new power stays up before the race goes on. */
async function holdNews() {
  const left = (state.holdUntil ?? 0) - Date.now();
  state.holdUntil = 0;
  if (left > 0 && !state.skipping) await wait(left / pace());
}
function paintNow(view = state.view) {
  const box = document.getElementById("now");
  if (!box || !view?.lineup) return;
  const racers = state.standing ?? [], words = lastingWords(view), id = ({ key, title }) => `${key}|${title}`;
  // News that is no longer so, such as a reflected power lost again within the turn, goes at once.
  const holding = new Set(racers.flatMap((racer) => lastingOf(racers, racer, words)).map(id));
  state.news = (state.news ?? []).filter((line) => (line.turn === state.turn || Date.now() - line.at < READ_MS * pace()) && (!/^(has|muted|beast|steed)/.test(line.key) || holding.has(id(line))));
  const own = state.turn == null ? [] : lastingOf(racers, racers.find((racer) => racer.idx === state.turn), words);
  const rules = state.turn == null ? [] : rulesInPlay(state.cardsUp ?? []), told = new Set(own.map(id));
  const html = racers.every((racer) => racer.out || racer.place) ? "" : gathered([...state.news.filter((line) => !told.has(id(line))), ...own, ...rules]).map(lineHtml).join("");
  if (box.dataset.shown !== html) { box.dataset.shown = html; box.innerHTML = html; }
}
/** A new race, or one picked up in the middle: nothing said so far counts as news. */
function startNews(racers = []) { news.forget(); if (racers.length) news.learn(racers); state.news = []; state.standing = racers; state.told = new Set(); state.holdUntil = 0; }

function renderLineup(view) {
  const lineup = document.getElementById("lineup");
  if (!lineup) return;
  view.lineup.forEach((seat) => {
    const player = view.players.find((entry) => entry.id === seat.player);
    const racer = state.cast[seat.card];
    const live = state.shown.find((entry) => entry.idx === seat.idx);
    const status = seatStatus(live);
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
    // A trade changes whose colour the row wears.
    if (row.dataset.racer !== `${seat.card}:${seat.player}`) {
      row.dataset.racer = `${seat.card}:${seat.player}`;
      row.innerHTML = `<summary><i style="background:${PLAYER_COLORS[seat.player]}"></i>${portrait(seat.card, { face: true })}
      <span><span class="seat-name"><strong>${esc(racer.name)}</strong></span><small></small></span><span class="seat-side"><em></em></span></summary>
      <p><b>${esc(racer.power)}.</b> ${esc(racer.summary)} ${esc(racer.details)}</p>`;
    }
    row.querySelector("em").textContent = status;
    row.querySelector("summary > span > small").innerHTML = `<bdi>${esc(player.name)}</bdi><b>${isMe(player) ? " (you)" : ""} · <span class="pts">${livePoints(view, player)} pts</span></b>`;
    // Whose power this racer runs with, for as long as it holds it.
    const tag = changeTag(live);
    let line = row.querySelector(".borrowed");
    if (!tag) line?.remove();
    else {
      if (!line) { line = document.createElement("small"); line.className = "borrowed"; row.querySelector(".seat-name").append(line); }
      if (line.dataset.key !== `${tag.card ?? ""}:${tag.text}`) {
        line.dataset.key = `${tag.card ?? ""}:${tag.text}`;
        line.innerHTML = `${tag.card ? portrait(tag.card, { face: true }) : ""}<span>${esc(tag.text)}</span>`;
        line.title = tag.text;
      }
    }
    // Opened, the row tells it in full below the racer's own power.
    const block = live ? nowBlock(view, seat.idx) : "", old = row.querySelector(".now-block");
    if (row.dataset.now !== block) { row.dataset.now = block; old?.remove(); row.insertAdjacentHTML("beforeend", block); }
  });
}

// --- results presentation ------------------------------------------------------
// Both results screens play as a short sequence. One click, tap or key press anywhere on
// them shows the finished screen at once; that input is swallowed so it cannot also press a button.
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let skipReveal = null;
let lastWinnerMove = "";

function swallowSkip(event) {
  // The press that skipped the race, pressed twice, must not also skip the results or start the next race.
  if (Date.now() - (state.skippedAt ?? 0) < 700 && event.target.closest?.(".podium")) { event.preventDefault(); event.stopPropagation(); return; }
  if (!skipReveal || layerStack.length) return;
  if (event.target.closest?.("#chat-layer, .chatpanel")) return;   // typing or tapping in the chat skips nothing
  if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
  if (event.type === "click" && !event.target.closest(".podium, .final, .rainbow-wipe")) return;
  event.preventDefault();
  event.stopPropagation();
  const finish = skipReveal;
  skipReveal = null;
  finish();
}
document.addEventListener("click", swallowSkip, true);
window.addEventListener("keydown", swallowSkip, true);

function finalMarkup(view) {
  const ranked = view.players.slice().sort((a, b) => b.score - a.score);
  // Tied totals share the win: everyone level on the top score is a winner.
  const winners = ranked.filter((player) => player.score === ranked[0].score);
  const names = winners.map((player) => (isMe(player) ? "You" : player.name));
  const cell = (player, race) => {
    // Usually one racer each. Lap Dog gives its player a second one, and a trade can leave someone with another's.
    return `<td data-race="Race ${race.race}">${race.results.filter((result) => result.player === player.id).map((row) => {
      const parts = [];
      if (row.placing) parts.push(`${row.place === 1 ? "1st" : "2nd"} +${row.placing}`);
      if (row.bonus) parts.push(`bonus ${row.bonus > 0 ? "+" : "−"}${Math.abs(row.bonus)}`);
      return `${portrait(row.card, { label: esc(state.cast[row.card].name) })}<span>${esc(state.cast[row.card].name)}</span><small>${parts.join(", ") || "no points"}</small>`;
    }).join('<br class="next-racer">')}</td>`;
  };
  const shared = winners.length > 1;
  const heading = !shared ? (isMe(winners[0]) ? "You win!" : `${names[0]} wins`) : `${names.slice(0, -1).join(", ")} and ${names.at(-1)} win!`;
  // One element per letter for the title motions, grouped by word so a long shared heading only breaks between words.
  let n = 0;
  const letters = heading.split(" ").map((word) => `<span>${Array.from(word, (char) => `<i aria-hidden="true" style="--n:${n};--wait:${(-(n++) * 0.13).toFixed(2)}s;--lean:4deg;--lift:5px;--bob:.76s;--tilt:1.1s">${esc(char)}</i>`).join("")}</span>`).join(" ");
  return `<main class="menu final${shared ? " shared" : ""}"><header class="menu-title"><img class="trophy" src="assets/ui/trophy.webp" alt="" width="512" height="512" />
      <div><h1 class="title-word" aria-label="${esc(heading)}">${letters}</h1>
      <p>${shared ? `Shared win on ${ranked[0].score} points · ` : ""}Final scores after ${view.race.of} races</p></div></header>
    <section class="menu-panel wide"><table class="breakdown"><thead><tr><th>Player</th>${view.history.map((race) => `<th>Race ${race.race}</th>`).join("")}<th>Total</th></tr></thead>
      <tbody>${ranked.map((player) => `<tr class="${winners.includes(player) ? "winner" : ""}"><th><i style="background:${PLAYER_COLORS[player.id]}"></i>${esc(player.name)}${isMe(player) ? " (you)" : ""}${shared && winners.includes(player) ? ' <b class="winner-tag">Winner</b>' : ""}</th>${view.history.map((race) => cell(player, race)).join("")}<td class="total">${player.score}</td></tr>`).join("")}</tbody></table>
    <p class="hint">Bonus points come from star spaces and racer powers.</p>
    ${(() => {
      const buttons = `<div class="menu-row">${room.role === "guest" ? `<p class="status">Only ${esc(room.players.find((player) => player.host)?.name ?? "the host")} can start the rematch.</p><button class="chip-button" data-action="menu">Leave</button>`
      : `<button class="big-button" data-action="again">${room.role ? "Rematch" : lettered("Play again")}</button><button class="chip-button" data-action="menu">${room.role ? "Close the room" : lettered("Main menu")}</button>`}</div>`;
      // With friends the buttons sit right under the votes and slide in with them, wherever that block is.
      return room.role ? `<div class="rematch-slot"><div class="rematch-in"><div class="rematch" id="rematch">${rematchMarkup()}</div>${buttons}</div></div>` : buttons;
    })()}</section></main>`;
}

/** Everyone says whether they want a rematch, and everyone sees it. The host decides either way. */
function rematchMarkup() {
  const mine = room.players[room.you]?.vote;
  const mark = (vote) => vote === true ? "Yes" : vote === false ? "No" : "…";
  const tally = room.tally ?? { yes: 0, no: 0, of: 0 };
  const turn = (count) => tally.of ? (count / tally.of) * 360 : 0;
  // Only the host sees who said what. Everyone sees how the answers stand.
  const names = room.role !== "host" ? "" : `<ul class="votes">${room.players.filter((player) => !player.gone).map((player) => `<li class="${player.vote === true ? "yes" : player.vote === false ? "no" : ""}"><strong>${esc(player.name)}</strong> <span>${mark(player.vote)}</span></li>`).join("")}</ul>`;
  return `<h2>Rematch?</h2>
    <div class="vote-buttons"><button data-action="vote" data-vote="yes" aria-pressed="${mine === true}">Yes</button><button data-action="vote" data-vote="no" aria-pressed="${mine === false}">No</button></div>
    <div class="vote-chart" role="img" aria-label="${tally.yes} yes, ${tally.no} no, ${tally.of - tally.yes - tally.no} not answered yet">
      <i style="--yes:${turn(tally.yes)}deg;--no:${turn(tally.no)}deg"></i><span><b class="yes">${tally.yes} yes</b><b class="no">${tally.no} no</b></span></div>${names}`;
}

/** Draw the final standings. `instant` shows everything at once; otherwise the rows count up from last place. */
function drawFinal(view, instant) {
  skipReveal = null;
  app.innerHTML = finalMarkup(view);
  window.scrollTo(0, 0);
  const title = app.querySelector(".menu-title");
  const cup = title.querySelector(".trophy"), name = title.querySelector("h1"), sub = title.querySelector("p");
  if (reducedMotion.matches) { state.declared = true; app.querySelector(".menu.final")?.classList.add("declared"); return; }
  const moves = TITLE_MOVES.filter((move) => move !== lastWinnerMove);
  const move = lastWinnerMove = moves[Math.floor(Math.random() * moves.length)];
  const sway = (delay) => cup.animate([0, 5, 0, -5, 0].map((angle) => ({ transform: `rotate(${angle}deg)`, easing: "ease-in-out" })), { duration: 2400, iterations: Infinity, delay });
  // The rematch block slides open the first time, also after a click that skipped everything before it.
  const askRematch = () => {
    const screen = app.querySelector(".menu.final");
    if (!screen) return;
    if (!state.declared) void screen.offsetHeight;   // the closed block is laid out first, so it opens with its slide
    state.declared = true;
    screen.classList.add("declared");
  };
  if (instant) { name.dataset.move = move; sway(0); askRematch(); return; }

  const rows = Array.from(app.querySelectorAll(".breakdown tbody tr")).reverse();
  const start = 650, pace = 760;
  const timers = [];
  rows.forEach((row, n) => {
    const delay = start + pace * n;
    row.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 165, delay, easing: "ease-out", fill: "backwards" });
    row.querySelector(".total").animate([{ opacity: 0, transform: "scale(.55)" }, { opacity: 1, transform: "scale(1.15)", offset: 0.68 }, { opacity: 1, transform: "none" }], { duration: 180, delay: delay + 380, fill: "backwards", easing: "ease-out" });
    timers.push(setTimeout(cue, delay + 380, view, "point"));
  });
  const popDelay = start + pace * (rows.length - 1);
  cup.animate([{ transform: "scale(0) rotate(-16deg)" }, { transform: "scale(1.1) rotate(4deg)", offset: 0.65 }, { transform: "scale(1) rotate(0)" }], { duration: 430, delay: popDelay, fill: "backwards", easing: "ease-out" });
  timers.push(setTimeout(cue, popDelay, view, "winner"));
  const beat = popDelay + 430 + 350;
  const swing = sway(beat);
  const letters = Array.from(name.querySelectorAll("i"));
  const step = Math.min(66, 680 / letters.length);
  letters.forEach((letter, n) => letter.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1, delay: beat + n * step, fill: "backwards" }));
  const done = sub.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 220, delay: beat + step * (letters.length - 1), fill: "backwards" });
  const finish = () => {
    if (!name.isConnected) return;
    skipReveal = null;
    name.dataset.move = move;
    askRematch();
  };
  done.onfinish = finish;
  skipReveal = () => {
    done.onfinish = null;
    timers.forEach(clearTimeout);
    for (const animation of app.getAnimations({ subtree: true })) {
      if (animation === swing) { animation.currentTime = Math.max(animation.currentTime || 0, beat); continue; }
      if (animation.effect.getTiming().iterations !== Infinity) animation.finish();
    }
    finish();
  };
}

/** The end of the match: the menu rainbow sweeps up over the race, then opens onto the standings. */
function renderFinal(view) {
  roomMatchOver();
  countMatch(view, state.cast);
  if (document.querySelector(".rainbow-wipe")) return;
  const fresh = state.screen !== "final";
  if (fresh) state.declared = false;
  state.screen = "final";
  matchMusic("party", view);
  if (fresh && reducedMotion.matches) play("winner");
  if (!fresh || reducedMotion.matches) return drawFinal(view, true);
  const cover = document.createElement("div");
  cover.className = "rainbow-wipe";
  cover.setAttribute("aria-hidden", "true");
  document.body.append(cover);
  play("rainbow");
  const radius = Math.ceil(Math.hypot(innerWidth / 2, innerHeight * 1.18)) + 4;
  const colors = ["var(--pink)", "var(--orange)", "var(--yellow)", "var(--green)", "var(--blue)", "#a45cff"];
  let first;
  colors.forEach((color, n) => {
    const disc = document.createElement("i");
    disc.style.cssText = `background:${color};width:${2 * radius}px;height:${2 * radius}px`;
    cover.append(disc);
    const animation = disc.animate([{ transform: "translate(-50%,-50%) scale(0)" }, { transform: "translate(-50%,-50%) scale(1)" }], { duration: 570, easing: "cubic-bezier(.5,0,.35,1)", fill: "both", delay: n * 60 });
    if (n === 0) first = animation;
  });
  // A skip during the wipe drops the cover and shows the finished standings.
  skipReveal = () => { hush("rainbow"); cover.remove(); if (state.screen === "final") drawFinal(view, true); };
  first.onfinish = () => {
    if (!cover.isConnected) return;
    if (state.screen !== "final") return cover.remove();
    drawFinal(view, false);
    const reveal = skipReveal;
    const menu = app.querySelector(".menu");
    menu.style.zIndex = "90";
    const enter = menu.animate([{ clipPath: "circle(0px at 50% 118vh)" }, { clipPath: `circle(${radius}px at 50% 118vh)` }], { duration: 610, easing: "cubic-bezier(.38,.06,.32,1)" });
    const clear = () => { menu.style.zIndex = ""; cover.remove(); };
    enter.onfinish = clear;
    skipReveal = () => { clear(); reveal?.(); };
  };
}

// --- race playback -----------------------------------------------------------
/** What the stage needs to know about a racer in this race. */
function stageSeat(view, idx) {
  const seat = view.lineup.find((entry) => entry.idx === idx);
  if (!seat) return null;
  const racer = state.cast[seat.card];
  const player = view.players.find((entry) => entry.id === seat.player);
  const live = state.shown.find((entry) => entry.idx === idx);
  return { idx, card: seat.card, name: racer.name, power: racer.power, summary: racer.summary, now: nowOnStage(view, live), colour: PLAYER_COLORS[seat.player],
    turn: player && isMe(player) ? "Your turn" : `${player?.name ?? "Someone"}'s turn` };
}
/** The power a racer uses right now, when that is not the one on its card. */
function nowOnStage(view, live) {
  if (!live || live.out) return null;
  if (live.muted) return { power: "No power right now", summary: lastingOf(state.shown, live, lastingWords(view))[0]?.text ?? "" };
  const card = (live.has ?? []).filter((each) => state.cast[each]).at(-1);
  return card ? { card, power: state.cast[card].power, from: state.cast[card].name, summary: state.cast[card].summary } : null;
}
/** The racer whose turn it is takes the stage. */
function starTurn(view, idx) {
  const seat = stageSeat(view, idx);
  if (seat) showRacer(seat);
}

function draw(view, racers, highlight) {
  const svg = app.querySelector(".board");
  if (!svg) return;
  setMine(view.lineup.filter((seat) => isMe({ id: seat.player })).map((seat) => seat.idx));
  drawPieces(svg, racers, view.lineup, view.race.length, highlight, state.roll, state.beastAt);
  // Each piece is a button that opens its racer's card, so it needs a spoken name.
  for (const piece of svg.querySelectorAll(".piece:not([aria-label])")) {
    piece.setAttribute("aria-label", `${racerName(view, Number(piece.dataset.idx))}. Open card.`);
  }
}

/** A line in the race log. A note is something about the game around the race (a pause, someone back,
 * a change of host): it is kept as { note } and shown in italics, so other screens can reuse the list. */
function addLog(text, note = false) {
  if (!text) return;
  state.log.unshift(note ? { note: text } : text);
  state.log.length = Math.min(state.log.length, 80);
  paintLog();
}
/** In a solo game the log is on the race screen. With friends it is the second tab of the chat (chat.js). */
function paintLog() {
  const log = document.getElementById("log");
  if (log) log.innerHTML = state.log.map((line, index) => `<p class="${index === 0 ? "latest" : ""}${line.note ? " note" : ""}">${esc(line.note ?? line)}</p>`).join("");
}
initChat({ log: paintLog });

function say(html) {
  const prompt = document.getElementById("prompt");
  if (!prompt) return;
  prompt.innerHTML = html;
  repaintDice(prompt);
  paintNow();
}

// --- dice ----------------------------------------------------------------------------------------
// An ordinary roll uses the one die in the infield. A power that rolls several dice opens a tray in the
// panel under the track: every die shows who rolled it, and the tray closes when the move starts.
// The sound goes with the throw: one however many dice, cut off when they stop, which has its own.
const rolling = (view) => {
  let tumbling = null;
  return { pace: pace(), paused: () => state.paused,
    started: () => { if (state.view?.id === view.id) tumbling = play("roll"); },
    stopped: () => { tumbling?.stop(); cue(view, "dice-stop"); } };
};
const infieldDie = () => document.querySelector("#die canvas");
function racerName(view, idx) {
  const seat = view.lineup.find((entry) => entry.idx === idx);
  const name = state.cast[seat?.card]?.name ?? "Someone";
  // With friends at the table a caption says whose racer it is.
  return view.friends && seat ? `${view.players[seat.player]?.name ?? "Someone"}'s ${name}` : name;
}

// --- with friends: who is asked, who it is aimed at, and what everyone else is told -------------------
const NUDGE_MS = 20000;      // an asked player who has not answered is reminded
// after this the host may answer for them (the browser test on a developer's machine shortens the wait)
const PLAY_FOR_MS = (["localhost", "127.0.0.1"].includes(location.hostname) && Number(store.get("rollandtroll-test-play-for", "0"))) || 60000;
const STEP_WAIT_MS = 6000;   // a question never waits longer than this for a slow screen

/** What a player who is not asked is told about the open question. `aimed` marks one about their own racer. */
function waitingLine(view, pending) {
  const asker = view.players.find((player) => player.id === pending.player)?.name ?? "Another player";
  if (pending.type === "roll") return { text: `Waiting for ${asker} to ${pending.tripped ? "get up" : "roll"}…` };
  const seat = view.lineup.find((entry) => entry.idx === pending.racer);
  const racer = state.cast[pending.card ?? seat?.card] ?? state.cast[seat?.card];
  const tag = racer ? ` (${racer.name}: ${racer.power})` : "";
  const target = pending.about == null ? null : view.lineup.find((entry) => entry.idx === pending.about);
  const aimed = Boolean(target) && target.player === view.you && pending.player !== view.you;
  const them = target ? view.players[target.player]?.name ?? "someone" : "";
  const theirs = target ? state.cast[target.card]?.name ?? "racer" : "";
  const roll = pending.rolled?.length ? pending.rolled.join(", ") : "";
  const power = pending.power;
  let text;
  if (power === "CardSharkGuess") text = aimed ? `${asker} is guessing the die you set in secret.` : `${asker} is guessing ${them}'s secret die.`;
  else if (power === "CheatahSleightOfPaw") text = `${asker} is setting a die in secret${tag}.`;
  else if (power === "SwapMeetTwist") text = `${asker} is choosing a costume (${pending.wildcard?.title ?? "surprise card"}).`;
  else if (power === "CriticReroll") text = aimed ? `${asker}'s ${racer.name} may make you roll your ${roll} again (${racer.power}).` : `${asker} is deciding whether ${them} rolls again${tag}.`;
  else if (power === "NemesisGrudgeMatch") text = aimed ? `${asker}'s ${racer.name} may roll against your ${roll} (${racer.power}).` : `${asker} is deciding whether to roll against ${them}${tag}.`;
  else if (power === "SuckerfishRide") text = aimed ? `${asker}'s ${racer.name} may ride along with your ${theirs} (${racer.power}).` : `${asker} is deciding whether to ride along with ${them}${tag}.`;
  else if (power === "DuelistDuel") text = `${asker} is deciding whether to call a showdown${tag}.`;
  else if (aimed) text = `${asker}'s ${racer?.name ?? "racer"} is deciding something about your ${theirs}${racer ? ` (${racer.power})` : ""}.`;
  else if (target) text = `${asker} is deciding${tag}. It is about ${them}'s ${theirs}.`;
  else text = `${asker} is deciding${tag}.`;
  return { text, aimed };
}

/** Being asked draws the eye and the ear, also when the question comes outside your own turn. */
function yourCall(view, pending) {
  const key = `${view.race.number}-${pending.type}-${pending.power ?? ""}-${pending.racer}-${view.frameCount}`;
  if (state.call?.key !== key) {
    state.call = { key, at: Date.now(), nudged: false };
    document.title = `Your call · ${GAME_NAME}`;
    play("your-turn");
    try { navigator.vibrate?.(180); } catch { /* not on this device */ }
  } else if (document.getElementById("notice-layer")) {
    state.call.at = Date.now();   // nobody is waiting for you while the game is paused
  } else if (!state.call.nudged && Date.now() - state.call.at > NUDGE_MS) {
    state.call.nudged = true;
    play("hurry");
    try { navigator.vibrate?.([120, 80, 120]); } catch { /* not on this device */ }
    toast("Everyone is waiting for you.");
    document.getElementById("prompt")?.classList.add("nudge");
  }
}
/** Alone, the same question makes its sound once, and nobody is waiting, so there is no reminder. */
function askedAlone(view, pending) {
  const key = `${view.id}-${view.race.number}-${pending.type}-${pending.power ?? ""}-${pending.racer}-${view.frameCount}`;
  if (state.asked === key) return;
  state.asked = key;
  play("your-turn");
}
function callOver() {
  if (!state.call) return;
  state.call = null;
  document.title = GAME_NAME;
  document.getElementById("prompt")?.classList.remove("nudge");
}

/** Since when the game has been waiting for this answer from someone else, so the host can step in. */
function waitedLong(key) {
  if (state.waitingOn?.key !== key) state.waitingOn = { key, at: Date.now() };
  return room.role === "host" && Date.now() - state.waitingOn.at > PLAY_FOR_MS;
}

/** A frame that happens to this player's own racer through someone else's doing gets a line of its own. */
function personalNote(view, frame) {
  if (!view.friends) return;
  const seatOf = (idx) => view.lineup.find((entry) => entry.idx === idx);
  const mine = (idx) => seatOf(idx)?.player === view.you;
  const called = (idx) => state.cast[seatOf(idx)?.card]?.name ?? "racer";
  if (frame.kind === "power" && frame.target != null && frame.target !== frame.racer && mine(frame.target) && !mine(frame.racer) && !/ predicts /.test(frame.text)) {
    toast(`${frame.text.replace(/\.$/, "")}, aimed at your ${called(frame.target)}.`);
  } else if (frame.kind === "out" && mine(frame.racer)) {
    toast(`Your ${called(frame.racer)} is out of the race.`);
  } else if (frame.kind === "trade" && (mine(frame.racer) || mine(frame.target))) {
    // After the trade, the player who started it runs the other racer.
    const started = mine(frame.target);
    const now = started ? frame.target : frame.racer, gave = started ? frame.racer : frame.target;
    const other = view.players[seatOf(gave)?.player]?.name ?? "another player";
    toast(started ? `You traded racers with ${other}. You now run ${called(now)}. Your points stay with you.`
      : `${other} traded racers with you. You now run ${called(now)} and ${other} runs ${called(gave)}. Your points stay with you.`);
  }
}
const repeats = (values) => [...new Set(values.filter((value) => values.filter((other) => other === value).length > 1))];

/** The tray as it stands. `choices` maps a die's value to the answer it gives, turning those dice into buttons. */
function trayHtml(view, choices = null) {
  const tray = state.tray;
  if (!tray) return "";
  const shared = new Set(tray.dice.map((die) => die.racer)).size === 1;
  return `<div class="tray" data-kind="${tray.kind}">${tray.dice.map((die, index) => {
    const mark = tray.marks[index] ?? "";
    const seat = view.lineup.find((entry) => entry.idx === die.racer);
    const owner = shared || !seat ? "" : `<span class="tray-name">${portrait(seat.card, { face: true })}${esc(state.cast[seat.card].name)}</span>`;
    const tag = tray.tags[index] ? `<span class="tray-tag">${esc(tray.tags[index])}</span>` : "";
    const inner = `${dieHtml(die.value, shared ? (index % 6) + 1 : (seat?.player ?? index) % 6 + 1)}${owner}${tag}`;
    const answer = die.void ? null : choices?.[die.value];
    return answer != null ? `<button class="tray-die ${mark}" data-decision="${esc(answer)}" aria-label="Move ${die.value}">${inner}</button>`
      : `<span class="tray-die ${mark}">${inner}</span>`;
  }).join("")}</div>`;
}

function openTray(kind, dice, roller = null) {
  state.tray = { kind, dice, roller, marks: {}, tags: {} };
  dice.forEach((die, index) => { if (die.void) { state.tray.marks[index] = "void"; state.tray.tags[index] = "Rolled again"; } });
}
function closeTray() {
  state.tray = null;
  clearOver("duel");
  document.querySelector("#prompt .tray")?.remove();
}

/** Dim the dice that do not count and name the ones that do, in words as well as looks. */
function markTray(counting, tag) {
  const tray = state.tray;
  tray.tags = {};
  tray.dice.forEach((die, index) => {
    // A die that a power threw out never counts. It stays on show, crossed out.
    if (die.void) { tray.marks[index] = "void"; tray.tags[index] = "Rolled again"; return; }
    tray.marks[index] = counting(die, index) ? "win" : "quiet";
    if (counting(die, index) && tag) tray.tags[index] = tag;
  });
}

// --- a tense finish ------------------------------------------------------------------------------
const SUSPENSE = [500, 260, 90];   // how much longer the throw takes, in milliseconds: less with every try of the same race
/** A racer's own roll with the finish within reach of one die: the board dims, the finish glows and the die takes the center. */
function tenseRoll(view, die, frame) {
  const racer = state.shown.find((entry) => entry.idx === die.racer), svg = app.querySelector(".board");
  const left = racer?.pos == null ? 0 : view.race.length - racer.pos;
  if (!svg || frame.text || die.racer !== state.turn || racer.tripped || racer.place || left < 1 || left > 6) return null;
  const tries = state.tries?.race === view.race.number ? state.tries.count : 0;
  state.tries = { race: view.race.number, count: tries + 1 };
  state.close = { idx: die.racer, from: racer.pos };
  const name = acts.nameOf(view, die.racer);
  const shown = showMoment({ upper: acts.who(view, die.racer), headline: `Can ${name} do it?`, detail: `${name} needs ${spaces(left)} to finish.`, first: acts.cardOf(view, die.racer) });
  const canvas = shown && Object.assign(document.createElement("span"), { className: "act-die", innerHTML: dieHtml() });
  if (canvas) shown.querySelector(".act-pic").replaceWith(canvas);
  // The line that follows takes the same room, so nothing below it moves.
  const line = shown?.querySelector(".act-text > b");
  if (line) Object.assign(line.style, { display: "grid", alignItems: "center", minHeight: `${line.offsetHeight}px` });
  svg.classList.add("tense");
  const whole = 790;   // one ordinary throw (dice.js)
  return { canvas: canvas?.firstElementChild, slower: (whole + SUSPENSE[Math.min(tries, SUSPENSE.length - 1)]) / whole,
    landed: (value) => { svg.classList.remove("tense"); actWords({ headline: `${name} rolls ${amount(value)}` }); } };
}
/** The racer that could have finished on this roll stopped just before the line. */
async function nearMiss(view, racers) {
  const close = state.close, racer = racers.find((entry) => entry.idx === close?.idx);
  state.close = null;
  const short = racer?.pos == null ? 0 : view.race.length - racer.pos;
  if (!racer || racer.place || racer.out || racer.tripped || racer.pos <= close.from || short < 1 || short > 3) return;
  const name = acts.nameOf(view, racer.idx), moved = racer.pos - close.from;
  const words = `${amount(short)} ${short === 1 ? "space" : "spaces"} short`;
  const shown = showMoment({ upper: acts.who(view, racer.idx), headline: `${["One", "Two", "Three"][short - 1]} short…`, first: acts.cardOf(view, racer.idx),
    detail: state.rolled?.die === moved ? `${name} rolls ${amount(moved)} and falls ${words}.` : `${name} moves ${spaces(moved)} and falls ${words}.` });
  duet({ first: acts.cardOf(view, racer.idx), kind: "stumble", ms: 600 });
  animate(app.querySelector(`.pieces .piece[data-idx="${racer.idx}"] .piece-body`), { transform: ["none", "translateY(23px) scale(1.22,.48)", "none"] }, 480);
  await wait(shown ? 850 : 480);
}

async function playDice(view, frame) {
  // `all` is the whole throw so far. Dice before `fresh` were shown already; a die marked void was thrown out
  // by a power and is rolled again, so it never counts.
  const all = frame.dice;
  clearAct();   // the die is thrown where the moment was shown
  if (frame.discard || frame.more) state.reroll = { racer: all.at(-1).racer, old: all.at(-1).value, now: null };
  else {
    if (state.reroll && state.reroll.now == null) state.reroll.now = all.at(-1).value;
    state.rolled = { die: all.at(-1).value };
  }
  if (frame.discard) {
    cue(view, "crossed-out");
    // A roll thrown away for a new one: nothing is thrown now, the dice on show are crossed out.
    if (state.tray && state.tray.kind !== "run" && state.tray.roller === all[0].racer) {
      state.tray.dice.forEach((die, index) => { die.void = true; state.tray.marks[index] = "void"; state.tray.tags[index] = "Rolled again"; });
      say(`<p class="status">${esc(frame.text)}</p>${trayHtml(view)}`);
    } else {
      closeTray();
      document.getElementById("die")?.classList.add("void");
      say(`<p class="status">${esc(frame.text)}</p>`);
    }
    addLog(frame.text);
    state.thrown = null;
    await wait(1000);
    closeTray();
    return;
  }
  if (frame.guess) {
    // A die set in secret: it is turned face up beside the rival's guess, which is the die that tumbles.
    openTray("guess", all, all[0].racer);
    state.tray.tags = { 0: "Set", 1: "Guess" };
    const prompt = document.getElementById("prompt");
    if (prompt) prompt.innerHTML = `<p class="status">${esc(racerName(view, all[0].racer))} set a die in secret. ${frame.text.includes("You guess") ? "You guess" : "A rival guesses"}…</p>${trayHtml(view)}`;
    const canvases = [...document.querySelectorAll("#prompt .tray canvas")];
    if (canvases.length > 1) {
      setDie(canvases[0], null);
      stageRoll();
      await throwDice(canvases.slice(1), [all[1].value], rolling(view));
      setDie(canvases[0], all[0].value);
    }
    state.tray.marks = frame.guess.caught ? { 0: "quiet", 1: "win" } : { 0: "win", 1: "quiet" };
    state.tray.tags = { 0: "Set", 1: frame.guess.caught ? "Guessed it" : "Wrong guess" };
    say(`<p class="status">${esc(frame.text)}</p>${trayHtml(view)}`);
    addLog(frame.text);
    state.thrown = { racer: all[0].racer };
    await wait(1400);
    return;
  }
  const fresh = frame.fresh ?? 0;
  const dice = all.filter((die) => !die.void);
  const values = dice.map((die) => die.value);
  const out = frame.more ? all[all.length - 1] : null;
  const name = racerName(view, (out ?? dice[0]).racer);
  const last = view.pending && frame.seq === view.frameCount - 1; // a question follows at once: do not make them wait
  const lone = all.length - fresh === 1 && dice.length <= 1 && !(frame.run?.length > 1) && !(state.tray && fresh);
  document.getElementById("die")?.classList.remove("void");
  if (lone) {
    // One die: the infield die, with a line saying whose it is.
    const die = all[all.length - 1];
    closeTray();
    state.thrown = { racer: die.racer };
    say(`<p class="status">${esc(name)} rolls…</p>`);
    const tense = tenseRoll(view, die, frame);
    stageRoll();
    if (tense) {
      const dice = [tense.canvas, infieldDie()].filter(Boolean);
      await throwDice(dice, dice.map(() => die.value), { ...rolling(view), pace: pace() * tense.slower });
      tense.landed(die.value);
    } else await throwDice([infieldDie()], [die.value], rolling(view));
    if (out) {
      // Thrown out: cross the die, say who did it, and let the new roll follow.
      document.getElementById("die")?.classList.add("void");
      cue(view, "crossed-out");
      say(`<p class="status">${esc(frame.text)}</p>`);
      addLog(frame.text);
      await wait(900);
      return;
    }
    if (frame.text) {
      // A die with a meaning of its own, such as the one Sprinkler rolls after its turn.
      say(`<p class="status">${esc(frame.text)}</p>`);
      addLog(frame.text);
      await wait(900);
      return;
    }
    say(`<p class="status">${esc(name)} rolls ${die.value}.</p>`);
    // The main roll of the racer whose turn it is gets its own line when the roll resolves.
    if (die.racer !== frame.turn) { addLog(`${name} rolls ${die.value}.`); await wait(450); }
    return;
  }
  let opening, result;
  if (frame.showdown) {
    const other = racerName(view, dice[1].racer);
    openTray("showdown", all);
    const [one, two] = [stageSeat(view, dice[0].racer), stageSeat(view, dice[1].racer)];
    if (one && two) duel(one, two);
    cue(view, "showdown");
    opening = `${name} calls a showdown with ${other}!`;
    const winner = racerName(view, frame.showdown.winner);
    result = values[0] === values[1] ? `Tie! Ties go to ${winner}, who wins the showdown.` : `${winner} wins the showdown.`;
  } else if (frame.run) {
    // A racer who keeps rolling: the earlier dice stay in the row and the new one joins them.
    openTray("run", frame.run.map((value) => ({ racer: dice[0].racer, value })), dice[0].racer);
    const total = frame.run.reduce((sum, value) => sum + value, 0);
    const bust = values[0] <= frame.run[frame.run.length - 2];
    opening = `${name} rolls again…`;
    result = bust ? `${name} rolls ${values[0]}: the same or lower, so no move.` : `${name} rolls ${values[0]}. Total so far: ${total}.${values[0] === 6 ? " Nothing beats a 6." : ""}`;
    if (bust) state.tray.bust = true;
  } else if (new Set(all.map((die) => die.racer)).size === 1) {
    openTray("six", all, all[0].racer);
    opening = fresh ? `${name} rolls again…` : `${name} rolls ${all.length} dice…`;
    result = repeats(values).length ? `${name} can move ${repeats(values).sort((one, two) => two - one).join(" or ")}.` : `No repeats, so ${name} does not move.`;
  } else {
    openTray("each", all);
    opening = out ? "The dice roll…" : "Everyone rolls…";
    result = dice.map((die) => `${racerName(view, die.racer)} ${die.value}`).join(", ") + ".";
  }
  // The die being thrown out is not crossed until it has landed.
  if (out) { delete state.tray.marks[all.length - 1]; delete state.tray.tags[all.length - 1]; }
  const prompt = document.getElementById("prompt");
  if (prompt) prompt.innerHTML = `<p class="status">${esc(opening)}</p>${trayHtml(view)}`;
  const canvases = [...document.querySelectorAll("#prompt .tray canvas")];
  stageRoll();
  if (state.tray.kind === "run") {
    canvases.slice(0, -1).forEach((canvas, index) => setDie(canvas, frame.run[index]));
    await throwDice(canvases.slice(-1), values, rolling(view));
  } else {
    canvases.slice(0, fresh).forEach((canvas, index) => setDie(canvas, all[index].value));
    await throwDice(canvases.slice(fresh), all.slice(fresh).map((die) => die.value), rolling(view));
  }
  if (out) {
    // The throw is not over: cross the die out and wait for the one that replaces it.
    state.tray.marks[all.length - 1] = "void";
    state.tray.tags[all.length - 1] = "Rolled again";
    cue(view, "crossed-out");
    say(`<p class="status">${esc(frame.text)}</p>${trayHtml(view)}`);
    addLog(frame.text);
    await wait(900);
    return;
  }
  if (state.tray.kind === "showdown") { markTray((die) => die.racer === frame.showdown.winner, "Winner"); duelWinner(frame.showdown.winner); }
  else if (state.tray.kind === "six") markTray((die) => repeats(values).includes(die.value));
  else if (state.tray.bust) markTray(() => false);
  say(`<p class="status">${esc(result)}</p>${trayHtml(view)}`);
  addLog(state.tray.kind === "showdown" ? `${name} ${values[0]}, ${racerName(view, dice[1].racer)} ${values[1]}: ${result}`
    : state.tray.kind === "six" ? `${name} rolls ${values.join(", ")}.` : result);
  await wait(last ? 200 : state.tray.kind === "showdown" ? 1300 : state.tray.kind === "run" ? 700 : 1000);
}

/** The loose beast's own move after a turn: its die, then a run along the track, space by space. */
async function playBeast(view, frame) {
  const svg = app.querySelector(".board");
  closeTray();
  clearAct();
  state.lastPower = null; state.thrown = null;
  showBeast();
  state.beastAt = frame.from;
  draw(view, state.shown, state.turn);
  say(`<p class="status beast">The Beast rolls…</p>`);
  stageRoll();
  await throwDice([infieldDie()], [frame.die], rolling(view));
  say(`<p class="status beast">${esc(frame.text)}</p>`);
  addLog(frame.text);
  state.roll = { racer: BEAST, left: frame.die, text: String(frame.die) };
  draw(view, state.shown, state.turn);
  if (svg) markSpace(svg, frame.to);
  await wait(220);
  svg?.style.setProperty("--beast-step", `${stepMs(BEAST, state.fast)}ms`);
  for (let pos = frame.from + 1; pos <= frame.to; pos += 1) {
    state.roll.left = Math.max(0, state.roll.left - 1); state.roll.text = String(state.roll.left);
    state.beastAt = pos;
    if (pos === frame.to) state.roll = null;
    cue(view, "beast-step");
    draw(view, state.shown, state.turn);
    await step(BEAST);
    // It stops on anyone in its way and grinds them flat: the same moment however many are under it.
    const under = state.shown.filter((racer) => racer.pos === pos && frame.caught?.includes(racer.idx) && !state.chomped.has(racer.idx));
    if (under.length && svg) {
      const speed = pace();
      const names = under.map((racer) => racerName(view, racer.idx));
      say(`<p class="status out">The Beast flattens ${esc(names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0])}!</p>`);
      cue(view, "beast-chomp");
      shout(svg, BEAST, "CHOMP!", speed);
      for (const racer of under) { state.chomped.add(racer.idx); squash(svg, racer.idx, speed); }
      await grind(svg, speed);
      cue(view, "knocked-out");
      await Promise.all(under.map((racer) => knockOut(svg, racer.idx, true, speed)));
    }
  }
  state.roll = null;
  if (svg) markSpace(svg, null);
  if (frame.away) {
    // Past the finish it is gone for good.
    const text = "The Beast runs off the end of the track.";
    say(`<p class="status beast">${text}</p>`);
    addLog(text);
    await wait(450);
    state.beastAt = null;
    draw(view, state.shown, state.turn);
  }
  await wait(260);
}

/** The silly moments: a trip, a knock-out, a racer turning into a beast. They play before the board settles. */
async function playMishap(view, frame, before, arrived = false) {
  const svg = app.querySelector(".board");
  if (!svg || !before.length) return;
  const speed = pace();
  // A piece that comes back onto the board is shown whole again.
  if (frame.racers.some((racer) => racer.pos != null && before.find((was) => was.idx === racer.idx)?.pos == null)) clearMishaps(svg);
  for (const racer of frame.racers) {
    const was = before.find((entry) => entry.idx === racer.idx);
    if (!was || was.beast === racer.beast || racer.pos == null) continue;
    // The token flips over and comes up wearing its new face.
    if (racer.beast) { cue(view, "beast-growl"); shout(svg, racer.idx, "RAWR!", speed); }
    await flipFace(svg, racer.idx, speed, () => draw(view, before.map((entry) => (entry.idx === racer.idx ? { ...entry, beast: racer.beast } : entry)), state.turn));
  }
  // The steed goes to whoever stopped on its rider: everyone settles, then the badge leaps across.
  const rider = before.find((entry) => entry.steed && entry.pos != null);
  const taker = frame.racers.find((racer) => racer.steed && racer.pos != null);
  if (rider && taker && rider.idx !== taker.idx && frame.racers.find((racer) => racer.idx === rider.idx)?.pos != null) {
    // Trips in the same frame wait their turn, so nobody falls over before the badge has landed.
    draw(view, frame.racers.map((racer) => ({ ...racer, steed: false, tripped: before.find((entry) => entry.idx === racer.idx)?.tripped ?? racer.tripped })), state.turn);
    if (frame.kind === "move" && !arrived) await wait(150);
    cue(view, "pig");
    await hopSteed(svg, rider.idx, taker.idx, speed);
    draw(view, frame.racers.map((racer) => ({ ...racer, tripped: before.find((entry) => entry.idx === racer.idx)?.tripped ?? racer.tripped })), state.turn);
  }
  // A trip, whether a trip space or another racer caused it: the piece arrives upright, then goes flying.
  const fallen = frame.racers.filter((racer) => racer.tripped && racer.pos != null && before.find((entry) => entry.idx === racer.idx)?.tripped === false);
  if (fallen.length) {
    const upright = frame.racers.map((racer) => (fallen.includes(racer) ? { ...racer, tripped: false } : racer));
    draw(view, upright, state.turn);
    if (frame.kind === "move" && !arrived) await wait(150);
    cue(view, "trip");
    const falls = fallen.map((racer) => { shout(svg, racer.idx, "OOPS!", speed); return tumble(svg, racer.idx, speed); });
    // Each lands on its side: the turn onto it happens in mid-air.
    await sleep(reducedMotion.matches ? 0 : 280 * speed);
    draw(view, frame.racers, state.turn);
    await Promise.all(falls);
  }
  // A racer the beast already ground flat has had its moment.
  if (frame.kind === "out" && state.chomped.delete(frame.racer)) return;
  if (frame.kind === "out" && before.find((entry) => entry.idx === frame.racer)?.pos != null) {
    say(`<p class="status out">${esc(frame.text)}</p>`);
    const biter = frame.by === "beast" ? BEAST : frame.by === "racer" ? frame.biter : null;
    if (biter != null) {
      cue(view, "beast-chomp");
      chomp(svg, biter, speed);
      shout(svg, frame.racer, "CHOMP!", speed);
      await sleep(reducedMotion.matches ? 0 : 170 * speed);
    } else shout(svg, frame.racer, "POOF!", speed);
    cue(view, "knocked-out");
    await knockOut(svg, frame.racer, biter != null, speed);
  }
}

/** One space further: as long as the piece takes to get there (see stepMs in board.js). */
const step = (who) => wait(stepMs(who, state.fast) / pace());

const acts = createPlay({ state, say, tellLasting, draw, addLog, cue: (view, id, over = false) => { if (over) hush(id); cue(view, id); }, wait, esc, closeTray, personalNote, renderLineup,
  total: (view, idx, racers) => livePoints(view, view.players[view.lineup.find((seat) => seat.idx === idx).player], racers),
  seatOf: (view, idx) => {
    const seat = view.lineup.find((entry) => entry.idx === idx);
    return seat && { ...stageSeat(view, idx), player: view.players[seat.player]?.name ?? "Someone", long: racerName(view, idx) };
  } });

// The prize of a finish arrives in the racers' points a moment before the finish itself is called. It is held back until then.
const prizes = new Map();
function withoutPrizes(view, frame, next) {
  if (!frame.racers) return frame;
  // In the same way, what a power pays or copies can be there before the line that names the power: it waits for it.
  if (next?.kind === "power" && state.shown.length && (POINT_POWERS[next.source] || next.source === "MushGlobsterMash")) {
    frame = { ...frame, racers: frame.racers.map((racer) => {
      const was = state.shown.find((entry) => entry.idx === racer.idx);
      if (!was) return racer;
      const own = frame.kind === "finish" && frame.racer === racer.idx;
      return { ...racer, points: POINT_POWERS[next.source] && !own ? was.points : racer.points, has: racer.idx === next.racer ? was.has : racer.has };
    }) };
  }
  if (frame.kind === "finish") prizes.delete(frame.racer);
  else if (frame.kind === "race_over" || frame.kind === "start") prizes.clear();
  else for (const racer of frame.racers) {
    const was = state.shown.find((entry) => entry.idx === racer.idx), prize = view.race.rewards[racer.place - 1];
    if (!racer.place || !was || was.place || racer.points - was.points < prize) continue;
    // After the Encore card the winner takes both prizes, and the runner-up arrives with nothing.
    const both = view.race.rewards[0] + view.race.rewards[1];
    const empty = racer.place === 1 && frame.racers.some((other) => other.place === 2 && other.points === state.shown.find((entry) => entry.idx === other.idx)?.points);
    state.bothPrizes = empty && racer.points - was.points >= both;
    prizes.set(racer.idx, state.bothPrizes ? both : prize);
  }
  return prizes.size ? { ...frame, racers: frame.racers.map((racer) => (prizes.has(racer.idx) ? { ...racer, points: racer.points - prizes.get(racer.idx) } : racer)) } : frame;
}

/** What a frame changes about the track and the table before anything moves. */
function arrange(view, frame) {
  const svg = app.querySelector(".board");
  if (frame.kind === "wildcard") state.wildcardWaiting = false;
  if (frame.board || frame.kind === "wildcard") {
    if (frame.board) state.board = frame.board;
    if (svg) drawTiles(svg, view.race, state.board, state.wildcardWaiting);
  }
  if (frame.lineup) {
    state.lineup = { race: view.race.number, seats: frame.lineup };
    view.lineup = frame.lineup;
    renderLineup(view);
    // A swapped or traded racer on stage is shown as it is now.
    if (onStage()?.kind === "racer") starTurn(view, onStage().idx);
  }
}

// --- skipping ahead ------------------------------------------------------------------------------
/** Once every racer of the only person still in the game is out, there is nothing left to decide: the rest can be skipped.
    With friends that means everyone else has left for good. Someone who only lost the connection still counts. */
function canSkip(view, racers) {
  const alone = !room.role || (room.role === "host" && room.players.every((player, seat) => seat === room.you || player.gone));
  const mine = view.lineup.filter((seat) => isMe({ id: seat.player })).map((seat) => racers.find((racer) => racer.idx === seat.idx));
  return alone && !view.pending?.mine && mine.length > 0 && mine.every((racer) => racer?.out) && !racers.every((racer) => racer.out || racer.place);
}
function offerSkip(view, racers) {
  const offered = document.getElementById("skip"), can = !state.skipping && canSkip(view, racers);
  if (!can) offered?.remove();
  else if (!offered) app.querySelector(".console")?.insertAdjacentHTML("afterend", `<button class="chip-button skip-ahead" id="skip" data-action="skip">Skip to the results »</button>`);
}
/** The rest of the race, as the rules played it, in a second and a half. Nothing is made up: every frame is taken in. */
async function skipAhead(view, frames) {
  const over = frames.some((frame) => frame.kind === "race_over");
  clearAct(); clearStage(); closeTray();
  state.roll = null; state.lastPower = null; state.thrown = null;
  const racing = frames.map((frame) => frame.racers?.filter((racer) => !racer.out && !racer.place).sort((a, b) => b.pos - a.pos)[0]?.idx).find((idx) => idx != null);
  const said = (share) => ({ upper: "Fast forward »", headline: share === 1 ? "Across the line!" : "Lap it up!", detail: share === 1 ? "The race is over!" : "The remaining racers race to the finish." });
  const shown = racing != null && showMoment({ ...said(0), first: acts.cardOf(view, racing) });
  say(`<p class="status skipping">Skipping to the results… <b>0%</b></p>`);
  if (shown) shown.querySelector(".duet").insertAdjacentHTML("beforeend", `<strong class="act-clock">0%</strong>`);
  let taken = 0;
  const take = (until) => {
    for (; taken < until; taken += 1) {
      const frame = frames[taken];
      arrange(view, frame);
      if (frame.board) state.beastAt = frame.board.beast ?? null;
      if (frame.kind === "beast") state.beastAt = frame.away ? null : frame.to;
      if (frame.kind === "turn") state.turn = frame.racer;
      if (frame.racers) state.shown = frame.racers;
      if (frame.kind !== "dice" || frame.text) addLog(frame.text);
    }
    draw(view, state.shown, state.turn);
    renderLineup(view);
  };
  const svg = app.querySelector(".board");
  const speed = pace();   // the skip has its own clock: the same length at every game speed
  await timeline(svg, 1550 / speed, (_, share) => {
    take(share === 1 ? frames.length : Math.floor(share * frames.length));
    const percent = `${Math.floor(share * (over ? 100 : 90))}%`;
    for (const clock of document.querySelectorAll(".skipping b, .act-clock")) clock.textContent = percent;
    if (share === 1 && over) actWords(said(1));
  });
  if (reducedMotion.matches) take(frames.length);
  if (over) { await sleep(300); prizes.clear(); state.skippedAt = Date.now(); state.skipping = false; clearAct(); }
}

/** Everyone as the frame leaves them: settled on the board, back on their feet, and in the list of racers. */
function settle(view, frame, before) {
  offerSkip(view, frame.racers);
  const svg = app.querySelector(".board");
  state.shown = frame.racers;
  draw(view, frame.racers, state.turn);
  const risen = frame.racers.filter((racer) => !racer.tripped && racer.pos != null && before.find((entry) => entry.idx === racer.idx)?.tripped);
  if (risen.length) cue(view, "get-up");
  if (svg) for (const racer of risen) getUp(svg, racer.idx, pace());
  renderLineup(view);
  tellLasting(view, frame.racers);
  if (onStage()?.kind === "racer") showNow(stageSeat(view, onStage().idx)?.now ?? null);
}

/** One power with everything it did: the frames that name it, move, trip and pay belong to the same moment. */
async function playPower(view, frames, rest) {
  const before = state.shown;
  for (const frame of frames) {
    arrange(view, frame);
    if (frame.board) state.beastAt = frame.board.beast ?? null;
    if (frame.kind === "out" || frame.kind === "skip") { addLog(frame.text); personalNote(view, frame); }
  }
  await acts.playCue(view, frames, rest);
  // What needs the board to itself comes after: a racer leaving the race, a fall, a new face, the steed changing hands.
  for (const frame of frames.filter((each) => each.kind === "out")) await playMishap(view, frame, state.shown);
  const last = frames.at(-1), stood = state.shown;
  await playMishap(view, { ...last, kind: "power" }, stood);
  settle(view, last, before);
  await acts.playCopies(view, before, last.racers, last.racer);
  await holdNews();
}

async function playFrame(view, frame, rest = []) {
  const before = state.shown;
  pointAt(app.querySelector(".board"), null);   // the turn goes on, also when it was played for you
  if (frame.kind === "start") { startNews(); state.cardsUp = []; }
  else if (news.empty) startNews(before.length ? before : frame.racers);
  arrange(view, frame);
  if (frame.kind === "beast") return playBeast(view, frame);
  // The loose beast stands where the board last put it (its card appearing, the track being mirrored).
  if (frame.board) state.beastAt = frame.board.beast ?? null;
  if (frame.kind === "dice") return playDice(view, frame);
  if (frame.kind === "wildcard") {
    // A surprise card stops the race for a moment so there is time to read it.
    clearAct();
    state.shown = frame.racers;
    draw(view, frame.racers, state.turn);
    addLog(frame.text);
    state.cardsUp = [...(state.cardsUp ?? []), frame.title].filter(Boolean);
    await showWildcard(frame);
    return;
  }
  if (["turn", "start", "race_over", "trade", "recast", "countdown"].includes(frame.kind)) clearAct();
  if (frame.kind === "turn") {
    state.turn = frame.racer; state.roll = null; state.thrown = null; state.reroll = null; state.rolled = null; state.lastMover = null; state.lastUse = null; state.close = null;
    // A new turn starts with a clean die, so a question never sits beside the previous racer's number.
    closeTray();
    setDie(infieldDie(), null);
    document.getElementById("die")?.classList.remove("void");
    clearOver("cameo");
    starTurn(view, frame.racer);
  }
  if (!["move", "state", "warp"].includes(frame.kind)) state.lastPower = null;
  if (frame.kind === "roll") {
    const tray = state.tray?.roller === frame.racer ? state.tray : null;
    if (tray?.kind === "six" && frame.die != null && frame.move !== 0) {
      // Show which of the six dice was taken.
      markTray((die) => die.value === frame.die, "Picked");
      say(`<p class="status">${esc(racerName(view, frame.racer))} takes the ${frame.die}s and moves ${frame.move}.</p>${trayHtml(view)}`);
    } else if (tray?.kind === "run" && !tray.bust) {
      say(`<p class="status">${esc(racerName(view, frame.racer))} stops on ${frame.dice.join(" + ")} and moves ${frame.move}.</p>${trayHtml(view)}`);
    } else if (tray) {
      say(`<p class="status">${esc(frame.text)}</p>${trayHtml(view)}`);
    } else {
      say(`<p class="status">${esc(frame.text)}</p>`);
      if (frame.die != null && state.thrown?.racer !== frame.racer) {
        // No throw was sent ahead of this roll, so tumble the die now.
        clearAct();
        stageRoll();
        await throwDice([infieldDie()], [frame.die], rolling(view));
      }
    }
    state.thrown = null;
    state.rolled = { die: frame.die, move: frame.move };
    // The number rides above the racer and counts down as it moves.
    const bonus = frame.die == null ? 0 : frame.move - frame.die;
    state.roll = { racer: frame.racer, left: frame.move, text: bonus ? `${frame.die}${bonus > 0 ? "+" : "−"}${Math.abs(bonus)}` : String(frame.move) };
  }
  const was = (racer) => before.find((entry) => entry.idx === racer.idx);
  const went = frame.racers.find((racer) => racer.idx === frame.racer), from = went && was(went);
  const travels = before.length && from && went.pos != null && from.pos != null && went.pos !== from.pos;
  const arrived = Boolean(travels && frame.kind === "move");
  if (arrived) {
    await acts.playMove(view, frame, before);
    state.lastMover = frame.racer;
    if (state.close?.idx === frame.racer && !["warp", "trip"].includes(rest[0]?.kind) && rest[0]?.kind !== "state") await nearMiss(view, frame.racers);
  }
  else if (frame.kind === "warp" && before.length) { await acts.playWarp(view, frame, before); if (travels) state.lastMover = frame.racer; }
  // Points wait for their own moment: until then everyone shows the score they had.
  const scored = frame.kind === "finish" ? [] : acts.changes(before, frame.racers);
  const trades = frame.kind === "trade" || !before.length;
  const standing = { ...frame, racers: scored.length && !trades ? acts.unscored(frame.racers, before) : frame.racers };
  if (frame.kind === "trip") showMoment({ upper: acts.who(view, frame.racer), headline: "Tripped!", detail: `${acts.nameOf(view, frame.racer)} trips and gets back up next turn.`, first: acts.cardOf(view, frame.racer) });
  else if (frame.kind === "out" && !state.chomped.has(frame.racer)) showMoment({ upper: acts.who(view, frame.racer), headline: "Out!", detail: `${acts.nameOf(view, frame.racer)} is out of the race.`, first: acts.cardOf(view, frame.racer) });
  await playMishap(view, standing, before, arrived);
  if (frame.kind === "finish") {
    const winner = stageSeat(view, frame.racer);
    addLog(frame.text);
    say(`<p class="status finish">${esc(frame.text)}</p>`);
    if (winner && !centerAnimated()) banner({ text: `${winner.name} finishes ${frame.place === 1 ? "1st" : "2nd"}!`, kind: "finish", card: winner.card, colour: winner.colour }, 1900 * pace());
    await acts.playFinish(view, frame, before);
    settle(view, frame, before);
    return;
  }
  settle(view, standing, before);
  if (scored.length && !trades) { await acts.playPoints(view, before, frame.racers, onStar(view, scored, frame.racers)); settle(view, frame, frame.racers); }
  if (frame.kind === "move" || frame.kind === "state") {
    await acts.playCopies(view, before, frame.racers);
    await holdNews();
    if (!scored.length) await wait(arrived ? 60 : 200);
    return;
  }
  addLog(frame.text);
  personalNote(view, frame);
  if (frame.kind === "race_over") { state.roll = null; return; }
  if (frame.kind !== "roll") say(`<p class="status ${frame.kind}">${esc(frame.text)}</p>`);
  if (frame.kind === "trade") tellLasting(view, frame.racers, tradeLines([frame.racer, frame.target].map((idx) => { const seat = view.lineup.find((entry) => entry.idx === idx), player = view.players[seat.player]; return { player: isMe(player) && !view.friends ? "You" : player.name, card: seat.card }; }), lastingWords(view)));
  if (frame.kind === "recast") tellLasting(view, frame.racers, [recastLine(frame.racer, acts.cardOf(view, frame.racer), lastingWords(view))]);
  if (frame.kind === "start") { cue(view, "race-start"); await acts.playCopies(view, before, frame.racers); }
  else if (frame.kind === "recast") {
    cue(view, "costume");
    showMoment({ upper: acts.who(view, frame.racer), headline: "Costume Change", detail: frame.text, first: acts.cardOf(view, frame.racer) });
  }
  else if (frame.kind === "countdown") {
    cue(view, "last-round");
    banner({ text: frame.left === 1 ? "Last round!" : `${frame.left} rounds left!`, kind: "countdown" }, 2400 * pace());
  }
  await wait(["trade", "countdown"].includes(frame.kind) ? 1400 : frame.kind === "recast" ? 1000 : frame.kind === "turn" ? 200 : frame.kind === "warp" ? 120
    // Everyone else skipping for the same reason is one pause, not one for each.
    : frame.kind === "skip" && rest[0]?.kind === "skip" ? 110 : 500);
  await holdNews();
}
/** Points picked up where a star lies, told apart from points a power gives. */
function onStar(view, scored, racers) {
  const tiles = state.board?.tiles ?? view.race.tiles;
  return scored.every(({ idx, by }) => by > 0 && tiles[racers.find((racer) => racer.idx === idx)?.pos]?.kind === "star");
}

/** A surprise card that asks a question keeps its card on screen, with the racers to choose between as full cards. */
function showWildcardChoice(pending, seat) {
  if (document.querySelector(".wild-choice")) return;
  const card = pending.wildcard;
  const drawn = pending.options.find((option) => option.card);
  const keep = pending.options.find((option) => option.id === "pass");
  const pick = (id, answer, label, caption) => `<div class="wild-option"><small>${esc(caption)}</small>
    ${cardHtml(id, { tag: "button", extra: "wild-pick" }).replace("<button ", `<button data-decision="${esc(answer)}" aria-label="${esc(label)}" `)}
    <button class="big-button" data-decision="${esc(answer)}">${esc(label)}</button></div>`;
  const choice = document.createElement("div");
  choice.className = "wild-choice";
  choice.setAttribute("role", "dialog");
  choice.setAttribute("aria-modal", "true");
  choice.setAttribute("aria-label", card.title);
  choice.innerHTML = `<div class="wild-choice-box">
    <header><img src="assets/wildcards/${esc(card.art)}.webp" alt="" /><div><small>Surprise card</small><h2>${esc(card.title)}</h2><p>${esc(card.rule)}</p></div></header>
    <div class="wild-options">${pick(drawn.card, drawn.id, `Swap for ${drawn.label}`, "You drew")}
      <span class="wild-or" aria-hidden="true">or</span>
      ${pick(seat.card, keep.id, `Keep ${state.cast[seat.card].name}`, "Racing now")}</div></div>`;
  app.appendChild(choice);
  say(`<p class="status"><b>Surprise card: ${esc(card.title)}</b><br />${esc(pending.note)}</p>`);
  fitCards();
  choice.querySelector(".big-button").focus();
}

function showPending(view) {
  const pending = view.pending;
  // The arrow shows which racer is yours only while the game waits for your roll (or for the question that replaces it).
  const yourRoll = pending && pending.mine !== false && !state.acting && (pending.type === "roll" || (pending.type === "decision" && pending.opens_turn));
  pointAt(app.querySelector(".board"), yourRoll ? pending.racer : null);
  if (!pending) return callOver();
  clearAct();   // the stage shows whose turn or question it is
  if (pending.mine === false && pending.type !== "continue") {
    // Someone else's turn or question. Its details are theirs alone; this says who is deciding what, about whom.
    callOver();
    const line = waitingLine(view, pending);
    const late = waitedLong(`${pending.type}-${pending.player}-${pending.racer}-${view.frameCount}`);
    const key = `${pending.type}-${pending.player}-${pending.racer}-${view.frameCount}-${late}`;
    if (app.querySelector("#prompt .waiting")?.dataset.key === key) return;
    state.tray = state.tray?.kind === "run" ? state.tray : null;
    const name = view.players[pending.player]?.name ?? "them";
    return say(`<p class="status waiting${line.aimed ? " aimed" : ""}" data-key="${key}">${esc(line.text)}</p>${late ? `<button class="chip-button" data-action="play-for" data-seat="${pending.player}">Play for ${esc(name)}</button>` : ""}`);
  }
  if (view.friends && pending.type !== "continue") yourCall(view, pending);
  else { callOver(); if (pending.type !== "continue") askedAlone(view, pending); }
  if (pending.type === "roll") {
    // Roll is asked before the turn is announced: the racer takes the stage as the button appears.
    if (pending.racer != null && state.turn !== pending.racer) {
      state.turn = pending.racer;
      clearOver("cameo");
      renderLineup(view);
      draw(view, state.shown, state.turn);
    }
    if (pending.racer != null) starTurn(view, pending.racer);
    say(`<p class="status">Your turn${pending.tripped ? ". You tripped, so you get back up instead of moving" : ""}.</p><button class="big-button" data-action="roll">${lettered(pending.tripped ? "Get up" : "Roll")}</button>`);
  } else if (pending.type === "decision") {
    // A poll can return the same unanswered choice. Preserve its focus and animation. Another question takes its
    // place: an answer on its way can cross with a poll, which then brings the answered question back for a moment.
    const question = `${view.frameCount} ${JSON.stringify(pending)}`;
    if (app.querySelector("#prompt .choices, .wild-choice") && state.question === question) return;
    state.question = question;
    document.querySelector(".wild-choice")?.remove();
    const seat = view.lineup.find((entry) => entry.idx === pending.racer);
    // A borrowed power is explained with the card it came from, not the card of the racer using it.
    // (No card is sent as null, and "null" is a racer id, so pick the id before looking it up.)
    const racer = state.cast[pending.card ?? seat.card] ?? state.cast[seat.card];
    // A question about several dice keeps them on show, and the dice that can be picked are buttons too.
    const several = pending.dice?.filter((die) => !die.void).length > 1;
    if (several && !state.tray) openTray("six", pending.dice, pending.racer);
    else if (!several && state.tray?.kind !== "run") state.tray = null;
    let choices = null;
    let wording = (option) => option.label;
    if (pending.power === "MrDiceGuyMore") {
      choices = Object.fromEntries(pending.options.filter((option) => /^[1-6]$/.test(option.label)).map((option) => [option.label, option.id]));
      if (state.tray) markTray((die) => String(die.value) in choices);
      wording = (option) => (/^[1-6]$/.test(option.label) ? `Move ${option.label}` : option.label);
    } else if (pending.power === "LongLegs" && pending.opens_turn) {
      wording = (option) => (option.id === "yes" ? "Move 5" : "Roll the die");
    } else if (pending.power === "CheatahSleightOfPaw") {
      wording = (option) => (/^[1-6]$/.test(option.label) ? `Set ${option.label}` : pending.opens_turn ? "Roll the die" : option.label);
    } else if (pending.power === "CardSharkGuess") {
      wording = (option) => `Guess ${option.label}`;
    } else if (pending.power === "DuelistDuel") {
      wording = (option) => (option.label === "Pass" ? "Not now" : option.label);
    } else if (pending.power === "ShowOffGuysWatch") {
      wording = (option) => (option.id === "yes" ? "Roll again" : "Stop and move");
    }
    if (pending.wildcard) return showWildcardChoice(pending, seat);
    const outOfTurn = view.friends && (pending.about != null || pending.racer !== state.turn);
    say(`<p class="status">${outOfTurn ? `<b class="your-call">Your call, ${esc(view.players[view.you].name)}.</b> ` : ""}<b>${esc(racer.name)}: ${esc(racer.power)}</b><br />${esc(racer.summary)}${pending.note ? `<br /><b class="note">${esc(pending.note)}</b>` : ""}</p>
      ${trayHtml(view, choices)}
      <div class="choices">${pending.options.map((option) => `<button class="choice" data-decision="${esc(option.id)}">${option.card ? portrait(option.card) : ""}${esc(wording(option))}</button>`).join("")}</div>`);
  } else if (pending.type === "continue") {
    showPodium(view);
  }
}

/** Why the second step is empty, in words that match what happened in this race. */
function vacantNote(race, rows) {
  const out = rows.filter((row) => row.out);
  const finishers = rows.filter((row) => row.place).length;
  const ending = finishers ? "Nobody finished second." : "Nobody finished this race.";
  if (!out.length) return ending;
  const everyoneElse = finishers === 1 && out.length === rows.length - 1 && out.length > 1;
  const count = everyoneElse ? `all ${out.length} other racers` : out.length === 1 ? "1 racer" : `${out.length} racers`;
  const kinds = new Set(out.map((row) => row.outBy?.kind ?? "unknown"));
  const knockouts = ["Loose Beast", "Trapdoor", "Speed Trap"].filter((title) => race.wildcards?.includes(title));
  const names = new Set(out.map((row) => row.outBy?.name));
  let cause = "";
  if (kinds.size === 1 && kinds.has("wildcard")) cause = knockouts.length === 1 ? `The ${knockouts[0]} card` : "The surprise cards";
  else if (kinds.size === 1 && kinds.has("racer") && names.size === 1) cause = [...names][0];
  return `${cause ? `${cause} knocked out ${count}` : `${count[0].toUpperCase()}${count.slice(1)} ${out.length === 1 && !everyoneElse ? "was" : "were"} knocked out`}. ${ending}`;
}

function showPodium(view) {
  const race = view.history.at(-1);
  if (!race || document.querySelector(".podium")) return;
  countMatch(view, state.cast);
  // Places come from the race results. Who is out and where everyone stopped come with them too,
  // so a reload shows the same screen; the live pieces are only a fallback for older saves.
  const rows = race.results.map((result) => {
    const seat = view.lineup.find((entry) => entry.player === result.player);
    const live = state.shown.find((entry) => entry.idx === (result.idx ?? seat?.idx));
    return { ...result, out: result.out ?? Boolean(live?.out), pos: result.pos ?? live?.pos ?? null };
  });
  const rank = (row) => (row.place ? row.place : row.out ? 3 : 4);
  rows.sort((a, b) => rank(a) - rank(b) || (b.pos ?? 0) - (a.pos ?? 0));
  const first = rows.find((row) => row.place === 1), second = rows.find((row) => row.place === 2);
  const gone = rows.filter((row) => row.out && !row.place);
  const awards = (row) => {
    const list = [];
    if (row.placing) list.push(`<em>${chip(row.place === 1 ? "gold" : "silver", row.placing)}${row.place === 1 ? "1st place" : "2nd place"} +${row.placing}</em>`);
    if (row.bonus) list.push(`<em>${chip("bonus", Math.abs(row.bonus))}${row.bonus > 0 ? "Bonus" : "Penalty"} ${row.bonus > 0 ? "+" : "−"}${Math.abs(row.bonus)}</em>`);
    return list.join("") || '<em class="none">No points</em>';
  };
  const overlay = document.createElement("div");
  overlay.className = "podium";
  overlay.innerHTML = `<div class="podium-card"><h2>Race ${race.race}: ${esc(race.title)}</h2>
    <div class="artwork"><div class="display-art${gone.length ? "" : " solo"}">
      <div class="stage"><div class="first">${first ? `${portrait(first.card)}<b>1st</b>` : ""}</div><div class="second">${second ? `${portrait(second.card)}<b>2nd</b>` : ""}</div></div>
      ${gone.length ? `<div class="grave"><strong>Out</strong><div>${gone.map((row) => portrait(row.card)).join("")}</div></div>` : ""}</div>
      ${race.called ? "<p>Nobody could reach the finish, so the race was called. Places went to the racers furthest along.</p>" : second ? "" : `<p>${esc(vacantNote(race, rows))}</p>`}</div>
    <div class="podium-steps">${rows.map((row) => {
      const player = view.players.find((entry) => entry.id === row.player);
      const where = row.place ? (race.called && row.pos != null ? ` · Space ${row.pos}` : "") : row.out ? " · <b>Out</b>" : row.pos != null ? ` · Space ${row.pos}` : "";
      return `<div tabindex="0" class="podium-step ${row.place ? `place-${row.place}` : "unplaced"}${row.out && !row.place ? " eliminated" : ""}" style="--c:${PLAYER_COLORS[row.player]}">${portrait(row.card, { face: true })}
        <strong>${esc(state.cast[row.card].name)}</strong><small>${esc(player.name)}${isMe(player) ? " (you)" : ""}${where}</small>
        <span class="podium-points">${awards(row)}</span></div>`;
    }).join("")}</div>
    <button class="big-button" data-action="continue" hidden${view.pending?.mine === false ? " disabled" : ""}>${view.pending?.mine === false ? `Waiting for ${esc(view.players[view.pending.player]?.name ?? "the host")}…` : view.race.number < view.race.of ? lettered("Next race") : lettered("Final scores")}</button></div>`;
  document.querySelector("main.race").appendChild(overlay);
  say("");
  presentRace(overlay, view);
}

/** The per-race sequence: title, podium, 2nd then 1st popping up, the graveyard, everyone else, the button. */
function presentRace(overlay, view) {
  const card = overlay.querySelector(".podium-card"), list = card.querySelector(".podium-steps"), button = card.querySelector("button");
  if (reducedMotion.matches) { button.hidden = false; return; }
  const animations = [], timers = [];
  const move = (element, frames, delay, duration) => {
    if (!element) return null;
    const animation = element.animate(frames, { duration, delay, fill: "backwards", easing: "ease-out" });
    animations.push(animation);
    return animation;
  };
  const score = (row, time, sound) => {
    move(row, [{ opacity: 0, transform: "translateX(20px)" }, { opacity: 1, transform: "none" }], time, 310);
    if (sound && row?.querySelector(".podium-points em:not(.none)")) timers.push(setTimeout(cue, time, view, "point"));
  };
  move(card.querySelector(".stage"), [{ opacity: 0, transform: "translateY(42px)" }, { opacity: 1, transform: "translateY(-4px)", offset: 0.8 }, { opacity: 1, transform: "none" }], 460, 430);
  let time = 1020;
  for (const [side, place] of [["second", 2], ["first", 1]]) {
    const actor = card.querySelector(`.stage .${side} svg`);
    if (!actor) continue; // an empty step adds no pause
    move(actor, [{ translate: "0 115%" }, { translate: "0 -9%", offset: 0.63 }, { translate: "0 2%", offset: 0.84 }, { translate: "0 0" }], time, 500);
    timers.push(setTimeout(cue, time, view, "podium"));
    move(card.querySelector(`.stage .${side} b`), [{ opacity: 0 }, { opacity: 1 }], time + 200, 200);
    score(list.querySelector(`.place-${place}`), time + 85, true);
    time += 640;
  }
  const grave = card.querySelector(".grave");
  if (grave) {
    move(grave, [{ clipPath: "inset(0 0 100% 0)", translate: "0 100%" }, { clipPath: "inset(0)", translate: "0 -3%", offset: 0.82 }, { clipPath: "inset(0)", translate: "0 0" }], time, 470);
    for (const row of list.querySelectorAll(".eliminated")) score(row, time + 70, false);
    timers.push(setTimeout(cue, time, view, "grave"));
    time += 560;
  }
  for (const row of list.querySelectorAll(".unplaced:not(.eliminated)")) { score(row, time, false); time += 120; }
  move(card.querySelector(".artwork p"), [{ opacity: 0 }, { opacity: 1 }], time - 220, 240);
  const last = move(list, [{ opacity: 1 }, { opacity: 1 }], time + 200, 1);
  const skip = () => { timers.forEach(clearTimeout); for (const animation of animations) animation.finish(); };
  last.onfinish = () => {
    if (!card.isConnected) return;
    button.hidden = false;
    if (skipReveal === skip) skipReveal = null;
  };
  skipReveal = skip;
}

async function sync() {
  clearTimeout(state.timer);
  if (!state.view || state.playing) return;
  let view;
  const asked = state.view;
  try {
    view = await api(`/api/match/${state.view.id}?since=${state.played}`);
    if (state.view !== asked) return; // the match was left while the answer was on its way
  } catch (error) {
    if (state.view !== asked) return;
    // A friend's device keeps trying while the room is open: it reconnects by itself, and says so if it gives up.
    // The same goes for a request that was on its way when the game moved to another device.
    if (room.role === "guest" || error.offline) { state.timer = setTimeout(sync, 1000); return; }
    // A request can get lost, or be cut off because this page is closing. Only a server that stays away ends the
    // game: a host who reloads must not close the room on the way out.
    state.lost = error.unreachable ? (state.lost ?? 0) + 1 : 0;
    if (state.lost > 0 && state.lost < 5) { state.timer = setTimeout(sync, 1000); return; }
    state.lost = 0;
    state.error = error.message;
    state.view = null;
    if (room.role) leaveRoom();
    return renderMenu();
  }
  state.lost = 0;
  // Racers can change hands mid-race. The screen follows the trades it has shown so far, not the ones still to come.
  if (state.lineup?.race === view.race.number && view.status !== "select") view.lineup = state.lineup.seats;
  state.view = view;
  if (room.role === "host") roomBetweenRaces(view.status === "select");
  if (room.role) queueMicrotask(markAuto);
  if (view.status === "error") { state.error = `The game hit a problem: ${view.error}`; state.view = null; if (room.role) leaveRoom(); else forgetSolo(); return renderMenu(); }
  if (view.status === "finished") { if (!room.role) forgetSolo(); return renderFinal(view); }
  if (view.status === "draft") {
    renderDraft(view);
  } else if (view.status === "select") {
    renderSelect(view);
  } else if (view.status === "racing" || view.status === "race_over") {
    // Nothing of a race is shown before its racers' pictures are here.
    state.playing = true;
    await picturesReady(picturesOf(view));
    state.playing = false;
    if (state.view !== view) return state.view ? sync() : undefined;   // left meanwhile, or another match was opened
    if (state.place) {
      // A resumed match: the board, the racers and the log are drawn as they stood.
      catchUp(view);
      renderRace(view);
      draw(view, state.shown, state.turn);
      paintLog();
      if (state.turn != null) starTurn(view, state.turn);
    } else if (state.screen !== `race-${view.race.number}`) renderRace(view);
    state.playing = true;
    for (let at = 0; at < view.frames.length;) {
      if (state.view !== view) break;
      const frame = view.frames[at];
      if (frame.seq < state.played) { at += 1; continue; }
      if (state.skipping) {
        await skipAhead(view, view.frames.slice(at));
        state.played = view.frames.at(-1).seq + 1;
        break;
      }
      if (frame.kind === "turn" && !room.role) keepPlace(view, frame);
      // A power and everything it did play as one moment; anything else plays by itself.
      const end = cueEnd(view.frames, at), group = view.frames.slice(at, end);
      // The rules may still be working: the rest of this moment can be in the next look, so it waits a little for it.
      if (end === view.frames.length && view.status === "racing" && !view.pending) {
        if (state.restOf !== frame.seq) { state.restOf = frame.seq; state.restSince = Date.now(); }
        if (Date.now() - state.restSince < 1200) break;
      }
      const power = group.some((each) => each.kind === "power") || group.some((each) => ["move", "warp", "trip"].includes(each.kind) && each.by != null);
      // A move that cannot be shown must not stop the game: it is skipped, and the next one goes on from there.
      try {
        const shown = group.map((each) => withoutPrizes(view, each, power ? null : view.frames[end]));
        if (power && state.shown.length) await playPower(view, shown, view.frames.slice(end)); else await playFrame(view, shown[0], view.frames.slice(end));
      } catch (error) { console.error("This move could not be shown:", error); if (group.at(-1).racers && state.view === view) { state.shown = group.at(-1).racers; draw(view, state.shown, state.turn); renderLineup(view); } }
      at = end;
      state.played = group.at(-1).seq + 1;
    }
    state.playing = false;
    if (state.view !== view) return;
    if (room.role === "host") { reportShown(state.played); view.inStep = inStep(view.frameCount); }
    if (state.skipping && view.pending?.mine && view.pending.type !== "continue") state.skipping = false;
    if (state.skipping) { state.timer = setTimeout(sync, 100); return; }
    offerSkip(view, state.shown);
    if (view.pending && state.played >= view.frameCount) {
      // With friends, a question waits until every connected screen has shown the move before it.
      const held = view.friends && view.pending.mine && view.pending.type !== "continue" && view.inStep === false;
      if (held) state.heldSince ??= Date.now(); else state.heldSince = null;
      if (held && Date.now() - state.heldSince < STEP_WAIT_MS) {
        if (!app.querySelector("#prompt .choices, #prompt [data-action='roll']")) say(`<p class="status waiting">Everyone's screen is catching up…</p>`);
        state.timer = setTimeout(sync, 250);
        return;
      }
      state.heldSince = null;
      showPending(view);
    }
  }
  state.timer = setTimeout(sync, view.status === "draft" ? 300 : view.pending?.mine === false ? 500 : view.pending ? 900 : 200);
}

async function act(type, value) {
  // One answer at a time: a second press before the first has landed must not answer the next question.
  if (!state.view || state.acting || document.getElementById("notice-layer")) return;   // a paused game takes no answers
  state.acting = true;
  pointAt(app.querySelector(".board"), null);
  if (type === "decision") document.querySelector(".wild-choice")?.remove();
  const buttons = [...app.querySelectorAll("#prompt button")];
  for (const button of buttons) button.disabled = true;
  try {
    await api(`/api/match/${state.view.id}/act`, { body: { type, value } });
    if (room.role === "host") roomChanged(); else if (!room.role) await keepSolo();
    if (type !== "select" && type !== "draft") say(`<p class="status">…</p>`);
  } catch (error) {
    addLog(error.message);
    for (const button of buttons) button.disabled = false;
  } finally {
    state.acting = false;
  }
  sync();
}

async function startMatch() {
  const input = document.getElementById("name");
  if (input) state.name = input.value.trim();
  store.set("rollandtroll-name", state.name);
  store.set("rollandtroll-opponents", String(state.opponents));
  store.set("rollandtroll-rounds", String(state.rounds));
  state.error = "";
  const hosting = room.role === "host";
  const friends = hosting ? friendNames() : [];
  try {
    state.view = await api("/api/match", { body: { name: (hosting ? room.players[0]?.name : state.name) || "Player", friends, opponents: hosting ? botCount(friends.length + 1) : cpuCount(), draft: state.draft, racers: state.racers, tracks: state.tracks, shuffled: state.shuffled, leftOut: hosting ? state.leftOut : [], rounds: state.rounds } });
    state.played = 0; state.shown = []; state.log = []; state.screen = ""; state.skipping = false; skipReveal = null;
    clearStage();
    if (hosting) roomPlaying(state.view.id); else { forgetSolo(); state.place = null; soloKeeps = true; keepSolo(); }
    sync();
  } catch (error) {
    state.error = error.message;
    if (hosting) renderLobby(); else renderMenu();
  }
}

// --- playing with friends: the lobby, joining by code, and what the room tells this screen -----------
const matchChoices = () => ({ opponents: state.bots ?? 0, draft: state.draft, racers: state.racers, tracks: state.tracks, shuffled: state.shuffled, leftOut: state.leftOut, rounds: state.rounds, idle: idleChoice() });

// How long someone whose game is open may sit on their turn before the game asks "Still there?" and then
// plays for them. The host picks it; 0 is no limit.
const IDLE_CHOICES = [1, 2, 5, 0];
const idleChoice = () => { const kept = Number(store.get("rollandtroll-idle", "2")); return IDLE_CHOICES.includes(kept) ? kept : 2; };
const idleWords = (minutes) => (minutes ? `${minutes} min` : "No limit");
const STILL_MS = 15000;
function idleLimit() {
  const test = ["localhost", "127.0.0.1"].includes(location.hostname) && Number(store.get("rollandtroll-test-idle", "0"));
  return test || (room.settings?.idle ?? 2) * 60000;
}
/** Runs every second while a friends match is open: has this device's player sat on their turn too long? */
function idleWatch() {
  if (!room.role || !state.call || state.idleOut || !idleLimit() || room.pause || room.link === "lost") { if (state.still && !state.idleOut) { state.still = null; renderNotice(); } return; }
  const now = Date.now();
  if (!state.still && now - state.call.at > idleLimit()) { state.still = { until: now + STILL_MS }; renderNotice(); }
  else if (state.still && now > state.still.until) { state.still = null; state.idleOut = true; setIdle(true); renderNotice(); }
}
setInterval(idleWatch, 1000);
/** Any tap or key shows that the player is there. */
function stirred() {
  if (state.call && !state.idleOut) { state.call.at = Date.now(); state.call.stirred = true; }
  if (state.still) { state.still = null; renderNotice(); }
}
// Pictures and links are not dragged out of the game (Firefox needs this said in script).
addEventListener("dragstart", (event) => { if (!event.target.closest?.("input, textarea")) event.preventDefault(); });
addEventListener("pointerdown", stirred, true);
addEventListener("keydown", stirred, true);
const inviteLink = () => `${location.origin}${location.pathname}?join=${room.code}`;

function toast(text) {
  let note = document.getElementById("toast");
  if (!note) {
    note = document.createElement("p");
    note.id = "toast";
    note.setAttribute("role", "status");
    document.body.append(note);
  }
  note.textContent = text;
  note.hidden = !text;
  clearTimeout(toast.timer);
  if (text && !toast.sticky) toast.timer = setTimeout(() => { note.hidden = true; }, 6000);
}

/** Stop showing a match without touching the room. */
function dropMatch() {
  hush();
  skipReveal = null;
  document.querySelector(".rainbow-wipe")?.remove();
  closeLayer(true);
  clearTimeout(state.timer);
  state.view = null;
  state.playing = false;
  callOver();
}

/** Take the name in the lobby's name box as this player's new name. An empty box keeps the old name. */
async function confirmRename() {
  const edit = state.renaming;
  if (!edit || edit.busy || state.screen !== "lobby") return;
  const name = (document.getElementById("rename")?.value ?? edit.value).trim();
  if (!name || name === room.players[room.you]?.name) { state.renaming = null; return renderLobby(); }
  Object.assign(edit, { value: name, busy: true, error: "" });
  const result = await renameMe(name);
  if (state.renaming !== edit) return;
  if (result.ok) {
    state.renaming = null;
    state.name = name;
    store.set("rollandtroll-name", name);
  } else Object.assign(edit, { busy: false, error: result.error, focused: true, caret: name.length });
  if (state.screen === "lobby") renderLobby();
}
document.addEventListener("keydown", (event) => {
  if (event.target.id !== "rename") return;
  if (event.key === "Enter") { event.preventDefault(); confirmRename(); }
  else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); state.renaming = null; renderLobby(); }
}, true);
// A click or a tab outside the box and its dice takes what is in the box.
document.addEventListener("focusout", (event) => {
  if (event.target.id !== "rename" || !state.renaming || state.redrawing) return;
  if (event.relatedTarget?.closest?.(".rename-box")) return;
  setTimeout(() => { if (state.renaming && !document.activeElement?.closest?.(".rename-box")) confirmRename(); }, 0);
});

// The invite link as a picture friends can scan. It is drawn on this device; nothing is sent anywhere.
let qrLoading = null;
function loadQr() {
  return qrLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("./vendor/qrcode-generator.js", import.meta.url).href;
    script.onload = () => resolve(window.qrcode);
    script.onerror = () => { qrLoading = null; reject(new Error("no QR code")); };
    document.head.append(script);
  });
}
async function drawQr() {
  const link = inviteLink();
  if (state.qr?.link !== link) {
    let make;
    try { make = await loadQr(); } catch { return; }   // the code and the link still work without the picture
    const code = make(0, "M");
    code.addData(link);
    code.make();
    const size = code.getModuleCount();
    let dots = "";
    for (let row = 0; row < size; row += 1) for (let column = 0; column < size; column += 1) if (code.isDark(row, column)) dots += `M${column} ${row}h1v1h-1z`;
    state.qr = { link, svg: `<svg viewBox="-4 -4 ${size + 8} ${size + 8}" shape-rendering="crispEdges" aria-hidden="true"><rect x="-4" y="-4" width="${size + 8}" height="${size + 8}" fill="#fff"/><path d="${dots}" fill="#1b1b2f"/></svg>` };
  }
  const box = document.getElementById("qr");
  if (box && room.role && inviteLink() === state.qr.link) box.innerHTML = state.qr.svg;
}

/** A web address that only breaks after a slash, never inside a word. */
const addressHtml = (address) => `<b class="address">${address.match(/[^/]+\/?/g).map((part) => `<span>${esc(part)}</span>`).join("<wbr>")}</b>`;

function renderLobby() {
  musicScene({ place: "menu" });
  state.screen = "lobby";
  roomLeftOut();
  const hosting = room.role === "host";
  const people = room.players;
  if (hosting) {
    // A friend who joins takes a computer player's seat (N, 2026-12-31): one computer player goes for each
    // friend who arrives. The host can add one again while there is room.
    const before = state.bots ?? 0;
    const arrived = Math.max(0, people.length - (state.lobbyPeople ?? people.length));
    state.lobbyPeople = people.length;
    state.bots = Math.max(0, Math.min(before - arrived, MAX_PLAYERS - people.length));
    if (state.bots !== before) shareSettings(matchChoices());
  }
  const choices = hosting ? matchChoices() : room.settings ?? matchChoices();
  const cpus = Math.max(0, Math.min(MAX_PLAYERS - people.length, MAX_BOTS, choices.opponents));
  const friends = people.length > 1;
  const setNames = { base: GAME_NAME, second: SECOND_SET_NAME, both: MIX_NAME };
  const trackNames = { base: "Sunny Sprint and Tangle Trail", second: "Wildcard Way and Portal Parade", both: "all four tracks" };
  const address = `${location.host}${location.pathname}`.replace(/\/$/, "");
  // Someone new in the list pops in, with a sound if effects are on.
  const seen = state.lobbyNames;
  const arrivedNow = (player, seat) => Boolean(seen) && seat !== room.you && seat >= seen.length;
  if (people.some(arrivedNow)) play("joined");
  state.lobbyNames = people.map((player) => player.name);
  // Your own name is a button: it turns into a box to type in, with the dice beside it. What is typed
  // survives a redraw (someone joining, a setting changing), and so does the place of the cursor.
  const edit = state.renaming;
  const box = document.getElementById("rename");
  if (edit && box) { edit.value = box.value; edit.caret = box.selectionStart; edit.focused = document.activeElement === box; }
  const PENCIL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-5L16.5 3.5a2.1 2.1 0 013 0l1 1a2.1 2.1 0 010 3L9 19z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
  const nameCell = (player, seat) => seat !== room.you ? `<strong>${esc(player.name)}</strong>`
    : edit ? `<span class="rename-box"><input id="rename" maxlength="24" aria-label="Your name" autocomplete="off" value="${esc(edit.value)}"${edit.busy ? " disabled" : ""} /><button type="button" class="dice-button" data-action="rename-dice" aria-label="Suggest another name" title="Suggest another name">${DIE_ICON}</button></span>`
    : `<strong><button type="button" class="name-button" data-action="rename" aria-label="${esc(player.name)}. Change your name" title="Change your name">${esc(player.name)}${PENCIL}</button></strong>`;
  const face = (player, seat) => player.face && state.cast[player.face]
    ? `<span class="lobby-face" style="--c:${PLAYER_COLORS[seat]}">${portrait(player.face, { face: true })}</span>` : `<i style="background:${PLAYER_COLORS[seat]}"></i>`;
  state.redrawing = true;
  app.innerHTML = `<main class="menu lobby${hosting ? " hosting" : ""}">
    <header class="menu-title"><p>Game code</p><h1 class="lobby-code" aria-label="${esc(room.code.split("").join(" "))}">${room.code.split("").map((letter) => `<i aria-hidden="true">${esc(letter)}</i>`).join("")}</h1></header>
    <section class="menu-panel">
      <div class="lobby-cols"><div class="lobby-col">
      <div class="lobby-invite"><div class="lobby-qr" id="qr" role="img" aria-label="QR code with the invite link">${state.qr?.link === inviteLink() ? state.qr.svg : ""}</div>
        <div class="lobby-invite-words"><p class="lobby-how">Friends scan this, or open ${addressHtml(address)} on their own phone, tablet or computer, choose <b>Join with a code</b> and type <b>${esc(room.code)}</b>.</p>
        <div class="menu-row"><button class="chip-button" data-action="copy-link">Copy invite link</button>${navigator.share ? `<button class="chip-button" data-action="share-link">Share…</button>` : ""}</div></div></div>
      <h2 class="lobby-head">Players <small>${people.length + cpus} of ${MAX_PLAYERS}</small></h2>
      <ol class="lobby-players">${people.map((player, seat) => `<li class="${arrivedNow(player, seat) ? "joined" : ""}">${face(player, seat)}${nameCell(player, seat)}<small>${[seat === room.you ? "you" : "", player.host ? "host" : ""].filter(Boolean).join(", ")}</small>${seat === room.you && !edit ? `<button class="chip-button remove-button" data-action="face-pick">${player.face ? "Change face" : "Pick a face"}</button>` : ""}${hosting && seat ? `<button class="chip-button remove-button" data-action="remove-ask" data-seat="${seat}" aria-label="Remove ${esc(player.name)}">Remove</button>` : ""}</li>`).join("")}
        ${Array.from({ length: cpus }, (_, n) => `<li class="cpu"><i style="background:${PLAYER_COLORS[people.length + n]}"></i><strong>Computer player</strong></li>`).join("")}
        ${people.length + cpus < MAX_PLAYERS ? `<li class="open"><i></i><strong>Waiting for friends…</strong></li>` : ""}</ol>
      ${edit?.error ? `<p class="error rename-error" role="alert">${esc(edit.error)}</p>` : ""}
      </div><div class="lobby-col">
      ${hosting ? `<div class="lobby-fields">${setupFields(people.length)}</div>
        <section class="leave-out" aria-label="Racers left out">${leaveOutHtml()}</section>
        <div class="friends-row idle-row"><span>Time to answer<small class="field-note"> After that the game asks "Still there?" and then plays for that player until they are back.</small></span>
          <div class="stepper"><button data-action="idle-limit" aria-label="Time to answer: ${idleWords(idleChoice())}. Change">${idleWords(idleChoice())}</button></div></div>
        <button class="big-button" data-action="start"${friends ? "" : " disabled"}>Start the game</button>
        <p class="field-note lobby-warning">${friends ? "" : "The game can start once a friend has joined. To play against the computer alone, use Play on the main menu. "}The game runs on this device, so keep this page open and the screen on. If you drop out during a game, another player's device takes over. If none is ready, the game is saved here and waits for you.</p>`
      : `<p class="lobby-how">${esc(setNames[choices.racers])} racers on ${esc(trackNames[choices.tracks])}${choices.shuffled ? ", with shuffled boards" : ""}. ${choices.draft ? "You draft your racers." : "Racers are dealt."} A race is called after ${Number(choices.rounds) || state.rounds} rounds. Time to answer: ${esc(idleWords(choices.idle)).toLowerCase()}.</p>
        <section class="leave-out" aria-label="Racers left out">${leaveOutHtml()}</section>
        <p class="status waiting">Waiting for ${esc(people[0]?.name ?? "the host")} to start the game…</p>`}
      </div></div>
      ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ""}
      <div class="menu-row"><button class="chip-button" data-action="help">How to play</button><button class="chip-button" data-action="menu">${hosting ? "Close the room" : "Leave"}</button></div>
    </section><div class="chat-home lobby-chat" id="chat-home"></div></main>`;
  state.redrawing = false;
  drawQr();
  const typing = document.getElementById("rename");
  if (typing && edit && edit.focused !== false && !edit.busy) { typing.focus(); const at = edit.caret ?? typing.value.length; typing.setSelectionRange(at, at); }
}

// --- a match played alone is kept on this device, so a refresh or a closed page does not lose it --------
// What is kept is small: how the match was set up and every choice since. The dice are seeded, so the engine
// plays that back to the same point. The place is the turn the screen had reached, with the race log up to it.
const SOLO_KEY = "rollandtroll-solo", SOLO_PLACE_KEY = "rollandtroll-solo-place";
let soloKeeps = true;

function savedSolo() {
  if (room.role) return null;
  try {
    const kept = JSON.parse(localStorage.getItem(SOLO_KEY));
    if (kept?.v === 1 && kept.match && Array.isArray(kept.match.log)) return kept;
  } catch { /* nothing kept */ }
  return null;
}
function forgetSolo() {
  try { localStorage.removeItem(SOLO_KEY); localStorage.removeItem(SOLO_PLACE_KEY); } catch { /* nothing kept */ }
}
/** Keep the match as it stands now. Called after every choice; a finished match is not kept. */
async function keepSolo() {
  const view = state.view;
  if (room.role || !view?.id || !soloKeeps) return;
  try {
    const match = await api(`/api/match/${view.id}/save`);
    if (state.view?.id !== view.id) return;   // the match was left meanwhile
    store.set(SOLO_KEY, JSON.stringify({ v: 1, at: Date.now(), match, races: view.race?.of ?? 4, hand: view.draft?.size ?? 4 }));
  } catch { soloKeeps = false; /* this engine does not save matches: play goes on as before */ }
}
function keepPlace(view, frame) {
  store.set(SOLO_PLACE_KEY, JSON.stringify({ id: view.id, race: view.race.number, turn: frame.seq, log: state.log }));
}
function savedPlace(view) {
  try {
    const place = JSON.parse(localStorage.getItem(SOLO_PLACE_KEY));
    if (place?.id === view.id && place.race === view.race.number && Array.isArray(place.log)) return place;
  } catch { /* nothing kept: the race is shown from its start */ }
  return null;
}
/** Where the saved match stands, for the menu: the race it is in, out of how many. */
function soloProgress({ match, races, hand }) {
  const done = match.log.filter(([kind]) => kind === "continue").length;
  const rivals = Number(match.opponents) || 0;
  const against = `against ${rivals} computer ${rivals === 1 ? "player" : "players"}`;
  const picking = match.draft && match.log.filter(([kind]) => kind === "draft").length < hand;
  return picking ? `You were drafting your racers ${against}` : `You were in race ${Math.min(done + 1, races)} of ${races} ${against}`;
}
function soloRow() {
  const kept = savedSolo();
  if (!kept) return "";
  return `<div class="friends-row rejoin-row solo-row"><span><strong>Your match is saved</strong>${esc(soloProgress(kept))}</span>
    <div class="stepper"><button class="go" data-action="resume-solo"${state.busy ? " disabled" : ""}>${state.busy === "solo" ? "Opening…" : "Resume"}</button><button data-action="forget-solo">Forget it</button></div></div>`;
}

/** Open the saved match where it stopped. The race so far is drawn at once; only the turn in progress plays again. */
async function resumeSolo() {
  const kept = savedSolo();
  if (state.busy || !kept) return renderMenu();
  state.error = ""; state.busy = "solo";
  renderMenu();
  try {
    const view = await api("/api/match/restore", { body: { restore: kept.match } });
    state.busy = "";
    if (state.screen !== "menu") return;
    state.view = view;
    state.played = 0; state.shown = []; state.log = []; state.screen = ""; state.skipping = false; skipReveal = null;
    state.roll = null; state.turn = null; state.tray = null; state.thrown = null; state.lastPower = null;
    state.board = null; state.beastAt = null; state.chomped = new Set(); state.lineup = null;
    state.wildcardWaiting = view.race.wildcardAfter != null;
    clearStage();
    state.place = savedPlace(view); state.cardsUp = [];
    soloKeeps = true;
    sync();
  } catch (error) {
    state.busy = "";
    forgetSolo();
    state.error = `The saved match could not be opened. ${error.message}`;
    renderMenu();
  }
}

/** The part of a resumed race that was already watched: taken in at once, without playing it again.
 * It stops where the turn in progress began, so that turn's dice and moves are shown as they happened. */
function catchUp(view) {
  const { turn, log } = state.place;
  state.place = null;
  if (view.frames.find((frame) => frame.seq === turn)?.kind !== "turn") return;   // not this race after all: show it from its start
  for (const frame of view.frames) {
    if (frame.seq >= turn) break;
    if (frame.kind === "wildcard") { state.wildcardWaiting = false; state.cardsUp = [...(state.cardsUp ?? []), frame.title].filter(Boolean); }
    if (frame.board) { state.board = frame.board; state.beastAt = frame.board.beast ?? null; }
    if (frame.kind === "beast") state.beastAt = frame.away ? null : frame.to;
    if (frame.lineup) { state.lineup = { race: view.race.number, seats: frame.lineup }; view.lineup = frame.lineup; }
    if (frame.racers) state.shown = frame.racers;
    if (frame.kind === "turn") state.turn = frame.racer;
  }
  state.log = log;
  state.played = turn;
  startNews(state.shown);
}

/** This device was hosting a game when its page closed: the way to open it again, on the menu. */
function resumeRow() {
  const kept = room.role ? null : savedRoom();
  if (!kept) return "";
  return `<div class="friends-row rejoin-row resume-row"><span><strong>${kept.playing ? "Your game is still going" : "Your room is still open"}</strong>You were hosting game <b>${esc(kept.code)}</b>${kept.playing ? ". The match is saved on this device" : ""}</span>
    <div class="stepper"><button class="go" data-action="resume-hosted"${state.busy ? " disabled" : ""}>${state.busy === "resume" ? "Opening the game…" : "Resume game"}</button><button data-action="forget-room">Forget it</button></div></div>`;
}

/** Open the room this device was hosting again, with its match where it stopped. */
async function resumeHosted() {
  if (state.busy) return;
  state.error = ""; state.busy = "resume";
  renderMenu();
  try {
    await resumeRoom(onRoom);
    state.busy = "";
    if (room.role === "guest") state.backNote = true;   // another device carried the game on meanwhile
    if (room.phase === "playing") {
      dropMatch();
      state.view = { id: room.matchId };
      state.played = 0; state.shown = []; state.log = []; state.screen = ""; state.skipping = false;
      sync();
    } else renderLobby();
  } catch (error) {
    state.busy = ""; state.error = error.message;
    renderMenu();
  }
}

/** This device remembers a seat in a friends game, which may have ended since: the menu leads with the way back in. */
function stillIn() {
  if (room.role) return false;
  const seat = savedSeat();
  return Boolean(savedRoom() || (seat && !seat.removed) || savedSolo());
}
function rejoinRow() {
  const kept = room.role ? null : savedSeat();
  if (!kept || kept.removed) return "";
  return `<div class="friends-row rejoin-row"><span><strong>You were in game ${esc(kept.code)}</strong>You played as ${esc(kept.name)}. Rejoin if it's still going.</span>
    <div class="stepper"><button class="go" data-action="rejoin-saved"${state.busy ? " disabled" : ""}>${state.busy === "rejoin" ? "Rejoining…" : "Rejoin"}</button><button data-action="forget-seat">Forget it</button></div></div>`;
}

// --- notices over a dimmed game: someone dropped out, you dropped out, someone asks for a seat --------
const list = (names) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
const AUTO_NOTE = (who, they) => `Auto-play rolls for ${who} and turns down ${they} optional powers until ${who === "you" ? "you are" : "they are"} back.`;

function noticeMarkup() {
  const hostName = room.players.find((player) => player.host)?.name ?? "the host";
  if (state.closed && !room.role) {
    const removed = /removed you/.test(state.closed);
    return { key: "closed", html: `<h2>${removed ? "You were removed" : /ended the game/.test(state.closed) ? "The game is over" : /rejoin|seat/.test(state.closed) ? "Could not rejoin" : "The game is closed"}</h2>
      <p>${esc(state.closed)}</p>
      <div class="notice-buttons"><button class="big-button" data-action="closed-ok">Main menu</button></div>` };
  }
  if (state.ended && room.role) {
    const ended = state.ended;
    return { key: "ended", html: `<h2>The game was ended</h2><p>${esc(ended.by)} ended the game for everyone.</p>
      ${ended.scores.length ? `<p><b>Scores so far</b></p><ul class="votes">${ended.scores.map((entry) => `<li><strong>${esc(entry.name)}</strong> <span>${entry.score}</span></li>`).join("")}</ul>` : ""}
      <div class="notice-buttons"><button class="big-button" data-action="ended-ok">OK</button></div>` };
  }
  if (state.idleOut && room.role) {
    return { key: "idle-out", html: `<h2>The game is playing for you</h2><p>You did not answer in time, so the game rolls for you and turns down your optional powers. Nobody had to wait.</p>
      <div class="notice-buttons"><button class="big-button" data-action="idle-back">I'm back</button></div>` };
  }
  if (state.still && room.role) {
    const left = Math.max(0, Math.ceil((state.still.until - Date.now()) / 1000));
    return { key: "still", count: left, html: `<h2>Still there?</h2><p>It is your turn, and everyone is waiting.</p>
      <p class="notice-count" role="timer">The game starts playing for you <span class="together">in <b>${left}</b> s</span></p>
      <div class="notice-buttons"><button class="big-button" data-action="still-here">I'm here</button></div>` };
  }
  if (state.welcome) {
    const { code, name } = state.welcome;
    return { key: `welcome-${state.busy}`, html: `<h2>Welcome back, ${esc(name)}</h2>
      <p>You were in game <b>${esc(code)}</b>. Rejoin if it's still going. If the game has been playing for you, you take over again as soon as you are in.</p>
      ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ""}
      <div class="notice-buttons"><button class="big-button" data-action="rejoin-saved"${state.busy ? " disabled" : ""}>${state.busy ? "Rejoining…" : "Rejoin"}</button><button class="chip-button" data-action="welcome-no">Not now</button></div>` };
  }
  if (state.waitOver) {
    const over = state.waitOver;
    return { key: "wait-over", html: `<h2>The game is over</h2>
      <p>${esc(over.host)} was hosting and did not come back in time.</p>
      ${over.scores.length ? `<p><b>Scores so far</b></p><ul class="votes">${over.scores.map((entry) => `<li><strong>${esc(entry.name)}</strong> <span>${entry.score}</span></li>`).join("")}</ul>` : ""}
      <p class="notice-small">The match is saved on ${esc(over.host)}'s device. If they open the game again, you can rejoin from the main menu.</p>
      <div class="notice-buttons"><button class="big-button" data-action="wait-ok">Main menu</button></div>` };
  }
  if (room.role === "guest" && room.link === "lost" && room.wait) {
    // The host is the one who is gone. Everyone still here waits on one shared clock.
    const wait = room.wait;
    const left = Math.max(0, Math.ceil((wait.until - Date.now()) / 1000));
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    const told = [
      ...wait.adds.map((name) => `${name} added a minute.`),
      ...wait.gone.map((name) => `${name} left the game.`),
      ...wait.dropped.map((name) => `${name} dropped out.`),
    ];
    if (wait.moving) {
      return { key: "wait-moving", html: `<h2>${esc(hostName)} lost the connection</h2>
        <p>The game is moving to another player's device. One moment…</p>
        <div class="notice-buttons"><button class="chip-button" data-action="quit">Leave game</button></div>` };
    }
    return { key: `wait-${told.join("|")}`, count: clock, html: `<h2>${esc(hostName)} lost the connection</h2>
      <p>${esc(hostName)} is hosting, so the game waits. It is saved on ${esc(hostName)}'s device and goes on when they open the game again.</p>
      <p class="notice-count" role="timer">The game ends in <b>${clock}</b></p>
      <div class="notice-buttons"><button class="big-button" data-action="add-minute">Add a minute</button><button class="chip-button" data-action="quit">Leave game</button></div>
      <p class="notice-small" role="status">${told.map(esc).join("<br>")}</p>` };
  }
  if (state.backNote && room.role === "guest" && room.link !== "lost") {
    return { key: "back-note", html: `<h2>You're back</h2>
      <p>${esc(hostName)}'s device is running the game now. You have your seat back, and the game moves back to your device between races.</p>
      <div class="notice-buttons"><button class="big-button" data-action="back-ok">OK</button></div>` };
  }
  if (state.absent && room.role) {
    const who = list(state.absent);
    const head = state.movedTo ? (room.role === "host" ? "You are hosting now" : `${esc(hostName)} is hosting now`) : room.role === "host" ? "You are back" : `${esc(hostName)} is back`;
    const what = state.movedTo ? `The game moved to ${room.role === "host" ? "your" : `${esc(hostName)}'s`} device, and ${esc(who)} did not reconnect.` : `${esc(who)} did not come back while the host was away.`;
    return { key: `absent-${who}`, html: `<h2>${head}</h2>
      <p>${what} The game plays for ${state.absent.length > 1 ? "them" : esc(who)} from now on.</p>
      <p class="notice-small">${state.absent.length > 1 ? "They" : esc(who)} can still rejoin with the code <b>${esc(room.code)}</b> and take over again.</p>
      <div class="notice-buttons"><button class="big-button" data-action="absent-ok">OK</button></div>` };
  }
  if (room.role === "guest" && room.link === "lost") {
    const long = Date.now() - room.lostAt > 60000;
    return { key: `lost-${long}-${state.rejoining ?? 0}`, html: `<h2>You lost the connection</h2>
      <p>The game is paused for everyone while it waits for you. After a short wait the host can turn on auto-play. ${AUTO_NOTE("you", "your")}</p>
      <p class="notice-small">${long ? "Still no answer. The host's device may be off or asleep. " : ""}Your seat is kept on this device: you can also close this page, open the game again and rejoin with code <b>${esc(room.code)}</b>.</p>
      <div class="notice-buttons"><button class="big-button" data-action="rejoin">Rejoin</button><button class="chip-button" data-action="quit">Leave game</button></div>
      <p class="notice-small" role="status">${state.rejoining ? "Trying to get you back in…" : ""}</p>` };
  }
  if (room.role === "host" && room.claims.length) {
    const claim = room.claims[0];
    return { key: `claim-${claim.seat}`, html: `<h2>Let ${esc(claim.name)} back in?</h2>
      <p>Someone typed the game code on a device the game does not know and says they are ${esc(claim.name)}. Say yes only if that is ${esc(claim.name)}: they get ${esc(claim.name)}'s seat and cards.</p>
      <div class="notice-buttons"><button class="big-button" data-action="claim-yes" data-seat="${claim.seat}">Let them in</button><button class="chip-button" data-action="claim-no" data-seat="${claim.seat}">No</button></div>` };
  }
  if (room.role && room.pause && state.view && state.view.status !== "finished") {
    const people = room.pause.people;
    if (people.some((person) => person.why === "returning")) {
      // The host has just come back and friends' devices are finding the room again.
      const names = list(people.filter((person) => person.why === "returning").map((person) => person.name));
      return { key: `returning-${names}`, html: `<h2>Game paused</h2><p>${room.role === "host" ? "The game is open again." : `${esc(hostName)} is back.`} Waiting a moment for ${esc(names)} to reconnect…</p>` };
    }
    const said = { lost: (name) => `${name} lost the connection.`, away: (name) => `${name} stepped away from the game.`, left: (name) => `${name} left the game.`, removed: (name) => `${hostName} removed ${name} from the game.` };
    const lines = people.map((person) => `<p>${esc(said[person.why](person.name))}</p>`).join("");
    const out = people.filter((person) => person.why === "left" || person.why === "removed").map((person) => person.name);
    const waited = people.filter((person) => !out.includes(person.name));
    const who = list(waited.map((person) => person.name));
    const left = Math.ceil((room.pause.until - Date.now()) / 1000);
    const back = waited.every((person) => person.why === "away") ? `The pause ends as soon as ${who} ${waited.length > 1 ? "are" : "is"} back in the game.` : `The pause ends when ${who} ${waited.length > 1 ? "rejoin" : "rejoins"}.`;
    let foot;
    if (state.endAsk && room.role === "host") {
      return { key: "end-ask", html: `<h2>End the game for everyone?</h2><p>The scores so far will be shown, and everyone goes back to the lobby.</p>
        <div class="notice-buttons"><button class="chip-button" data-action="end-no">Keep playing</button><button class="big-button" data-action="end-yes">End game</button></div>` };
    }
    if (room.role === "host" && room.alone) {
      // Everyone went quiet at once, or the connection service is out of reach: it is this device that is offline.
      return { key: "alone", html: `<h2>You lost the connection</h2><p>Your friends are waiting for you. The pause ends as soon as your connection is back.</p>
        <p class="notice-small">If it does not come back, check your internet connection. Your friends keep their seats.</p>` };
    }
    if (out.length) {
      // Someone is out for good: the host says how the game goes on, with no wait.
      foot = room.role === "host"
        ? `<div class="notice-buttons"><button class="big-button" data-action="auto-play">Continue</button>${room.moved ? "" : `<button class="chip-button" data-action="end-game">End game</button>`}</div><p class="notice-small">Continue: the game rolls for ${esc(list(out))} and turns down their optional powers for the rest of this game.${room.moved ? "" : " End game: everyone goes back to the lobby."}</p>`
        : `<p class="notice-count">Waiting for ${esc(hostName)} to continue or end the game.</p>`;
    } else if (left > 0) {
      foot = `<p>${esc(back)}</p><p class="notice-count" role="timer">${room.role === "host" ? "You can turn on auto-play" : `${esc(hostName)} can turn on auto-play`} <span class="together">in <b>${left}</b> s</span></p>`;
    } else if (room.role === "host") {
      foot = `<p>${esc(back)}</p><div class="notice-buttons"><button class="big-button" data-action="auto-play">Auto-play</button></div><p class="notice-small">${esc(AUTO_NOTE(who, "their"))} Or keep waiting.</p>`;
    } else {
      foot = `<p>${esc(back)}</p><p class="notice-count">Waiting for ${esc(who)}, or for ${esc(hostName)} to turn on auto-play.</p><p class="notice-small">${esc(AUTO_NOTE(who, "their"))}</p>`;
    }
    return { key: `pause-${people.map((person) => person.name + person.why).join("|")}-${left > 0}`, count: Math.max(left, 0), html: `<h2>Game paused</h2>${lines}${foot}` };
  }
  return null;
}

function renderNotice() {
  const made = noticeMarkup();
  let layer = document.getElementById("notice-layer");
  if (!made) {
    if (layer) { layer.remove(); app.inert = false; }
    clearInterval(renderNotice.timer); renderNotice.timer = null;
    return;
  }
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "notice-layer";
    layer.innerHTML = `<section class="notice" role="alertdialog" aria-modal="true" aria-labelledby="notice-title"></section>`;
    document.body.append(layer);
    play("notice");
  }
  app.inert = true;
  if (layer.dataset.key !== made.key) {
    layer.dataset.key = made.key;
    layer.firstElementChild.innerHTML = made.html;
    layer.querySelector("h2").id = "notice-title";
    layer.querySelector("button")?.focus();
  } else if (made.count) {
    const count = layer.querySelector(".notice-count b");
    if (count && count.textContent !== String(made.count)) count.textContent = made.count;
  }
  renderNotice.timer ||= setInterval(renderNotice, 500);
}

function renderJoin() {
  musicScene({ place: "menu" });
  state.screen = "join";
  if (state.who) {
    app.innerHTML = `<main class="menu join">
      <header class="menu-title"><h1 class="join-title">Who are you?</h1><p>Game ${esc(state.joinCode)} is being played. These players are missing right now.</p></header>
      <section class="menu-panel"><div class="join-fields who-list">
        ${state.who.map((seat) => `<button class="big-button" data-action="who" data-seat="${seat.seat}"${state.busy ? " disabled" : ""}>${esc(seat.name)}</button>`).join("")}</div>
        <p class="status" role="status">${state.busy ? "Waiting for the host to let you in…" : "The host is asked before you get the seat."}</p>
        ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ""}
        <div class="menu-row"><button class="chip-button" data-action="who-back">Back</button></div>
      </section></main>`;
    return;
  }
  app.innerHTML = `<main class="menu join">
    <header class="menu-title"><h1 class="join-title">Join a game</h1><p>Type the code your host gave you</p></header>
    <section class="menu-panel"><form id="join-form" class="join-fields">
      ${nameField(' autocomplete="nickname"')}
      <label class="field"><span>Game code</span><input id="code" class="code-input" maxlength="${CODE_LENGTH}" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="${"•".repeat(CODE_LENGTH)}" value="${esc(state.joinCode)}" /></label>
      <button class="big-button" type="submit"${state.busy ? " disabled" : ""}>${state.busy === "join" ? "Joining…" : "Join"}</button></form>
      ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ""}
      <div class="menu-row"><button class="chip-button" data-action="enter">Back</button></div>
    </section></main>`;
  app.querySelector(state.name ? (state.joinCode.length === CODE_LENGTH ? "button[type=submit]" : "#code") : "#name")?.focus();
}

/** The room changed: someone joined or left, the host started or ended a match, or the connection dropped. */
/** What happens around the race goes in the log too: pauses, people back, the game playing for someone. */
const ROOM_LINES = {
  lost: (name) => `Game paused: ${name} lost the connection.`,
  away: (name) => `Game paused: ${name} stepped away.`,
  left: (name) => `${name} left the game.`,
  removed: (name) => `${name} was removed from the game.`,
};
let roomSeen = null;
function roomLog() {
  if (!room.role || room.phase !== "playing" || !state.view || state.screen === "final") { roomSeen = null; return; }
  const now = {
    pause: (room.pause?.people ?? []).filter((person) => ROOM_LINES[person.why]).map((person) => `${person.why}:${person.name}`),
    auto: room.players.filter((player) => player.auto && !player.gone).map((player) => player.name),
  };
  const was = roomSeen;
  roomSeen = now;
  if (!was) return;
  for (const key of now.pause) {
    if (!was.pause.includes(key)) addLog(ROOM_LINES[key.slice(0, key.indexOf(":"))](key.slice(key.indexOf(":") + 1)), true);
  }
  for (const name of now.auto) if (!was.auto.includes(name)) addLog(`Auto-play takes over for ${name}.`, true);
  for (const name of was.auto) if (!now.auto.includes(name) && room.players.some((player) => player.name === name && !player.gone)) addLog(`${name} is back and plays again.`, true);
  if (was.pause.length && !now.pause.length) addLog("The game goes on.", true);
}

function onRoom(event) {
  chatSync();
  if (event.note) toast(event.note);
  const hosting = room.players.find((player) => player.host)?.name;
  // A change of host goes in the log, like the pauses.
  if (hosting && state.hostWas && hosting !== state.hostWas && room.phase === "playing" && state.view && state.screen !== "final") addLog(`${hosting === room.players[room.you]?.name ? "You are" : `${hosting} is`} hosting now.`, true);
  if (hosting) state.hostWas = hosting;
  if (room.phase !== "lobby" || !room.role) state.renaming = null;
  roomLog();
  if (event.absent) { state.absent = event.absent; state.movedTo = event.moved ?? null; }
  if (event.found) state.backNote = true;
  if (event.waitOver) {
    // Nobody waits for the host any longer. The table is cleared; the scores so far are shown once.
    const players = state.view?.players ?? [];
    state.waitOver = { host: state.hostWas ?? players[0]?.name ?? "The host", scores: players.filter((player) => player.score != null).map((player) => ({ name: player.name, score: player.score })).sort((a, b) => b.score - a.score) };
    dropMatch();
    state.error = "";
    renderMenu();
    return renderNotice();
  }
  if (!room.role) { state.backNote = false; state.absent = null; state.ended = null; state.endAsk = false; state.still = null; state.idleOut = false; }
  if (room.link !== "lost") state.rejoining = 0;
  renderNotice();
  markAuto();
  const votes = document.getElementById("rematch");
  if (votes && room.role) votes.innerHTML = rematchMarkup();
  if (["players", "faces"].includes(layerStack.at(-1))) drawLayer();
  if (event.closed) {
    // The room is gone: the host ended it, or the connection could not be brought back.
    toast.sticky = false; toast("");
    dropMatch();
    // Why the game is gone is said in the same box as every other message, not in a line under the menu.
    state.error = "";
    state.closed = room.notice || null;
    renderMenu();
    return renderNotice();
  }
  if (room.role === "guest") {
    if (room.phase === "playing" && state.view?.id !== room.matchId) {
      dropMatch();
      state.view = { id: room.matchId };
      state.played = 0; state.shown = []; state.log = []; state.screen = ""; state.skipping = false;
      return sync();
    }
    // Only what the host has said counts: a device that is still finding its way to the host knows nothing yet.
    if (room.phase === "lobby" && state.view && room.seated) { scoresSoFar(room.players.find((player) => player.host)?.name ?? "The host"); dropMatch(); }
  }
  if (room.phase === "lobby" && !state.view && ["lobby", "join", "menu", "final", ""].includes(state.screen)) renderLobby();
}

/** Nothing is lost by a reload on the title screen, unless this device holds a place in a game with friends:
 * then it stays on the version that game is played with. */
const calm = () => state.screen === "title" && !savedSeat() && !savedRoom();

/** Friends should meet on the newest version. When there is a newer one the page reloads into it, and goes on
 * from there with what the person asked for (see the end of this file). */
async function newerFirst(what, code = "") {
  const note = (value) => { try { if (value) sessionStorage.setItem(AFTER_KEY, value); else sessionStorage.removeItem(AFTER_KEY); } catch { /* the title screen, then */ } };
  const moving = await freshen(() => note(JSON.stringify({ what, code })));
  if (!moving) note(null);
  return moving;
}
const AFTER_KEY = "rollandtroll-after-update";
function afterUpdate() {
  try { const note = JSON.parse(sessionStorage.getItem(AFTER_KEY)); sessionStorage.removeItem(AFTER_KEY); return note; } catch { return null; }
}

async function openRoom() {
  const input = document.getElementById("name");
  if (input) state.name = input.value.trim();
  store.set("rollandtroll-name", state.name);
  state.error = ""; state.busy = "host";
  renderMenu();
  if (await newerFirst("host")) return;
  try {
    state.bots = 0; state.lobbyPeople = 1; state.lobbyNames = null;   // a new room has only its host
    await hostRoom(state.name || "Player", matchChoices(), onRoom);
    pickFace(store.get("rollandtroll-face", "") || null);
    state.busy = "";
    renderLobby();
  } catch (error) {
    state.busy = ""; state.error = error.message;
    renderMenu();
  }
}

async function enterRoom(claim = null, tries = 0) {
  if (claim == null) {
    state.name = document.getElementById("name").value.trim();
    state.joinCode = cleanCode(document.getElementById("code").value);
    store.set("rollandtroll-name", state.name);
    if (state.joinCode.length < CODE_LENGTH) { state.error = `A game code is ${CODE_LENGTH} letters or digits.`; return renderJoin(); }
    // This device already has a seat in that game: say so, and let them back in with one press.
    const kept = savedSeat();
    if (kept?.code === state.joinCode && !kept.removed) { state.error = ""; state.welcome = kept; return renderNotice(); }
  }
  state.error = ""; state.busy = "join";
  renderJoin();
  if (claim == null && tries === 0 && await newerFirst("join", state.joinCode)) return;
  try {
    state.lobbyNames = null;
    pickFace(store.get("rollandtroll-face", "") || null);
    await joinRoom(state.joinCode, state.name || "Player", onRoom, claim);
    state.busy = ""; state.joinCode = ""; state.who = null;
    history.replaceState(null, "", location.pathname);
    onRoom({});
  } catch (error) {
    state.busy = "";
    // A suggested name that someone in that game already has: draw another and try again, without a word.
    if (claim == null && tries < 4 && state.name === state.suggested && /already called/.test(error.message ?? "")) {
      state.name = state.suggested = sillyName(state.name);
      renderJoin();
      return enterRoom(null, tries + 1);
    }
    // Mid-match and unknown to the game: the host's device says who is missing, and the person says who they are.
    if (error.seats) { state.who = error.seats; state.error = ""; } else { state.error = error.message; if (claim != null) state.who = null; }
    renderJoin();
    renderNotice();
  }
}

/** Back into the game this device has a seat in, from the menu or from the welcome-back notice. */
async function rejoinSaved() {
  const kept = state.welcome ?? savedSeat();
  if (!kept || state.busy) return;
  state.error = ""; state.busy = "rejoin";
  if (state.welcome) renderNotice(); else renderMenu();
  try {
    await joinRoom(kept.code, kept.name, onRoom);
    state.busy = ""; state.joinCode = ""; state.welcome = null;
    history.replaceState(null, "", location.pathname);
    onRoom({});
  } catch (error) {
    state.busy = ""; state.welcome = null;
    // The game is over or its host is gone, or the seat went to another device: nothing to come back to.
    if (!error.seats) forgetSeat();
    state.error = "";
    state.closed = error.seats ? "This device no longer holds that seat. Join with the code to ask the host for it." : `Could not rejoin game ${kept.code}. ${error.message}`;
    renderMenu();
    renderNotice();
  }
}
document.addEventListener("submit", (event) => { event.preventDefault(); if (event.target.id === "join-form" && !state.busy) enterRoom(); });
document.addEventListener("input", (event) => { if (event.target.id === "code") event.target.value = cleanCode(event.target.value); });

/** The host leaves a running game. It moves to another device if one is ready; otherwise everyone waits. */
async function hostLeaves() {
  if (state.busy) return;
  state.busy = "passing";
  drawLayer();
  const passedOn = await passOn(true);
  state.busy = "";
  if (!passedOn && !room.moved) { drawLayer(); return toast("The game could not be moved right now. Try again in a moment."); }
  if (!passedOn) leaveRoom(true);   // a guest host with nobody to take over: the game waits on this device
  hush();
  skipReveal = null;
  document.querySelector(".rainbow-wipe")?.remove();
  closeLayer(true);
  clearTimeout(state.timer);
  callOver();
  toast.sticky = false; toast("");
  state.view = null; state.playing = false; state.error = "";
  renderNotice();
  renderMenu();
}

/** Music and sound effects on or off, kept for next time; every switch on the screen follows. */
function setAudio(music, sound) {
  state.music = music; state.sound = sound;
  setMusic(music); setSound(sound);
  store.set("rollandtroll-music", music ? "on" : "off");
  store.set("rollandtroll-sound", sound ? "on" : "off");
  for (const button of document.querySelectorAll('[data-action="music"]')) { button.setAttribute("aria-pressed", String(music)); if (!("icon" in button.dataset)) button.textContent = `Music: ${music ? "on" : "off"}`; }
  for (const button of document.querySelectorAll('[data-action="sound"]')) { button.setAttribute("aria-pressed", String(sound)); if (!("icon" in button.dataset)) button.textContent = `Sound: ${sound ? "on" : "off"}`; }
  for (const button of document.querySelectorAll('[data-action="mute"]')) { button.setAttribute("aria-pressed", String(music || sound)); button.setAttribute("aria-label", music || sound ? "Mute music and sound" : "Turn sound back on"); }
}

function quit() {
  hush();
  skipReveal = null;
  document.querySelector(".rainbow-wipe")?.remove();
  closeLayer(true);
  clearTimeout(state.timer);
  // A friend only walks away from the table. The host's match is theirs to end, and ending it closes the room.
  if (state.view && room.role !== "guest") api(`/api/match/${state.view.id}`, { method: "DELETE" }).catch(() => {});
  if (room.role) leaveRoom();
  callOver();
  toast.sticky = false; toast("");
  state.view = null;
  renderNotice();
  state.playing = false;
  state.error = "";
  renderMenu();
}

/** The host goes from the final scores back to the lobby, and everyone follows. */
/** A match that stops before its end: what the scores were, shown once on every screen. */
function scoresSoFar(by) {
  const view = state.view;
  if (!view?.players || view.status === "finished") return;
  state.ended = { by, scores: view.players.filter((player) => player.score != null).map((player) => ({ name: player.name, score: player.score })).sort((a, b) => b.score - a.score) };
  queueMicrotask(renderNotice);
}

function backToLobby() {
  scoresSoFar("You");
  state.endAsk = false;
  if (state.view) api(`/api/match/${state.view.id}`, { method: "DELETE" }).catch(() => {});
  dropMatch();
  roomToLobby();
  renderLobby();
}

/** The match choices are on the main menu and in a host's lobby. In the lobby, friends see each change. */
function redrawSetup() {
  if (room.role !== "host") return renderMenu();
  shareSettings(matchChoices());
  renderLobby();
}

document.addEventListener("click", (event) => {
  // A racer or a space on the board: open the card of whoever is standing there.
  const piece = event.target.closest(".piece");
  const space = event.target.closest(".space");
  // The prizes explain themselves for a few seconds; any other click puts the note away.
  const prizes = event.target.closest(".prizes");
  const note = document.getElementById("prizes-note");
  if (note && (prizes || !note.hidden)) {
    clearTimeout(note.timer);
    note.hidden = !prizes || !note.hidden;
    app.querySelector(".prizes")?.setAttribute("aria-expanded", String(!note.hidden));
    if (!note.hidden) note.timer = setTimeout(() => { note.hidden = true; app.querySelector(".prizes")?.setAttribute("aria-expanded", "false"); }, 5000);
    if (prizes) return play("tap");
  }
  // The racer on stage opens its card too.
  const starred = event.target.closest("[data-stage-card]");
  // With a mouse the racer on stage opens its card. On a touch screen a tap turns its animation on and off.
  if (event.target.closest(".onstage-star.beast .onstage-art")) return void stageTap();   // it has no card to open
  if (starred) return stageTap() ? undefined : inspectRacer(Number(starred.dataset.stageCard));
  if (piece || space) {
    const position = space ? Number(space.dataset.pos) : state.shown.find((racer) => racer.idx === Number(piece.dataset.idx))?.pos;
    return inspectSpace(position, piece ? Number(piece.dataset.idx) : null);
  }
  // The words under a card (larger text) belong to the card: a tap on them is a tap on it.
  const target = event.target.closest("button") ?? event.target.closest(".card-words")?.parentElement.querySelector("button.card");
  // Background clicks: anywhere off the buttons on the title screen, and the bare rainbow on the main menu.
  if (!target && (state.screen === "title" || (state.screen === "menu" && event.target.matches("main.menu")))) return climbRainbow();
  if (!target) return;
  if (target.dataset.opponents || target.dataset.rounds || target.dataset.bots || target.dataset.draft || target.dataset.inspect) play("tap");
  if (target.dataset.opponents || target.dataset.rounds || target.dataset.bots) {
    const input = document.getElementById("name");
    if (input) state.name = input.value;
    if (target.dataset.bots) state.bots = Number(target.dataset.bots);
    else if (target.dataset.opponents) state.opponents = Number(target.dataset.opponents);
    else state.rounds = Number(target.dataset.rounds);
    return redrawSetup();
  }
  if (target.dataset.racers || target.dataset.tracks) {
    const input = document.getElementById("name");
    if (input) state.name = input.value;
    const key = target.dataset.racers ? "racers" : "tracks";
    state[key] = pickSet(target.dataset[key]);
    store.set(`rollandtroll-${key}`, state[key]);
    play("tap");
    redrawSetup();
    return app.querySelector(`[data-${key}="${state[key]}"]`)?.focus();
  }
  if (target.dataset.boards) {
    const input = document.getElementById("name");
    if (input) state.name = input.value;
    state.shuffled = target.dataset.boards === "shuffled";
    store.set("rollandtroll-boards", target.dataset.boards);
    play("tap");
    redrawSetup();
    return app.querySelector(`[data-boards="${target.dataset.boards}"]`)?.focus();
  }
  if (target.dataset.draft) {
    const input = document.getElementById("name");
    if (input) state.name = input.value;
    state.draft = target.dataset.draft === "on";
    store.set("rollandtroll-draft", state.draft ? "on" : "off");
    return redrawSetup();
  }
  if (target.dataset.leave) { play("tap"); const card = target.dataset.leave; return leaveOut(state.leftOut.includes(card) ? state.leftOut.filter((one) => one !== card) : [...state.leftOut, card]); }
  if (target.dataset.look) { play("tap"); return openLayer(`look:${target.dataset.look}`); }
  if (target.dataset.inspect) return openLayer(`card:${target.dataset.inspect}`);
  if (target.dataset.action === "faces") {
    // Changes how every die is drawn, here and now. Nothing is rolled again and no question is touched.
    setDiceFaces(diceFaces() === "pips" ? "numbers" : "pips");
    store.set("rollandtroll-dice", diceFaces());
    play("tap");
    target.textContent = `Dice faces: ${diceFaces()}`;
    target.setAttribute("aria-label", target.textContent);
    return;
  }
  if (target.dataset.action === "title") return shuffleTitle(); // silent: sound waits for Start
  if (target.dataset.action === "enter") unlockAudio();
  play(target.matches(".draft-pick, .pick, .wild-pick") ? "card" : "tap");
  if (target.classList.contains("draft-pick")) return act("draft", target.dataset.card);
  if (target.dataset.decision) return act("decision", target.dataset.decision);
  if (target.classList.contains("pick")) { target.classList.add("chosen"); scout(target.dataset.card); return act("select", target.dataset.card); }
  const action = target.dataset.action;
  if (action === "pause" || action === "help" || action === "credits") return openLayer(action);
  if (action === "trophies") { openLayer(action); app.querySelector(".trophies-button .fresh")?.remove(); return; }
  if (action === "layer-back") return closeLayer();
  if (action === "enter") { state.error = ""; if (state.joinCode && state.screen === "title") renderJoin(); else { state.joinCode = ""; renderMenu(); } }
  else if (action === "play-for") { target.disabled = true; playFor(Number(target.dataset.seat)); }
  else if (action === "host") openRoom();
  else if (action === "auto-play") autoPlay();
  else if (action === "add-minute") { addMinute(); renderNotice(); }
  else if (action === "wait-ok") { state.waitOver = null; renderNotice(); renderMenu(); }
  else if (action === "resume-hosted") resumeHosted();
  else if (action === "forget-room") { forgetRoom(); renderMenu(); }
  else if (action === "resume-solo") { closeLayer(true); resumeSolo(); }
  else if (action === "start-fresh") { closeLayer(true); startMatch(); }
  else if (action === "start" && savedSolo()) openLayer("fresh");
  else if (action === "forget-solo") { forgetSolo(); renderMenu(); }
  else if (action === "absent-ok") { state.absent = null; renderNotice(); }
  else if (action === "end-game") { state.endAsk = true; renderNotice(); }
  else if (action === "end-no") { state.endAsk = false; renderNotice(); }
  else if (action === "end-ask") openLayer("end");
  else if (action === "back-ok") { state.backNote = false; renderNotice(); }
  else if (action === "host-leave-ask") openLayer("host-leave");
  else if (action === "host-leave-yes") hostLeaves();
  else if (action === "still-here") stirred();
  else if (action === "idle-back") { state.idleOut = false; if (state.call) state.call.at = Date.now(); setIdle(false); renderNotice(); }
  else if (action === "idle-limit") {
    const next = IDLE_CHOICES[(IDLE_CHOICES.indexOf(idleChoice()) + 1) % IDLE_CHOICES.length];
    store.set("rollandtroll-idle", String(next));
    shareSettings(matchChoices());
    if (layerStack.length) drawLayer(); else renderLobby();
  }
  else if (action === "end-yes") { state.endAsk = false; closeLayer(true); backToLobby(); }
  else if (action === "ended-ok") { state.ended = null; renderNotice(); }
  else if (action === "players") openLayer("players");
  else if (action === "leave-ask") openLayer("leave");
  else if (action === "face-pick") openLayer("faces");
  else if (action === "rename") { state.renaming = { value: room.players[room.you]?.name ?? "", focused: true, error: "" }; renderLobby(); document.getElementById("rename")?.select(); }
  else if (action === "rename-dice") {
    const input = document.getElementById("rename");
    state.suggested = sillyName(input?.value ?? "");
    if (input) { input.value = state.suggested; input.focus(); }
  }
  else if (action === "face") { const card = target.dataset.card || null; store.set("rollandtroll-face", card ?? ""); pickFace(card); closeLayer(true); if (state.screen === "lobby") renderLobby(); }
  else if (action === "new-name") {
    state.name = state.suggested = sillyName(state.name);
    const input = document.getElementById("name");
    if (input) { input.value = state.name; input.focus(); }
  }
  else if (action === "remove-ask") openLayer(`remove:${target.dataset.seat}`);
  else if (action === "remove-yes") { removePlayer(Number(target.dataset.seat)); closeLayer(true); }
  else if (action === "vote") {
    // A change of mind is fine, hammering the two buttons is not: a short quiet wait between answers.
    if (Date.now() - (state.votedAt ?? 0) > 1500) { state.votedAt = Date.now(); voteRematch(target.dataset.vote === "yes"); }
  }
  else if (action === "rejoin") { state.rejoining = Date.now(); rejoinNow(); renderNotice(); }
  else if (action === "rejoin-saved") rejoinSaved();
  else if (action === "forget-seat") { forgetSeat(); renderMenu(); }
  else if (action === "closed-ok") { state.closed = null; renderNotice(); }
  else if (action === "welcome-no") { state.welcome = null; renderNotice(); }
  else if (action === "claim-yes" || action === "claim-no") { answerClaim(Number(target.dataset.seat), action === "claim-yes"); renderNotice(); }
  else if (action === "who") enterRoom(Number(target.dataset.seat));
  else if (action === "who-back") { state.who = null; state.error = ""; renderJoin(); }
  else if (action === "join") { state.error = ""; const input = document.getElementById("name"); if (input) state.name = input.value.trim(); renderJoin(); }
  else if (action === "copy-link") {
    navigator.clipboard?.writeText(inviteLink()).then(() => { target.textContent = "Link copied"; }, () => { target.textContent = inviteLink(); });
  } else if (action === "share-link") {
    navigator.share({ title: GAME_NAME, text: `Join my ${GAME_NAME} game with the code ${room.code}`, url: inviteLink() }).catch(() => {});
  } else if (action === "again" && room.role === "host") backToLobby();
  else if (action === "start" || action === "again") startMatch();
  else if (action === "roll" || action === "continue") act(action, null);
  else if (action === "gallery") { state.leaving = false; renderGallery(); }
  else if (action === "leave-edit") leaveEdit(true);
  else if (action === "leave-done") leaveEdit(false);
  else if (action === "leave-clear") leaveOut([]);
  else if (action === "menu") { if (room.role === "host" && othersInRoom().length) openLayer("close"); else quit(); }
  else if (action === "quit") quit();
  else if (action === "sound") { setAudio(state.music, !state.sound); if (state.sound) play("tap"); }
  else if (action === "music") setAudio(!state.music, state.sound);
  else if (action === "mute") {
    // One press for quiet. The next press brings back what was on before, or both if nothing was.
    if (state.music || state.sound) {
      store.set("rollandtroll-unmute", `${state.music ? "music" : ""} ${state.sound ? "sound" : ""}`);
      setAudio(false, false);
    } else {
      const before = store.get("rollandtroll-unmute", "");
      const music = before.includes("music"), sound = before.includes("sound");
      setAudio(music || !sound, sound || !music);
    }
  } else if (action === "skip") { if (state.view && canSkip(state.view, state.shown)) { state.skipping = true; target.remove(); } }
  else if (action === "text") setLargerText(!largerText());
  else if (action === "center") {
    setCenter(!centerAnimated());
    store.set("rollandtroll-center", centerAnimated() ? "animated" : "classic");
    for (const button of document.querySelectorAll('[data-action="center"]')) {
      button.setAttribute("aria-pressed", String(centerAnimated()));
      button.textContent = `${centerAnimated() ? "Animated" : "Classic"} center`;
    }
  }
  else if (action === "speed") {
    state.fast = !state.fast;
    store.set("rollandtroll-speed", state.fast ? "fast" : "normal");
    for (const button of document.querySelectorAll('[data-action="speed"]')) {
      button.setAttribute("aria-pressed", String(state.fast));
      button.textContent = `Speed: ${state.fast ? "fast" : "normal"}`;
    }
  }
});

/** The racer and surprise card texts. A friend who opened an invite link gets them as plain files where the
 * site has them, so the join screen is there without the rules engine: the host's device runs the game.
 * The engine then loads when this device needs it: on the main menu, to play alone, to host, or to stand by. */
async function loadTexts() {
  if (state.joinCode) {
    try {
      const file = async (name) => { const reply = await fetch(name); if (!reply.ok || !(reply.headers.get("content-type") ?? "").includes("json")) throw new Error("none"); return reply.json(); };
      [state.cast, state.wildcards] = await Promise.all([file("cast.json"), file("wildcards.json")]);
      state.engineLater = true;
      return;
    } catch { /* no such files here: ask the engine as usual */ }
  }
  state.cast = await api("/api/cast");
  state.leftOut = loadLeftOut();
  state.wildcards = await api("/api/wildcards").catch(() => []);
}
try {
  await loadTexts();
  const after = afterUpdate();
  if (after) addEventListener("pointerdown", unlockAudio, { once: true });   // the title's Start button did not do it
  if (after?.what === "host") { renderMenu(); openRoom(); }
  else if (after?.what === "join") { state.joinCode = cleanCode(after.code); renderJoin(); enterRoom(); }
  else renderTitle();
  startOffline(calm, state.engineLater);
} catch (error) {
  app.innerHTML = `<main class="menu loading"><h1>${esc(GAME_NAME)}</h1><p>The game could not start: ${esc(error.message)}</p></main>`;
}
