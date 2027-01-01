// The page's side of playing without internet (sw.js keeps the copy of the game on the device), and of
// moving to a new version of the game without ever mixing two versions in one page.
//
// A new version is downloaded beside the one in use and waits. It takes over, with a reload, only
// - on the title screen, where nothing is lost, or
// - when someone is about to host or join a game with friends (freshen), so friends meet on one version.
// Anywhere else, or while the game is open in a second window, it waits until the game is next opened.
import { BUILD } from "./build.js";

// Test builds on raw.githack.com have a new address each time, and their copies would pile up on the device:
// there it is only on when the link ends in ?offline.
const wanted = !location.hostname.endsWith("githack.com") || new URLSearchParams(location.search).has("offline");
const workers = "serviceWorker" in navigator && BUILD !== "dev" && wanted;
const container = navigator.serviceWorker;
let registration = null;
let starting = null;
let resting = () => false;
let controlled = workers && Boolean(container.controller);
let moving = false;      // this page asked for the new version and reloads when it has taken over
let due = false;         // another window moved this one to the new version mid-game: reload at the next calm moment
let checked = 0;

const wait = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));

/** Asks a service worker to do something; true when it did. Null when it could not, or did not answer in time. */
function ask(worker, message, patience = 4000) {
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise((resolve) => { port1.onmessage = ({ data }) => resolve(data); });
  worker.postMessage(message, [port2]);
  return Promise.race([answer, wait(patience, null)]);
}

/** Hands the page to the version that is downloaded and waiting. True when a reload is on its way. */
async function takeOver() {
  const waiting = registration?.waiting;
  if (!waiting || !container.controller) return false;
  moving = true;
  const done = await ask(waiting, "take-over");
  if (!done) moving = false;
  return Boolean(done);
}

/** Resolves when a worker has finished downloading its version: true when it is whole. */
const settled = (worker) => new Promise((resolve) => {
  const look = () => {
    if (worker.state === "installing") return;
    worker.removeEventListener("statechange", look);
    resolve(worker.state !== "redundant");
  };
  worker.addEventListener("statechange", look);
  look();
});

/** The extras that are not needed to play, a few at a time for as long as the page is open. */
let fetching = false;
async function fetchRest() {
  if (fetching || !container.controller) return;
  fetching = true;
  while (await ask(container.controller, "more", 120000) === false);
  fetching = false;
}

async function check() {
  checked = Date.now();
  try { await registration.update(); } catch { /* offline, or the site is out of reach: the copy on the device plays on */ }
}

async function start() {
  container.addEventListener("controllerchange", () => {
    if (!controlled) { controlled = true; return; }   // the first copy took its place: same version, nothing to reload
    if (moving || resting()) location.reload(); else due = true;
  });
  try {
    // updateViaCache "none": the check for a new version always asks the site, never the browser's own cache.
    registration = await container.register(new URL("./sw.js", import.meta.url), { updateViaCache: "none" });
  } catch { return; }
  checked = Date.now();
  const arrived = async (worker) => {
    if (!worker || !await settled(worker)) return;
    if (container.controller) { if (resting()) takeOver(); return; }
    await container.ready;
    if (await ask(registration.active, { claim: BUILD })) fetchRest();
  };
  registration.addEventListener("updatefound", () => arrived(registration.installing));
  arrived(registration.installing ?? registration.waiting);
  fetchRest();
  addEventListener("online", fetchRest);
  // A game left open for days still hears about new versions: look again when the window comes back.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - checked > 30 * 60 * 1000) check(); });
}

/** Keeps the game on this device from now on. `calm` says whether a reload right now would lose nothing.
 * `later` holds back the first download, for a friend on an invite link who needs the line for the game. */
export function startOffline(calm, later = false) {
  resting = calm;
  if (!workers || starting || (later && !controlled)) return;
  if (!controlled && navigator.connection?.saveData) return;   // a phone that saves data is not sent the whole game
  starting = start();
}

/** Called when the page reaches the title screen. */
export function rest() {
  if (!workers || !resting()) return;
  if (due) location.reload(); else takeOver();
}

/** Before a game with friends: makes sure this is the newest version. True when the page is about to reload
 * into a newer one, and the caller stops what it was doing. False when this version is current, or no newer
 * one could be fetched. `before` runs ahead of the reload, to leave a note for the page that follows. */
export async function freshen(before = () => {}) {
  if (!workers || !container.controller) return false;
  await starting;
  if (!registration) return false;
  if (!registration.waiting && !registration.installing) await Promise.race([check(), wait(5000)]);
  // Only files that changed are downloaded, so this is short. A slow line gets 30 seconds.
  if (registration.installing) await Promise.race([settled(registration.installing), wait(30000)]);
  if (!registration.waiting) return false;
  before();
  const moved = await takeOver();
  if (moved) setTimeout(() => location.reload(), 5000);   // in case the browser never says that it took over
  return moved;
}
