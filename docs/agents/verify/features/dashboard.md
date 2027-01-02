# Dashboard

The Dashboard is the month view at `/`. It opens on Journal; `view=week`, `view=lanes` and `view=summary` open the others, and Summary holds the tiles and charts. Every view shares the month navigation, the Monthly Budget scope picker, the review links, and the Records sheet that opens over it when a day, chart, tile or link is clicked.

## Sub-features

- `dash-journal` lists each day's spending, newest first, beside the month's plan and its year.
- `dash-week` shows one week by time of day, and a day's agenda on a phone.
- `dash-lanes` puts the running total and a lane per Monthly Budget on one day axis.
- `dash-tiles` (Summary) shows income, spending and surplus tiles with sparklines, and opens the Records behind each.
- `dash-drills` opens the Records sheet from the URL (`records=1` plus Record filters), and redirects `/records/monthly` there.
- `dash-sheet` shows the Records sheet as a bottom sheet on phones and a side sheet on wider screens.
- `dash-scope` scopes every card to one Monthly Budget or All budgets, and keeps the scope across month changes.
- `dash-forecast` shows the spending forecast and the pace tiles.
- `dash-review` shows review links for incomplete Records, Pending Statements, unallocated Statements and unbudgeted spending.
- `dash-empty` shows the empty Dashboard and offers demo data.

## How to get to it (user POV)

- Open `/` or choose `Dashboard` in the sidebar.
- Change the month with the month navigation in the header (`?month=October&year=2026`).
- Open a drill directly: `/?month=October&year=2026&records=1&start_date=2026-10-05&end_date=2026-10-05`.

## Driving it with Playwright

Preconditions:

- `docs/agents/verify/doctor.sh` is clean and `bun run build` is current.
- The `populated` scenario is seeded at 15 October 2026 (the test fixture does this).

- **Plain run.** Run `PLAYWRIGHT_SERVER=production bun run test:e2e -- tests/features/dashboard.e2e.ts tests/features/dashboard-calendar.e2e.ts tests/features/charts.e2e.ts --project=desktop --project=mobile --workers=6`. Every test passes on both projects.
- **Motion run.** Run `PLAYWRIGHT_SERVER=production PLAYWRIGHT_ANIMATIONS=1 bun run test:e2e -- tests/features/dashboard.e2e.ts tests/features/charts.e2e.ts --workers=1`. The chart intros and sheet motion tests pass on `desktop-motion` and `mobile-motion`.
- **One decision.** Run the same command with `--grep "(D-016)"` to run the drill guard alone. The sheet is `getByRole("dialog", { name: "Records" })`.
- **Logic.** Run `bun test tests/logic/dashboard.test.ts tests/logic/dashboard-calendar.test.ts tests/logic/monthly-budgets.test.ts`.
- **Proof.** Report the `N passed` line of each run.

## Gotchas

- The Dashboard shows nothing until its live queries resolve (D-010). A test that reads too early sees an empty page, so wait for a heading or a row.
- `OVERVIEW` in `tests/support/dashboard.ts` is Summary. An address without `view` is Journal.
- Expected amounts in `dashboard.e2e.ts` are worked out by hand from `tests/fixtures/populated.json`. Changing a fixture row changes them.
- Chart pixels are read from painted colour, never from the SVG. A chart colour change needs a look at `charts.e2e.ts`.
- `@motion` tests fail under parallel load. A motion failure means nothing until it fails alone with `--workers=1`.
