# AGENTS.md

## Project Shape
- Next.js App Router app; mostly client-side, plus a tiny auth broker and an MCP server for AI assistants that is off until its key is set.
- `app/layout.tsx` holds the metadata and a blocking theme script (it reads the `appearance` cookie; no `cookies()` call, so routes stay static) and wraps `app/providers.tsx`, which renders the shell while IndexedDB (Dexie) opens and seeds in the background. No boot gate: live queries populate the UI as data arrives.
- Layer segregation (UI must not cross it):
  - `app/**/page.tsx` + `src/components/*` are UI only: render, read domain data via `useLiveQuery`, and call `logic/*`. Tables fed by a live query receive `loading={query === undefined}`; reserve silent `?? []` fallbacks for auxiliary lookup lists. Local reads show no spinner or loading copy. While a live query is still `undefined`, render nothing (no `Skeleton` placeholders, no empty-state or "not found" copy) and let the content's reveal animation play once the data arrives; never use blocking loaders. Interactive routes are `"use client"` (search params via `next/navigation`, covered by the root `Suspense` so routes stay static); static content pages (privacy, terms) stay server components.
  - `src/logic/*` holds domain reads and operations, each module opening with an Owns / Invariants header: what it owns and the contract the code cannot show (read it before the body). Workspace backup/reset operations and background Drive sync also belong here.
  - `src/core/*` holds calculations over plain rows, below `src/logic` and `src/data`: rows in, answer out. It reads no database, current base currency, clock or random id; a write takes them as a `WriteContext` and answers with the rows to put and remove (`Write`), which `src/logic/writes.ts` saves. It also holds the row types. A rule both the app and a backup's JSON need lives here once.
  - `src/data/*` holds persistence, versioned migrations, seeding, backup serialization, and Drive storage. Outside this layer, only `src/logic/*` imports `@/data/*`, except `app/providers.tsx` for database boot and seeding.
  - `src/routes.ts` centralizes all route paths; `app/api/auth/*` are Route Handlers for the Google OAuth broker only (exchange/token/logout) — financial data never touches them. Financial data reaches a server only through the MCP server, for a user who turned AI assistants on. `app/api/mcp/*`, `app/.well-known/*` and `/connect` are the MCP server for AI assistants and its sign-in, whose code is `src/mcp/*`: all of them answer 404 until the server-only `MCP_TOKEN_KEY` is set (`proxy.ts` does so for `/connect`). The same key at build time gives the pages `ASSISTANTS_ADDRESS` (`src/lib/assistants.ts`), and with it the Settings card and the privacy wording; without it every screen is as if none of this existed. Tests also set `FINPOINT_MCP_TEST_GOOGLE`, a fake Google on this machine.
  - `src/mcp/*` answers one request from one user's Drive backup and forgets it: it calls `src/core` on the backup's rows and imports neither `src/logic` nor `src/data`. Never keep anything about a request in a module variable, a cache or a log; the one exception is `limits.ts`, which counts requests for a minute under a hash that names no one. Whatever must outlive a request is sealed (`seal.ts`) and handed to the AI app. Never call Google's revoke: it would sign Drive sync out too. A write only adds a change file for the app to apply.
  - The Dashboard uses the `(month)` route-group shell (title and month nav mount once), so month changes never remount the header. Dashboard drills open the Records sheet (`src/components/sheets/records-sheet.tsx`) from its URL (`records=1` plus Record filters); legacy `/records/monthly` URLs redirect there.
- React Compiler is enabled in `next.config.ts`.
- Keep validation errors as `ValidationError` with Laravel-shaped `{ field: string[] }` maps so forms keep working unchanged. Validate input shape through `Validator` in `src/logic/validate.ts`; a single-field rule failure after a read may throw `ValidationError({ field: [msg] })` directly. Aggregate failures through `Validator`, never a hand-built `errors` map.
- For Dexie schema changes, bump the version and add an `upgrade` block; never rewrite old migration blocks.
- Ephemeral UI state stays in component state or search params; anything that must survive reloads belongs in IndexedDB. Pages take no props except a dynamic route's `params` (as `app/accounts/[id]/page.tsx` and `app/budgets/[id]/page.tsx` do); filters and pagination live in URL search params so views stay shareable.

## Conventions
- Code style lives in `STYLE.md`: read it before writing code, and add new style rules there.
- Commit, branch, and pull request rules live in `COMMIT.md`: read it before any commit, branch, or PR.
- `docs/agents/enforcers.md` lists what fails when a rule is broken, or *review* when nothing does. Read it, and add a row, when you add a rule or an enforcer.
- `docs/decisions.md` is the operator's register of product decisions. A decision changes only when the operator says so, in the same commit as its guard.

## Patterns
Reuse these before inventing a shape. Each is one file to copy from.
- **Record form fields:** shared Record fields are defined once through TanStack `withFieldGroup` (`src/components/dialogs/record-form-fields.tsx`). Each dialog passes its own notes, suggestions and Allocation controls as props. Most dialogs show a save failure through `useApiFormErrors` (`failSave`, as in `src/components/dialogs/account.tsx`). The Record creator and editor are the exception: they handle validation, submit and conflict errors themselves through `api.setApiErrors` (`record-creator.tsx`, `record-editor.tsx`).
- **FilterSpec:** a list names its URL params once in a `FilterSpec` (`src/logic/filter-params.ts`); its parse, Clear set and active count derive from it. Never write them by hand.
- **Operation table:** a page with many busy/try/toast handlers lists them as `op({ busy, run, done, fail })` rows that one `perform` runs (`app/sync/page.tsx`).
- **Record write:** a write is a function in `src/core` that checks and returns a `Write` (`src/core/records.ts`); its `src/logic` function opens the transaction, reads only the rows it needs, calls core and runs `saveWrite`. `tests/logic/record-writes.test.ts` holds both to the same workspace.
- **Shared read:** a read is a calculation in `src/core` over rows (`src/core/record-reads.ts`, `src/core/statement-reads.ts`, `src/core/details.ts`, `src/core/budgets.ts`, `src/core/accounts.ts`, `src/core/dashboard.ts`); its `src/logic` function fetches the rows and calls it. Fetched rows may be fewer than the table, so every exact filter lives in core and both give one answer. `tests/logic/core-reads.test.ts`, `core-planning.test.ts`, `core-accounts.test.ts` and `core-dashboard.test.ts` hold the app to core on the exported backup, the last three through `tests/support/core-parity.ts`.
- **Change operation:** a change made outside the app names a row of `src/core/operations.ts`: its core write, and the rows it was based on when they have no revision. A new one needs a case in `tests/support/changes.ts`.
- **MCP tool:** a tool is a `defineTool` row in `src/mcp/read-tools.ts` when it reads, or in `write-tools.ts` (Records), `account-tools.ts`, `planning-tools.ts` or `delete-item.ts` when it changes something, through `change` in `changes.ts`. A read never shares a tool with a write; before adding one, see whether an input of an existing tool can carry the choice. It calls core, and `src/mcp/shown.ts` names every field of the answer as sent, sent under a clearer name (`named`) or hidden, so a new field in core fails `bun types:check` until someone decides. `tests/logic/mcp-tools.test.ts` holds its figures to the app's, and `mcp-safety.test.ts` and `mcp-changes.test.ts` fail for a tool they do not call.
- **Sealed token:** anything the MCP server hands out and must recognise again is a kind in `SHAPES` in `src/mcp/seal.ts`, with its own key, end and shape. `tests/support/sign-in.ts` signs an app in step by step, so a test can change one step.
- **Baseline from git:** a refactor that must keep old answers records them with `tests/support/*-baseline.ts` (`--rev <sha>` reads the old sources from git, `--check` fails when the committed `tests/logic/*.base.json` differs), and a domain test holds the new code to the recording.
- **Lint plugin:** a decision guarded by a *lint rule* gets `lint/D-NNN.grit`, wired in `biome.json`, with a message ending in `(D-NNN)`. `bun run guards` demands one; proof lives in `tests/tools/lint-rules.test.ts`. The layer rule, the page checks and the other `lint/*.grit` plugins (routes, double-cast, spelling and the rest) are enforced the same way without a decision id (`docs/agents/enforcers.md`).

## Commands
- `npm run dev` is the operator's server on port 5173, which preserves the Google OAuth origin: run it only when asked. For your own look at a route, use `bun run test:servers`.
- `bun lint` is write-mode (`biome check --write`); read-only checks are `bun lint:check`, `bun types:check` and `bun run types:e2e` (browser tests and their helpers); `bun run build` builds the app.
- `bun run check:tests` checks the test suite's structure (`bun run guards` runs its `guards` check alone). CI runs it with the three read-only checks in its `checks` job.

## Generated / Ignored Files
- `src/lib/city-list.ts` is generated from GeoNames (CC BY 4.0) by `bun scripts/city-list.ts <cities15000.txt>`; regenerate it rather than editing it.
- `src/components/icon-packs/` is generated from the installed `lucide-react`; after upgrading it, run `bun scripts/icon-packs.ts`, then `bun lint`.

## Codebase Map
- `docs/agents/map.md` maps each visible name or `CONTEXT.md` term to its route, page file, logic modules and tests. Read it first to find which files and tests a feature is. It covers every route in `src/routes.ts`; the non-obvious ones: Data is `app/sync`, Workflows are `app/allocator/*`, Overview is the sidebar group of the Dashboard at `app/(month)`, and the Records sheet opens over the Dashboard from its URL.

## Refactoring
- Before you move, rename or delete a file, function or module, read `docs/agents/refactoring.md`: test allow-lists, sabotage patches and the mutation map name them and break. Read it too when `bun run check:tests` fails on `imports` or `proofs`.
- For symbol, dependency and change-impact questions, query `graphify-out/` when the checkout has one (same file), and check each finding against the source.
- `docs/decisions.md` is the operator's register. Never edit a decision to fit a change, and keep each `(D-NNN)` guard test, `tests/proofs` name and `lint/D-NNN.grit` plugin it names where `bun run guards` expects them. Cite a `D-NNN` in code only after reading that line.

## Domain Language
- Read `CONTEXT.md` for canonical domain terms and avoided aliases.

## Agent Behavior
- Before changing the shape of a shared helper API in a meaningful way, such as converting a plain column factory into a hook, consult the user first unless they explicitly asked for that refactor.

## Verification
- `docs/agents/verify/README.md` holds the full recipe: the feature map from each route to its tests and CI group (`docs/agents/verify/features/README.md`), scoped runs, prove-red, equivalence, mutation and the flaky-repeat rule. Read it before verifying a change. Claude's `verify-finpoint` skill is a pointer to it.
- Run `bun test` for the domain tests (`tests/logic/`) and the self-tests of the test tools (`tests/tools/`). The domain tests use Dexie with in-memory IndexedDB.
- Browser verification (`tests/features/`, Playwright) is scoped to every component, route and helper touched. Follow `docs/agents/verify/README.md` for commands, ports and motion runs, and open only the section of `tests/README.md` you need; each checkout tests against its own servers (`tests/support/servers.ts`). Never use ports 5173, 5174, 5273 or 5274 for tests. New browser files join exactly one core CI group, and one animations group if they contain `@motion` tests; CI selects jobs by changed paths.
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
