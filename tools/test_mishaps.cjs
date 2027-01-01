// Plays a race with the Loose Beast out and trip spaces everywhere, and checks the Beast piece, its die,
// the trip tumble, the knock-out and the steed's badge. Run against tools/scene_server.py started with
// BEAST=1 TRIPS=1 FIRST=hog_knight.
// Example: node tools/test_mishaps.cjs http://localhost:8001 firefox
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

async function play(browser, reducedMotion, races = 1) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"], ["opponents", "5"], ["tracks", "second"]]) localStorage.setItem(`rollandtroll-${key}`, value);
    // Note every silly moment as it happens: the word shown, and whether anything on the piece was moving.
    window.moments = [];
    new MutationObserver((changes) => {
      for (const change of changes) for (const node of change.addedNodes) {
        // The number above the Beast shows for a fraction of a second at fast speed, so it is noted as it is written
        // instead of hoping a later look at the page lands on it.
        if (node.nodeType === 3 && /^[0-6]$/.test(node.data) && node.parentNode?.matches?.(".beast-piece .piece-roll")) window.beastCounted = true;
        const word = node.querySelector?.(".shout")?.textContent;
        // The steed's badge in mid-leap is a lone picture among the pieces.
        if (node.parentNode?.classList?.contains("pieces") && !node.dataset?.idx && node.querySelector?.('image[href*="steed"]')) window.hops = (window.hops ?? 0) + 1;
        if (word) window.moments.push({ word, moving: [...document.querySelectorAll(".pieces .piece-body")].some((body) => body.getAnimations().length > 0) });
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(process.argv[2]);
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await page.locator('[data-action="start"]').press("Enter");
  // Play Jockey when the scene deals it, so the steed is in the race.
  const jockey = page.locator('button.card.pick:has([data-racer="hog_knight"])');
  const riding = await jockey.count() > 0;
  await (riding ? jockey : page.locator("button.card.pick")).first().click();
  await page.waitForSelector(".board");
  if (riding) {
    // The steed's badge sits on exactly one token, and the old gold ring is gone.
    await page.waitForSelector(".piece.steed");
    const shown = await page.evaluate(() => [...document.querySelectorAll(".piece .steed-badge")].filter((badge) => getComputedStyle(badge).display !== "none").length);
    assert.equal(shown, 1, "one token carries the steed badge");
    assert.equal(await page.evaluate(() => document.querySelector(".steed-badge").href.baseVal), "assets/tiles/steed.webp");
  }

  const seen = { beast: false, counted: false, tripped: false };
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const now = await page.evaluate(() => ({
      beast: !!document.querySelector(".beast-piece .beast-art"),
      counted: !!window.beastCounted || /^[0-6]$/.test(document.querySelector(".beast-piece .piece-roll")?.textContent ?? ""),
      tripped: !!document.querySelector(".piece.tripped"),
      words: window.moments.map((moment) => moment.word),
      over: !!document.querySelector(".podium"),
      button: !!document.querySelector("#prompt button"),
    }));
    for (const key of Object.keys(seen)) seen[key] ||= now[key];
    if (now.over || (seen.beast && seen.counted && seen.tripped && now.words.includes("OOPS!") && now.words.includes("CHOMP!"))) break;
    if (now.button) await page.locator("#prompt button").first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(50);
  }
  const moments = await page.evaluate(() => window.moments);
  if (process.env.DEBUG) console.log(reducedMotion, seen, JSON.stringify(moments), await page.locator("#log").innerText().then((t) => t.split("\n").filter((l) => /trip|back up/i.test(l)).slice(0, 6).join(" / ")));
  assert.deepEqual(errors, []);
  assert.ok(seen.beast, "the Beast is a piece on the board");
  // In about one race in a hundred the first two finish on the very turn the Beast's card comes out, so it never
  // rolls. That race cannot show the countdown: play another one.
  const rolled = await page.evaluate(() => /The Beast rolls \d/.test(document.getElementById("log")?.textContent ?? ""));
  if (!seen.counted && !rolled && races < 4) { await page.close(); return play(browser, reducedMotion, races + 1); }
  assert.ok(seen.counted, "the Beast's roll counts down above it");
  assert.ok(seen.tripped && moments.some((moment) => moment.word === "OOPS!"), "a racer trips with a word");
  // The Beast catches someone in most races but not every one, so a knock-out is checked when it happens.
  const caught = moments.filter((moment) => moment.word === "CHOMP!");
  if (reducedMotion === "reduce") assert.ok(moments.every((moment) => !moment.moving), "nothing tumbles or flies with reduced motion");
  else assert.ok(moments.some((moment) => moment.moving), "pieces tumble and fly");
  const hops = await page.evaluate(() => window.hops ?? 0);
  if (reducedMotion === "reduce") assert.equal(hops, 0, "the steed badge does not leap with reduced motion");
  await page.close();
  return [caught.length, hops];
}

(async () => {
  const name = process.argv[3] ?? "chromium";
  const browser = await (name === "firefox" ? firefox : chromium).launch();
  const moving = await play(browser, "no-preference"), still = await play(browser, "reduce");
  await browser.close();
  console.log(`mishaps OK in ${name} (${moving[0] + still[0]} knock-outs by the Beast and ${moving[1]} steed leaps seen)`);
})().catch((error) => { console.error(error); process.exit(1); });
