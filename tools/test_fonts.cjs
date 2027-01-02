// Goes through the game's screens and asks the browser which font really drew each piece of text.
// Every one must be a font that ships with the game; a device font anywhere fails the check.
// With Playwright installed, run against make run. Example: node tools/test_fonts.cjs http://localhost:8000
// The browser's answer is only available in Chromium; in Firefox this checks that every shipped font loads.
const { chromium, firefox } = require("playwright");
const { watch, why } = require("./why.cjs");
const assert = require("node:assert/strict");
const useFirefox = process.argv[3] === "firefox";

let glyphs = 0;
async function drawnFonts(page, client, where) {
  // Mark every element that holds text of its own, then ask about each.
  const count = await page.evaluate(() => {
    let n = 0;
    for (const el of document.querySelectorAll("[data-font-check]")) el.removeAttribute("data-font-check");
    for (const root of [document.querySelector("#app"), ...document.querySelectorAll("body > :not(#app):not(script)")]) {
      if (!root || root.hidden) continue;
      for (const el of [root, ...root.querySelectorAll("*")]) {
        const own = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
        if (own && el.getClientRects().length) { el.setAttribute("data-font-check", ""); n += 1; }
      }
    }
    return n;
  });
  if (useFirefox || !count) return count;
  const { root } = await client.send("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await client.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "[data-font-check]" });
  for (const nodeId of nodeIds) {
    // A number or a caption can finish its animation and leave the page between being listed and being looked at.
    const { fonts } = await client.send("CSS.getPlatformFontsForNode", { nodeId }).catch((error) => { if (/Could not find node/.test(error.message)) return { fonts: [] }; throw error; });
    for (const font of fonts) {
      if (font.isCustomFont) { glyphs += font.glyphCount; continue; }
      const { outerHTML } = await client.send("DOM.getOuterHTML", { nodeId });
      assert.fail(`${where}: "${font.familyName}" from the device drew ${font.glyphCount} characters in ${outerHTML.slice(0, 160)}`);
    }
  }
  return count;
}

let browser;
(async () => {
  browser = watch(await (useFirefox ? firefox : chromium).launch());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const client = useFirefox ? null : await page.context().newCDPSession(page);
  if (client) { await client.send("DOM.enable"); await client.send("CSS.enable"); }
  await page.addInitScript(() => {
    for (const [key, value] of [["sound", "off"], ["music", "off"], ["draft", "on"], ["speed", "fast"], ["dice", "numbers"]]) localStorage.setItem(`rollandtroll-${key}`, value);
  });
  let checked = 0;
  const look = async (where) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150); checked += await drawnFonts(page, client, where); };
  await page.goto(process.argv[2]);
  await page.locator('[data-action="enter"]').waitFor({ timeout: 120000 });
  await look("title");
  // Every font the stylesheet declares can be loaded from the game's own files.
  const failed = await page.evaluate(async () => {
    const bad = [];
    for (const face of document.fonts) { try { await face.load(); } catch { bad.push(face.family); } }
    return bad;
  });
  assert.deepEqual(failed, [], "every shipped font loads");
  await page.locator('[data-action="enter"]').press("Enter");
  await look("menu");
  await page.locator('[data-action="gallery"]').click();
  await look("meet the racers");
  await page.locator('[data-action="menu"]').click();
  await page.locator('[data-action="credits"]').click();
  await look("credits");
  await page.locator('[data-action="layer-back"]').first().click();
  await page.locator('[data-action="help"]').click();
  await page.waitForSelector(".manual-page");
  const pages = await page.locator(".manual-page").count();
  for (let index = 0; index < pages; index += 1) { await look(`manual page ${index + 1}`); await page.keyboard.press("ArrowRight"); await page.waitForTimeout(650); }
  await page.keyboard.press("Escape");
  await page.locator('[data-action="start"]').click();
  await page.waitForSelector("button.draft-pick, button.card.pick", { timeout: 60000 });
  await look("draft");
  for (let tries = 0; tries < 40 && !(await page.locator("button.card.pick").count()); tries += 1) {
    await page.locator("button.draft-pick").first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
  await look("picking a racer");
  await page.locator("button.card.pick").first().click();
  for (let tries = 0; tries < 20; tries += 1) {
    // Now and then the computer players finish a race before the person's first turn: then the next race is looked at.
    await page.waitForFunction(() => document.querySelector('#prompt button:not([disabled]), .podium [data-action="continue"]:not([hidden])'), null, { timeout: 60000 });
    if (await page.locator(".podium").count()) {
      await page.locator('.podium [data-action="continue"]').click();
      await page.locator("button.card.pick").first().click();
      continue;
    }
    if (await page.locator(".board .piece").count()) break;
    await page.locator("#prompt button:not([disabled])").first().click().catch(() => {});
    await page.waitForTimeout(300);
  }
  await look("race");
  await page.locator('[data-action="pause"]').click();
  await look("pause menu");
  await page.keyboard.press("Escape");
  await page.locator(".board .piece").first().focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector("#layer .inspect .card");
  await look("racer card");
  await page.keyboard.press("Escape");
  // A few turns, so rolls, the log and power questions are looked at too.
  for (let turn = 0; turn < 6; turn += 1) {
    await page.waitForFunction(() => document.querySelector("#prompt button:not([disabled]), [data-action='continue']"), null, { timeout: 60000 });
    await look(`race, turn ${turn + 1}`);
    if (await page.locator("[data-action='continue']").count()) break;
    await page.locator("#prompt button:not([disabled])").first().click().catch(() => {});
    await page.waitForTimeout(400);
  }
  assert.ok(checked > 300, `looked at ${checked} pieces of text`);
  if (!useFirefox) assert.ok(glyphs > 5000, `the browser reported shipped fonts for ${glyphs} characters`);
  await browser.close();
  console.log(`fonts OK: ${checked} pieces of text${useFirefox ? ", all shipped fonts load (firefox)" : ", every one drawn by a shipped font (chromium)"}`);
})().catch(async (error) => { console.error(error); if (browser) await why(browser); process.exit(1); });
