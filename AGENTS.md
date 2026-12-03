# AGENTS.md

## Development

### Base

- Stack: TanStack Start (React) + Vite 8 + Tailwind 4 + SQLite (`node:sqlite`) in `data/app.db`.
- Run `npm test` (vitest), `npm run lint`.
- Server-only code lives in `*.server.ts` modules and is reached via dynamic import from server fns.
- Do not test project in real browser.

### Git & Commit Guidelines

When completing a task, you MUST break down your changes into small, logical, atomic commits rather than creating a single large commit.
Commit Rules:
1. **Language:** All commit messages MUST be written in English.
2. **Atomic Commits:** Commit each logical step separately as you complete it (e.g., database migrations, backend logic, UI components, tests, and documentation should be in separate commits).
3. **Commit Timing:** Do not wait until the very end of the entire task to commit. Stage and commit relevant files immediately after finishing and verifying each distinct subtask.
4. **Format:** Follow the Conventional Commits specification:
   `<type>(<scope>): <short description>`
   - Allowed types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `style`, `perf`.
   - Use the imperative mood in the description (e.g., "add user validation" instead of "added user validation").
   - Keep the subject line under 72 characters.
5. Push all commits after work has finished.

