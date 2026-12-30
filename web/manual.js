// The illustrated manual: How to play as a book of pages you flick through.
// All wording is our own and describes how this game's engine resolves things.
import { portrait } from "./portraits.js";
import { GAME_NAME, MIX_NAME, SECOND_SET_NAME } from "./config.js";

const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

// Kept in step with server/src/derby/match.py (TRACK_TITLES, REWARDS, HAND_SIZE, DRAFT_PICKS, STALL_ROUNDS) by server/tests/test_manual.py.
const TRACKS = { sunny: "Sunny Sprint", tangle: "Tangle Trail", wildcard: "Wildcard Way", portal: "Portal Parade" };
const RACE_POINTS = [[3, 1], [4, 2], [4, 2], [5, 3]];
const HAND_SIZE = 4;
const DRAFT_PICKS = 2;
const STALL_ROUNDS = 40;

// The approved paintings in web/assets/manual, by page id: what each one shows, for people who cannot see it.
const PAINTED = {
  cover: "Six racers charge toward you along a rainbow track that spirals away behind them, with two dice tumbling overhead.",
  chaos: "A racer blasts ahead on a shower of sparks, another charges head down through a traffic cone, and a third sneaks along behind.",
  roll: "A die showing four bounces along a rainbow track, leaving four marks, and a snail hops after it.",
  powers: "Three comic panels: a racer slips over a puddle, a metronome strides past a forgotten die, and a jar of molasses leaves a sticky trail that holds another racer's feet.",
  "four-races": "Four finish flags, each bigger than the last, and two racers leaping with a gold trophy between them.",
  setup: "A racer unrolls a small rainbow track like a carpet beside a die, a trophy chip and a few cards.",
  race: "Two racers stretch for a chequered finish ribbon.",
  example: "A thorn bush waits on the left, a puddle slides backwards toward it, and a ram charges away to the right.",
  final: "A racer on a winner's block lifts a huge gold trophy.",
  second: "One racer rides out of a purple portal while another disappears into a second one.",
  odds: "A referee blows a whistle and holds up a card, half buried in paper scrolls.",
};
// The flat colour each full-page painting is painted on, for the space around it on screens that are not 16:10.
const GROUND = { cover: "#6c05be", chaos: "#fc5601", roll: "#03e9e7", powers: "#05d104", "four-races": "#f40291" };

const COLOURS = ["#ff3d7f", "#ff8a1f", "#ffc914", "#3ecf6e", "#19b5fe", "#a45cff"];
const rainbow = (text) => {
  let step = 0;
  return `<span aria-hidden="true">${[...text].map((ch) => (ch === " " ? " " : `<i style="color:${COLOURS[step++ % COLOURS.length]}">${esc(ch)}</i>`)).join("")}</span><span class="manual-sr">${esc(text)}</span>`;
};
const name = (cast, id) => esc(cast[id]?.name ?? id);
const tileIcon = (icon, fill, mark = "") => `<span class="manual-tile" style="background:${fill}"><img src="assets/tiles/${icon}.webp" alt="" />${mark ? `<b>${mark}</b>` : ""}</span>`;
const die = (face) => `<img class="manual-die" src="assets/dice/die-${face}.webp" alt="A die showing ${face}" />`;

const painting = (id, size) => `<img class="manual-painted" src="assets/manual/${id}.webp" width="${size[0]}" height="${size[1]}" alt="${esc(PAINTED[id])}" decoding="async" />`;
// The square picture on a rule page.
const scene = (id) => painting(id, [900, 900]);

// The big picture pages that open the book: one sentence, one painting. The painting is always shown whole.
// `lede` is what goes with the painting (the sentence, or the cover's logo) and `extra` is anything laid over it.
function panel(id, title, lede, extra = "") {
  return { id, title, kind: `panel ${id}`, ground: GROUND[id], html: `${lede}<figure class="manual-plate">${painting(id, [1600, 1000])}</figure>${extra}` };
}
const headline = (text) => `<h3 class="manual-headline">${text}</h3>`;

// The rule pages: words on the left, a picture or a diagram on the right.
function rules(id, title, body, side = "", wide = false) {
  return { id, title, kind: wide ? "rules wide" : "rules", html: `<div class="manual-words"><h3 class="manual-heading">${rainbow(title)}</h3>${body}</div>${side ? `<div class="manual-side">${side}</div>` : ""}` };
}

function snakeDiagram() {
  const seats = ["You", "Player 2", "Player 3", "Player 4"];
  const row = (seat, pick, index) => `<li style="--c:${COLOURS[index % COLOURS.length]}"><b>${seat}</b><span>picks ${pick}</span></li>`;
  return `<div class="manual-snake" role="img" aria-label="With four players, picks go from the first player to the fourth, then come back from the fourth to the first. A second line of racers is drafted the same way.">
    <ol>${seats.map((seat, index) => row(seat, ["1st", "2nd", "3rd", "4th"][index], index)).join("")}</ol>
    <span class="manual-turn" aria-hidden="true">↓ then back up ↑ and again with a fresh line</span>
    <ol>${seats.map((seat, index) => row(seat, ["8th", "7th", "6th", "5th"][index], index)).join("")}</ol></div>`;
}

// A strip of track with racers standing on it, for the worked example.
function strip(cast, from, to, standing, caption) {
  let cells = "";
  for (let space = from; space <= to; space += 1) {
    const here = standing[space] ?? [];
    cells += `<div class="manual-space" style="--c:${COLOURS[space % COLOURS.length]}"><small>${space}</small>${here.map(([id, down]) => `<span class="${down ? "down" : ""}" title="${name(cast, id)}${down ? ", tripped" : ""}">${portrait(id, { face: true })}</span>`).join("")}</div>`;
  }
  return `<figure class="manual-strip"><div>${cells}</div><figcaption>${caption}</figcaption></figure>`;
}

// The racer pages: every racer's card, twelve to a page, without the fine print. A card opens large with its notes.
// Portraits are put in only when a page is near, so 72 cards cost nothing until they are looked at.
const CARDS_PER_PAGE = 12;
function racerPages(cast) {
  const sets = [["base", `${GAME_NAME} racers`], ["second", `${SECOND_SET_NAME} racers`]];
  return sets.flatMap(([set, title]) => {
    const ids = Object.keys(cast).filter((id) => (cast[id].set ?? "base") === set).sort((a, b) => cast[a].name.localeCompare(cast[b].name));
    const count = Math.ceil(ids.length / CARDS_PER_PAGE);
    return Array.from({ length: count }, (_, part) => {
      const shown = ids.slice(part * CARDS_PER_PAGE, (part + 1) * CARDS_PER_PAGE);
      const label = count > 1 ? `${title}, ${part + 1} of ${count}` : title;
      return { id: `racers-${set}-${part + 1}`, title: label, kind: "rules wide cards", html: `<h3 class="manual-heading">${rainbow(title)}${count > 1 ? `<small>${part + 1} of ${count}</small>` : ""}</h3>
        <div class="manual-cards">${shown.map((id) => `<button class="card" data-zoom="${id}" aria-label="${name(cast, id)}: ${esc(cast[id].power)}. ${esc(cast[id].summary)} Open for its notes.">
          <span class="card-art" data-art="${id}"></span><span class="card-name">${name(cast, id)}</span><span class="card-power">${esc(cast[id].power)}</span><span class="card-text">${esc(cast[id].summary)}</span></button>`).join("")}</div>` };
    });
  });
}

function pages(cast, wildcards) {
  const racers = Object.entries(cast).sort((a, b) => a[1].name.localeCompare(b[1].name));
  // The powers painting has three panels, left to right, and leaves room under each for that racer's own card text.
  const caption = (id) => `<li><b>${name(cast, id)}</b> ${esc(cast[id]?.summary ?? "")}</li>`;
  const pointsRows = RACE_POINTS.map(([first, second], race) => `<tr><th>Race ${race + 1}</th><td>${first}</td><td>${second}</td></tr>`).join("");
  return [
    panel("cover", "Cover", `<div class="manual-cover"><img src="assets/logo.png" alt="${esc(GAME_NAME)}" /><p>The illustrated manual</p>
      <small><span class="manual-keys">Press the arrow keys, or swipe, to turn the page.</span><span class="manual-touch">Swipe to turn the page.</span></small></div>`),
    panel("chaos", "A race of pure mischief", headline(`${esc(GAME_NAME)} is a dice race where nothing goes to plan.`)),
    panel("roll", "Roll and hop", headline("Roll the die. Hop that many spaces.")),
    panel("powers", "Every racer bends the rules", headline("But every racer has a power that bends the rules."), `<ul class="manual-captions">${caption("banana")}${caption("legs")}${caption("gunk")}</ul>`),
    panel("four-races", "Four races", headline("Race four times. Whoever has the most points wins.")),

    rules("setup", "Set up a match", `
      <p>Everything a table would need is already laid out. You only choose how to play on the main menu.</p>
      <dl class="help-words">
        <dt>Computer opponents</dt><dd>One to five. More players means more powers on the track at once.</dd>
        <dt>Getting your racers</dt><dd><i>Draft them</i> to pick your own team, or <i>Quick deal</i> to be handed one.</dd>
        <dt>Racers</dt><dd>${esc(GAME_NAME)} for the first set, ${esc(SECOND_SET_NAME)} for the second, or ${esc(MIX_NAME)} for both shuffled together.</dd>
        <dt>Tracks</dt><dd>The first two tracks, the two ${esc(SECOND_SET_NAME)} tracks, or one race on each of the four. A pair of tracks takes turns: one, the other, and round again.</dd>
        <dt>Long races</dt><dd>How many rounds a race may run before it is called. ${STALL_ROUNDS} unless you change it.</dd>
      </dl>
      <p class="help-note">Speed and sound are on the main menu too, and in the Menu during a match.</p>`,
    scene("setup")),

    rules("team", "Build your team", `
      <p>Everyone gets <b>${HAND_SIZE} racers</b>, one for each race. Each runs once, so all ${HAND_SIZE} will race.</p>
      <p><b>Draft them.</b> A line of racers is laid out face up, ${DRAFT_PICKS} for every player. Everyone takes one going around the table, then one more coming back the other way.</p>
      <p>That is a <b>snake</b>: whoever picks last picks again straight away, so nobody is stuck at the back of the queue.</p>
      <p>Then a fresh line is laid out and drafted the same way, starting one seat along.</p>
      <p><b>Quick deal.</b> ${HAND_SIZE} racers are dealt to each player and you go straight to the track.</p>
      <p class="help-note">Click any card to read the racer's power and its fine print before you choose.</p>`,
    snakeDiagram()),

    rules("race", "Race!", `
      <p>Before each race, <b>pick one racer</b> from your team. The computer players pick theirs at the same time, and all of them start on Start.</p>
      <p>Later races are worth more points, so think about saving your best racer.</p>
      <p>Players take turns around the table: roll, move, and watch the powers go off.</p>
      <p>The race ends <b>the moment a second racer reaches the Finish</b>. First and second place score. Everybody else was just there for the mischief.</p>
      <p class="help-note">A roll-off decides who opens the first race. After that, the player whose racer was furthest behind, or knocked out first, opens the next one.</p>`,
    scene("race")),

    rules("turn", "Your turn", `
      <div class="help-pair" id="help-turn" tabindex="0">${portrait("alchemist")}<div>
      <p>Press <b>Roll</b>. The number you roll is your <b>main move</b>: your racer moves that many spaces. The number counts down above your racer as it hops.</p>
      <p>Racers move in plenty of other ways too. Many powers care only about the main move, so watch for those two words on a card.</p></div></div>
      <p>If your power offers a choice, the game stops and asks you. <b>Pass</b> is there whenever using it is optional.</p>
      <p>If you are <b>tripped</b>, your next turn is spent getting back up: you skip that main move, though your power keeps working.</p>`,
    `<div class="manual-roll" aria-hidden="true">${die(3)}<span>3 … 2 … 1</span></div>`),

    rules("collide", "When powers collide", `
      <p>A power can go off because you chose to use it, because something set it off, or simply all the time.</p>
      <ul class="help-list">
        <li><b>Several things at the same moment</b> go in this order: the track's spaces first, then the racer whose turn it is, then the other racers around the table.</li>
        <li><b>Chain reactions finish first.</b> If a power sets off another power, the new one is carried out fully before the game returns to what was waiting.</li>
        <li><b>A move finishes before anything reacts to it.</b> Tripping never cuts a move short.</li>
        <li><b>Optional powers ask.</b> "I may" means you choose each time. Powers without "may" always happen, even when they hurt you.</li>
      </ul>`,
    `<ol class="manual-order"><li style="--c:#3ecf6e"><small>1st</small>Track spaces</li><li style="--c:#ffc914"><small>2nd</small>Whose turn it is</li><li style="--c:#19b5fe"><small>3rd</small>Everyone else, around the table</li></ol>`),

    rules("example", "For example", `
      <p>It is ${name(cast, "centaur")}'s turn. ${name(cast, "centaur")} stands on space 3 beside ${name(cast, "baba_yaga")} and rolls a <b>4</b>.</p>
      <ol class="help-steps">
        <li>${name(cast, "centaur")} hops to space 7, passing ${name(cast, "banana")} on the way.</li>
        <li>${name(cast, "centaur")}'s power sends anyone it passes back 2, so ${name(cast, "banana")} slides back to space 3.</li>
        <li>${name(cast, "baba_yaga")} is waiting there, and anyone who stops on ${name(cast, "baba_yaga")}'s space trips. Down goes ${name(cast, "banana")}.</li>
        <li>${name(cast, "banana")} trips any racer that passes. ${name(cast, "centaur")} finished the whole move first, and now trips too.</li>
      </ol>
      <p>One roll, two racers on the floor, and ${name(cast, "baba_yaga")} never moved.</p>`,
    `${scene("example")}${strip(cast, 3, 7, { 3: [["baba_yaga"], ["centaur"]], 5: [["banana"]] }, "Before the roll")}${strip(cast, 3, 7, { 3: [["baba_yaga"], ["banana", true]], 7: [["centaur", true]] }, "After it")}`),

    rules("after", "After the race", `
      <p>First place takes the trophy and second place takes the rosette. The points on them grow as the match goes on.</p>
      <p>Everyone else earns nothing for placing, but <b>bonus points</b> from star spaces and powers are kept whatever happens.</p>
      <p>The results screen shows where every point came from. Then everyone picks a fresh racer, and the racers that just ran are done for the match.</p>`,
    `<table class="manual-points"><thead><tr><th></th><th><img src="assets/chips/gold.webp" alt="" />1st</th><th><img src="assets/chips/silver.webp" alt="" />2nd</th></tr></thead><tbody>${pointsRows}</tbody></table>`),

    rules("final", "Final scores", `
      <p>When the fourth race ends, the match is over. <b>Whoever has the most points wins.</b></p>
      <p>If the top scores are tied, the win is shared. Celebrate together.</p>
      <p>The final screen counts every player's points race by race, so you can see where the match was won.</p>`,
    scene("final")),

    rules("track", "The track", `
      <p>The track runs once around the board from Start to Finish. Any number of racers can share a space.</p>
      <p>Some spaces do something when a racer <b>stops</b> on them. Passing over them does nothing.</p>
      <div class="manual-tiles">
        <div>${tileIcon("forward", "#3ecf6e", "2")}<b>Arrow ahead</b><span>Move that many more spaces.</span></div>
        <div>${tileIcon("back", "#ff8a1f", "2")}<b>Arrow back</b><span>Move back that many spaces.</span></div>
        <div>${tileIcon("trip", "#19b5fe")}<b>Trip</b><span>You trip.</span></div>
        <div>${tileIcon("star", "#ff3d7f", "1")}<b>Star</b><span>Gain that many points.</span></div>
        <div>${tileIcon("portal", "#ffc914", "A")}<b>Portal</b><span>Warp to the portal with the same letter.</span></div>
        <div>${tileIcon("wildcard", "#a45cff")}<b>Wildcard</b><span>The first racer past it turns over a card.</span></div>
      </div>
      <p class="help-note">${esc(TRACKS.sunny)} is a plain track. ${esc(TRACKS.tangle)} has the arrows, trips and stars. An arrow's move is a separate move, never part of your main move.</p>`, "", true),

    rules("second", SECOND_SET_NAME, `
      <p>${esc(SECOND_SET_NAME)} is a second set of racers and two more tracks. Play it on its own or shuffle it into the first set.</p>
      <dl class="help-words">
        <dt>${esc(TRACKS.portal)}</dt><dd>Six pairs of portals. Stopping on a portal warps you to its partner, forwards or backwards. Arriving by portal does not send you back.</dd>
        <dt>${esc(TRACKS.wildcard)}</dt><dd>A plain track with one surprise. The first racer to move past space 13 turns over a wildcard, and its rule changes the rest of the race.</dd>
      </dl>
      <p>With every track switched on, a match visits ${esc(TRACKS.sunny)}, ${esc(TRACKS.tangle)}, ${esc(TRACKS.wildcard)} and ${esc(TRACKS.portal)}, in that order.</p>
      <p class="help-note">Points travel with your racers: powers that count or take a player's points use your score in the match so far.</p>`,
    scene("second")),

    rules("wildcards", "The wildcards", `
      <p>One of these turns over in every race on ${esc(TRACKS.wildcard)}. Nobody knows which until it happens.</p>
      ${wildcards.length ? `<dl class="manual-wilds">${wildcards.map((card) => `<div><dt class="help-wild">${card.art ? `<img src="assets/wildcards/${card.art}.webp" alt="" loading="lazy" />` : ""}${esc(card.title)}</dt><dd>${esc(card.rule)}</dd></div>`).join("")}</dl>` : `<p>The cards are listed here once the game has loaded them.</p>`}`, "", true),

    rules("words", "Card words", `
      <dl class="help-words">
        <dt>Main move</dt><dd>The move you get from your roll on your own turn. Bonuses such as "+1 to my main move" change only this move, never a move that a power gives.</dd>
        <dt>Rolls a 1, rolls a 6</dt><dd>Powers that watch for a number look at the face of the die, before any bonus or penalty.</dd>
        <dt>Ahead, behind</dt><dd>Closer to the Finish, or closer to Start. Racers sharing a space are neither.</dd>
        <dt>Pass</dt><dd>A move that starts behind a racer and ends ahead of them. Starting on their space or stopping on it is not passing.</dd>
        <dt>Stop on</dt><dd>Where a move or a warp ends. Spaces crossed on the way do not count.</dd>
        <dt>Warp</dt><dd>Jumping straight to a space. A warp passes nobody, but arriving still counts as stopping there.</dd>
        <dt>Trip</dt><dd>A tripped racer skips its next main move. Tripping a racer who is already down adds nothing.</dd>
        <dt>Out of the race</dt><dd>That racer is removed for the rest of this race. It keeps any bonus points it already had.</dd>
      </dl>`, "", true),

    rules("odds", "Odds and ends", `
      <ul class="help-list">
        <li><b>Bonuses and penalties add up.</b> If several powers change the same main move, all of them apply. A main move can drop to zero, in which case the racer stays put.</li>
        <li><b>Nobody goes behind Start.</b> A move or warp that would end before Start ends on Start instead.</li>
        <li><b>Copied powers behave like the original.</b> ${name(cast, "copycat")}, ${name(cast, "egg")} and ${name(cast, "twin")} use the copied power exactly as its own card describes.</li>
        <li><b>Endless loops are cut off.</b> If powers keep setting each other off without the board changing, the game stops the loop and play moves on.</li>
        <li><b>A race that runs too long is called.</b> When it reaches the round limit set on the main menu, the racers furthest along take the open places. You are warned when 10, 5, 2 and 1 rounds are left.</li>
      </ul>
      <p class="help-note">During a race, click a racer in the list beside the track to read its power and its notes.</p>`,
    scene("odds")),

    ...racerPages(cast),

    rules("notes", "Racer notes", `
      <p>The fine print for every racer: timing, limits and how it behaves with others. Search by name, power or any word.</p>
      <input class="help-search" type="search" placeholder="Search racers, powers or words such as trip" aria-label="Search racer notes" />
      <div class="help-racers">${racers.map(([id, racer]) => `<article tabindex="0" data-text="${esc(`${racer.name} ${racer.power} ${racer.summary} ${racer.details}`.toLowerCase())}">
        ${portrait(id)}<div><h4>${esc(racer.name)} <small>${esc(racer.power)}</small></h4><p>${esc(racer.summary)}</p><p class="fine">${esc(racer.details)}</p></div></article>`).join("")}
        <p class="help-empty" hidden>No racer matches that.</p></div>`, "", true),
  ];
}

const KEY = "rollandtroll-manual-page";
const remembered = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const remember = (id) => { try { localStorage.setItem(KEY, id); } catch { /* private browsing */ } };

export function manualHtml(cast, wildcards = [], closeLabel = "Close") {
  const book = pages(cast, wildcards);
  return `<div class="manual" role="dialog" aria-modal="true" aria-label="How to play" tabindex="-1">
    <header class="manual-bar">
      <button class="manual-icon" data-manual="index" aria-expanded="false" aria-controls="manual-index" aria-label="Contents"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h11"/></svg></button>
      <h2>How to play</h2>
      <span class="manual-count" aria-live="polite"></span>
      <button class="chip-button" data-action="layer-back">${esc(closeLabel)}</button>
    </header>
    <div class="manual-view">
      <div class="manual-track">${book.map((page, index) => `<section class="manual-page ${page.kind}" data-page="${page.id}"${page.ground ? ` style="--ground:${page.ground}"` : ""} aria-label="Page ${index + 1}: ${esc(page.title)}">${page.html}</section>`).join("")}</div>
      <div class="manual-zoom" role="dialog" aria-modal="true" aria-label="Racer card" hidden></div>
      <nav class="manual-index" id="manual-index" aria-label="Contents" hidden><ol>${book.map((page, index) => `<li><button data-goto="${index}"><small>${index + 1}</small>${esc(page.title)}</button></li>`).join("")}</ol></nav>
    </div>
    <footer class="manual-foot">
      <button class="manual-icon" data-manual="prev" aria-label="Previous page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
      <div class="manual-progress" aria-hidden="true"><i></i></div>
      <button class="manual-icon" data-manual="next" aria-label="Next page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
    </footer>
  </div>`;
}

// Where a page comes to rest after a push: a spring that overshoots by a few hundredths of a page and settles.
// Positions are in pages. Returns one position per 1/60 s.
export function settle(from, to, velocity = 0) {
  const stiffness = 210;
  // Long jumps are damped harder, so the overshoot stays a sliver of one page however far the book travels.
  const overshoot = Math.min(0.035 / Math.max(1, Math.abs(to - from)), 0.035);
  const log = -Math.log(overshoot);
  const damping = 2 * Math.sqrt(stiffness) * (log / Math.sqrt(Math.PI ** 2 + log ** 2));
  const frames = [];
  let position = from;
  let speed = velocity;
  for (let step = 0; step < 240; step += 1) {
    for (let fine = 0; fine < 4; fine += 1) {
      speed += (-stiffness * (position - to) - damping * speed) / 240;
      position += speed / 240;
    }
    frames.push(position);
    if (Math.abs(position - to) < 0.0008 && Math.abs(speed) < 0.01) break;
  }
  frames.push(to);
  return frames;
}

export function wireManual(root, cast = {}) {
  const manual = root.querySelector(".manual");
  const zoom = manual.querySelector(".manual-zoom");
  const view = manual.querySelector(".manual-view");
  const track = manual.querySelector(".manual-track");
  const sheets = [...track.children];
  const index = manual.querySelector(".manual-index");
  const indexButton = manual.querySelector('[data-manual="index"]');
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let current = Math.max(0, sheets.findIndex((sheet) => sheet.dataset.page === remembered()));
  let resting = current; // where the track is drawn, in pages
  let motion = null;

  const place = (position) => { resting = position; track.style.transform = `translateX(${(-position * 100).toFixed(3)}%)`; };
  const where = () => {
    if (!motion) return resting;
    const matrix = new DOMMatrixReadOnly(getComputedStyle(track).transform);
    return -matrix.m41 / (view.clientWidth || 1);
  };
  function stop() {
    if (!motion) return;
    const position = where();
    motion.cancel();
    motion = null;
    place(position);
  }
  function show() {
    sheets.forEach((sheet, at) => {
      sheet.inert = at !== current;
      if (Math.abs(at - current) <= 1) for (const art of sheet.querySelectorAll("[data-art]:empty")) art.innerHTML = portrait(art.dataset.art);
    });
    // A page that has slid away cannot keep the keyboard, or the arrow keys would stop turning pages.
    if (manual.isConnected && document.activeElement?.closest?.(".manual-page[inert]")) manual.focus({ preventScroll: true });
    manual.querySelector(".manual-count").textContent = `${current + 1} / ${sheets.length}`;
    manual.querySelector(".manual-progress i").style.width = `${((current + 1) / sheets.length) * 100}%`;
    manual.querySelector('[data-manual="prev"]').setAttribute("aria-disabled", String(current === 0));
    manual.querySelector('[data-manual="next"]').setAttribute("aria-disabled", String(current === sheets.length - 1));
    for (const button of index.querySelectorAll("button")) button.toggleAttribute("aria-current", Number(button.dataset.goto) === current);
    remember(sheets[current].dataset.page);
  }
  // Move to a page. `velocity` is in pages per second, carried over from a swipe.
  function go(target, velocity = 0) {
    const bumped = target < 0 || target >= sheets.length;
    const next = Math.min(Math.max(target, 0), sheets.length - 1);
    const from = where();
    stop();
    current = next;
    show();
    if (calm.matches) return place(next);
    // Asking for a page past either end gives the book a small shove that springs back.
    const frames = settle(from, next, bumped && !velocity ? Math.sign(target - next) * 1.1 : velocity);
    place(next);
    motion = track.animate(frames.map((position) => ({ transform: `translateX(${(-position * 100).toFixed(3)}%)` })), { duration: (frames.length - 1) * (1000 / 60), easing: "linear" });
    const mine = motion;
    mine.onfinish = () => { if (motion === mine) motion = null; };
  }
  function toggleIndex(open = index.hidden) {
    index.hidden = !open;
    indexButton.setAttribute("aria-expanded", String(open));
    if (open) (index.querySelector("[aria-current]") ?? index.querySelector("button")).focus(); else indexButton.focus();
  }

  // Card text is shrunk until it fits its box, as on the game's own cards.
  function fitCards() {
    let labels = [...manual.querySelectorAll(".card-name, .card-power, .card-text")];
    for (const label of labels) label.style.removeProperty("font-size");
    for (let step = 1; labels.length && step <= 12; step += 1) {
      labels = labels.filter((label) => label.scrollWidth > label.clientWidth || label.scrollHeight > label.clientHeight);
      const sizes = labels.map((label) => parseFloat(getComputedStyle(label).fontSize) * 0.96);
      labels.forEach((label, at) => { label.style.fontSize = `${sizes[at]}px`; });
    }
  }
  const refit = () => { if (manual.isConnected) fitCards(); else removeEventListener("resize", refit); };
  addEventListener("resize", refit);
  document.fonts?.ready.then(refit);

  // A racer's card, large, with its notes.
  let zoomedFrom = null;
  function openCard(id, from) {
    const racer = cast[id];
    if (!racer) return;
    zoomedFrom = from;
    zoom.setAttribute("aria-label", racer.name);
    zoom.innerHTML = `<div class="manual-zoom-box"><div class="card"><span class="card-art">${portrait(id)}</span><span class="card-name">${esc(racer.name)}</span><span class="card-power">${esc(racer.power)}</span><span class="card-text">${esc(racer.summary)}</span></div>
      <div class="manual-zoom-text"><h3>${esc(racer.name)}</h3><p><b>${esc(racer.power)}.</b> ${esc(racer.summary)}</p><p class="fine">${esc(racer.details ?? "")}</p><button class="chip-button" data-zoom-close>Back to the racers</button></div></div>`;
    zoom.hidden = false;
    fitCards();
    zoom.querySelector("button").focus();
  }
  function closeCard() {
    if (zoom.hidden) return false;
    zoom.hidden = true;
    zoom.innerHTML = "";
    zoomedFrom?.focus();
    return true;
  }

  place(current);
  show();
  fitCards();

  manual.addEventListener("click", (event) => {
    if (event.target.closest("[data-zoom-close]") || event.target === zoom) return void closeCard();
    const card = event.target.closest("[data-zoom]");
    if (card) return openCard(card.dataset.zoom, card);
    const button = event.target.closest("[data-manual], [data-goto]");
    if (!button) { if (!index.hidden && !event.target.closest(".manual-index")) toggleIndex(false); return; }
    if (button.dataset.goto) { toggleIndex(false); return go(Number(button.dataset.goto)); }
    if (button.dataset.manual === "index") return toggleIndex();
    go(current + (button.dataset.manual === "next" ? 1 : -1));
  });
  manual.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && closeCard()) return event.stopPropagation();
    if (event.key === "Escape" && !index.hidden) { event.stopPropagation(); return toggleIndex(false); }
    if (!zoom.hidden) return;
    if (event.target.matches("input")) return;
    const step = { ArrowRight: 1, ArrowLeft: -1, PageDown: 1, PageUp: -1 }[event.key];
    if (step) { event.preventDefault(); go(current + step); }
    else if (event.key === "Home") { event.preventDefault(); go(0); }
    else if (event.key === "End") { event.preventDefault(); go(sheets.length - 1); }
  });

  // Only the track moves the pages. If the browser scrolls the page area itself, put it back.
  for (const box of [view, manual]) box.addEventListener("scroll", () => { box.scrollLeft = 0; box.scrollTop = 0; });

  // Swiping: the page follows the finger, and letting go throws it with the speed it had.
  let drag = null;
  view.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" || !index.hidden || !zoom.hidden || event.target.closest("input, a, button:not(.card)")) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: where(), live: false, trail: [] };
  });
  view.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.live) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < 10) return;
      drag.live = true;
      stop();
      view.setPointerCapture(event.pointerId);
    }
    let position = drag.from - dx / view.clientWidth;
    // Past the first or last page the book resists.
    const last = sheets.length - 1;
    if (position < 0) position *= 0.3; else if (position > last) position = last + (position - last) * 0.3;
    place(position);
    drag.trail.push([event.timeStamp, position]);
    if (drag.trail.length > 5) drag.trail.shift();
  });
  const release = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { live, trail } = drag;
    drag = null;
    if (!live) return;
    const [startTime, startPosition] = trail[0];
    const [endTime, endPosition] = trail[trail.length - 1];
    const velocity = endTime > startTime ? ((endPosition - startPosition) / (endTime - startTime)) * 1000 : 0;
    const offset = resting - current;
    const flick = Math.abs(velocity) > 0.6 ? Math.sign(velocity) : 0;
    const target = Math.min(Math.max(current + (flick || (Math.abs(offset) > 0.3 ? Math.sign(offset) : 0)), 0), sheets.length - 1);
    go(target, Math.max(-6, Math.min(6, velocity)));
  };
  view.addEventListener("pointerup", release);
  view.addEventListener("pointercancel", release);

  // Two-finger sideways scrolling on a trackpad turns one page per gesture.
  let wheelRest = 0;
  view.addEventListener("wheel", (event) => {
    if (!zoom.hidden || Math.abs(event.deltaX) <= Math.abs(event.deltaY) || Math.abs(event.deltaX) < 12) return;
    event.preventDefault();
    if (event.timeStamp < wheelRest) { wheelRest = event.timeStamp + 160; return; }
    wheelRest = event.timeStamp + 420;
    go(current + Math.sign(event.deltaX));
  }, { passive: false });

  const search = manual.querySelector(".help-search");
  const empty = manual.querySelector(".help-empty");
  search?.addEventListener("input", () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const entry of manual.querySelectorAll(".help-racers article")) {
      entry.hidden = !words.every((word) => entry.dataset.text.includes(word));
      if (!entry.hidden) shown += 1;
    }
    if (empty) empty.hidden = shown > 0;
  });
}
