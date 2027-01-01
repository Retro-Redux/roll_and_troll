// The packed engine of a built site: both ways of unpacking give the same bytes, and the trimmed Python library
// has everything the game can reach. Plays whole matches with every set and track, then checks each import the
// loaded modules could still make. Needs `make site` first.
// Example: node tools/test_engine_pack.mjs _site
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync, deflateRawSync, constants } from "node:zlib";
import { inflate, unpack } from "../web/inflate.js";

const site = path.resolve(process.argv[2] ?? "_site");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engine-"));
const names = ["vendor/pyodide/pyodide.asm.wasm", "vendor/pyodide/pyodide.asm.mjs", "vendor/pyodide/python_stdlib.zip", "py/game.zip"];
for (const name of names) {
  const packed = fs.readFileSync(path.join(site, `${name}.packed`)), right = gunzipSync(packed);
  const started = Date.now();
  assert.ok(right.equals(Buffer.from(inflate(new Uint8Array(packed)))), `${name}: the plain unpacker gives the same bytes`);
  const took = Date.now() - started;
  assert.ok(right.equals(Buffer.from(await unpack(new Uint8Array(packed).buffer))), `${name}: the browser's unpacker gives the same bytes`);
  assert.ok(right.equals(Buffer.from(await unpack(new Uint8Array(right).buffer))), `${name}: an already unpacked file is left alone`);
  fs.writeFileSync(path.join(dir, path.basename(name)), right);
  console.log(`ok  ${name}: ${packed.length} -> ${right.length} bytes (plain unpacker: ${took} ms)`);
}
// The kinds of block the engine's files may not contain: stored, and with the standard code.
const noise = Buffer.from(Array.from({ length: 70000 }, (_, n) => (n * 7919 + (n >> 3)) & 255));
for (const options of [{ level: 0 }, { strategy: constants.Z_FIXED }, { level: 9 }]) assert.ok(noise.equals(Buffer.from(inflate(new Uint8Array(gzipSync(noise, options))))));
assert.throws(() => inflate(new Uint8Array(gzipSync(noise)).fill(255, 40, 400)));
for (const name of ["pyodide.mjs", "pyodide-lock.json"]) fs.copyFileSync(path.join(site, "vendor/pyodide", name), path.join(dir, name));

const left = execFileSync("python3", ["-c", "import sys; sys.path.insert(0, sys.argv[1]); import build_site; print(' '.join(build_site.UNUSED_LIBRARY))", import.meta.dirname], { encoding: "utf8" }).trim();
const { loadPyodide } = await import(path.join(dir, "pyodide.mjs"));
const python = await loadPyodide({ indexURL: `${dir}/` });
python.unpackArchive(new Uint8Array(fs.readFileSync(path.join(dir, "game.zip"))), "zip", { extractDir: "/game" });
console.log(python.runPython(`
import ast, importlib.util, json, sys
sys.path.insert(0, "/game")
from derby.local import LocalMatch, handle

def finish(match):
    for _ in range(3000):
        pending = match.pending
        assert match.status != "error", match.error
        if match.status == "finished" or pending is None:
            break
        if pending["type"] == "select": match.act("select", next(card for card in match.players[0].hand if card not in match.players[0].used))
        elif pending["type"] == "draft": match.act("draft", pending["options"][0] if "options" in pending else match.view()["draft"]["pool"][0])
        elif pending["type"] == "decision": match.act("decision", pending["options"][-1]["id"])
        else: match.act(pending["type"], None)
    assert match.status == "finished", match.pending
matches = 0
for seed in range(30):
    match = LocalMatch("You", 5, seed, racers=("base", "second", "both")[seed % 3], tracks=("base", "second", "both")[seed // 3 % 3])
    finish(match); matches += 1
# Every module that is loaded now, and every import statement in it, however rarely it runs.
left_out = set("${left}".split())
fine = {"argparse", "doctest", "py_compile", "pydoc", "unittest", "rich"}   # only for running a module as a program, for help(), or behind a guard
missing = set()
for name, module in list(sys.modules.items()):
    file = getattr(module, "__file__", None) or ""
    if not file.endswith(".py"): continue
    try: source = module.__loader__.get_source(name)
    except Exception: continue
    for node in ast.walk(ast.parse(source or "")):
        wanted = [each.name for each in node.names] if isinstance(node, ast.Import) else [node.module] if isinstance(node, ast.ImportFrom) and not node.level else []
        for each in wanted:
            top = each.split(".")[0]
            if top in fine or top in sys.modules: continue
            try: found = importlib.util.find_spec(top)
            except Exception: found = None
            if not found and top in left_out: missing.add(f"{top} (from {name}, line {node.lineno})")
assert not missing, "left out of the library but still imported: " + ", ".join(sorted(missing))
f"ok  {matches} matches played to the end, and nothing left out of the library is imported by the {len(sys.modules)} loaded modules"
`));
fs.rmSync(dir, { recursive: true, force: true });
