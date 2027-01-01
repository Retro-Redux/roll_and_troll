// A match played alone survives a refresh and a closed page: the main menu offers it again, and it opens where
// it stopped, with the same pieces on the same spaces, the same scores and the same question.
// The browser build keeps matches (its engine can save them), so run this against the static site:
//   make site && python3 -m http.server -d _site 8100 &   then   node tools/test_resume.cjs http://localhost:8100 chromium
// Against `make run` the engine does not save solo matches: then it only checks that nothing is offered and nothing breaks.
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

const SCREENS = [{ name: "computer", width: 1440, height: 900 }, { name: "phone upright", width: 390, height: 844 }];
const ROW = ".solo-row";

async function toMenu(page) {
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 60000 }); // it pulses, so a click would wait for it to hold still
  await page.waitForSelector(".main-menu");
}

/** Everything a player would notice about where a race stands. */
const snapshot = (page) => page.evaluate(() => ({
  pieces: [...document.querySelectorAll(".pieces .piece")].map((piece) => `${piece.dataset.idx}@${piece.classList.contains("gone") ? "off the board" : piece.style.transform}`).sort(),
  scores: [...document.querySelectorAll(".scoreboard, .topbar")].map((node) => node.textContent.replace(/\s+/g, " ").trim()).join("|"),
  seats: [...document.querySelectorAll("#lineup .seat")].map((seat) => seat.textContent.replace(/\s+/g, " ").trim()),
  prompt: document.querySelector("#prompt")?.textContent.replace(/\s+/g, " ").trim(),
  title: document.querySelector(".infield-head h2")?.textContent,
  log: [...document.querySelectorAll("#log p")].map((line) => line.textContent),
}));

/** Wait until the game asks this player something in a race, and say what kind of screen is up. */
async function settle(page) {
  await page.waitForFunction(() => document.querySelector("#prompt button:not([disabled]), .podium-card button:not([hidden]), button.card.pick, button.draft-pick, .final"), null, { timeout: 45000 });
  await page.waitForTimeout(250);
  return page.evaluate(() => document.querySelector(".final") ? "final" : document.querySelector(".podium-card button:not([hidden])") ? "podium"
    : document.querySelector("button.card.pick") ? "select" : document.querySelector("button.draft-pick") ? "draft" : "question");
}

/** Play on until `stop(kind, answered)` says so. Returns the kind of screen it stopped on. */
async function play(page, stop) {
  let answered = 0;
  for (let tries = 0; tries < 200; tries += 1) {
    const kind = await settle(page);
    if (kind === "final" || await stop(kind, answered)) return kind;
    const button = page.locator(kind === "podium" ? ".podium-card button:not([hidden])" : kind === "select" ? "button.card.pick" : kind === "draft" ? "button.draft-pick" : "#prompt button:not([disabled])").first();
    await button.click({ timeout: 3000 }).catch(() => {});
    if (kind === "question") answered += 1;
    await page.waitForTimeout(200);
  }
  assert.fail("the match did not get there");
}

/** Play a match through the engine alone, without the animations, up to a race and a question in it, and leave
 * it on this device as the game would have. Returns what the engine says about it. Matches are random and a race
 * can be over before this player is asked, so one that goes past the wanted place is dropped for a new one. */
const seed = (page, race, type) => page.evaluate(async ({ race, type }) => {
  const { api } = await import(new URL("./backend.js", document.baseURI).href);
  for (let tries = 0; tries < 30; tries += 1) {
    let view = await api("/api/match", { body: { name: "Ann", opponents: 3, draft: false, racers: "base", tracks: "base", rounds: 40 } });
    const path = `/api/match/${view.id}`;
    const there = () => view.race.number === race && view.pending?.type === type;
    let asked = 0;
    while (view.pending && view.race.number <= race) {
      if (there() && ++asked >= (type === "roll" ? 3 : 1)) break;
      const pending = view.pending;
      const value = pending.type === "select" ? view.hand.find((card) => !view.players[0].used.includes(card)) : pending.type === "decision" ? pending.options[0].id : null;
      await api(`${path}/act`, { body: { type: pending.type, value } });
      view = await api(path);
    }
    if (!there()) continue;
    const turn = view.frames.findLast((frame) => frame.kind === "turn").seq;
    localStorage.setItem("rollandtroll-solo", JSON.stringify({ v: 1, at: Date.now(), match: await api(`${path}/save`), races: 4, hand: 4 }));
    localStorage.setItem("rollandtroll-solo-place", JSON.stringify({ id: view.id, race, turn, log: ["An earlier line"] }));
    return { title: view.race.title };
  }
  throw new Error("no match got there in 30 tries");
}, { race, type });

const rows = (page) => page.locator(ROW).count();
const resume = (page) => page.locator('[data-action="resume-solo"]').click();

/** A refresh in the middle of a race played on the real screen: everything is back as it was. */
async function refresh(page) {
  assert.equal(await rows(page), 0, "nothing is offered before a match was played");
  await page.locator('[data-action="start"]').click();
  // A player who goes first can have answered twice before much has happened, so play until there is something to keep.
  await play(page, async (kind, answered) => kind === "question" && answered >= 2 && (await snapshot(page)).log.length > 6);
  const before = await snapshot(page);
  assert.ok(before.pieces.length >= 2, "a race is under way");
  await page.reload();
  await toMenu(page);
  const row = page.locator(ROW);
  assert.match(await row.innerText(), /Your match is saved/);
  // Nearly always the first race, but that one can end before this player has been asked often enough.
  const number = /Race (\d)/.exec(before.title)[1];
  assert.match(await row.innerText(), new RegExp(`race ${number} of 4 against 3 computer players`));
  const box = await row.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width + 0.5, "the row fits the screen");
  for (const button of await row.locator("button").all()) {
    const size = await button.evaluate((node) => ({ over: node.scrollWidth - node.clientWidth, tall: node.getBoundingClientRect().height }));
    assert.ok(size.over <= 1 && size.tall >= 36, "the row's buttons hold their words and are big enough to tap");
  }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu-${page.viewportSize().width}.png` });
  await resume(page);
  assert.equal(await settle(page), "question");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/race-${page.viewportSize().width}.png` });
  assert.deepEqual(await snapshot(page), before, "the pieces, the racers, the scores, the question and the log are as they were");
}

/** A closed page in a later race, then leaving through the menu, then Forget it. */
async function closed(page, context) {
  const kept = await seed(page, 2, "roll");
  await page.close();
  page = await context.newPage();
  await page.goto(process.argv[2]);
  await toMenu(page);
  assert.match(await page.locator(ROW).innerText(), /race 2 of 4/);
  await resume(page);
  assert.equal(await settle(page), "question");
  const back = await snapshot(page);
  assert.match(back.title, new RegExp(`Race 2.*${kept.title}`));
  assert.equal(back.log.at(-1), "An earlier line", "only the turn in progress is played again");
  await page.locator('[data-action="pause"]').first().click();
  await page.locator('[data-action="quit"]').click();
  await page.waitForSelector(".main-menu");
  assert.equal(await rows(page), 1, "a match left through the menu can be picked up again");
  // Play asks before a new match takes its place. Back and Escape change nothing; Resume opens the saved one.
  const question = page.locator('#layer [role="alertdialog"]');
  await page.locator('[data-action="start"]').click();
  assert.match(await question.innerText(), /Start fresh\?.*race 2 of 4/s);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fresh-${page.viewportSize().width}.png` });
  const fits = await question.evaluate((node) => [...node.querySelectorAll("button")].every((button) => button.scrollWidth <= button.clientWidth + 1) && node.getBoundingClientRect().right <= innerWidth);
  assert.ok(fits, "the question and its buttons fit the screen");
  await question.locator('[data-action="layer-back"]').click();
  await page.locator('[data-action="start"]').click();
  await page.keyboard.press("Escape");
  assert.equal(await question.count(), 0);
  assert.equal(await rows(page), 1, "looking at the question keeps the match");
  await page.locator('[data-action="start"]').click();
  await question.locator('[data-action="resume-solo"]').click();
  assert.equal(await settle(page), "question");
  assert.deepEqual((await snapshot(page)).pieces, back.pieces, "the saved match is the one that opens");
  await page.locator('[data-action="pause"]').first().click();
  await page.locator('[data-action="quit"]').click();
  await page.locator('[data-action="start"]').click();
  await question.locator('[data-action="start-fresh"]').click();
  assert.equal(await settle(page), "select");
  await page.reload();
  await toMenu(page);
  assert.match(await page.locator(ROW).innerText(), /race 1 of 4/, "the new match took its place");
  await page.locator('[data-action="forget-solo"]').click();
  assert.equal(await rows(page), 0);
  await page.reload();
  await toMenu(page);
  assert.equal(await rows(page), 0, "a forgotten match stays forgotten");
}

/** The racers picked in a draft are kept too. */
async function draft(page) {
  await page.locator('[data-draft="on"]').click();
  await page.locator('[data-action="start"]').click();
  for (let picks = 0; picks < 2; picks += 1) {
    assert.equal(await settle(page), "draft");
    await page.locator("button.draft-pick").first().click();
    await page.waitForTimeout(500);
  }
  await page.reload();
  await toMenu(page);
  assert.match(await page.locator(ROW).innerText(), /drafting your racers/);
  await resume(page);
  await play(page, (kind) => kind === "select");
  assert.equal(await page.locator(".card-grid.hand .card").count(), 4, "the drafted team is complete");
}

/** The last race's results lead to the final scores, and a finished match leaves nothing to resume. */
async function finished(page) {
  await seed(page, 4, "continue");
  await page.reload();
  await toMenu(page);
  await resume(page);
  assert.equal(await settle(page), "podium");
  await page.locator(".podium-card button:not([hidden])").first().click();
  await page.waitForSelector(".final");
  await page.reload();
  await toMenu(page);
  assert.equal(await rows(page), 0, "a finished match is not offered");
}

/** A saved match that cannot be read says so, goes away, and does not stand in the way of a new one. */
async function broken(page) {
  await page.evaluate(() => localStorage.setItem("rollandtroll-solo", JSON.stringify({ v: 1, at: 1, match: { v: 1, log: [["roll", null, 0]] } })));
  await page.reload();
  await toMenu(page);
  await resume(page);
  await page.waitForSelector(".error");
  assert.match(await page.locator(".error").innerText(), /saved match could not be opened/);
  assert.equal(await rows(page), 0);
  await page.locator('[data-action="start"]').click();
  assert.equal(await settle(page), "select");
}

/** A match saved before an update of the rules, which now plays out differently, is not passed off as the same one. */
async function changed(page) {
  await seed(page, 2, "roll");
  await page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem("rollandtroll-solo"));
    kept.match.stands[2][0] += 3; // the score it was left with is no longer what the replay gives
    localStorage.setItem("rollandtroll-solo", JSON.stringify(kept));
  });
  await page.reload();
  await toMenu(page);
  await resume(page);
  await page.waitForSelector(".error");
  assert.match(await page.locator(".error").innerText(), /has been updated since/);
  assert.equal(await rows(page), 0);
}

/** Against the Python server, which keeps no solo match: nothing is offered and play goes on. */
async function unsaved(page) {
  await page.locator('[data-action="start"]').click();
  await play(page, (kind, answered) => kind === "question" && answered >= 2);
  await page.reload();
  await toMenu(page);
  assert.equal(await rows(page), 0, "this engine keeps no match, so none is offered");
}

async function run(browser, name, screen, scene) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height } });
  const errors = [];
  context.on("page", (tab) => tab.on("pageerror", (error) => errors.push(error.message)));
  await context.addInitScript(() => {
    if (!location.protocol.startsWith("http") || localStorage.getItem("rollandtroll-speed")) return;
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"], ["opponents", "3"]]) localStorage.setItem(`rollandtroll-${key}`, value);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(process.argv[2]);
  await toMenu(page);
  await scene(page, context);
  assert.deepEqual(errors, [], `page errors: ${errors.join("; ")}`);
  await context.close();
  console.log(`ok: ${name}`);
}

(async () => {
  const browser = await (process.argv[3] === "firefox" ? firefox : chromium).launch();
  // The Python server answers api/cast; the static site has no such address and runs the engine in the page.
  const probe = await fetch(new URL("api/cast", process.argv[2].replace(/\/?$/, "/"))).catch(() => null);
  const server = probe?.ok && (probe.headers.get("content-type") ?? "").includes("json");
  const [computer, phone] = SCREENS;
  const scenes = server ? [["no saving on the server", computer, unsaved]] : [
    ["refresh, computer", computer, refresh], ["refresh, phone", phone, refresh], ["closed page, computer", computer, closed], ["closed page, phone", phone, closed],
    ["draft", phone, draft], ["finished match", computer, finished], ["broken save", phone, broken], ["changed rules", computer, changed]];
  // Each part has its own browser profile, so they run side by side, three at a time.
  let failed = false;
  const worker = async () => {
    for (let next = scenes.shift(); next; next = scenes.shift()) {
      await run(browser, ...next).catch((error) => { failed = true; console.error(`FAILED: ${next[0]}\n`, error); });
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((error) => { console.error(error); process.exit(1); });
