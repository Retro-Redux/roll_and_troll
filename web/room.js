// Playing with friends. One person hosts: the match runs on their device, and it gets a short code.
// Friends type the code on their own devices and connect straight to the host, browser to browser
// (WebRTC, set up through PeerJS's free public server). There is no game server of our own.
import { api, setRemote } from "./backend.js";

export const CODE_LENGTH = 4;
export const MAX_PLAYERS = 6;
// Consonants only, so a code never spells a word.
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const PREFIX = "rollandtroll-room-";
const QUIET_MS = 9000;        // no word from the other side for this long means the connection is gone
const GRACE_MS = 15000;       // how long the game waits for someone who dropped before it plays for them
const RETRY_MS = 90000;       // how long a friend keeps trying to get back to the host

export const cleanCode = (text) => String(text ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, CODE_LENGTH);

/** What the screens show. `role` is null outside a room. */
export const room = { role: null, code: "", phase: "lobby", players: [], settings: null, you: 0, matchId: null, link: "open", notice: "" };

let peer = null;
let listener = () => {};
let timer = null;
let lock = null;
const tell = (event = {}) => listener(event);

let library = null;
function loadPeer() {
  // PeerJS 1.5.5 (MIT), loaded only when someone hosts or joins.
  return library ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("./vendor/peerjs.min.js", import.meta.url).href;
    script.onload = () => resolve(window.Peer);
    script.onerror = () => { library = null; reject(new Error("The part of the game that connects friends could not be loaded.")); };
    document.head.append(script);
  });
}

async function makePeer(id) {
  const Peer = await loadPeer();
  // On a developer's machine the tests point this at a signalling server of their own.
  let options = {};
  if (["localhost", "127.0.0.1"].includes(location.hostname)) {
    try { options = JSON.parse(localStorage.getItem("rollandtroll-signal")) ?? {}; } catch { /* use the public one */ }
  }
  return id ? new Peer(id, options) : new Peer(options);
}

// Screens of phones and tablets go dark while someone waits for their turn, which cuts the connection.
async function keepAwake() {
  try { lock = await navigator.wakeLock?.request("screen"); } catch { /* not allowed right now */ }
}
document.addEventListener("visibilitychange", () => { if (room.role && document.visibilityState === "visible") keepAwake(); });

function reset() {
  clearInterval(timer);
  timer = null;
  lock?.release?.().catch(() => {});
  lock = null;
  setRemote(null);
  try { peer?.destroy(); } catch { /* already gone */ }
  peer = null;
  Object.assign(room, { role: null, code: "", phase: "lobby", players: [], settings: null, you: 0, matchId: null, link: "open" });
}

const send = (conn, message) => { if (conn?.open) { try { conn.send(JSON.stringify(message)); } catch { /* closing */ } } };

// --- hosting ---------------------------------------------------------------------------------------
let seats = [];   // seat 0 is the host; a friend's seat holds their connection and when they were last heard

function publish() {
  room.players = seats.map((seat, index) => ({ name: seat.name, online: index === 0 || seat.online, host: index === 0 }));
  seats.forEach((seat, index) => {
    if (index) send(seat.conn, { t: "room", code: room.code, phase: room.phase, players: room.players, settings: room.settings, you: index, matchId: room.matchId });
  });
  tell();
}

function freeName(wanted, skip = null) {
  const base = String(wanted ?? "").trim().slice(0, 24) || "Player";
  const taken = new Set(seats.filter((seat) => seat !== skip).map((seat) => seat.name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 21)} ${n}`;
  return name;
}

function seatOf(conn) { return seats.findIndex((seat, index) => index && seat.conn === conn); }

async function serve(conn, message) {
  const index = seatOf(conn);
  if (message.t === "join") {
    const token = String(message.token ?? "").slice(0, 64);
    let seat = token && seats.find((each, at) => at && each.token === token);
    if (!seat) {
      const refuse = (reason) => { send(conn, { t: "refused", reason }); setTimeout(() => conn.close(), 500); };
      if (room.phase !== "lobby") return refuse("That game has already started.");
      if (seats.length >= MAX_PLAYERS) return refuse("That game is full.");
      seat = { token, name: freeName(message.name) };
      seats.push(seat);
    } else if (seat.conn && seat.conn !== conn) {
      const old = seat.conn;
      seat.conn = null;
      old.close();
    }
    const back = seat.online === false;
    Object.assign(seat, { conn, online: true, heard: Date.now(), since: null });
    publish();
    if (back) announce(`${seat.name} is back.`);
    return;
  }
  if (index < 0) return;
  const seat = seats[index];
  seat.heard = Date.now();
  if (message.t === "ping") return send(conn, { t: "pong" });
  if (message.t === "leave") return drop(seat, true);
  if (message.t === "rpc") {
    // A friend may look at the match from their own seat and answer what is theirs. Nothing else.
    const reply = { t: "reply", id: message.id };
    try {
      if (!room.matchId) throw new Error("The game has not started.");
      const path = String(message.path ?? "");
      const look = path.match(/^\/api\/match\/[0-9a-f]+\?since=(\d+)$/);
      if (message.method === "GET" && look) {
        seat.shown = Number(look[1]);
        reply.body = await api(`/api/match/${room.matchId}?since=${look[1]}&viewer=${index}`);
        reply.body.inStep = inStep(reply.body.frameCount);
      } else if (message.method === "POST" && /^\/api\/match\/[0-9a-f]+\/act$/.test(path)) {
        reply.body = await api(`/api/match/${room.matchId}/act`, { body: { type: String(message.body?.type), value: message.body?.value ?? null, player: index } });
      } else throw new Error("Only the host can do that.");
    } catch (error) {
      reply.error = error.message;
    }
    send(conn, reply);
  }
}

// --- keeping screens in step ------------------------------------------------------------------------
// Every screen plays the race at its own speed. Each one says how much it has shown when it asks for more,
// so a question can wait until everyone connected has seen the move it follows.
let hostShown = 0;
export function reportShown(count) { hostShown = count; }
export function inStep(frameCount) {
  if (room.role !== "host") return true;
  return hostShown >= frameCount && seats.every((seat, index) => !index || !seat.online || (seat.shown ?? 0) >= frameCount);
}

/** Something everyone at the table should hear, such as a friend dropping out. */
function announce(note) {
  seats.forEach((seat, index) => { if (index) send(seat.conn, { t: "note", note }); });
  tell({ note });
}

/** A friend is gone: out of the lobby at once, or marked away during a match so the game can play for them. */
function drop(seat, left = false) {
  if (!seats.includes(seat) || (seat.online === false && !left)) return;
  const conn = seat.conn;
  seat.conn = null;
  conn?.close();
  if (room.phase === "lobby") {
    seats = seats.filter((each) => each !== seat);
  } else {
    seat.online = false;
    seat.since = left ? 0 : Date.now();
    publish();
    return announce(left ? `${seat.name} left. The game plays for ${seat.name} from here.` : `${seat.name} lost the connection. The game plays for ${seat.name} until they are back.`);
  }
  publish();
}

/** The answer the game gives for someone who is away: roll, and say no to anything optional. */
function standIn(view) {
  const pending = view.pending;
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  if (pending.type === "select") return pick(view.hand.filter((card) => !view.players[view.you].used.includes(card)));
  if (pending.type === "draft") return pick(view.draft.pool);
  if (pending.type === "decision") {
    const ids = pending.options.map((option) => option.id);
    return ids.includes("pass") ? "pass" : ids.includes("no") ? "no" : ids[0];
  }
  return null;
}

/** Answer whatever this seat is being asked right now, the way the game does for someone who is away. */
async function answerFor(index) {
  const view = await api(`/api/match/${room.matchId}?since=1000000&viewer=${index}`);
  if (!view.pending?.mine || view.pending.type === "continue") return false;
  await api(`/api/match/${room.matchId}/act`, { body: { type: view.pending.type, value: standIn(view), player: index } });
  return true;
}

/** The host plays one answer for a friend who is connected but not answering. */
export async function playFor(index) {
  if (room.role !== "host" || !room.matchId || !seats[index] || !index) return;
  try { if (await answerFor(index)) announce(`${seats[0].name} played for ${seats[index].name}.`); } catch { /* answered meanwhile */ }
}

let standingIn = false;
async function hostTick() {
  const now = Date.now();
  for (const seat of seats.slice(1)) if (seat.online && now - seat.heard > QUIET_MS) drop(seat);
  if (peer?.disconnected && !peer.destroyed) peer.reconnect();   // lost the code server: get listed again so friends can rejoin
  if (room.phase !== "playing" || !room.matchId || standingIn) return;
  standingIn = true;
  try {
    for (const [index, seat] of seats.entries()) {
      if (!index || seat.online || now - seat.since < GRACE_MS) continue;
      await answerFor(index);
    }
  } catch { /* the match ended meanwhile */ } finally {
    standingIn = false;
  }
}

function randomCode() {
  const picks = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(picks, (value) => LETTERS[value % LETTERS.length]).join("");
}

function openPeer(id) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const wait = setTimeout(() => fail(new Error("The connection service did not answer. Check your internet connection and try again.")), 15000);
    const fail = (error) => { if (settled) return; settled = true; clearTimeout(wait); reject(error); };
    makePeer(id).then((made) => {
      made.on("open", () => { if (settled) return made.destroy(); settled = true; clearTimeout(wait); resolve(made); });
      made.on("error", (error) => {
        if (settled) return;
        made.destroy();
        fail(Object.assign(new Error(error.type === "unavailable-id" ? "That code is taken." : "Could not reach the connection service. Check your internet connection and try again."), { type: error.type }));
      });
    }, fail);
  });
}

/** Open a room on this device. Resolves once friends can join with `room.code`. */
export async function hostRoom(name, settings, onChange) {
  reset();
  let made = null, code = "";
  for (let attempt = 0; !made; attempt++) {
    code = randomCode();
    try { made = await openPeer(PREFIX + code); } catch (error) { if (error.type !== "unavailable-id" || attempt >= 4) throw error; }
  }
  peer = made;
  listener = onChange;
  seats = [{ name: String(name ?? "").trim().slice(0, 24) || "Player", online: true }];
  Object.assign(room, { role: "host", code, phase: "lobby", settings, you: 0, matchId: null, link: "open", notice: "" });
  peer.on("connection", (conn) => {
    conn.on("data", (raw) => { let message; try { message = JSON.parse(raw); } catch { return; } serve(conn, message); });
    conn.on("close", () => { const seat = seats[seatOf(conn)]; if (seat) drop(seat); });
    conn.on("error", () => {});
  });
  peer.on("error", () => {});   // a friend's failed attempt must not take the room down
  timer = setInterval(hostTick, 1500);
  keepAwake();
  publish();
}

export function shareSettings(settings) {
  if (room.role !== "host") return;
  room.settings = settings;
  publish();
}

/** The names of the friends in seat order, for starting the match. */
export function friendNames() { return seats.slice(1).map((seat) => seat.name); }

export function roomPlaying(matchId) {
  if (room.role !== "host") return;
  hostShown = 0;
  for (const seat of seats) seat.shown = 0;
  Object.assign(room, { phase: "playing", matchId });
  publish();
}

export function roomToLobby() {
  if (room.role !== "host") return;
  Object.assign(room, { phase: "lobby", matchId: null });
  for (const seat of seats.slice(1)) if (!seat.online) { seat.conn?.close(); }
  seats = seats.filter((seat, index) => !index || seat.online);
  publish();
}

// --- joining ---------------------------------------------------------------------------------------
let hostConn = null;
let heard = 0;
let lostAt = 0;
let nextCall = 1;
let dialling = false;
const calls = new Map();

function seatToken() {
  // One per tab, kept through a reload, so a friend who drops gets their own seat back.
  try {
    let token = sessionStorage.getItem("rollandtroll-seat");
    if (!token) sessionStorage.setItem("rollandtroll-seat", token = crypto.randomUUID());
    return token;
  } catch { return crypto.randomUUID(); }
}

function failCalls() {
  for (const call of calls.values()) call.reject(Object.assign(new Error("Reconnecting to the host…"), { offline: true }));
  calls.clear();
}

function remoteApi(path, options) {
  return new Promise((resolve, reject) => {
    if (!hostConn?.open) return reject(Object.assign(new Error("Reconnecting to the host…"), { offline: true }));
    const id = nextCall++;
    calls.set(id, { resolve, reject });
    send(hostConn, { t: "rpc", id, method: options ? options.method ?? "POST" : "GET", path, body: options?.body });
  });
}

function end(notice) {
  failCalls();
  reset();
  room.notice = notice;
  tell({ closed: true });
}

function dial(name, first) {
  if (dialling || !peer || peer.destroyed) return;
  if (peer.disconnected) { peer.reconnect(); return; }
  dialling = true;
  const conn = peer.connect(PREFIX + room.code, { reliable: true });
  const giveUp = setTimeout(() => { if (!conn.open) { dialling = false; conn.close(); } }, 8000);
  conn.on("open", () => {
    clearTimeout(giveUp);
    dialling = false;
    hostConn?.close();
    hostConn = conn;
    heard = Date.now();
    send(conn, { t: "join", name, token: seatToken() });
  });
  conn.on("data", (raw) => {
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (conn !== hostConn) return;
    heard = Date.now();
    if (message.t === "room") {
      lostAt = 0;
      Object.assign(room, { phase: message.phase, players: message.players, settings: message.settings, you: message.you, matchId: message.matchId, link: "open" });
      first?.resolve();
      tell();
    } else if (message.t === "reply") {
      const call = calls.get(message.id);
      calls.delete(message.id);
      if (message.error) call?.reject(new Error(message.error)); else call?.resolve(message.body);
    } else if (message.t === "note") {
      tell({ note: message.note });
    } else if (message.t === "refused") {
      if (first?.pending()) first.reject(new Error(message.reason)); else end(message.reason);
    } else if (message.t === "closed") {
      end("The host ended the game.");
    }
  });
  conn.on("close", () => { clearTimeout(giveUp); if (conn === hostConn) { hostConn = null; lost(); } });
  conn.on("error", () => { clearTimeout(giveUp); dialling = false; });
}

function lost() {
  if (room.role !== "guest" || room.link === "lost") return;
  failCalls();
  lostAt ||= Date.now();
  room.link = "lost";
  tell();
}

/** Join the room with this code. Resolves once the host has seated us; rejects with words for the person. */
export async function joinRoom(code, name, onChange) {
  reset();
  peer = await openPeer();
  listener = onChange;
  Object.assign(room, { role: "guest", code: cleanCode(code), phase: "lobby", link: "open", notice: "" });
  setRemote(remoteApi);
  hostConn = null; heard = 0; lostAt = 0; dialling = false;
  let done = false;
  try {
    await new Promise((resolve, reject) => {
      const first = { resolve: () => { done = true; resolve(); }, reject: (error) => { done = true; reject(error); }, pending: () => !done };
      peer.on("error", (error) => {
        dialling = false;
        if (!done && error.type === "peer-unavailable") first.reject(new Error("No game is open with that code. Check it with your host."));
      });
      setTimeout(() => first.pending() && first.reject(new Error("Could not connect to the host. Their network or yours may be blocking it.")), 20000);
      dial(name, first);
    });
  } catch (error) {
    reset();
    throw error;
  }
  timer = setInterval(() => {
    if (room.role !== "guest") return;
    if (hostConn?.open && Date.now() - heard < QUIET_MS) return send(hostConn, { t: "ping" });
    if (hostConn) { const old = hostConn; hostConn = null; old.close(); }
    lost();
    if (Date.now() - lostAt > RETRY_MS) return end("Lost the connection to the host.");
    dial(name, null);
  }, 2500);
  keepAwake();
}

/** Leave the room. A host leaving closes it for everyone. */
export function leaveRoom() {
  if (room.role === "host") for (const seat of seats.slice(1)) send(seat.conn, { t: "closed" });
  else if (room.role === "guest") send(hostConn, { t: "leave" });
  failCalls();
  const closing = peer;
  peer = null;
  seats = [];
  hostConn = null;
  reset();
  // Give the goodbye a moment to go out before the connection is cut.
  setTimeout(() => { try { closing?.destroy(); } catch { /* gone */ } }, 300);
}
window.addEventListener("pagehide", () => { if (room.role) leaveRoom(); });
