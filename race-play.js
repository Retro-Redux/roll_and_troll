import { boardSize, centre, markSpace, PLAYER_COLORS, shout, tumble } from "./board.js";
import { act, actSpots, actWords, award, centerAnimated, clearAct, confetti, duet, flyPoint, meet, revealDetail, scorePop } from "./center.js";
import { amount, ARCADE, CARTOON, cueOf, HYBRID, listed, movesText, outText, POINT_POWERS, pointsOf, signedMove, spaceName, spaces, tell } from "./cues.js";
import { animate, pop, reduced, speed, timeline } from "./motion.js";
import { burst, contact, hop, powerOnBoard, risePoint, spotsOf, swap, warp } from "./moves.js";
import { PORTRAIT_COLOURS } from "./palette.js";
import { cameo, flashPower, onStage } from "./stage.js";

// Plays what the rules already decided: steps, warps, powers and points, on the board, in the center and at the scores.
// It is handed the game's own state and the few things only app.js can do; it never works out a result itself.

const has = (racer) => racer?.has ?? [];
export function createPlay({ state, say, tellLasting, draw, addLog, cue, wait, seatOf, renderLineup, personalNote, closeTray, total, esc }) {
  const board = () => document.querySelector("#app .board");
  const cardOf = (view, idx) => seatOf(view, idx)?.card;
  const nameOf = (view, idx) => seatOf(view, idx)?.name ?? "Someone";
  const who = (view, idx) => { const seat = seatOf(view, idx); return seat ? `${seat.player} · ${seat.name}` : ""; };
  const find = (racers, idx) => racers.find((racer) => racer.idx === idx);
  const later = (ms, run) => { const svg = board(); if (reduced.matches) return wait(ms).then(() => { if (svg?.isConnected) run(); }); return svg ? timeline(svg, ms, () => {}).then(() => { if (svg.isConnected) run(); }) : Promise.resolve(); };
  const length = (view) => view.race.length;
  /** The same racers with the points they were last seen with, for the moments before a score is revealed. */
  const unscored = (racers, before) => racers.map((racer) => ({ ...racer, points: find(before, racer.idx)?.points ?? racer.points }));
  const changes = (before, after) => after.map((racer) => ({ idx: racer.idx, by: racer.points - (find(before, racer.idx)?.points ?? racer.points) })).filter(({ by }) => by);
  const shake = () => animate(board()?.closest(".board-wrap"), { transform: ["none", "translate(-6px,3px)", "translate(5px,-3px)", "translate(-3px,1px)", "none"] }, 285);
  const pulse = (idx, kind = "touched") => {
    const row = document.querySelector(`#lineup .seat[data-idx="${idx}"]`);
    if (!row) return;
    row.classList.add(kind);
    later(850, () => row.classList.remove(kind));
  };

  /** What happens where pieces meet: on passing, on landing beside one, or in a crowd. */
  function company(view, before, mover, position) {
    return before.filter((racer) => racer.idx !== mover && racer.pos === position && !racer.out && position > 0 && position < length(view));
  }

  // --- steps ---------------------------------------------------------------------------------------
  /** A racer's own move, or one a marked space gives: the headline, then hop by hop to the end. */
  async function playMove(view, frame, before) {
    const svg = board(), racer = find(frame.racers, frame.racer), from = find(before, frame.racer);
    const distance = racer.pos - from.pos, way = Math.sign(distance), name = nameOf(view, frame.racer), card = cardOf(view, frame.racer);
    const arrow = frame.source === "MoveDeltaTile";
    closeTray();
    if (arrow) {
      act({ upper: who(view, frame.racer), headline: way > 0 ? "Forward arrow" : "Back arrow", first: card,
        detail: way > 0 ? `${name} moves forward ${amount(distance)} extra ${distance === 1 ? "space" : "spaces"}.` : `${name} moves back ${spaces(distance)}.` });
      tileTurns(svg, from.pos, { transform: ["scale(1)", "scale(1.45)", "scale(1)"] });
      cue(view, way < 0 ? "pushed-back" : "hop");
      if (way < 0) cue(view, "hop");
      for (let hops = 1; hops < Math.abs(distance); hops += 1) later((450 / Math.abs(distance)) * hops, () => cue(view, "hop"));
      draw(view, unscored(frame.racers, before), state.turn);
      await hop(svg, before, frame.racers, length(view), frame.racer, { lift: 24, ms: 450, beast: state.beastAt });
      cue(view, "land");
      const near = company(view, before, frame.racer, racer.pos);
      if (near.length) contact(svg, near.length > 1 ? "crowd" : "land", [centre(racer.pos)], { style: near.length > 1 ? HYBRID : CARTOON, center: false });
      await wait(near.length ? 300 : 200);
      return;
    }
    act({ upper: who(view, frame.racer), headline: `${way > 0 ? "Move" : "Back"} ${Math.abs(distance)} ${Math.abs(distance) === 1 ? "space" : "spaces"}`, detail: movesText([{ name, by: distance }]), first: card });
    // Show where the piece will land, then hop it there space by space.
    markSpace(svg, racer.pos);
    await wait(220);
    if (way < 0) cue(view, "pushed-back");
    const counting = state.roll?.racer === frame.racer;
    let here = before, told = false;
    for (let position = from.pos + way; ; position += way) {
      const last = position === racer.pos;
      if (counting) { state.roll.left = Math.max(0, state.roll.left - 1); state.roll.text = String(state.roll.left); }
      if (counting && last) state.roll = null;
      const next = here.map((entry) => (entry.idx === frame.racer ? { ...entry, pos: position } : entry));
      draw(view, next, frame.racer);
      const near = company(view, before, frame.racer, position);
      cue(view, "hop");
      if (near.length && last) told = shareSpace(view, frame.racer, near, position);
      await Promise.all([hop(svg, here, next, length(view), frame.racer, { lift: last ? 29 : 18, beast: state.beastAt }), reduced.matches ? wait(190) : null]);
      if (near.length) {
        contact(svg, !last ? "pass" : near.length > 1 ? "crowd" : "land", [centre(position)], { style: last && near.length > 1 ? HYBRID : CARTOON, center: last && told });
      }
      here = next;
      if (last) break;
    }
    cue(view, "land");
    markSpace(svg, null);
    if (told) await wait(420);
  }
  /** Landing where others stand: the center shows who shares the space. */
  function shareSpace(view, idx, near, position) {
    const crowd = near.length > 1, name = nameOf(view, idx);
    if (!act({ upper: who(view, idx), headline: crowd ? "Make room!" : "Sharing a space", first: cardOf(view, idx),
      detail: crowd ? `${name} joins the crowd on space ${position}.` : `${name} shares a space with ${nameOf(view, near[0].idx)}.` })) return false;
    duet({ first: cardOf(view, idx), kind: "contactMove", ...crewOf(view, near.map((racer) => racer.idx)) });
    meet(false);
    return true;
  }
  const crewOf = (view, racers) => (racers.length > 1 ? { group: racers.map((idx) => cardOf(view, idx)) } : { second: racers.length ? cardOf(view, racers[0]) : null });

  /** The drawing on a marked space turns or jumps as it does its work. */
  function tileTurns(svg, position, frames) {
    const [x, y] = centre(position);
    for (const art of svg.querySelectorAll(".tile-layer image")) {
      const box = art.getBBox(), own = art.getCTM(), outer = svg.getCTM();
      if (!own || !outer) continue;
      const at = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(own).matrixTransform(outer.inverse());
      if (Math.hypot(at.x - x, at.y - y) > 20) continue;
      art.style.transformBox = "fill-box"; art.style.transformOrigin = "center";
      return animate(art, frames, 450);
    }
  }

  /** A portal, or a warp no racer's power caused (a surprise card). */
  async function playWarp(view, frame, before) {
    const svg = board(), name = nameOf(view, frame.racer);
    const moved = frame.racers.filter((racer) => racer.pos != null && find(before, racer.idx)?.pos != null && find(before, racer.idx).pos !== racer.pos);
    if (!moved.length) return;
    const portal = frame.source === "WarpTile", first = find(before, frame.racer) ?? find(before, moved[0].idx);
    const to = find(frame.racers, first.idx);
    act({ upper: who(view, first.idx), headline: portal ? "Portal" : "Warp", first: cardOf(view, first.idx),
      detail: moved.length > 1 ? `${moved.length === frame.racers.filter((racer) => racer.pos != null).length ? "Everyone" : amountNames(view, moved)} warps.`
        : portal ? `${name} enters on space ${first.pos} and exits on space ${to.pos}.` : `${name} warps from ${spaceName(first.pos, length(view))} to ${spaceName(to.pos, length(view))}.` });
    duet({ first: cardOf(view, first.idx), kind: "warp", ms: 810 });
    if (portal) tileTurns(svg, first.pos, { transform: ["rotate(0)", "rotate(540deg)", "rotate(720deg)"] });
    cue(view, "portal");
    draw(view, unscored(frame.racers, before), state.turn);
    const ms = portal ? 450 : 600;
    await Promise.all([...moved.map((racer) => warp(svg, before, frame.racers, length(view), racer.idx, { ms, beast: state.beastAt })), wait(centerAnimated() ? 810 : ms)]);
  }
  const amountNames = (view, racers) => racers.map((racer) => nameOf(view, racer.idx)).join(" and ");

  // --- points --------------------------------------------------------------------------------------
  /** The numbers jump once, at the moment the chip arrives: over the pieces and at the scores together. */
  function reveal(view, after, scored) {
    const svg = board();
    state.shown = after;
    renderLineup(view);
    revealDetail();
    for (const { idx, by } of scored) { scorePop(idx, by); if (svg) risePoint(svg, idx, by); }
  }
  /** Points that no power or finish explains: a star on the track, or points gained or lost some other way. */
  async function playPoints(view, before, after, star) {
    const scored = changes(before, after);
    if (!scored.length) return;
    // The Encore card: the top two hand their prizes back and race again, so nothing was lost.
    const again = before.filter((racer) => racer.place && !find(after, racer.idx)?.place).sort((one, two) => one.place - two.place);
    if (again.length) {
      act({ upper: "Surprise card", first: cardOf(view, again[0].idx), headline: "Encore!", detail: `${listed(again.map((racer) => nameOf(view, racer.idx)))} race again for both prizes.` });
      if (again[1]) duet({ first: cardOf(view, again[0].idx), second: cardOf(view, again[1].idx), kind: "duel", symbol: "" });
      reveal(view, after, []);
      return wait(1300);
    }
    const up = scored.filter(({ by }) => by > 0), down = scored.filter(({ by }) => by < 0);
    if (up.length) cue(view, "star");
    const { idx, by } = up[0] ?? down[0], name = nameOf(view, idx);
    const now = total(view, idx, after);
    act({ upper: who(view, idx), first: cardOf(view, idx), later: true,
      headline: star ? `A star for ${name}!` : by > 0 ? "Power bonus!" : by === -1 ? "Lost a point!" : `Lost ${amount(by)} points!`,
      detail: star ? `${name} earns ${pointsOf(by)}.` : by > 0 ? `${name} earns ${pointsOf(by, "bonus ")}.` : `${name} now has ${pointsOf(now)}.` });
    duet({ first: cardOf(view, idx), kind: by > 0 ? "gain" : "loss", symbol: signedMove(by), ms: 690 });
    state.shown = unscored(after, before);
    draw(view, state.shown, state.turn);
    await fly(view, scored);
    reveal(view, after, scored);
    await wait(420);
  }
  /** On a phone a point leaves the piece for the scores under the board, or is tossed into the infield. */
  async function fly(view, scored) {
    const wrap = document.querySelector(".board-wrap");
    const phone = wrap?.classList.contains("tall");
    const piece = (idx) => document.querySelector(`.pieces .piece[data-idx="${idx}"] .piece-ring`);
    const flights = phone && !reduced.matches ? scored.map(({ idx, by }) => flyPoint(piece(idx), by > 0 ? document.querySelector(`#lineup .seat[data-idx="${idx}"] .pts`) : document.querySelector(".act-center") ?? document.querySelector(".infield-ui"), Math.abs(by))) : [];
    await Promise.all([...flights, wait(550)]);
  }

  // --- the finish ----------------------------------------------------------------------------------
  async function playFinish(view, frame, before) {
    const scored = changes(before, frame.racers).filter(({ idx }) => idx === frame.racer), won = scored.find(({ idx }) => idx === frame.racer);
    const name = nameOf(view, frame.racer), shared = !won && state.bothPrizes, value = won?.by ?? (shared ? 0 : view.race.rewards[frame.place - 1]);
    cue(view, "finish");
    const shown = act({ upper: who(view, frame.racer), headline: `${name} finishes ${frame.place === 1 ? "1st" : "2nd"}!`, first: cardOf(view, frame.racer),
      detail: !shared ? `${name} earns ${pointsOf(value)} for finishing ${frame.place === 1 ? "first" : "second"}.` : `The winner takes both prizes.` });
    state.shown = unscored(frame.racers, before);
    draw(view, state.shown, state.turn);
    animate(board(), { transform: ["none", "translateX(4px)", "translateX(-4px)", "none"] }, 350);
    confetti(PLAYER_COLORS);
    if (shown && !shared) await award(cardOf(view, frame.racer), frame.place, value);
    else await wait(780);
    reveal(view, frame.racers, scored);
    await wait(shown ? 620 : 300);
  }

  // --- powers --------------------------------------------------------------------------------------
  /** Everything the sentence and the pictures need, gathered from the frames of one moment. */
  function gather(view, frames, before, rest) {
    const results = frames.filter((frame) => ["move", "warp", "trip"].includes(frame.kind));
    const named = frames.find((frame) => frame.kind === "power") ?? null;
    const source = named?.source ?? results[0].source, actor = named?.racer ?? results[0].by;
    const after = frames.at(-1).racers, spec = cueOf(source);
    const moved = [], warped = [], tripped = [], outs = [];
    for (const racer of after) {
      const was = find(before, racer.idx);
      if (!was) continue;
      const jump = racer.pos != null && was.pos != null && racer.pos !== was.pos;
      const byWarp = results.some((frame) => frame.kind === "warp" && frame.racer === racer.idx) && !spec.push;
      if (jump) (byWarp ? warped : moved).push({ idx: racer.idx, name: nameOf(view, racer.idx), by: racer.pos - was.pos, from: was.pos, to: racer.pos });
      if (racer.tripped && !was.tripped) tripped.push(racer.idx);
      if (racer.out && !was.out) outs.push(racer.idx);
    }
    // The roll a power changes is the next one shown; nobody has moved for it yet.
    const roll = rest.slice(0, 12).find((frame) => frame.kind === "roll" || frame.kind === "turn");
    const main = roll?.kind === "roll" ? roll : null;
    const roller = spec.aim === "roller" ? main?.racer ?? state.turn : source === "ScoochStep" ? null : state.turn;
    const mod = spec.aim === "roller" && main ? (main.mods ?? []).filter((entry) => entry.by === actor).reduce((sum, entry) => sum + entry.delta, 0) : 0;
    const gained = has(find(after, actor)).find((card) => !has(find(before, actor)).includes(card))
      ?? (source === "MushGlobsterMash" ? has(find(after, actor)).at(-1) : undefined);   // the card can be there a frame early
    const scored = changes(before, after);
    const steed = [before, after].map((racers) => racers.find((racer) => racer.steed)?.idx);
    const pair = source && warped.length === 2 && warped[0].from === warped[1].to && warped[1].from === warped[0].to ? warped : null;
    let affected = [...new Set([...moved, ...warped].map(({ idx }) => idx).concat(tripped, outs))].filter((idx) => idx !== actor);
    if (spec.aim === "roller") affected = roller != null && roller !== actor ? [roller] : [];
    else if (!affected.length && named?.target != null && named.target !== actor && !["alone", "again", "stumble", "follow", "shadow", "cut"].includes(spec.family)) affected = [named.target];
    const about = { HogKnightHog: steed[1] != null && steed[0] != null && steed[0] !== steed[1] };
    const facts = {
      actor: nameOf(view, actor), target: named?.target != null ? nameOf(view, named.target) : null, affected: affected.map((idx) => nameOf(view, idx)),
      rivals: before.filter((racer) => racer.idx !== actor && racer.pos != null && !racer.place && !racer.out).length, length: length(view),
      moves: moved, warps: warped, swapped: pair?.map(({ name }) => name) ?? null, trips: tripped.map((idx) => nameOf(view, idx)), outs: outs.map((idx) => nameOf(view, idx)),
      points: scored.map(({ idx, by }) => ({ name: nameOf(view, idx), by })), roller: roller != null ? nameOf(view, roller) : null, mod, move: main?.move ?? state.rolled?.move ?? 0,
      rolled: state.rolled?.die ?? null, newRoll: state.reroll?.now ?? null, rerolled: state.reroll ? nameOf(view, state.reroll.racer) : null, gained: gained ? state.cast[gained] : null,
      mover: state.lastMover != null && state.lastMover !== actor ? nameOf(view, state.lastMover) : null, lastTurn: state.turn != null ? nameOf(view, state.turn) : null,
      cause: state.lastUse && state.lastUse.idx !== actor ? state.lastUse : null,
      rider: about.HogKnightHog && source === "HogKnightHog" ? nameOf(view, steed[1]) : null, unseated: about.HogKnightHog ? nameOf(view, steed[0]) : null,
    };
    return { results, named, source, actor, after, spec, moved, warped, tripped, outs, roller, mod, gained, scored, pair, affected, facts, main };
  }

  /** The family a power that can do several things turns into, from what it did this time. */
  function familyOf(c) {
    const { spec, moved, warped, actor, tripped } = c;
    if (c.pair) return "swap";
    if (spec.family === "pay") return c.scored.length ? "pay" : "trip";
    if (spec.fixed || !["plain", "boost"].includes(spec.family) || spec.aim === "roller") return spec.family;
    const others = (list) => list.some((entry) => entry.idx !== actor);
    if (others(warped)) return "pull";
    if (warped.length) return "warp";
    if (moved.some((entry) => entry.idx !== actor && entry.by < 0)) return "shove";
    if (moved.length) return "boost";
    if (tripped.length) return tripped.includes(actor) ? "stumble" : "trip";
    return spec.family === "plain" ? "alone" : spec.family;
  }

  /** One power, whole: who used it, on whom, what came of it. About 850 ms, however many racers it touches. */
  async function playCue(view, frames, rest) {
    const svg = board(), before = state.shown, c = gather(view, frames, before, rest);
    const { actor, affected, after, spec, named, source } = c;
    const family = familyOf(c), name = nameOf(view, actor), card = cardOf(view, actor);
    const from = named?.card ?? c.results[0]?.card;   // no card is null, and "null" is a racer
    const power = state.cast[from || card]?.power ?? "";
    const text = named?.text ?? `${seatOf(view, actor)?.long ?? name} uses ${power}.`;
    const sentence = tell(source, { ...c.facts, power, traded: frames.find((frame) => frame.kind === "trade")?.text }, text);
    const key = `${actor}:${from || card}`, quiet = !c.results.length && !c.scored.length && !c.outs.length && !c.gained;
    if (quiet && state.lastPower?.key === key) { if (state.lastPower.source === source) await repeat(view, frames, text); else cue(view, "power"); return; }
    state.lastPower = { key, source, count: 1 };
    if (c.moved.length || c.warped.length) closeTray();
    // The rules' own line and the sentence, unless one of them already says all of it.
    const same = text.replace(/ ([1-6])\.$/, (_, face) => ` ${amount(Number(face))}.`) === sentence;
    const both = same ? text : sentence.startsWith(`${text.replace(/\.$/, "")},`) ? sentence : `${text} ${sentence}`;
    state.lastPower.told = both;
    if (named) { addLog(both); personalNote(view, named); cue(view, "power"); }
    say(`<p class="status power">${esc(both)}</p>`);
    tellLasting(view, after);
    // In the center
    const pay = family === "pay" && affected.length;
    const gains = c.scored.find(({ idx }) => idx === actor)?.by ?? 0;
    const starred = starShare(view, source, before, after, gains);
    const shown = act(pay ? { upper: who(view, affected[0]), headline: `Pay ${name}`, detail: sentence, first: cardOf(view, affected[0]), later: true }
      : { upper: `${name} uses`, headline: power, detail: sentence, first: card, later: family === "gain" });
    const amounts = new Map();
    if (c.mod) amounts.set(c.roller, signedMove(c.mod));
    else if (["boost", "follow", "shadow"].includes(family)) for (const { idx, by } of c.moved) amounts.set(idx, signedMove(by));
    if (shown) picture(view, c, family, { card, amounts, pay, gains: gains - starred });
    else if (onStage()?.kind === "racer" && onStage().idx === actor) flashPower();
    else { const seat = seatOf(view, actor); if (seat) cameo({ ...seat, power }, 2200 * speed()); }
    pulse(actor, "pulse");
    for (const idx of affected) pulse(idx);
    // On the board
    const mid = unscored(after, before).map((racer) => ({ ...racer, tripped: find(before, racer.idx).tripped, out: find(before, racer.idx).out, beast: find(before, racer.idx).beast, steed: find(before, racer.idx).steed, pos: racer.out ? find(before, racer.idx).pos : racer.pos }));
    sounds(view, c, family);
    if (svg) {
      draw(view, mid, state.turn);
      contacts(view, c, family, svg, before);
      const whole = wait(shown || named ? 850 : 600);
      if (reduced.matches) await whole;
      else if (c.pair) await Promise.all([whole, swap(svg, before, mid, length(view), actor, c.pair.find(({ idx }) => idx !== actor)?.idx ?? c.pair[1].idx, { beast: state.beastAt })]);
      else if (family === "warp" && c.warped.length) await Promise.all([whole, ...c.warped.map(({ idx }) => warp(svg, before, mid, length(view), idx, { beast: state.beastAt }))]);
      else await Promise.all([whole, powerOnBoard(svg, before, mid, length(view), { kind: family === "pay" || family === "gain" ? "none" : family, look: spec.look, actor, affected: family === "boost" ? [...new Set([...affected, ...c.moved.map(({ idx }) => idx)])].concat(c.mod && !affected.length ? [c.roller] : []) : affected,
        amounts, beast: state.beastAt, straight: c.warped.map(({ idx }) => idx), word: family === "cut" ? "NEXT!" : family === "again" ? "AGAIN!" : "" })]);
    }
    if (c.scored.length) {
      if (pay) await flyPoint(document.querySelector(`#lineup .seat[data-idx="${affected[0]}"] .pts`), document.querySelector(`#lineup .seat[data-idx="${actor}"] .pts`), 1, true);
      if (c.scored.some(({ by }) => by > 0)) cue(view, "star");
      reveal(view, mid.map((racer) => ({ ...racer, points: find(after, racer.idx).points })), c.scored);
      await wait(300);
    }
    state.shown = mid.map((racer) => ({ ...racer, points: find(after, racer.idx).points }));
    const mover = c.moved.at(-1) ?? c.warped.at(-1);
    if (mover) state.lastMover = mover.idx;
    if (named) state.lastUse = { idx: actor, name, power };
    return { trips: family === "trip" ? c.tripped : [] };
  }
  /** A racer that stood on a star in the same instant as its power paid out: the star's share is told apart. */
  function starShare(view, source, before, after, gains) { return POINT_POWERS[source] && gains > POINT_POWERS[source] ? gains - POINT_POWERS[source] : 0; }

  async function repeat(view, frames, text) {
    // The same power again straight away is folded into the caption already showing.
    state.lastPower.count += 1;
    cue(view, "power", true);
    if (onStage()?.kind === "racer" && onStage().idx === frames[0].racer) flashPower();
    // A line that said what happened keeps saying it: a count in its place would lose that.
    const told = state.lastPower.told, line = told && told !== text ? told : `${text.replace(/\.$/, "")} ×${state.lastPower.count}.`;
    say(`<p class="status power">${esc(line)}</p>`);
    const latest = document.querySelector("#log p.latest:not(.note)");
    if (latest) { state.log[0] = line; latest.textContent = line; }
    await wait(160);
  }

  function picture(view, c, family, { card, amounts, pay, gains }) {
    const { spec, affected, facts } = c, crew = crewOf(view, affected), symbol = [...amounts.values()][0] ?? "";
    const pairCard = c.pair ? cardOf(view, c.pair.find(({ idx }) => idx !== c.actor)?.idx ?? c.pair[1].idx) : null;
    const mover = state.lastMover != null && state.lastMover !== c.actor ? cardOf(view, state.lastMover) : null;
    const turn = state.turn != null && state.turn !== c.actor ? cardOf(view, state.turn) : null;
    if (pay) return duet({ first: cardOf(view, affected[0]), second: card, kind: "pay", symbol: "1", ms: 690 });
    if (family === "gain") return duet({ first: card, kind: "gain", symbol: signedMove(gains || 1), ms: 690 });
    if (family === "trade") return duet({ first: card, second: cardOf(view, c.named?.target), kind: "swap", ms: 600 });
    if (family === "swap") return duet({ first: card, second: pairCard, kind: "swap", ms: 600 });
    if (family === "warp") return duet({ first: card, kind: "warp", ms: 810 });
    if (family === "copy") return duet({ first: card, second: c.gained ?? crew.second, kind: "copy", look: spec.look });
    if (family === "dice") {
      const old = spec.die ?? state.reroll?.old ?? state.rolled?.die ?? 6, now = spec.die ? null : state.reroll?.now;
      const die = duet({ first: card, second: `/dice/die-${old}`, kind: "dice", look: spec.look });
      if (now && die) later(440, () => { die.src = `assets/dice/die-${now}.webp`; });
      return die;
    }
    if (family === "shadow" || family === "cut" || family === "follow") {
      const second = family === "shadow" ? (facts.cause ? cardOf(view, facts.cause.idx) : mover) : family === "cut" ? turn : (c.source === "InchwormCreep" || c.source === "LackeyLoyalty" || c.source === "HecklerHeckle" || c.source === "NemesisGrudgeMatch" ? turn : mover);
      return duet({ first: card, second, kind: second ? family : "boost", symbol: family === "shadow" || !second ? symbol : "" });
    }
    if (family === "stumble") return duet({ first: card, kind: "stumble", ms: 600 });
    if (family === "alone" || family === "again") return duet({ first: card, kind: "win", ms: 620 });
    return duet({ first: card, ...crew, kind: family, look: spec.look, symbol: family === "boost" ? symbol : "" });
  }

  /** What flies off, once, at the moment the racers meet. */
  function contacts(view, c, family, svg, before) {
    const { spec, actor, affected } = c, field = (racers) => spotsOf(svg, racers);
    const at = (ms, run) => later(ms, run);
    if (family === "shove") { at(170, shake); at(245, () => contact(svg, "shove", field(affected), { style: CARTOON })); return; }
    if (family === "pull" && spec.look !== "fire") { const crowd = affected.length > 1; at(crowd ? 680 : 655, () => contact(svg, crowd ? "crowd" : "pull", field([actor]), { style: spec.style ?? HYBRID, shift: spec.shift ?? 0 })); return; }
    if (family === "trip") {
      at(120, () => { cue(view, "trip"); for (const idx of c.tripped) { shout(svg, idx, "OOPS!", 0.72 * speed()); tumble(svg, idx, 0.95 * speed()); } });
      at(190, () => contact(svg, "trip", field(c.tripped), { style: CARTOON }));
      return;
    }
    if (family === "swap" && !c.pair) return;   // the swap was called off or changed nothing
    if (family === "swap") { const tones = c.pair.map(({ idx }) => PORTRAIT_COLOURS[cardOf(view, idx)]); at(590, () => contact(svg, "swap", c.pair.map(({ to }) => centre(to)), { style: ARCADE, tones })); return; }
    const landed = { pull: 425, slow: spec.look === "static" ? 0 : 290, boost: 270, follow: 350, shadow: 350, copy: 605 }[family];
    if (!landed) return;
    const touched = family === "pull" || family === "slow" ? affected : family === "boost" && affected.length ? affected : [actor];
    at(landed, () => {
      const style = family === "pull" || family === "slow" ? CARTOON : HYBRID;
      burst(svg, touched, style, spec.tone);
      const spots = actSpots(), chosen = touched[0] === actor ? spots.slice(0, 1) : spots.slice(1);
      const unit = boardSize()[0] / (svg.closest(".board-wrap")?.clientWidth || 1);
      for (const [x, y, width] of chosen) contact(svg, "land", [[x * unit, y * unit]], { style, tones: spec.tone ? [spec.tone] : null, center: false, size: width * 0.86 });
    });
  }

  function sounds(view, c, family) {
    if (c.warped.length && family !== "pull") cue(view, "portal");
    else if (c.warped.length) later(300, () => cue(view, "portal"));
    if (!c.moved.length) return;
    if (c.moved.some(({ by }) => by < 0)) cue(view, "pushed-back");
    const most = Math.max(...c.moved.map(({ by }) => Math.abs(by)));
    for (let at = 0; at < most; at += 1) later(130 + (585 / most) * at, () => cue(view, "hop"));
    later(715, () => cue(view, "land"));
  }

  /** A racer that holds a new power without having used one: Mirror with a new leader, or a choice made before the race. */
  async function playCopies(view, before, after, except = null) {
    const known = { mush: "MushGlobsterMash", copycat: "CopyLead", egg: "EggCopy", twin: "TwinCopy", understudy: "UnderstudyMethod" };
    for (const racer of after) {
      const card = cardOf(view, racer.idx), source = known[card];
      const gained = source && has(racer).find((each) => !has(find(before, racer.idx)).includes(each));
      // A power that was only switched off for a while is not copied again.
      if (!gained || find(before, racer.idx)?.muted || racer.out || racer.place || racer.idx === except) continue;
      const name = nameOf(view, racer.idx), power = state.cast[card].power;
      const sentence = tell(source, { actor: name, gained: state.cast[gained], moves: [], warps: [], trips: [], outs: [], points: [] });
      addLog(sentence);
      say(`<p class="status power">${esc(`${seatOf(view, racer.idx).long} uses ${power}. ${sentence}`)}</p>`);
      tellLasting(view, after);
      const shown = act({ upper: `${name} uses`, headline: power, detail: sentence, first: card });
      duet({ first: card, second: gained, kind: "copy" });
      pulse(racer.idx, "pulse");
      renderLineup(view);
      const svg = board(), giver = view.lineup.find((seat) => seat.card === gained)?.idx;
      if (shown || giver != null) await Promise.all([wait(850), svg ? powerOnBoard(svg, after, after, length(view), { kind: "copy", actor: racer.idx, affected: giver != null ? [giver] : [], beast: state.beastAt }) : null]);
    }
  }

  return { playMove, playWarp, playPoints, playFinish, playCue, playCopies, unscored, changes, clearAct, who, nameOf, cardOf, outText, actWords, pop };
}
