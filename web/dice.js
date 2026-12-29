// Dice presentation, kept separate so the look of a roll can be swapped without touching the game flow.
const PIPS = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]],
};

export function dieFace(value) {
  const pips = (PIPS[value] ?? []).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9"/>`).join("");
  return `<svg viewBox="0 0 100 100" aria-label="Die showing ${value ?? "nothing"}"><rect x="5" y="5" width="90" height="90" rx="20"/>${pips}</svg>`;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tumble the die in `element`, then settle on `value`. Resolves when the roll has been shown. */
export async function showRoll(element, value, pace = 1) {
  if (value == null) return;
  element.classList.add("rolling");
  for (let flip = 0; flip < 7; flip += 1) {
    element.innerHTML = dieFace(1 + Math.floor(Math.random() * 6));
    await wait(70 * pace);
  }
  element.innerHTML = dieFace(value);
  element.classList.remove("rolling");
  element.classList.add("landed");
  await wait(500 * pace);
  element.classList.remove("landed");
}
