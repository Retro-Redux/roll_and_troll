// Playing with friends. One person hosts: the match runs on their device, and it gets a short code.
// Friends type the code on their own devices and connect straight to the host, browser to browser
// (WebRTC, set up through PeerJS's free public server). There is no game server of our own.
import { api, setRemote } from "./backend.js";

export const CODE_LENGTH = 4;
export const MAX_PLAYERS = 6;
// Letters and digits. No vowels, so a code never spells a word, and nothing that reads
// like something else: no 0 or O, no 1, I or L.
const LETTERS = "BCDFGHJKMNPQRSTVWXZ23456789";
const PREFIX = "rollandtroll-room-";
const QUIET_MS = 5000;        // no word from the other side for this long means the connection is gone
const BLIP_MS = 5000;         // someone who looks away or drops for less than this pauses nobody
const PAUSE_MS = 30000;       // how long everyone waits for someone who dropped before the host may start auto-play
const SEAT_KEPT_MS = 6 * 3600 * 1000;   // how long a device remembers its seat in a game

/** The wait before auto-play can start. The tests shorten it on a developer's machine. */
function pauseLength() {
  if (["localhost", "127.0.0.1"].includes(location.hostname)) {
    try { const ms = Number(localStorage.getItem("rollandtroll-test-pause")); if (ms > 0) return ms; } catch { /* the real one */ }
  }
  return PAUSE_MS;
}

export const cleanCode = (text) => String(text ?? "").toUpperCase().split("").filter((sign) => LETTERS.includes(sign)).join("").slice(0, CODE_LENGTH);

/** What the screens show. `role` is null outside a room. */
// `pause` is set while the game waits for someone who dropped out: { names, seats, until }.
// `link` is "open", or "lost" on a friend's device that cannot reach the host; `lostAt` says since when.
export const room = { role: null, code: "", phase: "lobby", players: [], settings: null, you: 0, matchId: null, link: "open", notice: "", pause: null, lostAt: 0, claims: [] };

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
document.addEventListener("visibilitychange", () => {
  const visible = document.visibilityState === "visible";
  if (room.role && visible) keepAwake();
  // The host's game waits for a friend whose page is out of sight, and goes on when they are back.
  if (room.role === "guest") send(hostConn, { t: visible ? "shown" : "hidden" });
});

function reset() {
  clearInterval(timer);
  timer = null;
  lock?.release?.().catch(() => {});
  lock = null;
  setRemote(null);
  // The room is put away first: closing the connection below must not look like a drop to the screens.
  Object.assign(room, { role: null, code: "", phase: "lobby", players: [], settings: null, you: 0, matchId: null, link: "open", pause: null, lostAt: 0, claims: [] });
  claims.clear();
  try { peer?.destroy(); } catch { /* already gone */ }
  peer = null;
}

const send = (conn, message) => { if (conn?.open) { try { conn.send(JSON.stringify(message)); } catch { /* closing */ } } };

// --- hosting ---------------------------------------------------------------------------------------
let seats = [];   // seat 0 is the host; a friend's seat holds their connection and when they were last heard

let missingKey = "";
let over = false;   // the match on the table has been played to its end

/** Away from the table: disconnected, or connected with the game's page out of sight (another app, a locked phone). */
const away = (seat) => !seat.online || seat.hidden;
const why = (seat) => seat.kicked ? "removed" : seat.left ? "left" : seat.online ? "away" : "lost";

/** Who the game is waiting for: friends who are away from a running match and not played for yet.
 * A short blip pauses nobody. Someone who left or was removed pauses the game until the host decides. */
function missing() {
  if (room.phase !== "playing" || over) return [];
  const now = Date.now();
  return seats.filter((seat, index) => index && away(seat) && !seat.auto && (seat.left || seat.kicked || now - seat.since >= BLIP_MS));
}

/** Is it the host's own connection that is gone? Every friend went quiet at the same moment, or the
 * connection service cannot be reached. One friend dropping alone says nothing about the host. */
function alone() {
  const friends = seats.filter((seat, index) => index && !seat.kicked && !seat.left && !seat.auto);
  if (!friends.length || friends.some((seat) => seat.online)) return false;
  if (peer?.disconnected || navigator.onLine === false) return true;
  const times = friends.map((seat) => seat.since ?? 0);
  return friends.length > 1 && Math.max(...times) - Math.min(...times) < 4000;
}

function publish() {
  room.players = seats.map((seat, index) => ({ face: seat.face ?? null, name: seat.name, online: index === 0 || (seat.online && !seat.kicked), host: index === 0, auto: Boolean((index || seat.idle) && seat.auto), vote: seat.vote ?? null, gone: Boolean(seat.kicked || seat.left) }));
  const gone = missing();
  missingKey = gone.map((seat) => seats.indexOf(seat)).join();
  // The host decides at once about someone who left or was removed. For the others there is a wait first.
  // Clocks differ between devices, so the wait travels as time left, not as a time of day.
  const waited = gone.filter((seat) => !seat.left && !seat.kicked);
  const left = waited.length ? Math.max(0, pauseLength() - (Date.now() - Math.max(...waited.map((seat) => seat.since)) - BLIP_MS)) : 0;
  const pause = gone.length ? { people: gone.map((seat) => ({ name: seat.name, why: why(seat) })), left } : null;
  room.pause = pause && { people: pause.people, until: Date.now() + left };
  room.alone = alone();
  // Who wants a rematch: everyone gets the numbers, only the host's device gets the names.
  const voters = seats.filter((seat) => !seat.kicked && !seat.left);
  room.tally = { yes: voters.filter((seat) => seat.vote === true).length, no: voters.filter((seat) => seat.vote === false).length, of: voters.length };
  seats.forEach((seat, index) => {
    if (!index) return;
    const players = room.players.map((player, other) => other === index ? player : { ...player, vote: null });
    send(seat.conn, { t: "room", code: room.code, phase: room.phase, players, tally: room.tally, settings: room.settings, you: index, matchId: room.matchId, pause });
  });
  tell();
}

function seatOf(conn) { return seats.findIndex((seat, index) => index && seat.conn === conn); }

async function serve(conn, message) {
  const index = seatOf(conn);
  if (message.t === "join") {
    // A seat belongs to the device that took it: the device shows the secret word it was seated with.
    // A tab that was closed and opened again has a new word and shows the ones this device used before.
    const token = String(message.token ?? "").slice(0, 64);
    const spare = Array.isArray(message.spare) ? message.spare.slice(0, 8).map((word) => String(word).slice(0, 64)) : [];
    if ([token, ...spare].some((word) => word && banned.has(word))) return refuse(conn, REMOVED);
    let seat = token && seats.find((each, at) => at && !each.kicked && each.token === token);
    seat ||= seats.find((each, at) => at && !each.kicked && !each.online && each.token && spare.includes(each.token));
    if (seat && token) seat.token = token;
    if (!seat && room.phase !== "lobby") {
      // A device the game does not know, mid-match: it may only ask for a seat whose player is missing,
      // and the host decides. Seats of people who are connected are never offered.
      const open = seats.map((each, at) => ({ seat: at, name: each.name, free: at > 0 && !each.online && !each.kicked })).filter((each) => each.free && !claims.has(each.seat));
      const wanted = open.find((each) => each.seat === message.claim);
      if (wanted && token) {
        claims.set(wanted.seat, { conn, token, name: wanted.name });
        room.claims = [...claims].map(([at, claim]) => ({ seat: at, name: claim.name }));
        return tell();
      }
      if (open.length) { send(conn, { t: "who", seats: open.map(({ seat: at, name }) => ({ seat: at, name })) }); return setTimeout(() => conn.close(), 500); }
      return refuse(conn, "That game has already started, and a game in progress can't be joined. Try another code.");
    }
    if (!seat) {
      if (seats.length >= MAX_PLAYERS) return refuse(conn, "That game is full. Try another code.");
      const name = String(message.name ?? "").trim().slice(0, 24) || "Player";
      if (seats.some((each) => each.name.toLowerCase() === name.toLowerCase())) return refuse(conn, `Someone in this game is already called ${name}. Pick another name.`);
      seat = { token, name };
      seats.push(seat);
      setFace(seat, message.face);
    }
    return seatIn(seat, conn);
  }
  if (index < 0) return;
  const seat = seats[index];
  seat.heard = Date.now();
  if (message.t === "ping") return send(conn, { t: "pong" });
  if (message.t === "face") { setFace(seat, message.card); return publish(); }
  if (message.t === "rename") { const error = rename(seat, message.name); send(conn, { t: "renamed", id: message.id, error }); return error ? null : publish(); }
  if (message.t === "leave") return drop(seat, true);
  if (message.t === "away") return drop(seat);   // their page closed or reloaded: they can come back
  if (message.t === "vote") { seat.vote = Boolean(message.yes); return publish(); }
  if (message.t === "idle") return idle(seat, Boolean(message.on));
  if (message.t === "hidden" && !seat.hidden) {
    // Their page is out of sight. Nothing happens for a few seconds; then the game waits for them.
    Object.assign(seat, { hidden: true, since: Date.now() });
    return;
  }
  if (message.t === "shown" && seat.hidden) {
    // Back on the page: the game goes on by itself. If it was playing for them, they take over at a clean point.
    seat.hidden = false;
    if (seat.auto && room.phase === "playing") seat.catching = true; else seat.auto = false;
    return publish();
  }
  if (message.t === "rpc") return answer(conn, seat, index, message);
}

const REMOVED = "The host removed you from this game. This code won't let you back in.";
const banned = new Set();   // the secret words of devices the host removed

/** The host takes a friend out of the game. Their device cannot come back with this code. */
export function removePlayer(index) {
  const seat = seats[index];
  if (room.role !== "host" || !index || !seat || seat.kicked) return;
  if (seat.token) banned.add(seat.token);
  const conn = seat.conn;
  seat.conn = null;
  send(conn, { t: "removed" });
  setTimeout(() => conn?.close(), 500);
  if (room.phase === "lobby") {
    seats = seats.filter((each) => each !== seat);
  } else {
    Object.assign(seat, { online: false, kicked: true, left: false, auto: false, hidden: false, since: Date.now() });
  }
  publish();
  announce(`${seats[0].name} removed ${seat.name} from the game.`);
}

// A new name for someone who is already in the lobby. Names in a running match stay as they are.
const renames = new Map();
function rename(seat, wanted) {
  const name = String(wanted ?? "").trim().slice(0, 24);
  if (room.phase !== "lobby") return "Names can be changed in the lobby, before the game starts.";
  if (!name) return "A name needs at least one letter.";
  if (seats.some((each) => each !== seat && !each.kicked && each.name.toLowerCase() === name.toLowerCase())) return `Someone in this game is already called ${name}.`;
  seat.name = name;
  return "";
}
/** Change this device's own name in the lobby. Resolves with { ok } or { ok: false, error }. */
export function renameMe(name) {
  if (room.role === "host") {
    const error = rename(seats[room.you ?? 0], name);
    if (!error) publish();
    return Promise.resolve(error ? { ok: false, error } : { ok: true });
  }
  if (room.role !== "guest" || !hostConn?.open) return Promise.resolve({ ok: false, error: "The connection to the host is down right now." });
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    renames.set(id, resolve);
    send(hostConn, { t: "rename", id, name });
    setTimeout(() => { if (renames.delete(id)) resolve({ ok: false, error: "The host did not answer. Try again." }); }, 8000);
  });
}

// A racer's picture as someone's face in the lobby. It is only a face; two people cannot wear the same one.
let myFace = null;
function setFace(seat, card) {
  const wanted = typeof card === "string" && /^[a-z0-9_-]{1,40}$/.test(card) ? card : null;
  seat.face = wanted && !seats.some((each) => each !== seat && !each.kicked && !each.left && each.face === wanted) ? wanted : wanted ? seat.face ?? null : null;
}
/** Pick a face for the lobby (null for none). It is kept for the next room this device hosts or joins. */
export function pickFace(card) {
  myFace = card ?? null;
  if (room.role === "host") { setFace(seats[room.you ?? 0], myFace); publish(); }
  else if (room.role === "guest") send(hostConn, { t: "face", card: myFace });
}

/** A vote for or against a rematch on the final screen. It is only shown; the host decides. */
export function voteRematch(yes) {
  if (room.role === "host") { seats[0].vote = Boolean(yes); publish(); }
  else if (room.role === "guest") send(hostConn, { t: "vote", yes: Boolean(yes) });
}

const refuse = (conn, reason) => { send(conn, { t: "refused", reason }); setTimeout(() => conn.close(), 500); };

// People asking for a missing player's seat from a device the game does not know, by seat.
const claims = new Map();

/** The host lets someone take a missing player's seat from another device, or turns them away. */
export function answerClaim(index, yes) {
  const claim = claims.get(index);
  if (room.role !== "host" || !claim) return;
  claims.delete(index);
  room.claims = [...claims].map(([at, each]) => ({ seat: at, name: each.name }));
  const seat = seats[index];
  if (!yes || !seat || seat.online || !claim.conn.open) { refuse(claim.conn, "The host did not let you in."); return tell(); }
  seat.token = claim.token;   // the device that had the seat before can no longer take it
  seatIn(seat, claim.conn);
}

function seatIn(seat, conn) {
    if (seat.conn && seat.conn !== conn) {
      const old = seat.conn;
      seat.conn = null;
      old.close();
    }
    const back = seat.online === false;
    // Someone who comes back mid-race first watches what they missed. The game goes on without waiting for
    // their screen, and keeps playing for them, if it was, until they have caught up.
    Object.assign(seat, { conn, online: true, idle: false, heard: Date.now(), since: null, catching: back && room.phase === "playing", shown: 0, hidden: false, left: false });
    if (!seat.catching) seat.auto = false;
    publish();
    if (back) announce(`${seat.name} is back.`);
}

async function answer(conn, seat, index, message) {
  {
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
        if (seat.catching && (seat.shown >= reply.body.frameCount || reply.body.status !== "racing")) {
          const played = seat.auto;
          Object.assign(seat, { catching: false, auto: false });
          if (played) { publish(); announce(`${seat.name} is playing again.`); }
        }
      } else if (message.method === "POST" && /^\/api\/match\/[0-9a-f]+\/act$/.test(path)) {
        if (missing().length) throw new Error("The game is paused.");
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
  return hostShown >= frameCount && seats.every((seat, index) => !index || away(seat) || seat.catching || (seat.shown ?? 0) >= frameCount);
}

/** Something everyone at the table should hear, such as a friend dropping out. */
function announce(note) {
  seats.forEach((seat, index) => { if (index) send(seat.conn, { t: "note", note }); });
  tell({ note });
}

/** A friend is gone: out of the lobby at once. During a match the game pauses for them, unless they chose to leave. */
function drop(seat, left = false, since = Date.now()) {
  if (!seats.includes(seat) || seat.kicked || (seat.online === false && !left)) return;
  const conn = seat.conn;
  seat.conn = null;
  conn?.close();
  if (room.phase === "lobby") {
    seats = seats.filter((each) => each !== seat);
  } else {
    // Someone who leaves is not played for until the host says how the game goes on.
    Object.assign(seat, { online: false, since, hidden: false, left: left || seat.left, auto: left ? false : seat.auto });
    publish();
    return left ? announce(`${seat.name} left the game.`) : undefined;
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

/** Someone sat on their turn past the time allowed and did not answer "Still there?": the game plays for
 * them, without pausing, until they say they are back. */
function idle(seat, on) {
  if (room.phase !== "playing" || Boolean(seat.idle) === on) return;
  Object.assign(seat, { idle: on, auto: on });
  publish();
  announce(on ? `The game plays for ${seat.name} until they are back.` : `${seat.name} is playing again.`);
}
/** This device's own player has stopped answering, or is back. */
export function setIdle(on) {
  if (room.role === "host") idle(seats[0], Boolean(on));
  else if (room.role === "guest") send(hostConn, { t: "idle", on: Boolean(on) });
}

/** The host lets the game play for everyone it is waiting for: until they are back, or for good if they left. */
export function autoPlay() {
  const gone = missing();
  if (room.role !== "host" || !gone.length || Date.now() < (room.pause?.until ?? 0)) return;
  for (const seat of gone) seat.auto = true;
  publish();
  const back = gone.filter((seat) => !seat.left && !seat.kicked).map((seat) => seat.name);
  const out = gone.filter((seat) => seat.left || seat.kicked).map((seat) => seat.name);
  announce([out.length ? `The game plays for ${out.join(" and ")} from here.` : "", back.length ? `The game plays for ${back.join(" and ")} until they are back.` : ""].filter(Boolean).join(" "));
}

/** The match on the table is over: nobody has to be waited for any more. */
export function roomMatchOver() {
  if (room.role !== "host" || over) return;
  over = true;
  publish();
}

/** The host plays one answer for a friend who is connected but not answering. */
export async function playFor(index) {
  if (room.role !== "host" || !room.matchId || !seats[index] || !index) return;
  try { if (await answerFor(index)) announce(`${seats[0].name} played for ${seats[index].name}.`); } catch { /* answered meanwhile */ }
}

let standingIn = false;
async function hostTick() {
  const now = Date.now();
  // Silence for this long is a drop that began when they were last heard, so the short wait is already over.
  for (const seat of seats.slice(1)) if (seat.online && now - seat.heard > QUIET_MS) drop(seat, false, seat.heard);
  if (missing().map((seat) => seats.indexOf(seat)).join() !== missingKey) publish();   // a blip has become a wait
  if (alone() !== room.alone) { room.alone = alone(); tell(); }
  if (peer?.disconnected && !peer.destroyed) peer.reconnect();   // lost the code server: get listed again so friends can rejoin
  if (room.phase !== "playing" || !room.matchId || standingIn) return;
  standingIn = true;
  try {
    for (const [index, seat] of seats.entries()) {
      if (!seat.auto || !(seat.idle || (index && (away(seat) || seat.catching)))) continue;
      await answerFor(index);
    }
  } catch { /* the match ended meanwhile */ } finally {
    standingIn = false;
  }
}

function randomCode() {
  // Every sign is as likely as any other: numbers past the last full round of signs are drawn again.
  const fair = 256 - (256 % LETTERS.length);
  let code = "";
  while (code.length < CODE_LENGTH) {
    for (const value of crypto.getRandomValues(new Uint8Array(CODE_LENGTH * 2))) {
      if (value < fair && code.length < CODE_LENGTH) code += LETTERS[value % LETTERS.length];
    }
  }
  return code;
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
    conn.on("close", () => {
      const seat = seats[seatOf(conn)];
      if (seat) drop(seat);
      for (const [at, claim] of claims) if (claim.conn === conn) { claims.delete(at); room.claims = room.claims.filter((each) => each.seat !== at); tell(); }
    });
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
  over = false;
  for (const seat of seats) Object.assign(seat, { shown: 0, auto: false, catching: false, vote: null });
  Object.assign(room, { phase: "playing", matchId });
  publish();
}

export function roomToLobby() {
  if (room.role !== "host") return;
  Object.assign(room, { phase: "lobby", matchId: null });
  for (const seat of seats.slice(1)) if (!seat.online) { seat.conn?.close(); }
  seats = seats.filter((seat, index) => !index || (seat.online && !seat.kicked));
  for (const seat of seats) Object.assign(seat, { vote: null, auto: false, catching: false, idle: false });
  publish();
}

// --- joining ---------------------------------------------------------------------------------------
let hostConn = null;
let heard = 0;
let lostAt = 0;
let nextCall = 1;
let dialling = false;
let redial = null;
const calls = new Map();

let fallbackToken = "";
function seatToken() {
  // One per tab, kept through a reload, so a friend who drops gets their own seat back.
  try {
    let token = sessionStorage.getItem("rollandtroll-seat");
    if (!token) sessionStorage.setItem("rollandtroll-seat", token = crypto.randomUUID());
    return token;
  } catch { return fallbackToken ||= crypto.randomUUID(); }
}

// The device also remembers the game it sits in, so the seat survives a closed tab or a dead battery.
const SEAT_KEY = "rollandtroll-room";
/** The game this device has a seat in, if it joined one lately: { code, name }. */
export function savedSeat() {
  try {
    const kept = JSON.parse(localStorage.getItem(SEAT_KEY));
    if (kept && cleanCode(kept.code).length === CODE_LENGTH && Date.now() - kept.at < SEAT_KEPT_MS) return kept;
  } catch { /* nothing kept */ }
  return null;
}
export function forgetSeat() {
  try { localStorage.removeItem(SEAT_KEY); sessionStorage.removeItem("rollandtroll-seat"); } catch { /* nothing kept */ }
}
function keepSeat(name) {
  try {
    const kept = savedSeat();
    const tokens = kept?.code === room.code ? kept.tokens.filter((word) => word !== seatToken()) : [];
    localStorage.setItem(SEAT_KEY, JSON.stringify({ code: room.code, name, tokens: [seatToken(), ...tokens].slice(0, 8), at: Date.now() }));
  } catch { /* private browsing: the seat lasts as long as the tab */ }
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

function end(notice, removed = false) {
  // A removed device keeps its secret word, marked, so the host's game knows it if it tries again.
  if (removed) { try { localStorage.setItem(SEAT_KEY, JSON.stringify({ ...savedSeat(), removed: true })); } catch { /* nothing kept */ } }
  else forgetSeat();
  failCalls();
  reset();
  room.notice = notice;
  tell({ closed: true });
}

function dial(name, first, claim = null) {
  if (dialling || !peer || peer.destroyed) return;
  if (peer.disconnected) { peer.reconnect(); return; }
  dialling = true;
  let conn;
  // The browser can refuse a new connection outright while the network is down: try again on the next round.
  try { conn = peer.connect(PREFIX + room.code, { reliable: true }); } catch { conn = null; }
  if (!conn) { dialling = false; return; }
  const giveUp = setTimeout(() => { if (!conn.open) { dialling = false; conn.close(); } }, 8000);
  conn.on("open", () => {
    clearTimeout(giveUp);
    dialling = false;
    hostConn?.close();
    hostConn = conn;
    heard = Date.now();
    const kept = savedSeat();
    send(conn, { t: "join", name, face: myFace, token: seatToken(), spare: kept?.code === room.code ? kept.tokens : [], claim });
  });
  conn.on("data", (raw) => {
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (conn !== hostConn) return;
    heard = Date.now();
    if (message.t === "room") {
      lostAt = 0;
      const pause = message.pause && { people: message.pause.people, until: Date.now() + message.pause.left };
      Object.assign(room, { phase: message.phase, players: message.players, tally: message.tally ?? null, settings: message.settings, you: message.you, matchId: message.matchId, link: "open", pause, lostAt: 0 });
      keepSeat(message.players[message.you]?.name ?? name);
      if (document.visibilityState === "hidden") send(conn, { t: "hidden" });
      first?.resolve();
      tell();
    } else if (message.t === "renamed") {
      renames.get(message.id)?.(message.error ? { ok: false, error: String(message.error) } : { ok: true });
      renames.delete(message.id);
    } else if (message.t === "reply") {
      const call = calls.get(message.id);
      calls.delete(message.id);
      if (message.error) call?.reject(new Error(message.error)); else call?.resolve(message.body);
    } else if (message.t === "note") {
      tell({ note: message.note });
    } else if (message.t === "who") {
      if (first?.pending()) first.reject(Object.assign(new Error("Who are you?"), { seats: message.seats }));
    } else if (message.t === "removed") {
      end(REMOVED, true);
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
  Object.assign(room, { link: "lost", lostAt, pause: null });
  tell();
}

/** Join the room with this code. Resolves once the host has seated us; rejects with words for the person.
 * Mid-match, a device the game does not know is told which players are missing (`error.seats`); calling
 * again with `claim` set to one of those seats asks the host for it. */
export async function joinRoom(code, name, onChange, claim = null) {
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
        if (!done && error.type === "peer-unavailable") first.reject(new Error("No game is running with that code. Check the code with your host, or try another one."));
      });
      setTimeout(() => first.pending() && first.reject(new Error(claim == null ? "Could not connect to the host. Their network or yours may be blocking it." : "The host did not answer.")), claim == null ? 20000 : 120000);
      dial(name, first, claim);
    });
  } catch (error) {
    reset();
    throw error;
  }
  redial = () => dial(name, null);
  timer = setInterval(() => {
    if (room.role !== "guest") return;
    if (hostConn?.open && Date.now() - heard < QUIET_MS) return send(hostConn, { t: "ping" });
    if (hostConn) { const old = hostConn; hostConn = null; old.close(); }
    // Keeps trying for as long as the page is open: the person can leave from the notice on their screen.
    lost();
    dial(name, null);
  }, 2000);
  keepAwake();
}

/** Try to reach the host again right now, for the Rejoin button. */
export function rejoinNow() {
  if (room.role !== "guest" || room.link !== "lost") return;
  dialling = false;
  redial?.();
}

/** Leave the room. A host leaving closes it for everyone. A friend whose page only closed keeps their seat. */
export function leaveRoom(keep = false) {
  if (room.role === "host") for (const seat of seats.slice(1)) send(seat.conn, { t: "closed" });
  else if (room.role === "guest") { send(hostConn, { t: keep ? "away" : "leave" }); if (!keep) forgetSeat(); }
  failCalls();
  const closing = peer;
  peer = null;
  seats = [];
  hostConn = null;
  reset();
  // Give the goodbye a moment to go out before the connection is cut.
  setTimeout(() => { try { closing?.destroy(); } catch { /* gone */ } }, 300);
}
window.addEventListener("pagehide", () => { if (room.role) leaveRoom(true); });
