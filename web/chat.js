// Chat between the players of a game with friends. Solo games have none and keep their race log as it was.
// On a computer's race screen the chat sits under the racers, where the log is in a solo game, with the log
// as its second tab. Everywhere else (phones, the lobby, the final scores) a round button opens it as a panel.
// Messages are shown as plain text and as the game's own emoji pictures, never as markup.
import { onChat, room, sayChat } from "./room.js";
import { CHAT_LENGTH, chatParts, EMOJI } from "./emoji.js";
import { PLAYER_COLORS } from "./board.js";
import { play } from "./audio.js";

const wide = matchMedia("(min-width: 981px)");   // below this the race screen is one column and the chat floats
const roomy = matchMedia("(min-width: 601px)");   // from this width the lobby has the chat on the page itself
const PEEK_MS = 3500;
const ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-5 4v-4H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z" fill="#fff" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><circle cx="8" cy="10.5" r="1.3" fill="currentColor"/><circle cx="12" cy="10.5" r="1.3" fill="currentColor"/><circle cx="16" cy="10.5" r="1.3" fill="currentColor"/></svg>`;
const SMILE = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="#ffc914" stroke="currentColor" stroke-width="2.2"/><circle cx="8.6" cy="10" r="1.4" fill="currentColor"/><circle cx="15.4" cy="10" r="1.4" fill="currentColor"/><path d="M7.8 14.2c1.1 1.7 2.5 2.5 4.2 2.5s3.1-.8 4.2-2.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const PLANE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l15-7-5 15-3-6-7-2Z" fill="#fff" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
const CROSS = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;

let layer = null, panel = null, lines = null, input = null, tray = null;
let tab = "chat", open = false, docked = false, unread = 0, peekTimer = 0, painted = 0, names = "", typing = false;
let paintLog = () => {};
const part = (name) => layer.querySelector(name) ?? panel.querySelector(name);

function build() {
  layer = document.createElement("div");
  layer.id = "chat-layer";
  layer.hidden = true;
  layer.innerHTML = `<div class="chat-peek" role="status" hidden></div>
    <button class="chat-fab" aria-label="Open chat" aria-expanded="false">${ICON}<span class="chat-badge" hidden></span></button>
    <div class="chat-scrim" hidden></div>
    <div class="chat-sheet" aria-hidden="true"><button class="chat-grab" aria-label="Close chat"><i></i></button><div class="chat-slot"></div></div>`;
  panel = document.createElement("section");
  panel.className = "chatpanel";
  panel.setAttribute("aria-label", "Chat");
  panel.innerHTML = `<div class="chat-tabs" role="tablist">
      <button role="tab" data-chat-tab="chat" aria-selected="true">Chat<i class="chat-dot" hidden></i></button>
      <button role="tab" data-chat-tab="log" aria-selected="false">Log</button>
      <button class="chat-close" aria-label="Close chat">${CROSS}</button>
    </div>
    <div class="chat-lines" aria-live="polite"></div>
    <div class="log" id="log" aria-label="Race log" hidden></div>
    <div class="chat-tray" role="group" aria-label="Emoji" hidden></div>
    <form class="chat-form" autocomplete="off">
      <div class="chat-field"><input class="chat-input" type="text" maxlength="${CHAT_LENGTH}" placeholder="Say something…" aria-label="Your message" enterkeyhint="send" />
        <button type="button" class="chat-emoji" aria-label="Emoji" aria-expanded="false">${SMILE}</button></div>
      <button class="chat-send" aria-label="Send"><span>Send</span>${PLANE}</button>
    </form>`;
  lines = panel.querySelector(".chat-lines");
  input = panel.querySelector(".chat-input");
  tray = panel.querySelector(".chat-tray");
  for (const emoji of EMOJI) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.sign = emoji.sign;
    button.setAttribute("aria-label", emoji.name);
    button.append(picture(emoji));
    tray.append(button);
  }
  document.body.append(layer);

  panel.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.chatTab) setTab(button.dataset.chatTab);
    else if (button.classList.contains("chat-close")) setOpen(false);
    else if (button.classList.contains("chat-emoji")) showTray(tray.hidden);
    else if (button.dataset.sign) addSign(button.dataset.sign);
  });
  panel.querySelector(".chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const words = input.value;
    input.value = "";
    showTray(false);
    sayChat(words);
  });
  // Keys typed in the chat are for the chat: Escape closes the emoji or the panel and never opens the game's menu.
  panel.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key !== "Escape") return;
    if (!tray.hidden) showTray(false); else if (open) setOpen(false); else input.blur();
  });
  part(".chat-fab").addEventListener("click", () => setOpen(true));
  part(".chat-peek").addEventListener("click", () => setOpen(true));
  part(".chat-scrim").addEventListener("click", () => setOpen(false));
  part(".chat-grab").addEventListener("click", () => setOpen(false));
  document.addEventListener("pointerdown", (event) => { if (!tray.hidden && !event.target.closest?.(".chat-tray, .chat-emoji")) showTray(false); });
  // The panel stays above a phone's keyboard, which covers the bottom of the page without resizing it.
  const view = window.visualViewport;
  const fit = () => {
    layer.style.setProperty("--chat-keys", `${view ? Math.max(0, Math.round(innerHeight - view.height - view.offsetTop)) : 0}px`);
    layer.style.setProperty("--chat-tall", `${Math.round(view?.height ?? innerHeight)}px`);
  };
  view?.addEventListener("resize", fit);
  view?.addEventListener("scroll", fit);
  fit();
}

function picture(emoji) {
  const image = document.createElement("img");
  image.className = "emoji";
  image.src = `assets/emoji/${emoji.file}.svg`;
  image.alt = emoji.sign;
  image.draggable = false;
  return image;
}

function addSign(sign) {
  const at = input.selectionStart ?? input.value.length;
  const next = input.value.slice(0, at) + sign + input.value.slice(input.selectionEnd ?? at);
  if ([...next].length > CHAT_LENGTH) return;
  input.value = next;
  // With a mouse the typing box keeps the caret. On a touch screen it is left alone, so the keyboard does not jump up.
  if (matchMedia("(hover: hover)").matches) { input.focus(); input.setSelectionRange(at + sign.length, at + sign.length); }
}

function lineHtml(line) {
  const row = document.createElement("p");
  const seat = room.players.findIndex((player) => player.name === line.name);
  const mine = seat === room.you;
  const bar = document.createElement("i");
  bar.style.background = PLAYER_COLORS[seat >= 0 ? seat : line.seat] ?? "#888";
  const name = document.createElement("b");
  name.textContent = mine ? `${line.name} (you) ` : `${line.name} `;
  const words = document.createElement("span");
  const parts = chatParts(line.text);
  for (const each of parts) words.append(typeof each === "string" ? each : picture(each));   // text nodes and pictures only
  if (parts.length && parts.every((each) => typeof each !== "string" || !each.trim())) row.className = "only-emoji";
  row.append(bar, name, words);
  return row;
}

function atEnd() { return lines.scrollHeight - lines.scrollTop - lines.clientHeight < 40; }
function toEnd() { lines.scrollTop = lines.scrollHeight; }

/** Draw the whole list again: after joining, coming back, or a change of players' colors. */
function paintAll() {
  lines.replaceChildren(...room.chat.map(lineHtml));
  painted = room.chat.at(-1)?.id ?? 0;
  names = nameList();
  toEnd();
}
const nameList = () => room.players.map((player) => player.name).join("\n");

function heard(line) {
  if (!panel) return;
  if (!line) { unread = 0; paintAll(); return paintUnread(); }
  const stay = atEnd();
  lines.append(lineHtml(line));
  while (lines.children.length > 100) lines.firstChild.remove();
  painted = line.id;
  const mine = line.name === room.players[room.you]?.name;
  if (stay || mine) toEnd();
  if (mine || layer.hidden) return;
  play("chat");
  const seen = docked ? tab === "chat" : open && tab === "chat";
  if (seen) return;
  unread += 1;
  paintUnread();
  if (docked || open) return;
  const peek = part(".chat-peek");
  const name = document.createElement("b");
  name.textContent = `${line.name}: `;
  peek.replaceChildren(name, ...chatParts(line.text).map((each) => typeof each === "string" ? each : picture(each)));
  peek.hidden = false;
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => { peek.hidden = true; }, PEEK_MS);
}

function paintUnread() {
  const badge = part(".chat-badge");
  badge.hidden = !unread;
  badge.textContent = unread > 9 ? "9+" : String(unread);
  part(".chat-fab").setAttribute("aria-label", unread ? `Open chat, ${unread} new` : "Open chat");
  panel.querySelector(".chat-dot").hidden = !(unread && tab !== "chat");
}

function showTray(on) {
  tray.hidden = !on;
  panel.querySelector(".chat-emoji").setAttribute("aria-expanded", String(on));
}

function setTab(next) {
  tab = next === "log" && !panel.classList.contains("no-log") ? "log" : "chat";
  for (const button of panel.querySelectorAll("[data-chat-tab]")) button.setAttribute("aria-selected", String(button.dataset.chatTab === tab));
  lines.hidden = tab !== "chat";
  panel.querySelector("#log").hidden = tab !== "log";
  panel.querySelector(".chat-form").hidden = tab !== "chat";
  if (tab !== "chat") showTray(false);
  else if (docked || open) { unread = 0; toEnd(); }
  paintUnread();
}

function setOpen(on) {
  open = Boolean(on) && !docked;
  layer.classList.toggle("open", open);
  part(".chat-scrim").hidden = !open;
  part(".chat-fab").setAttribute("aria-expanded", String(open));
  part(".chat-sheet").setAttribute("aria-hidden", String(!open));
  part(".chat-sheet").inert = !open;
  if (open) {
    part(".chat-peek").hidden = true;
    setTab(tab);
  } else {
    showTray(false);
    if (panel.contains(document.activeElement)) document.activeElement.blur();
  }
}

/** Put the chat where this screen wants it, or take it away outside a game with friends. */
function sync(drawn = false) {
  const on = Boolean(room.role && room.code && room.players.length);
  if (!on) {
    if (!layer) return;
    setOpen(false);
    layer.hidden = true;
    panel.remove();
    unread = 0;
    return;
  }
  if (!layer) build();
  const home = document.getElementById("chat-home");
  // The race has the chat under the racers, the lobby beside or under its window. Phones have the sliding panel.
  const lobby = Boolean(home?.classList.contains("lobby-chat"));
  const dock = Boolean(home) && (lobby ? roomy : wide).matches;
  if (dock !== docked || layer.hidden) { docked = dock; if (docked) setOpen(false); }
  const slot = docked ? home : part(".chat-slot");
  if (panel.parentElement !== slot) {
    slot.append(panel);
    // A screen that is drawn again (the lobby, each time someone joins) takes the chat out and puts it back:
    // whoever was typing goes on typing, and the list stays at its newest line.
    toEnd();
    if (typing && docked) part(".chat-input").focus({ preventScroll: true });
  }
  layer.hidden = false;
  layer.classList.toggle("docked", docked);
  // The log belongs to a race. The lobby and the final scores have the chat alone.
  panel.classList.toggle("no-log", !home || lobby);
  if (home && docked && !lobby) {
    // The box keeps its full height when the window has the room, and never pushes itself off the screen.
    const list = document.getElementById("lineup");
    home.style.setProperty("--chat-room", `${Math.round(innerHeight - (list?.getBoundingClientRect().bottom ?? 0) - scrollY - 32)}px`);
  }
  if ((room.chat.at(-1)?.id ?? 0) !== painted || lines.children.length !== room.chat.length || names !== nameList()) paintAll();
  if (drawn) paintLog();   // a new screen starts with the log as the game has it now
  setTab(tab);
  if (!docked) setOpen(open);
}

/** Start the chat. `log` draws the race log into the element with the id "log", which the chat holds in a game with friends. */
export function initChat({ log }) {
  paintLog = log;
  onChat(heard);
  new MutationObserver(() => sync(true)).observe(document.getElementById("app"), { childList: true });
  wide.addEventListener("change", () => sync());
  roomy.addEventListener("change", () => sync());
  // Whether the person's last tap, click or key went to the chat's typing box.
  for (const kind of ["pointerdown", "keydown"]) addEventListener(kind, (event) => { typing = Boolean(event.target?.closest?.(".chat-form")); }, true);
  addEventListener("resize", () => sync());
}
/** The room changed (someone joined, the game began or ended) without a new screen being drawn. */
export const chatSync = () => sync();
