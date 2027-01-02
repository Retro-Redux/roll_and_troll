// The trophy page: what is counted, that nothing is counted twice, and that the page fits computers and phones.
//   make run   (or the static site)   then   node tools/test_trophies.cjs http://localhost:8000 chromium
// SHOTS=<folder> also saves pictures of the page with a well-filled record.
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

const KEY = "rollandtroll-trophies";
const SCREENS = [{ name: "computer", width: 1440, height: 900 }, { name: "laptop", width: 1280, height: 720 }, { name: "phone", width: 390, height: 844 }, { name: "small phone", width: 320, height: 568 }, { name: "phone sideways", width: 844, height: 390 }];
const SAMPLE = { v: 1, since: 1, races: 92, played: 23, won: 9, streak: 1, best: 4, places: { 1: 9, 2: 7, 3: 4, 4: 3 }, shame: { beast: 6, trapdoor: 2, trips: 41, last: 3 }, beatenBy: { icarus: 8, hare: 3 },
  runs: { hare: 14, leaptoad: 11, banana: 9 }, comeback: { gap: 7, card: "leaptoad" }, fresh: ["photo-finish"], seen: [],
  wins: { hare: 6, leaptoad: 5, banana: 4, rocket_scientist: 3, inchworm: 2, centaur: 2, mouth: 2, blimp: 1, egg: 1, heckler: 1, magician: 1, sisyphus: 1, skipper: 1, icarus: 1 },
  found: { "first-across": 1.7985e12, "slow-and-steady": 1.7986e12, "photo-finish": 1.7986e12, "big-family": 1.7986e12, tombstone: 1.7986e12 } };

async function menu(page, url, data) {
  await page.goto(url);
  await page.evaluate(([key, value]) => (value ? localStorage.setItem(key, JSON.stringify(value)) : localStorage.removeItem(key)), [KEY, data]);
  await page.reload();
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 60000 });
  await page.waitForSelector(".main-menu");
}

/** Hand-made matches: each rule earns its trophy, near misses do not, and repeats change nothing. */
async function counting(page) {
  const result = await page.evaluate(async (key) => {
    const { countMatch, record } = await import(new URL("./trophies.js", document.baseURI).href);
    const CAST = { hare: { set: "base" }, leaptoad: { set: "base" }, icarus: { set: "second" }, hotel: { set: "second" } };
    const on = (title, results) => Object.assign([...results], { title });
    const row = (player, card, place, points, more = {}) => ({ player, card, place, points, out: false, pos: 20, ...more });
    const match = (id, races, status = "finished", you = 0, friends = false) => {
      const ids = [...new Set(races.flat().map((entry) => entry.player))];
      return { id, you, status, history: races.map((results, index) => ({ race: index + 1, title: results.title ?? "Sunny Sprint", trips: results.trips, results, called: results.called ?? false })),
        players: ids.map((player) => ({ id: player, human: player === 0 || Boolean(friends), score: races.flat().filter((entry) => entry.player === player).reduce((total, entry) => total + entry.points, 0) })) };
    };
    const run = (...views) => { localStorage.removeItem(key); for (const view of views) countMatch(view, CAST); const data = record(); return { ...data, found: Object.keys(data.found).sort() }; };
    const lose = [row(0, "hare", 2, 1), row(1, "egg", 1, 3)], win = [row(0, "hare", 1, 3), row(1, "egg", 2, 1)];
    const beat = (card) => [row(0, card, 1, 3), row(1, "egg", null, 0)];
    const comeback = match("a", [[row(0, "hare", null, 0), row(1, "egg", 1, 3), row(2, "twin", 2, 1)], [row(0, "hare", null, 0), row(1, "egg", 2, 1), row(2, "twin", 1, 3)],
      [row(0, "hare", 1, 5), row(1, "egg", null, 0), row(2, "twin", null, 0)], [row(0, "leaptoad", 1, 5), row(1, "egg", 2, 2), row(2, "twin", null, 0)]]);
    const called = [row(0, "inchworm", 1, 3), row(1, "egg", null, 0)]; called.called = true;
    return {
      partly: run({ ...match("m", [win, lose]), status: "race_over" }),
      twice: run({ ...match("m", [win]), status: "race_over" }, { ...match("m", [win]), status: "race_over" }, match("m", [win, lose]), match("m", [win, lose])),
      comeback: run(comeback),
      guest: run(match("g", [win, win], "finished", 1)),
      sweep: run(match("s", [win, win])),
      shared: run(match("t", [win, [row(0, "hare", 2, 1), row(1, "egg", 1, 3)]])),
      photo: run(match("p", [[row(0, "hare", 1, 3), row(1, "egg", 2, 2)]])),
      snail: run(match("c", [called])),
      broke: run(match("b", [[row(0, "hare", null, 0, { pos: 4 }), row(1, "egg", 1, 3)], [row(0, "twin", null, 0, { out: true, pos: 3 }), row(1, "egg", 1, 3)]])),
      six: run(match("6", [[row(0, "hare", 1, 5), ...[1, 2, 3, 4, 5].map((player) => row(player, "egg", null, 0))]])),
      family: run(match("f", [Array.from({ length: 10 }, (_, index) => row(0, `racer${index}`, 1, 1)).concat(row(1, "egg", null, 0))])),
      three: run(match("3t", ["Sunny Sprint", "Tangle Trail", "Wildcard Way", "Sunny Sprint"].map((title) => on(title, win)))),
      world: run(match("w", ["Sunny Sprint", "Tangle Trail", "Wildcard Way", "Portal Parade"].map((title) => on(title, win)))),
      fates: run(match("z", [Object.assign([row(0, "hare", null, 1, { out: true, fate: "beast" }), row(1, "egg", 1, 3)], { trips: { 0: 5, 1: 9 } }), [row(0, "twin", null, 0, { out: true, fate: "trapdoor" }), row(1, "egg", 1, 3)]])),
      second: run(match("y", [lose, lose]), match("x", [lose])), notSecond: run(match("y", [lose, lose]), match("x", [win, lose])),
      crowd: run(match("h", [win], "finished", 0, true)),
      roll: run(...["1", "2", "3"].map((id) => match(id, [win]))),
      base: run(match("k", [win, beat("leaptoad")])), cousins: run(match("l", [beat("icarus"), beat("hotel")])),
      everyone: run(match("n", [win, beat("leaptoad"), beat("icarus"), beat("hotel")])),
      boots: run(...Array.from({ length: 25 }, (_, index) => match(`b${index}`, [lose, lose, lose, lose]))),
      streak: run(match("1", [win]), match("2", [win]), match("3", [[row(0, "hare", 2, 1), row(1, "egg", 1, 3)]]), match("4", [win])),
    };
  }, KEY);
  assert.equal(result.partly.races, 2); assert.equal(result.partly.played, 0, "a match still going is not counted as played");
  assert.deepEqual([result.twice.races, result.twice.played, result.twice.wins.hare], [2, 1, 1], "nothing counts twice");
  assert.ok(result.comeback.found.includes("last-to-first"));
  assert.deepEqual(result.comeback.comeback, { gap: 4, card: "leaptoad" });
  assert.deepEqual([result.guest.won, result.guest.places], [0, { 2: 1 }], "a friend's screen counts that friend, not the host");
  assert.ok(result.sweep.found.includes("clean-sweep")); assert.ok(!result.sweep.found.includes("last-to-first"));
  assert.ok(result.shared.found.includes("two-heads")); assert.equal(result.shared.won, 1);
  assert.deepEqual(result.photo.found, ["first-across", "photo-finish"]);
  assert.deepEqual(result.snail.found, ["first-across", "out-of-time", "slow-and-steady"]);
  assert.deepEqual(result.broke.found, ["empty-pockets", "still-stretching", "tombstone"]);
  assert.ok(result.six.found.includes("full-house"));
  assert.ok(result.family.found.includes("big-family"));
  const has = (data, id) => data.found.includes(id);
  assert.ok(has(result.world, "globe-trotter") && !has(result.three, "globe-trotter"));
  assert.ok(has(result.fates, "beast-bait") && has(result.fates, "down-the-hatch")); assert.ok(!has(result.broke, "beast-bait") && !has(result.broke, "down-the-hatch"));
  assert.deepEqual(result.fates.shame, { beast: 1, trapdoor: 1, trips: 5, last: 1 }); assert.deepEqual(result.fates.beatenBy, { egg: 2 });
  assert.deepEqual(result.sweep.shame, { beast: 0, trapdoor: 0, trips: 0, last: 0 }); assert.deepEqual(result.sweep.beatenBy, {});
  assert.ok(has(result.second, "bridesmaid") && !has(result.notSecond, "bridesmaid"));
  assert.ok(has(result.crowd, "home-crowd") && !has(result.sweep, "home-crowd"));
  assert.ok(has(result.roll, "on-a-roll") && !has(result.streak, "on-a-roll"));
  const family = (data) => data.found.filter((id) => ["whole-family", "second-cousins", "full-troll"].includes(id)).sort();
  assert.deepEqual([result.sweep, result.base, result.cousins, result.everyone].map(family), [[], ["whole-family"], ["second-cousins"], ["full-troll", "second-cousins", "whole-family"]]);
  assert.ok(has(result.boots, "old-boots") && !has(result.second, "old-boots"));
  assert.deepEqual([result.streak.best, result.streak.streak, result.streak.won], [2, 1, 3]);
}

/** Every racer has its own clue, and no clue names a racer. */
async function clues(page) {
  const { cast, clues } = await page.evaluate(async () => {
    const { api } = await import(new URL("./backend.js", document.baseURI).href);
    const { CLUES } = await import(new URL("./clues.js", document.baseURI).href);
    return { cast: await api("/api/cast"), clues: CLUES };
  });
  const racers = cast.cast ?? cast;
  assert.deepEqual(Object.keys(clues).sort(), Object.keys(racers).sort());
  assert.equal(new Set(Object.values(clues)).size, Object.keys(racers).length, "every clue is different");
  for (const [id, clue] of Object.entries(clues)) {
    const words = clue.toLowerCase();
    for (const part of racers[id].name.toLowerCase().split(/[ -]/)) assert.ok(part.length < 3 || !words.includes(part), `${racers[id].name}: the clue gives the name away`);
    for (const other of Object.values(racers)) assert.ok(!new RegExp(`\\b${other.name}\\b`).test(clue), `a clue names ${other.name}`);
  }
}

/** A whole match from the real engine: the counts agree with its own results. */
async function realMatch(page) {
  const { data, truth } = await page.evaluate(async (key) => {
    const { api } = await import(new URL("./backend.js", document.baseURI).href);
    const { countMatch, record } = await import(new URL("./trophies.js", document.baseURI).href);
    localStorage.removeItem(key);
    let view = await api("/api/match", { body: { name: "Ann", opponents: 3, draft: false, racers: "both", tracks: "both", rounds: 20 } });
    const path = `/api/match/${view.id}`;
    for (let step = 0; step < 4000 && view.status !== "finished"; step += 1) {
      const pending = view.pending;
      if (pending) await api(`${path}/act`, { body: { type: pending.type, value: pending.type === "select" ? view.hand.find((card) => !view.players[0].used.includes(card)) : pending.type === "decision" ? pending.options[0].id : null } }).catch(() => {});
      else await new Promise((resolve) => setTimeout(resolve, 20));
      view = await api(path);
      countMatch(view);
    }
    const mine = view.history.map((race) => race.results.filter((row) => row.player === view.you));
    return { data: record(), truth: { status: view.status, races: mine.length, wins: mine.flat().filter((row) => row.place === 1).length, place: 1 + view.players.filter((player) => player.score > view.players[0].score).length } };
  }, KEY);
  assert.equal(truth.status, "finished");
  assert.deepEqual([data.races, Object.values(data.wins).reduce((a, b) => a + b, 0), data.played, data.places], [truth.races, truth.wins, 1, { [truth.place]: 1 }]);
}

async function page_(page, url, screen) {
  const fits = (what) => page.evaluate((what) => {
    const sheet = document.querySelector(".sheet.trophies"), box = sheet.getBoundingClientRect(), bad = [];
    if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) bad.push("window off the screen");
    const pages = sheet.querySelector(".trophies-pages");
    if (pages.scrollWidth > pages.clientWidth + 1) bad.push("scrolls sideways");
    for (const node of sheet.querySelectorAll(".prize b, .prize small, .tallies span, h2, [role=tab], .chip-button")) if (node.getClientRects().length && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== "inline") bad.push(`cut off: ${node.textContent}`);
    return bad.map((entry) => `${what}: ${entry}`);
  }, what);
  // Nothing won yet.
  await menu(page, url, null);
  assert.equal(await page.locator(".trophies-button .fresh").count(), 0);
  await page.click('[data-action="trophies"]');
  assert.deepEqual(await fits(`${screen.name}, empty`), []);
  assert.equal(await page.locator(".odd-grid .dark").count(), 22);
  assert.deepEqual(await page.evaluate(async () => { const { TROPHIES } = await import(new URL("./trophies.js", document.baseURI).href);
    const missing = []; for (const trophy of TROPHIES) { const image = new Image(); image.src = `assets/trophies/${trophy.id}.webp`; await image.decode().catch(() => missing.push(trophy.id)); } return missing; }), [], "every trophy has its picture");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/empty-${screen.name}.png` });
  // Six places, for a full table.
  await menu(page, url, { ...SAMPLE, places: { 1: 2, 4: 1, 6: 3 } });
  await page.click('[data-action="trophies"]');
  assert.equal(await page.locator(".finishes > div").count(), 6);
  assert.deepEqual(await fits(`${screen.name}, six places`), []);
  assert.ok(await page.evaluate(() => { const box = document.querySelector(".finishes"); return box.scrollHeight <= box.clientHeight + 1; }), "six bars fit their box");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/six-${screen.name}.png` });
  // A well-filled record.
  await menu(page, url, SAMPLE);
  assert.match(await page.locator(".trophies-button .fresh").textContent(), /^1/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu-${screen.name}.png`, fullPage: true });
  await page.click('[data-action="trophies"]');
  await page.waitForTimeout(300);
  assert.deepEqual(await fits(screen.name), []);
  assert.equal(await page.locator(".odd-grid button:not(.dark)").count(), 5);
  // The "more below" arrow: only where the trophy box itself scrolls, and gone at its end.
  const arrow = page.locator(".odd-more");
  if (await page.evaluate(() => getComputedStyle(document.querySelector(".odd-grid")).position === "absolute")) {
    await arrow.click();
    await arrow.waitFor({ state: "hidden" });
    assert.ok(await page.evaluate(() => { const grid = document.querySelector(".odd-grid"); return grid.scrollHeight - grid.clientHeight - grid.scrollTop < 4; }), "the arrow leads to the last row");
    await page.evaluate(() => { document.querySelector(".odd-grid").scrollTop = 0; });
    await arrow.waitFor();
  } else assert.equal(await arrow.isVisible(), false);
  // The two boxes on the left end level with the trophy box, also with six places in the bars.
  const level = () => page.evaluate(() => { const box = (name) => document.querySelector(name).getBoundingClientRect(); return innerWidth <= 700 || (Math.abs(box(".shame").bottom - box(".odd").bottom) < 2 && Math.abs(box(".finishes").top - box(".odd").top) < 2); });
  assert.ok(await level(), `${screen.name}: the boxes end level`);
  const size = () => page.evaluate(() => { const box = document.querySelector(".sheet.trophies").getBoundingClientRect(); return [box.width, box.height]; });
  const before = await size();
  await page.click('[data-trophy="photo-finish"]');
  assert.match(await page.locator(".odd-note").textContent(), /single point.*Found/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/shelf-${screen.name}.png` });
  await page.click('[data-trophy="full-troll"]');   // the last one: the box scrolls to it
  assert.match(await page.locator(".odd-note").textContent(), /no frame empty/);
  assert.ok(await page.evaluate(() => { const note = document.querySelector(".odd-note").getBoundingClientRect(), pages = document.querySelector(".trophies-pages").getBoundingClientRect(); return note.height > 0 && note.bottom <= pages.bottom + 1; }), "the note is in sight");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/last-${screen.name}.png` });
  await page.click('[data-trophy="clean-sweep"]');
  const hint = await page.locator(".odd-note").textContent();
  assert.ok(hint.startsWith("Still hidden") && !hint.includes("Clean sweep"), "a missing trophy gives a hint, not its name");
  assert.deepEqual(await size(), before, "reading a note must not resize the window");
  await page.click('.tallies [data-tab="wall"]');
  assert.deepEqual(await size(), before, "changing tabs must not resize the window");
  assert.equal(await page.locator("[data-wall=base] button:not(.none)").count(), 13);
  assert.equal(await page.locator("[data-wall=base] button.best").count(), 1);
  assert.deepEqual(await fits(`${screen.name}, wall`), []);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wall-${screen.name}.png` });
  // An empty frame gives its own clue; a framed racer opens its card, and Back returns to the same spot.
  const clue = () => page.locator(".wall-clue span").textContent();
  const first = await clue();
  await page.click("[data-missing=twin]");
  const twin = await clue();
  assert.notEqual(twin, first);
  assert.ok(await page.evaluate(() => { const note = document.querySelector(".wall-clue").getBoundingClientRect(), sheet = document.querySelector(".sheet.trophies").getBoundingClientRect(); return note.top > sheet.top && note.bottom <= sheet.bottom; }), "the clue is in sight");
  assert.deepEqual(await size(), before, "a clue must not resize the window");
  if (process.env.SHOTS) { await page.waitForTimeout(200); await page.screenshot({ path: `${process.env.SHOTS}/clue-${screen.name}.png` }); }
  await page.click("[data-missing=alchemist]");
  assert.notEqual(await clue(), twin);
  await page.locator("[data-framed=sisyphus]").scrollIntoViewIfNeeded();
  const scroll = () => page.evaluate(() => document.querySelector(".trophies-pages").scrollTop);
  await page.click("[data-framed=sisyphus]");
  await page.waitForSelector(".racer-record .card");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".sheet.trophies");
  assert.ok(await page.locator("[data-framed=sisyphus]").isVisible(), "Back returns to the wall");
  if (screen.name === "phone") assert.ok(await scroll() > 0, "Back keeps the place on a long wall");
  await page.locator("[data-framed=hare]").click();
  assert.match((await page.locator(".racer-record .tallies").textContent()).replace(/\s+/g, " "), /14races run6races won43%of its races won/);
  const record = await page.evaluate(() => { const sheet = document.querySelector(".racer-record"), box = sheet.getBoundingClientRect(), body = sheet.querySelector(".inspect-body"); return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight && body.scrollWidth <= body.clientWidth + 1; });
  assert.ok(record, `${screen.name}: the racer's record fits`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/record-${screen.name}.png` });
  await page.mouse.click(2, 2);
  assert.ok(await page.locator("[data-framed=hare]").isVisible() && !(await page.locator(".racer-record").count()), "a click outside a record returns to the wall");
  await page.click('[data-set="second"]');
  assert.equal(await page.locator("[data-wall=second] button:not(.none):visible").count(), 1);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".sheet.trophies").count(), 0);
  assert.equal(await page.locator(".trophies-button .fresh").count(), 0, "the new mark clears once the page was opened");
}

/** The card arrives face down and turns over while the words fade in beside it. With reduced motion it is simply there. */
async function flip(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await menu(page, url, SAMPLE);
  await page.click('[data-action="trophies"]');
  await page.click('.tallies [data-tab="wall"]');
  const at = async (time) => { await page.evaluate((time) => { for (const entry of document.querySelector(".racer-record").getAnimations({ subtree: true })) { if (!/card-t/.test(entry.animationName)) continue; entry.pause(); entry.currentTime = time; } }, time);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/flip-${time}.png` });
    return page.evaluate(() => ({ front: new DOMMatrix(getComputedStyle(document.querySelector(".card-flip")).transform).m11 > 0, told: Number(getComputedStyle(document.querySelector(".racer-record .inspect-text")).opacity) })); };
  await page.click("[data-framed=hare]");
  const early = await at(300);
  assert.ok(!early.front && early.told > 0.3, "the words fade in while the card is still face down");
  assert.equal((await at(560)).told, 1, "the words are readable by the time the racer shows");
  assert.deepEqual(await at(1100), { front: true, told: 1 });
  await page.close();
}

(async () => {
  const [url = "http://localhost:8000", which = "chromium"] = process.argv.slice(2);
  const browser = await { chromium, firefox }[which].launch();
  const errors = [];
  await flip(browser, url);
  for (const screen of SCREENS) {
    const page = await browser.newPage({ viewport: { width: screen.width, height: screen.height }, reducedMotion: "reduce", deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    page.on("pageerror", (error) => errors.push(String(error)));
    await page_(page, url, screen);
    if (screen === SCREENS[0]) { await counting(page); await clues(page); await realMatch(page); }
    await page.close();
  }
  await browser.close();
  assert.deepEqual(errors, []);
  console.log(`Trophies: counting and ${SCREENS.length} screens pass in ${which}`);
})().catch((error) => { console.error(error); process.exit(1); });
