// Talks to the game engine. With the Python server running (`make run`) requests go to it;
// on a static host such as GitHub Pages the same engine runs inside the page instead.
import { BUILD } from "./build.js";

let mode;
let worker;
let nextId = 1;
const waiting = new Map();

/** A request that got no answer at all, unlike one the engine refused: `unreachable` says so. */
const noAnswer = () => { throw Object.assign(new Error("The game server does not answer."), { unreachable: true }); };

async function viaServer(path, options) {
  const response = await fetch(path.slice(1), options && { method: options.method ?? "POST", headers: { "Content-Type": "application/json" }, body: options.body ? JSON.stringify(options.body) : undefined }).catch(noAnswer);
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail ?? "Something went wrong.");
  }
  return response.json().catch(noAnswer);
}

function viaWorker(path, options) {
  if (!worker) {
    worker = new Worker(new URL("./engine-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      const pending = waiting.get(data.id);
      waiting.delete(data.id);
      if (!pending) return;
      if (data.error) return pending.reject(new Error(data.error));
      const { status, body } = JSON.parse(data.reply);
      if (status === 200) pending.resolve(body);
      else pending.reject(new Error(body.detail ?? "Something went wrong."));
    };
    worker.onerror = () => {
      for (const pending of waiting.values()) pending.reject(new Error("The game engine could not start in this browser."));
      waiting.clear();
    };
  }
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, method: options ? options.method ?? "POST" : "GET", path, body: options?.body ? JSON.stringify(options.body) : "" });
  });
}

async function detect() {
  if (BUILD !== "dev") return "local";   // a built site has no server to ask
  try {
    const response = await fetch("api/cast");
    if (response.ok && (response.headers.get("content-type") ?? "").includes("json")) return "server";
  } catch { /* no server: fall through */ }
  return "local";
}

// A friend who joined someone else's room has no match of their own: their match requests go to the host's device.
let remote = null;
export function setRemote(handler) { remote = handler; }

export async function api(path, options) {
  if (remote && path.startsWith("/api/match")) return remote(path, options);
  return direct(path, options);
}

/** Straight to the engine on this device, whoever is hosting. */
export async function direct(path, options) {
  mode ??= await detect();
  return mode === "server" ? viaServer(path, options) : viaWorker(path, options);
}
