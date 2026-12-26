# Workflows

Workflows turn Statements into Records. Allocate to Records picks Statements and creates or extends a Record. Replace pending swaps a Pending Statement for imported activity and keeps its Allocations. Fix Duplicates keeps one of two possible duplicate Statements.

## Sub-features

- `alloc-select` picks Statements by checkbox, Shift, page and day checkboxes, and keeps the total.
- `alloc-create` opens the Record creator for the picked Statements, and removes allocated Statements from the list.
- `replace-review` shows both descriptions, reconciles what moves, and blocks an import too small for the Allocations.
- `replace-do` replaces a Pending Statement once, even on repeated confirms.
- `dupes-fix` keeps one Statement, moves the other's Allocations to it and deletes the other.
- `dupes-separate` marks a pair Separate, and restores it.
- `workflow-empty` shows empty states with no loading copy.

## How to get to it (user POV)

- Open `/allocator` (Allocate to Records), `/allocator/pending` (Replace pending) or `/allocator/duplicates` (Fix Duplicates). The tabs move between them.
- Follow a Duplicate? badge on a Statement to its pair in Fix Duplicates, or a Replace? badge to its Pending Statement in Replace Pending.

## Driving it with Playwright

Preconditions:

- `docs/agents/verify/doctor.sh` is clean and `bun run build` is current.
- `workflows.e2e.ts` also launches WebKit once, so `bunx playwright install webkit` must have run (CI installs it for this group).

- **Plain run.** Run `PLAYWRIGHT_SERVER=production bun run test:e2e -- tests/features/workflows.e2e.ts --project=desktop --project=mobile --workers=6`.
- **Motion run.** Run `PLAYWRIGHT_SERVER=production PLAYWRIGHT_ANIMATIONS=1 bun run test:e2e -- tests/features/workflows.e2e.ts --workers=1`. Seven tests carry `@motion`.
- **Logic.** Run `bun test tests/logic/statements.test.ts tests/logic/duplicates.test.ts tests/logic/pending-copies.test.ts tests/logic/incomplete-records.test.ts`.
- **Mutation.** If you changed `src/logic/duplicates.ts` or `replacements.ts`, run `bun run mutation -- duplicates replacements` and report the scores against the 75% bar.
- **Proof.** Report each `N passed` line.

## Gotchas

- The Selection Bar covers lower rows on a phone, and tests tap rows after scrolling them clear. Resizing the viewport inside a test changes that.
- Replace pending and Duplicates use the `dense` scenario for pairs; an `empty` workspace shows only empty states.
- `replacements.ts` is covered by `statements` and `duplicates` tests, which is why a change there needs both files.
