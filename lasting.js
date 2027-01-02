// What holds for a racer until further notice: whose power it has now, and everything else a player has to keep in mind
// after the moment itself has passed. It reads only what the rules sent; it never works out a result itself.
// A line is { key, title, text, until }: the title names racer and power, the text is the card's own words.
import { listed, many } from "./cues.js";

const REST = "For the rest of the race.";
const named = (ctx, idx) => ctx.name(idx);
const inRace = (racer) => racer && !racer.out && !racer.place && racer.pos != null;
const holds = (racer, card) => !racer.muted && (racer.card === card || (racer.has ?? []).includes(card));
const quoted = (text) => `"${text}"`;
const ahead = (racers) => { const on = racers.filter(inRace); return Math.max(...on.map((racer) => racer.pos)); };

/** The racer a reflected power comes from: one that leads the race now with that card. */
function reflected(racers, racer, card) {
  if (!holds(racer, "copycat") || card === "copycat") return null;
  const front = ahead(racers);
  return racers.find((other) => other.idx !== racer.idx && inRace(other) && other.pos === front && other.card === card) ?? null;
}
function howLong(racers, racer, card, ctx) {
  const giver = reflected(racers, racer, card);
  return giver ? `As long as ${named(ctx, giver.idx)} is in the lead.` : REST;
}

/** Everything that holds for one racer now, the power it uses first. */
export function lastingOf(racers, racer, ctx) {
  if (!racer || racer.out || racer.place) return [];
  const name = named(ctx, racer.idx), lines = [];
  if (racer.muted) {
    const by = racers.find((other) => other.idx !== racer.idx && inRace(other) && holds(other, "null") && other.pos < racer.pos);
    const before = by ? named(ctx, by.idx) : ctx.cast.null.name;
    lines.push({ key: "muted", who: name, title: `${name} has no power right now.`, text: `Racers ahead of ${before} have no powers and get −1 to their main move.`, until: `Until ${before} is no longer behind it.` });
  }
  for (const card of [...(racer.has ?? [])].reverse()) {
    const from = ctx.cast[card];
    if (from) lines.push({ key: `has:${card}`, card, title: `${name} has ${from.name}’s ${from.power}.`, text: quoted(from.summary), until: howLong(racers, racer, card, ctx) });
  }
  if (racer.beast) lines.push({ key: "beast", title: `${name} is a beast.`, text: "Any racer it passes is out of the race.", until: racer.card === "copycat" ? "" : REST });
  if (racer.steed) lines.push({ key: "steed", title: `${name} rides the steed.`, text: "+2 to its main move.", until: "Until another racer stops on its space." });
  for (const [card, idx] of Object.entries(racer.picks ?? {})) {
    const other = named(ctx, idx), self = idx === racer.idx;
    if (card === "soulmate") lines.push({ key: `pick:${card}:${idx}`, title: `${name} follows ${other}.`, text: `Whenever ${name} starts its turn within 5 spaces of ${other}, it warps to ${other}’s space.`, until: REST });
    if (card === "mastermind") lines.push({ key: `pick:${card}:${idx}`, title: `${name} predicts that ${self ? "it" : other} wins.`, text: `If ${self ? "it does" : `${other} does`}, the race ends at once and ${name} also takes 2nd.`, until: REST });
  }
  if (racer.stuck != null) lines.push({ key: `stuck:${racer.stuck}`, title: `${name} is stuck on ${racer.stuck}.`, text: `Every roll it makes is a ${racer.stuck}.`, until: REST });
  return lines;
}

/** Surprise cards that change the rules for everyone, for as long as the race goes on. */
const RULES = {
  "Fresh Start": "Every main move gets +3.",
  "Speed Trap": "A main move of 6 or more knocks that racer out instead.",
  "Musical Chairs": "After every turn a die is rolled and that many players are skipped.",
  "Rubber Wall": "Stopping on either of the last two spaces before the finish bounces a racer back 5.",
};
export const rulesInPlay = (titles) => titles.filter((title) => RULES[title]).map((title) => ({ key: `rule:${title}`, title: `${title}.`, text: RULES[title], until: REST }));

/** What the trip costs: most racers lose their next main move, Sled's power turns it into a double roll. */
function tripLines(racers, fallen, ctx) {
  const sleds = fallen.filter((racer) => holds(racer, "penguin")), rest = fallen.filter((racer) => !sleds.includes(racer));
  const names = rest.map((racer) => named(ctx, racer.idx));
  return [...(names.length ? [{ key: "trip", title: `${listed(names)} ${many(names, "is", "are")} tripped.`, text: `${many(names, "It gets", "They get")} back up on ${many(names, "its", "their")} next turn instead of making a main move.`, until: "" }] : []),
    ...sleds.map((racer) => ({ key: "trip", title: `${named(ctx, racer.idx)} is tripped.`, text: "It rolls double for its next main move instead of skipping it.", until: "Then it is back up." }))];
}

/** Remembers what the players have been told, so that only changes are news. */
export function createNews() {
  let known = new Map();
  const note = (racer, was) => {
    // While its powers are switched off, what the racer had is kept in mind: getting it back is not a new power.
    const kept = racer.muted && was?.card === racer.card ? was : racer;
    return { card: racer.card, muted: !!racer.muted, has: kept.has ?? [], picks: kept.picks ?? {}, beast: !!kept.beast, steed: !!racer.steed, tripped: !!racer.tripped, stuck: racer.stuck ?? null, gone: !!(racer.out || racer.place) };
  };
  const learn = (racers) => { known = new Map(racers.map((racer) => [racer.idx, note(racer, known.get(racer.idx))])); };
  return {
    learn,
    forget() { known = new Map(); },
    get empty() { return !known.size; },
    /** The lines about what changed since the last call. */
    tell(racers, ctx) {
      const before = known, lines = [];
      learn(racers);
      for (const racer of racers) {
        const was = before.get(racer.idx), now = known.get(racer.idx);
        if (now.gone) continue;
        const same = was?.card === racer.card ? was : null, name = named(ctx, racer.idx), held = lastingOf(racers, racer, ctx);
        const fresh = held.filter(({ key, card }) => (key === "muted" ? !same?.muted : card ? !same?.has.includes(card) : key === "beast" ? !same?.beast : key === "steed" ? was && !same?.steed
          : key.startsWith("pick:") ? same?.picks[key.split(":")[1]] !== Number(key.split(":")[2]) : same?.stuck !== racer.stuck));
        lines.push(...fresh);
        if (same?.muted && !now.muted && !fresh.some(({ card }) => card)) lines.push({ key: "back", title: `${name} has its power back.`, text: "", until: "" });
        // Mirror out in front, or behind a racer without a power, has nothing to reflect.
        if (same?.has.length && !now.has.length && !now.muted) lines.push({ key: "lost", title: `${name} has no borrowed power now.`,
          text: racer.card !== "copycat" ? "" : racer.pos === ahead(racers) ? "It is in the lead, so there is nobody to reflect." : "The racer in the lead has none to reflect.", until: "" });
      }
      const fallen = racers.filter((racer) => racer.tripped && !racer.out && !racer.place && !before.get(racer.idx)?.tripped);
      lines.push(...tripLines(racers, fallen, ctx));
      return lines;
    },
  };
}

/** Several racers without a power for the same reason share one line, where the first of them stood. */
export function gathered(lines) {
  const off = lines.filter(({ key }) => key === "muted");
  if (off.length < 2) return lines;
  const one = { ...off[0], title: `${listed(off.map(({ who }) => who))} have no power right now.`, until: off[0].until.replace(/ it\.$/, " them.") };
  return lines.map((line) => (line === off[0] ? one : line)).filter(({ key }, at, all) => key !== "muted" || all[at] === one);
}

/** A racer swapped in during the race: its power counts from now on, what its card does before a race does not. */
export function recastLine(idx, card, ctx) {
  const racer = ctx.cast[card], early = /before (my|the) race|start the race/i.test(racer.summary);
  return { key: `new:${card}`, title: `${racer.name}: ${racer.power}.`, text: quoted(racer.summary), until: early ? "What it does before a race is skipped." : REST };
}
/** Two players traded racers: who runs which from now on, with the power of each. */
export function tradeLines(seats, ctx) {
  return seats.map(({ player, card }) => ({ key: `trade:${card}`, title: `${player} now ${player === "You" ? "run" : "runs"} ${ctx.cast[card].name}: ${ctx.cast[card].power}.`, text: quoted(ctx.cast[card].summary), until: "Until they are traded again." }));
}
