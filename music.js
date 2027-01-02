// The recorded songs: which one plays where, and moving from one to the next.
//
// - Menu, lobby, draft and picking a racer: one song, drawn once and kept until a match has been played to its end.
// - Races: the three race songs in a shuffled order. A fourth race repeats the first or second race's song.
// - Final scores: one song, drawn once per match.
// A match keeps its songs on this device, so a reload or coming back to a game does not draw them again.
import { draw, songFile, SONGS, songsFor } from "./soundlist.js";

const FADE = 1;           // seconds, from one song to another
const KEPT = "rollandtroll-songs";

/** The songs of one match. No race has the song of the race before it. */
export function dealSongs(races = 4) {
  const order = songsFor("race");
  for (let last = order.length - 1; last > 0; last--) {
    const other = Math.floor(Math.random() * (last + 1));
    [order[last], order[other]] = [order[other], order[last]];
  }
  while (order.length < races) order.push(draw([...new Set(order)].filter((song) => song !== order.at(-1))));
  return { races: order, party: draw(songsFor("party")) };
}

let dealt = null;   // the last few matches, newest first
function matchSongs(id, races) {
  if (!dealt) {
    try { dealt = JSON.parse(localStorage.getItem(KEPT)); } catch { /* nothing kept */ }
    const sound = (match) => match && Array.isArray(match.races) && [...match.races, match.party].every((song) => Object.hasOwn(SONGS, song));
    dealt = Array.isArray(dealt) ? dealt.filter(sound) : [];
  }
  let match = dealt.find((each) => each.id === id);
  if (!match || match.races.length < races) {
    match = { id, ...dealSongs(races) };
    dealt = [match, ...dealt.filter((each) => each.id !== id)].slice(0, 3);
    try { localStorage.setItem(KEPT, JSON.stringify(dealt)); } catch { /* private browsing */ }
  }
  return match;
}

/** Plays the song of the current scene while it is switched on. `sound()` gives the audio context and the music's
 * way out; `tune` starts and stops the stand-in tune; `started` hears which song began. */
export function createPlayer({ sound, tune, started = () => {} }) {
  let on = false, scene = null, playing = null, asked = 0;
  let unreadable = false;       // this browser can't decode the songs: the stand-in tune plays instead
  let menuSong = null, menuAt = 0;
  const files = new Map();      // song -> its file, still packed (about 0.4 MB). Only the song that plays is unpacked.

  function file(song) {
    if (!files.has(song)) {
      files.set(song, fetch(new URL(songFile(song), import.meta.url)).then((reply) => {
        if (!reply.ok) throw new Error(`${song}: ${reply.status}`);
        return reply.arrayBuffer();
      }).catch((error) => { files.delete(song); throw error; }));
    }
    return files.get(song);
  }

  /** How loud a song is right now. Firefox does not say during a fade, so it is worked out. */
  const loudness = ({ from, to, at, length }, now) => from + (to - from) * Math.min(1, Math.max(0, (now - at) / length));

  function fadeOut(seconds) {
    if (!playing) return;
    const { song, node, gain, origin, fade } = playing;
    const now = sound().context.currentTime;
    const { loopStart, loopEnd } = SONGS[song];
    if (song === menuSong) menuAt = Math.max(0, now - origin) % (loopEnd - loopStart);
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(loudness(fade, now), now);
    gain.gain.linearRampToValueAtTime(0, now + seconds);
    node.stop(now + seconds);
    playing = null;
  }

  async function follow() {
    if (!on || !scene) return;
    const { song, next } = scene;
    const mine = ++asked;
    if (playing?.song === song) return;
    const standIn = () => { fadeOut(0.3); tune.start(); };
    if (unreadable) return standIn();
    let packed;
    try { packed = await file(song); } catch {
      // Offline and not on the device yet, most likely. The song gets another try when the connection is back.
      if (mine === asked) standIn();
      return;
    }
    if (mine !== asked) return;
    const { context, out } = sound();
    let buffer;
    try {
      // Only trying tells whether this browser reads these files. Older ones answer through callbacks alone.
      buffer = await new Promise((resolve, reject) => { context.decodeAudioData(packed.slice(0), resolve, reject)?.catch?.(reject); });
      if (buffer.duration < SONGS[song].loopEnd) throw new Error(`${song} came out too short`);
    } catch (error) {
      console.warn("The songs can't be played here, so the simple tune plays:", error);
      unreadable = true;
      files.clear();
      if (mine === asked) standIn();
      return;
    }
    if (mine !== asked) return;
    const { loopStart, loopEnd } = SONGS[song];
    const now = context.currentTime, length = playing ? FADE : 0.04;
    fadeOut(length);
    tune.stop();
    const node = context.createBufferSource(), gain = context.createGain();
    node.buffer = buffer;
    node.loop = true; node.loopStart = loopStart; node.loopEnd = loopEnd;
    node.connect(gain).connect(out);
    node.onended = () => gain.disconnect();   // lets go of the unpacked song (about 25 MB)
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + length);
    const from = song === menuSong ? menuAt : 0;   // the menu song goes on where it was, between races
    node.start(now, loopStart + from);
    playing = { song, node, gain, origin: now - from, fade: { from: 0, to: 1, at: now, length } };
    started(song);
    if (next) file(next).catch(() => {});   // the next song of the match is ready when its race begins
  }
  addEventListener("online", follow);

  return {
    /** Where the game is: { place: "menu" | "race" | "party", match, race, races }. Asking twice changes nothing. */
    scene({ place, match = null, race = 1, races = 4 }) {
      const songs = match ? matchSongs(match, races) : null;
      if (place === "party") menuSong = null; else if (!menuSong) { menuSong = draw(songsFor("menu")); menuAt = 0; }
      const ofRace = (number) => songs?.races[number - 1] ?? null;
      const song = place === "party" ? songs.party : place === "race" ? ofRace(race) : menuSong;
      const next = place === "party" ? null : place === "race" ? (race < races ? ofRace(race + 1) : songs.party) : ofRace(race);
      if (scene?.song === song && scene.next === next) return;
      scene = { song, next };
      const wanted = new Set([menuSong, ...(songs ? [...songs.races, songs.party] : [])]);
      for (const kept of files.keys()) if (!wanted.has(kept)) files.delete(kept);
      follow();
    },
    turn(value) {
      if (on === value) return;
      on = value;
      if (on) return follow();
      asked++;
      fadeOut(0.08);
      tune.stop();
    },
  };
}
