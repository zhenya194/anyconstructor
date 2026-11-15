# AGENTS.md

## Development

- Stack: TanStack Start (React) + Vite 8 + Tailwind 4 + SQLite (`node:sqlite`) in `data/app.db`.
- Run `npm test` (vitest), `npm run lint`.
- Server-only code lives in `*.server.ts` modules and is reached via dynamic import from server fns.
- Commit and push tasks(one task per commit or one task per several commits if needed) after work finished. Commits lang is English.
- Do not test project in real browser.
