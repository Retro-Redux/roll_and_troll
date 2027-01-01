// A suggested name for someone who has not typed one: one word from each list.
// Every pair fits the name field (24 characters), and no two friends are likely to get the same one.
const FIRST = [
  "Bamboozled", "Befuddled", "Flummoxed", "Gobsmacked", "Persnickety", "Cantankerous", "Lopsided", "Wonky", "Soggy",
  "Gelatinous", "Crusty", "Pickled", "Deep-Fried", "Buttered", "Marinated", "Expired", "Haunted", "Cursed", "Feral",
  "Unlicensed", "Uninsured", "Suspicious", "Overcooked", "Half-Baked", "Inflatable", "Radioactive", "Yodeling", "Hiccuping",
  "Burping", "Moonwalking", "Sleepwalking", "Squeaky", "Greasy", "Itchy", "Melodramatic", "Bewildered", "Wobbly", "Turbo",
  "Upside-Down", "Caffeinated", "Ticklish", "Sweaty", "Smug", "Forbidden", "Invisible", "Magnetic", "Unhinged", "Lukewarm",
  "Bootleg", "Tiptoeing",
];
const SECOND = [
  "Blobfish", "Axolotl", "Aardvark", "Platypus", "Narwhal", "Wombat", "Capybara", "Pangolin", "Okapi", "Tapir", "Quokka",
  "Numbat", "Aye-Aye", "Dugong", "Manatee", "Sea Pig", "Shoebill", "Potoo", "Kakapo", "Hoatzin", "Puffin", "Cassowary", "Emu",
  "Alpaca", "Yak", "Gnu", "Warthog", "Anteater", "Armadillo", "Tarsier", "Echidna", "Bandicoot", "Bilby", "Jerboa", "Mole Rat",
  "Gulper Eel", "Mudskipper", "Pufferfish", "Lumpsucker", "Wobbegong", "Nudibranch", "Tardigrade", "Dung Beetle", "Stinkbug",
  "Isopod", "Hagfish", "Anglerfish", "Sloth", "Babirusa", "Walrus",
];
const pick = (words) => words[Math.floor(Math.random() * words.length)];

/** A name such as "Soggy Blobfish". `not` is a name to avoid, so a new draw is never the same again. */
export function sillyName(not = "") {
  for (let tries = 0; tries < 8; tries += 1) {
    const name = `${pick(FIRST)} ${pick(SECOND)}`;
    if (name !== not) return name;
  }
  return `${pick(FIRST)} ${pick(SECOND)}`;
}
export const NAME_WORDS = { first: FIRST, second: SECOND };
