#!/usr/bin/env python3
"""Assemble the static site that plays entirely in the browser.

    python3 tools/build_site.py <pyodide-dir> [output-dir]

<pyodide-dir> is the unpacked `pyodide` npm package (for example node_modules/pyodide).
The output holds the web client, the Python engine as one archive, and the Pyodide
runtime that runs it, so any static host (GitHub Pages) can serve the whole game.
"""
from __future__ import annotations

import json
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNTIME_FILES = ("pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json")
ENGINE_SKIP = {"app.py"}  # the HTTP server is not needed in the browser


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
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
                archive.write(path, path.relative_to(source).as_posix())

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
    print(f"Built {out}")


if __name__ == "__main__":
    main()
