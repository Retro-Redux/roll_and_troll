// The host leaves racers out: chosen in Meet the racers, kept on this device, changed in the lobby, seen by a
// friend who cannot change it, and followed by the match. Needs tools/signal_server.cjs running.
// Example: node tools/test_left_out.cjs http://localhost:8000 chromium 9000 [folder for screenshots]
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

const [base, browserName = "chromium", signalPort = "9000", shots] = process.argv.slice(2);
const errors = [];

async function open(browser, viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1 });
  await context.addInitScript((port) => {
    if (localStorage.getItem("rollandtroll-signal")) return;
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"], ["racers", "base"], ["tracks", "base"]]) localStorage.setItem(`rollandtroll-${key}`, value);
    localStorage.setItem("rollandtroll-signal", JSON.stringify({ host: "127.0.0.1", port: Number(port), path: "/", secure: false }));
  }, signalPort);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  return page;
}
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : Promise.resolve());
const enter = (page) => page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
const line = (page) => page.locator(".leave-line > span").textContent();
const faces = (page) => page.locator(".leave-faces button").evaluateAll((all) => all.map((button) => button.dataset.look));
const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("rollandtroll-left-out") ?? "[]"));
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

(async () => {
  const browser = await (browserName === "firefox" ? firefox : chromium).launch(browserName === "firefox" ? {} : { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] });
  const host = await open(browser, { width: 1280, height: 900 });
  await host.goto(base);
  await enter(host);

  // Meet the racers: nobody is left out, and the cards are all there.
  await host.click('[data-action="gallery"]');
  assert.match(await line(host), /^Left out by you · None$/);
  assert.equal(await host.locator(".card-grid .card").count(), 72);
  await shot(host, "gallery");
  await host.click('[data-action="leave-edit"]');
  assert.equal(await host.locator("[data-leave]").count(), 72);
  const first = host.locator("[data-leave]").first();
  const before = await first.boundingBox();
  await first.click();
  const after = await first.boundingBox();
  assert.ok(Math.abs(after.y - before.y) < 1 && Math.abs(after.x - before.x) < 1, "the first racer left out moves nothing");
  for (let at = 1; at < 6; at += 1) await host.locator("[data-leave]").nth(at * 3).click();
  assert.match(await host.locator(".leave-bar strong").textContent(), /^6 of 6 left out$/);
  assert.equal(await host.locator("[data-leave]:not([disabled])").count(), 6, "after six, only those six can still be pressed");
  await shot(host, "gallery-six");
  await first.click();
  assert.equal(await host.locator("[data-leave][disabled]").count(), 0, "taking one back frees the rest");
  // By keyboard too: the focus stays on the racer that was pressed.
  await first.press("Enter");
  assert.equal(await host.evaluate(() => document.activeElement.dataset.leave), await first.getAttribute("data-leave"));
  await host.click('[data-action="leave-done"]');
  assert.equal((await faces(host)).length, 6);
  const list = await kept(host);
  assert.equal(list.length, 6);
  // A face opens that racer's card.
  await host.locator(".leave-faces button").first().click();
  await host.waitForSelector("#layer .card");
  await host.keyboard.press("Escape");

  // The list is still there after the page is opened again, and a damaged one is put right.
  await host.evaluate(() => { const list = JSON.parse(localStorage.getItem("rollandtroll-left-out")); localStorage.setItem("rollandtroll-left-out", JSON.stringify([...list, "nobody", list[0], 7])); });
  await host.reload();
  await enter(host);
  await host.click('[data-action="gallery"]');
  assert.deepEqual(await faces(host), list);
  await host.click('[data-action="menu"]');
  await host.fill("#name", "Hattie");

  // The lobby shows the same list, and the friend sees whose it is.
  await host.click('[data-action="host"]');
  await host.waitForSelector(".lobby-code", { timeout: 30000 });
  assert.deepEqual(await faces(host), list);
  const code = (await host.locator(".lobby-code").getAttribute("aria-label")).replaceAll(" ", "");
  const friend = await open(browser, { width: 390, height: 844 });
  await friend.goto(`${base}/?join=${code}`);
  await enter(friend);
  await friend.fill("#name", "Ben");
  await friend.click("#join-form button[type=submit]");
  await friend.waitForSelector(".leave-line", { timeout: 60000 });
  assert.match(await line(friend), /^Left out by Hattie · 6$/);
  assert.deepEqual(await faces(friend), list);
  assert.equal(await friend.locator('[data-action="leave-edit"], [data-leave]').count(), 0, "a friend has nothing to change it with");
  await friend.locator(".leave-faces button").nth(1).click();
  await friend.waitForSelector("#layer .card");
  await friend.keyboard.press("Escape");
  await friend.locator(".leave-out").scrollIntoViewIfNeeded();
  await shot(friend, "lobby-friend");
  assert.ok(await fits(friend));

  // The host changes it in the lobby, and the friend's screen follows at once.
  await host.click('[data-action="leave-edit"]');
  assert.equal(await host.locator("[data-leave]").count(), 36, "the lobby offers the racers of the set that is chosen");
  await host.locator(`[data-leave="${list[5]}"]`).click();
  await friend.waitForFunction(() => document.querySelectorAll(".leave-faces button").length === 5);
  await host.locator(".leave-out").scrollIntoViewIfNeeded();
  await shot(host, "lobby-host");
  // With the other set those racers are not in the game anyway: they stay on the list, and can be taken off it.
  await host.click('[data-racers="second"]');
  assert.equal(await host.locator("[data-leave]").count(), 36 + 5);
  assert.equal(await host.locator(".leave-faces .idle").count(), 5);
  await host.click('[data-racers="base"]');
  await host.click('[data-action="leave-done"]');

  // Nobody is dealt one of them, and everybody's copy of the match knows the list.
  const asked = host.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/match"), { timeout: 30000 }).catch(() => null);
  await host.click('[data-action="start"]');
  await Promise.all([host, friend].map((page) => page.waitForSelector("button.card.pick", { timeout: 60000 })));
  const request = await asked;
  if (request) assert.deepEqual(request.postDataJSON().leftOut, list.slice(0, 5));
  for (const page of [host, friend]) {
    const hand = await page.locator("button.card.pick").evaluateAll((cards) => cards.map((card) => card.dataset.card));
    assert.equal(hand.length, 4);
    assert.ok(hand.every((card) => !list.slice(0, 5).includes(card)));
  }

  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`Leaving racers out works in ${browserName}.`);
})().catch((error) => { console.error(error); process.exit(1); });
