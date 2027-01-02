// Writes web/palette.js: the background colour of every racer's portrait, for the arrows of a swap.
// Run it again when a portrait changes: node tools/make_palette.cjs (needs Playwright's Chromium).
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const folder = path.join(__dirname, "../web/assets/racers");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const found = {};
  for (const file of fs.readdirSync(folder).filter((name) => name.endsWith("-idle.webp")).sort()) {
    const data = `data:image/webp;base64,${fs.readFileSync(path.join(folder, file)).toString("base64")}`;
    found[file.replace("-idle.webp", "")] = await page.evaluate(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const size = 64, canvas = new OffscreenCanvas(size, size), paint = canvas.getContext("2d");
      paint.drawImage(image, 0, 0, size, size);
      const { data: pixels } = paint.getImageData(0, 0, size, size);
      // The colour seen most often around the picture's edge, where the background always is.
      const count = new Map();
      for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        if (Math.min(x, y, size - 1 - x, size - 1 - y) > 9) continue;
        const at = (y * size + x) * 4;
        if (pixels[at + 3] < 200) continue;
        const key = [0, 1, 2].map((part) => pixels[at + part] >> 4).join();
        const entry = count.get(key) ?? [0, 0, 0, 0];
        for (const part of [0, 1, 2]) entry[part] += pixels[at + part];
        entry[3] += 1;
        count.set(key, entry);
      }
      const [red, green, blue, seen] = [...count.values()].sort((one, two) => two[3] - one[3])[0];
      return `#${[red, green, blue].map((sum) => Math.round(sum / seen).toString(16).padStart(2, "0")).join("")}`;
    }, data);
  }
  await browser.close();
  const lines = Object.entries(found).map(([card, colour]) => `  ${card}: "${colour}",`).join("\n");
  fs.writeFileSync(path.join(__dirname, "../web/palette.js"),
    `// Made by tools/make_palette.cjs from the racers' portraits. Do not edit by hand.\n/** The background colour of each racer's portrait. */\nexport const PORTRAIT_COLOURS = {\n${lines}\n};\n`);
  console.log(`${Object.keys(found).length} racers`);
})();
