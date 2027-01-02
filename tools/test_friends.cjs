// Three people play one match together, each in their own browser window: one hosts and gets a code,
// one joins from an invite link on a phone-sized screen, one types the code. One of them drops out
// part way: the game pauses for everyone, the host turns on auto-play, and the friend comes back with
// the code, first on the same device and later, after dropping again, on one the game does not know. Needs tools/signal_server.cjs running.
// Example: node tools/test_friends.cjs http://localhost:8000 chromium 9000 [folder for screenshots]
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
    localStorage.setItem("rollandtroll-test-play-for", "4000");
    localStorage.setItem("rollandtroll-test-pause", "5000");
    localStorage.setItem("rollandtroll-test-no-standby", "1");   // the guest host has its own check, tools/test_guest_host.cjs
    localStorage.setItem("rollandtroll-signal", JSON.stringify({ host: "127.0.0.1", port: Number(port), path: "/", secure: false }));
  }, signalPort);
  // Lets a test cut a window's connections the way a dead network would: window.cutConnections().
  await context.addInitScript(() => {
    const Real = window.RTCPeerConnection;
    const made = [];
    let cut = false;
    window.RTCPeerConnection = function (...args) { const pc = new Real(...args); if (cut) pc.close(); else made.push(pc); return pc; };
    window.RTCPeerConnection.prototype = Real.prototype;
    window.cutConnections = () => { cut = true; for (const pc of made) pc.close(); };
    window.mendConnections = () => { cut = false; };
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  pages.push(page);
  return page;
}
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : Promise.resolve());
/** Nothing sticks out of its card, and a screen's title does not touch the line under it. */
async function tidy(page, where) {
  const wrong = await page.evaluate(() => {
    const found = [];
    for (const card of document.querySelectorAll(".menu-panel, .notice, .sheet")) {
      const box = card.getBoundingClientRect();
      if (!box.width) continue;
      for (const part of card.querySelectorAll("*")) {
        const at = part.getBoundingClientRect();
        if (!at.width || !at.height || getComputedStyle(part).position === "fixed") continue;
        if (at.left < box.left - 1 || at.right > box.right + 1) found.push(`${part.tagName.toLowerCase()}.${part.className} is ${Math.round(Math.max(box.left - at.left, at.right - box.right))}px outside its card`);
      }
      if (box.left < -1 || box.right > innerWidth + 1) found.push("a card is wider than the screen");
    }
    const title = document.querySelector(".join .menu-title h1");
    const under = document.querySelector(".join .menu-title p");
    if (title && under && under.getBoundingClientRect().top - title.getBoundingClientRect().bottom < 6) found.push("the title touches the line under it");
    return found.slice(0, 5);
  });
  assert.deepEqual(wrong, [], `${where}: ${wrong.join("; ")}`);
}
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
  // Nobody has to think of a name: two silly words are suggested, and the dice button draws another pair.
  const suggested = await host.inputValue("#name");
  assert.match(suggested, /^[A-Z][A-Za-z-]+( [A-Z][A-Za-z-]+)+$/, `a name is suggested (${suggested})`);
  assert.ok(suggested.length <= 24);
  await host.click('[data-action="new-name"]');
  assert.notEqual(await host.inputValue("#name"), suggested, "the dice button suggests another name");
  await host.fill("#name", "Hattie");
  await shot(host, "menu");
  await host.click('[data-action="host"]');
  await host.waitForSelector(".lobby-code", { timeout: 30000 });
  // Nothing is highlighted or dragged by accident; the boxes people type in still work.
  const code0 = await host.locator(".lobby-code").boundingBox();
  const list0 = await host.locator(".lobby-players").boundingBox();
  await host.mouse.move(code0.x + 4, code0.y + code0.height / 2);
  await host.mouse.down();
  await host.mouse.move(list0.x + list0.width / 2, list0.y + list0.height - 6, { steps: 8 });
  await host.mouse.up();
  const grab = await host.evaluate(() => {
    const drag = new DragEvent("dragstart", { bubbles: true, cancelable: true });
    document.querySelector(".lobby-code").dispatchEvent(drag);
    const chosen = String(getSelection()).trim().length;
    getSelection().removeAllRanges();
    return { text: getComputedStyle(document.querySelector(".lobby-code")).userSelect, dragged: !drag.defaultPrevented, chosen };
  });
  assert.deepEqual(grab, { text: "none", dragged: false, chosen: 0 });
  const code = await host.locator(".lobby-code").getAttribute("aria-label").then((label) => label.replaceAll(" ", ""));
  assert.match(code, /^[BCDFGHJKMNPQRSTVWXZ2-9]{4}$/, "the code is four letters or digits, none that look alike");

  // A new room has only its host: no computer players until the host adds some, four at most, and the
  // game cannot start without a friend. The solo menu's own choice is left as it was.
  assert.equal(await host.locator(".lobby-players li.cpu").count(), 0, "no computer players to begin with");
  assert.deepEqual(await host.locator("[data-bots]").evaluateAll((buttons) => buttons.map((button) => button.dataset.bots)), ["0", "1", "2", "3", "4"]);
  assert.equal(await host.locator('[data-action="start"]').isDisabled(), true, "Start waits for a friend");
  assert.match(await host.textContent(".lobby-warning"), /can start once a friend has joined/);
  const wide = await host.evaluate(() => ({ panel: document.querySelector(".lobby .menu-panel").getBoundingClientRect().width, columns: new Set([...document.querySelectorAll(".lobby-col")].map((column) => Math.round(column.getBoundingClientRect().left))).size }));
  assert.ok(wide.panel > 800 && wide.columns === 2, `the host's lobby is wide with two columns on a computer (${JSON.stringify(wide)})`);
  // The invite link is also a picture to scan, drawn on this device.
  await host.waitForSelector("#qr svg path", { timeout: 15000 });
  assert.ok(await host.locator("#qr svg path").getAttribute("d").then((dots) => dots.length > 500), "the QR code is drawn");
  await host.click('[data-bots="2"]');
  assert.equal(await host.locator('[data-boards="original"]').getAttribute("aria-pressed"), "true", "boards are not shuffled unless asked");
  await host.click('[data-boards="shuffled"]');
  assert.equal(await host.locator(".lobby-players li.cpu").count(), 2);
  await shot(host, "lobby-alone");

  // A friend on a phone opens the invite link: the code is already typed in.
  const phone = await open(browser, { width: 390, height: 844 });
  await phone.goto(`${base}/?join=${code}`);
  await phone.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  assert.equal(await phone.inputValue("#code"), code);
  await phone.fill("#name", "Pho");
  await shot(phone, "join-phone");
  await tidy(phone, "join screen on a phone");
  await phone.click("#join-form button[type=submit]");
  await phone.waitForSelector(".lobby-players", { timeout: 30000 });
  // The friend takes a computer player's seat: one of the two is gone, on both screens.
  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li.cpu").length === 1, null, { timeout: 15000 });
  await phone.waitForFunction(() => document.querySelectorAll(".lobby-players li.cpu").length === 1, null, { timeout: 15000 });
  assert.equal(await host.locator('[data-action="start"]').isDisabled(), false);
  // Friends see every setting, also shuffled boards, the round limit and the time to answer.
  assert.match(await phone.textContent(".lobby"), /on Sunny Sprint and Tangle Trail, with shuffled boards\./);
  assert.match(await phone.textContent(".lobby"), /A race is called after \d+ rounds\. Time to answer: 2 min\./);
  // A racer's picture as a face: the phone picks one, the host sees it and cannot take the same.
  await phone.click('[data-action="face-pick"]');
  await phone.waitForSelector(".face-grid button");
  assert.match(await phone.textContent(".sheet"), /only your face in the lobby, not the racer you will play/);
  const faceCard = await phone.locator(".face-grid button").nth(5).getAttribute("data-card");
  await phone.locator(".face-grid button").nth(5).click();
  await host.waitForFunction((card) => Boolean(document.querySelector(`.lobby-players .lobby-face [data-racer="${card}"]`)), faceCard, { timeout: 15000 });
  await host.click('[data-action="face-pick"]');
  assert.equal(await host.locator(`.face-grid button[data-card="${faceCard}"]`).isDisabled(), true, "a face someone wears is taken");
  await host.locator(".face-grid button:not(:disabled)").first().click();
  await phone.waitForFunction(() => document.querySelectorAll(".lobby-players .lobby-face").length === 2, null, { timeout: 15000 });
  await shot(host, "lobby-faces");
  // Anyone can change their own name in the list: a click turns it into a box with the dice beside it.
  assert.equal(await host.locator('.lobby-players [data-action="rename"]').count(), 1, "only your own name can be changed");
  await phone.click('[data-action="rename"]');
  await phone.click('[data-action="rename-dice"]');
  assert.match(await phone.inputValue("#rename"), /^[A-Z][A-Za-z-]+( [A-Z][A-Za-z-]+)+$/);
  await phone.fill("#rename", "hattie");
  await phone.press("#rename", "Enter");
  await phone.waitForSelector(".rename-error");
  assert.match(await phone.textContent(".rename-error"), /already called hattie/i);
  assert.equal(await phone.locator("#rename").count(), 1, "the box stays open after a name that is taken");
  await phone.fill("#rename", "Phoebe");
  await host.click('[data-bots="2"]');   // the lobby redraws on the phone: what is typed stays
  await phone.waitForFunction(() => document.querySelectorAll(".lobby-players li.cpu").length === 2);
  assert.equal(await phone.inputValue("#rename"), "Phoebe");
  await host.click('[data-bots="1"]');
  await phone.press("#rename", "Enter");
  await host.waitForFunction(() => [...document.querySelectorAll(".lobby-players strong")].some((name) => name.textContent === "Phoebe"), null, { timeout: 15000 });
  assert.equal(await phone.evaluate(() => localStorage.getItem("rollandtroll-name")), "Phoebe");
  await shot(phone, "lobby-rename");
  await phone.click('[data-action="rename"]');
  await phone.fill("#rename", "Pho");
  await phone.click(".lobby-head");   // a click outside the box takes the name
  await host.waitForFunction(() => [...document.querySelectorAll(".lobby-players strong")].some((name) => name.textContent === "Pho"), null, { timeout: 15000 });
  await host.click('[data-action="rename"]');
  await host.fill("#rename", "Someone else");
  await host.press("#rename", "Escape");
  assert.equal(await host.locator('.lobby-players [data-action="rename"]').textContent(), "Hattie", "Escape keeps the old name");

  // A wrong code says so and stays on the join screen.
  const laptop = await open(browser, { width: 1100, height: 800 });
  await laptop.goto(base);
  await laptop.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await laptop.click('[data-action="join"]');
  await tidy(laptop, "join screen on a laptop");
  await laptop.setViewportSize({ width: 1818, height: 1266 });
  await tidy(laptop, "join screen in a large window");
  await laptop.setViewportSize({ width: 1100, height: 800 });
  await laptop.fill("#name", "Hattie");   // same name as the host: not allowed
  await laptop.fill("#code", code === "ZZZZ" ? "BBBB" : "zzzz");
  await laptop.click("#join-form button[type=submit]");
  await laptop.waitForSelector(".error", { timeout: 30000 });
  assert.match(await laptop.textContent(".error"), /No game is running with that code.*try another one/);
  await laptop.fill("#code", code.toLowerCase());
  await laptop.click("#join-form button[type=submit]");
  await laptop.waitForFunction(() => /already called Hattie/.test(document.querySelector(".error")?.textContent ?? ""), null, { timeout: 30000 });
  await laptop.fill("#name", "Zed");
  await laptop.click("#join-form button[type=submit]");
  await laptop.waitForSelector(".lobby-players", { timeout: 30000 });

  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 3);
  const names = await host.locator(".lobby-players li:not(.cpu):not(.open) strong").allTextContents();
  assert.deepEqual(names, ["Hattie", "Pho", "Zed"]);
  // The host's choices reach the friends' lobbies. Only the host has the buttons.
  assert.equal(await host.locator(".lobby-players li.cpu").count(), 0, "the second friend took the other computer player's seat");
  assert.deepEqual(await host.locator("[data-bots]:disabled").evaluateAll((buttons) => buttons.map((button) => button.dataset.bots)), ["4"], "with three people, four computer players no longer fit");
  await host.click('[data-bots="1"]');
  await phone.waitForFunction(() => document.querySelectorAll(".lobby-players li.cpu").length === 1);
  assert.equal(await phone.locator('[data-action="start"]').count(), 0);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the lobby fits a phone");
  await tidy(host, "host lobby"); await tidy(phone, "lobby on a phone"); await tidy(laptop, "lobby on a laptop");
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
  assert.match(await phone.textContent(".pick-wait"), /Waiting for Hattie and Zed/);
  await phone.waitForSelector(".hand .card.chosen", { state: "visible" });
  assert.equal(await phone.locator("button.card.pick").count(), 0, "a pick cannot be changed");
  await phone.waitForTimeout(shots ? 1500 : 0);
  await shot(phone, "picked-phone");

  // The laptop dawdles over its pick. After a while the host may pick for it, and everyone is told.
  await host.locator("button.card.pick").first().click();
  await host.click('[data-action="play-for"]', { timeout: 30000 });
  await laptop.waitForSelector(".board", { timeout: 30000 });
  await phone.waitForFunction(() => /Hattie played for Zed/.test(document.getElementById("toast")?.textContent ?? ""), null, { timeout: 15000 });
  await shot(phone, "played-for-phone");

  const noticed = (page, words) => page.waitForFunction((text) => new RegExp(text, "s").test(document.getElementById("notice-layer")?.textContent ?? ""), words, { timeout: 30000 });
  const told = (page, words) => page.waitForFunction((text) => new RegExp(text).test(document.getElementById("toast")?.textContent ?? ""), words, { timeout: 30000 });
  /** The game is paused for the missing friend; after the wait the host, and only the host, may turn on auto-play. */
  const pauseThenAutoPlay = async (name) => {
    await noticed(host, `Game paused.*Zed lost the connection.*You can turn on auto-play in`);
    await noticed(phone, `Game paused.*Zed lost the connection.*Hattie can turn on auto-play in`);
    assert.equal(await host.evaluate(() => document.getElementById("app").inert), true, "the paused game takes no input");
    await tidy(host, "pause notice on a computer"); await tidy(phone, "pause notice on a phone");
    await shot(host, `${name}-host`);
    await shot(phone, `${name}-phone`);
    await noticed(phone, "Waiting for Zed, or for Hattie to turn on auto-play");
    assert.equal(await phone.locator('[data-action="auto-play"]').count(), 0);
    await shot(phone, `${name}-phone-after-wait`);
    await host.waitForSelector('[data-action="auto-play"]', { timeout: 30000 });
    await tidy(host, "auto-play notice on a computer"); await tidy(phone, "waiting notice on a phone");
    await host.click('[data-action="auto-play"]', { timeout: 30000 });
    await shot(host, `${name}-host-after-wait`).catch(() => {});
    await told(phone, "The game plays for Zed until they are back");
    for (const page of [host, phone]) await page.waitForSelector("#notice-layer", { state: "detached", timeout: 15000 });
    // Everyone can see which player the game is playing for: a label in the list and a marked token.
    for (const page of [host, phone]) {
      await page.waitForFunction(() => document.querySelectorAll("#lineup .seat.auto .auto-tag").length === 1 && document.querySelectorAll(".piece.auto").length === 1, null, { timeout: 15000 });
      // The mark does not make that player's row taller, and the log says what happened, in its quiet italics.
      const heights = await page.evaluate(() => [...document.querySelectorAll("#lineup .seat:not([open]) summary")].map((row) => Math.round(row.getBoundingClientRect().height)));
      assert.equal(new Set(heights).size, 1, `every player's row has the same height (${heights})`);
      assert.match(await page.locator("#log p.note").allTextContents().then((lines) => lines.join(" ")), /Game paused: .* lost the connection\..*|Auto-play takes over for/s);
      assert.match(await page.textContent("#lineup .seat.auto"), /Zed/);
    }
    await shot(host, `${name}-auto-play-host`);
    await shot(phone, `${name}-auto-play-phone`);
  };
  let stage = 0, since = 0, looked = false, hostCut = false;
  let dropped = false, waits = 0, sawWaiting = false, sawNames = false, sawCall = false;
  // The dice are not fixed here. A long match takes up to 1.7 times a usual one, which is about 6.5 minutes on the check machines.
  const deadline = Date.now() + 14 * 60 * 1000;
  for (;;) {
    assert.ok(Date.now() < deadline, "the match finished in time");
    const screens = [];
    for (const page of people) screens.push(await step(page));
    sawNames ||= await phone.evaluate(() => /(Hattie|Pho|Zed)'s turn \(/.test(document.getElementById("log")?.textContent ?? "")).catch(() => false);
    sawCall ||= await phone.title().then((title) => title.startsWith("Your call")).catch(() => false);
    // Whatever the phone is told while it waits stays inside its box, however long the line.
    const spill = await phone.evaluate(() => { const line = document.querySelector("#prompt .waiting"); return line ? line.getBoundingClientRect().right - document.getElementById("prompt").getBoundingClientRect().right : -1; }).catch(() => -1);
    assert.ok(spill <= 0, `the waiting line fits on the phone (${spill}px over)`);
    if (!sawWaiting && await has(phone, "#prompt .waiting")) { sawWaiting = true; await shot(phone, "waiting-phone"); await shot(host, "race-host"); }
    // The phone's owner switches to another app. After a few seconds the game waits; back on the page it goes on by itself.
    if (sawWaiting) waits++;
    if (!looked && sawWaiting && waits > 4) {
      looked = true;
      const look = (state) => phone.evaluate((value) => { Object.defineProperty(document, "visibilityState", { value, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, state);
      await look("hidden");
      await host.waitForTimeout(2500);
      assert.equal(await host.locator("#notice-layer").count(), 0, "a short look away pauses nobody");
      await noticed(host, "Game paused.*Pho stepped away from the game.*pause ends as soon as Pho is back in the game");
      await shot(host, "stepped-away-host");
      await look("visible");
      await host.waitForSelector("#notice-layer", { state: "detached", timeout: 15000 });
    }
    // The host's own connection fails for a moment. The host is told it is theirs, not that every friend dropped.
    if (!hostCut && looked && !dropped) {
      hostCut = true;
      await host.evaluate(() => window.cutConnections());
      await noticed(host, "You lost the connection.*Your friends are waiting for you");
      assert.equal(await host.locator('#notice-layer [data-action="auto-play"]').count(), 0);
      await tidy(host, "host offline notice");
      await shot(host, "host-offline");
      await host.evaluate(() => window.mendConnections());
      for (const page of people) await page.waitForSelector("#notice-layer", { state: "detached", timeout: 60000 });
    }
    // Part way through the first race the laptop's window closes. Nobody should get stuck.
    if (!dropped && sawWaiting && waits > 12) {
      dropped = true; stage = 1; since = waits;
      const context = laptop.context();
      await laptop.close();
      await pauseThenAutoPlay("paused");
      people[2] = { isClosed: () => true, context: () => context };
    }
    // A while later they open the game again on the same device. It remembers the seat: the menu offers
    // the way back, and so does typing the code.
    if (stage === 1 && waits > since + 20) {
      stage = 2; since = waits;
      const back = await people[2].context().newPage();
      back.on("pageerror", (error) => errors.push(error.message));
      await back.goto(base);
      await back.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
      assert.match(await back.textContent(".rejoin-row"), new RegExp(`You were in game ${code}.*You played as Zed\\. Rejoin if it's still going`));
      await shot(back, "menu-rejoin");
      await back.goto(`${base}/?join=${code}`);
      await back.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
      await back.click("#join-form button[type=submit]");
      await noticed(back, "Welcome back, Zed.*You were in game .*Rejoin if it's still going");
      await tidy(back, "welcome back notice");
      await shot(back, "welcome-back");
      await back.click('#notice-layer [data-action="rejoin-saved"]');
      await back.waitForSelector(".board, .hand, main.final", { timeout: 30000 });
      // They watch what they missed; the game keeps playing for them until their screen has caught up.
      await host.waitForFunction(() => /Zed is playing again/.test(document.getElementById("toast")?.textContent ?? ""), null, { timeout: 120000 });
      people[2] = back;
      assert.equal(await host.locator(".seat.auto, .piece.auto, .auto-tag").count(), 0, "the mark goes when they play again");
      // Nobody is missing now, so a newcomer with the code is turned away: a game in progress can't be joined.
      const late = await open(browser, { width: 800, height: 700 });
      await late.goto(`${base}/?join=${code}`);
      await late.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
      await late.fill("#name", "Late");
      await late.click("#join-form button[type=submit]");
      await late.waitForFunction(() => /already started.*Try another code/.test(document.querySelector(".error")?.textContent ?? ""), null, { timeout: 30000 });
      await late.context().close();
    }
    // Later their connection goes while the page stays open: their own screen says so and offers Rejoin.
    if (stage === 2 && waits > since + 25) {
      stage = 3; since = waits;
      const back = people[2];
      await back.evaluate(() => window.cutConnections());
      await noticed(back, "You lost the connection.*Rejoin.*Leave game");
      await tidy(back, "lost connection notice");
      await shot(back, "you-dropped");
      await back.context().close();   // and then the device is gone for good
      await pauseThenAutoPlay("paused-again");
    }
    // They come back on a device the game has never seen. The code shows who is missing; the host lets them in.
    if (stage === 3 && waits > since + 15) {
      stage = 4;
      const other = await open(browser, { width: 820, height: 1180 });
      await other.goto(`${base}/?join=${code}`);
      await other.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
      await other.fill("#name", "Someone");
      await other.click("#join-form button[type=submit]");
      await other.waitForSelector('[data-action="who"]', { timeout: 30000 });
      assert.deepEqual(await other.locator('[data-action="who"]').allTextContents(), ["Zed"], "only the missing player's seat is offered");
      await tidy(other, "Who are you on a tablet");
      await shot(other, "who-are-you");
      await other.click('[data-action="who"]');
      await noticed(host, "Let Zed back in");
      await tidy(host, "let back in notice");
      await shot(host, "let-back-in");
      assert.equal(await other.locator(".board").count(), 0, "no seat before the host says yes");
      await host.click('[data-action="claim-yes"]');
      await other.waitForSelector(".board, .hand, main.final", { timeout: 30000 });
      await phone.waitForFunction(() => /Zed is playing again/.test(document.getElementById("toast")?.textContent ?? ""), null, { timeout: 120000 });
      people[2] = other;
      since = waits;
    }
    // In the end the host takes Zed out of the game from the menu, and chooses to play on.
    if (stage === 4 && waits > since + 15 && !(await has(host, "main.final"))) {
      stage = 5;
      const other = people[2];
      await host.click('[data-action="pause"]');
      assert.match(await host.locator(".sheet-code").textContent(), new RegExp(`Game code\\s*${code}`));
      await shot(host, "menu-code");
      await host.click('[data-action="players"]');
      await tidy(host, "players menu");
      await shot(host, "players-menu");
      await host.click('.player-list li:has-text("Zed") [data-action="remove-ask"]');
      await host.click('[data-action="remove-yes"]');
      await noticed(host, "Game paused.*Hattie removed Zed from the game.*Continue.*End game");
      await noticed(phone, "Hattie removed Zed from the game.*Waiting for Hattie to continue or end the game");
      await tidy(host, "removed notice on a computer"); await tidy(phone, "removed notice on a phone");
      await shot(host, "removed-host");
      // The removed player is told in a notice, over the main menu.
      await noticed(other, "You were removed.*The host removed you from this game. This code won't let you back in.*Main menu");
      await tidy(other, "removed notice for the removed player");
      await shot(other, "removed-you");
      await other.click('[data-action="closed-ok"]');
      await other.waitForSelector("#notice-layer", { state: "detached", timeout: 15000 });
      await other.waitForSelector(".main-menu");
      assert.equal(await other.locator(".rejoin-row").count(), 0);
      await host.click('[data-action="auto-play"]');
      for (const page of [host, phone]) await page.waitForSelector("#notice-layer", { state: "detached", timeout: 15000 });
      // The code does not let that device back in.
      await other.click('[data-action="join"]');
      await other.fill("#code", code);
      await other.click("#join-form button[type=submit]");
      await other.waitForFunction(() => /removed you/.test(document.querySelector(".error")?.textContent ?? ""), null, { timeout: 30000 });
      await other.context().close();
      people[2] = { isClosed: () => true };
    }
    if (screens.every((screen) => screen === "final" || screen === "gone")) break;
    await host.waitForTimeout(150);
  }
  assert.ok(dropped && sawWaiting);
  assert.equal(stage, 5, "the friend dropped out twice, came back twice and was removed in the end");
  // Captions say whose racer it is, and being asked says so in the browser tab.
  assert.ok(sawNames, "the race log names players");
  assert.ok(sawCall, "the tab title says Your call");
  const totals = async (page) => page.locator(".breakdown tbody tr").evaluateAll((rows) => rows.map((row) => `${row.querySelector("th").textContent.replace(" (you)", "").replace(" Winner", "")}=${row.querySelector(".total").textContent}`).sort().join());
  await host.waitForTimeout(6000);   // let the standings finish counting up
  assert.equal(await totals(host), await totals(phone), "both see the same final scores");
  assert.equal(await host.locator(".breakdown tbody tr").count(), 4);
  // Once the winner is declared the rematch block slides open, with the buttons right under the votes:
  // on a phone at the top of the scores, pushing them down; on a computer at the bottom.
  for (const page of [host, phone]) await page.waitForSelector("main.final.declared", { timeout: 20000 });
  await host.waitForTimeout(700);
  const placed = (page) => page.evaluate(() => {
    const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
    return { slot: top(".rematch-slot"), votes: top(".vote-buttons"), button: top('.rematch-slot [data-action="menu"]'), scores: top(".breakdown") };
  });
  const onPhone = await placed(phone), onHost = await placed(host);
  assert.ok(onPhone.votes < onPhone.button && onPhone.button < onPhone.scores, `phone: votes, then the button, then the scores (${JSON.stringify(onPhone)})`);
  assert.ok(onHost.scores < onHost.votes && onHost.votes < onHost.button, `computer: scores, then votes, then the buttons (${JSON.stringify(onHost)})`);
  assert.equal(await host.locator('.rematch-slot [data-action="again"]').count(), 1, "the host's Rematch button is with the votes");
  const slide = await phone.evaluate(async () => {
    const screen = document.querySelector("main.final"), slot = document.querySelector(".rematch-slot"), scores = document.querySelector(".breakdown");
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const look = () => ({ slot: Math.round(slot.getBoundingClientRect().height), scores: Math.round(scores.getBoundingClientRect().top) });
    screen.classList.remove("declared"); await wait(700); const shut = look();
    screen.classList.add("declared"); await wait(200); const half = look();
    await wait(600); const open = look();
    return { shut, half, open };
  });
  assert.ok(slide.shut.slot < 4 && slide.half.slot > slide.shut.slot + 10 && slide.half.slot < slide.open.slot - 10, `phone: the rematch block slides open, it does not pop (${JSON.stringify(slide)})`);
  assert.ok(slide.shut.scores < slide.half.scores && slide.half.scores < slide.open.scores, `phone: the scores are pushed down as it opens (${JSON.stringify(slide)})`);
  await shot(host, "final-host");
  await shot(phone, "final-phone");

  // Everyone can say whether they want a rematch and sees the others' answers. Only the host has the button.
  await phone.click('[data-action="vote"][data-vote="yes"]');
  await host.waitForFunction(() => [...document.querySelectorAll(".votes li.yes")].some((item) => item.textContent.includes("Pho")), null, { timeout: 15000 });
  await host.click('[data-action="vote"][data-vote="no"]');
  // Only the host sees who said what. Friends see how the answers stand.
  await phone.waitForFunction(() => /1 yes.*1 no/s.test(document.querySelector(".vote-chart")?.textContent ?? ""), null, { timeout: 15000 });
  assert.equal(await phone.locator('[data-action="again"]').count(), 0);
  assert.equal(await phone.locator(".votes li").count(), 0, "a friend does not see who voted what");
  assert.equal(await host.locator(".votes li").count(), 2, "the removed player has no vote");
  // A second answer straight after the first is quietly ignored; a little later it counts.
  await phone.click('[data-action="vote"][data-vote="no"]');
  await phone.waitForTimeout(700);
  assert.match(await host.locator(".votes li", { hasText: "Pho" }).textContent(), /Yes/);
  await phone.waitForTimeout(1200);
  await phone.click('[data-action="vote"][data-vote="no"]');
  await host.waitForFunction(() => [...document.querySelectorAll(".votes li.no")].some((item) => item.textContent.includes("Pho")), null, { timeout: 15000 });
  await phone.waitForTimeout(1600);
  await phone.click('[data-action="vote"][data-vote="yes"]');
  await host.waitForFunction(() => [...document.querySelectorAll(".votes li.yes")].some((item) => item.textContent.includes("Pho")), null, { timeout: 15000 });
  await tidy(phone, "final scores with votes on a phone"); await tidy(host, "final scores with votes on a computer");
  await shot(phone, "rematch-votes");
  await shot(host, "rematch-host");
  // The host takes everyone back to the lobby for another game.
  await host.click('[data-action="again"]');
  await phone.waitForSelector(".lobby-players", { timeout: 20000 });
  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 2);
  // In the next game the friend leaves on purpose, from the menu. Everyone is told on a pause screen
  // and the host chooses how it goes on: here, the game ends and the room is back in the lobby.
  await host.click('[data-action="start"]');
  for (const page of [host, phone]) await page.waitForSelector("button.card.pick", { timeout: 60000 });
  await phone.click('[data-action="pause"]');
  await phone.click('[data-action="leave-ask"]');
  await tidy(phone, "leave question on a phone");
  await shot(phone, "leave-ask");
  await phone.click('.sheet [data-action="quit"]');
  await phone.waitForSelector(".main-menu", { timeout: 20000 });
  assert.equal(await phone.locator(".rejoin-row").count(), 0, "someone who left is not offered the way back on the menu");
  await noticed(host, "Game paused.*Pho left the game.*Continue.*End game");
  await shot(host, "left-host");
  // Ending the game for everyone asks first, and then shows the scores so far.
  await host.click('[data-action="end-game"]');
  await noticed(host, "End the game for everyone\\?.*The scores so far will be shown.*Keep playing.*End game");
  await tidy(host, "end game question");
  await shot(host, "end-ask");
  await host.click('[data-action="end-no"]');
  await noticed(host, "Game paused.*Pho left the game");
  await host.click('[data-action="end-game"]');
  await host.click('[data-action="end-yes"]');
  await host.waitForSelector(".lobby-players", { timeout: 20000 });
  await noticed(host, "The game was ended.*You ended the game for everyone.*Scores so far.*Hattie");
  await shot(host, "ended-scores");
  await host.click('[data-action="ended-ok"]');
  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 1);
  assert.equal(await host.locator("#notice-layer").count(), 0);
  // The room is still open under the same code: the friend can come in again for another game.
  await phone.click('[data-action="join"]');
  await phone.fill("#code", code);
  await phone.click("#join-form button[type=submit]");
  await phone.waitForSelector(".lobby-players", { timeout: 30000 });
  // The host picks how long a player may sit on their turn. Someone who sits past it is asked "Still there?";
  // a tap keeps them in, and without one the game plays for them, without a pause, until they are back.
  await host.waitForFunction(() => document.querySelectorAll(".lobby-players li:not(.cpu):not(.open)").length === 2);
  assert.match(await host.textContent(".idle-row"), /Time to answer.*2 min/s);
  await host.click('[data-action="idle-limit"]');
  assert.match(await host.textContent(".idle-row"), /5 min/);
  await tidy(host, "lobby with the time to answer");
  await shot(host, "lobby-time-to-answer");
  await phone.evaluate(() => localStorage.setItem("rollandtroll-test-idle", "4000"));
  await host.click('[data-action="start"]');
  await phone.waitForSelector("button.card.pick", { timeout: 60000 });
  await noticed(phone, "Still there\\?.*It is your turn.*The game starts playing for you in \\d+ s.*I'm here");
  await tidy(phone, "still there notice");
  await shot(phone, "still-there");
  await phone.mouse.click(12, 12);   // any tap shows they are there
  await phone.waitForSelector("#notice-layer", { state: "detached", timeout: 15000 });
  await noticed(phone, "Still there\\?");
  await noticed(phone, "The game is playing for you.*I'm back");
  await shot(phone, "playing-for-you");
  await told(host, "The game plays for Pho until they are back");
  assert.equal(await host.locator("#notice-layer").count(), 0, "nobody else is paused");
  await phone.evaluate(() => localStorage.removeItem("rollandtroll-test-idle"));
  await phone.click('[data-action="idle-back"]');
  await phone.waitForSelector("#notice-layer", { state: "detached", timeout: 15000 });
  await told(host, "Pho is playing again");
  // The host's menu has End game, with the same question first.
  await host.click('[data-action="pause"]');
  await host.click('[data-action="end-ask"]');
  await host.waitForFunction(() => /End the game for everyone\?.*scores so far/s.test(document.querySelector(".sheet")?.textContent ?? ""));
  await tidy(host, "end game question in the menu");
  await host.click('[data-action="end-yes"]');
  await host.waitForSelector(".lobby-players", { timeout: 20000 });
  await noticed(phone, "The game was ended.*Hattie ended the game for everyone");
  await shot(phone, "ended-phone");
  for (const page of [host, phone]) { await page.click('[data-action="ended-ok"]'); await page.waitForSelector("#notice-layer", { state: "detached", timeout: 15000 }); }
  // When the host closes the room, the friend is told and lands on the main menu.
  await host.click('[data-action="menu"]');
  await host.waitForSelector('.sheet [data-action="quit"]');
  assert.match(await host.textContent(".sheet"), /Close the room\?.*Pho will be sent back to the menu/s);
  await shot(host, "close-ask");
  await host.click('.sheet [data-action="quit"]');
  await noticed(phone, "The game is over.*The host ended the game.*Main menu");
  await shot(phone, "host-ended");
  await phone.click('[data-action="closed-ok"]');
  await phone.waitForSelector("#notice-layer", { state: "detached", timeout: 15000 });
  await phone.waitForSelector(".main-menu");
  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`friends: ok (${browserName}, code ${code})`);
})().catch(async (error) => {
  // What every open window showed when it went wrong.
  console.error(error);
  for (const [n, page] of pages.entries()) {
    if (page.isClosed()) continue;
    console.error(`window ${n}:`, await page.evaluate(() => (document.getElementById("notice-layer")?.innerText ?? "") + " | " + document.getElementById("app").innerText.replace(/\s+/g, " ").slice(0, 300)).catch(() => "?"));
    if (shots) await page.screenshot({ path: `${shots}/failed-window-${n}.png` }).catch(() => {});
  }
  console.error("page errors:", errors);
  process.exit(1);
});
