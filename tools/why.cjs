// When a browser test fails, say what was on its screens and which script errors came up.
const errors = [];
/** Call once, right after the browser starts. */
function watch(browser) {
  const listen = (context) => { context.on("weberror", (event) => errors.push(event.error().stack ?? String(event.error()))); context.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); }); };
  const { newPage, newContext } = browser;
  browser.newPage = async (...options) => { const page = await newPage.apply(browser, options); listen(page.context()); return page; };
  browser.newContext = async (...options) => { const context = await newContext.apply(browser, options); listen(context); return context; };
  return browser;
}
/** Call before the browser closes, with the failure still in hand. */
async function why(browser) {
  for (const page of browser.contexts().flatMap((context) => context.pages())) {
    const seen = await page.evaluate(() => ({
      address: location.href, prompt: document.querySelector("#prompt")?.innerHTML.slice(0, 600) ?? null,
      log: [...document.querySelectorAll("#log p")].slice(0, 12).map((line) => line.textContent),
      over: [...document.querySelectorAll(".wild-choice, .podium, .sheet, .notice")].map((layer) => layer.className),
      dice: [...document.querySelectorAll("canvas")].map((canvas) => ({ ...canvas.dataset })),
      moving: document.getAnimations().filter((each) => Number.isFinite(each.effect?.getComputedTiming().endTime)).map((each) => `${each.animationName ?? each.transitionProperty ?? "script"} ${each.playState} ${Math.round(each.currentTime ?? -1)}`).slice(0, 12),
      text: document.body.innerText.replace(/\s+/g, " ").slice(0, 500),
    })).catch((error) => String(error));
    console.error("on screen:", JSON.stringify(seen, null, 1));
  }
  console.error("script errors:", errors.slice(0, 10));
}
module.exports = { watch, why };
