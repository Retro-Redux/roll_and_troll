// Opens a real match on a phone (upright and on its side), a tablet and a computer, and checks that the race fits:
// nothing wider than the screen, the track in the right shape, spaces big enough to tap, and the answer button on the first screen.
// With Playwright installed, run against make run. Example: node tools/test_small_screens.cjs http://localhost:8000 firefox
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

const SCREENS = [
  { name: "phone upright", width: 390, height: 844, touch: true, tall: true },
  { name: "small phone upright", width: 360, height: 640, touch: true, tall: true },
  { name: "phone on its side", width: 844, height: 390, touch: true, tall: false },
  { name: "tablet upright", width: 820, height: 1180, touch: true, tall: false },
  { name: "computer", width: 1440, height: 900, touch: false, tall: false },
];

async function check(browser, screen) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, hasTouch: screen.touch });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"]]) localStorage.setItem(`rollandtroll-${key}`, value);
  });
  const fits = async (where) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 1, `${screen.name}, ${where}: the page is ${wide}px wider than the screen`);
  };
  await page.goto(process.argv[2]);
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await fits("menu");
  await page.locator('[data-action="start"]').press("Enter");
  await page.waitForSelector("button.card.pick");
  await fits("picking a racer");
  if (screen.width <= 600) {
    const columns = await page.locator(".card-grid.hand").evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length);
    assert.equal(columns, 2, `${screen.name}: two cards across`);
  }
  await page.locator("button.card.pick").first().click();
  await page.waitForSelector("#prompt", { state: "attached", timeout: 60000 });
  for (let tries = 0; tries < 40; tries += 1) {
    await page.waitForFunction(() => document.querySelector("#prompt button:not([disabled]), .podium-card button:not([hidden]), button.card.pick"), null, { timeout: 90000 });
    // A race can end before the person is asked anything (their racer knocked out early): go on to the next race.
    const onward = page.locator(".podium-card button:not([hidden]), button.card.pick").first();
    if (await onward.count()) { await onward.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(400); continue; }
    if (await page.locator(".board .piece").count()) break;
    await page.locator("#prompt button:not([disabled])").first().click().catch(() => {});
    await page.waitForTimeout(300);
  }
  await fits("race");
  const race = await page.evaluate(() => {
    const board = document.querySelector(".board").getBoundingClientRect();
    const space = document.querySelector('.board .space[data-pos="1"]').getBoundingClientRect();
    const answer = document.querySelector("#prompt button:not([disabled])").getBoundingClientRect();
    const top = document.querySelector(".topbar").getBoundingClientRect();
    return { tall: board.height > board.width, space: space.width, answerBottom: answer.bottom + scrollY, boardBottom: board.bottom + scrollY,
      topbar: top.height, plain: document.querySelectorAll("#prompt button").length === 1 && !document.querySelector("#prompt .tray"), spaces: document.querySelectorAll(".board .space").length };
  });
  assert.equal(race.tall, screen.tall, `${screen.name}: the track is ${screen.tall ? "tall" : "wide"}`);
  assert.equal(race.spaces, 31, `${screen.name}: every space is drawn`);
  if (screen.touch && screen.tall) assert.ok(race.space >= 36, `${screen.name}: a space is ${race.space}px, big enough to tap`);
  assert.ok(race.boardBottom <= screen.height, `${screen.name}: the whole track is on the first screen`);
  // A plain Roll is always in reach. A long question with dice to pick from may run past a very short screen and scroll.
  if (race.plain) assert.ok(race.answerBottom <= screen.height, `${screen.name}: the answer button is on the first screen`);
  assert.ok(race.topbar <= 64, `${screen.name}: the top bar stays one line (${race.topbar}px)`);
  // The pause menu fits the screen or scrolls inside itself.
  await page.locator('[data-action="pause"]').click();
  const sheet = await page.locator("#layer .sheet").evaluate((el) => { const box = el.getBoundingClientRect(); return { top: box.top, bottom: box.bottom }; });
  assert.ok(sheet.top >= 0 && sheet.bottom <= screen.height, `${screen.name}: the pause menu is inside the screen`);
  await page.keyboard.press("Escape");
  if (screen.tall) {
    // Turning the phone redraws the track in its wide shape with the pieces still on it.
    const pieces = await page.locator(".board .piece").count();
    await page.setViewportSize({ width: screen.height, height: screen.width });
    await page.waitForFunction(() => { const box = document.querySelector(".board").getBoundingClientRect(); return box.width > box.height; });
    assert.equal(await page.locator(".board .piece").count(), pieces, `${screen.name}: the pieces survive a turn of the phone`);
    await fits("race after turning");
  }
  assert.deepEqual(errors, [], `${screen.name}: no script errors`);
  await context.close();
}

(async () => {
  const browser = await (process.argv[3] === "firefox" ? firefox : chromium).launch();
  try { for (const screen of SCREENS) await check(browser, screen); } finally { await browser.close(); }
  console.log(`small screens OK (${process.argv[3] || "chromium"})`);
})().catch((error) => { console.error(error); process.exit(1); });
