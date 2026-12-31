// Credits, laid out like a page of the manual. How to play is the illustrated manual in manual.js.
import { GAME_NAME } from "./config.js";
import { rainbow } from "./manual.js";
import { portrait } from "./portraits.js";

const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

// Set to true once the painted curtain call is in web/assets/ui (credits.webp, 900 x 900, and credits-tall.webp,
// 1000 x 700, for upright phones). Until then three racers picked at random take the bow.
const PAINTED = false;
const PAINTED_ALT = "A handful of racers take a wobbly bow on a small stage while one of them holds the curtain rope.";

function curtainCall(cast) {
  if (PAINTED) {
    return `<picture><source media="(orientation: portrait) and (max-width: 600px)" srcset="assets/ui/credits-tall.webp" width="1000" height="700" />
      <img class="credits-painted" src="assets/ui/credits.webp" width="900" height="900" alt="${PAINTED_ALT}" decoding="async" /></picture>`;
  }
  const ids = Object.keys(cast ?? {});
  const bowing = [];
  while (bowing.length < 3 && ids.length) bowing.push(ids.splice(Math.floor(Math.random() * ids.length), 1)[0]);
  return `<div class="credits-bow">${bowing.map((id) => `<figure>${portrait(id)}<figcaption>${esc(cast[id].name)}</figcaption></figure>`).join("")}</div>
    <p class="credits-thanks">Thanks for playing!</p>`;
}

export function creditsHtml(cast, back) {
  return `<div class="sheet credits" role="dialog" aria-modal="true" aria-label="Credits">
    <div class="credits-words">
      <h2 class="manual-heading">${rainbow("Credits")}</h2>
      <dl>
        <dt>${esc(GAME_NAME)}</dt>
        <dd>Made by Retro Redux. The racers, art, words, music and sounds are our own.</dd>
        <dt>Rules engine</dt>
        <dd>${link("https://github.com/pschonev/magsim", "magsim")} by Philipp Schoneville (${link("magsim-LICENSE.txt", "MIT")}), run in your browser by ${link("https://pyodide.org", "Pyodide")} (MPL 2.0).</dd>
        <dt>Play with friends</dt>
        <dd>${link("https://peerjs.com", "PeerJS")} (${link("peerjs-LICENSE.txt", "MIT")}).</dd>
        <dt>Lettering</dt>
        <dd>Fredoka, Nunito and the title screen's guest fonts (SIL Open Font License). Button words drawn with Super Sense and Super Feel by All Super Font.</dd>
        <dt>Source</dt>
        <dd>${link("https://github.com/Retro-Redux/roll_and_troll", "github.com/Retro-Redux/roll_and_troll")}</dd>
      </dl>
    </div>
    <div class="credits-side">${curtainCall(cast)}</div>
    <div class="credits-close">${back}</div>
  </div>`;
}
