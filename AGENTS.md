# AGENTS.md

## Development

### Base

- Stack: TanStack Start (React) + Vite 8 + Tailwind 4 + SQLite (`node:sqlite`) in `data/app.db`.
- Run `npm test` (vitest), `npm run lint`, `npm run test:coverage`, `npm run typecheck`.
- **Mandatory CI check before commit and push:** Before every commit and push, run all checks that CI runs: `npm run typecheck`, `npm run lint`, and `npm run test:coverage` (the full test suite with coverage thresholds). Do not commit or push until every check passes. Fix all reported errors (including formatting) before committing.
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


### Testing Policy

Mandatory rule: every task, bug fix, or feature implementation is strictly incomplete until it is covered by automated tests. Do not conclude your work or report completion until tests are written, executed, and passing.

Workflow for every task:
1. **Analyze & Implement**: Complete the requested code changes or bug fix.
2. **Write Tests**: Immediately write unit, integration, or end-to-end tests covering the modified or newly added logic.
	- For bug fixes: You must write a regression test that reproduces the exact bug scenario and verifies the fix.
	- For new features: Cover happy paths, edge cases, and potential error states.
3. **Run All Checks**: Before committing or pushing, execute `npm run typecheck`, `npm run lint`, and `npm run test:coverage` so the full test suite, formatting/lint rules, types, and coverage thresholds all pass locally just as in CI.
4. **Fix Failures**: If any check or test fails (new or existing), debug and resolve the issue before finishing the task. Never commit or push with a failing or skipped check.

Testing standards:
- Follow the project's existing testing framework, directory structure, and naming conventions.
- Keep tests deterministic, isolated, and independent of external side effects (mock external APIs, databases, or network calls where appropriate).
- Write clear, descriptive test names that explain the expected behavior (e.g., should_return_error_when_input_is_empty).
- Do not bypass, skip (.skip), or delete failing tests to force a green build.
