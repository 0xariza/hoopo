@AGENTS.md

# Hoopo

- The project was called **Molingo** before the Hoopo rebrand (M6b). Internal names keep it on purpose (`molingo_session` cookie, `molingo_test` / `molingo_e2e` databases, `molingo/*` image names); don't rename them.
- **Follow [docs/ENGINEERING.md](docs/ENGINEERING.md) for every change**: module boundaries, no speculative code, tests at every layer, and its Definition of Done.
- [PLAN.md](PLAN.md) is the source of truth for scope and business decisions; update its decisions log when something changes, and ask when a requirement is ambiguous.
- End-to-end tests use the `playwright-cli` skill workflow (plan in `specs/`, generate, heal). Run `pnpm check` after every task. Run `pnpm test:e2e` (includes the production build) and `pnpm audit:prod` **only when the user asks**; never on your own, and list them as not run in the report.
- Next.js 16.5 with `cacheComponents`: read `node_modules/next/dist/docs/` before using unfamiliar APIs. The locale comes from `next/root-params` (`locale`).
- Auth guards live in `src/server/auth/current.ts`: `requireUser()`, `requireTeacher()`, `requireOwner()`, `requireStudent()`. Every teacher query and Server Action is scoped to the signed-in teacher.
