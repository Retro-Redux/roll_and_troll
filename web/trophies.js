// The trophy page: what this device has won. Everything is counted from the finished races and matches the game
// reports, and kept on this device only. Nothing here changes a race.
import { portrait } from "./portraits.js";
import { rainbow } from "./manual.js";
import { CLUES } from "./clues.js";

const KEY = "rollandtroll-trophies";
const SEEN_MATCHES = 30;   // how many recent matches are remembered, so a reload never counts a race twice
const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

/** The odd trophies, in shelf order. `how` shows once it is found; before that only the hint does.
 * The picture is assets/trophies/<id>.webp. */
export const TROPHIES = [
  { id: "first-across", name: "First across", how: "Won a race.", hint: "Be quicker than everyone, once." },
  { id: "clean-sweep", name: "Clean sweep", how: "Won every race in a match.", hint: "Leave nothing for anyone else." },
  { id: "last-to-first", name: "Last to first", how: "Won a match after sitting alone in last place at the halfway mark.", hint: "Start badly. Then don't." },
  { id: "photo-finish", name: "Photo finish", how: "Won a match by a single point.", hint: "Win, but only just." },
  { id: "two-heads", name: "Two heads, one crown", how: "Shared the win with somebody on the same score.", hint: "Learn to share." },
  { id: "full-house", name: "Full house", how: "Won a match at a full table of six.", hint: "Invite everybody, then beat them." },
  { id: "slow-and-steady", name: "Slow and steady", how: "Won a race with Snail.", hint: "The fast ones never see it coming." },
  { id: "big-family", name: "Big family", how: "Won races with ten different racers.", hint: "Don't play favorites." },
  { id: "out-of-time", name: "Out of time", how: "Won a race that had to be called because nobody could finish it.", hint: "Outlast the referee." },
  { id: "tombstone", name: "Rest in pieces", how: "Got knocked out of a race.", hint: "Something on the track bites." },
  { id: "still-stretching", name: "Still stretching", how: "Was still on the first five spaces when the race ended.", hint: "What's the hurry?" },
  { id: "empty-pockets", name: "Empty pockets", how: "Finished a whole match without a single point.", hint: "It takes talent to win this little." },
  { id: "beast-bait", name: "Beast bait", how: "Got caught by the Beast.", hint: "You smell delicious." },
  { id: "down-the-hatch", name: "Down the hatch", how: "Fell through a trapdoor.", hint: "Mind the floor on Wildcard Way." },
  { id: "bridesmaid", name: "Always the bridesmaid", how: "Finished second three races in a row.", hint: "So close. So close. So close." },
  { id: "on-a-roll", name: "On a roll", how: "Won three matches in a row.", hint: "Win. Then do it again. Then again." },
  { id: "globe-trotter", name: "Globe-trotter", how: "Won a race on all four tracks.", hint: "See the world. Win there." },
  { id: "home-crowd", name: "Home crowd", how: "Won a match against friends.", hint: "Beat somebody who can complain about it." },
  { id: "old-boots", name: "Old boots", how: "Ran 100 races.", hint: "Keep going. Keep going. Keep going." },
  { id: "whole-family", name: "Whole family", how: "Won a race with all 36 Roll & Troll racers.", hint: "Fill the first wall." },
  { id: "second-cousins", name: "Second cousins", how: "Won a race with all 36 Second Spin racers.", hint: "Fill the other wall." },
  { id: "full-troll", name: "Full Troll", how: "Won a race with all 72 racers.", hint: "Leave no frame empty." },
];

const blank = () => ({ v: 1, since: 0, races: 0, runs: {}, wins: {}, played: 0, won: 0, streak: 0, best: 0, places: {}, comeback: null, seconds: 0, tracks: [], shame: { beast: 0, trapdoor: 0, trips: 0, last: 0 }, beatenBy: {}, found: {}, fresh: [], seen: [] });

export function record() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY));
    if (kept?.v === 1) return { ...blank(), ...kept };
  } catch { /* nothing kept, or not readable: start empty */ }
  return blank();
}
const keep = (data) => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* private browsing: nothing is kept */ } };

const sum = (counts) => Object.values(counts).reduce((total, count) => total + count, 0);

/** Take in every finished race of this match that was not counted yet, and the match itself once it is over.
 * `cast` tells which set each racer belongs to.
 * Safe to call again with the same view: a reload, a resumed match or a second screen of results adds nothing. */
export function countMatch(view, cast = {}) {
  if (!view?.id || !view.history?.length) return;
  const data = record(), me = view.you ?? 0;
  let match = data.seen.find((entry) => entry.id === view.id);
  if (!match) { match = { id: view.id, races: 0, done: false }; data.seen = [...data.seen, match].slice(-SEEN_MATCHES); }
  const over = view.status === "finished";
  if (match.races >= view.history.length && (match.done || !over)) return;
  data.since ||= Date.now();
  const find = (id) => { if (!data.found[id]) { data.found[id] = Date.now(); data.fresh.push(id); } };

  const all = (set) => { const ids = Object.keys(cast).filter((id) => cast[id].set === set); return ids.length > 0 && ids.every((id) => data.wins[id]); };

  for (const race of view.history.slice(match.races)) {
    const mine = race.results.filter((row) => row.player === me);
    if (!mine.length) continue;
    data.races += 1;
    for (const row of mine) {
      data.runs[row.card] = (data.runs[row.card] ?? 0) + 1;
      if (row.place === 1) {
        data.wins[row.card] = (data.wins[row.card] ?? 0) + 1;
        find("first-across");
        if (row.card === "inchworm") find("slow-and-steady");
        if (race.called) find("out-of-time");
        if (Object.keys(data.wins).length >= 10) find("big-family");
        if (!data.tracks.includes(race.title)) data.tracks.push(race.title);
        if (data.tracks.length >= 4) find("globe-trotter");
        if (all("base")) find("whole-family");
        if (all("second")) find("second-cousins");
        if (all("base") && all("second")) find("full-troll");
      }
      if (row.out && !row.place) find("tombstone");
      if (row.fate === "beast") { data.shame.beast += 1; find("beast-bait"); }
      if (row.fate === "trapdoor") { data.shame.trapdoor += 1; find("down-the-hatch"); }
      if (!row.out && !row.place && row.pos != null && row.pos <= 5) find("still-stretching");
    }
    data.shame.trips += race.trips?.[me] ?? 0;
    const winner = race.results.find((row) => row.place === 1);
    if (winner && winner.player !== me) data.beatenBy[winner.card] = (data.beatenBy[winner.card] ?? 0) + 1;
    data.seconds = mine.some((row) => row.place === 2) ? data.seconds + 1 : 0;
    if (data.seconds >= 3) find("bridesmaid");
    if (data.races >= 100) find("old-boots");
  }
  match.races = Math.max(match.races, view.history.length);

  if (over && !match.done) {
    match.done = true;
    const score = Object.fromEntries(view.players.map((player) => [player.id, player.score]));
    const others = view.players.filter((player) => player.id !== me).map((player) => player.score);
    const place = 1 + others.filter((points) => points > score[me]).length, won = place === 1;
    data.played += 1;
    data.places[place] = (data.places[place] ?? 0) + 1;
    data.streak = won ? data.streak + 1 : 0;
    data.best = Math.max(data.best, data.streak);
    if (score[me] === 0) find("empty-pockets");
    if (others.every((points) => points > score[me])) data.shame.last += 1;
    if (data.streak >= 3) find("on-a-roll");
    if (won) {
      data.won += 1;
      const next = Math.max(...others);
      if (next === score[me]) find("two-heads");
      if (score[me] - next === 1) find("photo-finish");
      if (view.players.length === 6) find("full-house");
      if (view.players.filter((player) => player.human).length > 1) find("home-crowd");
      if (view.history.length > 1 && view.history.every((race) => race.results.some((row) => row.player === me && row.place === 1))) find("clean-sweep");
      // The scores after each race: how far behind the leader was this player, and were they last at half time?
      const running = Object.fromEntries(view.players.map((player) => [player.id, 0]));
      let gap = 0;
      view.history.forEach((race, index) => {
        for (const row of race.results) running[row.player] += row.points;
        gap = Math.max(gap, Math.max(...Object.values(running)) - running[me]);
        if (index + 1 === view.history.length / 2 && view.players.every((player) => player.id === me || running[player.id] > running[me])) find("last-to-first");
      });
      const last = view.history.at(-1).results.find((row) => row.player === me);
      if (gap > (data.comeback?.gap ?? 0) && last) data.comeback = { gap, card: last.card };
    }
  }
  keep(data);
}

/** How many trophies were found since the page was last opened. */
export const freshTrophies = () => record().fresh.length;

const CUP = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.900V18h3v3H8v-3h3v-3.100A5 5 0 0 1 8.300 12H8a4 4 0 0 1-4-4V5h3V3zm0 4H6v1a2 2 0 0 0 1 1.700V7zm10 0v2.700A2 2 0 0 0 18 8V7h-1z" fill="currentColor"/></svg>';
export function trophiesButton() {
  const fresh = freshTrophies();
  return `<button class="chip-button trophies-button" data-action="trophies">${CUP}<span>Trophies</span>${fresh ? `<b class="fresh">${fresh}<span class="spoken"> new</span></b>` : ""}</button>`;
}

const picture = (trophy) => `<img src="assets/trophies/${trophy.id}.webp" alt="" loading="lazy" />`;
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const top = (counts, tie = {}) => Object.keys(counts).sort((a, b) => counts[b] - counts[a] || (tie[b] ?? 0) - (tie[a] ?? 0))[0];
const times = (count) => (count === 1 ? "once" : count === 2 ? "twice" : `${count} times`);
const ordinal = (place) => `${place}${["st", "nd", "rd"][place - 1] ?? "th"}`;
const day = (time) => new Date(time).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

function note(trophy, data) {
  if (!trophy) return "<strong>Tap a trophy</strong><span>See how it was earned, or get a hint for one you are missing.</span>";
  const at = data.found[trophy.id];
  return at ? `<strong>${esc(trophy.name)}</strong><span>${esc(trophy.how)} Found ${esc(day(at))}.</span>`
    : `<strong>Still hidden</strong><span>Hint: ${esc(trophy.hint)}</span>`;
}

function prize(art, plaque, line) {
  return `<div class="prize">${art}<b>${esc(plaque)}</b><small>${esc(line)}</small></div>`;
}

const WALL_NOTE = "<strong>Tap a frame</strong><span>A racer shows your record with it. An empty frame gives a clue.</span>";

/** One framed racer: its big card (`card`, drawn by the caller) turns over from its back, like a surprise card,
 * beside what this device did with it. */
export function racerRecordHtml(id, cast, card, back) {
  const data = record(), racer = cast[id], runs = data.runs[id] ?? 0, wins = data.wins[id] ?? 0;
  const rate = runs ? Math.round((wins / runs) * 100) : 0;
  return `<div class="sheet inspect racer-record" role="dialog" aria-modal="true" aria-label="${esc(racer.name)}"><div class="sheet-top">${back}</div>
    <div class="inspect-body"><div class="inspect-card"><div class="card-flip">${card}<span class="card-flip-back" aria-hidden="true"></span></div></div>
      <div class="inspect-text"><h2>${esc(racer.name)}</h2>
        <div class="tallies"><div><b>${runs}</b><span>${runs === 1 ? "race" : "races"} run</span></div><div><b>${wins}</b><span>${wins === 1 ? "race" : "races"} won</span></div><div><b>${rate}%</b><span>of its races won</span></div></div>
        <p><b>${esc(racer.power)}.</b> ${esc(racer.summary)}</p><p>${esc(racer.details)}</p></div></div></div>`;
}

export function trophiesHtml(cast, back) {
  const data = record();
  const favorite = top(data.runs, data.wins), comeback = data.comeback;
  const racer = (id) => `<span class="medal">${portrait(id)}</span>`, empty = '<span class="medal none" aria-hidden="true">?</span>';
  const most = Math.max(1, ...Object.values(data.places)), lowest = Math.max(4, ...Object.keys(data.places).map(Number));
  const nemesis = top(data.beatenBy), shame = data.shame;
  const wonWith = Object.keys(data.wins).filter((id) => cast[id]).length, everyone = Object.keys(cast).length;
  const found = TROPHIES.filter((trophy) => data.found[trophy.id]).length;
  const best = Math.max(0, ...Object.values(data.wins));
  const wall = (set) => {
    const ids = Object.keys(cast).filter((id) => cast[id].set === set);
    return `<div class="wall" data-wall="${set}"${set === "base" ? "" : " hidden"}>
      <p>${ids.filter((id) => data.wins[id]).length} of ${ids.length} framed</p>
      <ul>${ids.map((id) => { const wins = data.wins[id]; return wins
        ? `<li><button data-framed="${id}" class="${wins === best && best > 1 ? "best" : ""}" title="${esc(cast[id].name)}" aria-label="${esc(cast[id].name)}, ${plural(wins, "win")}">${portrait(id)}<b>${wins}</b></button></li>`
        : `<li><button data-missing="${id}" class="none" aria-label="Empty frame, hear a clue">?</button></li>`; }).join("")}</ul></div>`;
  };
  return `<div class="sheet trophies" role="dialog" aria-modal="true" aria-label="Trophies">
    <div class="trophies-top"><h2>${rainbow("Trophies")}</h2>${back}</div>
    <div class="trophies-tabs" role="tablist"><button role="tab" data-tab="shelf" aria-selected="true">Shelf</button><button role="tab" data-tab="wall" aria-selected="false">Wall of racers</button></div>
    <div class="trophies-pages">
      <section data-page="shelf" aria-label="Shelf">
        <div class="prizes-shelf">
          ${prize(favorite ? racer(favorite) : empty, "Favorite racer", favorite ? `${cast[favorite]?.name ?? favorite}, ${plural(data.runs[favorite], "race")}` : "Nobody yet")}
          ${prize(`<img class="${data.won ? "" : "dark"}" src="assets/ui/trophy.webp" alt="" />`, plural(data.won, "match won", "matches won"), data.played ? `out of ${data.played} played` : "Finish one to begin")}
          ${prize(comeback ? racer(comeback.card) : empty, "Best comeback", comeback ? `From ${plural(comeback.gap, "point")} behind` : "None yet")}
        </div>
        <div class="tallies">
          <div><b>${data.races}</b><span>${data.races === 1 ? "race" : "races"} run</span></div>
          <div><b>${sum(data.wins)}</b><span>${sum(data.wins) === 1 ? "race" : "races"} won</span></div>
          <div><b>${data.best}</b><span>best winning streak</span></div>
          <button data-tab="wall"><b>${wonWith}</b><span>of ${everyone} racers framed</span></button>
        </div>
        <div class="trophies-low">
          <div class="trophies-side"><div class="finishes"><h3>Where your matches end</h3>${Array.from({ length: lowest }, (_, index) => { const count = data.places[index + 1] ?? 0;
            return `<div><span>${ordinal(index + 1)}</span><i><u style="width:${(count / most) * 100}%"${count ? "" : " hidden"}></u></i><b>${count}</b></div>`; }).join("")}</div>
          <div class="shame"><h3>Hall of shame</h3><div class="shame-body">
            <div class="nemesis">${nemesis ? racer(nemesis) : empty}<p><small>Your nemesis</small><strong>${nemesis ? esc(cast[nemesis]?.name ?? nemesis) : "Nobody yet"}</strong><small>${nemesis ? `beat you ${times(data.beatenBy[nemesis])}` : "Give it time"}</small></p></div>
            <dl>${[["beast", "eaten by the Beast"], ["trapdoor", "lost to trapdoors"], ["trips", shame.trips === 1 ? "trip" : "trips"], ["last", "matches dead last"]].map(([key, label]) => `<div><dd>${shame[key]}</dd><dt>${label}</dt></div>`).join("")}</dl></div></div></div>
          <div class="odd"><h3>Odd trophies, ${found} of ${TROPHIES.length} found</h3>
            <div class="odd-box"><div class="odd-grid">${TROPHIES.map((trophy) => `<button data-trophy="${trophy.id}" aria-pressed="false" class="${data.found[trophy.id] ? "" : "dark"}${data.fresh.includes(trophy.id) ? " new" : ""}" aria-label="${data.found[trophy.id] ? esc(trophy.name) : "Hidden trophy"}">${picture(trophy)}</button>`).join("")}</div>
              <button class="odd-more" data-more aria-hidden="true" tabindex="-1" hidden><svg viewBox="0 0 28 14"><path d="M4 3l10 8L24 3"/></svg></button></div>
            <p class="odd-note" aria-live="polite">${note(null, data)}</p></div>
        </div>
      </section>
      <section data-page="wall" aria-label="Wall of racers" hidden>
        <div class="wall-top"><p>Win a race with a racer and it gets a frame. The number counts the wins, and a star marks your best.</p>
          <div class="wall-sets"><button class="chip-button" data-set="base" aria-pressed="true">Roll &amp; Troll</button><button class="chip-button" data-set="second" aria-pressed="false">Second Spin</button></div></div>
        ${wall("base")}${wall("second")}
        <p class="wall-clue" aria-live="polite">${WALL_NOTE}</p>
      </section>
    </div></div>`;
}

/** Tabs, sets and the trophy notes. Opening the page also clears the "new" mark on the menu button. */
let left = null;   // where the wall stood when a racer was opened from it, so Back returns to the same spot
export function wireTrophies(root, openRacer) {
  const data = record();
  if (data.fresh.length) keep({ ...data, fresh: [] });
  const sheet = root.querySelector(".sheet.trophies");
  new Image().src = "assets/cards/back.webp";   // ready before the first card turns over
  const pages = sheet.querySelector(".trophies-pages"), clue = sheet.querySelector(".wall-clue");
  // The arrow shows only where the trophy box itself scrolls, until its last row is in sight.
  const grid = sheet.querySelector(".odd-grid"), more = sheet.querySelector(".odd-more");
  const showMore = () => { more.hidden = grid.scrollHeight - grid.clientHeight - grid.scrollTop < 4; };
  grid.addEventListener("scroll", showMore, { passive: true });
  new ResizeObserver(showMore).observe(grid);
  const show = (tab) => {
    for (const page of sheet.querySelectorAll("[data-page]")) page.hidden = page.dataset.page !== tab;
    for (const button of sheet.querySelectorAll("[role=tab]")) button.setAttribute("aria-selected", String(button.dataset.tab === tab));
    pages.scrollTop = 0;
  };
  const showSet = (set) => {
    for (const wall of sheet.querySelectorAll("[data-wall]")) wall.hidden = wall.dataset.wall !== set;
    for (const button of sheet.querySelectorAll("[data-set]")) button.setAttribute("aria-pressed", String(button.dataset.set === set));
    clue.innerHTML = WALL_NOTE;
  };
  if (left) {
    const { id, set, scroll } = left;
    left = null;
    show("wall"); showSet(set);
    pages.scrollTop = scroll;
    queueMicrotask(() => sheet.querySelector(`[data-framed="${id}"]`)?.focus({ preventScroll: true }));
  }
  sheet.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button === more) grid.scrollBy({ top: grid.clientHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    else if (button.dataset.tab) show(button.dataset.tab);
    else if (button.dataset.set) showSet(button.dataset.set);
    else if (button.dataset.framed) {
      left = { id: button.dataset.framed, set: button.closest("[data-wall]").dataset.wall, scroll: pages.scrollTop };
      openRacer(button.dataset.framed);
    } else if (button.dataset.missing) {
      button.classList.remove("wiggle");
      void button.offsetWidth;   // start the wiggle over when the same frame is tapped again
      button.classList.add("wiggle");
      clue.innerHTML = `<strong>Who is missing?</strong><span>${esc(CLUES[button.dataset.missing] ?? "Somebody is missing from this frame.")}</span>`;
    } else if (button.dataset.trophy) {
      for (const other of sheet.querySelectorAll("[data-trophy]")) other.setAttribute("aria-pressed", String(other === button));
      sheet.querySelector(".odd-note").innerHTML = note(TROPHIES.find((trophy) => trophy.id === button.dataset.trophy), data);
    }
  });
}
