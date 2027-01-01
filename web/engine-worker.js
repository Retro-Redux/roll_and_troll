// Runs the game's Python rules engine inside the browser, off the main thread.
// The big files arrive packed (tools/build_site.py) and are unpacked here.
import { loadPyodide } from "./vendor/pyodide/pyodide.mjs";
import { unpack } from "./inflate.js";

const runtime = new URL("./vendor/pyodide/", import.meta.url).href;
const fetchPlain = self.fetch.bind(self);
async function file(url) {
  const reply = await fetchPlain(`${url}.packed`);
  if (!reply.ok) throw new Error("The game files could not be loaded.");
  return unpack(await reply.arrayBuffer());
}

// Python's loader asks for its files by their plain names: it gets the unpacked ones.
const TYPES = { "pyodide.asm.wasm": "application/wasm", "python_stdlib.zip": "application/zip" };
self.fetch = (input, options) => {
  const url = String(input?.url ?? input);
  const type = url.startsWith(runtime) && TYPES[url.slice(runtime.length)];
  return type ? file(url).then((body) => new Response(body, { headers: { "Content-Type": type } })) : fetchPlain(input, options);
};

const ready = (async () => {
  const game = file(new URL("./py/game.zip", import.meta.url).href);
  const script = file(`${runtime}pyodide.asm.mjs`);
  game.catch(() => {}); script.catch(() => {});   // whoever waits for them below reports it
  const pyodide = await loadPyodide({
    indexURL: runtime,
    createPyodideModule: async (settings) => {
      const url = URL.createObjectURL(new Blob([await script], { type: "text/javascript" }));
      try { return await (await import(url)).default(settings); } finally { URL.revokeObjectURL(url); }
    },
  });
  pyodide.unpackArchive(await game, "zip", { extractDir: "/game" });
  pyodide.runPython('import sys; sys.path.insert(0, "/game")');
  return pyodide.pyimport("derby.local").handle;
})();

self.onmessage = async ({ data }) => {
  try {
    const handle = await ready;
    self.postMessage({ id: data.id, reply: handle(data.method, data.path, data.body ?? "") });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message ?? error) });
  }
};
