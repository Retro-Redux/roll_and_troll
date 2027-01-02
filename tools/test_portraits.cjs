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
    if (!response.ok() || path.endsWith(".svg")) errors.push(path);
    if (!path.endsWith("-idle.webp")) sheets.add(path);
  });
  await page.goto(process.argv[2]);
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await page.locator('[data-action="gallery"]').press('Enter');
  const cards = page.locator(".card");
  const ids = Object.keys(require("../server/src/derby/cast.json"));
  assert.deepEqual((await cards.evaluateAll(els => els.map(el => el.dataset.card))).sort(), ids.sort());
  assert.equal(sheets.size, 0);
  await page.evaluate(() => document.fonts.ready);
  assert.match(await cards.first().evaluate(el => getComputedStyle(el, "::before").backgroundImage), /cards\/frame\.webp/);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const overflow = await page.locator(".card-name, .card-power, .card-text").evaluateAll(labels =>
      labels.filter(el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight).map(el => el.textContent));
    assert.deepEqual(overflow, []);
  }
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
  assert.equal(sheets.size, ids.length);
  // The still picture is the first frame of the animation, so hovering never makes the racer jump.
  const drift = await page.evaluate(async all => {
    const load = src => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(src));
      image.src = src;
    });
    const pixels = image => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 512;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, 512, 512, 0, 0, 512, 512);
      return context.getImageData(0, 0, 512, 512).data;
    };
    const off = [];
    for (const id of all) {
      const still = await load("assets/racers/" + id + "-idle.webp");
      const a = pixels(still), b = pixels(await load("assets/racers/" + id + ".webp"));
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      if (still.naturalWidth !== 512 || still.naturalHeight !== 512 || sum / a.length > 3) off.push(id);
    }
    return off;
  }, ids);
  assert.deepEqual(drift, []);
  const first = cards.first();
  await page.locator('[data-action="leave-edit"]').focus();   // the last button before the cards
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
  // How to play is a book of pages: it opens on the cover, turns with the arrow keys and jumps from the contents.
  await page.evaluate(() => localStorage.removeItem("rollandtroll-manual-page"));
  await page.keyboard.press("Escape");
  await page.click('[data-action="help"]');
  assert.equal(await page.locator(".manual-count").textContent(), `1 / ${await page.locator(".manual-page").count()}`);
  await page.keyboard.press("ArrowRight");
  assert.equal((await page.locator(".manual-count").textContent()).split(" ")[0], "2");
  assert.equal(await page.locator(".help-racers article").count(), ids.length);
  const openPage = async (id) => {
    await page.click('[data-manual="index"]');
    await page.click(`.manual-index [data-goto="${await page.locator(".manual-page").evaluateAll((all, wanted) => all.findIndex((one) => one.dataset.page === wanted), id)}"]`);
    await page.waitForFunction((wanted) => { const sheet = document.querySelector(`.manual-page[data-page="${wanted}"]`); return !sheet.inert && Math.abs(sheet.getBoundingClientRect().left - sheet.parentElement.parentElement.getBoundingClientRect().left) < 1; }, id);
  };
  for (const [id, selector] of [["turn", "#help-turn"], ["notes", ".help-racers article"]]) {
    await openPage(id);
    const host = page.locator(selector).first();
    await host.hover();
    await host.locator(moving + "[x]").waitFor({ timeout: 5000 });
    await page.mouse.move(1, 1);
    assert.equal(await page.locator(moving).count(), 0);
  }
  // The book reopens where it was left.
  await page.keyboard.press("Escape");
  await page.click('[data-action="help"]');
  assert.equal(await page.locator('.manual-page:not([inert])').getAttribute("data-page"), "notes");
  await page.fill(".help-search", "Boomerang");
  const boomerang = page.locator('.help-racers article:visible');
  assert.equal(await boomerang.count(), 1);
  await boomerang.hover();
  await boomerang.locator(moving + "[x]").waitFor({ timeout: 5000 });
  await page.mouse.move(1, 1);
  await page.fill(".help-search", "Tinker");
  assert.equal(await page.locator(".help-racers article:visible").count(), 1);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".sheet:visible, .manual:visible").count(), 0);
  await page.click('[data-racers="second"]');
  await page.click('[data-draft="off"]');
  await page.click('[data-action="start"]');
  await page.waitForSelector(".hand .pick");
  await page.waitForFunction(() => document.getAnimations().every(a => a.animationName !== "deal"));
  const hand = await cards.evaluateAll(els => els.map(el => {
    const back = getComputedStyle(el, "::after");
    return { top: el.offsetTop, image: back.backgroundImage, hidden: back.visibility === "hidden" };
  }));
  assert.equal(hand.length, 4);
  const cast = require("../server/src/derby/cast.json");
  for (const card of await cards.all()) assert.equal(cast[await card.getAttribute("data-card")].set, "second");
  assert.ok(hand.every(card => card.top === hand[0].top && card.hidden && card.image.includes("cards/back.webp")));
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await cards.first().evaluate(el => getComputedStyle(el, "::after").animationName), "none");
  assert.deepEqual(errors, []);
  console.log("Card frame, back, both racer sets, lazy loading, hover reset, keyboard loop and reduced motion passed");
}

(async () => {
  const engine = process.argv[3] === "firefox" ? firefox : chromium;
  const browser = await engine.launch({ executablePath: process.env.BROWSER_PATH });
  try { await check(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
