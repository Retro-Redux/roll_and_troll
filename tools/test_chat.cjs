// Chat in a game with friends: a host on a computer, a friend on a phone and a friend on a laptop write to each
// other in the lobby and during a race. Checks the two tabs, the emoji pictures, that markup arrives as plain text,
// the phone's button with its count and preview, and that someone who comes back gets the earlier messages.
// A solo game has no chat and keeps its log. Needs tools/signal_server.cjs running.
// Example: node tools/test_chat.cjs http://localhost:8000 chromium 9000 [folder for screenshots]
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

const [base, browserName = "chromium", signalPort = "9000", shots] = process.argv.slice(2);
const errors = [];

async function open(browser, viewport, touch = false) {
  const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: shots ? 2 : 1 });
  await context.addInitScript((port) => {
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"], ["racers", "base"], ["tracks", "base"]]) localStorage.setItem(`rollandtroll-${key}`, value);
    localStorage.setItem("rollandtroll-test-no-standby", "1");
    localStorage.setItem("rollandtroll-signal", JSON.stringify({ host: "127.0.0.1", port: Number(port), path: "/", secure: false }));
  }, signalPort);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  return page;
}
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : Promise.resolve());
const texts = (page) => page.locator(".chat-lines p").evaluateAll((rows) => rows.map((row) => row.textContent + [...row.querySelectorAll("img")].map((image) => image.alt).join("")));
const said = (page, words) => page.waitForFunction((text) => [...document.querySelectorAll(".chat-lines p")].some((row) => row.textContent.includes(text)), words, { timeout: 15000 });
async function write(page, words) {
  await page.fill(".chat-input", words);
  await page.press(".chat-input", "Enter");
}

(async () => {
  const browser = await (browserName === "firefox" ? firefox : chromium).launch(browserName === "firefox" ? {} : { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] });

  // A solo game: no chat, and the log is on the race screen as before.
  const solo = await open(browser, { width: 1280, height: 800 });
  await solo.goto(base);
  await solo.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await solo.locator('[data-action="start"]').press("Enter");
  await solo.waitForSelector("button.card.pick");
  await solo.locator("button.card.pick").first().click();
  await solo.waitForSelector(".side > #log", { timeout: 60000 });
  assert.equal(await solo.locator(".chatpanel, .chat-fab, #chat-home").count(), 0, "a solo game has no chat");
  await solo.close();

  const host = await open(browser, { width: 1280, height: 800 });
  await host.goto(base);
  await host.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await host.fill("#name", "Hattie");
  await host.click('[data-action="host"]');
  await host.waitForSelector(".lobby-code", { timeout: 30000 });
  const code = await host.locator(".lobby-code").getAttribute("aria-label").then((label) => label.replaceAll(" ", ""));
  const join = async (page, name) => {
    await page.goto(`${base}/?join=${code}`);
    await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
    await page.fill("#name", name);
    await page.click("#join-form button[type=submit]");
    await page.waitForSelector(".lobby-players", { timeout: 30000 });
  };
  const phone = await open(browser, { width: 390, height: 844 }, true);
  await join(phone, "Pho");
  const laptop = await open(browser, { width: 1100, height: 800 });
  await join(laptop, "Zed");
  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 3);

  // The lobby. On computers the chat is on the page beside or under the lobby's window and covers none of it;
  // the phone has a round button. There is no race yet, so no Log tab.
  await phone.waitForSelector(".chat-fab", { state: "visible" });
  for (const page of [host, laptop]) {
    await page.waitForSelector(".lobby-chat .chat-input");
    assert.equal(await page.locator(".chat-fab").isVisible(), false, "no round button where the chat is on the page");
    const apart = await page.evaluate(() => {
      const panel = document.querySelector(".menu-panel").getBoundingClientRect(), chat = document.querySelector(".lobby-chat").getBoundingClientRect();
      return chat.left >= panel.right || chat.top >= panel.bottom;
    });
    assert.ok(apart, "the chat covers nothing of the lobby's window");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the lobby with the chat is no wider than the window");
  }
  assert.equal(await host.locator('[data-chat-tab="log"]').isVisible(), false, "no Log tab in the lobby");
  await write(host, "hello <b>bold</b> <img src=x onerror=alert(1)> 😀 🦄 https://example.com");
  await said(phone, "hello");
  // Nobody has the chat open on the phone: the button counts the message and shows it for a moment.
  assert.equal(await phone.textContent(".chat-badge"), "1");
  assert.match(await phone.textContent(".chat-peek"), /Hattie: hello <b>bold<\/b>/);
  await shot(phone, "chat-lobby-phone-preview");
  await phone.tap(".chat-fab");
  await phone.waitForSelector("#chat-layer.open");
  await phone.waitForTimeout(400);   // the panel has slid up
  assert.equal(await phone.locator(".chat-badge").isVisible(), false, "opening the chat clears the count");
  const first = await phone.locator(".chat-lines p").first().evaluate((row) => ({
    text: row.textContent, tags: [...row.querySelectorAll("span *")].map((each) => each.tagName).join(), pictures: [...row.querySelectorAll("img.emoji")].map((image) => image.getAttribute("src")).join(),
    links: row.querySelectorAll("a").length }));
  // Markup is only text, links are not links, the emoji of the set is a picture of ours and the other emoji is gone.
  assert.equal(first.text, "Hattie hello <b>bold</b> <img src=x onerror=alert(1)>  https://example.com");
  assert.equal(first.tags, "IMG");
  assert.equal(first.pictures, "assets/emoji/1f600.svg");
  assert.equal(first.links, 0);
  assert.equal(await phone.locator(".chat-lines img.emoji").first().evaluate((image) => image.complete && image.naturalWidth > 0), true, "the emoji picture ships with the game");

  // The emoji drawer opens over the messages and moves nothing.
  const before = await phone.locator(".chat-lines").boundingBox();
  await phone.tap(".chat-emoji");
  await phone.waitForSelector(".chat-tray", { state: "visible" });
  assert.deepEqual(await phone.locator(".chat-lines").boundingBox(), before, "the drawer does not push the chat");
  assert.ok(await phone.locator(".chat-tray button").count() >= 60);
  await phone.locator('.chat-tray button[aria-label="thumbs up"]').tap();
  await phone.locator('.chat-tray button[aria-label="die"]').tap();
  await shot(phone, "chat-lobby-phone-emoji");
  await phone.tap(".chat-send");
  await said(host, "Pho");
  assert.deepEqual((await texts(host)).at(-1), "Pho 👍🎲");
  assert.equal(await host.locator(".chat-lines p.only-emoji").count(), 1, "a message of emoji alone is shown larger");
  // Messages cannot be highlighted; the typing box can.
  assert.equal(await host.locator(".chat-lines p").first().evaluate((row) => getComputedStyle(row).userSelect), "none");
  assert.notEqual(await host.locator(".chat-input").evaluate((box) => getComputedStyle(box).userSelect), "none");
  // A long message is cut at 120 signs.
  await write(laptop, "   ");   // nothing is sent for an empty line
  await laptop.evaluate(async () => (await import("/room.js")).sayChat("x".repeat(300)));
  await said(host, "xxxxx");
  assert.equal((await texts(host)).at(-1), `Zed ${"x".repeat(120)}`);
  assert.equal((await texts(host)).length, 3);
  await shot(host, "chat-lobby-host");
  // Escape in the chat does not open the game's menu.
  await host.press(".chat-input", "Escape");
  assert.equal(await host.locator("#layer .sheet").count(), 0);
  await phone.tap(".chat-close");
  // A narrow window has the round button and the sliding panel. Escape closes it, and so does a click outside.
  await laptop.setViewportSize({ width: 560, height: 800 });
  await laptop.click(".chat-fab");
  await laptop.waitForSelector("#chat-layer.open");
  await laptop.press(".chat-input", "Escape");
  await laptop.waitForFunction(() => !document.querySelector("#chat-layer.open"));
  await laptop.click(".chat-fab");
  await laptop.waitForSelector("#chat-layer.open");
  await laptop.waitForTimeout(400);
  await laptop.click(".chat-scrim", { position: { x: 100, y: 100 } });
  await laptop.waitForFunction(() => !document.querySelector("#chat-layer.open"));
  await laptop.setViewportSize({ width: 1100, height: 800 });
  await laptop.waitForSelector(".lobby-chat .chat-input");

  // The lobby is drawn again whenever something in the room changes: someone typing goes on typing.
  await host.click(".chat-input");
  await host.keyboard.type("half a sen");
  // A new name: what that player said before carries it too, on every screen.
  await laptop.click('[data-action="rename"]');
  await laptop.fill("#rename", "Zelda");
  await laptop.press("#rename", "Enter");
  await host.waitForFunction(() => [...document.querySelectorAll(".lobby-players strong, .lobby-players li")].some((each) => each.textContent.includes("Zelda")));
  await host.keyboard.type("tence");
  assert.equal(await host.inputValue(".chat-input"), "half a sentence", "a redrawn lobby does not take the typing box away");
  await host.fill(".chat-input", "");
  for (const page of [host, phone, laptop]) await said(page, "Zelda");
  assert.match((await texts(host)).at(-1), /^Zelda x+$/);
  assert.match((await texts(laptop)).at(-1), /^Zelda \(you\) x+$/);
  await laptop.click('[data-action="rename"]');
  await laptop.fill("#rename", "Zed");
  await laptop.press("#rename", "Enter");
  for (const page of [host, phone, laptop]) await page.waitForFunction(() => ![...document.querySelectorAll(".chat-lines p")].some((row) => row.textContent.includes("Zelda")));

  // The race. On the computer the chat is under the racers with the log as a second tab.
  await host.click('[data-action="start"]');
  for (const page of [host, phone, laptop]) await page.waitForSelector("button.card.pick", { timeout: 60000 });
  for (const page of [host, phone, laptop]) await page.locator("button.card.pick").first().click();
  for (const page of [host, phone, laptop]) await page.waitForSelector(".board", { timeout: 60000 });
  await host.waitForSelector("#chat-home .chatpanel");
  assert.equal(await host.locator(".chat-fab").isVisible(), false, "no round button where the chat is on the screen");
  assert.equal((await texts(host)).length, 3, "the lobby's messages are still there");
  const box = await host.locator("#chat-home .chatpanel").boundingBox();
  const list = await host.locator("#lineup").boundingBox();
  assert.ok(box.y >= list.y + list.height && box.y + box.height <= 800 + 1 && box.height >= 200, `the chat box sits under the racers and on the screen (${JSON.stringify(box)})`);
  // Whoever is asked to roll does, until the log has something to show.
  for (let tries = 0; tries < 80 && !await host.evaluate(() => /turn \(/.test(document.getElementById("log")?.textContent ?? "")); tries += 1) {
    for (const page of [host, phone, laptop]) await page.locator("#prompt button:not([disabled])").first().click({ timeout: 500 }).catch(() => {});
    await host.waitForTimeout(300);
  }
  assert.match(await host.evaluate(() => document.getElementById("log").textContent), /turn \(/);
  assert.equal(await host.locator("#log").isVisible(), false, "the log is on its own tab");
  await host.click('[data-chat-tab="log"]');
  assert.equal(await host.locator("#log").isVisible(), true);
  assert.equal(await host.locator(".chat-lines").isVisible(), false, "the Log tab holds only the log");
  assert.equal(await host.locator(".chat-form").isVisible(), false);
  assert.equal(await host.locator("#log .chat-lines, #log b").count(), 0);
  await shot(host, "chat-race-host-log");
  // A message while the host reads the log: a dot on the Chat tab.
  await phone.tap(".chat-fab");
  await write(phone, "good luck 🏁");
  await host.waitForSelector(".chat-dot", { state: "visible" });
  await host.click('[data-chat-tab="chat"]');
  assert.equal(await host.locator(".chat-dot").isVisible(), false);
  assert.equal((await texts(host)).at(-1), "Pho good luck 🏁");
  await write(host, "you too");
  await said(phone, "you too");
  await shot(host, "chat-race-host");
  await shot(phone, "chat-race-phone-open");
  // The phone has both tabs in its panel.
  await phone.tap('[data-chat-tab="log"]');
  assert.equal(await phone.locator("#log").isVisible(), true);
  await shot(phone, "chat-race-phone-log");
  await phone.tap('[data-chat-tab="chat"]');
  await phone.tap(".chat-scrim", { position: { x: 195, y: 120 } });
  await phone.waitForFunction(() => !document.querySelector("#chat-layer.open"));
  await shot(phone, "chat-race-phone");
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the race with chat fits a phone");
  // Also while a token lands on a space at the board's right edge, whose ring reaches past the screen.
  assert.equal(await phone.evaluate(() => {
    const ring = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    ring.setAttribute("class", "contact land");
    ring.style.cssText = "left:98%;top:50%;width:25%";
    document.querySelector(".board-wrap").append(ring);
    const wide = document.documentElement.scrollWidth - innerWidth;
    ring.remove();
    return wide;
  }), 0, "a landing at the board's edge does not make the page wider");

  // The laptop's page reloads and comes back with the code: the earlier messages are there again.
  await laptop.goto(`${base}/?join=${code}`);
  await laptop.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await laptop.click("#join-form button[type=submit]");
  await laptop.click('#notice-layer [data-action="rejoin-saved"]', { timeout: 30000 });
  await laptop.waitForSelector(".board", { timeout: 60000 });
  await laptop.waitForFunction(() => document.querySelectorAll(".chat-lines p").length === 5, null, { timeout: 30000 });
  const plain = (rows) => rows.map((row) => row.replace(" (you)", ""));
  assert.deepEqual(plain(await texts(laptop)), plain(await texts(host)));
  await write(laptop, "back again");
  await said(host, "back again");
  await said(phone, "back again");

  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`chat: ok (${browserName}, code ${code})`);
})().catch((error) => { console.error(error); process.exit(1); });
