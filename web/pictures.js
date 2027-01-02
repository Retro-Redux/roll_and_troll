// The pictures a moment shows are fetched and decoded before it begins, so no racer starts moving as an empty box.
const kept = new Map();   // path -> { done, given, ready }: kept for the whole visit, so each picture is fetched once

function fetchPicture(path) {
  if (kept.has(path)) return kept.get(path);
  const image = new Image(), entry = { image, done: false, given: false };
  image.src = path;
  entry.ready = image.decode().catch(() => {}).then(() => { entry.done = true; });   // a missing picture holds nothing up
  kept.set(path, entry);
  return entry;
}

/** The still pictures of these racers, and of anything else named by its path. Waits at most `most` ms, and never
 * twice for the same picture: on a bad line the race goes on and the picture comes when it comes. */
export async function picturesReady(names, most = 4000) {
  const late = [...new Set(names)].map((name) => fetchPicture(name.includes("/") ? `assets/${name}.webp` : `assets/racers/${name}-idle.webp`)).filter((entry) => !entry.done && !entry.given);
  if (!late.length) return;
  let timer;
  await Promise.race([Promise.all(late.map((entry) => entry.ready)), new Promise((resolve) => { timer = setTimeout(resolve, most); })]);
  clearTimeout(timer);
  for (const entry of late) entry.given = true;
}

/** Every picture these frames can put in the middle of the board. */
export function picturesOf(view) {
  const names = new Set(["beast", "chips/gold", "chips/silver", ...[1, 2, 3, 4, 5, 6].map((face) => `dice/die-${face}`)]);
  for (const seat of view.lineup ?? []) names.add(seat.card);
  for (const frame of view.frames) {
    for (const seat of frame.lineup ?? []) names.add(seat.card);
    for (const racer of frame.racers ?? []) { names.add(racer.card); for (const card of racer.has ?? []) names.add(card); }
    if (frame.kind === "wildcard" && frame.art) names.add(`wildcards/${frame.art}`);
  }
  names.delete(undefined);
  return names;
}
