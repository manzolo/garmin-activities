PY ?= .venv/bin/python

.PHONY: help venv test mutations up down logs check-public demo

help: ## this list
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

venv: ## local virtualenv with the test dependencies
	python3 -m venv .venv && .venv/bin/pip install -q -r requirements-dev.txt

test: ## unit and API tests
	APP_AUTOSTART=0 $(PY) -m pytest -q

mutations: ## inject known defects and check the tests catch them
	$(PY) tests/mutations.py

up: ## build and start the container
	docker compose up -d --build

down: ## stop the container
	docker compose down

logs: ## container logs
	docker compose logs -f --tail 50

check-public: ## look for private data in the tree and the history
	@./scripts/check-public.sh

demo: ## fake archive in demo/ and a dev server on 127.0.0.1:8098 (no real data)
	$(PY) scripts/make_demo.py demo/data
	DATA_DIR=demo/data CACHE_DIR=demo/cache $(PY) -m uvicorn app.main:app --host 127.0.0.1 --port 8098 --reload
