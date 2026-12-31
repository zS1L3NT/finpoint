# Finpoint verification map

This directory is the maintained source for choosing what to run when a Finpoint change needs proof. Read the index, find the route or area the change touches, and run the files in its row. The feature files below the index give a recipe for the four areas most often changed.

## Baseline preconditions

- Work in your own checkout. Its test ports derive from its path; run `docs/agents/verify/doctor.sh` and require `free` on both, with nothing of yours on 5173, 5174, 5273 or 5274.
- Every browser test seeds its own data: one of three Dexie snapshots (`empty`, `populated`, `dense`) from `tests/fixtures/`, with the clock frozen at 15 October 2026, 12:00 +08:00. A run needs no account, no `.env` and no network (Google is faked by `tests/support/fake-drive.ts`).
- Production runs need `bun run build` since the last change to `app/`, `src/`, `public/` or the config.
- Never drive a server another checkout or the operator started.

## Driving conventions

- Run Playwright through `bun run test:e2e -- <files> ...`. Plain runs use the `desktop` and `mobile` projects. `@motion` tests use `desktop-motion` and `mobile-motion` with `PLAYWRIGHT_ANIMATIONS=1 --workers=1`.
- Tests find elements by role, label and visible text. When you write or read a recipe, name a role and an accessible name, never a class or a test id (`bun run check:tests` rejects those).
- A decision guard is the test whose title ends with `(D-NNN)`. `grep -rn "(D-061)" tests` finds it, and `docs/decisions.md` says what the decision requires.

## Proof and skip reporting

- Report the command, the `N passed` and `N failed` counts, and any file written (`test-results/`, `playwright-report/`).
- A file the map lists but you did not run is a skip: say so and why. Do not report an area verified through a different file.
- A project the change cannot affect (mobile for a desktop-only layout) is still run; a skip needs a reason in the report.

## Map

Core group and animations group are the CI jobs in `.github/workflows/ci.yml`; a file with no animations group has no `@motion` test. Logic files are `tests/logic/<name>.test.ts`; `TARGETS` in `scripts/mutation.ts` lists which of them cover each `src/logic` and `src/core` module.

| Route or area | Browser files (`tests/features/`) | Core group | Animations group | Logic files | Recipe |
| --- | --- | --- | --- | --- | --- |
| `/` Dashboard, its tiles, charts, scope picker and Records sheet (`app/(month)/`, `src/components/charts/`, `src/components/sheets/records-sheet.tsx`) | `dashboard`, `charts` | `dashboard-and-editors`, `data-and-directories` | `shell-dashboard-and-data` | `dashboard`, `core-dashboard`, `monthly-budgets`, `records` | [dashboard](dashboard.md) |
| `/records`, `/statements` lists, their filters, search and paging; Record and Statement previews | `lists`, `records`, `previews`, `statements` | `editing-and-lists`, `data-and-directories`, `workflows-and-previews` | `helpers-and-lists` (lists), `shell-dashboard-and-data` (statements) | `records`, `statements`, `core-reads`, `core-accounts`, `filter-params`, `incomplete-records`, `settings` (page size) | [records](records.md) |
| Record creator and editor, their field blocks, the Record and Statement search sheets (`src/components/dialogs/record-*.tsx`, `src/components/form/`) | `record-editor`, `editors` | `editing-and-lists`, `dashboard-and-editors` | `workflows-and-editing` (record-editor), `helpers-and-lists` (editors) | `records`, `record-writes`, `record-defaults`, `suggestions`, `locations` | [records](records.md) |
| `/allocator`, `/allocator/pending`, `/allocator/duplicates` (Allocate, Replace pending, Fix Duplicates) | `workflows` | `workflows-and-previews` | `workflows-and-editing` | `statements`, `duplicates`, `pending-copies`, `incomplete-records` | [workflows](workflows.md) |
| `/importer` | `importer` | `data-and-directories` | none | `importer` | |
| `/accounts`, `/accounts/[id]` | `accounts` | `workflows-and-previews` | `workflows-and-editing` | `accounts`, `core-accounts` | |
| `/budgets`, `/budgets/[id]`, Monthly Budget editor | `budgets`, `charts`, `editors` | `shell-and-budgets`, `data-and-directories`, `dashboard-and-editors` | `workflows-and-editing` (budgets), `shell-dashboard-and-data` (charts), `helpers-and-lists` (editors) | `budgets`, `monthly-budgets`, `core-planning` | |
| `/categories` | `categories` | `data-and-directories` | `helpers-and-lists` | `categories`, `core-planning` | |
| `/statement-rules` and the rule editor | `statement-rules`, `editors` | `data-and-directories`, `dashboard-and-editors` | `shell-dashboard-and-data`, `helpers-and-lists` | `statement-rules`, `suggestions` | |
| `/sync` Data page: backup, restore, clear, demo data, Google Drive (`app/sync/page.tsx`, `src/logic/drive-sync.ts`) | `data` | `data-and-directories` | `shell-dashboard-and-data` | `backup`, `drive-sync`, `drive-auth`, `auto-sync`, `change-files`, `change-pickup`, `sync-presentation`, `migrations` | [data-sync](data-sync.md) |
| Offline use and app updates: the service worker (`app/sw.js/`), its registration and update prompt (`src/lib/app-update.ts`, `src/hooks/use-app-update.ts`), the Settings page's offline and update status and the sidebar's offline notice. Runs in production bundles only (`PLAYWRIGHT_SERVER=production`) | `offline`, `settings`, `data` | `data-and-directories` | none | none | |
| `/settings`, default filters, location and base currency | `settings` | `data-and-directories` | `helpers-and-lists` | `settings`, `locations` | |
| Shell: sidebar, header, modals, navigation history, `/privacy`, `/terms`, route loading and empty states | `shell` | `shell-and-budgets` | `shell-dashboard-and-data` | none | |
| Shared form fields (`src/components/form/*`): select, combobox, date, suggestions | `editors`, `record-editor` | `dashboard-and-editors`, `editing-and-lists` | `helpers-and-lists`, `workflows-and-editing` | `suggestions` | [records](records.md) |
| Shared table and filter bar (`src/components/table/*`), pagination | `lists`, `statements`, `shell` | `editing-and-lists`, `data-and-directories`, `shell-and-budgets` | `helpers-and-lists`, `shell-dashboard-and-data` | `filter-params` | |
| Dexie schema, seeds, backup serialisation, snapshot hash (`src/data/*`, `src/core/backup.ts`) | `data` | `data-and-directories` | `shell-dashboard-and-data` | `migrations`, `backup`, `backup-parsing`, `currency`, `snapshot-hash` | [data-sync](data-sync.md) |
| MCP server (`src/mcp/*`, `app/api/mcp`), and the core it calls. Its browser file runs in production bundles only and opens no page | `mcp` | `data-and-directories` | none | `mcp-tools`, `mcp-accounts`, `mcp-planning`, `mcp-dashboard`, `mcp-changes`, `mcp-safety`, `mcp-sign-in`, `change-files` | |
| AI assistants card in Settings, and what else a site built with `MCP_TOKEN_KEY` shows (`src/components/assistants-card.tsx`, `src/logic/assistants.ts`). Its browser file builds that site itself, inside `.next` (`tests/support/assistants-build.ts`) | `assistants` | `data-and-directories` | `shell-dashboard-and-data` | `assistants-switch`, `assistants` | |
| `/connect` and the MCP sign-in (`app/connect`, `proxy.ts`, `app/.well-known`, `app/api/mcp/*`, `src/core/assistants.ts`). Both browser files run in production bundles only and start their own server with a key and a fake Google (`tests/support/mcp-site.ts`) | `connect`, `mcp` | `data-and-directories` | `shell-dashboard-and-data` (connect) | `mcp-sign-in`, `mcp-documents`, `assistants` | |
| Test helpers and frame samplers (`tests/support/*`) | `test-helpers` (self-tests on probe pages) | `workflows-and-previews` | `helpers-and-lists` | `bun test tests/tools` | |
| Lint plugins (`lint/*.grit`, `biome.json`) | none | none | none | `bun test tests/tools/lint-rules.test.ts`, `bun lint:check` | |

When the change touches a shared component, run the row of every screen that renders it, not only the one you were editing (`COMMIT.md` asks the same of screenshots). When unsure which row, `grep -rln "<ComponentName>" app src` lists its users.

## Features

- [Dashboard](dashboard.md) covers the month view, drills into the Records sheet, and the review links.
- [Records](records.md) covers the Records list, the Record preview, and the creator and editor.
- [Workflows](workflows.md) covers allocating Statements to Records, replacing a Pending Statement, and fixing duplicates.
- [Data and sync](data-sync.md) covers backups, clearing, demo data and Google Drive sync.
