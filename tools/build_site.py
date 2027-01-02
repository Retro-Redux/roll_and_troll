#!/usr/bin/env python3
"""Assemble the static site that plays entirely in the browser.

    python3 tools/build_site.py <pyodide-dir> [output-dir]
    python3 tools/build_site.py --stamp <site-dir>      (after changing files in a built site)

<pyodide-dir> is the unpacked `pyodide` npm package (for example node_modules/pyodide).
The output holds the web client, the Python engine as one archive, and the Pyodide
runtime that runs it, so any static host (GitHub Pages) can serve the whole game.
"""
from __future__ import annotations

import gzip
import hashlib
import io
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Parts of Python's standard library that neither the engine nor the runtime can reach, left out to save a
# megabyte. tools/test_engine_pack.mjs plays matches on what is left and checks every import it could still make.
UNUSED_LIBRARY = set("""
    _markupbase _pyio _pyrepl _sysconfigdata__emscripten_wasm32-emscripten argparse bdb cmd code colorsys compileall
    configparser cProfile ctypes doctest email ensurepip filecmp fileinput ftplib graphlib html http idlelib imaplib
    mailbox mimetypes modulefinder multiprocessing netrc nturl2path optparse pdb pickletools plistlib poplib profile
    pstats pty py_compile pyclbr pydoc pydoc_data quopri rlcompleter runpy sched shelve smtplib socketserver sqlite3
    symtable sysconfig tabnanny timeit tomllib trace turtle unittest venv wave webbrowser wsgiref xml xmlrpc zipapp
""".split())
ENCODINGS = set("""__init__ aliases ascii charmap cp437 idna latin_1 punycode raw_unicode_escape undefined unicode_escape
    utf_16 utf_16_be utf_16_le utf_32 utf_32_be utf_32_le utf_8 utf_8_sig""".split())
ENGINE_SKIP = {"app.py"}  # the HTTP server is not needed in the browser
# Full-size originals and the README's picture: kept in the repository, never loaded by the game.
NOT_SHIPPED = {"assets/ui/share.webp"} | {
    f"assets/logo{name}{shape}.png" for name in ("", "-second-spin", "-full-troll") for shape in ("", "-bar", "-square")}
# On the site, but not something the game loads (link previews), so devices don't keep it for playing offline.
NOT_KEPT = {"sw.js", ".nojekyll", "assets/ui/share.jpg"}


def packed(path: Path, data: bytes) -> None:
    """Write a file the way web/engine-worker.js unpacks it. No date inside, so equal input gives equal output."""
    path.with_name(path.name + ".packed").write_bytes(gzip.compress(data, 9, mtime=0))


def plain_zip(files: dict[str, bytes]) -> bytes:
    """A zip without compression of its own: packing it as one piece is a good deal smaller."""
    made = io.BytesIO()
    with zipfile.ZipFile(made, "w", zipfile.ZIP_STORED) as archive:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0))   # a fixed date, for the same reason
            entry.external_attr = 0o644 << 16
            archive.writestr(entry, data)
    return made.getvalue()


def library(source: Path) -> bytes:
    """Python's standard library without the parts the game cannot reach."""
    with zipfile.ZipFile(source) as archive:
        files = {name: archive.read(name) for name in archive.namelist() if not name.endswith("/")}
    def used(name: str) -> bool:
        top, _, rest = name.partition("/")
        if top == "encodings":
            return rest.removesuffix(".py") in ENCODINGS
        return top.removesuffix(".py") not in UNUSED_LIBRARY
    return plain_zip({name: data for name, data in files.items() if used(name)})


def stamp(out: Path) -> None:
    """Name the build after its contents and give sw.js the list of files to keep on the device."""
    def digest(path: str) -> str:
        return hashlib.sha256((out / path).read_bytes()).hexdigest()

    def name(files: dict[str, str]) -> str:
        return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:12]

    paths = sorted(path.relative_to(out).as_posix() for path in out.rglob("*") if path.is_file())
    files = {path: digest(path) for path in paths if path not in NOT_KEPT and path != "build.js"}
    code = {path: value for path, value in files.items() if path.endswith((".js", ".mjs")) or path.endswith(".packed")}
    build = name({**files, "sw.js": re.sub(r"/\*(BUILD|FILES|LATER)\*/.*?/\*\1\*/", "", (out / "sw.js").read_text())})
    (out / "build.js").write_text(f'export const BUILD = "{build}";\nexport const CODE = "{name(code)}";\n')
    files["build.js"] = digest("build.js")
    # What a first visit fetches last: the sounds and songs, the manual's paintings and the moving pictures,
    # original racers first. Nobody waits for the songs: a page with music on asks for the one it plays itself.
    # A racer whose moving picture is not there yet is shown standing still (racers/<name>-idle.webp).
    cast = json.loads((out / "cast.json").read_text())
    later = [path for folder in ("audio/effects", "audio/music", "manual") for path in files if path.startswith(f"assets/{folder}/")]
    for which in ("base", "second"):
        later += [path for racer, entry in cast.items() if entry["set"] == which and (path := f"assets/racers/{racer}.webp") in files]
    later += [path for path in ("assets/racers/beast.webp",) if path in files]   # the loose Beast, which is no racer
    worker = (out / "sw.js").read_text()
    for key, value in (("BUILD", json.dumps(build)), ("FILES", json.dumps(files, sort_keys=True)), ("LATER", json.dumps(later))):
        worker, count = re.subn(rf"/\*{key}\*/.*?/\*{key}\*/", lambda _: f"/*{key}*/{value}/*{key}*/", worker)
        if count != 1:
            raise SystemExit(f"sw.js has no single place for {key}")
    (out / "sw.js").write_text(worker)
    size = lambda paths: sum((out / path).stat().st_size for path in paths) / 1e6
    print(f"Build {build}: {len(files)} files, {size(files):.1f} MB kept for offline play, {size(files) - size(later):.1f} MB of it needed to play")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    if sys.argv[1] == "--stamp":
        return stamp(Path(sys.argv[2]))
    runtime = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "_site"
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(ROOT / "web", out)
    for name in NOT_SHIPPED:
        (out / name).unlink()

    (out / "py").mkdir()
    source = ROOT / "server" / "src"
    packed(out / "py" / "game.zip", plain_zip({
        path.relative_to(source).as_posix(): path.read_bytes() for path in source.rglob("*")
        if path.is_file() and "__pycache__" not in path.parts and path.name not in ENGINE_SKIP}))

    vendor = out / "vendor" / "pyodide"
    vendor.mkdir(parents=True)
    shutil.copy2(runtime / "pyodide.mjs", vendor / "pyodide.mjs")
    for name in ("pyodide.asm.mjs", "pyodide.asm.wasm"):
        packed(vendor / name, (runtime / name).read_bytes())
    packed(vendor / "python_stdlib.zip", library(runtime / "python_stdlib.zip"))
    # The full list names hundreds of add-on packages; the game uses none.
    lock = json.loads((runtime / "pyodide-lock.json").read_text())
    (vendor / "pyodide-lock.json").write_text(json.dumps({**lock, "packages": {}}))
    shutil.copy2(ROOT / "THIRD_PARTY_LICENSES" / "magsim-LICENSE", out / "magsim-LICENSE.txt")
    shutil.copy2(ROOT / "THIRD_PARTY_LICENSES" / "peerjs-LICENSE", out / "peerjs-LICENSE.txt")
    shutil.copy2(ROOT / "THIRD_PARTY_LICENSES" / "noto-emoji-LICENSE", out / "noto-emoji-LICENSE.txt")
    # Every shipped font's licence text, one after the other, for the link in Credits.
    fonts = sorted((ROOT / "THIRD_PARTY_LICENSES" / "fonts").glob("*-OFL.txt"))
    (out / "fonts-LICENSES.txt").write_text("\n\n".join(f"===== {path.stem.removesuffix('-OFL')} =====\n\n{path.read_text(encoding='utf-8').strip()}" for path in fonts) + "\n", encoding="utf-8")
    shutil.copy2(ROOT / "THIRD_PARTY_LICENSES" / "qrcode-generator-LICENSE", out / "qrcode-generator-LICENSE.txt")
    # The racer and surprise card texts as plain files: a friend who opens an invite link gets to the join
    # screen with these, without waiting for the rules engine (the host's device runs the game).
    try:
        sys.path.insert(0, str(source))
        from derby.cast import CAST
        from derby.match import wildcard_list
        keys = ("name", "power", "summary", "details", "set")
        (out / "cast.json").write_text(json.dumps({racer: {key: entry[key] for key in keys} for racer, entry in CAST.items()}))
        (out / "wildcards.json").write_text(json.dumps(wildcard_list()))
    except Exception as problem:  # the game still works without them, only slower for invited friends
        print(f"No cast.json: {problem}")
    (out / ".nojekyll").write_text("")
    stamp(out)
    print(f"Built {out}")


if __name__ == "__main__":
    main()
