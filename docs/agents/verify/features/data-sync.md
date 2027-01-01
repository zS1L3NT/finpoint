# Data and sync

The Data page at `/sync` backs up and restores the workspace, clears it, loads demo data, and connects an optional Google Drive copy. Financial data stays in the browser; only the sign-in goes through the auth broker. AI assistants, which do read a backup on the server, are in `assistants.e2e.ts`.

## Sub-features

- `data-local` stays local when signed out and calls no Google endpoint.
- `data-backup` downloads a JSON backup and restores it into an empty browser.
- `data-clear` clears all data only after a second, armed click, and arming one destructive button disarms the other.
- `data-drive` shows the Google Drive card: Last synced, Pause, Push, Pull, Disconnect.
- `data-overwrite` shows the Drive overwrite confirmation with focus, Tab and Escape handling and motion.
- `data-conflict` waits for a decision when both copies changed, and lets untouched starter rows give way.

## How to get to it (user POV)

- Open `/sync` or choose `Data` in the sidebar.
- The sidebar's `Data` item carries the sync dot.

## Driving it with Playwright

Preconditions:

- `docs/agents/verify/doctor.sh` is clean and `bun run build` is current.
- Google never answers. `fakeDrive` (`tests/support/workflows.ts`, `fake-drive.ts`) stands in for the sign-in broker and the Drive API. Do not sign in to a real Google account.

- **Plain run.** Run `PLAYWRIGHT_SERVER=production bun run test:e2e -- tests/features/data.e2e.ts --project=desktop --project=mobile --workers=6`.
- **Motion run.** Run `PLAYWRIGHT_SERVER=production PLAYWRIGHT_ANIMATIONS=1 bun run test:e2e -- tests/features/data.e2e.ts --workers=1`.
- **Logic.** Run `bun test tests/logic/backup.test.ts tests/logic/drive-sync.test.ts tests/logic/drive-auth.test.ts tests/logic/auto-sync.test.ts tests/logic/change-files.test.ts tests/logic/change-pickup.test.ts tests/logic/sync-presentation.test.ts tests/logic/migrations.test.ts`.
- **Sync copy.** Run `bun tests/support/sync-presentation-baseline.ts --check --rev a3b43bf9`; exit 0 means the recording matches the old sources.
- **Schema change.** Add the new store, with its rows, to each of `tests/fixtures/{empty,populated,dense}.json` by hand. Both seeders refuse a snapshot whose stores differ from the database's.
- **Proof.** Report each `N passed` line.

## Gotchas

- OAuth on the test ports is not supported. The suite runs signed out, and the auth broker (`app/api/auth/*`) never sees financial data.
- Never sign in with the operator's Google account from a test. `npm run dev` on 5173 is the OAuth origin and belongs to the operator.
- A Dexie change needs a new `version` and `upgrade` block, never an edit to an old one. `migrations.test.ts` builds each older version's database to prove the upgrade.
- Saving to Drive shows no toast (D-098); background sync announces only a restore or a conflict.
