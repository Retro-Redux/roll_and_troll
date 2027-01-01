// The larger text setting: off at first, switched on the main menu or in the pause menu, kept for next time, and on
// before the first screen is drawn. With it on, words grow, nothing is wider than the screen, and what a card says is
// repeated under it, where a tap picks the card.
// With Playwright installed, run against make run. Example: node tools/test_larger_text.cjs http://localhost:8000 firefox
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

const SCREENS = [[320, 568, true], [360, 640, true], [390, 844, true], [844, 390, true], [820, 1180, true], [1018, 811, false], [1440, 900, false]];

async function check(browser, [width, height, touch]) {
  const at = `${width}x${height}`;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "off"], ["speed", "fast"], ["name", "Cantankerous Dung Beetle"]]) localStorage.setItem(`rollandtroll-${key}`, value);
  });
  const enter = () => page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  const on = () => page.evaluate(() => document.documentElement.classList.contains("larger-text"));
  const noteSize = () => page.locator(".main-menu .field-note").first().evaluate((note) => parseFloat(getComputedStyle(note).fontSize));
  // The menu's rows of one window are even: no button is left alone on a line.
  const rows = () => page.locator(".main-menu .menu-panel > .menu-row .chip-button").evaluateAll((all) => {
    const lines = {};
    for (const one of all) { const top = Math.round(one.getBoundingClientRect().top); lines[top] = (lines[top] ?? 0) + 1; }
    return Object.values(lines);
  });
  const even = (lines) => lines.every((count) => count === lines[0]);
  const fits = async (where) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 1, `${at}, ${where}: the page is ${wide}px wider than the screen`);
  };
  await page.goto(process.argv[2]);
  await enter();
  assert.equal(await on(), false, "off until it is chosen");
  assert.ok(even(await rows()), `${at}: even rows of buttons: ${await rows()}`);
  const before = await noteSize();
  await page.locator('.main-menu [data-action="text"]').click();
  assert.equal(await page.locator('.main-menu [data-action="text"]').getAttribute("aria-pressed"), "true");
  assert.ok(await noteSize() > before * 1.15, `${at}: the words grew`);
  assert.ok(even(await rows()), `${at}: even rows of buttons with larger text: ${await rows()}`);
  await fits("menu");
  // Next visit: it is on before the first screen is drawn.
  await page.reload({ waitUntil: "commit" });
  await page.waitForSelector("#app", { state: "attached" });
  assert.equal(await on(), true, "kept for next time, and there from the start");
  await enter();
  await page.locator('[data-action="start"]').press("Enter");
  await page.waitForSelector("button.card.pick");
  await fits("picking a racer");
  const words = await page.evaluate(() => [...document.querySelectorAll(".card-cell")].map((cell) => {
    const text = cell.querySelector(".card-words"), box = text.getBoundingClientRect();
    return { same: text.textContent.replace(/\s+/g, "") === (cell.querySelector(".card-power").textContent + cell.querySelector(".card-text").textContent).replace(/\s+/g, ""),
      size: parseFloat(getComputedStyle(text).fontSize), whole: text.scrollWidth <= text.clientWidth + 1, under: box.top >= cell.querySelector(".card").offsetHeight + cell.getBoundingClientRect().top };
  }));
  assert.equal(words.length, 4, "every card in the hand has its words under it");
  for (const one of words) assert.ok(one.same && one.whole && one.under && one.size >= 16, `${at}: ${JSON.stringify(one)}`);
  // The pause menu has the switch too. Off takes the words away and on brings them back.
  await page.locator('.topbar [data-action="pause"]').click();
  const box = await page.locator("#layer .sheet").evaluate((sheet) => { const edge = sheet.getBoundingClientRect(); return [edge.top, edge.bottom]; });
  assert.ok(box[0] >= 0 && box[1] <= height, `${at}: the pause menu is inside the screen`);
  await page.locator('#layer [data-action="text"]').click();
  assert.equal(await page.locator(".card-cell, .card-words").count(), 0, "off: the cards are as they were");
  assert.equal(await page.locator(".hand > button.card.pick").count(), 4);
  await page.locator('#layer [data-action="text"]').click();
  assert.equal(await page.locator(".card-cell").count(), 4);
  await page.keyboard.press("Escape");
  // A tap on the words is a tap on the card.
  await page.locator(".card-words").first().click();
  await page.waitForSelector("#prompt", { state: "attached", timeout: 60000 });
  await page.waitForTimeout(300);
  await fits("race");
  assert.deepEqual(errors, [], `${at}: no script errors`);
  await context.close();
}

(async () => {
  const browser = await (process.argv[3] === "firefox" ? firefox : chromium).launch();
  try { for (const screen of SCREENS) await check(browser, screen); } finally { await browser.close(); }
  console.log(`larger text OK (${process.argv[3] || "chromium"})`);
})().catch((error) => { console.error(error); process.exit(1); });
