// Plays the opening of a real match and checks the stage in the middle of the board: the racer whose turn it is
// stands there, inside the infield, clear of the die and the prizes; its picture moves (and holds still when the
// device asks for less motion); a click on it opens its card. With "beast" as the third argument, run against
// tools/scene_server.py with BEAST=1 and check that the Beast takes the stage for its own move.
// With Playwright installed, run against make run. Example: node tools/test_stage.cjs http://localhost:8000 firefox
const { chromium, firefox } = require("playwright");
const { watch, why } = require("./why.cjs");
const assert = require("node:assert/strict");

const SCREENS = [
  { name: "computer", width: 1440, height: 900 },
  { name: "small laptop", width: 1366, height: 768 },
  { name: "tablet upright", width: 820, height: 1180 },
  { name: "phone on its side", width: 844, height: 390 },
  { name: "phone upright", width: 390, height: 844 },
];

async function open(browser, screen, reduced = false) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, reducedMotion: reduced ? "reduce" : "no-preference" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"]]) localStorage.setItem(`rollandtroll-${key}`, value);
    // The arrow at your own racer stands there while the game waits for your roll, and at no other moment.
    window.arrow = { rolls: 0, wrong: [] };
    let odd = 0;
    const look = () => {
      const roll = document.querySelector('#prompt [data-action="roll"]:not([disabled])'), pointer = document.querySelector(".board .pointer");
      const busy = !document.querySelector("#prompt button:not([disabled])");
      const wrong = roll ? !pointer || pointer.dataset.for !== document.querySelector(".board .piece.active")?.dataset.idx : busy && pointer;
      odd = wrong ? odd + 1 : 0;
      if (roll && pointer) window.arrow.rolls += 1;
      if (odd === 3) window.arrow.wrong.push(`${roll ? "Roll" : "no question"}, arrow ${pointer?.dataset.for ?? "away"}: ${document.querySelector("#prompt")?.innerText}`);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto(process.argv[2]);
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await page.locator('[data-action="start"]').press("Enter");
  await page.locator("button.card.pick").first().click();
  await page.waitForSelector("#stage", { state: "attached", timeout: 60000 });
  return { context, page, errors };
}

const answer = (page) => page.locator("#prompt button:not([disabled])").first().click({ timeout: 2000 }).catch(() => {});

/** Answer questions until one is asked on the person's own turn: by then their racer must be on stage. */
async function untilRoll(page) {
  for (let tries = 0; tries < 120; tries += 1) {
    await page.waitForFunction(() => document.querySelector("#prompt button:not([disabled]), .podium-card button:not([hidden]), button.card.pick"), null, { timeout: 90000 });
    await page.waitForTimeout(150);
    // A race can end before the person gets a question (their racer knocked out early): go on to the next race.
    const onward = page.locator(".podium-card button:not([hidden]), button.card.pick").first();
    if (await onward.count()) { await onward.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(400); continue; }
    if (await page.locator("#prompt button:not([disabled])").count() && await page.locator(".onstage-turn").first().textContent().catch(() => "") === "Your turn") return;
    await answer(page);
    await page.waitForTimeout(300);
  }
  assert.fail(`no question on the person's own turn came up: ${await page.locator("#prompt").innerText().catch(() => "")} / ${await page.locator("#stage").innerText().catch(() => "")}`);
}

async function check(browser, screen) {
  const { context, page, errors } = await open(browser, screen);
  await page.waitForSelector("#stage");
  await untilRoll(page);
  await page.waitForTimeout(700); // the racer has finished walking on
  const seen = await page.evaluate(() => {
    const box = (selector) => { const rect = document.querySelector(selector)?.getBoundingClientRect(); return rect && { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }; };
    return { name: document.querySelector(".onstage-name")?.textContent, turn: document.querySelector(".onstage-turn")?.textContent,
      active: document.querySelector(".seat.active strong")?.textContent, power: document.querySelector(".onstage-power b")?.textContent,
      infield: box(".board .infield"), art: box(".onstage-art"), info: box(".onstage-info"), die: box("#die"), prizes: box(".prizes"), start: box('.board .space[data-pos="0"]'), finish: box('.board .space[data-pos="30"]'), prizesInside: !!document.querySelector(".infield-ui .chip"), label: box(".onstage-turn"), title: box(".onstage-name"),
      size: parseFloat(getComputedStyle(document.querySelector(".onstage-power")).fontSize), nameSize: parseFloat(getComputedStyle(document.querySelector(".onstage-name")).fontSize) };
  });
  assert.equal(seen.turn, "Your turn", `${screen.name}: the stage says whose turn it is`);
  assert.ok(seen.name && seen.name === seen.active, `${screen.name}: the racer on stage (${seen.name}) is the one whose turn it is (${seen.active})`);
  assert.ok(seen.power?.length > 2, `${screen.name}: the power is named`);
  const inside = (box, what) => assert.ok(box.left >= seen.infield.left - 1 && box.right <= seen.infield.right + 1 && box.top >= seen.infield.top - 1 && box.bottom <= seen.infield.bottom + 1, `${screen.name}: ${what} stays inside the middle of the board (${JSON.stringify(box)} in ${JSON.stringify(seen.infield)}, ${seen.name})`);
  inside(seen.art, "the racer's picture");
  inside(seen.info, "the racer's name and power");
  const apart = (one, two) => one.right <= two.left + 1 || two.right <= one.left + 1 || one.bottom <= two.top + 1 || two.bottom <= one.top + 1;
  assert.ok(apart(seen.art, seen.die), `${screen.name}: the picture does not cover the die`);
  // The prizes are out of the middle: they sit in the empty space between Start and Finish, and say what they are when asked.
  assert.equal(seen.prizesInside, false, `${screen.name}: no prize tokens in the middle of the board`);
  assert.ok(seen.prizes.top >= seen.start.bottom - 2 && seen.prizes.bottom <= seen.finish.top + 2 && seen.prizes.right <= seen.infield.left + 2, `${screen.name}: the prizes sit above the finish line`);
  assert.equal(await page.locator(".prizes-note").isVisible(), false, `${screen.name}: the prizes note is put away to begin with`);
  await page.locator(".prizes").click();
  assert.match(await page.locator(".prizes-note").innerText(), /1st place wins \d+ points/, `${screen.name}: the prizes explain themselves`);
  const note = await page.locator(".prizes-note").boundingBox();
  assert.ok(note.x >= 0 && note.x + note.width <= screen.width, `${screen.name}: the prizes note is on the screen`);
  await page.locator(".topbar").click({ position: { x: 5, y: 5 } });
  assert.equal(await page.locator(".prizes-note").isVisible(), false, `${screen.name}: a click elsewhere puts the note away`);
  assert.ok(seen.size >= 10 && seen.nameSize >= 16, `${screen.name}: the lettering is big enough to read (${seen.size}px, ${seen.nameSize}px)`);
  if (screen.width >= 1366) assert.ok(seen.art.right - seen.art.left >= 170, `${screen.name}: the picture is big (${Math.round(seen.art.right - seen.art.left)}px)`);

  // The picture is the racer's own animation. It is a still picture until a roll or until the pointer is on it, then it plays.
  await page.waitForSelector(".onstage-art .stage-sheet[data-ready]", { state: "attached", timeout: 20000 });
  await page.mouse.move(2, 2);
  await page.waitForTimeout(2300);   // a roll just before this keeps it moving for two seconds
  const still = new Set();
  for (let look = 0; look < 5; look += 1) { still.add(await page.locator(".onstage-art .stage-sheet").evaluate((sheet) => `${sheet.getAttribute("x")},${sheet.getAttribute("y")}`)); await page.waitForTimeout(140); }
  assert.equal(still.size, 1, `${screen.name}: the picture on stage is still without the pointer on it`);
  await page.locator("button.onstage-art").hover();
  const frames = new Set();
  for (let look = 0; look < 8; look += 1) { frames.add(await page.locator(".onstage-art .stage-sheet").evaluate((sheet) => `${sheet.getAttribute("x")},${sheet.getAttribute("y")}`)); await page.waitForTimeout(140); }
  assert.ok(frames.size >= 3, `${screen.name}: the picture on stage moves under the pointer`);

  // A click on it opens the racer's card and holds the race; the stage holds still too.
  const question = await page.locator("#prompt").innerHTML();
  await page.locator("button.onstage-art").click();
  await page.waitForSelector("#layer .inspect .card");
  const held = await page.locator(".onstage-art .stage-sheet").evaluate((sheet) => sheet.dataset.frame);
  await page.waitForTimeout(400);
  assert.equal(await page.locator(".onstage-art .stage-sheet").evaluate((sheet) => sheet.dataset.frame), held, `${screen.name}: the stage holds still while the card is open`);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#prompt").innerHTML(), question, `${screen.name}: the question is as it was`);

  // Play on: the stage follows every turn and nothing breaks.
  const stars = new Set();
  // Mirror copying Shadow can walk both of them to the finish one space at a time, asking Mirror at each step, before
  // anyone else has a turn. Such a race is played out and the next one begun.
  const next = page.locator(".podium-card button:not([hidden]), button.card.pick, #prompt button:not([disabled])");
  // A racer with Steady Pace, its own or borrowed, is asked whether to move 5 and may not roll all race: play on until it was your roll once.
  let rolled = false;
  for (let look = 0; look < (stars.size < 2 || !rolled ? 600 : 200) && (stars.size < 3 || !rolled); look += 1) {
    rolled ||= await page.evaluate(() => window.arrow.rolls > 0);
    stars.add(await page.locator(".onstage-name").first().textContent({ timeout: 300 }).catch(() => ""));
    stars.delete("");
    if (look % 4 === 0 || look >= 200) await next.first().click({ timeout: 300 }).catch(() => {});
    await page.waitForTimeout(150);
  }
  assert.ok(stars.size >= 2, `${screen.name}: other racers take the stage on their turns (${[...stars].join(", ")})`);
  const arrow = await page.evaluate(() => window.arrow);
  assert.ok(arrow.rolls > 0, `${screen.name}: the arrow is at your racer while the game waits for your roll`);
  assert.deepEqual(arrow.wrong, [], `${screen.name}: the arrow shows only on your roll`);
  assert.deepEqual(errors, [], `${screen.name}: no script errors`);
  await context.close();
}

async function checkStill(browser) {
  const { context, page, errors } = await open(browser, SCREENS[0], true);
  await untilRoll(page);
  assert.equal(await page.locator(".onstage-art .stage-sheet").count(), 0, "less motion: the picture on stage is the still one");
  const moving = await page.evaluate(() => [...document.querySelectorAll("#stage, #stage *")].filter((part) => getComputedStyle(part).animationName !== "none").length);
  assert.equal(moving, 0, "less motion: nothing on stage is animated");
  assert.deepEqual(errors, [], "less motion: no script errors");
  await context.close();
}

async function checkBeast(browser) {
  const { context, page, errors } = await open(browser, SCREENS[0]);
  let shown = false;
  for (let tries = 0; tries < 60 && !shown; tries += 1) {
    shown = await page.waitForSelector(".onstage-star.beast", { timeout: 1500 }).then(() => true, () => false);
    if (!shown) await answer(page);
  }
  assert.ok(shown, "the Beast takes the stage for its own move");
  assert.equal(await page.locator(".onstage-star.beast .onstage-name").textContent(), "The Beast");
  // The next racer takes the stage back, unless the Beast's move was the last of the race.
  const over = () => page.locator(".podium-card").count();
  for (let tries = 0; tries < 40 && await page.locator(".onstage-star.beast").count() && !(await over()); tries += 1) { await answer(page); await page.waitForTimeout(300); }
  assert.ok(await over() || !(await page.locator(".onstage-star.beast").count()), "the next racer takes the stage back from the Beast");
  assert.deepEqual(errors, [], "the Beast: no script errors");
  await context.close();
}

(async () => {
  const browser = watch(await (process.argv[3] === "firefox" ? firefox : chromium).launch());
  try {
    if (process.argv[4] === "beast") await checkBeast(browser);
    else { for (const screen of SCREENS) await check(browser, screen); await checkStill(browser); }
  } catch (error) { await why(browser); throw error; } finally { await browser.close(); }
  console.log(`stage OK (${process.argv[3] || "chromium"}${process.argv[4] ? `, ${process.argv[4]}` : ""})`);
})().catch((error) => { console.error(error); process.exit(1); });
