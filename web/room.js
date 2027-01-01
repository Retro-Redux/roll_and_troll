// Playing with friends. One person hosts: the match runs on their device, and it gets a short code.
// Friends type the code on their own devices and connect straight to the host, browser to browser
// (WebRTC, set up through PeerJS's free public server). There is no game server of our own.
import { direct as api, setRemote } from "./backend.js";
import { tidyChat } from "./emoji.js";
import { CODE } from "./build.js";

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
export const room = { role: null, code: "", phase: "lobby", players: [], settings: null, you: 0, matchId: null, link: "open", notice: "", pause: null, lostAt: 0, claims: [], wait: null, chat: [] };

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
  Object.assign(room, { seated: false, role: null, code: "", phase: "lobby", players: [], settings: null, you: 0, matchId: null, link: "open", pause: null, lostAt: 0, claims: [], wait: null });
  claims.clear();
  closeMesh();
  wait = null;
  amStandby = false; copy = null; heldKey = null; gen = 0; hasStandby = false; between = false; standby = null; copyKey = null; aloneSince = 0;
  try { peer?.destroy(); } catch { /* already gone */ }
  peer = null;
}

const send = (conn, message) => { if (conn?.open) { try { conn.send(JSON.stringify(message)); } catch { /* closing */ } } };

// --- chat ------------------------------------------------------------------------------------------
// What the players write to each other. Every device keeps the last lines of its room, so a guest host
// already has them when it takes the game over; the host sends them to anyone who joins or comes back.
// The lines stay through reset(), which also runs when a device changes its part in the same room.
const CHAT_KEPT = 100;
let chatCode = "";
let chatListener = () => {};
/** Be told about the chat: called with a new line { id, seat, name, text }, or with null when the whole list changed. */
export function onChat(heard) { chatListener = heard; }
function chatFor(code, lines = null) {
  if (code === chatCode && !lines) return;
  chatCode = code;
  room.chat = chatLines(lines ?? []);
  chatListener(null);
}
/** Lines from another device, checked before they are kept. */
function chatLines(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(-CHAT_KEPT).map((line) => ({ id: Number(line?.id) || 0, seat: Number(line?.seat) || 0, name: String(line?.name ?? "").slice(0, 24), text: tidyChat(line?.text) })).filter((line) => line.text);
}
function keepChat(line) {
  if (room.chat.some((each) => each.id === line.id)) return;
  room.chat.push(line);
  if (room.chat.length > CHAT_KEPT) room.chat.splice(0, room.chat.length - CHAT_KEPT);
  chatListener(line);
}
/** The host adds a line and passes it to everyone. */
function addChat(index, words) {
  const text = tidyChat(words);
  const seat = seats[index];
  if (!text || !seat || seat.kicked) return;
  // Nobody fills the chat: at most five lines in five seconds from one player.
  const now = Date.now();
  seat.said = (seat.said ?? []).filter((at) => now - at < 5000);
  if (seat.said.length >= 5) return;
  seat.said.push(now);
  const line = { id: (room.chat.at(-1)?.id ?? 0) + 1, seat: index, name: seat.name, text };
  seats.forEach((each, at) => { if (at !== self && !each.kicked) send(each.conn, { t: "chat", line }); });
  keepChat(line);
  dirty = true;
}
/** Say something to everyone in the room. */
export function sayChat(words) {
  const text = tidyChat(words);
  if (!text) return;
  if (room.role === "host") addChat(self, text);
  else if (room.role === "guest") send(hostConn, { t: "say", text });
}

// --- hosting ---------------------------------------------------------------------------------------
let seats = [];   // seat 0 is the host; a friend's seat holds their connection and when they were last heard
let self = 0;    // the seat of the device that runs the match: 0 until a guest host takes over

let missingKey = "";
let over = false;   // the match on the table has been played to its end

/** Away from the table: disconnected, or connected with the game's page out of sight (another app, a locked phone). */
const away = (seat) => !seat.online || seat.hidden;
const why = (seat) => seat.kicked ? "removed" : seat.returning ? "returning" : seat.left ? "left" : seat.online ? "away" : "lost";

/** Who the game is waiting for: friends who are away from a running match and not played for yet.
 * A short blip pauses nobody. Someone who left or was removed pauses the game until the host decides. */
function missing() {
  if (room.phase !== "playing" || over) return [];
  const now = Date.now();
  return seats.filter((seat, index) => index !== self && away(seat) && !seat.auto && (seat.left || seat.kicked || seat.returning || now - seat.since >= BLIP_MS));
}

/** Is it the host's own connection that is gone? Every friend went quiet at the same moment, or the
 * connection service cannot be reached. One friend dropping alone says nothing about the host. */
function alone() {
  const friends = seats.filter((seat, index) => index !== self && !seat.kicked && !seat.left && !seat.auto);
  if (!friends.length || friends.some((seat) => seat.online)) return false;
  if (peer?.disconnected || navigator.onLine === false) return true;
  const times = friends.map((seat) => seat.since ?? 0);
  return friends.length > 1 && Math.max(...times) - Math.min(...times) < 4000;
}

function publish() {
  room.players = seats.map((seat, index) => ({ face: seat.face ?? null, name: seat.name, online: index === self || (seat.online && !seat.kicked), host: index === self, auto: Boolean((index !== self || seat.idle) && seat.auto), vote: seat.vote ?? null, gone: Boolean(seat.kicked || seat.left), first: Boolean(seat.first) }));
  const gone = missing();
  missingKey = gone.map((seat) => seats.indexOf(seat)).join();
  // The host decides at once about someone who left or was removed. For the others there is a wait first.
  // Clocks differ between devices, so the wait travels as time left, not as a time of day.
  const waited = gone.filter((seat) => !seat.returning && !seat.left && !seat.kicked);
  const left = waited.length ? Math.max(0, pauseLength() - (Date.now() - Math.max(...waited.map((seat) => seat.since)) - BLIP_MS)) : 0;
  const pause = gone.length ? { people: gone.map((seat) => ({ name: seat.name, why: why(seat) })), left } : null;
  room.pause = pause && { people: pause.people, until: Date.now() + left };
  room.alone = alone();
  room.moved = takeover > 0 && !seats[self]?.first;        // a guest host is running the game
  room.canPass = Boolean(standby?.online && hadStandby);   // another device is ready to carry the game on
  // Who wants a rematch: everyone gets the numbers, only the host's device gets the names.
  const voters = seats.filter((seat) => !seat.kicked && !seat.left);
  room.tally = { yes: voters.filter((seat) => seat.vote === true).length, no: voters.filter((seat) => seat.vote === false).length, of: voters.length };
  seats.forEach((seat, index) => {
    if (index === self) return;
    const players = room.players.map((player, other) => other === index ? player : { ...player, vote: null });
    send(seat.conn, { t: "room", code: room.code, phase: room.phase, players, tally: room.tally, settings: room.settings, you: index, matchId: room.matchId, pause, peers: seats.map((each, at) => at === self ? null : each.conn?.peer ?? null), gen: takeover, key: standby && seat !== standby ? copyKey?.text ?? null : null, standby: Boolean(standby && standby !== seat) });
  });
  dirty = true;
  tell();
}

function seatOf(conn) { return seats.findIndex((seat, index) => index !== self && seat.conn === conn); }

async function serve(conn, message) {
  const index = seatOf(conn);
  if (message.t === "join") {
    // A seat belongs to the device that took it: the device shows the secret word it was seated with.
    // A tab that was closed and opened again has a new word and shows the ones this device used before.
    const token = String(message.token ?? "").slice(0, 64);
    const spare = Array.isArray(message.spare) ? message.spare.slice(0, 8).map((word) => String(word).slice(0, 64)) : [];
    if ([token, ...spare].some((word) => word && banned.has(word))) return refuse(conn, REMOVED);
    let seat = token && seats.find((each, at) => at !== self && !each.kicked && each.token === token);
    seat ||= seats.find((each, at) => at !== self && !each.kicked && !each.online && each.token && spare.includes(each.token));
    if (seat && token) seat.token = token;
    if (!seat && room.phase !== "lobby") {
      // A device the game does not know, mid-match: it may only ask for a seat whose player is missing,
      // and the host decides. Seats of people who are connected are never offered.
      const open = seats.map((each, at) => ({ seat: at, name: each.name, free: at !== self && !each.online && !each.kicked })).filter((each) => each.free && !claims.has(each.seat));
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
      // Two versions of the game could disagree about a race. Only new seats are checked: someone who
      // already plays and comes back is never locked out for it.
      if (message.code !== CODE) return refuse(conn, "You and the host have different versions of the game. Both of you reload the page, then the host opens a new room.");
      if (seats.length >= MAX_PLAYERS) return refuse(conn, "That game is full. Try another code.");
      const name = String(message.name ?? "").trim().slice(0, 24) || "Player";
      if (seats.some((each) => each.name.toLowerCase() === name.toLowerCase())) return refuse(conn, `Someone in this game is already called ${name}. Pick another name.`);
      seat = { token, name };
      seats.push(seat);
      setFace(seat, message.face);
    }
    seat.big = Boolean(message.big);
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
  if (message.t === "say") return addChat(index, message.text);
  if (message.t === "idle") return idle(seat, Boolean(message.on));
  if (message.t === "taken") return void passed?.(seat, Number(message.gen));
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
  // Removing players is for the host who started the game: a guest host who carries it on removes nobody.
  if (room.role !== "host" || index === self || !seat || seat.kicked || seat.first || room.moved) return;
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
  announce(`${seats[self].name} removed ${seat.name} from the game.`);
}

// A new name for someone who is already in the lobby. Names in a running match stay as they are.
const renames = new Map();
function rename(seat, wanted) {
  const name = String(wanted ?? "").trim().slice(0, 24);
  if (room.phase !== "lobby") return "Names can be changed in the lobby, before the game starts.";
  if (!name) return "A name needs at least one letter.";
  if (seats.some((each) => each !== seat && !each.kicked && each.name.toLowerCase() === name.toLowerCase())) return `Someone in this game is already called ${name}.`;
  const old = seat.name, index = seats.indexOf(seat);
  seat.name = name;
  // What they said before keeps up with the new name, on every screen.
  const said = room.chat.filter((line) => line.seat === index && line.name === old);
  if (said.length) {
    said.forEach((line) => { line.name = name; });
    seats.forEach((each, at) => { if (at !== self && !each.kicked) send(each.conn, { t: "chats", lines: room.chat }); });
    chatListener(null);
    dirty = true;
  }
  return "";
}
/** Change this device's own name in the lobby. Resolves with { ok } or { ok: false, error }. */
export function renameMe(name) {
  if (room.role === "host") {
    const error = rename(seats[self], name);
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
  if (room.role === "host") { setFace(seats[self], myFace); publish(); }
  else if (room.role === "guest") send(hostConn, { t: "face", card: myFace });
}

/** A vote for or against a rematch on the final screen. It is only shown; the host decides. */
export function voteRematch(yes) {
  if (room.role === "host") { seats[self].vote = Boolean(yes); publish(); }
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
    Object.assign(seat, { conn, online: true, idle: false, heard: Date.now(), since: null, catching: back && room.phase === "playing", shown: 0, hidden: false, left: false, returning: false });
    if (!seat.catching) seat.auto = false;
    publish();
    send(conn, { t: "chats", lines: room.chat });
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
        dirty = true;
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
/** For the checks: what this device knows about the room. */
export function roomDebug() { return JSON.stringify({ role: room.role, link: room.link, you: room.you, self, takeover, gen, hostShown, between, standby: standby?.name ?? null, seats: seats.map((seat) => ({ name: seat.name, online: seat.online, shown: seat.shown, catching: seat.catching, auto: seat.auto, returning: seat.returning, hidden: seat.hidden, first: seat.first })) }); }
export function inStep(frameCount) {
  if (room.role !== "host") return true;
  return hostShown >= frameCount && seats.every((seat, index) => index === self || away(seat) || seat.catching || (seat.shown ?? 0) >= frameCount);
}

/** Something everyone at the table should hear, such as a friend dropping out. */
function announce(note) {
  seats.forEach((seat, index) => { if (index !== self) send(seat.conn, { t: "note", note }); });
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
  dirty = true;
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
  if (room.role === "host") idle(seats[self], Boolean(on));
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
  if (room.role !== "host" || !room.matchId || !seats[index] || index === self) return;
  try { if (await answerFor(index)) announce(`${seats[self].name} played for ${seats[index].name}.`); } catch { /* answered meanwhile */ }
}

let standingIn = false;
async function hostTick() {
  const now = Date.now();
  // Silence for this long is a drop that began when they were last heard, so the short wait is already over.
  for (const seat of seats.filter((seat, index) => index !== self)) if (seat.online && now - seat.heard > QUIET_MS) drop(seat, false, seat.heard);
  if (missing().map((seat) => seats.indexOf(seat)).join() !== missingKey) publish();   // a blip has become a wait
  if (alone() !== room.alone) { room.alone = alone(); tell(); }
  if (peer?.disconnected && !peer.destroyed) peer.reconnect();   // lost the code server: get listed again so friends can rejoin
  if (returnedAt && (now - returnedAt > RETURN_GRACE_MS || seats.every((seat, index) => index === self || seat.online || !seat.returning))) settleReturn();
  pickStandby();
  watchForGuestHost();
  handBack();
  if (dirty) persist();
  if (room.phase !== "playing" || !room.matchId || standingIn) return;
  standingIn = true;
  try {
    for (const [index, seat] of seats.entries()) {
      if (!seat.auto || !(seat.idle || (index !== self && (away(seat) || seat.catching)))) continue;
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
  chatFor(code);
  seats = [{ name: String(name ?? "").trim().slice(0, 24) || "Player", online: true, token: seatToken(), first: true }];
  self = 0; takeover = 0; standby = null; copyKey = null; hadStandby = false;
  banned.clear();
  Object.assign(room, { role: "host", code, phase: "lobby", settings, you: 0, matchId: null, link: "open", notice: "" });
  listen();
  publish();
}

/** Start serving the room on the connection that carries its code. */
function listen() {
  const mine = peer;
  peer.on("connection", (conn) => {
    // An address this device has given up must not answer any more.
    if (room.role !== "host" || peer !== mine) return void conn.on("open", () => conn.close());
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
}

// --- the host's own way back -----------------------------------------------------------------------
// The room and its match are kept on the host's device after every choice. If the page closes, reloads
// or the device restarts, opening the game again offers to resume under the same code.
const HOSTED_KEY = "rollandtroll-hosted";
const RETURN_GRACE_MS = 12000;   // how long friends get to reconnect to a returned host before the game plays for them
let dirty = false;
let saving = false;
let canSave = true;
let saveMisses = 0;
let returnedAt = 0;

/** Something about the match changed: keep the copy on this device up to date. */
export function roomChanged() { dirty = true; }

function recordOf(match) {
  return {
    code: room.code, at: Date.now(), match, settings: room.settings, banned: [...banned], self, takeover, standby: Boolean(standby), chat: room.chat,
    seats: seats.map((seat) => ({ name: seat.name, token: seat.token ?? "", auto: Boolean(seat.auto), kicked: Boolean(seat.kicked), left: Boolean(seat.left), big: Boolean(seat.big), first: Boolean(seat.first), face: seat.face ?? null })),
  };
}

async function persist() {
  if (room.role !== "host" || saving) return;
  saving = true;
  dirty = false;
  try {
    let match = null;
    if (room.phase === "playing" && room.matchId && !over && canSave) {
      // One failed attempt says little: a request cut off by a closing page fails too, and must not
      // replace the good copy on this device with an empty one.
      try { match = await api(`/api/match/${room.matchId}/save`); saveMisses = 0; } catch {
        if (++saveMisses >= 3) canSave = false;
        dirty = true;
        return;
      }
    }
    if (room.role !== "host") return;
    const record = recordOf(match);
    try { localStorage.setItem(HOSTED_KEY, JSON.stringify(record)); } catch { /* private browsing: nothing is kept */ }
    if (match && standby?.online) await sendCopy(record);
  } catch { /* private browsing: nothing is kept */ } finally {
    saving = false;
  }
}

function hosted() {
  try {
    const kept = JSON.parse(localStorage.getItem(HOSTED_KEY));
    if (kept && cleanCode(kept.code).length === CODE_LENGTH && Array.isArray(kept.seats) && kept.seats.length && Date.now() - kept.at < SEAT_KEPT_MS) return kept;
  } catch { /* nothing kept */ }
  return null;
}

/** The room this device was hosting, if its page closed without ending the game: { code, name, playing, friends }. */
export function savedRoom() {
  const kept = hosted();
  return kept && { code: kept.code, name: kept.seats[kept.self ?? 0]?.name ?? "", playing: Boolean(kept.match), friends: kept.seats.length - 1 };
}
export function forgetRoom() {
  try { localStorage.removeItem(HOSTED_KEY); } catch { /* nothing kept */ }
}

/** Open the saved room again under its code and play the match back to where it stopped.
 * Friends' devices keep trying the code, so they come back by themselves. */
export async function resumeRoom(onChange) {
  const kept = hosted();
  if (!kept) throw new Error("There is no game to resume on this device.");
  reset();
  if (chatCode !== kept.code || !room.chat.length) chatFor(kept.code, kept.chat ?? []);
  const mine = kept.self ?? 0;
  // If another device took the game over meanwhile, this one must not run a second copy: it joins as a player.
  if (kept.match && kept.standby && await findGuestHost(kept.code, kept.takeover ?? 0)) return stepDown(kept, onChange);
  let made = null;
  const began = Date.now();
  while (!made) {
    try { made = await openPeer(address(kept.code, kept.takeover ?? 0)); } catch (error) {
      // The connection service can hold a code for a while after its device vanished.
      if (error.type !== "unavailable-id") throw error;
      if (Date.now() - began > 90000) throw new Error("The game's code is still held by the old connection. Wait a minute and try again.");
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  peer = made;
  listener = onChange;
  banned.clear();
  for (const word of kept.banned ?? []) banned.add(word);
  self = mine; takeover = kept.takeover ?? 0; standby = null; copyKey = null; hadStandby = false;
  seats = kept.seats.map((seat, index) => index !== self
    ? { ...seat, online: false, since: Date.now(), returning: !seat.kicked }
    : { name: seat.name, face: seat.face ?? null, online: true, token: seat.token || seatToken() });
  Object.assign(room, { role: "host", code: kept.code, phase: "lobby", settings: kept.settings, you: self, matchId: null, link: "open", notice: "" });
  if (self) setRemote(localApi);
  if (kept.match) {
    let view;
    try { view = await api("/api/match/restore", { body: { restore: kept.match } }); } catch (error) {
      reset();
      forgetRoom();
      throw new Error(`The saved game could not be opened. ${error.message}`);
    }
    over = false;
    hostShown = 0;
    Object.assign(room, { phase: "playing", matchId: view.id });
  } else hostFirst();
  returnedAt = Date.now();
  listen();
  publish();
}

/** Friends who did not reconnect to a returned host in time: the game plays for them, and everyone is told. */
function settleReturn() {
  returnedAt = 0;
  const absent = seats.filter((seat, index) => index !== self && seat.returning && !seat.online);
  for (const seat of seats) seat.returning = false;
  if (room.phase === "lobby") {
    seats = seats.filter((seat) => !absent.includes(seat));
  } else {
    for (const seat of absent) seat.auto = true;
  }
  publish();
  if (absent.length && room.phase === "playing") {
    const names = absent.map((seat) => seat.name);
    const moved = movedFrom;
    seats.forEach((seat, index) => { if (index !== self) send(seat.conn, { t: "absent", names, moved: moved ? seats[self].name : null }); });
    tell({ absent: names, moved: moved ? seats[self].name : null });
  }
  movedFrom = false;
  if (settleNote) { announce(settleNote); tell({ note: settleNote }); settleNote = ""; }
}

// --- a guest host ---------------------------------------------------------------------------------
// One friend's device, a computer if there is one, is the standby. It loads the game engine in the
// background and receives a copy of the match after every choice. If the host vanishes, the standby
// plays the copy back and carries the game on under a second address that every device can work out
// from the code. The copy tells future dice and hidden cards, so it travels locked; the other friends
// hold the key and hand it over only once they have lost the host themselves.
const TAKEOVER_MS = 10000;   // how long the host must be gone before the standby takes the game over
const GUEST_HOSTS = 6;       // how many times a game can move on to another device
let takeover = 0;            // how many times this game has moved: 0 on the first host's device
let standby = null;          // host: the seat of the standby
let copyKey = null;          // host: { key, text } that locks the standby's copy
let hadStandby = false;      // host: a standby has had a copy, so the game may go on elsewhere
let movedFrom = false;       // host: this device has just taken the game over
let settleNote = "";         // host: what to tell everyone once they have found the new host
let aloneSince = 0;
let looking = false;

const address = (code, gen = 0) => PREFIX + code + (gen ? `-g${gen}` : "");
const toText = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const toBytes = (text) => Uint8Array.from(atob(text), (sign) => sign.charCodeAt(0));

/** Tests of the game that nobody can take over switch the standby off (on this computer only). */
function standbyOff() {
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) return false;
  try { return Boolean(localStorage.getItem("rollandtroll-test-no-standby")); } catch { return false; }
}

function pickStandby() {
  if (room.role !== "host" || standbyOff()) return;
  const fit = (seat, index) => index !== self && seat.online && !seat.hidden && !seat.kicked && !seat.auto && !seat.catching;
  let next = null;
  if (room.phase === "playing" && room.matchId && !over && canSave && takeover < GUEST_HOSTS && globalThis.crypto?.subtle) {
    const able = seats.filter(fit);
    // The first host, once back, is the one the game should return to.
    next = able.find((seat) => seat.first) ?? (standby && fit(standby, seats.indexOf(standby)) ? standby : null) ?? able.find((seat) => seat.big) ?? able[0] ?? null;
  }
  if (next === standby) return;
  send(standby?.conn, { t: "standby", on: false });
  standby = next;
  copyKey = null;   // whoever held the old key may be the standby now
  if (!standby) return publish();
  send(standby.conn, { t: "standby", on: true });
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"])
    .then(async (key) => { copyKey = { key, text: toText(await crypto.subtle.exportKey("raw", key)) }; publish(); })
    .catch(() => {});
}

/** The standby's copy of the room. Locked whenever another friend is there to hold the key. */
async function sendCopy(record) {
  const target = standby;
  const holders = seats.some((seat, index) => index !== self && seat !== target && seat.online && !seat.kicked);
  try {
    if (holders) {
      if (!copyKey) return void (dirty = true);   // the key is still being made: next round
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, copyKey.key, new TextEncoder().encode(JSON.stringify(record)));
      send(target.conn, { t: "copy", locked: true, iv: toText(iv), data: toText(data) });
    } else send(target.conn, { t: "copy", locked: false, record });
    hadStandby = true;
  } catch { /* no copy this round */ }
}

let between = false;
let passing = false;
let passed = null;
/** The app says whether the match stands between two races: the moment the game can move without anyone noticing. */
export function roomBetweenRaces(yes) {
  between = Boolean(yes);
  handBack();   // at once: quick picks can be over before the next round of hostTick
}
/** A guest host gives the game back to the first host, once that device is back and ready. */
function handBack() {
  if (room.role !== "host" || passing || !between || !room.moved || !standby?.first || !room.canPass || missing().length) return;
  passOn(false).then((done) => { if (done) tell({ steppedDown: true }); });
}

/** Hand the running game to the standby on purpose: the host leaves for good, or a guest host gives the
 * game back to the first host. Resolves true once the other device has it. */
export async function passOn(leaving) {
  if (room.role !== "host" || !standby?.online || passing || !room.matchId || over) return false;
  passing = true;
  try {
    const target = standby;
    const match = await api(`/api/match/${room.matchId}/save`);
    const record = recordOf(match);
    if (leaving) Object.assign(record.seats[self], { left: true, auto: true });
    const gen = await new Promise((resolve) => {
      passed = (seat, taken) => { if (seat === target) resolve(taken); };
      setTimeout(() => resolve(0), 20000);
      send(target.conn, { t: "take", record, leaving: Boolean(leaving) });
    });
    passed = null;
    if (!gen || room.role !== "host") return false;
    seats.forEach((seat, index) => { if (index !== self && seat !== target) send(seat.conn, { t: "moved", gen }); });
    const onChange = listener;
    const closing = peer;
    peer = null;
    forgetRoom();
    seats = [];
    reset();
    // The word that the game has moved gets a moment to go out; then the old address is gone for good.
    await new Promise((resolve) => setTimeout(resolve, 600));
    try { closing?.destroy(); } catch { /* gone */ }
    if (!leaving) {
      // Back to being a player in the same seat, on the device that hosts now.
      try { await stepDown({ code: record.code, self: record.self, seats: record.seats }, onChange); } catch (error) {
        room.notice = `The game moved to another device, and this one could not follow. ${error.message}`;
        onChange({ closed: true });
      }
    }
    return true;
  } catch (error) { console.warn("[room] passOn failed", error?.message, error?.stack); return false; } finally {
    passing = false;
    passed = null;
  }
}

/** Is a guest host running this game? Resolves with how often the game has moved, or 0. */
async function findGuestHost(code, from) {
  let probe;
  try { probe = await openPeer(); } catch { return 0; }
  try {
    return await new Promise((resolve) => {
      let open = GUEST_HOSTS - from;
      if (open <= 0) return resolve(0);
      const miss = () => { if (--open <= 0) resolve(0); };
      setTimeout(() => resolve(0), 9000);
      probe.on("error", (error) => { if (error.type === "peer-unavailable") miss(); });
      for (let gen = from + 1; gen <= GUEST_HOSTS; gen++) {
        let conn;
        try { conn = probe.connect(address(code, gen), { reliable: true }); } catch { miss(); continue; }
        conn.on("open", () => resolve(gen));
        conn.on("error", () => {});
      }
    });
  } finally {
    setTimeout(() => { try { probe.destroy(); } catch { /* gone */ } }, 200);
  }
}

/** Another device runs this game now: this one takes its old seat as a player. */
async function stepDown(kept, onChange) {
  const mine = kept.seats[kept.self ?? 0];
  forgetRoom();
  try { localStorage.setItem(SEAT_KEY, JSON.stringify({ code: kept.code, name: mine.name, tokens: [mine.token, seatToken()].filter(Boolean), at: Date.now() })); } catch { /* asks the new host instead */ }
  await joinRoom(kept.code, mine.name, onChange);
}

/** A host whose friends have all gone quiet may simply have been offline: the game may have moved on without it. */
function watchForGuestHost() {
  if (room.role !== "host" || room.phase !== "playing" || !hadStandby || looking) return;
  const friends = seats.filter((seat, index) => index !== self && !seat.kicked && !seat.left);
  if (!friends.length || friends.some((seat) => seat.online)) { aloneSince = 0; return; }
  aloneSince ||= Date.now();
  if (Date.now() - aloneSince < TAKEOVER_MS || peer?.disconnected) return;
  looking = true;
  const kept = hosted();
  const onChange = listener;
  findGuestHost(room.code, takeover).then(async (gen) => {
    if (!gen || room.role !== "host" || !kept) return;
    const closing = peer;
    peer = null;
    seats = [];
    reset();
    try { closing?.destroy(); } catch { /* gone */ }
    try { await stepDown(kept, onChange); onChange({ steppedDown: true, found: true }); } catch (error) { room.notice = error.message; onChange({ closed: true }); }
  }).finally(() => { looking = false; });
}

/** On a guest host, the device's own requests go to its own engine, from its own seat. */
function localApi(path, options) {
  if (!options && /^\/api\/match\/[0-9a-f]+\?since=\d+$/.test(path)) return api(`${path}&viewer=${self}`);
  if (options?.body && /^\/api\/match\/[0-9a-f]+\/act$/.test(path)) return api(path, { ...options, body: { ...options.body, player: self } });
  return api(path, options);
}

// What the standby holds while it is a friend.
let amStandby = false;
let copy = null;        // the newest copy from the host, locked or not
let heldKey = null;     // a friend who is not the standby keeps the key
let gen = 0;            // how often the game this device sits in has moved
let taking = false;

async function openCopy(key) {
  if (!copy) return null;
  if (!copy.locked) return copy.record;
  if (!key) return null;
  try {
    const made = await crypto.subtle.importKey("raw", toBytes(key), "AES-GCM", false, ["decrypt"]);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: toBytes(copy.iv) }, made, toBytes(copy.data))));
  } catch { return null; }
}

/** The standby carries the game on: same seats, same match, on this device from now on. */
async function takeOver(key, given = null) {
  if (taking || room.role !== "guest") return;
  taking = true;
  try {
    const record = given?.record ?? await openCopy(key);
    const me = room.you;
    if (!record?.match || !record.seats?.[me] || (record.takeover ?? 0) >= GUEST_HOSTS) return;
    const next = (record.takeover ?? 0) + 1;
    const view = await api("/api/match/restore", { body: { restore: record.match } });
    const made = await openPeer(address(record.code, next));
    if (room.role !== "guest" || (!given && room.link !== "lost")) { made.destroy(); return; }   // the host came back meanwhile
    if (given) { send(hostConn, { t: "taken", gen: next }); await new Promise((resolve) => setTimeout(resolve, 300)); }
    const links = [...mesh.values()];
    for (const entry of links) send(entry.conn, { ...meshState(), moved: next });
    mesh.clear();
    setTimeout(() => { for (const entry of links) { try { entry.conn.close(); } catch { /* gone */ } } }, 1000);
    const onChange = listener;
    const old = peer;
    peer = null;
    failCalls();
    reset();
    setTimeout(() => { try { old?.destroy(); } catch { /* gone */ } }, 1000);
    try { localStorage.removeItem(SEAT_KEY); } catch { /* nothing kept */ }
    peer = made;
    listener = onChange;
    banned.clear();
    for (const word of record.banned ?? []) banned.add(word);
    self = me; takeover = next; standby = null; copyKey = null; hadStandby = false; movedFrom = !given;
    const from = record.seats[record.self ?? 0]?.name ?? "";
    settleNote = !given ? "" : given.leaving ? `${from} left the game. ${record.seats[self].name} is hosting now.` : `${record.seats[self].name} is hosting again.`;
    seats = record.seats.map((seat, index) => index !== self
      ? { ...seat, online: false, since: Date.now(), returning: !seat.kicked && !seat.left }
      : { name: seat.name, face: seat.face ?? null, online: true, token: seat.token || seatToken(), big: seat.big, first: seat.first });
    over = false;
    canSave = true;
    Object.assign(room, { role: "host", code: record.code, phase: "playing", settings: record.settings, you: self, matchId: view.id, link: "open", notice: "" });
    setRemote(localApi);
    returnedAt = Date.now();
    listen();
    publish();
    tell({ tookOver: true });
  } catch (error) { console.warn("[room] takeOver failed", error?.message, error?.stack); /* another round, or the waiting clock decides */ } finally {
    taking = false;
  }
}

export function shareSettings(settings) {
  if (room.role !== "host") return;
  room.settings = settings;
  publish();
}

/** The names of the friends in seat order, for starting the match. */
export function friendNames() { return seats.filter((seat, index) => index !== self).map((seat) => seat.name); }

export function roomPlaying(matchId) {
  if (room.role !== "host") return;
  canSave = true;
  hostShown = 0;
  over = false;
  canSave = true;
  for (const seat of seats) Object.assign(seat, { shown: 0, auto: false, catching: false, vote: null });
  Object.assign(room, { phase: "playing", matchId });
  publish();
}

/** Between matches the device that hosts sits in the first seat, where a new match expects it. */
function hostFirst() {
  const me = seats[self];
  seats = [me, ...seats.filter((seat) => seat !== me)];
  self = 0;
  room.you = 0;
  setRemote(null);
  if (standby) { send(standby.conn, { t: "standby", on: false }); standby = null; }
}

export function roomToLobby() {
  if (room.role !== "host") return;
  Object.assign(room, { phase: "lobby", matchId: null });
  for (const seat of seats.filter((seat, index) => index !== self)) if (!seat.online) { seat.conn?.close(); }
  const me = seats[self];
  seats = seats.filter((seat) => seat === me || (seat.online && !seat.kicked));
  hostFirst();
  for (const seat of seats) Object.assign(seat, { vote: null, auto: false, catching: false, idle: false });
  publish();
}

// --- joining ---------------------------------------------------------------------------------------
let hostConn = null;
let hostAt = 0;
let heard = 0;
let lostAt = 0;
let nextCall = 1;
const dialling = new Set();   // the addresses being tried, by how often the game has moved
let redial = null;
const calls = new Map();

let fallbackToken = "";
// --- friends without their host --------------------------------------------------------------------
// Friends are only linked to the host. When the host goes, they find each other (the host handed out
// everyone's address) and share one waiting clock: how long is left, who added a minute, who left.
const WAIT_MS = 180000;   // how long friends wait for a host who vanished, before anyone adds a minute
const ADD_MS = 60000;
let peers = [];            // the other devices' addresses, by seat
let myName = "";
const mesh = new Map();    // address -> { conn, name, hostLost }
let wait = null;           // { base, adds: [{ id, name }], gone: [names], dropped: [names] }
let hasStandby = false;    // the host has told this device that a standby holds a copy of the match

function waitLength() {
  if (["localhost", "127.0.0.1"].includes(location.hostname)) {
    try { const ms = Number(localStorage.getItem("rollandtroll-test-wait")); if (ms > 0) return ms; } catch { /* the real one */ }
  }
  return WAIT_MS;
}

function closeMesh() {
  for (const entry of mesh.values()) { try { entry.conn.close(); } catch { /* gone */ } }
  mesh.clear();
}

function meshState() {
  // A friend who has lost the host hands the key to the standby's copy to the others.
  return { t: "mesh", name: myName, hostLost: room.link === "lost", left: wait ? wait.base - Date.now() : null, adds: wait?.adds ?? [], gone: wait?.gone ?? [], key: room.link === "lost" ? heldKey : null };
}
function tellMesh() {
  const state = meshState();
  for (const entry of mesh.values()) send(entry.conn, state);
}

/** Another friend's device, reached directly. Both sides say what they know about the wait. */
function wireMesh(conn) {
  const entry = { conn, name: "", hostLost: false };
  conn.on("open", () => { mesh.set(conn.peer, entry); send(conn, meshState()); });
  conn.on("data", (raw) => {
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (message.t !== "mesh") return;
    entry.name = String(message.name ?? "").slice(0, 24);
    entry.hostLost = Boolean(message.hostLost);
    if (typeof message.key === "string" && entry.hostLost) entry.key = message.key;
    // The standby has taken the game over: go to its address right away.
    if (Number.isInteger(message.moved) && message.moved > gen && message.moved <= GUEST_HOSTS && room.link === "lost") { gen = message.moved; dialling.clear(); redial?.(); }
    if (wait) wait.dropped = wait.dropped.filter((name) => name !== entry.name);
    if (wait && entry.hostLost) {
      // One clock for everyone: the earliest deadline, plus a minute for each press anyone made.
      if (Number.isFinite(message.left)) wait.base = Math.min(wait.base, Date.now() + message.left);
      for (const add of message.adds ?? []) if (add?.id && !wait.adds.some((each) => each.id === add.id)) wait.adds.push({ id: String(add.id), name: String(add.name ?? "").slice(0, 24) });
      for (const name of message.gone ?? []) if (!wait.gone.includes(name)) wait.gone.push(String(name).slice(0, 24));
    }
    watchWait();
  });
  conn.on("close", () => {
    if (mesh.get(conn.peer) !== entry) return;
    mesh.delete(conn.peer);
    if (wait && entry.hostLost && entry.name && !wait.gone.includes(entry.name) && !wait.dropped.includes(entry.name)) wait.dropped.push(entry.name);
    watchWait();
  });
  conn.on("error", () => {});
}

/** While the host is out of reach: keep in touch with the other friends and work out what to show. */
function watchWait() {
  if (room.role !== "guest" || room.link !== "lost" || !wait || room.phase !== "playing") return;
  const mine = peer?.id;
  for (const address of peers) {
    // Of two friends, the one with the lower address calls the other.
    if (!address || address === mine || mesh.has(address) || !(mine < address) || !peer || peer.disconnected) continue;
    try { wireMesh(peer.connect(address, { reliable: true, metadata: { mesh: true } })); } catch { /* next round */ }
  }
  const others = [...mesh.values()];
  const friends = peers.filter((address) => address && address !== mine).length;
  let hostGone;
  if (others.some((entry) => entry.hostLost)) hostGone = true;                    // they lost the host too
  else if (others.length) hostGone = false;                                       // they still have the host: it is this device
  else if (friends) hostGone = wait.seen;                                         // nobody reachable now: keep what was known
  else hostGone = !peer?.disconnected && navigator.onLine !== false;              // the only friend: go by the own connection
  if (hostGone) wait.seen = true;
  // The standby carries the game on once the host has been gone a while and another friend agrees,
  // or it is the only friend and its own connection is fine.
  const key = others.find((entry) => entry.hostLost && entry.key)?.key ?? null;
  if (hostGone && amStandby && copy && Date.now() - lostAt >= TAKEOVER_MS && (!copy.locked || key) && !peer?.disconnected) takeOver(key);
  const until = wait.base + ADD_MS * wait.adds.length;
  const before = JSON.stringify(room.wait);
  // While a standby is about to take over, nobody needs to decide anything yet.
  const moving = hasStandby && Date.now() - lostAt < TAKEOVER_MS + 15000;
  room.wait = hostGone ? { until, adds: wait.adds.map((add) => add.name), gone: [...wait.gone], dropped: [...wait.dropped], moving } : null;
  if (hostGone && Date.now() > until) {
    // Time is up: the game ends on this device. The seat is kept, in case the host opens the game again.
    failCalls();
    reset();
    return tell({ waitOver: true });
  }
  if (JSON.stringify(room.wait) !== before) tell();
}

/** Anyone waiting for the host can give them another minute. Everyone sees who did. */
export function addMinute() {
  if (!wait || !room.wait) return;
  wait.adds.push({ id: crypto.randomUUID(), name: myName });
  tellMesh();
  watchWait();
}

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

/** Requests that can no longer be answered: all of them, or those sent over one connection. */
function failCalls(conn = null) {
  for (const [id, call] of calls) {
    if (conn && call.conn !== conn) continue;
    calls.delete(id);
    call.reject(Object.assign(new Error("Reconnecting to the host…"), { offline: true }));
  }
}

function remoteApi(path, options) {
  return new Promise((resolve, reject) => {
    if (!hostConn?.open) return reject(Object.assign(new Error("Reconnecting to the host…"), { offline: true }));
    const id = nextCall++;
    const conn = hostConn;
    calls.set(id, { resolve, reject, conn });
    send(conn, { t: "rpc", id, method: options ? options.method ?? "POST" : "GET", path, body: options?.body });
    // A host that vanished mid-answer never replies: the screen asks again instead of waiting for ever.
    setTimeout(() => { if (calls.delete(id)) reject(Object.assign(new Error("Reconnecting to the host…"), { offline: true })); }, 8000);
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

/** Try every address the game can be at: the code's own, and those of guest hosts from the newest known on. */
function dial(name, first, claim = null) {
  if (!peer || peer.destroyed) return;
  if (peer.disconnected) { peer.reconnect(); return; }
  for (let at = first ? 0 : gen; at <= Math.min(GUEST_HOSTS, first ? GUEST_HOSTS : gen + 1); at++) dialAt(at, name, first, claim);
}

function dialAt(at, name, first, claim) {
  if (dialling.has(at)) return;
  dialling.add(at);
  let conn;
  // The browser can refuse a new connection outright while the network is down: try again on the next round.
  try { conn = peer.connect(address(room.code, at), { reliable: true }); } catch { conn = null; }
  if (!conn) { dialling.delete(at); return; }
  const giveUp = setTimeout(() => { if (!conn.open) { dialling.delete(at); conn.close(); } }, 8000);
  conn.on("open", () => {
    clearTimeout(giveUp);
    dialling.delete(at);
    // Of two devices that both answer, the one the game moved to last is the one that counts.
    if (hostConn?.open && hostAt > at) return conn.close();
    const old = hostConn;
    hostConn = conn;
    hostAt = at;
    old?.close();
    heard = Date.now();
    const kept = savedSeat();
    send(conn, { t: "join", code: CODE, name, face: myFace, token: seatToken(), spare: kept?.code === room.code ? kept.tokens : [], claim, big: matchMedia("(pointer: fine)").matches && innerWidth >= 900 });
  });
  conn.on("data", (raw) => {
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (conn !== hostConn) return;
    heard = Date.now();
    if (message.t === "room") {
      lostAt = 0;
      peers = Array.isArray(message.peers) ? message.peers : [];
      if ((message.gen ?? 0) !== gen) { amStandby = false; copy = null; }
      gen = message.gen ?? 0;
      heldKey = typeof message.key === "string" ? message.key : null;
      hasStandby = Boolean(message.standby) || amStandby;
      myName = message.players[message.you]?.name ?? name;
      if (wait) { wait = null; closeMesh(); }
      room.wait = null;
      const pause = message.pause && { people: message.pause.people, until: Date.now() + message.pause.left };
      Object.assign(room, { seated: true, phase: message.phase, players: message.players, tally: message.tally ?? null, settings: message.settings, you: message.you, matchId: message.matchId, link: "open", pause, lostAt: 0 });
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
    } else if (message.t === "chat") {
      const [line] = chatLines([message.line]);
      if (line) keepChat(line);
    } else if (message.t === "chats") {
      chatFor(chatCode, message.lines);
    } else if (message.t === "standby") {
      amStandby = Boolean(message.on);
      if (!amStandby) copy = null;
      else api("/api/cast").catch(() => {});   // loads the game engine in the background
    } else if (message.t === "take") {
      // The host hands the game over on purpose. The engine was loaded when this device became the standby.
      if (message.record) takeOver(null, { record: message.record, leaving: Boolean(message.leaving) });
    } else if (message.t === "moved") {
      // The game goes on at another device's address.
      if (Number.isInteger(message.gen) && message.gen > gen) { gen = message.gen; hasStandby = true; hostConn = null; failCalls(conn); conn.close(); lost(); dialling.clear(); redial?.(); }
    } else if (message.t === "copy") {
      if (amStandby) { copy = message; hasStandby = true; }
    } else if (message.t === "who") {
      if (first?.pending()) first.reject(Object.assign(new Error("Who are you?"), { seats: message.seats }));
    } else if (message.t === "absent") {
      tell({ absent: message.names, moved: message.moved ?? null });
    } else if (message.t === "host-away") {
      // The host's page closed or reloaded. The room is not over: the host can open it again.
      if (hostConn === conn) { hostConn = null; failCalls(conn); conn.close(); lost(); }
    } else if (message.t === "removed") {
      end(REMOVED, true);
    } else if (message.t === "refused") {
      if (first?.pending()) first.reject(new Error(message.reason)); else end(message.reason);
    } else if (message.t === "closed") {
      end("The host ended the game.");
    }
  });
  conn.on("close", () => { clearTimeout(giveUp); failCalls(conn); if (conn === hostConn) { hostConn = null; lost(); } });
  conn.on("error", () => { clearTimeout(giveUp); dialling.delete(at); });
}

function lost() {
  if (room.role !== "guest" || room.link === "lost") return;
  failCalls();
  lostAt ||= Date.now();
  Object.assign(room, { link: "lost", lostAt, pause: null });
  wait = { base: lostAt + waitLength(), adds: [], gone: [], dropped: [], seen: false };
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
  chatFor(room.code);
  hostConn = null; hostAt = 0; heard = 0; lostAt = 0; dialling.clear();
  let done = false;
  try {
    await new Promise((resolve, reject) => {
      const first = { resolve: () => { done = true; resolve(); }, reject: (error) => { done = true; reject(error); }, pending: () => !done };
      // Other friends call this device directly when the host is out of reach.
      peer.on("connection", (conn) => { if (conn.metadata?.mesh) wireMesh(conn); else conn.close(); });
      let misses = 0;
      peer.on("error", (error) => {
        // The error names the address that did not answer.
        if (error.type === "peer-unavailable") {
          const at = Number(String(error.message).match(/-g(\d)\b/)?.[1] ?? 0);
          dialling.delete(at);
          if (!done && ++misses > GUEST_HOSTS) first.reject(new Error("No game is running with that code. Check the code with your host, or try another one."));
        } else dialling.clear();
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
    tellMesh();
    watchWait();
  }, 2000);
  keepAwake();
}

/** Try to reach the host again right now, for the Rejoin button. */
export function rejoinNow() {
  if (room.role !== "guest" || room.link !== "lost") return;
  dialling.clear();
  redial?.();
}

/** Leave the room. A host leaving closes it for everyone. A friend whose page only closed keeps their seat. */
export function leaveRoom(keep = false) {
  if (room.role === "host") {
    // Ending the game closes the room for good. A page that only closes keeps it on this device.
    for (const seat of seats.filter((seat, index) => index !== self)) send(seat.conn, { t: keep ? "host-away" : "closed" });
    if (keep) { try { const kept = hosted(); if (kept) localStorage.setItem(HOSTED_KEY, JSON.stringify({ ...kept, at: Date.now() })); } catch { /* nothing kept */ } }
    else forgetRoom();
  }
  else if (room.role === "guest") {
    send(hostConn, { t: keep ? "away" : "leave" });
    // Friends waiting for the host together hear that this one has gone.
    if (wait && !keep) { wait.gone.push(myName); tellMesh(); }
    if (!keep) forgetSeat();
  }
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
