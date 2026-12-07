PY ?= .venv/bin/python

.PHONY: help venv test mutations up down logs check-public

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
