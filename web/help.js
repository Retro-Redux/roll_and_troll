// Credits. How to play is the illustrated manual in manual.js.
import { GAME_NAME } from "./config.js";

const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

export function creditsHtml() {
  return `<h2>Credits</h2>
  <section><h3>${esc(GAME_NAME)}</h3>
    <p>Name, racers, card text, artwork, music, sounds and screens are original to this project, made by Retro Redux.</p></section>
  <section><h3>Rules engine</h3>
    <p>Races are run by <a href="https://github.com/pschonev/magsim" target="_blank" rel="noopener">magsim</a> by Philipp Schoneville, used under the MIT license. <a href="magsim-LICENSE.txt" target="_blank" rel="noopener">License text</a>.</p>
    <p>The engine runs in your browser with <a href="https://pyodide.org" target="_blank" rel="noopener">Pyodide</a> (Mozilla Public License 2.0).</p>
    <p>Games with friends connect your devices with <a href="https://peerjs.com" target="_blank" rel="noopener">PeerJS</a> (MIT license). <a href="peerjs-LICENSE.txt" target="_blank" rel="noopener">License text</a>. The invite picture in the lobby is drawn with QR Code Generator by Kazuhiko Arase (MIT license). <a href="qrcode-generator-LICENSE.txt" target="_blank" rel="noopener">License text</a>. QR Code is a registered trademark of DENSO WAVE INCORPORATED.</p>
    <p>The emoji in the chat are pictures from Google's <a href="https://github.com/googlefonts/noto-emoji" target="_blank" rel="noopener">Noto Emoji</a>, used under that project's open licenses (SIL Open Font License 1.1 and Apache License 2.0). <a href="noto-emoji-LICENSE.txt" target="_blank" rel="noopener">License text</a>.</p></section>
  <section><h3>Fonts</h3>
    <p>Headings and buttons are set in Fredoka and the rest in Nunito, both under the SIL Open Font License 1.1. The words on the start, Play, Roll, Get up, Next race, Final scores, Play again and Main menu buttons are pictures drawn with Super Sense and Super Feel by All Super Font.</p>
    <p>The title screen's alternate fonts are used under the SIL Open Font License 1.1: Shrikhand, Monoton, Bungee Shade, Righteous, Lobster, Rye, Modak and Fascinate, by their respective designers.</p></section>
  <section><h3>Source</h3>
    <p><a href="https://github.com/Retro-Redux/roll_and_troll" target="_blank" rel="noopener">github.com/Retro-Redux/roll_and_troll</a></p></section>`;
}
