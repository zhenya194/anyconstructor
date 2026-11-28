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

## Configuration

`.env` holds credentials and deployment essentials only (admin account, SMTP,
AI key, `APP_BASE_URL`, secret key). Operational settings — hosting memory/CPU
limits, restart and health-check intervals, log retention/rotation, webhook
mode and promo access — live in the database and are edited in **Admin panel →
Hosting & monitoring**. The panel also shows live bot status, health checks,
restarts and recent hosting alerts.

## Realtime collaboration

The editor and team chat are live: `GET /api/realtime?botId=…` keeps one
Server-Sent Events stream per open bot, and collaborators get chat messages,
presence, remote cursors and saved flows pushed immediately. Concurrent flow
edits are merged per block against the last received revision, so two people can
work in the same project without either change being overwritten. The room bus
is in-process (single Node server backed by SQLite); a multi-process deployment
would need a shared pub/sub instead.

## Docker

Copy `.env.example` to `.env` and fill in whatever you need (all values are
optional for a local run). Then build and start the app:

```bash
docker compose up --build
```

The app listens on <http://localhost:3000>. SQLite data and hosted bot files
live in the `app-data` volume, so they survive container rebuilds.
