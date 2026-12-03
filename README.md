# anyconstructor

[![CI](https://github.com/zhenya194/anyconstructor/actions/workflows/ci.yml/badge.svg)](https://github.com/zhenya194/anyconstructor/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/zhenya194/anyconstructor/branch/main/graph/badge.svg)](https://codecov.io/gh/zhenya194/anyconstructor)

Tech stack: TanStack Start (React) + Vite + Tailwind CSS, with SQLite
(`node:sqlite`) as the only datastore.

## Quick start

Requires a Node.js with a working `node:sqlite` module (experimental — expect
an experimental-feature warning). Developed on Node 24.

```bash
npm i
npm run dev
```

## Development

```bash
npm run typecheck     # TypeScript
npm run lint          # ESLint
npm test              # Vitest
npm run test:coverage # Vitest with a coverage report in coverage/
```

Every push to `main` and every pull request runs typecheck, lint, and tests in
GitHub Actions (`.github/workflows/ci.yml`). A separate `Codecov` workflow
(`.github/workflows/codecov.yml`) runs the tests with coverage and uploads the
report to [Codecov](https://codecov.io/gh/zhenya194/anyconstructor). Uploads
authenticate with GitHub OIDC (`use_oidc`), so no stored token is required for
this repository's branches; add a `CODECOV_TOKEN` repository secret only if the
Codecov project has token authentication enabled and OIDC is unavailable.

## Docker

Copy `.env.example` to `.env` and fill in whatever you need (all values are
optional for a local run). Then build and start the app:

```bash
docker compose up --build
```

The app listens on <http://localhost:3000>. SQLite data and hosted bot files
live in the `app-data` volume, so they survive container rebuilds.
