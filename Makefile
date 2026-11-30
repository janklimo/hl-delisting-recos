PY := backend/.venv/bin/python

.PHONY: setup data refresh dev build preview

setup:            ## create venv + install web deps
	python3 -m venv backend/.venv
	$(PY) -m pip install -q -r backend/requirements.txt
	cd web && pnpm install

data:             ## build today's JSON (cached per UTC day; ~5 min cold, seconds warm)
	cd backend && .venv/bin/python -m hl_delisting

refresh:          ## force re-download of everything for today
	cd backend && .venv/bin/python -m hl_delisting --refresh

dev: data         ## build data, then serve the app at http://localhost:5173
	cd web && pnpm dev --open

build: data       ## static site in web/dist (data included)
	cd web && pnpm build

preview: build
	cd web && pnpm preview --open
