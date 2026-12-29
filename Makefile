.PHONY: run test art

run:
	cd server && uv run uvicorn derby.app:app --reload --port 8000

test:
	cd server && uv run pytest

art:
	python3 tools/make_art.py
