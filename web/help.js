// How to play and Credits. All wording is our own and describes how this game's engine resolves things.
import { portrait } from "./portraits.js";
import { GAME_NAME, MIX_NAME, SECOND_SET_NAME } from "./config.js";

const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

const tile = (fill, inner) => `<svg class="help-tile" viewBox="0 0 100 100" aria-hidden="true"><rect class="space" x="5" y="5" width="90" height="90" rx="14" fill="${fill}"/>${inner}</svg>`;
const TILES = [
  [tile("#4cd187", '<text class="tile-mark" x="50" y="56">+2</text><text class="tile-sub" x="50" y="80">ahead</text>'), "Arrow ahead", "Stop here and you move that many more spaces."],
  [tile("#ff9140", '<text class="tile-mark" x="50" y="56">−2</text><text class="tile-sub" x="50" y="80">back</text>'), "Arrow back", "Stop here and you move back that many spaces."],
  [tile("#4aa8ff", '<text class="tile-mark" x="50" y="59">TRIP</text>'), "Trip", "Stop here and you trip."],
  [tile("#ff5fa2", '<path class="tile-star" transform="translate(50 50)" d="M0 -30 9 -10 31 -8 14 7 19 29 0 17 -19 29 -14 7 -31 -8 -9 -10z"/><text class="tile-num" x="50" y="58">1</text>'), "Star", "Stop here and you gain that many points."],
  [tile("#ffd23f", '<circle class="tile-portal" cx="50" cy="50" r="25"/><circle class="tile-portal inner" cx="50" cy="50" r="14"/><text class="tile-num portal" x="50" y="58">A</text>'), "Portal", "Stop here and you warp to the portal with the same letter. Arriving by portal does not send you back."],
];

export function helpHtml(cast, wildcards = []) {
  const racers = Object.entries(cast).sort((a, b) => a[1].name.localeCompare(b[1].name));
  return `<h2>How to play</h2>
  <nav class="help-nav"><a href="#help-goal">Goal</a><a href="#help-match">A match</a><a href="#help-turn">Your turn</a><a href="#help-track">The track</a><a href="#help-second">${esc(SECOND_SET_NAME)}</a><a href="#help-points">Points</a><a href="#help-words">Card words</a><a href="#help-clash">When powers clash</a><a href="#help-racers">Racer notes</a></nav>

  <section id="help-goal"><h3>Goal</h3>
    <p>Score the most points over four races. Every racer has one power that bends the rules, and the fun is in how those powers collide.</p></section>

  <section id="help-match"><h3>A match</h3>
    <ol class="help-steps">
      <li><b>Get four racers.</b> With <i>Draft them</i>, a line of racers is laid out, two for each player. Everyone takes one going around the table, then one more coming back the other way. A second line is laid out and drafted the same way, starting one seat along. With <i>Quick deal</i>, four are dealt to you.</li>
      <li><b>Pick one racer for each race.</b> A racer runs only once, so all four will race, and later races are worth more. The computer players pick theirs at the same time.</li>
      <li><b>Race.</b> Players take turns around the table. A roll-off decides who opens the first race. After that, the player whose racer was furthest behind, or knocked out first, opens the next one.</li>
      <li><b>Long races.</b> A race still going after the number of rounds set on the main menu (40 unless you change it) is called, and the racers furthest along take the open places. You are warned when 10, 5, 2 and 1 rounds are left.</li>
      <li><b>Score.</b> After the fourth race, the most points wins.</li>
    </ol></section>

  <section id="help-turn"><h3>Your turn</h3>
    <div class="help-pair" tabindex="0">${portrait("alchemist")}<div>
      <p>Press <b>Roll</b>. The number you roll is your <b>main move</b>: your racer moves that many spaces. The number counts down above your racer as it hops.</p>
      <p>If your power offers a choice, the game stops and asks you. <b>Pass</b> is there whenever using it is optional.</p>
      <p>If you are <b>tripped</b>, your next turn is spent getting back up: you skip that main move.</p></div></div></section>

  <section id="help-track"><h3>The track</h3>
    <p>The track runs once around the board from Start to Finish. Any number of racers can share a space. Some spaces do something when a racer <b>stops</b> on them. Passing over them does nothing.</p>
    <div class="help-tiles">${TILES.map(([svg, name, text]) => `<div>${svg}<b>${name}</b><span>${text}</span></div>`).join("")}</div></section>

  <section id="help-second"><h3>${esc(SECOND_SET_NAME)}</h3>
    <p>${esc(SECOND_SET_NAME)} is a second set of racers and two more tracks. On the main menu, <b>Racers</b> chooses which racers are dealt: ${esc(GAME_NAME)} for the first set, ${esc(SECOND_SET_NAME)} for the second, or ${esc(MIX_NAME)} for both shuffled together. <b>Tracks</b> chooses where you race: the first two tracks, the two ${esc(SECOND_SET_NAME)} tracks, or one race on each of the four.</p>
    <dl class="help-words">
      <dt>Portal Parade</dt><dd>Six pairs of portals. Stopping on a portal warps you to its partner, forwards or backwards.</dd>
      <dt>Wildcard Way</dt><dd>A plain track with one surprise. The first racer to move past space 13 turns over a wildcard, and its rule changes the rest of the race.</dd>
    </dl>
    ${wildcards.length ? `<h4 class="help-sub">The wildcards</h4><dl class="help-words">${wildcards.map((card) => `<dt class="help-wild">${card.art ? `<img src="assets/wildcards/${card.art}.webp" alt="" loading="lazy" />` : ""}${esc(card.title)}</dt><dd>${esc(card.rule)}</dd>`).join("")}</dl>` : ""}
    <p class="help-note">Points now travel with your racers: powers that count or take a player's points use your score in the match so far.</p></section>

  <section id="help-points"><h3>Points</h3>
    <div class="help-pair"><img src="assets/chips/gold-trophy-4.svg" alt="" /><div>
      <p>A race ends the moment a <b>second</b> racer reaches the Finish. First and second place earn the points shown on the trophy and rosette beside the track, and later races are worth more.</p>
      <p>Everyone else earns nothing for placing, but <b>bonus points</b> from star spaces and powers are kept whatever happens. The results screen after each race shows where each point came from.</p></div></div></section>

  <section id="help-words"><h3>Card words</h3>
    <dl class="help-words">
      <dt>Main move</dt><dd>The move you get from your roll on your own turn. Bonuses such as "+1 to my main move" change only this move, never a move that a power gives.</dd>
      <dt>Rolls a 1, rolls a 6</dt><dd>Powers that watch for a number look at the face of the die, before any bonus or penalty.</dd>
      <dt>Pass</dt><dd>A move that starts behind a racer and ends ahead of them. Starting on their space or stopping on it is not passing.</dd>
      <dt>Stop on</dt><dd>Where a move or a warp ends. Spaces crossed on the way do not count.</dd>
      <dt>Warp</dt><dd>Jumping straight to a space. A warp passes nobody, but arriving still counts as stopping there.</dd>
      <dt>Trip</dt><dd>A tripped racer skips its next main move. Tripping a racer who is already down adds nothing.</dd>
      <dt>Out of the race</dt><dd>That racer is removed for the rest of this race. It keeps any bonus points it already had.</dd>
    </dl></section>

  <section id="help-clash"><h3>When powers clash</h3>
    <ul class="help-list">
      <li><b>Several powers at the same moment</b> go in seat order, starting with the racer whose turn it is and continuing around the table.</li>
      <li><b>Chain reactions finish first.</b> If a power sets off another power, the new one is carried out fully before the game returns to what was waiting.</li>
      <li><b>A move finishes before anything reacts to it.</b> For example, a racer who passes Puddle completes the whole move and then trips.</li>
      <li><b>Optional powers ask.</b> "I may" means you choose each time. Powers without "may" always happen, even when they hurt you.</li>
      <li><b>Bonuses and penalties add up.</b> If several powers change the same main move, all of them apply. A main move can drop to zero, in which case the racer stays put.</li>
      <li><b>Nobody goes behind Start.</b> A move or warp that would end before Start ends on Start instead.</li>
      <li><b>Copied powers behave like the original.</b> Mirror, Mystery Box and Stunt Double use the copied power exactly as its own card describes.</li>
      <li><b>Endless loops are cut off.</b> If powers keep setting each other off without the board changing, the game stops the loop and play moves on.</li>
    </ul>
    <p class="help-note">During a race, click a racer in the list beside the track to read its power and its notes.</p></section>

  <section id="help-racers"><h3>Racer notes</h3>
    <p>The fine print for every racer: timing, limits and how it behaves with others.</p>
    <input class="help-search" type="search" placeholder="Search racers, powers or words such as trip" aria-label="Search racer notes" />
    <div class="help-racers">${racers.map(([id, racer]) => `<article tabindex="0" data-text="${esc(`${racer.name} ${racer.power} ${racer.summary} ${racer.details}`.toLowerCase())}">
      ${portrait(id)}<div><h4>${esc(racer.name)} <small>${esc(racer.power)}</small></h4><p>${esc(racer.summary)}</p><p class="fine">${esc(racer.details)}</p></div></article>`).join("")}
      <p class="help-empty" hidden>No racer matches that.</p></div></section>`;
}

export function wireHelp(root) {
  const search = root.querySelector(".help-search");
  const empty = root.querySelector(".help-empty");
  search?.addEventListener("input", () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const entry of root.querySelectorAll(".help-racers article")) {
      entry.hidden = !words.every((word) => entry.dataset.text.includes(word));
      if (!entry.hidden) shown += 1;
    }
    if (empty) empty.hidden = shown > 0;
  });
  for (const link of root.querySelectorAll(".help-nav a")) {
    link.addEventListener("click", (event) => { event.preventDefault(); root.querySelector(link.getAttribute("href"))?.scrollIntoView({ behavior: "smooth", block: "start" }); });
  }
}

export function creditsHtml() {
  return `<h2>Credits</h2>
  <section><h3>${esc(GAME_NAME)}</h3>
    <p>Name, racers, card text, artwork, music, sounds and screens are original to this project, made by Retro Redux.</p></section>
  <section><h3>Rules engine</h3>
    <p>Races are run by <a href="https://github.com/pschonev/magsim" target="_blank" rel="noopener">magsim</a> by Philipp Schoneville, used under the MIT license. <a href="magsim-LICENSE.txt" target="_blank" rel="noopener">License text</a>.</p>
    <p>The engine runs in your browser with <a href="https://pyodide.org" target="_blank" rel="noopener">Pyodide</a> (Mozilla Public License 2.0).</p></section>
  <section><h3>Fonts</h3>
    <p>The title screen's alternate fonts are used under the SIL Open Font License 1.1: Shrikhand, Monoton, Bungee Shade, Righteous, Lobster, Rye, Modak and Fascinate, by their respective designers.</p></section>
  <section><h3>Source</h3>
    <p><a href="https://github.com/Retro-Redux/roll_and_troll" target="_blank" rel="noopener">github.com/Retro-Redux/roll_and_troll</a></p></section>`;
}
