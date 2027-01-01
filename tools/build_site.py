#!/usr/bin/env python3
"""Assemble the static site that plays entirely in the browser.

    python3 tools/build_site.py <pyodide-dir> [output-dir]
    python3 tools/build_site.py --stamp <site-dir>      (after changing files in a built site)

<pyodide-dir> is the unpacked `pyodide` npm package (for example node_modules/pyodide).
The output holds the web client, the Python engine as one archive, and the Pyodide
runtime that runs it, so any static host (GitHub Pages) can serve the whole game.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNTIME_FILES = ("pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json")
ENGINE_SKIP = {"app.py"}  # the HTTP server is not needed in the browser
# Files the game itself never loads, so devices don't keep them for playing offline.
NOT_KEPT = {"sw.js", ".nojekyll", "assets/ui/share.jpg", "assets/ui/share.webp"} | {
    f"assets/logo{name}-{shape}.png" for name in ("", "-second-spin", "-full-troll") for shape in ("bar", "square")}


def stamp(out: Path) -> None:
    """Name the build after its contents and give sw.js the list of files to keep on the device."""
    def digest(path: str) -> str:
        return hashlib.sha256((out / path).read_bytes()).hexdigest()

    def name(files: dict[str, str]) -> str:
        return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:12]

    paths = sorted(path.relative_to(out).as_posix() for path in out.rglob("*") if path.is_file())
    files = {path: digest(path) for path in paths if path not in NOT_KEPT and path != "build.js"}
    code = {path: value for path, value in files.items() if path.endswith((".js", ".mjs")) or path == "py/game.zip"}
    build = name({**files, "sw.js": re.sub(r"/\*(BUILD|FILES)\*/.*?/\*\1\*/", "", (out / "sw.js").read_text())})
    (out / "build.js").write_text(f'export const BUILD = "{build}";\nexport const CODE = "{name(code)}";\n')
    files["build.js"] = digest("build.js")
    worker = (out / "sw.js").read_text()
    for key, value in (("BUILD", json.dumps(build)), ("FILES", json.dumps(files, sort_keys=True))):
        worker, count = re.subn(rf"/\*{key}\*/.*?/\*{key}\*/", lambda _: f"/*{key}*/{value}/*{key}*/", worker)
        if count != 1:
            raise SystemExit(f"sw.js has no single place for {key}")
    (out / "sw.js").write_text(worker)
    print(f"Build {build}: {len(files)} files, {sum((out / path).stat().st_size for path in files) / 1e6:.1f} MB kept for offline play")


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

    (out / "py").mkdir()
    source = ROOT / "server" / "src"
    with zipfile.ZipFile(out / "py" / "game.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(source.rglob("*")):
            if path.is_file() and "__pycache__" not in path.parts and path.name not in ENGINE_SKIP:
                # A fixed date, so the same source always gives the same archive and the same build name.
                entry = zipfile.ZipInfo(path.relative_to(source).as_posix(), (2020, 1, 1, 0, 0, 0))
                entry.compress_type = zipfile.ZIP_DEFLATED
                entry.external_attr = 0o644 << 16
                archive.writestr(entry, path.read_bytes())

    vendor = out / "vendor" / "pyodide"
    vendor.mkdir(parents=True)
    for name in RUNTIME_FILES:
        shutil.copy2(runtime / name, vendor / name)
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
