// The host's page closes in the middle of a match with friends. Everyone waits; the host opens the game
// again, resumes under the same code, and the match goes on where it stopped. Needs tools/signal_server.cjs.
// Example: node tools/test_host_returns.cjs http://localhost:8000 chromium 9000 [folder for screenshots]
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

const [base, browserName = "chromium", signalPort = "9000", shots] = process.argv.slice(2);
const errors = [];
const pages = [];

async function open(browser, viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1 });
  await context.addInitScript((port) => {
    // The shortest race limit here: now and then a race runs to its limit, and 40 rounds take longer than this check has.
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"], ["racers", "base"], ["tracks", "base"], ["rounds", "20"]]) localStorage.setItem(`rollandtroll-${key}`, value);
    localStorage.setItem("rollandtroll-test-pause", "5000");
    localStorage.setItem("rollandtroll-test-no-standby", "1");   // this check is about a game nobody can take over
    localStorage.setItem("rollandtroll-signal", JSON.stringify({ host: "127.0.0.1", port: Number(port), path: "/", secure: false }));
  }, signalPort);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  pages.push(page);
  return page;
}
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);
const has = (page, selector) => page.locator(selector).first().isVisible().catch(() => false);
const noticed = (page, words, timeout = 30000) => page.waitForFunction((text) => new RegExp(text, "s").test(document.getElementById("notice-layer")?.textContent ?? ""), words, { timeout });
const noNotice = (page) => page.waitForSelector("#notice-layer", { state: "detached", timeout: 30000 });

async function step(page) {
  if (page.isClosed()) return "gone";
  if (await has(page, "main.final")) return "final";
  for (const selector of ['#prompt [data-action="roll"]', "#prompt [data-decision]", '.podium [data-action="continue"]:not([disabled])', "button.card.pick"]) {
    if (await has(page, selector)) { await page.locator(selector).first().click({ timeout: 2000 }).catch(() => {}); return selector; }
  }
  return "waiting";
}
const log = (page) => page.evaluate(() => document.getElementById("log")?.textContent ?? "");

(async () => {
  const browser = await (browserName === "firefox" ? firefox : chromium).launch({ args: browserName === "firefox" ? [] : ["--disable-features=WebRtcHideLocalIpsWithMdns"], firefoxUserPrefs: { "media.peerconnection.ice.obfuscate_host_addresses": false } });
  const host = await open(browser, { width: 1280, height: 900 });
  await host.goto(base);
  await host.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await host.fill("#name", "Hattie");
  await host.click('[data-action="host"]');
  await host.waitForSelector(".lobby-code", { timeout: 30000 });
  const code = await host.locator(".lobby-code").getAttribute("aria-label").then((label) => label.replaceAll(" ", ""));
  const join = async (viewport, name) => {
    const page = await open(browser, viewport);
    await page.goto(`${base}/?join=${code}`);
    await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
    await page.fill("#name", name);
    await page.click("#join-form button[type=submit]");
    await page.waitForSelector(".lobby-players", { timeout: 30000 });
    return page;
  };
  const phone = await join({ width: 390, height: 844 }, "Pho");
  const laptop = await join({ width: 1100, height: 800 }, "Zed");
  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 3);
  await host.click('[data-action="start"]');
  const people = [host, phone, laptop];
  for (const page of people) await page.waitForSelector("button.card.pick", { timeout: 60000 });

  const play = async (rounds) => { for (let n = 0; n < rounds; n++) { for (const page of people) await step(page); await host.waitForTimeout(150); } };
  await play(40);

  // The host's page reloads. The match is not over: it was saved on the host's device after every choice.
  const before = await log(phone);
  await host.reload();
  // Both friends see that the host is gone, on one shared clock, and either can add a minute.
  for (const page of [phone, laptop]) await noticed(page, "Hattie lost the connection.*saved on Hattie's device.*The game ends in [23]:\\d\\d.*Add a minute.*Leave game");
  await phone.click('[data-action="add-minute"]');
  await noticed(laptop, "The game ends in 3:\\d\\d.*Pho added a minute");
  await noticed(phone, "Pho added a minute");
  await shot(phone, "host-gone-phone");
  await shot(laptop, "host-gone-laptop");
  await host.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  assert.match(await host.textContent(".resume-row"), new RegExp(`You were hosting game ${code}.*saved on this device`, "s"));
  await shot(host, "menu-resume");
  await host.click('[data-action="resume-hosted"]');
  await host.waitForSelector(".board", { timeout: 60000 });
  // Friends' devices find the room again by themselves, and the game goes on where it stopped.
  for (const page of people) await noNotice(page);
  assert.ok((await log(phone)).includes(before.slice(0, 80)), "the friend's screen kept its place in the race");
  await shot(host, "host-back");

  // The host's page closes a second time, and this time one friend does not wait.
  // A reload can cut off a request first and close the page after (Firefox): the friends must not hear that the game ended.
  await play(25);
  const polls = /\/api\/match\/[^/]+\?since=\d+(&viewer=0)?$/;   // the host's own, not one passed on for a friend
  if (!host.workers().length) {   // a built site runs the engine in a worker and sends no such request
    await host.route(polls, (route) => route.abort());
    await host.waitForEvent("requestfailed", { predicate: (request) => polls.test(request.url()), timeout: 60000 });
    await host.waitForTimeout(200);
    await host.unroute(polls);
  }
  await host.reload();
  for (const page of [phone, laptop]) await noticed(page, "Hattie lost the connection.*The game ends in");
  await laptop.click('#notice-layer [data-action="quit"]');
  await laptop.waitForSelector(".main-menu", { timeout: 20000 });
  await noticed(phone, "Zed left the game");
  await shot(phone, "friend-left-while-waiting");
  await host.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await host.click('[data-action="resume-hosted"]');
  await host.waitForSelector(".board", { timeout: 60000 });
  // Back at the table, everyone is told who is missing. The game plays for them; they could still rejoin.
  for (const page of [host, phone]) await noticed(page, "Zed did not come back while the host was away.*plays for Zed from now on.*can still rejoin", 40000);
  await shot(host, "host-back-note");
  await shot(phone, "host-back-note-phone");
  for (const page of [host, phone]) { await page.click('[data-action="absent-ok"]'); await noNotice(page); }
  await host.waitForFunction(() => document.querySelectorAll("#lineup .seat.auto .auto-tag").length === 1, null, { timeout: 15000 });
  people.pop();

  const deadline = Date.now() + 14 * 60 * 1000; // room for a long match, as in test_friends.cjs
  for (;;) {
    assert.ok(Date.now() < deadline, "the match finished in time");
    const screens = [];
    for (const page of people) screens.push(await step(page));
    if (screens.every((screen) => screen === "final")) break;
    await host.waitForTimeout(150);
  }
  const totals = async (page) => page.locator(".breakdown tbody tr").evaluateAll((rows) => rows.map((row) => `${row.querySelector("th").textContent.replace(" (you)", "").replace(" Winner", "")}=${row.querySelector(".total").textContent}`).sort().join());
  await host.waitForTimeout(6000);
  assert.equal(await totals(host), await totals(phone), "host and friend see the same final scores");

  // A host who never comes back: when the clock runs out, the game ends for whoever waited, with the scores so far.
  await host.click('[data-action="menu"]');
  const host2 = await open(browser, { width: 1280, height: 900 });
  await host2.goto(base);
  await host2.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await host2.fill("#name", "Ann");
  await host2.click('[data-action="host"]');
  await host2.waitForSelector(".lobby-code", { timeout: 30000 });
  const code2 = await host2.locator(".lobby-code").getAttribute("aria-label").then((label) => label.replaceAll(" ", ""));
  const guest = await open(browser, { width: 390, height: 844 });
  await guest.addInitScript(() => localStorage.setItem("rollandtroll-test-wait", "6000"));
  await guest.goto(`${base}/?join=${code2}`);
  await guest.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await guest.fill("#name", "Bo");
  await guest.click("#join-form button[type=submit]");
  await guest.waitForSelector(".lobby-players", { timeout: 30000 });
  await host2.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 2);
  await host2.click('[data-action="start"]');
  await guest.waitForSelector("button.card.pick", { timeout: 60000 });
  await host2.context().close();
  await noticed(guest, "Ann lost the connection.*The game ends in 0:0\\d");
  await noticed(guest, "The game is over.*Ann was hosting and did not come back in time.*Main menu");
  await shot(guest, "game-over-waiting");
  await guest.click('[data-action="wait-ok"]');
  await guest.waitForSelector(".main-menu .rejoin-row", { timeout: 10000 });
  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`host returns: ok (${browserName}, code ${code})`);
})().catch(async (error) => {
  console.error(error);
  for (const [n, page] of pages.entries()) {
    if (page.isClosed()) continue;
    console.error(`window ${n}:`, await page.evaluate(() => (document.getElementById("notice-layer")?.innerText ?? "") + " | " + document.getElementById("app").innerText.replace(/\s+/g, " ").slice(0, 300)).catch(() => "?"));
    if (shots) await page.screenshot({ path: `${shots}/failed-window-${n}.png` }).catch(() => {});
  }
  console.error("page errors:", errors);
  process.exit(1);
});
