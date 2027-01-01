// The emoji of the chat. They are pictures that ship with the game (assets/emoji, from Google's Noto Emoji),
// so every device shows the same ones and nothing is taken from the device's own emoji font.
// Only the emoji listed here can be sent: any other is left out of a message.
const FILES = "1f600 1f604 1f602 1f923 1f609 1f60e 1f60d 1f618 1f914 1f60f 1f62c 1f644 1f631 1f62d 1f622 1f621 1f92c 1f973 1f634 1f92f 1f607 1f608 1f921 1f480 1f47b 1f916 " +
  "1f44d 1f44e 1f44f 1f64c 1f64f 1f4aa 1f44b 1f91d 1f91e 1f440 " +
  "1f3b2 1f3c1 1f3c6 1f947 1f948 1f3af 1f0cf 1f40c 1f422 1f407 1f680 " +
  "1f525 1f4a5 2764 1f494 2b50 2728 1f340 1f389 23f3 26a1 1f4a9 1f308 1f37f 1f4af 2753 2757";
const NAMES = "grinning face|happy face|tears of joy|rolling with laughter|wink|cool|heart eyes|blowing a kiss|thinking|smirk|grimace|eye roll|scream|crying|tear|angry|swearing|party|sleeping|mind blown|angel|little devil|clown|skull|ghost|robot|" +
  "thumbs up|thumbs down|clapping|hands up|please|strong|wave|handshake|fingers crossed|eyes|" +
  "die|finish flag|trophy|gold medal|silver medal|bullseye|joker|snail|turtle|rabbit|rocket|" +
  "fire|bang|heart|broken heart|star|sparkles|clover|party popper|hourglass|lightning|poo|rainbow|popcorn|hundred|question|exclamation";

export const CHAT_LENGTH = 120;
/** Every emoji of the chat: { file, sign, name }. `sign` is the character itself. */
export const EMOJI = FILES.split(" ").map((file, index) => {
  const code = parseInt(file, 16);
  // The older signs (heart, star, lightning and so on) are followed by the mark that asks for their color form.
  return { file, sign: String.fromCodePoint(code) + (code < 0x1f000 ? "\ufe0f" : ""), name: NAMES.split("|")[index] };
});
const BY_CODE = new Map(EMOJI.map((emoji) => [emoji.sign.codePointAt(0), emoji]));

// Pieces that only change the emoji before them (color form, joiner, keycap, skin tones, tags), and flag letters.
const extra = (code) => code === 0xfe0f || code === 0xfe0e || code === 0x200d || code === 0x20e3 || (code >= 0x1f3fb && code <= 0x1f3ff) || (code >= 0xe0020 && code <= 0xe007f) || (code >= 0x1f1e6 && code <= 0x1f1ff);
const picture = /\p{Extended_Pictographic}/u;
const unseen = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}\p{Zl}\p{Zp}]/u;

/** A message cut into what is shown: plain strings and emoji from the set. Everything else is dropped. */
export function chatParts(text) {
  const parts = [];
  let plain = "";
  for (const sign of String(text ?? "")) {
    const code = sign.codePointAt(0);
    const emoji = BY_CODE.get(code);
    if (emoji) { if (plain) parts.push(plain); plain = ""; parts.push(emoji); }
    else if (!extra(code) && !picture.test(sign) && !unseen.test(sign)) plain += sign;
  }
  if (plain) parts.push(plain);
  return parts;
}

/** A message as it is sent and kept: one line, at most CHAT_LENGTH signs, with only the emoji of the set. */
export function tidyChat(text) {
  const signs = [];
  for (const part of chatParts(String(text ?? "").replace(/\s+/gu, " "))) {
    if (typeof part === "string") signs.push(...part); else signs.push(part.sign);
  }
  return signs.slice(0, CHAT_LENGTH).join("").replace(/ {2,}/g, " ").trim();   // spaces left by something dropped
}
