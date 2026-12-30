// The illustrated manual in a real browser: every page is reachable, the approved paintings load and are shown whole,
// and the words that go with them are still there.
// Usage: node tools/test_manual.cjs http://localhost:8000 [chromium|firefox] [folder for screenshots]
const assert = require("node:assert/strict");
const playwright = require("playwright");

const base = process.argv[2] || "http://localhost:8000";
const browserName = process.argv[3] || "chromium";
const shots = process.argv[4];
const PAINTED = ["cover", "chaos", "roll", "powers", "four-races", "setup", "race", "example", "final", "second", "odds"];
const FULL_PAGE = PAINTED.slice(0, 5);
const SIZES = [[1440, 900], [1366, 768], [1024, 768], [768, 1024], [430, 932], [390, 844], [375, 667], [320, 568], [844, 390]];

(async () => {
  const browser = await playwright[browserName].launch();
  for (const [width, height] of SIZES) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
    const problems = [];
    page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
    page.on("pageerror", (error) => problems.push(String(error)));
    page.on("requestfailed", (request) => problems.push(`failed: ${request.url()}`));
    page.on("response", (response) => { if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`); });
    await page.goto(base);
    await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
    await page.evaluate(() => localStorage.removeItem("rollandtroll-manual-page"));
    await page.click('[data-action="help"]');
    const cast = await (await page.request.get(`${base}/api/cast`)).json();
    const ids = await page.locator(".manual-page").evaluateAll((all) => all.map((one) => one.dataset.page));
    assert.equal(ids.length, 19);
    assert.equal(await page.locator(".manual-scene, .manual-cast, .manual-bubble").count(), 0, "no stand-in pictures remain");
    assert.deepEqual(await page.locator(".manual-painted").evaluateAll((all) => all.map((one) => one.getAttribute("src").match(/manual\/(.+)\.webp/)[1])), PAINTED);

    for (const [at, id] of ids.entries()) {
      assert.equal(await page.locator(".manual-count").textContent(), `${at + 1} / 19`);
      const sheet = page.locator(`.manual-page[data-page="${id}"]`);
      assert.equal(await sheet.evaluate((one) => one.inert), false);
      const view = await page.locator(".manual-view").boundingBox();
      const box = await sheet.boundingBox();
      assert.ok(Math.abs(box.x - view.x) < 1 && Math.abs(box.width - view.width) < 1, `${id} fills the page area`);
      assert.ok(await sheet.evaluate((one) => one.scrollWidth <= one.clientWidth + 1), `${id} does not spill sideways at ${width}x${height}`);
      if (PAINTED.includes(id)) {
        const art = sheet.locator(".manual-painted");
        await art.scrollIntoViewIfNeeded();
        await page.waitForFunction((one) => one.complete && one.naturalWidth > 0, await art.elementHandle());
        const drawn = await art.boundingBox();
        const wanted = FULL_PAGE.includes(id) ? 1.6 : 1;
        assert.ok(Math.abs(drawn.width / drawn.height - wanted) < 0.02, `${id} keeps its shape at ${width}x${height}: ${drawn.width}x${drawn.height}`);
        assert.equal(await art.evaluate((one) => getComputedStyle(one).objectFit), "fill", `${id} is not cropped by object-fit`);
        const pageBox = await sheet.boundingBox();
        assert.ok(drawn.x >= pageBox.x - 1 && drawn.x + drawn.width <= pageBox.x + pageBox.width + 1, `${id} is whole from side to side at ${width}x${height}`);
        // Whole from top to bottom too, once any scrolling inside the page is counted.
        assert.ok(await sheet.evaluate((one, image) => { const top = image.getBoundingClientRect().top - one.getBoundingClientRect().top + one.scrollTop; return top >= -1 && top + image.offsetHeight <= one.scrollHeight + 1; }, await art.elementHandle()), `${id} is whole from top to bottom`);
        assert.ok(drawn.width >= (FULL_PAGE.includes(id) ? Math.min(width, 420) * 0.95 : 150), `${id} is not a miniature at ${width}x${height}: ${drawn.width}`);
        assert.ok((await art.getAttribute("alt")).length > 20);
      }
      // Nothing is cut off above the top of a page that scrolls.
      assert.ok(await sheet.evaluate((one) => { one.scrollTop = 0; return one.firstElementChild.getBoundingClientRect().top >= one.getBoundingClientRect().top - 1; }), `${id} starts at its top at ${width}x${height}`);
      if (id === "powers") {
        // The three explanations come from the racers' own cards, in the order of the painting's panels.
        const captions = await sheet.locator(".manual-captions li").allTextContents();
        assert.deepEqual(captions, ["banana", "legs", "gunk"].map((racer) => `${cast[racer].name} ${cast[racer].summary}`));
        assert.ok(await sheet.locator(".manual-headline").isVisible());
        const boxes = await sheet.locator(".manual-captions li").evaluateAll((all) => all.map((one) => { const box = one.getBoundingClientRect(); return [box.left, box.top, box.right, box.bottom, parseFloat(getComputedStyle(one).fontSize)]; }));
        for (const [, , , , size] of boxes) assert.ok(size >= 12.5, `powers captions are readable at ${width}x${height}: ${size}px`);
        const art = await sheet.locator(".manual-painted").boundingBox();
        const overlaid = boxes[0][1] < art.y + art.height - 2 && boxes[0][1] > art.y && boxes[0][2] > art.x && boxes[0][0] < art.x + art.width;
        if (overlaid) {
          // Laid over the painting: each caption stays in its own third and below the racers, on the striped floor.
          boxes.forEach(([left, top, right], index) => {
            assert.ok(left >= art.x + (art.width * index) / 3 - 1 && right <= art.x + (art.width * (index + 1)) / 3 + 1, `caption ${index + 1} sits under its own panel at ${width}x${height}`);
            assert.ok(top >= art.y + art.height * 0.72, `caption ${index + 1} clears the racers at ${width}x${height}: ${((top - art.y) / art.height).toFixed(2)}`);
          });
        }
      }
      if (id === "example") {
        assert.equal(await sheet.locator(".manual-strip").count(), 2);
        assert.deepEqual(await sheet.locator(".manual-strip figcaption").allTextContents(), ["Before the roll", "After it"]);
        for (const strip of await sheet.locator(".manual-strip").all()) assert.ok((await strip.boundingBox()).width >= 200, `the example's track diagrams stay readable at ${width}x${height}`);
      }
      if (shots) await page.screenshot({ path: `${shots}/${browserName}-${width}x${height}-${String(at + 1).padStart(2, "0")}-${id}.png` });
      if (at < ids.length - 1) await page.keyboard.press("ArrowRight");
    }
    // The contents list jumps, and closing and reopening comes back to the same page.
    await page.click('[data-manual="index"]');
    await page.click('.manual-index li:nth-child(4) button');
    assert.equal(await page.locator(".manual-count").textContent(), "4 / 19");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".manual").count(), 0);
    await page.click('[data-action="help"]');
    assert.equal(await page.locator(".manual-count").textContent(), "4 / 19");
    assert.deepEqual(problems, [], `no errors or failed requests at ${width}x${height}`);
    await page.close();
  }
  await browser.close();
  console.log(`manual: 19 pages, 11 paintings whole at ${SIZES.length} sizes in ${browserName}: ok`);
})().catch((error) => { console.error(error); process.exit(1); });
