// Solo play without internet, and moving to a new version without mixing two.
// Serves a built site itself and plays "publishing" by swapping its files. Needs `make site` first and
// tools/signal_server.cjs running.
// Example: node tools/test_offline.cjs _site chromium 9000
const { chromium, firefox } = require("playwright");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const [site = "_site", browserName = "chromium", signalPort = "9000"] = process.argv.slice(2);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".zip": "application/zip" };
const errors = [];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "offline-"));

/** A copy of the site with a changed tagline (a script) and style sheet, stamped as its own build. */
function build(name) {
  const dir = path.join(work, name);
  fs.cpSync(site, dir, { recursive: true });
  const config = path.join(dir, "config.js");
  fs.writeFileSync(config, fs.readFileSync(config, "utf8").replace(/TAGLINE = ".*"/, `TAGLINE = "Version ${name}"`));
  fs.appendFileSync(path.join(dir, "styles.css"), `\n/* ${name} */\n`);
  execFileSync("python3", [path.join(__dirname, "build_site.py"), "--stamp", dir]);
  return dir;
}

/** Serves files like GitHub Pages does, ten minutes in the browser's cache included. */
function serve(root, port) {
  const host = { root, log: [], broken: null, sockets: new Set(), held: null };
  host.up = () => new Promise((resolve) => {
    host.server = http.createServer((request, response) => {
      const name = decodeURIComponent(new URL(request.url, "http://x").pathname).slice(1) || "index.html";
      host.log.push(name);
      const file = path.join(host.broken?.name === name ? host.broken.root : host.root, name);
      if (host.held?.test(name)) return;   // no answer
      if (!fs.existsSync(file)) { response.writeHead(404); return response.end("no"); }
      const body = fs.readFileSync(file);
      const etag = `"${require("node:crypto").createHash("md5").update(body).digest("hex")}"`;
      const head = { "Content-Type": TYPES[path.extname(name)] ?? "application/octet-stream", "Cache-Control": "max-age=600", ETag: etag };
      if (request.headers["if-none-match"] === etag) { response.writeHead(304, head); return response.end(); }
      response.writeHead(200, head); response.end(body);
    });
    host.server.on("connection", (socket) => { host.sockets.add(socket); socket.on("close", () => host.sockets.delete(socket)); });
    host.server.listen(port, "127.0.0.1", resolve);
  });
  host.down = () => new Promise((resolve) => { host.server.close(resolve); for (const socket of host.sockets) socket.destroy(); });
  return host;
}

(async () => {
  const [one, two, three] = ["one", "two", "three"].map(build);
  const pages = serve(one, 8123), other = serve(one, 8124);
  await pages.up(); await other.up();
  const home = "http://127.0.0.1:8123/";
  const browser = await (browserName === "firefox" ? firefox : chromium).launch(browserName === "firefox" ? {} : { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] });

  const device = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript((port) => {
      for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"]]) localStorage.setItem(`rollandtroll-${key}`, value);
      localStorage.setItem("rollandtroll-signal", JSON.stringify({ host: "127.0.0.1", port: Number(port), path: "/", secure: false }));
    }, signalPort);
    return context;
  };
  const open = async (context, url = home) => {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    return page;
  };
  const title = (page, version) => page.waitForFunction((text) => document.querySelector(".title-tag")?.textContent === text, `Version ${version}`, { timeout: 120000 });
  // waitForFunction does not wait for promises, so ask again until the answer is yes.
  const until = async (page, question, timeout = 120000) => {
    for (const end = Date.now() + timeout; ; await page.waitForTimeout(200)) {
      if (await page.evaluate(question).catch(() => false)) return;   // a reload in between is fine
      if (Date.now() > end) throw new Error(`Never came true: ${question}`);
    }
  };
  // The game can be played from the copy once this page is served from it; the extras follow.
  const whole = (page) => until(page, async () => { for (const name of await caches.keys()) if (await (await caches.open(name)).match(new URL("__build-full", location.href).href)) return true; return false; });
  const kept = (page) => until(page, async () => Boolean(navigator.serviceWorker.controller) && (await navigator.serviceWorker.getRegistration())?.active?.state === "activated");
  const waiting = (page) => until(page, async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
  const look = (page) => page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update().catch(() => {}); });
  const menu = (page) => page.locator('[data-action="enter"]').press("Enter");
  const race = async (page) => {
    await menu(page);
    await page.locator('[data-action="start"]').press("Enter");
    await page.locator("button.card.pick").first().click({ timeout: 60000 });
    await page.waitForSelector(".side > #log", { timeout: 60000 });
  };
  const broken = (page) => page.evaluate(() => [...document.images].filter((image) => image.complete && !image.naturalWidth).map((image) => image.src));
  const builds = (page) => page.evaluate(async () => (await caches.keys()).length);

  // A first visit cut short: the site goes away before the extras (moving pictures, the manual) have come.
  const hasty = await device();
  pages.held = /assets\/manual\/|assets\/racers\/[a-z_]+\.webp$/;
  let page = await open(hasty); await title(page, "one"); await kept(page);
  await page.waitForTimeout(1000); await page.close();
  await pages.down();
  page = await open(hasty); await title(page, "one"); await race(page);
  await page.hover("#lineup .seat"); await page.waitForTimeout(1500);
  assert.deepEqual(await broken(page), [], "a race needs none of the extras");
  await page.close();
  await pages.up(); pages.held = null;
  page = await open(hasty); await title(page, "one"); await whole(page);
  await hasty.close();
  console.log("ok  solo play works offline before the extras have come, and the next visit fetches them");

  const context = await device();
  page = await open(context);
  await title(page, "one"); await kept(page); await whole(page);
  console.log("ok  first visit keeps the game on the device");
  await page.close();

  pages.log.length = 0;
  page = await open(context); await title(page, "one");
  await page.waitForTimeout(1000);
  assert.deepEqual([...new Set(pages.log)].filter((name) => name !== "sw.js"), [], "a later visit loads nothing from the site");
  console.log("ok  a later visit only asks the site whether there is a new version");
  await page.close();

  await pages.down();
  page = await open(context); await title(page, "one"); await race(page);
  for (let turn = 0; turn < 8; turn++) {
    const button = page.locator("button[data-decision]:not([disabled]), [data-action=roll]:not([disabled])").first();
    if (await button.isVisible().catch(() => false)) await button.click().catch(() => {});
    await page.waitForTimeout(700);
  }
  assert.deepEqual(await broken(page), [], "every picture is there without internet");
  const kinds = await page.evaluate(async () => { const load = (src) => new Promise((done) => { const image = new Image(); image.onload = () => done(true); image.onerror = () => done(false); image.src = src; }); return Promise.all(["assets/racers/mole.webp", "assets/racers/hare.webp", "assets/manual/cover.webp"].map(load)); });
  assert.deepEqual(kinds, [true, true, true], "the extras are there without internet");
  assert.ok(await page.locator("#log").textContent(), "the race moves");
  console.log("ok  a solo race runs with the site switched off");

  // A new version while a race is on: nothing happens to the race.
  await pages.up(); pages.root = two; pages.log.length = 0;
  await page.evaluate(() => { window.sameRace = true; });
  await look(page); await waiting(page);
  assert.deepEqual([...new Set(pages.log)].filter((name) => name !== "sw.js").sort(), ["build.js", "config.js", "styles.css"], "only changed files are downloaded");
  await page.waitForTimeout(1500);
  assert.ok(await page.evaluate(() => window.sameRace), "a race is never reloaded");
  console.log("ok  a new version waits while a race is on, and only changed files are downloaded");

  // A second window on the title does not pull the version away from under the race.
  const second = await open(context); await title(second, "one");
  await second.waitForTimeout(1500);
  assert.ok(await page.evaluate(() => window.sameRace));
  assert.equal(await builds(page), 2, "the version in use is still on the device");
  await second.close(); await page.close();
  page = await open(context); await title(page, "two");
  await until(page, async () => (await caches.keys()).length === 1);
  console.log("ok  the next visit has the new version, and the old copy is gone");

  // A publish that has not spread fully: one file is still the old one.
  pages.root = three; pages.broken = { name: "styles.css", root: two };
  await look(page); await page.waitForTimeout(2000);
  await page.reload(); await title(page, "two");
  await page.waitForTimeout(1500);
  await title(page, "two");
  pages.broken = null;
  await look(page); await title(page, "three");
  console.log("ok  a half-published version is not used, and the title moves on once it is whole");

  // Friends: both have the game open from before, a new version comes out, and they meet on it.
  const guestContext = await device();
  const guest = await open(guestContext); await title(guest, "three"); await kept(guest);
  await menu(page); await menu(guest);
  pages.root = one;
  await page.fill("#name", "Hattie"); await page.click('[data-action="host"]');
  await page.waitForSelector(".lobby-code", { timeout: 120000 });
  const version = (each) => each.evaluate(async () => (await import("./config.js")).TAGLINE);
  assert.equal(await version(page), "Version one");
  const code = (await page.locator(".lobby-code").getAttribute("aria-label")).replaceAll(" ", "");
  await guest.click('[data-action="join"]');
  await guest.fill("#name", "Gus"); await guest.fill("#code", code);
  await guest.click("#join-form button[type=submit]");
  await guest.waitForSelector(".lobby-players", { timeout: 120000 });
  assert.equal(await version(guest), "Version one");
  console.log("ok  hosting and joining move to the newest version first, and carry on by themselves");

  // A device that could not get the newest version is told so, instead of playing a race that disagrees.
  other.root = two;
  const stranger = await open(await device(), `http://127.0.0.1:8124/?join=${code}`);
  await title(stranger, "two"); await menu(stranger);
  await stranger.fill("#name", "Stan"); await stranger.click("#join-form button[type=submit]");
  await stranger.waitForFunction(() => document.querySelector(".error")?.textContent.includes("different versions"), null, { timeout: 30000 });
  console.log("ok  two versions never share a game");

  assert.deepEqual(errors, []);
  await browser.close(); await pages.down(); await other.down();
  fs.rmSync(work, { recursive: true, force: true });
  console.log("all offline checks passed");
})().catch((error) => { console.error(error, errors); process.exit(1); });
