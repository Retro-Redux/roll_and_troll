.PHONY: run test rules art site

run:
	cd server && uv run uvicorn derby.app:app --reload --port 8000

test:
	cd server && uv run --extra dev pytest

# The upstream engine's own rule tests, run against our copy of the engine.
rules:
	tools/upstream_rule_tests.sh

art:
	python3 tools/make_art.py

# Static build that plays without a server (what GitHub Pages serves). Preview: python3 -m http.server -d _site
site:
	npm install --no-save --prefix .site-tools pyodide@314.0.8
	python3 tools/build_site.py .site-tools/node_modules/pyodide _site
