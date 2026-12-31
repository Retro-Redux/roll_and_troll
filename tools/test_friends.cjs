// Three people play one match together, each in their own browser window: one hosts and gets a code,
// one joins from an invite link on a phone-sized screen, one types the code. One of them drops out
// part way and the game plays on for them. Needs tools/signal_server.cjs running.
// Example: node tools/test_friends.cjs http://localhost:8000 chromium 9000 [folder for screenshots]
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

const [base, browserName = "chromium", signalPort = "9000", shots] = process.argv.slice(2);
const errors = [];

async function open(browser, viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1 });
  await context.addInitScript((port) => {
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"], ["racers", "base"], ["tracks", "base"]]) localStorage.setItem(`rollandtroll-${key}`, value);
    localStorage.setItem("rollandtroll-test-play-for", "4000");
    localStorage.setItem("rollandtroll-signal", JSON.stringify({ host: "127.0.0.1", port: Number(port), path: "/", secure: false }));
  }, signalPort);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  return page;
}
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);
const has = (page, selector) => page.locator(selector).first().isVisible().catch(() => false);

/** Do whatever this person is being asked to do right now. Returns the screen they are on. */
async function step(page) {
  if (page.isClosed()) return "gone";
  if (await has(page, "main.final")) return "final";
  for (const selector of ['#prompt [data-action="roll"]', "#prompt [data-decision]", '.podium [data-action="continue"]:not([disabled])', "button.card.pick", "button.card.draft-pick"]) {
    if (await has(page, selector)) { await page.locator(selector).first().click({ timeout: 2000 }).catch(() => {}); return selector; }
  }
  return "waiting";
}

(async () => {
  const browser = await (browserName === "firefox" ? firefox : chromium).launch(browserName === "firefox" ? {} : { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] });
  const host = await open(browser, { width: 1280, height: 900 });
  await host.goto(base);
  await host.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await host.fill("#name", "Hattie");
  await shot(host, "menu");
  await host.click('[data-action="host"]');
  await host.waitForSelector(".lobby-code", { timeout: 30000 });
  const code = await host.locator(".lobby-code").getAttribute("aria-label").then((label) => label.replaceAll(" ", ""));
  assert.match(code, /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/, "the code is four consonants");

  // A friend on a phone opens the invite link: the code is already typed in.
  const phone = await open(browser, { width: 390, height: 844 });
  await phone.goto(`${base}/?join=${code}`);
  await phone.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  assert.equal(await phone.inputValue("#code"), code);
  await phone.fill("#name", "Pho");
  await shot(phone, "join-phone");
  await phone.click("#join-form button");
  await phone.waitForSelector(".lobby-players", { timeout: 30000 });

  // A wrong code says so and stays on the join screen.
  const laptop = await open(browser, { width: 1100, height: 800 });
  await laptop.goto(base);
  await laptop.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await laptop.click('[data-action="join"]');
  await laptop.fill("#name", "Hattie");   // same name as the host: the lobby tells them apart
  await laptop.fill("#code", code === "ZZZZ" ? "BBBB" : "zzzz");
  await laptop.click("#join-form button");
  await laptop.waitForSelector(".error", { timeout: 30000 });
  assert.match(await laptop.textContent(".error"), /No game is open with that code/);
  await laptop.fill("#code", code.toLowerCase());
  await laptop.click("#join-form button");
  await laptop.waitForSelector(".lobby-players", { timeout: 30000 });

  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 3);
  const names = await host.locator(".lobby-players li:not(.cpu):not(.open) strong").allTextContents();
  assert.deepEqual(names, ["Hattie", "Pho", "Hattie 2"]);
  // The host's choices reach the friends' lobbies. Only the host has the buttons.
  await host.click('[data-opponents="1"]');
  await phone.waitForFunction(() => document.querySelectorAll(".lobby-players li.cpu").length === 1);
  assert.equal(await phone.locator('[data-action="start"]').count(), 0);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the lobby fits a phone");
  await shot(host, "lobby-host");
  await shot(phone, "lobby-phone");

  await host.click('[data-action="start"]');
  const people = [host, phone, laptop];
  for (const page of people) await page.waitForSelector("button.card.pick", { timeout: 60000 });
  const hands = await Promise.all(people.map((page) => page.locator(".hand .card").evaluateAll((cards) => cards.map((card) => card.dataset.card).join())));
  assert.equal(new Set(hands).size, 3, "everyone holds their own hand");
  // Picks are secret and made at once: the first to pick waits for the others.
  await phone.locator("button.card.pick").first().click();
  await phone.waitForSelector(".pick-wait");
  assert.match(await phone.textContent(".pick-wait"), /Waiting for Hattie and Hattie 2/);
  await phone.waitForSelector(".hand .card.chosen", { state: "visible" });
  assert.equal(await phone.locator("button.card.pick").count(), 0, "a pick cannot be changed");
  await phone.waitForTimeout(shots ? 1500 : 0);
  await shot(phone, "picked-phone");

  // The laptop dawdles over its pick. After a while the host may pick for it, and everyone is told.
  await host.locator("button.card.pick").first().click();
  await host.click('[data-action="play-for"]', { timeout: 30000 });
  await laptop.waitForSelector(".board", { timeout: 30000 });
  await phone.waitForFunction(() => /Hattie played for Hattie 2/.test(document.getElementById("toast")?.textContent ?? ""), null, { timeout: 15000 });
  await shot(phone, "played-for-phone");

  let dropped = false, waits = 0, sawWaiting = false, sawNames = false, sawCall = false;
  const deadline = Date.now() + 9 * 60 * 1000;
  for (;;) {
    assert.ok(Date.now() < deadline, "the match finished in time");
    const screens = [];
    for (const page of people) screens.push(await step(page));
    sawNames ||= await phone.evaluate(() => /(Hattie|Pho|Hattie 2)'s turn \(/.test(document.getElementById("log")?.textContent ?? "")).catch(() => false);
    sawCall ||= await phone.title().then((title) => title.startsWith("Your call")).catch(() => false);
    if (!sawWaiting && await has(phone, "#prompt .waiting")) { sawWaiting = true; await shot(phone, "waiting-phone"); await shot(host, "race-host"); }
    // Part way through the first race the laptop's window closes. Nobody should get stuck.
    if (!dropped && sawWaiting && ++waits > 12) {
      dropped = true;
      await laptop.context().close();
      await host.waitForFunction(() => /Hattie 2 (left|lost)/.test(document.getElementById("toast")?.textContent ?? ""), null, { timeout: 30000 });
      await shot(host, "friend-dropped");
      // Everyone hears it, not only the host.
      await phone.waitForFunction(() => /Hattie 2 (left|lost)/.test(document.getElementById("toast")?.textContent ?? ""), null, { timeout: 30000 });
    }
    if (screens.every((screen) => screen === "final" || screen === "gone")) break;
    await host.waitForTimeout(150);
  }
  assert.ok(dropped && sawWaiting);
  // Captions say whose racer it is, and being asked says so in the browser tab.
  assert.ok(sawNames, "the race log names players");
  assert.ok(sawCall, "the tab title says Your call");
  const totals = async (page) => page.locator(".breakdown tbody tr").evaluateAll((rows) => rows.map((row) => `${row.querySelector("th").textContent.replace(" (you)", "").replace(" Winner", "")}=${row.querySelector(".total").textContent}`).sort().join());
  await host.waitForTimeout(6000);   // let the standings finish counting up
  assert.equal(await totals(host), await totals(phone), "both see the same final scores");
  assert.equal(await host.locator(".breakdown tbody tr").count(), 4);
  await shot(host, "final-host");
  await shot(phone, "final-phone");

  // The host takes everyone back to the lobby for another game; the friend who left is no longer listed.
  await host.click('[data-action="again"]');
  await phone.waitForSelector(".lobby-players", { timeout: 20000 });
  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 2);
  // When the host closes the room, the friend is told and lands on the main menu.
  await host.click('[data-action="menu"]');
  await phone.waitForSelector(".main-menu .error", { timeout: 20000 });
  assert.match(await phone.textContent(".main-menu .error"), /The host ended the game/);
  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`friends: ok (${browserName}, code ${code})`);
})().catch((error) => { console.error(error); process.exit(1); });
