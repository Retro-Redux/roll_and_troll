// Credits, laid out like a page of the manual. How to play is the illustrated manual in manual.js.
import { GAME_NAME } from "./config.js";
import { rainbow } from "./manual.js";

const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

/** A link that opens a new, partly filled-in problem report in another tab, so a match in progress is kept.
    Nothing is sent until the player presses the button there; the device line is theirs to delete. */
export function reportLink(text) {
  const body = `What happened?\n\n\nWhat were you doing just before?\n\n\nPlaying alone or with friends?\n\n\nDevice (delete this line if you like): ${navigator.userAgent}`;
  return link(`https://github.com/Retro-Redux/roll_and_troll/issues/new?title=${encodeURIComponent("Something broke: ")}&body=${encodeURIComponent(body)}`, text);
}

// The painted curtain call: square beside the words, and a wide one under them on upright phones.
const PAINTED_ALT = "Four racers take a bow on a small stage and it is going wrong: Peacock waves at the wrong side, Ram has tipped over onto its head, Flower holds a bouquet upside down, and Firecracker is tangled in the curtain rope with its fuse lit.";

function curtainCall() {
  return `<picture><source media="(orientation: portrait) and (max-width: 600px)" srcset="assets/ui/credits-tall.webp" width="1000" height="700" />
    <img class="credits-painted" src="assets/ui/credits.webp" width="900" height="900" alt="${PAINTED_ALT}" decoding="async" /></picture>`;
}

export function creditsHtml(back) {
  return `<div class="sheet credits" role="dialog" aria-modal="true" aria-label="Credits">
    <div class="credits-words">
      <h2 class="manual-heading">${rainbow("Credits")}</h2>
      <dl>
        <dt>${esc(GAME_NAME)}</dt>
        <dd>Made by Retro Redux. The racers, art, words, music and sounds are our own.</dd>
        <dt>Rules engine</dt>
        <dd>${link("https://github.com/pschonev/magsim", "magsim")} by Philipp Schoneville (${link("magsim-LICENSE.txt", "MIT")}), run in your browser by ${link("https://pyodide.org", "Pyodide")} (MPL 2.0).</dd>
        <dt>Play with friends</dt>
        <dd>${link("https://peerjs.com", "PeerJS")} (${link("peerjs-LICENSE.txt", "MIT")}). The invite picture in the lobby is drawn with QR Code Generator by Kazuhiko Arase (${link("qrcode-generator-LICENSE.txt", "MIT")}). QR Code is a registered trademark of DENSO WAVE INCORPORATED.</dd>
        <dt>Chat emoji</dt>
        <dd>${link("https://github.com/googlefonts/noto-emoji", "Noto Emoji")} by Google (${link("noto-emoji-LICENSE.txt", "open licenses")}).</dd>
        <dt>Fonts</dt>
        <dd>Under the ${link("fonts-LICENSES.txt", "SIL Open Font License")}.</dd>
        <dt>Source</dt>
        <dd>${link("https://github.com/Retro-Redux/roll_and_troll", "On GitHub")}. Something broke? ${reportLink("Tell us")}.</dd>
      </dl>
    </div>
    <div class="credits-side">${curtainCall()}</div>
    <div class="credits-close">${back}</div>
  </div>`;
}
