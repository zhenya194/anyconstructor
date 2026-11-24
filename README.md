# bot-constructor

Tech stack: TanStack Start (React) + Vite + Tailwind CSS, with SQLite
(`node:sqlite`) as the only datastore.

## Quick start

Requires a Node.js with a working `node:sqlite` module (experimental — expect
an experimental-feature warning). Developed on Node 24.

```bash
npm i
npm run dev
```

## Docker

Copy `.env.example` to `.env` and fill in whatever you need (all values are
optional for a local run). Then build and start the app:

```bash
docker compose up --build
```

The app listens on <http://localhost:3000>. SQLite data and hosted bot files
live in the `app-data` volume, so they survive container rebuilds.
