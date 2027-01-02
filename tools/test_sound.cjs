// The approved sounds and songs: the files themselves, when each one plays during real races, and the music of a match.
// The browser plays into its own audio clock here; nobody listens, so this is no substitute for a real device.
// Run against the running game: node tools/test_sound.cjs http://localhost:8000 chromium
// The Beast and the trips need tools/scene_server.py (BEAST=1 TRIPS=1): node tools/test_sound.cjs http://localhost:8001 chromium beast
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const [address, browserName = "chromium", scene = ""] = process.argv.slice(2);
const count = (list, id) => list.filter((each) => each.effect === id).length;

/** Which frames the game plays as one moment (the same rule it uses itself). A question in the middle of one splits it:
    `asked` holds how many frames there were each time the game stopped to ask. Runs in the page. */
async function groupsOf([frames, asked]) {
  const { cueEnd } = await import("/cues.js");
  const groups = {};
  for (let at = 0; at < frames.length;) {
    const stop = Math.min(...asked.filter((count) => count > frames[at].seq), Infinity);
    const end = cueEnd(frames.filter((frame) => frame.seq < stop), at), part = frames.slice(at, end);
    groups[at] = { end, power: part.some((frame) => frame.kind === "power") || part.some((frame) => ["move", "warp", "trip"].includes(frame.kind) && frame.by != null) };
    at = end;
  }
  return groups;
}
/** What a race's frames say should be heard, worked out apart from the game's own code. */
function expected(frames, groups) {
  const sum = { hop: 0, land: 0, "pushed-back": 0, power: 0, portal: 0, "beast-step": 0, finish: 0, "last-round": 0, costume: 0, "race-start": 0, "crossed-out": 0, showdown: 0, star: 0, surprise: 0, "get-up": 0 };
  let before = [];
  for (let at = 0; at < frames.length; at += 1) {
    const frame = frames[at];
    // A power and everything it did are one moment on screen: one power sound, one set of steps however many move.
    const { end, power } = groups[at] ?? { end: at + 1 };
    if (power) {
      const after = frames[end - 1].racers, part = frames.slice(at, end);
      const moves = after.map((racer) => { const old = before.find((each) => each.idx === racer.idx); return { racer, by: old && racer.pos != null && old.pos != null ? racer.pos - old.pos : 0 }; }).filter(({ by }) => by);
      const warped = moves.filter(({ racer }) => part.some((each) => each.kind === "warp" && each.racer === racer.idx && each.source !== "HugeBabyPush"));
      const walked = moves.filter((move) => !warped.includes(move));
      if (part.some((each) => each.kind === "power")) sum.power += 1;
      if (warped.length) sum.portal += 1;
      if (walked.length) { sum.hop += Math.max(...walked.map(({ by }) => Math.abs(by))); sum.land += 1; }
      if (walked.some(({ by }) => by < 0)) sum["pushed-back"] += 1;
      if (after.some((racer) => { const old = before.find((each) => each.idx === racer.idx); return old && !racer.place && racer.points > old.points; })) sum.star += 1;
      if (after.some((racer) => racer.pos != null && !racer.tripped && before.find((each) => each.idx === racer.idx)?.tripped)) sum["get-up"] += 1;
      before = after;
      at = end - 1;
      continue;
    }
    const was = (racer) => before.find((each) => each.idx === racer.idx);
    const moved = (racer) => was(racer) && racer.pos != null && was(racer).pos != null && racer.pos !== was(racer).pos;
    const mover = frame.racers.find((racer) => racer.idx === frame.racer);
    if (frame.kind === "move" && mover && moved(mover)) {
      sum.hop += Math.abs(mover.pos - was(mover).pos); sum.land += 1;
      if (mover.pos < was(mover).pos) sum["pushed-back"] += 1;
    }
    if (frame.kind === "warp" && frame.racers.some(moved)) sum.portal += 1;
    if (frame.kind === "beast") { sum["beast-step"] += frame.to - frame.from; continue; }
    if (frame.kind === "dice") { if (frame.discard || frame.more) sum["crossed-out"] += 1; if (frame.showdown) sum.showdown += 1; continue; }
    if (frame.kind !== "wildcard") {
      if (frame.kind !== "trade" && frame.racers.some((racer) => was(racer) && !racer.place && racer.points > was(racer).points)) sum.star += 1;
      if (frame.racers.some((racer) => was(racer)?.tripped && !racer.tripped && racer.pos != null)) sum["get-up"] += 1;
    }
    const named = { power: "power", finish: "finish", countdown: "last-round", recast: "costume", start: "race-start", wildcard: "surprise" }[frame.kind];
    if (named) sum[named] += 1;
    before = frame.racers;
  }
  return sum;
}

async function open(browser, settings, prepare) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.errors = [];
  page.on("pageerror", (error) => page.errors.push(error.message));
  page.asked = [];
  page.on("request", (request) => { if (request.url().includes("/assets/audio/")) page.asked.push(request.url().split("/assets/audio/")[1]); });
  await page.addInitScript((values) => {
    window.rollandtrollHeard = [];
    for (const [key, value] of Object.entries(values)) if (localStorage.getItem(`rollandtroll-${key}`) == null) localStorage.setItem(`rollandtroll-${key}`, value);
  }, { draft: "off", speed: "fast", opponents: "4", tracks: "second", ...settings });
  if (prepare) await page.addInitScript(prepare);
  await page.goto(address);
  await page.locator('[data-action="enter"]').press("Enter", { timeout: 120000 });
  await page.waitForSelector('[data-action="start"]');
  return page;
}
const heard = (page) => page.evaluate(() => window.rollandtrollHeard);
const hears = (page, song) => page.waitForFunction((name) => window.rollandtrollHeard.some((each) => each.music === name), song, { timeout: 20000 });

/** Plays one race and compares every sound with what the race's frames ask for. */
async function race(browser, before = 0) {
  const page = await open(browser, { sound: "on", music: "off" });
  const frames = new Map(), asked = new Set();
  page.on("response", async (reply) => {
    if (!/\/api\/match/.test(reply.url())) return;
    const view = await reply.json().catch(() => null);
    if (view?.pending && view.race?.number === 1) asked.add(view.frameCount);
    for (const frame of view?.frames ?? []) if (view.race.number === 1) frames.set(frame.seq, frame);
  });
  await page.waitForFunction(() => performance.getEntriesByType("resource").filter((each) => each.name.includes("/effects/")).length === 47);
  await page.waitForTimeout(1500);   // unpacked, and the browser's sound is running
  await page.locator('[data-action="start"]').click();
  await page.locator("button.card.pick").first().click();
  const end = Date.now() + 240000;
  while (!await page.locator(".podium").count() && Date.now() < end) {
    await page.locator("#prompt button:enabled, .wild-choice .big-button").first().click({ timeout: 300 }).catch(() => {});
  }
  await page.waitForSelector('.podium [data-action="continue"]:visible', { timeout: 30000 });
  const shown = [...frames.values()].sort((a, b) => a.seq - b.seq);
  const sounds = await heard(page), want = expected(shown, await page.evaluate(groupsOf, [shown, [...asked]]));
  assert.deepEqual(page.errors, []);
  // For a mismatch: every frame that changed a racer's points, so the moment can be found.
  const paid = () => shown.flatMap((frame, at) => (frame.racers ?? []).filter((racer) => { const old = shown.slice(0, at).findLast((each) => each.racers)?.racers.find((each) => each.idx === racer.idx); return old && old.points !== racer.points; })
    .map((racer) => `${frame.seq} ${frame.kind} ${frame.source ?? ""} by ${frame.racer}: racer ${racer.idx} at ${racer.pos} (place ${racer.place}) now has ${racer.points}; next ${shown[at + 1]?.kind} ${shown[at + 1]?.source ?? ""} by ${shown[at + 1]?.racer}`)).join("\n");
  for (const [id, times] of Object.entries(want)) assert.equal(count(sounds, id), times, `${id}: once for each time it happens (${count(sounds, id)} heard, ${times} expected)\n${paid()}`);
  assert.ok(want.hop > 10 && want.power > 0, "the race had something to hear");
  assert.equal(count(sounds, "roll"), count(sounds, "dice-stop"), "every throw starts and stops");
  assert.equal(count(sounds, "podium"), await page.locator(".podium .stage svg").count(), "one pop for each racer on the podium");
  assert.equal(count(sounds, "grave"), await page.locator(".podium .grave").count(), "the gravestone has its own sound");
  assert.deepEqual(page.asked.filter((file) => file.startsWith("music/")), [], "no song is downloaded while music is off");
  if (scene === "beast") {
    assert.ok(want["beast-step"] > 0 && count(sounds, "trip") > 0, "the Beast ran and racers tripped");
    const gaps = (id) => sounds.filter((each) => each.effect === id).map((each, n, all) => n ? each.at - all[n - 1].at : Infinity).sort((a, b) => a - b);
    const middle = (id, most) => { const near = gaps(id).filter((gap) => gap < most); return near[Math.floor(near.length / 2)]; };
    const [racer, beast] = [middle("hop", 120), middle("beast-step", 300)];
    if (beast == null) {
      // It went one space at a time, stopping on someone at each, so there are no two steps in a row to measure: race again.
      assert.ok(before < 5, "the Beast takes two steps in a row in one of six races");
      await page.close();
      return race(browser, before + 1);
    }
    assert.ok(beast > racer * 1.7, `the Beast is slower than a racer: ${Math.round(beast)} and ${Math.round(racer)} ms a space`);
  }
  await page.close();
  return Object.fromEntries([...new Set(sounds.map((each) => each.effect))].sort().map((id) => [id, count(sounds, id)]));
}

/** The music of a match, and a browser that cannot read the songs. */
async function music(browser) {
  const page = await open(browser, { sound: "off", music: "on" });
  await page.waitForFunction(() => window.rollandtrollHeard.some((each) => each.music));
  const first = (await heard(page))[0].music;
  assert.match(first, /^menu-[123]$/);
  assert.deepEqual(page.asked, [`music/${first}-48.opus`], "only the chosen menu song is downloaded");
  await page.locator('[data-action="help"]').click();
  await page.locator('[data-action="layer-back"]').first().click();
  assert.equal((await heard(page)).length, 1, "the manual does not restart the music");

  // Every shuffle keeps the rules, and every possible match comes up.
  const deals = await page.evaluate(async () => { const { dealSongs } = await import("/music.js"); return Array.from({ length: 3000 }, () => dealSongs(4)); });
  for (const { races, party } of deals) {
    assert.equal(new Set(races.slice(0, 3)).size, 3);
    assert.ok(races.slice(0, 2).includes(races[3]));
    assert.ok(races.every((song) => /^race-[123]$/.test(song)) && /^party-[12]$/.test(party));
  }
  assert.equal(new Set(deals.map((deal) => [...deal.races, deal.party].join())).size, 24);
  const drawn = await page.evaluate(async () => {
    const { EFFECTS, draw } = await import("/soundlist.js");
    return Object.fromEntries(Object.entries(EFFECTS).map(([id, pool]) => [id, [pool, [...new Set(Array.from({ length: 200 }, () => draw(pool)))].sort()]]));
  });
  assert.equal(Object.keys(drawn).length, 34);
  for (const [id, [pool, got]] of Object.entries(drawn)) assert.deepEqual(got, pool, `${id} uses its whole pool and nothing else`);

  // A whole match, scene by scene, with the real files: what plays, what is downloaded, and the loop points.
  const match = await page.evaluate(async () => {
    const [{ createPlayer }, { SONGS }] = [await import("/music.js"), await import("/soundlist.js")];
    const context = new AudioContext(), out = context.createGain(), played = [], nodes = [];
    await context.resume();
    const make = context.createBufferSource.bind(context);
    context.createBufferSource = () => { const node = make(); nodes.push(node); return node; };
    let heard = null;
    const player = createPlayer({ sound: () => ({ context, out }), tune: { start() { played.push("tune"); heard?.(); }, stop() {} }, started: (song) => { played.push(song); heard?.(); } });
    const go = (scene) => new Promise((resolve) => { heard = resolve; player.scene({ match: "test", races: 4, ...scene }); setTimeout(resolve, 5000); });
    player.turn(true);
    for (let race = 1; race <= 4; race++) { await go({ place: "menu", race }); await go({ place: "race", race }); player.scene({ place: "race", match: "test", race, races: 4 }); }
    await go({ place: "party", race: 4 });
    const loops = nodes.map((node, n) => node.loop && node.loopStart === SONGS[played[n]].loopStart && node.loopEnd === SONGS[played[n]].loopEnd && node.buffer.numberOfChannels === 2);
    await new Promise((resolve) => setTimeout(resolve, 1300));
    player.turn(false);
    return { played, loops, kept: JSON.parse(localStorage.getItem("rollandtroll-songs"))[0] };
  });
  const [menu, ...rest] = match.played.filter((song, n) => n === 0 || !song.startsWith("menu"));
  assert.match(menu, /^menu-/);
  assert.deepEqual(rest, [...match.kept.races, match.kept.party], "the match plays the songs it was dealt, also after a reload");
  assert.equal(new Set(match.played.filter((song) => song.startsWith("menu"))).size, 1, "one menu song for the whole match");
  assert.ok(match.loops.every(Boolean), "every song loops between its own two points");
  for (const song of new Set(rest)) assert.equal(page.asked.filter((file) => file === `music/${song}-48.opus`).length, 1, `${song} is downloaded once`);

  // The loop has no gap or click where it comes round: the join sounds like the rest of the song.
  const joins = await page.evaluate(async () => {
    const { SONGS, songFile } = await import("/soundlist.js");
    const found = {};
    for (const [song, { loopStart, loopEnd }] of Object.entries(SONGS)) {
      const rate = 48000, offline = new OfflineAudioContext(2, rate * 4, rate);
      const buffer = await offline.decodeAudioData(await (await fetch(`/${songFile(song)}`)).arrayBuffer());
      const node = offline.createBufferSource();
      node.buffer = buffer; node.loop = true; node.loopStart = loopStart; node.loopEnd = loopEnd;
      node.connect(offline.destination);
      node.start(0, loopEnd - 2);
      const data = (await offline.startRendering()).getChannelData(0), at = 2 * rate;
      const jump = (from, to) => { let most = 0; for (let i = from; i < to; i++) most = Math.max(most, Math.abs(data[i] - data[i - 1])); return most; };
      const loud = (from, to) => { let sum = 0; for (let i = from; i < to; i++) sum += data[i] ** 2; return Math.sqrt(sum / (to - from)); };
      found[song] = { join: jump(at - 48, at + 48), rest: jump(1, data.length), loud: loud(at - 2400, at + 2400), around: loud(0, data.length), length: buffer.duration, mb: buffer.length * buffer.numberOfChannels * 4 / 1e6 };
    }
    return found;
  });
  for (const [song, { join, rest: most, loud, around }] of Object.entries(joins)) {
    assert.ok(join <= most, `${song}: no click at the join`);
    assert.ok(loud > around * 0.1, `${song}: no gap at the join`);
  }
  assert.deepEqual(page.errors, []);
  await page.close();

  // No Opus: the simple tune plays instead, and no other song is fetched. The effects still work.
  const old = await open(browser, { sound: "on", music: "on" }, () => {
    const real = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (bytes, good, bad) {
      if (new TextDecoder().decode(bytes.slice(0, 4)) === "OggS") { const no = new DOMException("no", "EncodingError"); bad?.(no); return Promise.reject(no); }
      return real.call(this, bytes, good, bad);
    };
  });
  await hears(old, "tune");
  // A browser can take a moment to start its sound after the first click, and effects that would come late are left out.
  let both = [];
  for (let tries = 0; tries < 20 && !count(both, "tap"); tries += 1) {
    await old.locator('[data-action="help"]').click();
    await old.locator('[data-action="layer-back"]').first().click();
    await old.waitForTimeout(250);
    both = await heard(old);
  }
  assert.ok(count(both, "tap") > 0, "effects play without the songs");
  assert.equal(old.asked.filter((file) => file.startsWith("music/")).length, 1);
  await old.close();
  return joins;
}

(async () => {
  const folder = path.join(__dirname, "..", "web", "assets", "audio");
  const sizes = (name) => fs.readdirSync(path.join(folder, name)).map((file) => fs.statSync(path.join(folder, name, file)).size);
  const [effects, songs] = [sizes("effects"), sizes("music")], total = (list) => list.reduce((sum, size) => sum + size, 0);
  assert.deepEqual([effects.length, total(effects), songs.length, total(songs)], [47, 439060, 8, 2659033], "the approved files and nothing else");
  const browser = await (browserName === "firefox" ? firefox.launch({ firefoxUserPrefs: { "media.autoplay.default": 0 } }) : chromium.launch());
  const played = await race(browser);
  const joins = scene ? null : await music(browser);
  await browser.close();
  console.log(`${browserName}: sounds passed`, JSON.stringify(played), joins ? `largest unpacked song ${Math.max(...Object.values(joins).map((each) => each.mb)).toFixed(1)} MB` : "");
})().catch((error) => { console.error(error); process.exit(1); });
