// Checks the power table (web/cues.js) against real matches played by the rules: every power the rules report has its
// own animation and sentence, all 72 racers are accounted for, and frames are gathered into moments without losing,
// repeating or mixing any. Example: node tools/test_cues.mjs [python] [matches] [file for the coverage table]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const server = join(dirname(fileURLToPath(import.meta.url)), "../server");
const [python = existsSync(join(server, ".venv/bin/python")) ? ".venv/bin/python" : "python", matches = "60", table] = process.argv.slice(2);
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.addEventListener = () => {};
const { COVERED, cueEnd, tell } = await import("../web/cues.js");
const { createNews, gathered, lastingOf } = await import("../web/lasting.js");
const { cast, owners, races } = JSON.parse(execFileSync(python, ["../tools/scenes/frames.py", matches], { cwd: server, maxBuffer: 2 ** 30 }));

// Racers whose power is not reported as a power, because something else on screen already shows it.
const SHOWN_ELSEWHERE = {
  cheatah: "sets a die in secret, and the guess is shown", mr_dice_guy: "rolls six dice, and the pick is shown", show_off: "keeps rolling in the tray",
  nepo_baby: "starts on the first corner", re_runner: "runs again as an extra racer", stunner: "its neighbors' dice show 1",
  copycat: "gathered with the new leader (copies)", egg: "gathered before the race (copies)", twin: "gathered before the race (copies)", understudy: "gathered before the race (copies)",
};
// Not powers: the plain move, what the track does, and a move called off by a power that is named on its own.
const TRACK = new Set(["System", "MoveDeltaTile", "WarpTile", "Board"]);

const families = {};
for (const [source, card] of Object.entries(owners)) {
  if (TRACK.has(source)) continue;
  assert.ok(COVERED[source], `${source} (${cast[card]?.name ?? "shared"}) has a moment of its own`);
  if (card) (families[card] ??= new Set()).add(COVERED[source]);
}
for (const [card, { name }] of Object.entries(cast)) assert.ok(families[card] || SHOWN_ELSEWHERE[card], `${name}'s power is shown somewhere`);
assert.equal(Object.keys(cast).length, 72);

let moments = 0, named = 0;
for (const { frames } of races) {
  let covered = 0;
  for (let at = 0; at < frames.length;) {
    const end = cueEnd(frames, at), part = frames.slice(at, end);
    assert.ok(end > at && end <= frames.length, "a moment always goes forward");
    covered += part.length;
    const powers = part.filter((frame) => frame.kind === "power");
    assert.ok(new Set(powers.map((frame) => `${frame.source}:${frame.racer}`)).size <= 1, `one moment, one power: ${JSON.stringify(part.map(({ kind, source, racer }) => [kind, source, racer]))}`);
    if (part.length > 1) assert.ok(!part.some((frame) => ["turn", "roll", "finish", "race_over", "wildcard", "start"].includes(frame.kind)), "a moment never swallows a turn, a roll or a finish");
    if (powers.length) named += 1;
    moments += 1;
    at = end;
  }
  assert.equal(covered, frames.length, "every frame is in exactly one moment");
}
assert.ok(named > 1000, "there was something to check");

// What lasts is always told: who has whose power, in the card's own words and until when; who lost one; who tripped.
let told = 0, silent = 0;
for (const { frames } of races) {
  const news = createNews();
  let before = null;
  for (const frame of frames) {
    if (!frame.racers) continue;
    const { racers } = frame, ctx = { cast, name: (idx) => cast[racers.find((racer) => racer.idx === idx).card].name };
    const lines = news.tell(racers, ctx);
    for (const racer of racers) {
      const was = before?.find((each) => each.idx === racer.idx), held = lastingOf(racers, racer, ctx), name = ctx.name(racer.idx);
      for (const { title, text, until } of [...held, ...gathered(lines)]) assert.ok(!/undefined|null|NaN/.test(`${title}${text}${until}`), `${title} ${text} ${until}`);
      if (racer.out || racer.place) { assert.equal(held.length, 0); continue; }
      if (racer.muted) { silent += 1; assert.equal(racer.has.length, 0, "a racer without its power has no other one either"); assert.equal(held[0].key, "muted"); }
      for (const card of racer.has) {
        const line = held.find((each) => each.key === `has:${card}`);
        assert.ok(line.title.includes(cast[card].power) && line.text.includes(cast[card].summary) && line.until, `${name} has ${card}`);
        if (was?.card === racer.card && !was.has.includes(card) && !was.muted) { told += 1; assert.ok(lines.some((each) => each.key === `has:${card}`), `${name} getting ${card} is news`); }
      }
      if (racer.tripped && !was?.tripped) assert.ok(lines.some((each) => each.key === "trip" && each.title.includes(name)), `${name}'s trip is news`);
    }
    before = racers;
  }
}
assert.ok(told > 20 && silent > 20, `there was something to tell: ${told} powers, ${silent} times none`);
// A power that changed nothing still says something.
const nothing = { actor: "Somebody", power: "Something", moves: [], warps: [], trips: [], outs: [], points: [], affected: [], rivals: 3, length: 30 };
assert.match(tell("NoSuchPower", nothing), /Somebody uses Something/);

if (table) writeFileSync(table, `| Racer | Power | How it is shown |\n| --- | --- | --- |\n${Object.entries(cast).sort(([, one], [, two]) => one.name.localeCompare(two.name)).map(([card, { name, power }]) => `| ${name} | ${power} | ${[...families[card] ?? [], SHOWN_ELSEWHERE[card]].filter(Boolean).join(", ")} |`).join("\n")}\n`);
console.log(`cues: ${races.length} races, ${moments} moments, ${named} powers, all 72 racers covered`);
