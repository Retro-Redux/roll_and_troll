// Plays the opening of a real match in a browser and checks the dice, the dice-faces setting and the racer card.
// With Playwright installed, run against make run. Example: node tools/test_dice.cjs http://localhost:8000 firefox
const { chromium, firefox } = require("playwright");
const { watch, why } = require("./why.cjs");
const assert = require("node:assert/strict");

// How much of a die's canvas has been drawn on. A blank canvas scores 0.
const inked = (page, selector) => page.locator(selector).first().evaluate((canvas) => {
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  let count = 0;
  for (let index = 3; index < data.length; index += 4) if (data[index] > 0) count += 1;
  return count;
});
const fingerprint = (page, selector) => page.locator(selector).first().evaluate((canvas) => canvas.toDataURL().length);

async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => { if (new URL(response.url()).pathname.includes("/assets/dice/") && !response.ok()) errors.push(response.url()); });
  await page.addInitScript(() => {
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"]]) localStorage.setItem(`rollandtroll-${key}`, value);
  });
  await page.goto(process.argv[2]);
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await page.locator('[data-action="start"]').press("Enter");
  await page.locator("button.card.pick").first().click();

  // The infield die is drawn from the approved art before anything is rolled.
  await page.waitForSelector("#die canvas.die-face");
  // Some racers ask a question while the race is being set up, before any piece is on the board
  // (Mystery Box choosing whom to copy). Answer those until the pieces are out and a question is waiting.
  // Two racers can also chain powers all the way to the finish before the person's first turn: go on to the next race.
  for (let tries = 0; tries < 20; tries += 1) {
    await page.waitForFunction(() => document.querySelector("#prompt button:not([disabled]), .podium-card button:not([hidden]), button.card.pick"), null, { timeout: 60000 });
    const onward = page.locator(".podium-card button:not([hidden]), button.card.pick").first();
    if (await onward.count()) { await onward.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(300); continue; }
    if (await page.locator(".board .piece").count()) break;
    await page.locator("#prompt button:not([disabled])").first().click().catch(() => {});
    await page.waitForTimeout(300);
  }
  await page.waitForSelector(".board .piece", { state: "attached" });
  assert.ok(await inked(page, "#die canvas") > 1000, "the blank die is drawn");

  // Looking at a racer holds the race still and leaves the question exactly as it was.
  const question = await page.locator("#prompt").innerHTML();
  await page.locator(".board .piece").first().focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector("#layer .inspect .card");
  assert.equal(await page.locator("#prompt").innerHTML(), question);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#layer").isHidden(), true);
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains("piece")), true, "focus returns to the piece");
  // A click on a space asks which racer first when several stand there, and opens the card when only one does.
  // Who has moved by the first question depends on the roll-off and on powers, so find a space somebody stands on.
  // Pieces stand over most of a space, so the click is sent to the space itself.
  const opened = "#layer [data-inspect], #layer .inspect .card";
  for (const space of await page.locator(".board .space").all()) {
    await space.dispatchEvent("click");
    if (await page.locator(opened).first().waitFor({ timeout: 400 }).then(() => true, () => false)) break;
  }
  await page.waitForSelector(opened);
  const several = await page.locator("#layer [data-inspect]").count();
  if (several) await page.locator("#layer [data-inspect]").first().click();
  await page.waitForSelector("#layer .inspect .card");
  // A click on the card keeps it open and never tilts it. A click anywhere outside closes the window, list and all.
  await page.locator("#layer .inspect .card").click();
  assert.equal(await page.locator("#layer .inspect .card").evaluate((card) => `${getComputedStyle(card).transform} ${getComputedStyle(card).rotate}`), "none none", "the card stays straight under the pointer");
  await page.mouse.click(4, 4);
  assert.equal(await page.locator("#layer").isHidden(), true);
  assert.equal(await page.locator("#prompt").innerHTML(), question);

  // Play until a die has landed, answering whatever is asked with the first choice.
  for (let turn = 0; turn < 40 && !(await page.locator("canvas.die-face[data-value]").count()); turn += 1) {
    const button = page.locator("#prompt button:not([disabled])").first();
    if (await button.count()) await button.click().catch(() => {});
    await page.waitForTimeout(250);
  }
  const shown = page.locator("canvas.die-face[data-value]").first();

  // Dice faces: switching redraws the dice on show, keeps their values, and is remembered.
  // The match keeps playing until the menu is up. Open the menu between rolls, so the die is at rest while held.
  for (let tries = 0; ; tries += 1) {
    assert.ok(tries < 20, "found a moment between rolls to pause");
    await page.waitForFunction(() => !document.querySelector("canvas.die-face[data-rolling]"));
    await page.keyboard.press("Escape");
    await page.waitForSelector('#layer [data-action="faces"]');
    await page.waitForTimeout(400);
    if (!(await page.locator("canvas.die-face[data-rolling]").count())) break;
    await page.keyboard.press("Escape");
  }
  const value = await shown.getAttribute("data-value");
  assert.match(value, /^[1-6]$/);
  const pips = await fingerprint(page, "canvas.die-face[data-value]");
  await page.locator('[data-action="faces"]').click();
  assert.match(await page.locator('[data-action="faces"]').innerText(), /numbers/);
  assert.notEqual(await fingerprint(page, "canvas.die-face[data-value]"), pips, "the die is redrawn with a numeral");
  assert.equal(await shown.getAttribute("data-value"), value, "the value on show is unchanged");
  assert.equal(await page.evaluate(() => localStorage.getItem("rollandtroll-dice")), "numbers");
  await page.locator('[data-action="faces"]').click();
  assert.equal(await page.evaluate(() => localStorage.getItem("rollandtroll-dice")), "pips");
  await page.keyboard.press("Escape");

  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = watch(await (process.argv[3] === "firefox" ? firefox : chromium).launch());
  try { await check(browser); console.log("dice, dice faces and racer card: ok"); } catch (error) { await why(browser); throw error; } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
