// With Playwright installed, run against make run or a served make site build.
// Example: node tools/test_portraits.cjs http://localhost:8000 firefox
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");

async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [], sheets = new Set();
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    const path = new URL(response.url()).pathname;
    if (!path.includes("/assets/racers/")) return;
    if (!response.ok()) errors.push(path);
    if (!path.endsWith("-idle.webp")) sheets.add(path);
  });
  await page.goto(process.argv[2]);
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await page.locator('[data-action="gallery"]').press('Enter');
  const cards = page.locator(".card");
  assert.equal(await cards.count(), 36);
  assert.equal(sheets.size, 0);
  const moving = ".portrait image:nth-of-type(2)";
  for (const card of await cards.all()) {
    await card.locator(".card-name").hover();
    await card.locator(moving + "[x]").waitFor({ timeout: 5000 });
    assert.equal(await page.locator(moving).count(), 1);
    const id = await card.getAttribute("data-card");
    assert.equal(await card.locator(moving).getAttribute("href"), "assets/racers/" + id + ".webp");
    await page.mouse.move(1, 1);
    assert.equal(await page.locator(moving).count(), 0);
  }
  assert.equal(sheets.size, 36);
  const first = cards.first();
  await page.locator('[data-action="menu"]').focus();
  await page.keyboard.press("Tab");
  await first.locator(moving + "[x]").waitFor();
  const frames = await first.locator(moving).evaluate(async image => {
    const seen = new Set();
    const observer = new MutationObserver(() => seen.add(image.getAttribute("x") + "," + image.getAttribute("y")));
    observer.observe(image, { attributes: true });
    await new Promise(resolve => setTimeout(resolve, 1800));
    observer.disconnect();
    return seen.size;
  });
  assert.equal(frames, 8);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await first.hover();
  assert.equal(await page.locator(moving).count(), 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.click('[data-action="menu"]');
  await page.click('[data-action="help"]');
  assert.equal(await page.locator(".help-racers article .portrait").count(), 36);
  for (const host of [page.locator("#help-turn .help-pair"), page.locator(".help-racers article").first()]) {
    await host.hover();
    await host.locator(moving + "[x]").waitFor({ timeout: 5000 });
    await page.mouse.move(1, 1);
    assert.equal(await page.locator(moving).count(), 0);
  }
  await page.fill(".help-search", "Tinker");
  assert.equal(await page.locator(".help-racers article:visible").count(), 1);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".sheet:visible").count(), 0);
  assert.deepEqual(errors, []);
  console.log("36 racers, lazy loading, hover reset, keyboard loop and reduced motion passed");
}

(async () => {
  const engine = process.argv[3] === "firefox" ? firefox : chromium;
  const browser = await engine.launch({ executablePath: process.env.BROWSER_PATH });
  try { await check(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
