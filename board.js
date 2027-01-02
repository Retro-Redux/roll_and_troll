import { portrait } from "./portraits.js";

// The flat board: every space the same size, seen from straight above, with pieces drawn to scale.
const CELL = 100;
// The track is the rim of a grid, 32 spaces around. Wide for most screens; an upright phone gets a
// tall grid with the same number of spaces, so each space is big enough to read and to tap.
const SHAPES = { wide: [13, 5], tall: [8, 10] };
export let COLS = 13;
export let ROWS = 5;
export function setBoardShape(name) { [COLS, ROWS] = SHAPES[name] ?? SHAPES.wide; }
/** The drawing's own size, in the units its pieces are placed in. */
export const boardSize = () => [COLS * CELL, ROWS * CELL];
export const PLAYER_COLORS = ["#ff3d7f", "#19b5fe", "#ffc914", "#3ecf6e", "#a45cff", "#ff8a1f"];
const SPACE_COLORS = ["#ff5fa2", "#ffd23f", "#4cd187", "#4aa8ff", "#ff9140"];

/** Grid cell for a track position. 0 is Start, `length` is the finish. Clockwise from the top left corner. */
export function cellOf(position) {
  const right = COLS - 1, bottom = ROWS - 1;
  if (position <= right) return [position, 0];
  if (position < right + bottom) return [right, position - right];
  if (position <= 2 * right + bottom) return [right - (position - right - bottom), bottom];
  return [0, bottom - (position - 2 * right - bottom)];
}

/** The middle of a space, in the drawing's own units. */
export function centre(position) {
  const [col, row] = cellOf(position);
  return [col * CELL + CELL / 2, row * CELL + CELL / 2];
}

// Icons are drawn art (web/assets/tiles); the numbers and letters on them are written by the game.
const icon = (name, x, y, size) => `<image class="tile-icon" href="assets/tiles/${name}.webp" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`;

// How far the middle of each drawing is from the middle of its picture, as a share of the picture: [right, down].
const OFF_CENTER = { forward: [0, .045], back: [0, .045], star: [0, .025], trip: [.047, .072] };
/** A tile drawing whose middle sits exactly on (x, y). */
const centered = (name, x, y, size) => icon(name, x - OFF_CENTER[name][0] * size, y - OFF_CENTER[name][1] * size, size);
/** Lettering centered on (x, y): a line's y is its foot, and capitals and digits are about .7 of their size tall. */
const lettering = (text, x, y, size, kind = "") => `<text class="tile-num${kind}" x="${x}" y="${y + size * .35}">${text}</text>`;

/** A space that is its picture from edge to edge (portals, the surprise). */
const filled = (name, x, y) => `<g transform="translate(${x - 45} ${y - 45})" clip-path="url(#space-art)" pointer-events="none"><image href="assets/tiles/${name}-space.webp" width="90" height="90"/></g>`;
// Arrow spaces have a green and a red of their own, apart from the track's mint and pink (N, 2027-01-01).
const ARROW_FILL = { forward: "#86c440", back: "#d6524a" };
const spaceNumber = (position, x, y, kind = "") => `<text class="space-num${kind}" x="${x + 14}" y="${y + 26}">${position}</text>`;

function tileMark(tile, x, y) {
  if (!tile) return "";
  if (tile.kind === "surprise") return filled("surprise", x, y);
  if (tile.kind === "warp") return filled("portal", x, y) + lettering(tile.pair, x, y, 38, " portal");
  if (tile.kind === "trip") return centered("trip", x + 2, y + 1, 115);
  if (tile.kind === "star") return `${centered("star", x, y, 105)}${lettering(tile.amount, x, y + 4, 26)}`;
  const forward = tile.amount > 0;
  // The arrow points the way a token leaves the space, which depends on the side of the board. The number stays
  // upright, so an arrow standing up is a little thicker to hold it.
  const [right, down] = tile.toward ?? [forward ? 1 : -1, 0];
  const art = centered(right < 0 ? "back" : "forward", x, y, 106);
  // The speed lines belong to the drawing, so the arrow itself, and its number with it, sits a little ahead.
  return `<rect x="${x - 45}" y="${y - 45}" width="90" height="90" rx="11" fill="${ARROW_FILL[forward ? "forward" : "back"]}" pointer-events="none"/>${down ? `<g transform="translate(${x} ${y}) rotate(${down * 90}) scale(1 1.2) translate(${-x} ${-y})">${art}</g>` : art}${lettering(`${forward ? "+" : "−"}${Math.abs(tile.amount)}`, x + right * 8, y + down * 3, down ? 20 : 26, down ? " slim" : "")}`;
}

/** One space as the manual shows it: the same drawing and lettering as on the board, without a number. */
export const tileFace = (tile) => `<svg viewBox="5 5 90 90" aria-hidden="true">${tileMark(tile, 50, 50)}</svg>`;

export function boardSvg(race) {
  let spaces = "";
  for (let position = 0; position <= race.length; position += 1) {
    const [col, row] = cellOf(position);
    const x = col * CELL, y = row * CELL;
    const tile = race.tiles[position];
    const fill = position === 0 ? "#fff7e0" : position === race.length ? "#1b1b2f" : SPACE_COLORS[(position - 1) % SPACE_COLORS.length];
    spaces += `<rect class="space${position === race.length ? " goal" : ""}" data-pos="${position}" x="${x + 3}" y="${y + 3}" width="${CELL - 6}" height="${CELL - 6}" rx="14" fill="${fill}"/>`;
    if (position === 0 || position === race.length) {
      const name = position === 0 ? "start" : "finish";
      spaces += `<g transform="translate(${x + 5} ${y + 5})" clip-path="url(#space-art)" pointer-events="none"><image href="assets/tiles/${name}.webp" width="90" height="90"/></g>
        <text class="tile-mark ${name}" x="${x + 50}" y="${y + 92}">${name.toUpperCase()}</text>`;
    }
  }
  return `<svg class="board${ROWS > COLS ? " tall" : ""}" viewBox="0 0 ${COLS * CELL} ${ROWS * CELL}" role="group" aria-label="Race track. Choose a racer to read its card.">
    <defs><clipPath id="token-circle"><circle r="44"/></clipPath><clipPath id="space-art"><rect width="90" height="90" rx="11"/></clipPath></defs>
    <rect class="board-base" x="0" y="0" width="${COLS * CELL}" height="${ROWS * CELL}" rx="26"/>
    <rect class="infield" x="${CELL + 6}" y="${CELL + 6}" width="${(COLS - 2) * CELL - 12}" height="${(ROWS - 2) * CELL - 12}" rx="20"/>
    ${spaces}<g class="tile-layer">${tileLayer(race, race.tiles, race.wildcardAfter != null)}</g><g class="under-effects"></g><g class="pieces"></g><g class="effects"><g class="pointers"></g><g class="marks"></g></g></svg>`;
}

/** Everything drawn on the spaces. Redrawn when a surprise card changes the track mid-race. */
function tileLayer(race, tiles, wildcardWaiting) {
  // Portals come in pairs: give each pair a letter so it is clear which two belong together.
  const pairs = new Map();
  let marks = "";
  for (let position = 1; position < race.length; position += 1) {
    const [col, row] = cellOf(position);
    const x = col * CELL, y = row * CELL;
    let tile = tiles[position];
    if (tile?.kind === "warp") {
      const key = Math.min(position, tile.to);
      if (!pairs.has(key)) pairs.set(key, String.fromCharCode(65 + pairs.size));
      tile = { ...tile, pair: pairs.get(key) };
    }
    // The first racer to move past the surprise space turns over the surprise card. Its track has no other special spaces.
    if (!tile && wildcardWaiting && position === race.wildcardAfter) tile = { kind: "surprise" };
    if (tile?.kind === "move") {
      const [nextCol, nextRow] = cellOf(position + Math.sign(tile.amount));
      tile = { ...tile, toward: [nextCol - col, nextRow - row] };
    }
    const light = ["warp", "surprise", "trip", "move"].includes(tile?.kind);
    marks += tileMark(tile, x + 50, y + 50) + spaceNumber(position, x, y, light ? " light" : "");
  }
  return marks;
}

export function drawTiles(svg, race, board, wildcardWaiting) {
  const layer = svg.querySelector(".tile-layer");
  if (layer) layer.innerHTML = tileLayer(race, board?.tiles ?? race.tiles, wildcardWaiting);
}

// The loose beast's place among the pieces. It is not a racer, so it has a name instead of a number.
export const BEAST = "beast";

// How long a piece takes from one space to the next, in milliseconds: [normal speed, fast speed]. The footstep
// sounds follow these too. The loose beast is slower and heavier than any racer.
const STEP_MS = { racer: [190, 76], beast: [380, 152] };
export const stepMs = (who, fast) => STEP_MS[who === BEAST ? "beast" : "racer"][fast ? 1 : 0];

// The approved beast token (web/assets/tiles/beast.webp) has its round face a little off the middle of the
// picture: centre (140, 144), radius 84 of 256. These place it so the face sits on the piece's centre.
const beastArt = (radius) => {
  const scale = radius / 84;
  return `<image class="beast-art" href="assets/tiles/beast.webp" x="${(-140 * scale).toFixed(1)}" y="${(-144 * scale).toFixed(1)}" width="${(256 * scale).toFixed(1)}" height="${(256 * scale).toFixed(1)}"/>`;
};
// The steed: the approved pig face (web/assets/tiles/steed.webp), under its rider's token and a little to the right,
// so its grin and snout show below the rider.
const STEED = { x: 8, y: 22, size: 104 };
const steedArt = `<image class="steed-badge" href="assets/tiles/steed.webp" x="${STEED.x - STEED.size / 2}" y="${STEED.y - STEED.size / 2}" width="${STEED.size}" height="${STEED.size}"/>`;
// A spiky outline, so a beast is never mistaken for an ordinary racer.
const JAGGED = Array.from({ length: 28 }, (_, point) => {
  const reach = point % 2 ? 49 : 60, angle = (point / 28) * Math.PI * 2;
  return `${(Math.cos(angle) * reach).toFixed(1)},${(Math.sin(angle) * reach).toFixed(1)}`;
}).join(" ");

/** Where each piece sits, sharing a space evenly when several racers are on it. */
export function layoutPieces(racers, length, beast = null) {
  const groups = new Map();
  for (const racer of racers) {
    if (racer.pos == null) continue;
    const position = Math.min(racer.pos, length);
    if (!groups.has(position)) groups.set(position, []);
    groups.get(position).push(racer.idx);
  }
  const placed = new Map();
  // The loose beast is bigger than any racer and sits in the middle of its space, on top of whoever is there.
  const lair = beast == null ? null : Math.min(beast, length);
  if (lair != null) {
    const [cx, cy] = centre(lair);
    placed.set(BEAST, { x: cx, y: cy, radius: groups.has(lair) ? 40 : 46, top: true });
  }
  for (const [position, members] of groups) {
    const [cx, cy] = centre(position);
    const count = members.length;
    if (count === 6 && position !== lair) {
      const places = cy < CELL ? SIX_TOP : SIX;
      const order = [...members].sort((one, two) => mine.has(two) - mine.has(one));
      order.forEach((idx, slot) => placed.set(idx, { x: cx + places[slot][0], y: cy + places[slot][1], radius: 15.5, top: false }));
      continue;
    }
    // One racer fills the space. Two sit on a diagonal (lower left, upper right) so the space number stays
    // visible; a third takes the lower right and a fourth the upper left. A fifth sits on top in the middle,
    // and with six the fifth and sixth share a centred row on top of the other four.
    const radius = count === 1 ? 38 : count === 2 ? 26 : 22;
    const corner = count === 2 ? 21 : 23;
    const corners = [[-corner, corner], [corner, -corner], [corner, corner], [-corner, -corner]];
    members.forEach((idx, slot) => {
      let dx = 0, dy = 0;
      if (position === lair) {
        // Racers under the beast peek out from the corners of the space, then from its sides.
        [dx, dy] = [[-31, 31], [31, -31], [31, 31], [-31, -31], [0, 37], [0, -37]][slot] ?? [0, 0];
        placed.set(idx, { x: cx + dx, y: cy + dy, radius: 20, top: false });
        return;
      }
      if (count > 1 && slot < 4) [dx, dy] = corners[slot];
      else if (slot >= 4 && count >= 6) dx = slot === 4 ? -22 : 22;
      placed.set(idx, { x: cx + dx, y: cy + dy, radius, top: count > 1 && slot >= 4 });
    });
  }
  return placed;
}

// Where the players at this screen find their own racers: an arrow in the player's colour points at each.
let mine = new Set();
export function setMine(racers) { mine = new Set(racers); }
// Six on one space stand in two rows of three. The place at the front in the middle has the clearest view of the arrow.
const SIX = [[0, -15], [-30, -15], [30, -15], [-30, 20], [0, 20], [30, 20]];
const SIX_TOP = [[0, 25], [-30, -10], [0, -10], [30, -10], [-30, 25], [30, 25]];

/** Light up the space a piece is about to move to, or clear the light with `null`. */
export function markSpace(svg, position) {
  for (const space of svg.querySelectorAll(".space.target")) space.classList.remove("target");
  if (position != null) svg.querySelector(`.space[data-pos="${position}"]`)?.classList.add("target");
}

export function drawPieces(svg, racers, lineup, length, highlight, roll = null, beast = null) {
  const layer = svg.querySelector(".pieces");
  const placed = layoutPieces(racers, length, beast);
  for (const racer of racers) {
    let piece = layer.querySelector(`[data-idx="${racer.idx}"]`);
    // Costume Change puts a different racer on the same piece: draw it afresh with the new face.
    if (piece && piece.dataset.face !== racer.card) { piece.remove(); piece = null; }
    if (!piece) {
      const seat = lineup.find((entry) => entry.idx === racer.idx);
      const colour = PLAYER_COLORS[seat?.player ?? 0];
      piece = document.createElementNS("http://www.w3.org/2000/svg", "g");
      piece.setAttribute("class", "piece");
      // Each piece opens its racer's card, by click, tap or keyboard.
      piece.setAttribute("tabindex", "0");
      piece.setAttribute("role", "button");
      piece.dataset.idx = racer.idx;
      piece.dataset.face = racer.card;
      // The body is what tumbles and flies; the piece itself only travels from space to space.
      // A racer running as a beast wears the beast's face and a spiky ring in its own player colour.
      // Whoever has the steed rides it: the pig sits under the token, which moves up onto its back.
      // A tripped racer goes grey under a big cross.
      piece.innerHTML = `<g class="piece-body">${steedArt}<g class="piece-rider"><polygon class="piece-jag" points="${JAGGED}" fill="${colour}"/><circle class="piece-ring" r="50" fill="${colour}"/><g class="piece-art" clip-path="url(#token-circle)">${portrait(racer.card, { token: true })}${beastArt(44)}</g><g class="piece-x"><path d="M-27,-27 L27,27 M27,-27 L-27,27"/><path d="M-27,-27 L27,27 M27,-27 L-27,27"/></g><text class="piece-flag" y="-34"></text></g></g><text class="piece-roll" y="-64"></text>`;
      layer.appendChild(piece);
    }
    // A trade hands the piece to another player, so its ring takes that player's colour.
    const owner = lineup.find((entry) => entry.idx === racer.idx)?.player ?? 0;
    piece.querySelector(".piece-ring").setAttribute("fill", ringColour(owner));
    const spot = placed.get(racer.idx);
    piece.classList.toggle("gone", !spot);
    piece.classList.toggle("tripped", !!racer.tripped);
    piece.classList.toggle("beast", !!racer.beast);
    piece.classList.toggle("steed", !!racer.steed);
    piece.classList.toggle("active", racer.idx === highlight);
    piece.querySelector(".piece-flag").textContent = racer.place ? (racer.place === 1 ? "1st" : "2nd") : "";
    piece.querySelector(".piece-roll").textContent = roll && roll.racer === racer.idx && !mine.has(racer.idx) ? roll.text : "";
    if (spot) piece.style.transform = `translate(${spot.x}px, ${spot.y}px) scale(${spot.radius / 50})`;
  }
  // The loose beast: on the board from the moment its card is turned over until it runs off the end.
  let monster = layer.querySelector(".beast-piece");
  const lair = placed.get(BEAST);
  if (lair && !monster) {
    monster = document.createElementNS("http://www.w3.org/2000/svg", "g");
    monster.setAttribute("class", "beast-piece");
    monster.dataset.idx = BEAST;
    monster.innerHTML = `<g class="piece-body"><polygon class="piece-jag" points="${JAGGED}"/>${beastArt(49)}</g><text class="piece-roll" y="-64"></text>`;
    layer.appendChild(monster);
  } else if (!lair && monster) {
    monster.remove();
    monster = null;
  }
  if (monster) {
    monster.querySelector(".piece-roll").textContent = roll && roll.racer === BEAST ? roll.text : "";
    monster.style.transform = `translate(${lair.x}px, ${lair.y}px) scale(${lair.radius / 50})`;
  }
  drawPointers(svg, racers, roll);
  // Draw order: pieces sitting on top of a full space go above the others, and the moving piece above all.
  const order = (piece) => (piece.dataset.idx === BEAST ? 3 : roll && String(roll.racer) === piece.dataset.idx ? 2 : placed.get(piece.dataset.idx === BEAST ? BEAST : Number(piece.dataset.idx))?.top ? 1 : 0);
  const pieces = [...layer.children].filter((piece) => piece.dataset.idx != null);
  const sorted = pieces.slice().sort((one, two) => order(one) - order(two));
  if (sorted.some((piece, index) => piece !== pieces[index])) for (const piece of sorted) layer.appendChild(piece);
}

// A piece's ring is its player's colour, a little stronger than on the list so it reads at the size of a token.
const RING = { "#ff3d7f": "#ff1374", "#19b5fe": "#008df4", "#ffc914": "#ffe400", "#3ecf6e": "#02b966", "#a45cff": "#783de2", "#ff8a1f": "#ff6900" };
const ringColour = (player) => RING[PLAYER_COLORS[player]] ?? PLAYER_COLORS[player];
/** Where a piece stands now, also in the middle of a move. */
export function spotOf(piece) {
  const [, x, y, size] = /translate\(([-\d.e]+)px, ([-\d.e]+)px\)(?:.*?scale\(([-\d.e]+))?/.exec(piece?.style.transform ?? "") ?? [];
  return x == null ? null : { x: Number(x), y: Number(y), radius: Number(size ?? 1) * 50 };
}

/** Called when the strip for an arrow along the top of the infield opens or closes, so the words there fit again. */
let pointerTurned = () => {};
export function onPointerStrip(run) { pointerTurned = run; }
/** The bobbing arrow at each of your own racers, with the roll at its tail. Along the top edge it stands inside the
    board and points up, so neither it nor the number ever leaves the board. */
function drawPointers(svg, racers, roll) {
  const layer = svg.querySelector(".pointers");
  if (!layer) return;
  for (const racer of racers) {
    let pointer = layer.querySelector(`[data-for="${racer.idx}"]`);
    const piece = svg.querySelector(`.pieces .piece[data-idx="${racer.idx}"]`);
    if (!mine.has(racer.idx) || racer.pos == null || racer.place || !piece || piece.classList.contains("gone")) { pointer?.remove(); continue; }
    if (!pointer) {
      pointer = document.createElementNS("http://www.w3.org/2000/svg", "g");
      pointer.setAttribute("class", "pointer");
      pointer.dataset.for = racer.idx;
      pointer.innerHTML = `<g class="pointer-turn"><g class="bob"><path d="M-26 -5H-12V-26H12V-5H26L0 21Z"/></g></g><text class="pointer-roll"></text>`;
      layer.append(pointer);
    }
    pointer.querySelector("path").setAttribute("fill", piece.querySelector(".piece-ring").getAttribute("fill"));
    pointer.querySelector(".pointer-roll").textContent = roll?.racer === racer.idx ? roll.text : "";
  }
  placePointers(svg);
}
/** Keep the arrows with their pieces. Called for every picture while a piece is moving. */
export function placePointers(svg) {
  let top = false;
  for (const pointer of svg.querySelectorAll(".pointers .pointer")) {
    const at = spotOf(svg.querySelector(`.pieces .piece[data-idx="${pointer.dataset.for}"]`));
    if (!at) continue;
    const inside = at.y < CELL;
    top ||= inside;
    // Under Start are the prizes, so there the arrow stands in the corner of the infield and leans towards its racer.
    const corner = inside && at.x < CELL;
    const x = corner ? CELL + 34 : at.x, y = corner ? CELL + 34 : inside ? 134 : at.y - Math.max(15, at.radius) - 29;
    pointer.style.transform = `translate(${x}px, ${y}px)`;
    pointer.querySelector(".pointer-turn").style.transform = corner ? `rotate(${(Math.atan2(at.y - y, at.x - x) * 180) / Math.PI - 90}deg)` : "";
    pointer.classList.toggle("inside", inside);
    const number = pointer.querySelector(".pointer-roll");
    number.setAttribute("y", inside ? 73 : -41);
    number.setAttribute("x", corner ? 30 : 0);
  }
  const wrap = svg.closest(".board-wrap");
  if (wrap && wrap.classList.contains("pointer-top") !== top) { wrap.classList.toggle("pointer-top", top); pointerTurned(); }
}

// --- mishaps -------------------------------------------------------------------------------------
// Short, silly moments played on a piece's body. Each returns when it is over. With reduced motion nothing
// moves: the word still shows for a moment and the piece simply changes state.
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const body = (svg, who) => svg.querySelector(`.pieces [data-idx="${who}"] .piece-body`);
const done = (animation) => animation.finished.catch(() => {});

/** A comic-book word that pops up over a piece and fades. */
export function shout(svg, who, word, pace = 1) {
  const piece = svg.querySelector(`.pieces [data-idx="${who}"]`);
  const layer = svg.querySelector(".pieces");
  if (!piece || !layer) return Promise.resolve();
  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  text.setAttribute("class", "shout");
  text.textContent = word;
  const holder = document.createElementNS("http://www.w3.org/2000/svg", "g");
  // Stay inside the board even over a piece at its edge.
  const [, x, y] = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(piece.style.transform) ?? [0, 0, 0];
  const width = svg.viewBox.baseVal.width;
  holder.style.transform = `translate(${Math.min(Math.max(Number(x), 110), width - 110)}px, ${Math.max(Number(y) - 44, 40)}px)`;
  holder.setAttribute("pointer-events", "none");
  holder.append(text);
  layer.append(holder);
  const frames = reduced.matches
    ? [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
    : [{ transform: "scale(.2) rotate(-14deg)", opacity: 0 }, { transform: "scale(1.25) rotate(-8deg)", opacity: 1, offset: 0.22 },
      { transform: "scale(1) rotate(-6deg)", opacity: 1, offset: 0.36 }, { transform: "translateY(-16px) scale(1) rotate(-6deg)", opacity: 1, offset: 0.8 },
      { transform: "translateY(-34px) scale(.9) rotate(-6deg)", opacity: 0 }];
  return done(text.animate(frames, { duration: 1000 * pace, easing: "ease-out" })).then(() => holder.remove());
}

/** A racer trips: up in the air, heels over head, and flat on its side with a bounce. */
export function tumble(svg, who, pace = 1) {
  const target = body(svg, who);
  if (!target || reduced.matches) return Promise.resolve();
  return done(target.animate([
    { transform: "translateY(0) rotate(0deg) scale(1)", easing: "ease-out" },
    { transform: "translateY(-46px) rotate(200deg) scale(1.12)", offset: 0.38, easing: "ease-in" },
    { transform: "translateY(0) rotate(360deg) scale(1.2, .72)", offset: 0.68, easing: "ease-out" },
    { transform: "translateY(-12px) rotate(352deg) scale(.96, 1.06)", offset: 0.82, easing: "ease-in" },
    { transform: "translateY(0) rotate(360deg) scale(1)" },
  ], { duration: 720 * pace }));
}

/** A tripped racer hops back onto its feet. */
export function getUp(svg, who, pace = 1) {
  const target = body(svg, who);
  if (!target || reduced.matches) return Promise.resolve();
  return done(target.animate([
    { transform: "translateY(0) scale(1.12, .8)", easing: "ease-out" },
    { transform: "translateY(-22px) scale(.94, 1.1)", offset: 0.5, easing: "ease-in" },
    { transform: "translateY(0) scale(1)" },
  ], { duration: 380 * pace }));
}

/** A beast lunges at whatever it has caught. */
export function chomp(svg, who, pace = 1) {
  const target = body(svg, who);
  if (!target || reduced.matches) return Promise.resolve();
  return done(target.animate([
    { transform: "scale(1) rotate(0deg)" }, { transform: "scale(1.5) rotate(-12deg)", offset: 0.3 },
    { transform: "scale(1.38) rotate(10deg)", offset: 0.5 }, { transform: "scale(1.5) rotate(-8deg)", offset: 0.7 },
    { transform: "scale(1) rotate(0deg)" },
  ], { duration: 560 * pace, easing: "ease-in-out" }));
}

/** The beast grinds on whatever is under it. One grind does for everyone on the space. */
export function grind(svg, pace = 1) {
  const target = body(svg, BEAST);
  if (!target || reduced.matches) return Promise.resolve();
  const frames = [{ transform: "translate(0, 0) rotate(0deg) scale(1)" }];
  // Down onto them, then twisting from side to side like a boot on a bug.
  for (let turn = 0; turn < 6; turn += 1) {
    const side = turn % 2 ? 1 : -1;
    frames.push({ transform: `translate(${side * 7}px, ${turn % 3 === 0 ? 6 : 2}px) rotate(${side * 24}deg) scale(1.18, ${turn % 2 ? 1.02 : 0.94})`, offset: 0.14 + turn * 0.13 });
  }
  frames.push({ transform: "translate(0, 0) rotate(0deg) scale(1)" });
  return done(target.animate(frames, { duration: 1050 * pace, easing: "ease-in-out" }));
}

/** A racer under the beast: pressed flat while it grinds. */
export function squash(svg, who, pace = 1) {
  const target = body(svg, who);
  if (!target || reduced.matches) return Promise.resolve();
  return done(target.animate([
    { transform: "scale(1)", filter: "none" }, { transform: "scale(1.3, .5)", filter: "grayscale(.6)", offset: 0.25 },
    { transform: "scale(1.18, .62)", filter: "grayscale(.6)", offset: 0.5 }, { transform: "scale(1.36, .42)", filter: "grayscale(1)" },
  ], { duration: 640 * pace, fill: "forwards", easing: "ease-in-out" }));
}

/**
 * A racer leaves the race. Bitten or bumped out, it is flattened, then spins up off the board towards the
 * viewer; sent out by a surprise card, it spins away down a hole.
 */
export function knockOut(svg, who, flung, pace = 1) {
  const target = body(svg, who);
  if (!target || reduced.matches) return Promise.resolve();
  const side = Number(who) % 2 ? -1 : 1;
  const frames = flung ? [
    { transform: "translate(0, 0) rotate(0deg) scale(1)", opacity: 1, easing: "ease-out" },
    { transform: "translate(0, 8px) rotate(0deg) scale(1.3, .6)", opacity: 1, offset: 0.14, easing: "ease-out" },
    { transform: `translate(${side * 40}px, -90px) rotate(${side * 320}deg) scale(1.5)`, opacity: 1, offset: 0.5, easing: "linear" },
    { transform: `translate(${side * 110}px, -150px) rotate(${side * 800}deg) scale(2.9)`, opacity: 0 },
  ] : [
    { transform: "rotate(0deg) scale(1)", opacity: 1, easing: "ease-in" },
    { transform: "rotate(-30deg) scale(1.15)", opacity: 1, offset: 0.2, easing: "ease-in" },
    { transform: "rotate(700deg) scale(0)", opacity: 1 },
  ];
  // The body stays hidden once the moment ends, until the piece itself is taken off the board.
  return done(target.animate(frames, { duration: (flung ? 950 : 760) * pace, fill: "forwards" }));
}

/** A racer turns into a beast (or back): the token flips over and shows its new face. */
export function flipFace(svg, who, pace = 1, swap = () => {}) {
  const target = body(svg, who);
  if (!target || reduced.matches) { swap(); return Promise.resolve(); }
  const half = { duration: 210 * pace, easing: "ease-in" };
  return done(target.animate([{ transform: "scale(1)" }, { transform: "translateY(-18px) scale(0, 1.25)" }], half)).then(() => {
    swap();
    return done(target.animate([{ transform: "translateY(-18px) scale(0, 1.25)" }, { transform: "scale(1.22)", offset: 0.6 }, { transform: "scale(1)" }], { duration: 340 * pace, easing: "ease-out" }));
  });
}

/** The steed changes rider: its badge leaps from one token to the other. Both tokens show no badge meanwhile. */
export function hopSteed(svg, from, to, pace = 1) {
  const layer = svg.querySelector(".pieces");
  const spot = (who) => {
    const [, x, y, scale] = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(layer?.querySelector(`[data-idx="${who}"]`)?.style.transform ?? "") ?? [];
    return x == null ? null : { x: Number(x) + STEED.x * scale, y: Number(y) + STEED.y * scale, scale: Number(scale) };
  };
  const start = spot(from), end = spot(to);
  if (!start || !end || reduced.matches) return Promise.resolve();
  const badge = document.createElementNS("http://www.w3.org/2000/svg", "g");
  badge.setAttribute("pointer-events", "none");
  badge.innerHTML = `<image href="assets/tiles/steed.webp" x="${-STEED.size / 2}" y="${-STEED.size / 2}" width="${STEED.size}" height="${STEED.size}"/>`;
  layer.append(badge);
  const at = (place, lift, grow, turn) => `translate(${place.x}px, ${place.y - lift}px) scale(${place.scale * grow}) rotate(${turn}deg)`;
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, scale: (start.scale + end.scale) / 2 };
  return done(badge.animate([
    { transform: at(start, 0, 1, 0), easing: "ease-out" },
    { transform: at(start, 14, 1.25, -14), offset: 0.15, easing: "ease-out" },
    { transform: at(middle, 62, 1.9, 8), offset: 0.55, easing: "ease-in" },
    { transform: at(end, 0, 1.3, 0), offset: 0.88, easing: "ease-out" },
    { transform: at(end, 0, 1, 0) },
  ], { duration: 620 * pace })).then(() => badge.remove());
}

/** Forget a finished moment, so a piece that comes back (a new race, a rescue) is shown whole again. */
export function clearMishaps(svg) {
  for (const target of svg.querySelectorAll(".pieces .piece-body")) for (const animation of target.getAnimations()) animation.cancel();
}
