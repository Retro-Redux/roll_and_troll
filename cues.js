import { ARCADE, CARTOON, HYBRID } from "./effects.js";

// What a power looks like and how it is told. The rules send who used which power (`source`, the rules engine's own
// name for it), who moved, tripped, paid or got a different number of spaces. This file turns that into one moment:
// a family of animation and a short sentence built from what really happened. It never decides or guesses a result.

const AMOUNTS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
export const amount = (count) => AMOUNTS[Math.abs(count)] ?? String(Math.abs(count));
export const spaces = (count) => `${amount(count)} ${Math.abs(count) === 1 ? "space" : "spaces"}`;
export const pointsOf = (count, bonus = "") => `${amount(count)} ${bonus}${Math.abs(count) === 1 ? "point" : "points"}`;
export const spaceName = (position, length = Infinity) => (position === 0 ? "Start" : position >= length ? "the finish" : `space ${position}`);
export const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "");
export const signedMove = (count) => `${count < 0 ? "−" : "+"}${Math.abs(count)}`;
export const many = (names, one, more) => (names.length > 1 ? more : one);

/** "Pogo moves back two spaces." for one racer or several that did the same. */
function movesText(moves) {
  const same = new Map();
  for (const { name, by } of moves) same.set(by, [...(same.get(by) ?? []), name]);
  return [...same].map(([by, names]) => `${listed(names)} ${many(names, "moves", "move")} ${by < 0 ? "back" : "forward"} ${spaces(by)}.`).join(" ");
}
const warpText = (warps, length) => warps.map(({ name, from, to }) => `${name} warps from ${spaceName(from, length)} to ${spaceName(to, length)}.`).join(" ");
const tripText = (names) => (names.length > 2 ? `${listed(names)} all trip!` : names.length > 1 ? `${listed(names)} both trip!` : `${names[0]} trips!`);
const pointsText = (changes) => changes.map(({ name, by }) => `${name} ${by > 0 ? "earns" : "loses"} ${pointsOf(by, by > 0 ? "bonus " : "")}.`).join(" ");
const outText = (names) => `${listed(names)} ${many(names, "is", "are")} out of the race.`;
/** Everything that happened, told plainly. The fallback for a power without a sentence of its own. */
function plain(c) {
  return [c.swapped ? `${listed(c.swapped)} trade places.` : warpText(c.warps, c.length), movesText(c.moves), c.trips.length ? tripText(c.trips) : "",
    c.outs.length ? outText(c.outs) : "", pointsText(c.points)].filter(Boolean).join(" ");
}
const extra = (name, by) => `${name} moves ${amount(by)} ${by > 0 ? "extra" : "fewer"} ${Math.abs(by) === 1 ? "space" : "spaces"}.`;
/** A power that changes how far the roll about to be used goes. Nobody has moved yet. */
const changed = (c) => (c.mod ? extra(c.roller, c.mod) : `${c.roller ?? c.target ?? c.actor}’s move stays the same.`);
const everyone = (c) => (c.affected.length >= c.rivals && c.rivals > 1 ? null : listed(c.affected));

// family: which animation. look: its variant. style and tone: what flies off at the contact.
// say: the sentence; without one the plain account is used. `aim` picks who the moment is about when it is not simply
// everyone who moved or tripped: "roller" the racer whose roll is changed.
const CUES = {
  // Pulls
  HypnotistWarp: { family: "pull", look: "magnet", style: HYBRID, say: (c) => `${c.actor} pulls ${listed(c.affected)} onto its space.` },
  KrakenPull: { family: "pull", look: "rope", style: CARTOON, shift: 0.15, say: (c) => `${c.actor} pulls ${everyone(c) ?? "everyone"} onto its space and trips ${many(c.affected, "it", "them")}.` },
  PartyPull: { family: "pull", look: "fire", style: CARTOON, tone: "#ff8920", along: true, say: (c) => (everyone(c) ? `${everyone(c)} ${many(c.affected, "moves", "move")} one space toward ${c.actor}.` : `Every other racer moves one space toward ${c.actor}.`) },
  // Shoves
  CentaurTrample: { family: "shove" },
  HugeBabyPush: { family: "shove", push: true },
  HugeBabyBlocker: { family: "shove", say: (c) => `${listed(c.affected) || c.target} stops on the space behind ${c.actor}.` },
  // Trips
  BabaYagaTrip: { family: "trip", say: (c) => `${listed(c.affected)} ${many(c.affected, "shares", "share")} a space with ${c.actor} and ${many(c.affected, "trips", "trip")}.` },
  BananaTrip: { family: "trip", say: (c) => `${listed(c.affected)} ${many(c.affected, "trips", "trip")} while passing ${c.actor}.` },
  KingtripperTrip: { family: "trip", say: (c) => `${listed(c.affected)} ${many(c.affected, "trips", "trip")} while in the lead.` },
  TheHosePowerWash: { family: "trip", say: (c) => tripText(c.trips) },
  PenguinTummyTime: { family: "stumble", say: (c) => `${c.mover ?? "A racer"} passes ${c.actor}, and ${c.actor} trips.` },
  // Slower
  GunkSlimeModifier: { family: "slow", look: "syrup", style: CARTOON, tone: "#ffb803", aim: "roller", say: changed },
  NullVoidPenalty: { family: "slow", look: "static", aim: "roller", say: (c) => (c.mod ? `${c.roller} loses its power and moves ${amount(c.mod)} fewer ${Math.abs(c.mod) === 1 ? "space" : "spaces"}.` : changed(c)) },
  // Faster, or a little slower for the racer itself
  BlimpModifier: { family: "boost", aim: "roller", say: changed }, CoachBoost: { family: "boost", aim: "roller", say: changed },
  HareSpeed: { family: "boost", aim: "roller", say: changed }, HogKnightHog: { family: "boost", aim: "roller", say: (c) => (c.rider ? `${c.rider} takes the steed from ${c.unseated}.` : changed(c)) },
  IcarusBoost: { family: "boost", aim: "roller", say: changed }, OvertakerModifier: { family: "boost", aim: "roller", say: changed },
  PartySelfBoost: { family: "boost", aim: "roller", say: changed }, SpeedDemonBoost: { family: "boost", aim: "roller", say: changed },
  StepdadBoost: { family: "boost", aim: "roller", say: changed }, GlothModifier: { family: "boost", aim: "roller", say: changed },
  PenguinDouble: { family: "boost", aim: "roller", say: (c) => (c.move ? `${c.actor} doubles its roll and moves ${spaces(c.move)}.` : changed(c)) },
  BlunderdogModifier: { family: "boost", aim: "roller", say: (c) => (c.move < 0 ? `${c.actor} moves back ${spaces(c.move)} instead.` : c.move ? `${c.actor} triples its roll and moves ${spaces(c.move)}.` : changed(c)) },
  RocketScientistBoost: { family: "boost", fixed: true, say: (c) => `${c.actor} doubles its move${c.trips.length ? ", then trips" : ""}.` },
  CheerleaderSupport: { family: "boost" },
  LongLegs: { family: "boost", say: (c) => `${c.actor} moves five spaces instead of rolling.` },
  MoleTunnel: { family: "boost", say: (c) => `${c.actor} moves six spaces instead of rolling.` },
  LeaptoadJump: { family: "boost", say: (c) => `${c.actor} leaps over the racers in its way.` },
  MagicalAthleteFlexomancy: { family: "boost" },
  DuelistDuel: { family: "boost", say: (c) => (c.moves.length ? `${c.moves[0].name} wins the showdown and moves forward ${spaces(c.moves[0].by)}.` : plain(c)) },
  // Follows, or steps in because of someone else
  SuckerfishTarget: { family: "follow", say: (c) => follow(c) }, SuckerfishRide: { family: "follow", say: (c) => follow(c) },
  HecklerHeckle: { family: "follow", say: (c) => `${c.lastTurn && c.lastTurn !== c.actor ? `${c.lastTurn} barely moved. ` : ""}${movesText(c.moves)}` },
  LackeyLoyalty: { family: "follow", say: (c) => `${c.roller ? `${c.roller} rolls a six. ` : ""}${movesText(c.moves)}` },
  RomanticMove: { family: "follow" }, InchwormCreep: { family: "follow", say: (c) => `${c.roller && c.roller !== c.actor ? `${c.roller} rolls a one and stays put. ` : ""}${movesText(c.moves)}` },
  NemesisGrudgeMatch: { family: "follow", say: (c) => (c.moves.length ? movesText(c.moves) : `${c.actor} matches ${c.roller ? `${c.roller}’s` : "the"} roll.`) },
  ScoochStep: { family: "shadow", tone: "#ac71fa", say: (c) => `${c.cause ? `${c.cause.name} uses ${c.cause.power}. ` : ""}${movesText(c.moves)}` },
  SkipperTurn: { family: "cut", say: (c) => `${c.roller && c.roller !== c.actor ? `${c.roller} rolls a one. ` : ""}${c.actor} takes the next turn.` },
  HopfrogHop: { family: "again", say: (c) => `${c.actor} takes an extra turn.` },
  // Trading and travelling
  FlipFlopSwap: { family: "swap" }, DivaSwap: { family: "swap" },
  TailWarp: { family: "warp" }, SoulmateWarp: { family: "warp" }, ThirdWheelJoin: { family: "warp" }, SisyphusCurse: { family: "warp" },
  // Dice
  CriticReroll: { family: "dice", say: (c) => again(c) }, MagicalReroll: { family: "dice", say: (c) => again(c) },
  DicemongerDeal: { family: "dice", say: (c) => `${again(c)}${c.moves.length ? ` ${movesText(c.moves)}` : ""}` },
  PartyPooperNoiseComplaint: { family: "dice", say: (c) => `${c.rerolled ? `${c.rerolled} rerolls a six. ` : ""}${movesText(c.moves)}` },
  LeSaboteurTroisRevoir: { family: "dice", look: "reverse", die: 3, say: (c) => `${c.roller} rolls three and moves back ${spaces(c.move || 3)}.` },
  AlchemistAlchemy: { family: "dice", die: 4, say: (c) => `${c.actor} moves four spaces instead of ${c.rolled ? amount(c.rolled) : "its roll"}.` },
  // Copies and thefts
  CopyLead: { family: "copy", say: copies }, EggCopy: { family: "copy", say: (c) => (c.gained ? `${c.actor} holds ${c.gained.name}’s ${c.gained.power} power.` : plain(c)) },
  TwinCopy: { family: "copy", say: copies }, UnderstudyMethod: { family: "copy", say: copies },
  MushGlobsterMash: { family: "copy", say: (c) => (c.gained ? `${c.actor} draws ${c.gained.name} and gains its ${c.gained.power} power.` : `${c.actor} draws a racer card.`) },
  DoppelgangsterTakeADive: { family: "copy", look: "steal", say: (c) => (c.affected.length ? `${outText(c.affected)} ${c.actor} steals ${c.gained?.power ?? "its win"}.` : `${c.actor} gives up its own win and is out of the race.`) },
  // Points
  HotelMonopolize: { family: "pay", say: (c) => {
    const payers = c.points.filter(({ by }) => by < 0).map(({ name }) => name);
    return [payers.length ? `${listed(payers)} ${many(payers, "pays", "each pay")} ${c.actor} one point.` : "",
      c.trips.length ? `${listed(c.trips)} ${many(c.trips, "has", "have")} no points to pay and ${many(c.trips, "trips", "trip")}.` : ""].filter(Boolean).join(" ") || `${c.target} owes ${c.actor} one point.`;
  } },
  LovableLoserBonus: { family: "gain" }, StreakerPass: { family: "gain" }, StepdadStepUp: { family: "gain" }, GlothRaceEndBonus: { family: "gain" },
  SpoilsportCancel: { family: "gain", say: (c) => `${c.actor} calls off the race. ${pointsText(c.points)}` },
  // Out of the race, and the quiet ones
  MouthSwallow: { family: "out", say: (c) => `${c.actor} swallows ${listed(c.affected)}. ${outText(c.affected)}` },
  WeremouthRampage: { family: "out", say: (c) => `${c.actor} passes ${listed(c.affected)}. ${outText(c.affected)}` },
  BiteMarkTransform: { family: "alone", say: (c) => `${c.actor} turns into a beast.` },
  SticklerStrictFinish: { family: "block", say: (c) => `${c.target} would overshoot the finish and stays put.` },
  HareHubris: { family: "stumble", say: (c) => `${c.actor} is alone in the lead and skips its move.` },
  GeniusPrediction: { family: "alone", told: true }, MastermindPredict: { family: "alone", told: true },
  SwitcharooSwap: { family: "trade", say: (c) => c.traded ?? "" },
  WeremouthExtraMove: { family: "boost" },
};
function follow(c) {
  const ride = c.moves[0] ?? null;
  if (ride && c.mover) return `${c.actor} moves ${ride.by < 0 ? "back " : ""}${spaces(ride.by)} with ${c.mover}.`;
  return c.mover ? `${c.actor} goes along with ${c.mover}.` : plain(c);
}
const again = (c) => `${c.roller ?? c.target ?? c.actor} rolls again.${c.newRoll ? ` This time it’s a${[8, 11, 18].includes(c.newRoll) ? "n" : ""} ${amount(c.newRoll)}!` : ""}`;
function copies(c) { return c.gained ? `${c.actor} copies ${c.gained.name}’s ${c.gained.power} power.` : plain(c); }

export const cueOf = (source) => CUES[source] ?? { family: "plain" };
/** Every power with a moment of its own, for the coverage list and its test. */
export const COVERED = Object.fromEntries(Object.entries(CUES).map(([source, cue]) => [source, cue.family]));
/** The sentence of a cue. Never empty: a power that changed nothing anyone can see says so by its own name. */
export function tell(source, c, text = "") {
  const cue = cueOf(source);
  const said = cue.told ? text.replace(/ a ([1-6])\.$/, (_, face) => ` a ${amount(Number(face))}.`) : (cue.say ?? plain)(c);
  return said || (c.power ? `${c.actor} uses ${c.power}, but nothing changes.` : text);
}
export { movesText, warpText, tripText, outText, ARCADE, CARTOON, HYBRID };

const RESULTS = new Set(["move", "warp", "trip"]);
const LEADS = new Set(["state", "out", "skip", "trade"]);
/**
 * Which frames belong to one moment, starting at `start`: what a power did and the line that names it arrive as
 * separate frames. Returns the index after the last one. A frame on its own returns start + 1.
 */
export function cueEnd(frames, start) {
  const first = frames[start];
  let source = null, by = null, at = start, named = false;
  const moved = new Set();
  const same = (frame) => frame.source === source && (frame.by ?? frame.racer) === by;
  // What leads up to the line that names a power: knocked-out racers, a skipped move, points or a steed changing hands.
  while (LEADS.has(frames[at]?.kind) && at - start < 4) at += 1;
  const lead = frames[at];
  if (lead && ((RESULTS.has(lead.kind) && lead.by != null) || lead.kind === "power")) { source = lead.source; by = lead.by ?? lead.racer; } else return start + 1;
  if (at > start && !belongs(frames.slice(start, at), source, first)) return start + 1;
  for (; at < frames.length; at += 1) {
    const frame = frames[at];
    if (frame.kind === "power") { if (!same(frame)) break; if (named && !["TheHosePowerWash", "KrakenPull", "CentaurTrample", "PartyPull", "BananaTrip"].includes(source)) break; named = true; continue; }
    // What the move led to (a star picked up, a trip space) can arrive just before the line that names the power.
    if (frame.kind === "state" && !named && frames[at + 1]?.kind === "power" && same(frames[at + 1])) continue;
    if (!RESULTS.has(frame.kind) || !same(frame)) break;
    const key = `${frame.kind === "trip" ? "trip" : "move"}:${frame.racer}`;
    if (named && moved.has(key)) break;
    moved.add(key);
  }
  return at;
}
/** Whether the quiet frames before a power were part of it. Each power says so by what it does. */
function belongs(lead, source) {
  const kinds = lead.map((frame) => frame.kind);
  const last = kinds.at(-1);
  if (source === "SwitcharooSwap") return kinds.length === 1 && last === "trade";
  if (kinds.includes("trade")) return false;
  if (["MouthSwallow", "WeremouthRampage"].includes(source)) return last === "out" && kinds.length === 1;
  if (source === "DoppelgangsterTakeADive") return kinds.every((kind) => kind === "state" || kind === "out");
  if (["InchwormCreep", "SisyphusCurse", "MagicalAthleteFlexomancy"].includes(source)) return kinds.length === 1 && last === "skip";
  if (["HotelMonopolize", "LovableLoserBonus", "StreakerPass", "StepdadStepUp", "SpoilsportCancel", "HogKnightHog"].includes(source)) return kinds.length === 1 && last === "state";
  return false;
}
/** How many points a power moves, for the times a star is picked up in the same instant. */
export const POINT_POWERS = { HotelMonopolize: 1, LovableLoserBonus: 1, StreakerPass: 1, StepdadStepUp: 3, SpoilsportCancel: 3 };
