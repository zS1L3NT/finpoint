# Records and Statements lists, previews, creator and editor

The Records and Statements pages list rows with filters, search and paging. A row click opens a preview over the list, and the Record creator and editor are dialogs shared by every route that creates or changes a Record.

## Sub-features

- `list-rows` opens a row from any click on it, and shows amounts, badges and the Monthly Budget on the second line.
- `list-filters` keeps filters, search and page in the URL (`parse*Filters`, `FilterSpec`), and counts, resets and clears them from the filter sidebar: docked from 1,504 px wide with the navigation open, a sheet below that, so `tests/support/shell.ts` `openFilters` opens either.
- `list-paging` offers 25, 50 and 100 rows per page, with the default set in Settings.
- `preview` shows the Record or Statement preview, its facts and its Allocations.
- `record-form` creates and edits a Record: fields, suggestions, Mismatch note and Allocation cards.
- `record-save` shows validation errors under their fields and saves once on a double submit.
- `fields` covers select, combobox, date, location and suggestion fields shared by every form.

## How to get to it (user POV)

- Open `/records` or `/statements`, and click a row.
- Choose `Create Record` on `/records`, or `Edit` in a Record preview.
- Open a Record by URL: `/records?record=<id>`.
- Create a Record from Workflows (see [Workflows](workflows.md)).

## Driving it with Playwright

Preconditions:

- `docs/agents/verify/doctor.sh` is clean and `bun run build` is current.
- Scenario `populated` or `dense`, seeded by the test.

- **List and preview files.** Run `PLAYWRIGHT_SERVER=production bun run test:e2e -- tests/features/lists.e2e.ts tests/features/records.e2e.ts tests/features/previews.e2e.ts tests/features/statements.e2e.ts --project=desktop --project=mobile --workers=6`.
- **Form files.** Run `PLAYWRIGHT_SERVER=production bun run test:e2e -- tests/features/record-editor.e2e.ts tests/features/editors.e2e.ts --project=desktop --project=mobile --workers=6`.
- **Motion.** Run the same files with `PLAYWRIGHT_SERVER=production PLAYWRIGHT_ANIMATIONS=1 ... --workers=1` (no `--project`). `previews.e2e.ts` and `records.e2e.ts` hold no `@motion` test.
- **Logic.** Run `bun test tests/logic/records.test.ts tests/logic/statements.test.ts tests/logic/filter-params.test.ts tests/logic/record-defaults.test.ts tests/logic/suggestions.test.ts`.
- **Filter specs.** Run `bun tests/support/filter-params-baseline.ts --check --rev ac15a40c`; exit 0 means the committed recording matches the old sources.
- **Suggestions.** Run `bun tests/support/suggestions-baseline.ts --check --rev dfc4e416`; exit 0 means the committed recording matches the old sources. `bun test tests/logic/suggestions.test.ts tests/logic/suggestions-at-scale.test.ts` holds the current code to it.
- **A changed field component.** Run the rows of every screen that renders it, then `bun run check:tests` and `bun test tests/tools/lint-rules.test.ts` (a form or dialog class change meets D-061).
- **Proof.** Report each `N passed` line.

## Gotchas

- The Record editor's form carries a revision the creator's does not, so field blocks are shared through `withFieldGroup` (`src/components/dialogs/record-form-fields.tsx`) and not one `withForm`.
- Seed Records through `tests/support/record-writes.ts`, never by calling a logic function in a test.
- `lists.e2e.ts` is the longest file in the `editing-and-lists` group. Narrow with `--grep` while iterating, then run the whole file once.
- A test that sets its own colour scheme, viewport or reduced motion does so with `page.emulateMedia` or `page.setViewportSize` inside the test. Projects stay dark at 1440x900 and 390x844.
