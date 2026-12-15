# AGENTS.md

## Project Shape
- Next.js App Router app; mostly client-side, plus a tiny auth broker. `npm run dev` is the only thing needed to start.
- `app/layout.tsx` renders the shell (metadata, theme/sidebar cookies, `app/providers.tsx`) while IndexedDB (Dexie) opens and seeds in the background. No boot gate: live queries populate the UI as data arrives.
- Layer segregation (UI must not cross it):
  - `app/**/page.tsx` + `src/components/*` are UI only: render, read domain data via `useLiveQuery`, and call `logic/*`. Tables fed by a live query receive `loading={query === undefined}`; reserve silent `?? []` fallbacks for auxiliary lookup lists. Local reads show no spinner or loading copy. While a live query is still `undefined`, render nothing (no `Skeleton` placeholders, no empty-state or "not found" copy) and let the content's reveal animation play once the data arrives; never use blocking loaders. Interactive routes are `"use client"` (search params via `next/navigation`, covered by the root `Suspense` so routes stay static); static content pages (privacy, terms) stay server components.
  - `src/logic/*` holds domain reads and operations, retaining the old Laravel `Api/*Controller` mapping where applicable. Workspace backup/reset operations and background Drive sync also belong here.
  - `src/data/*` holds persistence, versioned migrations, seeding, backup serialization, and Drive storage. Outside this layer, only `src/logic/*` imports `@/data/*`, except `app/providers.tsx` for database boot and seeding.
  - `src/routes.ts` centralizes all route paths; `app/api/auth/*` are Route Handlers for the Google OAuth broker only (exchange/token/logout) — financial data never touches them.
  - The Dashboard uses the `(month)` route-group shell (title and month nav mount once), so month changes never remount the header. Dashboard drills open the Records sheet (`src/components/sheets/records-sheet.tsx`) from its URL (`records=1` plus Record filters); legacy `/records/monthly` URLs redirect there.
- React Compiler is enabled in `next.config.ts`.
- Keep validation errors as `ValidationError` with Laravel-shaped `{ field: string[] }` maps so forms keep working unchanged. Validate input shape through `Validator` in `src/logic/validate.ts`; a single-field rule failure after a read may throw `ValidationError({ field: [msg] })` directly. Aggregate failures through `Validator`, never a hand-built `errors` map.
- For Dexie schema changes, bump the version and add an `upgrade` block; never rewrite old migration blocks.
- Ephemeral UI state stays in component state or search params; anything that must survive reloads belongs in IndexedDB. Pages take no props; filters and pagination live in URL search params so views stay shareable.

## Conventions
- Code style lives in `STYLE.md`: read it before writing code, and add new style rules there.
- Commit, branch, and pull request rules live in `COMMIT.md`: read it before any commit, branch, or PR.

## Commands
- Use `bun install` for a fresh clone.
- Use `npm run dev` for normal local work (Next.js on port 5173, preserving the Google OAuth origin).
- `bun lint` is write-mode (`biome check --write`); read-only checks are `bun lint:check` and `bun types:check`; `bun run build` builds the app.

## Generated / Ignored Files
- Biome ignores `src/components/ui/**/*`.
- `src/lib/city-list.ts` is generated from GeoNames (CC BY 4.0) by `bun scripts/city-list.ts <cities15000.txt>`; regenerate it rather than editing it.

## Project Graph
- The graph in `graphify-out/` is local to each worktree and never committed. Query it (`graphify path`, `graphify explain`, or `graphify-out/graph.json`) to locate symbols and dependencies for architecture and change-impact questions; verify findings against current source.
- When `graphify-out/` is missing or stale, rebuild it with `graphify update .` (structural only, no API key, a few seconds).

## Domain Language
- Read `CONTEXT.md` for canonical domain terms and avoided aliases.
- Most domain tables use string primary keys, not auto-increment integers.

## Agent Behavior
- Before changing the shape of a shared helper API in a meaningful way, such as converting a plain column factory into a hook, consult the user first unless they explicitly asked for that refactor.

## Verification
- Run `bun test` for the domain tests (`tests/logic/`) and the self-tests of the test tools (`tests/tools/`). The domain tests use Dexie with in-memory IndexedDB.
- Browser tests (`tests/features/`, Playwright) are scoped to what you change: run the files and projects that exercise the components, routes, or helpers you touched, and make them pass. Plain tests run in parallel; `@motion` tests run alone, one at a time. Each checkout tests against its own servers on ports derived from its path (`tests/support/servers.ts`); a run refuses another checkout's server, and `bun run test:servers` keeps this checkout's dev servers warm between runs. Never point a run at port 5173. Local runs: `bun run test:e2e -- <files> --project=desktop --project=mobile` for plain tests, `PLAYWRIGHT_ANIMATIONS=1 bun run test:e2e -- <files> --workers=1` for `@motion` tests. CI (`.github/workflows/ci.yml`) runs the whole suite on every pull request in named, time-balanced groups; a new browser test file must join exactly one core group there, and one animations group if it has `@motion` tests. See `tests/README.md` for the area layout, the CI groups, and how to pick cases.
- When asked to verify with `npm run dev`, run it directly, smoke-test the relevant local route, and stop the dev server afterwards.
- A failing test your change was not meant to affect is a regression: fix the code and keep the test exactly as it was. Edit a test only where its behaviour changed on purpose, and name each edited test in your report. A test you loosen must still go red when the feature is broken on purpose. Before calling a failure flaky, repeat it on the branch and on `main` and report both counts.

## Agent skills

### Issue tracker

Before creating, reading, or resolving specs and tickets, read
`docs/agents/issue-tracker.md`. Work is tracked locally under `.scratch/`.

### Domain docs

Before domain exploration, read `docs/agents/domain.md`.
This repo uses a single-context layout with `CONTEXT.md` as its vocabulary authority.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
