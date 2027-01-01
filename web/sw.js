// Keeps a whole copy of the game on the device, so a solo game opens and plays without internet and later
// visits start from the device instead of the network.
//
// The rules that keep versions straight:
// - A build is all or nothing. The new copy is fetched in full beside the old one and every file is checked
//   against the build's list before the copy counts. A page is only ever served files from one build.
// - A new build never takes over a page that is open. The page decides when (see offline.js): on the title
//   screen, or before hosting or joining a game with friends, and then it reloads at once.
// - Files that did not change are copied from the old build on the device, not downloaded again.
//
// `make site` fills in the two values below. From the source folder they are empty and this file does nothing.
const BUILD = /*BUILD*/null/*BUILD*/;
const FILES = /*FILES*/{}/*FILES*/;   // path inside the site -> SHA-256 of the file

if (BUILD) {
  const scope = self.registration.scope;
  const PREFIX = `rollandtroll:${scope}:`;   // other games and test builds on the same address keep their own copies
  const NAME = PREFIX + BUILD;
  const LIST = new URL("__build-files.json", scope).href;   // written last: a copy that has it is complete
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

  async function install() {
    const older = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith(PREFIX) || name === NAME) continue;
      const cache = await caches.open(name);
      const list = await cache.match(LIST).then((reply) => reply?.json()).catch(() => null);
      if (list) older.push({ cache, list });
    }
    const cache = await caches.open(NAME);
    const have = new Set((await cache.keys()).map((request) => request.url));   // an install that was cut short goes on
    const todo = Object.entries(FILES).filter(([path]) => !have.has(at(path)));
    const work = async () => {
      for (let next = todo.pop(); next; next = todo.pop()) {
        const [path, hash] = next;
        let copy = null;
        for (const old of older) if (old.list[path] === hash && (copy = await old.cache.match(at(path)))) break;
        await cache.put(at(path), copy ?? await fetchChecked(path, hash));
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    await cache.put(LIST, new Response(JSON.stringify(FILES), { headers: { "Content-Type": "application/json" } }));
  }

  self.addEventListener("install", (event) => event.waitUntil(install()));

  self.addEventListener("activate", (event) => event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== NAME) await caches.delete(name);
  })()));

  // Messages from the page, answered with true or false on the port that came along.
  // "take-over": a waiting build replaces the one in use. Not while another window is open: that one may be in
  //   the middle of a race, and the pictures it still has to load must come from its own build.
  // { claim: build }: on the very first visit, serve the page that is open too, if it is of this same build.
  self.addEventListener("message", (event) => event.waitUntil((async () => {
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
