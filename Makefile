# anyconstructor — convenience wrapper over the npm scripts in package.json.
# Requires GNU Make and a POSIX shell (Git Bash / WSL on Windows, macOS, Linux).
# Recipes delegate to `npm run ...` / `npm test`, so package.json stays the
# single source of truth for the actual commands.
#
# Pass extra args through ARGS, e.g.:
#   make test ARGS=src/test/db-server.test.ts
#   make lint ARGS=--fix

.DEFAULT_GOAL := help

# npm creates this marker on install; when package-lock.json is newer, the
# file target below reinstalls dependencies automatically (order-only
# prerequisite on the dev/build/check targets, so `npm ci` only runs once).
NODE_MODULES_STAMP := node_modules/.package-lock.json

## --- Setup ---

.PHONY: help install env doctor

help: ## show this help
	@awk 'BEGIN { FS = ":.*## " } /^## / { print "\n" $$2 } /^[a-zA-Z0-9_-]+:.*## / { printf "  %-16s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

$(NODE_MODULES_STAMP): package-lock.json
	npm ci

install: ## clean-install dependencies (npm ci)
	npm ci

env: ## create .env from .env.example if it does not exist yet
	@if [ -f .env ]; then echo ".env already exists, leaving it untouched"; else cp .env.example .env && echo "created .env from .env.example - fill in your secrets"; fi

doctor: ## print toolchain versions and repo state
	@echo "node: $$(node --version 2>/dev/null || echo MISSING)"
	@echo "npm:  $$(npm --version 2>/dev/null || echo MISSING)"
	@echo "make: $$(make --version 2>/dev/null | head -1 || echo MISSING)"
	@if [ -f "$(NODE_MODULES_STAMP)" ]; then echo "deps: installed"; else echo "deps: missing - run 'make install'"; fi

## --- Development ---

.PHONY: dev run build build-dev preview

# Vite dev server listens on http://127.0.0.1:8080 (see vite.config.ts).
dev: ## start the Vite dev server
	npm run dev

run: dev ## alias for `make dev` (kept from the original Makefile)

build: ## production build into .output/
	npm run build

build-dev: ## build in development mode
	npm run build:dev

preview: ## preview the production build locally
	npm run preview

## --- Quality checks ---

.PHONY: typecheck lint format format-check test test-watch test-coverage check ci

typecheck: ## TypeScript type checking (tsc --noEmit)
	npm run typecheck

lint: ## ESLint (pass ARGS=--fix to auto-fix)
	npm run lint -- $(ARGS)

format: ## format the whole repo with Prettier (writes files)
	npm run format

format-check: ## verify formatting with Prettier (no writes)
	npx prettier --check . $(ARGS)

test: ## run the Vitest suite once (pass ARGS=<path|-t name> to filter)
	npm test -- $(ARGS)

test-watch: ## run Vitest in watch mode
	npm run test:watch -- $(ARGS)

test-coverage: ## run tests with a coverage report into coverage/
	npm run test:coverage

check: typecheck lint test ## typecheck + lint + tests (mirrors CI)
	@echo "check: OK"

ci: check ## alias for `make check`

## --- Database & Docker ---

.PHONY: db-backup docker-up docker-down docker-logs docker-build

db-backup: ## back up data/app.db into data/backups/ (see scripts/backup-db.mjs)
	npm run db:backup

docker-up: ## build and start the app via Docker Compose (foreground)
	docker compose up --build

docker-down: ## stop Docker Compose services
	docker compose down

docker-logs: ## follow Docker Compose logs
	docker compose logs -f app

docker-build: ## build the Docker image only
	docker compose build

## --- Cleanup ---

.PHONY: clean clean-all

clean: ## remove build output and caches (keeps node_modules and data/)
	rm -rf .output .vinxi dist coverage .tanstack .wrangler

clean-all: clean ## also remove node_modules (next run reinstalls)
	rm -rf node_modules

main:
	git checkout main
	git pull origin main

# Targets that need installed dependencies reinstall them when the lockfile
# changed. Order-only: a fresh stamp never forces the target itself to rebuild.
dev build build-dev preview typecheck lint format format-check test test-watch test-coverage: | $(NODE_MODULES_STAMP)
