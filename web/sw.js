// Keeps a whole copy of the game on the device, so a solo game opens and plays without internet and later
// visits start from the device instead of the network.
//
// The rules that keep versions straight:
// - The game itself is all or nothing. Every file it needs to play is fetched beside the old copy and checked
//   against the build's list before the new copy counts. Scripts, rules, styles and everything a race shows
//   always come from one build.
// - On a first visit the big extras (LATER: the sounds and songs, the racers' moving pictures and the manual's
//   paintings) follow while the page is open, so solo play works offline much sooner. Until they are there a
//   racer stands still and a simple tune plays, which the game does for a slow line too. A build that replaces
//   a full copy is fetched in full first.
// - A new build never takes over a page that is open. The page decides when (see offline.js): on the title
//   screen, or before hosting or joining a game with friends, and then it reloads at once.
// - Files that did not change are copied from the old build on the device, not downloaded again.
//
// `make site` fills in the three values below. From the source folder they are empty and this file does nothing.
const BUILD = /*BUILD*/null/*BUILD*/;
const FILES = /*FILES*/{}/*FILES*/;   // path inside the site -> SHA-256 of the file
const LATER = /*LATER*/[]/*LATER*/;   // the extras, in the order they are fetched

if (BUILD) {
  const scope = self.registration.scope;
  const PREFIX = `rollandtroll:${scope}:`;   // other games and test builds on the same address keep their own copies
  const NAME = PREFIX + BUILD;
  const LIST = new URL("__build-files.json", scope).href;   // written once the game can be played from this copy
  const FULL = new URL("__build-full", scope).href;         // written once the extras are there too
  const at = (path) => new URL(path, scope).href;

  const hex = async (buffer) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", buffer))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

  async function fetchChecked(path, hash) {
    // First by asking the server whether the browser's own copy is still right; if the answer is not this
    // build's file (a publish still spreading), once more past every cache. Still wrong: try at the next visit.
    for (const mode of ["no-cache", "reload"]) {
      const reply = await fetch(at(path), { cache: mode });
      if (!reply.ok) throw new Error(`${path}: ${reply.status}`);
      const body = await reply.arrayBuffer();
      if (await hex(body) === hash) return new Response(body, { headers: { "Content-Type": reply.headers.get("Content-Type") ?? "application/octet-stream" } });
    }
    throw new Error(`${path} is not the file of build ${BUILD}`);
  }

  /** Put these files in the cache, from an older copy on the device where they are the same. */
  async function collect(cache, paths, older = [], onlyOld = false) {
    const have = new Set((await cache.keys()).map((request) => request.url));   // a download that was cut short goes on
    const todo = paths.filter((path) => !have.has(at(path)));
    const work = async () => {
      for (let path = todo.shift(); path; path = todo.shift()) {
        let copy = null;
        for (const old of older) if (old.list[path] === FILES[path] && (copy = await old.cache.match(at(path)))) break;
        if (copy || !onlyOld) await cache.put(at(path), copy ?? await fetchChecked(path, FILES[path]));
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
  }

  async function install() {
    const older = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith(PREFIX) || name === NAME) continue;
      const cache = await caches.open(name);
      const list = await cache.match(LIST).then((reply) => reply?.json()).catch(() => null);
      if (list) older.push({ cache, list, full: Boolean(await cache.match(FULL)) });
    }
    const cache = await caches.open(NAME);
    const later = new Set(LATER);
    await collect(cache, Object.keys(FILES).filter((path) => !later.has(path)), older);
    // Nobody who had everything goes back to a part of it. Otherwise take along what the old copy has.
    const full = older.some((old) => old.full);
    await collect(cache, LATER, older, !full);
    if (full) await cache.put(FULL, new Response("yes"));
    await cache.put(LIST, new Response(JSON.stringify(FILES), { headers: { "Content-Type": "application/json" } }));
  }

  /** The next few extras. True when there is nothing left to fetch. */
  async function more() {
    const cache = await caches.open(NAME);
    if (await cache.match(FULL)) return true;
    const have = new Set((await cache.keys()).map((request) => request.url));
    const missing = LATER.filter((path) => !have.has(at(path)));
    await collect(cache, missing.slice(0, 12));
    if (missing.length > 12) return false;
    await cache.put(FULL, new Response("yes"));
    return true;
  }

  self.addEventListener("install", (event) => event.waitUntil(install()));

  self.addEventListener("activate", (event) => event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== NAME) await caches.delete(name);
  })()));

  // Messages from the page, answered with true or false on the port that came along.
  // "take-over": a waiting build replaces the one in use. Not while another window is open: that one may be in
  //   the middle of a race, and the pictures it still has to load must come from its own build.
  // "more": fetch the next extras; false means ask again, null that it did not work now.
  // { claim: build }: on the very first visit, serve the page that is open too, if it is of this same build.
  self.addEventListener("message", (event) => event.waitUntil((async () => {
    if (event.data === "more") return event.ports[0]?.postMessage(await more().catch(() => null));
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const alone = windows.filter((each) => each.url.startsWith(scope)).every((each) => each.id === event.source?.id);
    let done = false;
    if (event.data === "take-over" && alone) { done = true; await self.skipWaiting(); }
    else if (event.data?.claim === BUILD && alone) { done = true; await self.clients.claim(); }
    event.ports[0]?.postMessage(done);
  })()));

  self.addEventListener("fetch", (event) => {
    const { request } = event;
    if (request.method !== "GET" || !request.url.startsWith(scope)) return;
    let path;
    try { path = decodeURIComponent(new URL(request.url).pathname.slice(new URL(scope).pathname.length)) || "index.html"; } catch { return; }
    if (!Object.hasOwn(FILES, path)) return;   // not part of the game (the local server's api, for one): the network's business
    event.respondWith(caches.open(NAME).then((cache) => cache.match(at(path))).then((hit) => hit ?? fetch(request)));
  });
} else {
  // A source-folder copy that somehow got registered: step aside.
  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("activate", (event) => event.waitUntil(self.registration.unregister()));
}
