// The host's page closes in the middle of a match with friends. One friend's computer is the standby:
// it takes the game over after a few seconds and everyone plays on. The old host then opens the game
// again and gets its seat back as a player. Needs tools/signal_server.cjs.
// Example: node tools/test_guest_host.cjs http://localhost:8000 chromium 9000 [folder for screenshots]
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
    localStorage.setItem("rollandtroll-signal", JSON.stringify({ host: "127.0.0.1", port: Number(port), path: "/", secure: false }));
  }, signalPort);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.text().includes("[room]")) console.error(`window ${pages.indexOf(page)} said:`, message.text()); });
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
  await play(14);   // short, so that a break between races is still to come when the first host returns

  // The host's page goes away. Zed's computer is the standby and takes the game over.
  const before = await log(phone);
  // What was said in the chat stays with the game when it moves.
  await host.evaluate(async () => (await import("/room.js")).sayChat("said before the switch"));
  await phone.waitForFunction(() => [...document.querySelectorAll(".chat-lines p")].some((row) => row.textContent.includes("said before the switch")), null, { timeout: 15000 });
  await host.goto(`${base}/styles.css`);   // away from the game, on the same site so the saved game stays
  await noticed(phone, "Hattie lost the connection.*The game is moving to another player's device");
  await shot(phone, "moving-phone");
  await noticed(laptop, "You are hosting now.*The game moved to your device, and Hattie did not reconnect.*plays for Hattie from now on.*can still rejoin", 60000);
  await noticed(phone, "Zed is hosting now.*The game moved to Zed's device, and Hattie did not reconnect", 30000);
  await shot(laptop, "guest-host-laptop");
  await shot(phone, "guest-host-phone");
  for (const page of [phone, laptop]) { await page.click('[data-action="absent-ok"]'); await noNotice(page); }
  assert.ok((await log(phone)).includes(before.slice(0, 80)), "the friend's screen kept its place in the race");
  await laptop.waitForFunction(() => document.querySelectorAll("#lineup .seat.auto .auto-tag").length === 1, null, { timeout: 15000 });
  await phone.evaluate(async () => (await import("/room.js")).sayChat("said to the guest host"));
  for (const page of [phone, laptop]) {
    await page.waitForFunction(() => [...document.querySelectorAll(".chat-lines p")].some((row) => row.textContent.includes("said to the guest host")), null, { timeout: 15000 });
    assert.match(await page.locator(".chat-lines").textContent(), /Hattie said before the switch.*Pho( \(you\))? said to the guest host/, "the chat moved with the game");
  }
  // A guest host cannot end the game for everyone: their menu has Leave game instead.
  await laptop.click('[data-action="pause"]');
  await laptop.waitForSelector('.sheet [data-action="host-leave-ask"]');
  assert.equal(await laptop.locator('.sheet [data-action="end-ask"]').count(), 0, "a guest host has no End game");
  await shot(laptop, "guest-host-menu");
  // A guest host has no Remove buttons at all; the log says who hosts now.
  await laptop.click('.sheet [data-action="players"]');
  await laptop.waitForSelector(".player-list");
  assert.match(await laptop.locator(".player-list li", { hasText: "Hattie" }).textContent(), /started this game/);
  assert.equal(await laptop.locator(".player-list li", { hasText: "Hattie" }).locator('[data-action="remove-ask"]').count(), 0);
  assert.equal(await laptop.locator(".player-list li", { hasText: "Pho" }).locator('[data-action="remove-ask"]').count(), 0, "a guest host removes nobody");
  assert.match(await laptop.locator(".sheet").textContent(), /Only Hattie can remove players/);
  assert.match(await laptop.locator("#log p.note").allTextContents().then((lines) => lines.join(" ")), /You are hosting now/);
  assert.match(await phone.locator("#log p.note").allTextContents().then((lines) => lines.join(" ")), /Zed is hosting now/);
  await shot(laptop, "guest-host-players");
  await laptop.click('.sheet [data-action="layer-back"]');
  await laptop.click('.sheet [data-action="layer-back"]');
  people.shift();
  await play(6);

  // The old host opens the game again. Its saved copy is out of date: it joins the guest host as a player.
  await host.goto(base);
  await host.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await host.click('[data-action="resume-hosted"]');
  await host.waitForSelector(".board", { timeout: 60000 });
  await noticed(host, "You're back.*Zed's device is running the game now.*moves back to your device between races");
  await shot(host, "old-host-note");
  await host.click('[data-action="back-ok"]');
  await laptop.waitForFunction(() => document.querySelectorAll("#lineup .seat.auto").length === 0, null, { timeout: 60000 });
  assert.equal(await host.evaluate(() => localStorage.getItem("rollandtroll-hosted")), null, "the old host no longer keeps a copy to resume");
  await shot(host, "old-host-back");
  people.unshift(host);

  const deadline = Date.now() + 14 * 60 * 1000; // room for a long match, as in test_friends.cjs
  for (;;) {
    assert.ok(Date.now() < deadline, "the match finished in time");
    const screens = [];
    for (const page of people) screens.push(await step(page));
    if (screens.every((screen) => screen === "final")) break;
    await laptop.waitForTimeout(150);
  }
  const totals = async (page) => page.locator(".breakdown tbody tr").evaluateAll((rows) => rows.map((row) => `${row.querySelector("th").textContent.replace(" (you)", "").replace(" Winner", "")}=${row.querySelector(".total").textContent}`).sort().join());
  await laptop.waitForTimeout(6000);
  assert.equal(await totals(laptop), await totals(phone), "guest host and friend see the same final scores");
  assert.equal(await totals(laptop), await totals(host), "guest host and old host see the same final scores");
  // Between two races the game moved back to the first host's device, so the rematch is theirs to start.
  assert.ok(await has(host, '[data-action="again"]'), "the first host is hosting again");
  assert.ok(!(await has(laptop, '[data-action="again"]')));
  await shot(host, "final-first-host");

  // A host who leaves a running game does not end it: it moves to the standby, and the game plays their racers.
  await host.click('[data-action="again"]');
  await host.waitForSelector(".lobby-players", { timeout: 20000 });
  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 3, null, { timeout: 30000 });
  await host.click('[data-action="start"]');
  for (const page of people) await page.waitForSelector("button.card.pick", { timeout: 60000 });
  await play(20);
  await host.click('[data-action="pause"]');
  for (;;) {
    if (await has(host, '.sheet [data-action="host-leave-ask"]')) break;
    await host.click('.sheet [data-action="layer-back"]');
    await host.waitForTimeout(1500);
    await host.click('[data-action="pause"]');
    assert.ok(Date.now() < deadline + 120000, "the host's menu offers Leave game once a standby is ready");
  }
  assert.equal(await host.locator('.sheet [data-action="end-ask"]').count(), 1, "the first host can still end the game");
  await host.click('[data-action="host-leave-ask"]');
  await host.waitForFunction(() => /Leave game\?.*moves to another player's device/s.test(document.querySelector(".sheet")?.textContent ?? ""));
  await shot(host, "host-leave-ask");
  await host.click('[data-action="host-leave-yes"]');
  await host.waitForSelector(".main-menu", { timeout: 40000 });
  people.shift();
  await laptop.waitForFunction(() => document.querySelectorAll("#lineup .seat.auto .auto-tag").length === 1 || document.querySelector("button.card.pick"), null, { timeout: 60000 });
  for (const page of people) await noNotice(page);
  await laptop.click('[data-action="pause"]');
  await laptop.waitForSelector('.sheet [data-action="host-leave-ask"]');
  await laptop.click('.sheet [data-action="layer-back"]');
  await play(30);
  assert.notEqual(await step(phone), "gone");
  await shot(laptop, "after-host-left");
  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`guest host: ok (${browserName}, code ${code})`);
})().catch(async (error) => {
  console.error(error);
  for (const [n, page] of pages.entries()) console.error(`room ${n}:`, await page.evaluate(async () => (await import("/room.js")).roomDebug() + " played=" + document.querySelectorAll("#log li, #log p").length).catch((problem) => String(problem)));
  for (const [n, page] of pages.entries()) {
    if (page.isClosed()) continue;
    console.error(`window ${n}:`, await page.evaluate(() => (document.getElementById("notice-layer")?.innerText ?? "") + " | " + document.getElementById("app").innerText.replace(/\s+/g, " ").slice(0, 300)).catch(() => "?"));
    if (shots) await page.screenshot({ path: `${shots}/failed-window-${n}.png` }).catch(() => {});
  }
  console.error("page errors:", errors);
  process.exit(1);
});
