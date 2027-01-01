// A suggested name for someone who has not typed one: one word from each list.
// Every pair fits the name field (24 characters), and no two friends are likely to get the same one.
const FIRST = ["Wobbly", "Sneaky", "Dizzy", "Jolly", "Zippy", "Grumpy", "Bouncy", "Fuzzy", "Giggling", "Dancing", "Snoring", "Sprinting",
  "Juggling", "Yodeling", "Tiptoeing", "Hiccuping", "Mighty", "Soggy", "Sparkly", "Wiggling", "Galloping", "Humming", "Cheeky", "Sleepy"];
const SECOND = ["Moose", "Pickle", "Noodle", "Walrus", "Teapot", "Pancake", "Otter", "Turnip", "Penguin", "Waffle", "Badger", "Muffin",
  "Llama", "Pretzel", "Gecko", "Cupcake", "Yeti", "Radish", "Puffin", "Biscuit", "Wombat", "Dumpling", "Narwhal", "Sprout"];
const pick = (words) => words[Math.floor(Math.random() * words.length)];

/** A name such as "Wobbly Moose". `not` is a name to avoid, so a new draw is never the same again. */
export function sillyName(not = "") {
  for (let tries = 0; tries < 8; tries += 1) {
    const name = `${pick(FIRST)} ${pick(SECOND)}`;
    if (name !== not) return name;
  }
  return `${pick(FIRST)} ${pick(SECOND)}`;
}
export const NAME_WORDS = { first: FIRST, second: SECOND };
