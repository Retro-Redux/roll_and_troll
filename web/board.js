import { portrait } from "./portraits.js";

// The flat board: every space the same size, seen from straight above, with pieces drawn to scale.
const CELL = 100;
export const COLS = 13;
export const ROWS = 5;
export const PLAYER_COLORS = ["#ff3d7f", "#19b5fe", "#ffc914", "#3ecf6e", "#a45cff", "#ff8a1f"];
const SPACE_COLORS = ["#ff5fa2", "#ffd23f", "#4cd187", "#4aa8ff", "#ff9140"];

/** Grid cell for a track position. 0 is Start, `length` is the finish. */
export function cellOf(position) {
  if (position <= 12) return [position, 0];
  if (position <= 15) return [12, position - 12];
  if (position <= 28) return [12 - (position - 16), 4];
  return [0, 4 - (position - 28)];
}

function centre(position) {
  const [col, row] = cellOf(position);
  return [col * CELL + CELL / 2, row * CELL + CELL / 2];
}

// Icons are drawn art (web/assets/tiles); the numbers and letters on them are written by the game.
const icon = (name, x, y, size) => `<image class="tile-icon" href="assets/tiles/${name}.webp" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`;

function tileMark(tile, x, y) {
  if (!tile) return "";
  if (tile.kind === "warp") return `${icon("portal", x, y - 3, 72)}<text class="tile-num portal" x="${x}" y="${y + 5}">${tile.pair}</text><text class="tile-sub" x="${x}" y="${y + 43}">to ${tile.to}</text>`;
  if (tile.kind === "trip") return icon("trip", x + 4, y + 6, 82);
  if (tile.kind === "star") return `${icon("star", x, y + 4, 88)}<text class="tile-num" x="${x}" y="${y + 15}">${tile.amount}</text>`;
  const forward = tile.amount > 0;
  return `${icon(forward ? "forward" : "back", x, y + 8, 92)}<text class="tile-num" x="${x + (forward ? 6 : -6)}" y="${y + 15}">${forward ? "+" : "−"}${Math.abs(tile.amount)}</text>`;
}

export function boardSvg(race) {
  let spaces = "";
  for (let position = 0; position <= race.length; position += 1) {
    const [col, row] = cellOf(position);
    const x = col * CELL, y = row * CELL;
    const tile = race.tiles[position];
    const fill = position === 0 ? "#fff7e0" : position === race.length ? "#1b1b2f" : SPACE_COLORS[(position - 1) % SPACE_COLORS.length];
    spaces += `<rect class="space" data-pos="${position}" x="${x + 3}" y="${y + 3}" width="${CELL - 6}" height="${CELL - 6}" rx="14" fill="${fill}"/>`;
    if (position === 0 || position === race.length) {
      const name = position === 0 ? "start" : "finish";
      spaces += `<g transform="translate(${x + 5} ${y + 5})" clip-path="url(#space-art)" pointer-events="none"><image href="assets/tiles/${name}.webp" width="90" height="90"/></g>
        <text class="tile-mark ${name}" x="${x + 50}" y="${y + 92}">${name.toUpperCase()}</text>`;
    }
  }
  return `<svg class="board" viewBox="0 0 ${COLS * CELL} ${ROWS * CELL}" role="group" aria-label="Race track. Choose a racer to read its card.">
    <defs><clipPath id="token-circle"><circle r="44"/></clipPath><clipPath id="space-art"><rect width="90" height="90" rx="11"/></clipPath></defs>
    <rect class="board-base" x="0" y="0" width="${COLS * CELL}" height="${ROWS * CELL}" rx="26"/>
    <rect class="infield" x="${CELL + 6}" y="${CELL + 6}" width="${(COLS - 2) * CELL - 12}" height="${(ROWS - 2) * CELL - 12}" rx="20"/>
    ${spaces}<g class="tile-layer">${tileLayer(race, race.tiles, null, race.wildcardAfter != null)}</g><g class="pieces"></g></svg>`;
}

/** Everything drawn on the spaces. Redrawn when a surprise card changes the track mid-race. */
function tileLayer(race, tiles, beast, wildcardWaiting) {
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
    marks += `<text class="space-num" x="${x + 14}" y="${y + 26}">${position}</text>`;
    if (tile) marks += tileMark(tile, x + 50, y + 50);
  }
  if (wildcardWaiting && race.wildcardAfter != null) {
    // The first racer to move past this space turns over the surprise card.
    const [cx, cy] = centre(race.wildcardAfter);
    const free = !tiles[race.wildcardAfter];
    marks += `${free ? icon("wildcard", cx, cy + 2, 78) : icon("wildcard", cx + 26, cy - 24, 44)}<g class="wildcard-mark" transform="translate(${cx} ${cy + 50})"><rect x="-46" y="-13" width="92" height="26" rx="13"/><text y="6">WILDCARD</text></g>`;
  }
  if (beast != null) {
    const [bx, by] = centre(beast);
    marks += `<g class="beast-mark">${icon("beast", bx + 24, by + 24, 58)}</g>`;
  }
  return marks;
}

export function drawTiles(svg, race, board, wildcardWaiting) {
  const layer = svg.querySelector(".tile-layer");
  if (layer) layer.innerHTML = tileLayer(race, board?.tiles ?? race.tiles, board?.beast ?? null, wildcardWaiting);
}

/** Where each piece sits, sharing a space evenly when several racers are on it. */
export function layoutPieces(racers, length) {
  const groups = new Map();
  for (const racer of racers) {
    if (racer.pos == null) continue;
    const position = Math.min(racer.pos, length);
    if (!groups.has(position)) groups.set(position, []);
    groups.get(position).push(racer.idx);
  }
  const placed = new Map();
  for (const [position, members] of groups) {
    const [cx, cy] = centre(position);
    const count = members.length;
    // One racer fills the space. Two sit on a diagonal (lower left, upper right) so the space number stays
    // visible; a third takes the lower right and a fourth the upper left. A fifth sits on top in the middle,
    // and with six the fifth and sixth share a centred row on top of the other four.
    const radius = count === 1 ? 38 : count === 2 ? 26 : 22;
    const corner = count === 2 ? 21 : 23;
    const corners = [[-corner, corner], [corner, -corner], [corner, corner], [-corner, -corner]];
    members.forEach((idx, slot) => {
      let dx = 0, dy = 0;
      if (count > 1 && slot < 4) [dx, dy] = corners[slot];
      else if (slot >= 4 && count >= 6) dx = slot === 4 ? -22 : 22;
      placed.set(idx, { x: cx + dx, y: cy + dy, radius, top: count > 1 && slot >= 4 });
    });
  }
  return placed;
}

/** Light up the space a piece is about to move to, or clear the light with `null`. */
export function markSpace(svg, position) {
  for (const space of svg.querySelectorAll(".space.target")) space.classList.remove("target");
  if (position != null) svg.querySelector(`.space[data-pos="${position}"]`)?.classList.add("target");
}

export function drawPieces(svg, racers, lineup, length, highlight, roll = null) {
  const layer = svg.querySelector(".pieces");
  const placed = layoutPieces(racers, length);
  for (const racer of racers) {
    let piece = layer.querySelector(`[data-idx="${racer.idx}"]`);
    if (!piece) {
      const seat = lineup.find((entry) => entry.idx === racer.idx);
      piece = document.createElementNS("http://www.w3.org/2000/svg", "g");
      piece.setAttribute("class", "piece");
      // Each piece opens its racer's card, by click, tap or keyboard.
      piece.setAttribute("tabindex", "0");
      piece.setAttribute("role", "button");
      piece.dataset.idx = racer.idx;
      piece.innerHTML = `<circle class="piece-ring" r="50" fill="${PLAYER_COLORS[seat?.player ?? 0]}"/><g clip-path="url(#token-circle)">${portrait(racer.card, { token: true })}</g><text class="piece-flag" y="-34"></text><text class="piece-roll" y="-64"></text>`;
      layer.appendChild(piece);
    }
    // A trade hands the piece to another player, so its ring takes that player's colour.
    const owner = lineup.find((entry) => entry.idx === racer.idx)?.player ?? 0;
    piece.querySelector(".piece-ring").setAttribute("fill", PLAYER_COLORS[owner]);
    const spot = placed.get(racer.idx);
    piece.classList.toggle("gone", !spot);
    piece.classList.toggle("tripped", !!racer.tripped);
    piece.classList.toggle("beast", !!racer.beast);
    piece.classList.toggle("steed", !!racer.steed);
    piece.classList.toggle("active", racer.idx === highlight);
    piece.querySelector(".piece-flag").textContent = racer.place ? (racer.place === 1 ? "1st" : "2nd") : racer.tripped ? "×" : "";
    piece.querySelector(".piece-roll").textContent = roll && roll.racer === racer.idx ? roll.text : "";
    if (spot) piece.style.transform = `translate(${spot.x}px, ${spot.y}px) scale(${spot.radius / 50})`;
  }
  // Draw order: pieces sitting on top of a full space go above the others, and the moving piece above all.
  const order = (piece) => (roll && String(roll.racer) === piece.dataset.idx ? 2 : placed.get(Number(piece.dataset.idx))?.top ? 1 : 0);
  const pieces = [...layer.children];
  const sorted = pieces.slice().sort((one, two) => order(one) - order(two));
  if (sorted.some((piece, index) => piece !== pieces[index])) for (const piece of sorted) layer.appendChild(piece);
}
