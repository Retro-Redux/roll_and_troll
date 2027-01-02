import { boardSize, centre, cellOf, layoutPieces, placePointers, spotOf } from "./board.js";
import { ARCADE, CARTOON, HYBRID, corona, field, movement, pointStar, powerCard, ropeArt, scatter, syrup, vortex } from "./effects.js";
import { animate, clamp, mix, reduced, timeline, wave } from "./motion.js";
import { actSpots } from "./center.js";

// How pieces travel: hops, glides, warps and swaps, and what flies off when they meet. Each takes where everyone
// stood and where everyone stands next, already decided by the rules, and only fills in the way between.
const SVG = "http://www.w3.org/2000/svg";
const pieceOf = (svg, idx) => svg.querySelector(`.pieces .piece[data-idx="${idx}"]`);
const bodyOf = (svg, idx) => pieceOf(svg, idx)?.querySelector(".piece-body");
const marks = (svg) => svg.querySelector(".effects .marks");

/** Runs a move the game paints itself, without the pieces' own sliding between places. */
async function driven(svg, move) {
  const layer = svg.querySelector(".pieces");
  layer.classList.add("driven");
  try { await move(); } finally {
    // Let the last picture settle before the pieces slide by themselves again.
    void layer.getBoundingClientRect();
    layer.classList.remove("driven");
  }
}
const place = (piece, x, y, wide, high = wide, more = "") => { piece.style.transform = `translate(${x}px, ${y}px) scale(${wide},${high})${more}`; };

/** Which way is into the board from a space on its left or right side: 1, −1, or 0 on the long sides. */
function inward(from, to) {
  const [col, row] = cellOf(from), [nextCol, nextRow] = cellOf(to);
  return col === nextCol && row !== nextRow ? (col === 0 ? 1 : -1) : 0;
}

/** One space further for `who`: up, over and down with a squash, while the others make room a little quicker. */
export function hop(svg, before, after, length, who, { lift = 18, ms = 190, beast = null } = {}) {
  const from = layoutPieces(before, length, beast), to = layoutPieces(after, length, beast);
  const start = before.find((racer) => racer.idx === who)?.pos, end = after.find((racer) => racer.idx === who)?.pos;
  const side = inward(start, end);
  const company = after.some((racer) => racer.idx !== who && racer.pos === end);
  return driven(svg, () => timeline(svg, ms, (_, share) => {
    for (const [idx, next] of to) {
      const was = from.get(idx), piece = pieceOf(svg, idx);
      if (!was || !piece) continue;
      const mover = idx === who;
      const x = mover ? share : clamp(share * (190 / 150));
      const landing = wave((x - 0.68) / 0.32);
      const up = mover ? lift * wave(x / 0.8) : company && after.find((racer) => racer.idx === idx)?.pos === end ? 10 * landing : 0;
      const squash = mover ? (landing * lift) / 150 : 0;
      const size = mix(was.radius, next.radius, x) / 50, lean = mover ? side : 0;
      place(piece, mix(was.x, next.x, x) + lean * up, mix(was.y, next.y, x) - (lean ? 0 : up), size * (1 + (lean ? -1 : 1) * squash), size * (1 - (lean ? -1 : 1) * squash));
    }
    placePointers(svg);
  }));
}

/** The way along the track between two places, corner by corner. */
function along(was, next, start, end) {
  const way = Math.sign(end - start), steps = Math.abs(end - start);
  const stops = [[was.x, was.y]];
  for (let step = 1; step < steps; step += 1) stops.push(centre(start + way * step));
  if (steps) stops.push([next.x, next.y]);
  return (share) => {
    if (!steps) return [mix(was.x, next.x, share), mix(was.y, next.y, share)];
    const at = clamp(share) * steps, leg = Math.min(steps - 1, Math.floor(at));
    return [mix(stops[leg][0], stops[leg + 1][0], at - leg), mix(stops[leg][1], stops[leg + 1][1], at - leg)];
  };
}

/** Where everyone is during a cue: they set off at 15% and arrive at 84% of it. `straight` lists racers pulled across
    the board instead of along the track. Returns paint(share) → Map of idx → [x, y]. */
function paths(svg, before, after, length, straight = [], beast = null) {
  const from = layoutPieces(before, length, beast), to = layoutPieces(after, length, beast);
  const ways = [...to].filter(([idx]) => from.has(idx)).map(([idx, next]) => {
    const was = from.get(idx);
    const start = before.find((racer) => racer.idx === idx)?.pos ?? 0, end = after.find((racer) => racer.idx === idx)?.pos ?? 0;
    return { idx, was, next, at: straight.includes(idx) ? along(was, next, 0, 0) : along(was, next, start, end) };
  });
  return (share) => {
    const spots = new Map();
    for (const { idx, was, next, at } of ways) {
      const piece = pieceOf(svg, idx);
      if (!piece) continue;
      const [x, y] = at(share);
      place(piece, x, y, mix(was.radius, next.radius, share) / 50);
      spots.set(idx, [x, y]);
    }
    placePointers(svg);
    return spots;
  };
}

/** A racer warps: into the vortex, gone at its smallest, and out again a little dizzy. */
export function warp(svg, before, after, length, who, { ms = 600, beast = null } = {}) {
  const from = layoutPieces(before, length, beast), to = layoutPieces(after, length, beast);
  const was = from.get(who), next = to.get(who), piece = pieceOf(svg, who);
  if (!was || !next || !piece || reduced.matches) return Promise.resolve();
  const layer = document.createElementNS(SVG, "g");
  marks(svg).append(layer);
  const move = paths(svg, before.map((racer) => (racer.idx === who ? { ...racer, pos: null } : racer)), after.map((racer) => (racer.idx === who ? { ...racer, pos: null } : racer)), length, [], beast);
  return driven(svg, () => timeline(svg, ms, (_, share) => {
    move(share);
    const out = share > 0.5, at = out ? next : was;
    const size = (at.radius / 50) * Math.abs(1 - 2 * share) * (1 + 0.38 * wave((share - 0.55) / 0.45));
    // The last turn overshoots and comes back: a little dizzy.
    const dizzy = share > 0.82 ? Math.sin(((share - 0.82) / 0.18) * Math.PI * 2) * 11 * (1 - share) * 5 : 0;
    place(piece, at.x, at.y, Math.max(0.001, size), Math.max(0.001, size), ` rotate(${720 * share + dizzy}deg)`);
    layer.innerHTML = share === 1 ? "" : vortex(at.x, at.y, share);
    placePointers(svg);
    if (share === 1) { layer.remove(); place(piece, next.x, next.y, next.radius / 50); }
  })).finally(() => layer.remove());
}

/** Two racers trade places: lifted over the board towards the viewer, each on its own arc. A short swap stays low. */
export function swap(svg, before, after, length, one, two, { ms = 600, beast = null } = {}) {
  const from = layoutPieces(before, length, beast), to = layoutPieces(after, length, beast);
  const pair = [one, two].map((idx) => ({ piece: pieceOf(svg, idx), was: from.get(idx), next: to.get(idx) }));
  if (pair.some(({ piece, was, next }) => !piece || !was || !next) || reduced.matches) return Promise.resolve();
  const tall = svg.classList.contains("tall");
  const move = paths(svg, before, after, length, [one, two], beast);
  for (const { piece } of pair) piece.parentNode.append(piece);
  return driven(svg, () => timeline(svg, ms, (_, share) => {
    move(share);
    pair.forEach(({ piece, was, next }) => {
      const reach = Math.hypot(next.x - was.x, next.y - was.y) || 1, far = clamp(reach / 600);
      const offset = wave(share) * (37 + far * 78);
      const size = (mix(was.radius, next.radius, share) / 50) * (1 + wave(share) * far * (tall ? 0.95 : 0.56));
      // Each keeps to its own right, so the two never run through each other.
      place(piece, mix(was.x, next.x, share) + ((next.y - was.y) / reach) * -offset, mix(was.y, next.y, share) + ((was.x - next.x) / reach) * -offset, size);
    });
    placePointers(svg);
  }));
}

/** Something leaves the contact: small flecks, stars or sparks at each spot of the board and between the racers in the center. */
export function contact(svg, type, spots, { style = CARTOON, tones = null, center = true, shift = 0, size = 0 } = {}) {
  const field_ = svg.closest(".board-wrap");
  if (!field_ || reduced.matches) return;
  const unit = field_.clientWidth / boardSize()[0];
  spots.forEach(([x, y], slot) => scatter(field_, style, type, (x - (type === "shove" ? 28 : 0)) * unit, y * unit, size || unit * 85, tones?.[slot]));
  if (!center) return;
  const [first, ...others] = actSpots();
  if (!first) return;
  const emit = (x, y, size, tone) => scatter(field_, style, type, x, y, size, tone);
  if (type === "swap") [first, ...others].forEach(([x, y, width], slot) => emit(x, y, width * 0.88, tones?.[slot]));
  else if (type === "trip") (others.length ? others : [first]).forEach(([x, y, width]) => emit(x, y, width));
  else if (!others.length) emit(first[0], first[1], first[2] * 0.8, tones?.[0]);
  else if (type === "crowd") emit((first[0] + Math.min(...others.map((spot) => spot[0]))) / 2 + shift * first[2], first[1], first[2] * 0.62, tones?.[0]);
  else emit((first[0] + others[0][0]) / 2, (first[1] + others[0][1]) / 2, first[2] * 0.7, tones?.[0]);
}
/** The same burst on each of the racers named, on the board only. */
export function burst(svg, racers, style, tone) {
  const spots = racers.map((idx) => spotOf(pieceOf(svg, idx))).filter(Boolean);
  contact(svg, "land", spots.map(({ x, y }) => [x, y]), { style, tones: tone ? spots.map(() => tone) : null, center: false });
}
export const spotsOf = (svg, racers) => racers.map((idx) => spotOf(pieceOf(svg, idx))).filter(Boolean).map(({ x, y }) => [x, y]);

/** A signed point change with its gold star, rising from a piece and fading as it goes. */
export function risePoint(svg, idx, value) {
  const at = spotOf(pieceOf(svg, idx));
  if (!at || !value || reduced.matches) return;
  const [width] = boardSize();
  const rise = document.createElementNS(SVG, "g");
  rise.setAttribute("class", `rising-point${value < 0 ? " less" : ""}`);
  rise.innerHTML = `<g transform="translate(${Math.max(49, Math.min(at.x, width - 49))} ${at.y < 100 ? at.y + 120 : at.y - 34})"><text x="-19">${value > 0 ? "+" : "−"}${Math.abs(value)}</text><g transform="translate(${27 + (Math.abs(value) > 9 ? 12 : 0)} -14) scale(.88)">${pointStar()}</g></g>`;
  marks(svg).append(rise);
  animate(rise, { transform: ["translateY(0)", "translateY(-58px)"], opacity: [0, 1, 0.9, 0] }, 650).then(() => rise.remove());
}

// A signed movement change in its arrow, rising over a piece as the cue goes on.
function risingMove(x, y, value, share) {
  if (x < 100 && y < 100) x = 158;   // the prizes stand under Start
  const at = clamp((share - 0.2) / 0.8);
  return at === 1 ? "" : `<g class="rising-move" opacity="${Math.min(at * 5, 1, (1 - at) * 2.4)}"><g transform="translate(${x} ${y + (y <= 75 ? 115 : -38) - 52 * at - 10}) scale(.89)">${movement(value)}</g></g>`;
}
const label = (x, y, text, size = 34) => `<text class="shout" style="font-size:${size}px" x="${x}" y="${y}">${text}</text>`;
const stars = (x, y, share) => Array.from({ length: 8 }, (_, piece) => {
  const at = (share * 2 + piece / 8) % 1;
  return `<g transform="translate(${x - 32 - 98 * at} ${y + Math.sin(piece * 8) * 32}) scale(${wave(at)})"><path d="M-27 0L-6 -7 0 -21 6 -7 19 0 6 7 0 21 -6 7Z" stroke="#19162f" stroke-width="4" fill="${["#ffc914", "#fff7e0", "#19b5fe"][piece % 3]}"/></g>`;
}).join("");

/**
 * The board's half of a power: everyone travels from `before` to `after` in one cue of about 850 ms, with the field,
 * rope, syrup, sparks or star stream that belongs to it. `amounts` maps a racer to the signed spaces shown over it.
 */
export function powerOnBoard(svg, before, after, length, { kind, look = "", actor, affected, amounts = new Map(), ms = 850, beast = null, word = "", straight = [] }) {
  if (reduced.matches) return Promise.resolve();
  const over = document.createElementNS(SVG, "g"), under = document.createElementNS(SVG, "g");
  marks(svg).append(over);
  svg.querySelector(".under-effects").append(under);
  const move = paths(svg, before, after, length, straight, beast);
  const touched = [...new Set([actor, ...affected])].filter((idx) => idx != null);
  const wiggle = (idx, transform) => { const body = bodyOf(svg, idx); if (body) body.style.transform = transform; };
  const home = layoutPieces(before, length, beast);
  const at = (spots, idx) => spots.get(idx) ?? (home.get(idx) ? [home.get(idx).x, home.get(idx).y] : null);
  const tidy = () => { over.remove(); under.remove(); for (const idx of touched) wiggle(idx, ""); };
  return driven(svg, () => timeline(svg, ms, (_, share) => {
    const go = clamp((share - 0.15) / 0.69), swell = wave(share);
    const spots = move(go);
    const source = at(spots, actor);
    let below = "", above = "";
    if (kind === "pull" && source) for (const idx of affected) { const spot = at(spots, idx); if (spot) below += field(look, ...source, ...spot, share, idx); }
    if (kind === "shove") {
      const hit = wave((share - 0.2) / 0.65);
      wiggle(actor, `translateX(${35 * wave(share / 0.36)}px) rotate(${22 * swell}deg)`);
      for (const idx of affected) wiggle(idx, `translateY(${-35 * hit}px) rotate(${-360 * clamp((share - 0.2) / 0.65)}deg) scale(${1 + 0.2 * hit},${1 - 0.18 * hit})`);
    }
    if (kind === "trip" && share < 0.34) for (const idx of affected) {
      const spot = at(spots, idx);
      if (spot) above += `<g transform="translate(${spot[0] - 50} ${spot[1] + 39 - 60 * wave(share / 0.34) - 74})">${ropeArt()}</g>`;
    }
    if (kind === "slow") for (const idx of affected) {
      const spot = at(spots, idx);
      if (!spot) continue;
      wiggle(idx, `translateX(${Math.sin(share * 72) * swell * 9}px) rotate(${Math.sin(share * 57) * swell * 12}deg)`);
      above += look === "static" ? corona(...spot, share, idx) : syrup(...spot, share, idx);
    }
    if (kind === "boost" || kind === "follow") for (const idx of kind === "follow" ? [actor] : affected) {
      const spot = at(spots, idx);
      if (!spot) continue;
      wiggle(idx, `translateY(${-14 * swell}px) rotate(${swell * 20}deg) scale(${1 + 0.2 * swell})`);
      above += stars(...spot, share);
    }
    if (kind === "shadow") wiggle(actor, `translateY(${-20 * swell}px) rotate(${-15 * swell}deg)`);
    if (kind === "copy" && source) for (const idx of affected) {
      const spot = at(spots, idx);
      if (spot) above += `<g transform="translate(${mix(spot[0], source[0], go)} ${mix(spot[1], source[1], go) + (spot[1] < 100 ? 1 : -1) * 70 * swell}) rotate(${-28 * swell}) scale(${1.35 * swell})">${powerCard(look === "steal")}</g>`;
    }
    if (word && source) above += label(source[0], source[1] + (source[1] > boardSize()[1] - 100 ? -62 : 90), word);
    for (const [idx, amount] of amounts) { const spot = at(spots, idx); if (spot && amount) above += risingMove(...spot, amount, share); }
    under.innerHTML = below;
    over.innerHTML = above;
    if (share === 1) tidy();
  })).finally(tidy);
}
export { ARCADE, CARTOON, HYBRID };
