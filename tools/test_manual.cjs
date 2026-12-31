// The illustrated manual in a real browser: every page is reachable, the approved paintings load and are shown whole,
// the words that go with them are still there, and on a computer only the surprise cards, the racer pages and the notes scroll.
// Usage: node tools/test_manual.cjs http://localhost:8000 [chromium|firefox] [folder for screenshots]
const assert = require("node:assert/strict");
const playwright = require("playwright");

const base = process.argv[2] || "http://localhost:8000";
const browserName = process.argv[3] || "chromium";
const shots = process.argv[4];
const PAINTED = ["cover", "chaos", "roll", "powers", "four-races", "setup", "race", "example", "final", "second", "odds"];
const FULL_PAGE = PAINTED.slice(0, 5);
const SCROLLS = ["wildcards", "racers-base", "racers-second", "notes"];
const SIZES = [[1440, 900], [1366, 768], [1024, 768], [1018, 811], [768, 1024], [430, 932], [393, 852], [390, 844], [375, 667], [320, 568], [844, 390]];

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
    const total = ids.length;
    const wildcards = await (await page.request.get(`${base}/api/wildcards`)).json();
    const wildPages = ids.filter((id) => id.startsWith("wildcards"));
    assert.equal(wildPages.length, 1, "the surprise cards share one page");
    assert.equal(await page.locator(".manual-wilds > div").count(), wildcards.length, "every surprise card is shown");
    assert.deepEqual(ids.filter((id) => !id.startsWith("wildcards")), ["cover", "chaos", "roll", "powers", "four-races", "setup", "team", "race", "turn", "collide", "example", "after", "final", "track", "second", "words", "odds", "racers-base", "racers-second", "notes"]);
    const computer = await page.evaluate(() => !matchMedia("(max-width: 760px), (orientation: portrait) and (max-width: 1000px), (max-height: 520px) and (min-width: 600px) and (orientation: landscape)").matches);
    assert.equal(await page.locator(".manual-cover > *").count(), 1, "the cover has only the logo");
    assert.equal(await page.locator(".manual-cards .card").count(), Object.keys(cast).length, "every racer has a card");
    assert.equal(await page.locator(".manual-scene, .manual-cast, .manual-bubble").count(), 0, "no stand-in pictures remain");
    assert.deepEqual(await page.locator(".manual-painted").evaluateAll((all) => all.map((one) => one.getAttribute("src").match(/manual\/(.+)\.webp/)[1])), PAINTED);

    for (const [at, id] of ids.entries()) {
      assert.equal(await page.locator(".manual-count").textContent(), `${at + 1} / ${total}`);
      const sheet = page.locator(`.manual-page[data-page="${id}"]`);
      assert.equal(await sheet.evaluate((one) => one.inert), false);
      const view = await page.locator(".manual-view").boundingBox();
      const box = await sheet.boundingBox();
      assert.ok(Math.abs(box.x - view.x) < 1 && Math.abs(box.width - view.width) < 1, `${id} fills the page area`);
      assert.ok(await sheet.evaluate((one) => one.scrollWidth <= one.clientWidth + 1), `${id} does not spill sideways at ${width}x${height}`);
      if (computer) {
        const tall = await sheet.evaluate((one) => one.scrollHeight > one.clientHeight + 1);
        if (SCROLLS.includes(id)) assert.equal(await sheet.evaluate((one) => getComputedStyle(one).overflowY), "auto", `${id} may scroll`);
        else {
          assert.equal(tall, false, `${id} fits its page without scrolling at ${width}x${height}`);
          assert.equal(await sheet.evaluate((one) => getComputedStyle(one).overflowY), "hidden", `${id} never shows a scrollbar`);
          if (await sheet.evaluate((one) => one.matches(".rules"))) assert.ok(await sheet.evaluate((one) => parseFloat(getComputedStyle(one).fontSize)) >= 10.5, `${id} stays readable at ${width}x${height}`);
        }
      }
      if (PAINTED.includes(id)) {
        const art = sheet.locator(".manual-painted");
        await art.scrollIntoViewIfNeeded();
        await page.waitForFunction((one) => one.complete && one.naturalWidth > 0, await art.elementHandle());
        const drawn = await art.boundingBox();
        // Upright phones get the approved tall paintings of the five picture pages; every other screen keeps the wide ones.
        const upright = width <= 600 && height > width;
        const tallArt = upright && FULL_PAGE.includes(id);
        assert.equal(/-tall\.webp$/.test(await art.evaluate((one) => one.currentSrc)), tallArt, `${id} shows the ${tallArt ? "tall" : "wide"} painting at ${width}x${height}`);
        const wanted = tallArt ? 0.625 : FULL_PAGE.includes(id) ? 1.6 : 1;
        assert.ok(Math.abs(drawn.width / drawn.height - wanted) < 0.02, `${id} keeps its shape at ${width}x${height}: ${drawn.width}x${drawn.height}`);
        assert.equal(await art.evaluate((one) => getComputedStyle(one).objectFit), "fill", `${id} is not cropped by object-fit`);
        const pageBox = await sheet.boundingBox();
        assert.ok(drawn.x >= pageBox.x - 1 && drawn.x + drawn.width <= pageBox.x + pageBox.width + 1, `${id} is whole from side to side at ${width}x${height}`);
        // Whole from top to bottom too, once any scrolling inside the page is counted.
        assert.ok(await sheet.evaluate((one, image) => { const top = image.getBoundingClientRect().top - one.getBoundingClientRect().top + one.scrollTop; return top >= -1 && top + image.offsetHeight <= one.scrollHeight + 1; }, await art.elementHandle()), `${id} is whole from top to bottom`);
        // A tall painting is as large as the page allows: it reaches the page's sides or its top and bottom.
        if (tallArt) assert.ok(drawn.width >= pageBox.width * 0.97 || drawn.height >= pageBox.height * 0.97, `${id} fills the page one way at ${width}x${height}: ${drawn.width}x${drawn.height}`);
        else assert.ok(drawn.width >= (FULL_PAGE.includes(id) ? Math.min(width, 420) * 0.95 : 150), `${id} is not a miniature at ${width}x${height}: ${drawn.width}`);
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
        const stacked = width <= 600 && height > width;
        for (const [, , , , size] of boxes) assert.ok(size >= (stacked ? 10.5 : 12.5), `powers captions are readable at ${width}x${height}: ${size}px`);
        const art = await sheet.locator(".manual-painted").boundingBox();
        if (stacked) {
          // The tall painting stacks its three scenes: the headline stays in the plain top, and each caption in its own scene.
          const headline = await sheet.locator(".manual-headline").boundingBox();
          assert.ok(headline.y >= art.y - 1 && headline.y + headline.height <= art.y + art.height * 0.22 + 1, `the powers headline stays in the plain top of the tall painting at ${width}x${height}`);
          const bands = [0.22, 0.48, 0.725, 1];
          boxes.forEach(([left, top, right, bottom], index) => {
            assert.ok(top >= art.y + art.height * bands[index] - 1 && bottom <= art.y + art.height * bands[index + 1] + 1, `caption ${index + 1} stays in its own scene at ${width}x${height}`);
            assert.ok(left >= art.x - 1 && right <= art.x + art.width + 1, `caption ${index + 1} stays on the painting at ${width}x${height}`);
          });
        }
        const overlaid = boxes[0][1] < art.y + art.height - 2 && boxes[0][1] > art.y && boxes[0][2] > art.x && boxes[0][0] < art.x + art.width;
        if (overlaid && !stacked) {
          // Laid over the painting: each caption stays in its own third and below the racers, on the striped floor.
          boxes.forEach(([left, top, right], index) => {
            const edges = [0, 0.326, 0.652, 1];
            const from = art.x + art.width * edges[index], to = art.x + art.width * edges[index + 1];
            assert.ok(left >= from - 1 && right <= to + 1, `caption ${index + 1} sits under its own panel at ${width}x${height}`);
            assert.ok(Math.abs((left - from) - (to - right)) < 2, `caption ${index + 1} has the same gap on both sides at ${width}x${height}`);
            assert.ok(top >= art.y + art.height * 0.72, `caption ${index + 1} clears the racers at ${width}x${height}: ${((top - art.y) / art.height).toFixed(2)}`);
          });
        }
      }
      if (id.startsWith("racers-")) {
        // One page for each set: the game's own cards three across, with name, power and card text, and no fine print.
        const cards = sheet.locator(".card");
        const set = id === "racers-base" ? "base" : "second";
        assert.equal(await cards.count(), Object.values(cast).filter((racer) => racer.set === set).length);
        assert.equal(await sheet.locator(".card .portrait").count(), await cards.count());
        const tops = await cards.evaluateAll((all) => all.slice(0, 4).map((one) => one.offsetTop));
        assert.ok(Math.abs(tops[0] - tops[1]) < 8 && Math.abs(tops[1] - tops[2]) < 8 && tops[3] > tops[0] + 50, `three cards across at ${width}x${height}: ${tops}`);
        const first = await cards.first().getAttribute("data-zoom");
        assert.equal(await cards.first().locator(".card-name").textContent(), cast[first].name);
        assert.equal(await cards.first().locator(".card-text").textContent(), cast[first].summary);
        assert.ok(!(await sheet.textContent()).includes(cast[first].details), "no fine print on the racer pages");
        if (set === "base") {
          await cards.first().click();
          assert.equal(await cards.first().evaluate((one) => getComputedStyle(one).cursor), "pointer");
          const zoom = page.locator(".manual-zoom");
          if (computer) assert.ok((await zoom.locator(".card").boundingBox()).width >= box.width * 0.3, "the opened card is large");
          assert.ok((await zoom.textContent()).includes(cast[first].details), "the large card shows the notes");
          await page.keyboard.press("Escape");
          assert.equal(await zoom.isVisible(), false);
          assert.equal(await page.locator(".manual").count(), 1, "Escape closed only the card");
        }
      }
      if (wildPages.includes(id)) {
        const arts = sheet.locator(".manual-wilds img");
        const rows = await sheet.locator(".manual-wilds > div").evaluateAll((all) => all.slice(0, 4).map((one) => one.offsetTop));
        if (computer) assert.ok(rows[0] === rows[2] && rows[3] > rows[0], "surprise cards are three across");
        const art = await arts.first().boundingBox();
        if (computer) assert.ok(art.width >= box.width * 0.24, `surprise card art is large at ${width}x${height}: ${art.width}`);
      }
      if (id === "turn") assert.deepEqual([await sheet.locator(".manual-dice .manual-number").count(), await sheet.locator(".manual-dice > *").count()], [3, 6], "three numbered dice and three with pips");
      if (id === "track") {
        const tiles = await sheet.locator(".manual-tiles > div").evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().top)));
        if (computer) assert.ok(tiles.length === 6 && Math.abs(tiles[0] - tiles[2]) < 3 && Math.abs(tiles[3] - tiles[5]) < 3 && tiles[3] > tiles[0] + 20, "six spaces in two rows of three");
      }
      if (id === "collide" && computer) {
        // The heading runs across the top and the two columns start level under it.
        const tops = await sheet.evaluate((one) => [one.querySelector(".manual-words"), one.querySelector(".manual-side")].map((part) => part.getBoundingClientRect().top));
        assert.ok(Math.abs(tops[0] - tops[1]) < 2, `the order list starts level with the words at ${width}x${height}`);
      }
      if (id === "turn") assert.equal(await sheet.locator(".manual-under").count(), 0, "no line under the dice");
      if (id === "example") {
        // Racers stand as on the game board: one fills the space, two sit lower left and upper right.
        const spots = await sheet.locator(".manual-strip").first().locator(".manual-space").first().evaluate((space) => { const box = space.getBoundingClientRect(); return [...space.querySelectorAll("span")].map((one) => { const at = one.getBoundingClientRect(); return [(at.left + at.width / 2 - box.left) / box.width, (at.top + at.height / 2 - box.top) / box.height, at.width / box.width]; }); });
        assert.equal(spots.length, 2);
        assert.ok(spots[0][0] < 0.4 && spots[0][1] > 0.6 && spots[1][0] > 0.6 && spots[1][1] < 0.4, "two racers sit lower left and upper right");
        assert.ok(Math.abs(spots[0][2] - 0.52) < 0.06, `two racers are each about half the space wide: ${spots[0][2]}`);

        assert.equal(await sheet.locator(".manual-strip").count(), 2);
        assert.deepEqual(await sheet.locator(".manual-strip figcaption").allTextContents(), ["Before the roll", "After it"]);
        for (const strip of await sheet.locator(".manual-strip").all()) assert.ok((await strip.boundingBox()).width >= 200, `the example's track diagrams stay readable at ${width}x${height}`);
      }
      if (shots) await page.screenshot({ path: `${shots}/${browserName}-${width}x${height}-${String(at + 1).padStart(2, "0")}-${id}.png` });
      if (at < ids.length - 1) await page.keyboard.press("ArrowRight");
    }
    // The contents list jumps, and closing and reopening comes back to the same page.
    await page.click('[data-manual="index"]');
    await page.click('.manual-index [data-goto="3"]');
    assert.equal(await page.locator(".manual-count").textContent(), `4 / ${total}`);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".manual").count(), 0);
    await page.click('[data-action="help"]');
    assert.equal(await page.locator(".manual-count").textContent(), `4 / ${total}`);
    assert.deepEqual(problems, [], `no errors or failed requests at ${width}x${height}`);
    await page.close();
  }
  await browser.close();
  console.log(`manual: every page, 11 paintings whole at ${SIZES.length} sizes in ${browserName}: ok`);
})().catch((error) => { console.error(error); process.exit(1); });
