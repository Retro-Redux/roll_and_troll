// The approved sounds and songs (Audio Design PMO, commit c7ed503 on art/soundboard-20270101).
// The files in assets/audio are kept exactly as approved.

/** Every sound moment and the recordings it may use. With more than one, each time draws one of them, evenly. */
export const EFFECTS = {
  tap: [2], card: [2], "your-turn": [1], hurry: [1], notice: [2], joined: [1], hop: [2], land: [2],
  "beast-chomp": [1], "beast-growl": [2], "knocked-out": [2], pig: [2], point: [1], grave: [1], "dice-stop": [3],
  "race-start": [3], portal: [1], "pushed-back": [3], showdown: [2], "crossed-out": [2], "get-up": [3],
  "beast-step": [3], costume: [1], "last-round": [3], podium: [3], chat: [3],
  roll: [1, 2, 3], power: [1, 2, 3], trip: [1, 3], surprise: [1, 2, 3], finish: [1, 2, 3], winner: [2, 3], star: [1, 2], rainbow: [1, 2, 3],
};

/** Each file holds half a second of the loop's end, the loop, and half a second of its start. Times in seconds. */
export const SONGS = {
  "menu-1": { title: "Velvet Parking", loopStart: 0.5, loopEnd: 55.88404166666667 },
  "menu-2": { title: "Lemon Lounge", loopStart: 0.5, loopEnd: 54.83958333333333 },
  "menu-3": { title: "Paisley Picnic", loopStart: 0.5, loopEnd: 53.832854166666664 },
  "race-1": { title: "Rubber Roads", loopStart: 0.5, loopEnd: 66.70460416666667 },
  "race-2": { title: "Sidecar Shuffle", loopStart: 0.5, loopEnd: 65.5848125 },
  "race-3": { title: "Fuzz Buggy", loopStart: 0.5, loopEnd: 64.499875 },
  "party-1": { title: "Confetti Club", loopStart: 0.5, loopEnd: 34.7855625 },
  "party-2": { title: "Double Dip", loopStart: 0.5, loopEnd: 33.60097916666667 },
};
export const songsFor = (place) => Object.keys(SONGS).filter((song) => song.startsWith(`${place}-`));

// Sounds are drawn with the browser's own chance, never with the match's dice: what is heard changes nothing in the game.
export const draw = (pool) => pool[Math.floor(Math.random() * pool.length)];
export const effectFile = (id, option) => `assets/audio/effects/${id}-${option}.mp3`;
export const songFile = (song) => `assets/audio/music/${song}-48.opus`;
