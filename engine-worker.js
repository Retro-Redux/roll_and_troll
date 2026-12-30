// Runs the game's Python rules engine inside the browser, off the main thread.
import { loadPyodide } from "./vendor/pyodide/pyodide.mjs";

const ready = (async () => {
  const pyodide = await loadPyodide({ indexURL: new URL("./vendor/pyodide/", import.meta.url).href });
  const archive = await fetch(new URL("./py/game.zip", import.meta.url));
  if (!archive.ok) throw new Error("The game files could not be loaded.");
  pyodide.unpackArchive(await archive.arrayBuffer(), "zip", { extractDir: "/game" });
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
